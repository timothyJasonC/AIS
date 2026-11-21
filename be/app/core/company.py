"""Multi-company helpers (Odoo-style "active company").

In this schema a COMPANY is `id_kantor`; its branches are the
`setup_kantor` rows (id_cabang) under that kantor. Nothing in the service
layer takes a company parameter — every query is scoped by the
id_kantor/id_cabang baked into the caller's JWT (core/service.ctx), and
insert_row defaults id_kantor from the same claims. So "switch company"
never touches a query: it re-issues the token with the other kantor and
every model automatically reads/writes the new company (that is also how
"new rows default to the active company" comes for free).

The "company row" shown to users is the HEAD branch: the row with the
lowest id_cabang per kantor (legacy convention: 000001, id_cabang_induk '').
"""
from __future__ import annotations

import datetime as dt

from sqlalchemy import func, insert, select

from .config import settings
from .metadata import get_table
from .seed import _seed_coa, _seed_employee_types, _seed_period
from .service import ApiLogicError

HQ_CABANG = "000001"  # head-office branch code every company starts with


async def _kantor_rows(session, kantor: str | None = None):
    sk = await get_table("setup_kantor")
    conds = [sk.c.status_data == 1]
    if kantor is not None:
        conds.append(sk.c.id_kantor == kantor)
    return (
        await session.execute(
            select(sk.c.id_kantor, sk.c.id_cabang, sk.c.nama_kantor, sk.c.status_aktif)
            .where(*conds)
            .order_by(sk.c.id_kantor, sk.c.id_cabang)
        )
    ).all()


async def company_name(session, kantor: str) -> str:
    """Display name of a company = nama_kantor of its head branch; falls
    back to the kantor code when the row/name is missing (never crashes a
    report render)."""
    for r in await _kantor_rows(session, kantor):
        if r.nama_kantor:
            return str(r.nama_kantor)
    return kantor


async def list_companies(session) -> list[dict]:
    """One row per company (distinct id_kantor), name from the head branch,
    branch count and an active flag (head branch status_aktif)."""
    out: dict[str, dict] = {}
    for r in await _kantor_rows(session):
        c = out.get(r.id_kantor)
        if c is None:
            out[r.id_kantor] = c = {
                "id_kantor": r.id_kantor,
                "nama_kantor": str(r.nama_kantor or ""),
                "id_cabang_head": r.id_cabang,
                "status_aktif": 1 if r.status_aktif == 1 else 0,
            }
        if not c["nama_kantor"] and r.nama_kantor:
            c["nama_kantor"] = str(r.nama_kantor)
    return sorted(out.values(), key=lambda c: c["id_kantor"])


async def resolve_cabang(session, kantor: str, preferred_cabang: str) -> str:
    """Pick the branch to carry when switching to `kantor`: keep the
    caller's own branch code when it also exists (active) in the target
    company, otherwise fall to its head/lowest active branch."""
    rows = [r for r in await _kantor_rows(session, kantor) if r.status_aktif == 1] \
        or [r for r in await _kantor_rows(session, kantor)]
    if not rows:
        raise ApiLogicError(f"company {kantor} not found")
    by_code = {r.id_cabang: r for r in rows}
    if preferred_cabang in by_code:
        return preferred_cabang
    return rows[0].id_cabang  # already ordered by id_cabang -> head branch


async def _next_kantor_code(session) -> str:
    """Company code = max numeric id_kantor + 1, zero-padded to 8 (follows
    the seeded '02040001' pattern; includes soft-deleted rows so a code is
    never reused)."""
    sk = await get_table("setup_kantor")
    codes = (await session.execute(
        select(func.distinct(sk.c.id_kantor))
    )).scalars().all()
    nums = [int(c) for c in codes if str(c).isdigit()]
    nxt = (max(nums) + 1) if nums else int(settings.default_id_kantor)
    return str(nxt).rjust(8, "0")


async def create_company(session, user: dict, body: dict) -> str:
    """Create a new company: head branch row (id_cabang 000001) + the same
    per-kantor bootstrap the startup seed runs (period windows, default COA,
    employee types). ref_sys id counters self-create on first use, so no
    counter seeding is needed. Returns the new id_kantor."""
    nama = str(body.get("nama_kantor", "") or "").strip()
    if not nama:
        raise ApiLogicError("field 'nama_kantor' is required")
    kantor = str(body.get("id_kantor", "") or "").strip() or await _next_kantor_code(session)

    sk = await get_table("setup_kantor")
    if await session.scalar(select(func.count()).select_from(sk)
                            .where(sk.c.id_kantor == kantor)):
        raise ApiLogicError(f"company {kantor} already exists")

    now = dt.datetime.now()
    await session.execute(insert(sk).values(
        id_kantor=kantor, id_cabang=HQ_CABANG, id_cabang_induk="",
        nama_kantor=nama,
        alamat=str(body.get("alamat", "") or ""),
        dati2=str(body.get("dati2", "") or ""),
        kodepos=str(body.get("kodepos", "") or ""),
        id_negara=str(body.get("id_negara", "") or "ID"),
        npwp=str(body.get("npwp", "") or ""),
        no_telp=str(body.get("no_telp", "") or ""),
        no_fax=str(body.get("no_fax", "") or ""),
        email=str(body.get("email", "") or ""),
        status_aktif=1, tanggal_aktif=dt.date.today(),
        status_otorisasi=1, status_data=1,
        create_date=now, create_user=user["sub"],
        update_date=now, update_user=user["sub"],
    ))
    # same bootstrap the startup seed runs for every kantor (core/seed.py)
    await _seed_period(session, {kantor})
    await _seed_coa(session, {kantor})
    await _seed_employee_types(session, {kantor})
    return kantor
