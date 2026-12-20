"""Pure-API service layer: legacy business logic re-implemented in Python.

The legacy app kept ALL logic in 566 stored procedures. This module ports the
recurring patterns found in every `*_create/_update/_delete/_display/_otorisasi`
SP into SQLAlchemy Core code — no procedure is ever CALLed from the remake app:

- identifier generation: zero-padded counter per kantor stored in `ref_sys`
  (ITEM/SQUO/SPSO/SDEL/SINV/SRET/PQUO/SPPO/PARI/PINV/PRTR/TRSP/TRSA/IJOB...),
  mirroring the legacy counter loops (pad to 5 digits, retry on collision);
- duplicate-id guard ("ID already exists.");
- audit stamping (create_date/user, update_date/user, delete_date/user);
- soft delete (status_data=0) — never hard DELETE on legacy tables;
- open-period gate from `system_date` EOM window: a document dated outside the
  window cannot be updated / authorized / deleted (legacy SIGNAL "Cant modify");
- authorization: status_otorisasi 0 <-> 1 (posting lives in per-module code);
- detail rows are plain child-table rows (delete-all + re-add flow).

The response envelope intentionally keeps the shape the FE already consumes:
{ok, proses, message, id_register, rows}.
"""
from __future__ import annotations

import datetime as dt
import re
from decimal import Decimal

from sqlalchemy import func, insert, select, update
from sqlalchemy.exc import IntegrityError

from .metadata import get_table

MAX_ID_WIDTH = 5  # legacy counters pad identifiers to 5 digits (e.g. 00001)


# ---------- json helpers ----------

def jsonable(value):
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray)):
        return None
    return value


def row_to_json(row: dict) -> dict:
    return {k: jsonable(v) for k, v in row.items()}


# ---------- errors / envelope ----------

