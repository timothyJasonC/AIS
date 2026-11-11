"""Generic Import/Export for every registered list (core/registry.py).

  GET  /io/entities           -> entities that support io (FE shows buttons)
  GET  /io/export?path=&...   -> xlsx of ALL filtered rows (grid projection)
  GET  /io/template?path=     -> xlsx: header row = importable columns + Info sheet
  POST /io/preview (multipart)-> DRY-RUN: parse xlsx, validate every row against
                                 the table, decide insert/update per the
                                 insert/update checklist, return token + verdicts
  POST /io/commit {token}     -> apply the previewed rows (savepoint per row,
                                 partial success reported per row)

Accounting-specific guards (the "pengecekan sendiri" so imports can't create
multi-records):
  * COA setup_gl_master: PK carries reg_no, so existence is matched on
    account_no itself — insert mode REFUSES a second row for an existing
    account (message tells you to use update), updates target the live reg_no,
    and new accounts get reg_no assigned like the legacy SP (pre_create).
  * journals live in routers/journal.py (anti double-posting per no_package /
    identical active leg), not here.
Document entities (header+detail) are export-only — a flat sheet can't carry
lines + posting side effects.
"""
import datetime as dt
import io as _io
import secrets
import time
from decimal import Decimal, InvalidOperation

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Query, Response, UploadFile
from openpyxl import Workbook
from openpyxl.styles import Font
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.access import RANK_LABEL, can as access_can, load_levels, module_for_api_path
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.registry import IO_REGISTRY
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    ctx,
    envelope,
    insert_row,
    list_rows,
    row_to_json,
    update_row,
)
from ..core.uploadgrid import read_grid
from .setup import _list, pre_create

router = APIRouter()

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
EXPORT_CAP = 20000
TOKEN_TTL = 900  # minutes between preview and commit
PENDING: dict[str, dict] = {}  # token -> {path, rows, user_sub, created}

# never importable/exportable: multi-tenant + audit + lifecycle columns
NEVER = {"id_kantor", "id_cabang", "create_date", "create_user", "update_date",
         "update_user", "delete_date", "delete_user", "status_data"}
# importable-only exclusions (auto-maintained / assigned by the service layer)
NO_IMPORT = NEVER | {"status_otorisasi", "status_aktif", "reg_no", "account_no_flag"}


def _short_err(ex: Exception) -> str:
    if isinstance(ex, ApiLogicError):
        return ex.message
    s = str(ex)
    if "duplicate key" in s or "UniqueViolation" in s:
        return "kode duplikat — sudah ada record dengan id sama"
    if "violates not-null" in s or "NotNullViolation" in s:
        return "kolom wajib kosong (ditolak database)"
    return s.split("\n")[0][:200]


def _entry(path: str) -> dict:
    e = IO_REGISTRY.get(path)
    if not e:
        raise HTTPException(status_code=404, detail=f"import/export not registered for {path!r}")
    return e


async def _io_guard(user: dict, entity_path: str, rank: int, session: AsyncSession) -> None:
    """/api/io/* is exempt from the path-prefix middleware (the entity is a
    query/form parameter here), so the module ACL is checked per entity:
    export=read, import(write)=write."""
    if user.get("role") == "admin":
        return
    module = module_for_api_path(entity_path)
    if module is None:
        return
    levels = await load_levels(session, user.get("sub", ""))
    if not access_can(levels, module, rank):
        raise HTTPException(status_code=403, detail=(
            f"Anda tidak punya akses modul '{module}' "
            f"(butuh level '{RANK_LABEL[rank]}') untuk operasi import/export ini"
        ))


def _importable_cols(e: dict, tbl) -> list[str]:
    cols = [e["id_col"]]
    for c in (e["list_cols"] or tuple(tbl.c.keys())):
        if c in tbl.c and c not in NO_IMPORT and c != e["id_col"]:
            cols.append(c)
    return cols


def _required_cols(e: dict, tbl, cols: list[str]) -> list[str]:
    req = [c for c in e["required"] if c in cols]
    for c in cols:
        col = tbl.c[c]
        if col.nullable is False and col.default is None and col.server_default is None \
                and c not in req:
            req.append(c)
    return req


# ---------------------------------------------------------------- xlsx helpers