class ApiLogicError(Exception):
    """Business-rule rejection -> HTTP 400 with legacy-style message."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def envelope(proses=1, message="", id_register=None, rows=None):
    return {
        "ok": int(proses) == 1,
        "proses": int(proses),
        "message": message or "",
        "id_register": id_register,
        "rows": rows if rows is not None else [],
    }


# ---------- context ----------

def ctx(user: dict) -> tuple[str, str]:
    return user["id_kantor"], user["id_cabang"]


def as_date(value) -> dt.date | None:
    if value in (None, ""):
        return None
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    try:
        return dt.date.fromisoformat(str(value)[:10])
    except ValueError:
        raise ApiLogicError(f"invalid date value: {value!r} (use yyyy-mm-dd)")


# ---------- period gate ----------

async def period_window(session, kantor: str) -> tuple[dt.date, dt.date]:
    sd = await get_table("system_date")
    row = (
        await session.execute(
            select(sd).where(sd.c.id_kantor == kantor, sd.c.id_date == "EOM")
        )
    ).first()
    if row is None or row.date_01 is None or row.date_02 is None:
        raise ApiLogicError("accounting period not configured (system_date EOM missing)")
    return row.date_01, row.date_02


async def check_period(session, kantor: str, doc_date) -> None:
    """Legacy gate: documents outside the open EOM window are immutable."""
    lo, hi = await period_window(session, kantor)
    d = as_date(doc_date)
    if d is None:
        return
    if not (lo <= d <= hi):
        raise ApiLogicError(
            f"Cant modify this document: date {d.isoformat()} is outside the open "
            f"accounting period {lo.isoformat()}..{hi.isoformat()}"
        )


# ---------- id counter (mirrors ref_sys loops inside *_create SPs) ----------

async def next_id(session, kantor: str, ref_code: str, table: str, id_col: str,
                  width: int = MAX_ID_WIDTH) -> str:
    """Allocate the next identifier from the legacy ref_sys counter.

    `width` is the zero-pad width: most legacy counters pad to 5, but
    id_cabang is varchar(6) and SP setup_kantor_create used @Iterasi = 6.
    """
    if not re.match(r"^[A-Za-z0-9_]+$", ref_code):
        raise ApiLogicError(f"bad counter code {ref_code!r}")
    ref = await get_table("ref_sys")
    tbl = await get_table(table)
    col = tbl.c[id_col]

    row = (
        await session.execute(
            select(ref.c.data_counter)
            .where(ref.c.id_kantor == kantor, ref.c.id_ref == ref_code, ref.c.id_produk == "00000")
            .with_for_update()
        )
    ).first()
    if row is None:
        await session.execute(
            insert(ref).values(
                id_kantor=kantor, id_cabang="000000", id_ref=ref_code, id_produk="00000",
                data_counter=0, data_value="0", deskripsi=f"{ref_code} Counter",
            )
        )
        counter = 0
    else:
        counter = int(row.data_counter or 0)

    for _ in range(100):
        counter += 1
        candidate = str(counter).rjust(width, "0")
        clash = await session.scalar(
            select(func.count()).select_from(tbl).where(
                tbl.c.id_kantor == kantor, col == candidate, tbl.c.status_data == 1
            )
        )
        if not clash:
            await session.execute(
                update(ref)
                .where(ref.c.id_kantor == kantor, ref.c.id_ref == ref_code, ref.c.id_produk == "00000")
                .values(data_counter=counter)
            )
            return candidate
    raise ApiLogicError(f"could not allocate {ref_code} identifier")


# ---------- type coercion (FE sends JSON strings; asyncpg needs real types) ----------

def _coerce_values(tbl, values: dict) -> dict:
    """JSON body -> DB types. '' becomes NULL for date/number columns (the SPs
    did the same via their param defaults) and stays '' for text columns."""
    from sqlalchemy import (
        BigInteger, Date, DateTime, Float, Integer, Numeric, SmallInteger, String, Text,
    )

    out: dict = {}
    for k, v in values.items():
        col = tbl.c.get(k)
        if col is None:
            continue
        t = col.type
        if v == "" or v is None:
            out[k] = "" if (v == "" and isinstance(t, (String, Text))) else None
            continue
        if isinstance(t, DateTime):
            out[k] = _to_dt(v)
        elif isinstance(t, Date):
            out[k] = as_date(v)
        elif isinstance(t, (Numeric, Float)):
            try:
                out[k] = float(str(v))
            except ValueError:
                raise ApiLogicError(f"field '{k}' expects a number, got {v!r}")
        elif isinstance(t, (Integer, BigInteger, SmallInteger)):
            try:
                out[k] = int(float(str(v)))
            except ValueError:
                raise ApiLogicError(f"field '{k}' expects an integer, got {v!r}")
        else:
            out[k] = v
    return out


def _to_dt(v):
    s = str(v)
    try:
        return dt.datetime.fromisoformat(s)
    except ValueError:
        pass
    try:
        return dt.datetime.combine(dt.date.fromisoformat(s[:10]), dt.time())
    except ValueError:
        raise ApiLogicError(f"invalid datetime value: {v!r}")


# ---------- insert / update / soft-delete / authorize ----------

async def insert_row(session, table: str, values: dict, user: dict) -> dict:
    """Insert with legacy defaults + audit stamping. `values` keys are columns."""
    tbl = await get_table(table)
    kantor, cabang = ctx(user)
    clean = _coerce_values(tbl, values)
    clean.setdefault("id_kantor", kantor)
    if "id_cabang" in tbl.c:
        clean.setdefault("id_cabang", cabang)
    if "status_otorisasi" in tbl.c:
        clean.setdefault("status_otorisasi", 0)
    if "status_aktif" in tbl.c:
        clean.setdefault("status_aktif", 1)
    if "status_data" in tbl.c:
        clean.setdefault("status_data", 1)
    if "create_user" in tbl.c:
        clean.setdefault("create_user", user["sub"])
    if "create_date" in tbl.c:
        clean.setdefault("create_date", dt.datetime.now())
    if "update_user" in tbl.c:
        clean.setdefault("update_user", user["sub"])
    if "update_date" in tbl.c:
        clean.setdefault("update_date", dt.datetime.now())
    try:
        await session.execute(insert(tbl).values(**clean))
    except IntegrityError as e:
        # asyncpg raises at execute(), not commit() — commit_or_400 alone
        # would never see it. Common here: the id collides with a soft-deleted
        # row (status_data=0) that still holds the PK.
        await session.rollback()
        raise ApiLogicError(f"kode/data duplikat: {getattr(e.orig, 'as_string', lambda: str(e))()}") from e
    return clean


async def update_row(session, table: str, id_col: str, ident: str, values: dict, user: dict,
                     *, date_field: str | None = None, cabang_scoped: bool = True,
                     extra_where=None, ident_col: str | None = None) -> dict:
    """Update the row located by (ident_col == ident); ident_col defaults to
    id_col. `id_col` itself stays out of SET only when it IS the identity
    column (legacy "ID immutable"); when a different column locates the row
    (setup_gl_master: PK is reg_no, account_no is an editable code) id_col
    becomes a normal SET column — that is how renaming an account_no works.
    The identity column is always stripped from values automatically; any
    other PK-bearing column in `values` is the caller's responsibility."""
    tbl = await get_table(table)
    kantor, cabang = ctx(user)
    ident_col = ident_col or id_col
    where = [tbl.c.id_kantor == kantor, tbl.c[ident_col] == ident, tbl.c.status_data == 1]
    if extra_where:
        where.extend(extra_where)
    row = (await session.execute(select(tbl).where(*where))).first()
    if row is None:
        raise ApiLogicError("data not found")
    if date_field:
        await check_period(session, kantor, getattr(row, date_field))
    set_skip = ("id_kantor", "id_cabang", ident_col)
    clean = _coerce_values(tbl, {k: v for k, v in values.items()
                                 if k in tbl.c and k not in set_skip})
    if "update_user" in tbl.c:
        clean["update_user"] = user["sub"]
    if "update_date" in tbl.c:
        clean["update_date"] = dt.datetime.now()
    if clean:
        await session.execute(update(tbl).where(*where).values(**clean))
    return clean


async def soft_delete(session, table: str, id_col: str, ident: str, user: dict,
                      *, date_field: str | None = None, cabang_scoped: bool = True,
                      extra_where=None, forbid_authorized: bool = True) -> None:
    tbl = await get_table(table)
    kantor, cabang = ctx(user)
    where = [tbl.c.id_kantor == kantor, tbl.c[id_col] == ident, tbl.c.status_data == 1]
    if extra_where:
        where.extend(extra_where)
    row = (await session.execute(select(tbl).where(*where))).first()
    if row is None:
        raise ApiLogicError("data not found")
    if forbid_authorized and "status_otorisasi" in tbl.c and int(row.status_otorisasi or 0) == 1:
        raise ApiLogicError("document is authorized; un-authorize it first")
    if date_field:
        await check_period(session, kantor, getattr(row, date_field))
    await session.execute(
        update(tbl).where(*where).values(
            status_data=0, delete_date=dt.datetime.now(), delete_user=user["sub"]
        )
    )


async def set_authorized(session, table: str, id_col: str, ident: str, user: dict, status: int,
                         *, date_field: str | None = None, cabang_scoped: bool = True,
                         extra_where=None) -> dict:
    tbl = await get_table(table)
    kantor, cabang = ctx(user)
    where = [tbl.c.id_kantor == kantor, tbl.c[id_col] == ident, tbl.c.status_data == 1]
    if extra_where:
        where.extend(extra_where)
    row = (await session.execute(select(tbl).where(*where))).first()
    if row is None:
        raise ApiLogicError("data not found")
    if date_field:
        await check_period(session, kantor, getattr(row, date_field))
    now = dt.datetime.now()
    await session.execute(
        update(tbl).where(*where).values(
            status_otorisasi=status,
            otorisasi_date=now if status == 1 else None,
            otorisasi_user=user["sub"] if status == 1 else None,
            update_user=user["sub"],
            update_date=now,
        )
    )
    return dict(row._mapping)


# ---------- generic list ----------