def _resp(wb: Workbook, filename: str) -> Response:
    buf = _io.BytesIO()
    wb.save(buf)
    return Response(
        content=buf.getvalue(), media_type=XLSX_MIME,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _sheet(wb: Workbook, title: str, cols: list[str], rows: list[dict]) -> None:
    ws = wb.create_sheet(title) if wb.sheetnames != ["Sheet"] else wb.active
    ws.title = title
    ws.append(cols)
    for c in ws[1]:
        c.font = Font(bold=True)
    ws.freeze_panes = "A2"
    for i, c in enumerate(cols, start=1):
        ws.column_dimensions[ws.cell(row=1, column=i).column_letter].width = \
            max(12, min(40, len(c) + 4))
    for r in rows:
        ws.append([r.get(c) for c in cols])


def _coerce(col, raw):
    """xlsx cell -> python value typed to the column; ApiLogicError on bad input."""
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None
    t = col.type
    if t.__class__.__name__ in ("Date",):
        if isinstance(raw, dt.datetime):
            return raw.date()
        if isinstance(raw, dt.date):
            return raw
        s = str(raw).strip()
        try:
            return dt.date.fromisoformat(s)
        except ValueError:
            try:  # dd/mm/yyyy — spreadsheet habit
                d, m, y = s.split("/")
                return dt.date(int(y), int(m), int(d))
            except ValueError:
                raise ApiLogicError(f"tanggal {s!r} tidak valid (pakai yyyy-mm-dd)")
    if t.__class__.__name__ in ("DateTime", "Timestamp"):
        if isinstance(raw, dt.datetime):
            return raw
        if isinstance(raw, dt.date):
            return dt.datetime(*raw.timetuple()[:6])
        try:
            return dt.datetime.fromisoformat(str(raw).strip())
        except ValueError:
            raise ApiLogicError(f"tanggal/waktu {str(raw)!r} tidak valid")
    if t.__class__.__name__ in ("Numeric",):
        try:
            return Decimal(str(raw).strip())
        except InvalidOperation:
            raise ApiLogicError(f"angka {str(raw)!r} tidak valid (tanpa pemisah ribuan)")
    if t.__class__.__name__ in ("Integer", "BigInteger", "SmallInteger"):
        try:
            return int(float(str(raw).strip()))
        except ValueError:
            raise ApiLogicError(f"angka bulat {str(raw)!r} tidak valid")
    s = str(raw).strip()
    if getattr(t, "length", None) and len(s) > t.length:
        raise ApiLogicError(f"terlalu panjang maks {t.length}: {s[:30]!r}...")
    return s


# --------------------------------------------------------------------- routes

@router.get("/io/entities")
async def io_entities(user: dict = Depends(get_current_user)):
    return {"rows": [{"path": p, "kind": e["kind"], "table": e["table"],
                      "allow_import": bool(e["allow_import"])}
                     for p, e in IO_REGISTRY.items()]}


async def _export_rows(e, tbl, kantor, cabang, q1, session) -> tuple[list[str], list[dict]]:
    """rows with the grid's own projection, all matching records (no paging)."""
    if e["kind"] == "doc":
        from ..core.doc_crud import _auto_list_cols, _base_conds, _only_cols
        spec = e["spec"]
        conds = _base_conds(spec, tbl, kantor, cabang)
        if q1:
            like_cols = _only_cols(tbl, [spec.id_col, *spec.search_cols])
            conds.append(or_(*[tbl.c[c].ilike(f"%{q1}%") for c in like_cols]))
        cols = list(_only_cols(tbl, spec.list_cols) if spec.list_cols
                     else _auto_list_cols(spec, tbl))
        res = await session.execute(
            select(*(tbl.c[c] for c in cols)).where(*conds)
            .order_by(tbl.c[spec.date_col].desc(), tbl.c[spec.id_col].desc())
            .limit(EXPORT_CAP)
        )
        return cols, [row_to_json(dict(r._mapping)) for r in res]
    if e["kind"] == "setup":
        rows, _ = await _list(e["table"], e["id_col"], e["name_col"], "All", q1, "",
                              kantor, cabang, session, kantor_only=not e["cabang_scoped"],
                              columns=e["list_cols"] or None, page=1, page_size=EXPORT_CAP)
    else:  # master
        data = await list_rows(session, e["table"], kantor, cabang, search_pairs=[],
                               hide_inactive=False, only_authorized=None,
                               cabang_scoped=e["cabang_scoped"], extra_where=None,
                               order_by=e["id_col"], columns=e["list_cols"] or None,
                               page=1, page_size=EXPORT_CAP)
        rows = data["rows"]
    cols = list(e["list_cols"]) or [c for c in tbl.c.keys() if c not in NEVER]
    return cols, rows


@router.get("/io/export")
async def io_export(
    path: str = Query(...),
    q1: str = Query(""),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    e = _entry(path)
    await _io_guard(user, path, 1, session)
    kantor, cabang = ctx(user)
    tbl = await get_table(e["table"])
    cols, rows = await _export_rows(e, tbl, kantor, cabang, q1, session)
    wb = Workbook()
    _sheet(wb, "Export", cols, rows)
    slug = path.strip("/").replace("/", "_")
    return _resp(wb, f"{slug}_{dt.date.today().isoformat()}.xlsx")


@router.get("/io/template")
async def io_template(
    path: str = Query(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    e = _entry(path)
    if not e["allow_import"]:
        raise ApiLogicError("entity ini hanya mendukung export")
    await _io_guard(user, path, 1, session)
    tbl = await get_table(e["table"])
    cols = _importable_cols(e, tbl)
    req = set(_required_cols(e, tbl, cols))
    wb = Workbook()
    _sheet(wb, "Import", cols, [])
    info = wb.create_sheet("Info")
    info.append(["kolom", "tipe", "wajib", "catatan"])
    for c in info[1]:
        c.font = Font(bold=True)
    for c in cols:
        t = tbl.c[c].type.__class__.__name__
        note = ""
        if t in ("Date",):
            note = "format yyyy-mm-dd"
        elif t in ("Numeric", "Integer", "BigInteger"):
            note = "angka polos (tanpa pemisah ribuan)"
        info.append([c, t, "wajib" if c in req else "", note])
    info.append([])
    info.append([
        "Upload menerima .xlsx ATAU .csv (pemisah koma atau titik-koma; untuk CSV baris 1 = header kolom).",
    ])
    info.append(["Isi sheet 'Import'; baris 1 = header kolom, jangan diubah."])
    info.append(["Kolom kosong = tidak diubah (update) / dibiarkan default (tambah baru)."])
    return _resp(wb, f"template_{path.strip('/').replace('/', '_')}.xlsx")


async def _find_existing(e, tbl, ident, kantor, cabang, session):
    """(found, gl_reg_no) — COA matched on account_no (its PK carries reg_no)."""
    if e["table"] == "setup_gl_master":
        conds = [tbl.c.id_kantor == kantor, tbl.c.account_no == ident, tbl.c.status_data == 1]
        row = (await session.execute(
            select(tbl.c.reg_no).where(*conds).order_by(tbl.c.reg_no).limit(1)
        )).first()
        return (row is not None), (row.reg_no if row else None)
    conds = [tbl.c.id_kantor == kantor, tbl.c[e["id_col"]] == ident, tbl.c.status_data == 1]
    if e["cabang_scoped"] and "id_cabang" in tbl.c:
        conds.append(tbl.c.id_cabang == cabang)
    row = (await session.execute(select(tbl).where(*conds).limit(1))).first()
    return (row is not None), None


@router.post("/io/preview")
async def io_preview(
    path: str = Form(...),
    mode_insert: str = Form("1"),
    mode_update: str = Form("0"),
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Dry-run: parse + validate every sheet row, decide insert/update/error.
    Nothing is written — commit applies the returned token."""
    e = _entry(path)
    if not e["allow_import"]:
        raise ApiLogicError("entity ini hanya mendukung export (punya baris detail)")
    await _io_guard(user, path, 2, session)
    insert_ok, update_ok = mode_insert == "1", mode_update == "1"
    if not insert_ok and not update_ok:
        raise ApiLogicError("centang minimal satu mode: tambah baru atau perbarui")
    tbl = await get_table(e["table"])
    content = await file.read()
    try:
        grid = read_grid(file.filename, content)
    except Exception:
        raise ApiLogicError("file bukan Excel (.xlsx) atau CSV yang valid")
    if not grid or not grid[0]:
        raise ApiLogicError("sheet pertama kosong / tanpa header")
    header = [str(h).strip() if h is not None else "" for h in grid[0]]
    canon, unknown = {}, []
    for i, h in enumerate(header):
        if not h:
            continue
        if h.lower() in tbl.c:
            canon[i] = h.lower()
        else:
            unknown.append(h)
    if e["id_col"] not in canon.values():
        raise ApiLogicError(f"file wajib punya kolom header '{e['id_col']}' (pakai template)")
    importable = _importable_cols(e, tbl)
    imp_set, req = set(importable), _required_cols(e, tbl, importable)
    kantor, cabang = ctx(user)

    verdicts, payload = [], []
    seen_ids: set[str] = set()
    counts = {"insert": 0, "update": 0, "error": 0}
    for n, raw_row in enumerate(grid[1:], start=2):
        if raw_row is None or all(v is None or (isinstance(v, str) and not v.strip())
                                  for v in raw_row):
            continue
        vals, errs = {}, []
        for i, col in canon.items():
            if col not in imp_set:
                errs.append(f"kolom '{col}' tidak boleh diimpor")
                continue
            try:
                vals[col] = _coerce(tbl.c[col], raw_row[i] if i < len(raw_row) else None)
            except ApiLogicError as ex:
                errs.append(ex.message)
        for c in req:
            if vals.get(c) in (None, ""):
                errs.append(f"kolom wajib '{c}' kosong")
        ident = str(vals.get(e["id_col"]) or "").strip()
        action = "error"
        reg_no = None
        if ident and not errs and ident in seen_ids:
            errs.append("duplikat dalam file yang sama (baris sebelumnya memakai id ini)")
        elif ident:
            seen_ids.add(ident)
        if ident and not errs:
            found, reg_no = await _find_existing(e, tbl, ident, kantor, cabang, session)
            coa = e["table"] == "setup_gl_master"
            if found:
                if update_ok:
                    action = "update"
                else:
                    action = "error"
                    errs.append("record sudah ada" +
                                (" — guard COA: 1 kode akun hanya 1 baris, centang 'Perbarui' "
                                 "bukan tambah" if coa else " — centang 'Perbarui' untuk update"))
            else:
                if insert_ok:
                    action = "insert"
                else:
                    action = "error"
                    errs.append("record belum ada — centang 'Tambah baru' untuk insert")
        elif not ident:
            errs.append(f"kolom '{e['id_col']}' kosong (penentu insert/update)")
        counts[action] += 1
        verdicts.append({"n": n, "id": ident, "action": action, "messages": errs})
        payload.append({"n": n, "id": ident, "action": action, "values": vals,
                        "reg_no": reg_no})
    token = secrets.token_urlsafe(9)
    PENDING[token] = {"path": path, "rows": payload, "user_sub": user.get("sub", ""),
                      "created": time.time()}
    return {"token": token, "unknown_columns": unknown, "rows": verdicts,
            "summary": counts}


@router.post("/io/commit")
async def io_commit(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    job = PENDING.pop(str(body.get("token") or ""), None)
    if not job:
        raise ApiLogicError("token validasi tidak ditemukan — jalankan 'Validasi' lagi")
    if job["user_sub"] != user.get("sub", ""):
        raise ApiLogicError("token validasi bukan milik user ini")
    if time.time() - job["created"] > TOKEN_TTL:
        raise ApiLogicError("token validasi kedaluwarsa — jalankan 'Validasi' lagi")
    e = _entry(job["path"])
    await _io_guard(user, job["path"], 2, session)
    tbl = await get_table(e["table"])
    kantor, cabang = ctx(user)
    results, done = [], {"insert": 0, "update": 0}
    for r in job["rows"]:
        if r["action"] not in ("insert", "update"):
            continue
        try:
            async with session.begin_nested():
                if r["action"] == "insert":
                    await pre_create(e["table"], r["values"], kantor, session)
                    await insert_row(session, e["table"], r["values"], user)
                else:
                    extra = ([tbl.c.reg_no == r["reg_no"]]
                             if r.get("reg_no") is not None else None)
                    await update_row(session, e["table"], e["id_col"], r["id"], r["values"],
                                     user, cabang_scoped=e["cabang_scoped"], extra_where=extra)
            done[r["action"]] += 1
            results.append({"n": r["n"], "id": r["id"], "ok": True, "action": r["action"]})
        except Exception as ex:  # per-row savepoint: one bad row never kills the batch
            results.append({"n": r["n"], "id": r["id"], "ok": False, "pesan": _short_err(ex)})
    await session.commit()
    return envelope(message=f"{done['insert']} tambah baru, {done['update']} diupdate",
                    rows=results)