async def list_rows(session, table: str, kantor: str, cabang: str, *,
                    search_pairs: list[tuple[str, str]],
                    only_authorized: bool | None = None,
                    hide_inactive: bool = True,
                    cabang_scoped: bool = True,  # DEPRECATED: ignored (sesi 25)
                    extra_where=None,
                    order_by: str | None = None,
                    columns: tuple[str, ...] | list[str] | None = None,
                    page: int = 1,
                    page_size: int = 25) -> dict:
    """search_pairs: [(column, term)] AND'ed LIKE %term% (empty terms skipped).

    `columns` slims the SELECT down to the columns the list view actually
    renders (unknown names are skipped); None = full row. Pagination is
    1-based; returns the envelope {"rows", "total", "page", "page_size"}.

    MULTI-COMPANY (sesi 25): scoping is company-level ONLY. `cabang` /
    `cabang_scoped` are accepted for call-site compatibility but no longer
    filter anything — id_cabang survives purely as the creating-branch tag
    written by insert_row (one branch in active use per company).
    """
    tbl = await get_table(table)
    conds = [tbl.c.id_kantor == kantor]
    # tabel legacy tertentu (setup_day_off dsb.) tidak punya status_data —
    # jangan filter soft-delete kalau kolomnya memang tidak ada
    if "status_data" in tbl.c:
        conds.append(tbl.c.status_data == 1)
    if hide_inactive and "status_aktif" in tbl.c:
        conds.append(tbl.c.status_aktif == 1)
    if only_authorized is not None and "status_otorisasi" in tbl.c:
        conds.append(tbl.c.status_otorisasi == (1 if only_authorized else 0))
    for column, term in search_pairs:
        if term and column in tbl.c:
            conds.append(tbl.c[column].ilike(f"%{term}%"))
    if extra_where:
        conds.extend(extra_where)

    total = await session.scalar(
        select(func.count()).select_from(tbl).where(*conds)
    ) or 0

    sel_cols = [tbl.c[c] for c in columns if c in tbl.c] if columns else []
    stmt = (select(*sel_cols) if sel_cols else select(tbl)).where(*conds)
    if order_by and order_by in tbl.c:
        stmt = stmt.order_by(tbl.c[order_by])
    stmt = stmt.limit(int(page_size)).offset((int(page) - 1) * int(page_size))
    res = await session.execute(stmt)
    return {
        "rows": [row_to_json(dict(r._mapping)) for r in res],
        "total": int(total),
        "page": int(page),
        "page_size": int(page_size),
    }


# ---------- detail (child) rows ----------

async def list_details(session, table: str, id_col: str, ident: str, kantor: str, cabang: str) -> list[dict]:
    tbl = await get_table(table)
    conds = [tbl.c.id_kantor == kantor, tbl.c[id_col] == ident]
    res = await session.execute(select(tbl).where(*conds))
    return [row_to_json(dict(r._mapping)) for r in res]


async def add_detail(session, table: str, id_col: str, ident: str, values: dict, user: dict,
                     *, defaults: dict | None = None) -> dict:
    tbl = await get_table(table)
    kantor, cabang = ctx(user)
    clean = {k: v for k, v in (values or {}).items() if k in tbl.c and k != id_col}
    if defaults:
        clean.update({k: v for k, v in defaults.items() if k in tbl.c and k != id_col})
    clean = _coerce_values(tbl, clean)
    clean[id_col] = ident
    clean.setdefault("id_kantor", kantor)
    if "id_cabang" in tbl.c:
        clean.setdefault("id_cabang", cabang)
    # Guard BEFORE the INSERT: NOT NULL columns without a DB default must carry
    # a value. Without this a body that only fills, say, `warehouse` reaches
    # asyncpg and surfaces as a raw NotNullViolation dump ("null value in
    # column id_item ...") mislabelled kode/data duplikat by the handler below.
    missing = [
        col.name for col in tbl.c
        if not col.nullable and col.default is None and col.server_default is None
        and (clean.get(col.name) is None
             or (isinstance(clean.get(col.name), str) and not clean[col.name].strip()))
    ]
    if missing:
        raise ApiLogicError(f"kolom wajib belum diisi: {', '.join(missing)}")
    try:
        await session.execute(insert(tbl).values(**clean))
    except IntegrityError as e:
        # asyncpg raises at execute(), not commit() — commit_or_400 alone
        # would never see it. Common here: the id collides with a soft-deleted
        # row (status_data=0) that still holds the PK.
        await session.rollback()
        detail = getattr(e.orig, "as_string", lambda: str(e))()
        if getattr(e.orig, "sqlstate", "") == "23502":  # not_null_violation
            raise ApiLogicError(f"kolom wajib kosong: {detail}") from e
        raise ApiLogicError(f"kode/data duplikat: {detail}") from e
    return clean


async def clear_details(session, table: str, id_col: str, ident: str, kantor: str, cabang: str) -> int:
    tbl = await get_table(table)
    conds = [tbl.c.id_kantor == kantor, tbl.c[id_col] == ident]
    res = await session.execute(tbl.delete().where(*conds))
    return res.rowcount


# ---------- error->HTTP bridge (used by routers) ----------

async def commit_or_400(session):
    """Commit; map duplicate-key etc. to legacy-style 400 messages."""
    from sqlalchemy.exc import IntegrityError

    try:
        await session.commit()
    except IntegrityError as e:
        await session.rollback()
        raise ApiLogicError(f"database rejected the row: {e.orig}") from e
