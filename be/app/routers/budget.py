"""Department Budget + Department Opening Balance — port of legacy
Pages/Registration/Department/SetupBudget.aspx + DepartmentOpeningBalance.aspx.

SP legacy yang diport (logika ditulis ulang di Python; remake tidak pernah
CALL prosedur — lihat core/service.py):
  department_budget_display             -> GET  /setup/budget
  department_budget_create              -> POST /setup/budget/rows
  (tidak ada SP update legacy)          -> PUT    /setup/budget/rows        (deviasi, lihat bawah)
  (per baris; legacy cuma delete_all)   -> DELETE /setup/budget/rows
  department_budget_delete_all          -> POST /setup/budget/rows/delete-all
  department_budget_otorisasi           -> POST /setup/budget/authorize
  department_opening_balance_display    -> GET  /setup/dept-openings
  department_opening_balance_create     -> POST /setup/dept-openings/rows
  (tidak ada SP update legacy)          -> PUT    /setup/dept-openings/rows  (deviasi)
  (per baris; legacy cuma delete_all)   -> DELETE /setup/dept-openings/rows
  department_opening_balance_delete_all -> POST /setup/dept-openings/rows/delete-all
  department_opening_balance_otorisasi  -> POST /setup/dept-openings/authorize

Pilihan path: di bawah /setup/* (BUKAN /budget/*) — core/access.py memetakan
modul ACL dari segmen path pertama, jadi jalur ini otomatis ikut ACL modul
setup (read=1/write=2) + gerbang otorisasi level-3 untuk path yang berakhir
'/authorize'. Selaras juga dengan entri sidebar (/setup/budget,
/setup/dept-openings).

Kedudukan budget_type (hasil investigasi .cs + dump SP): halaman legacy
SetupBudget.aspx.cs TIDAK PERNAH mengirim @BudgetType (grep 'BudgetType' di
seluruh Pages/: nol) sehingga SP create menyimpan nilai default parameter —
effectively satu nilai (0). Pemisahan seksi Income/Cost/Expanse di UI legacy
dipetakan lewat account_class akun GL (combo FieldName3='AccountClass',
SearchData3 = 1..6), BUKAN lewat kolom budget_type. Remake: kolom tetap ikut
PK (NOT NULL), pakai konstanta 0; API menerima budget_type opsional (default
0) supaya compatible-if-needed, TIDAK ditampilkan di FE.

gl_account menyimpan account_no setup_gl_master — join legacy:
a.gl_account = sgm.account_no (bukan kode internal lain).

PK (dua tabel TIDAK punya surrogate id) — identitas baris:
  department_budget           (id_kantor, id_cabang, id_department,
                               gl_account, budget_type, year, month)
  department_opening_balance  (id_kantor, id_cabang, id_department,
                               opening_balance_date, gl_account)

Perilaku legacy yang dipertahankan:
  * guard duplikat create budget scopenya (kantor, cabang, department,
    gl_account, year, month) TANPA budget_type — persis SELECT COUNT di
    department_budget_create (PK memang memasukkan budget_type; create SP
    legacy tidak — quirky, tapi dipertahankan: satu akun tetap cuma boleh
    satu baris per bulan per department).
  * create opening balance: guard duplikat PK penuh
    (department, opening_balance_date, gl_account).
  * otorisasi budget per (department, year, month) — set status_otorisasi
    semua baris yang cocok filter.

Deviasi remake (disengaja, lebih ketat/lebih jelas dari legacy):
  * baris status_otorisasi=1 TERKUNCI: PUT, DELETE, delete-all, dan
    otorisasi-ulang (status=1 lagi) ditolak — harus unauthorize (status=0)
    dulu. Legacy tidak menjaga apa pun (delete_all atas baris terotorisasi
    lolos, dan save ulang = delete_all+create jadi budget terotorisasi bisa
    ditulis diam-diam).
  * delete_all legacy = hard DELETE; remake soft-delete (status_data=0 +
    audit) sesuai kontrak service. create ulang utk key yang pernah
    soft-delete menghidupkan kembali barisnya (revive), bukan menabrak PK.
  * delete_all/otorisasi opening-balance legacy discoping otomatis ke window
    FOM..EOM system_date (hanya baris di periode aktif). Remake membuang
    window magic itu: delete_all menghapus SEMUA baris department tsb,
    otorisasi menyetatus SEMUA baris department tsb.
  * delete_all budget legacy discoping ke satu bulan (BudgetMonth); remake
    bikin month opsional — tanpa month = setahun penuh (tombol FE "Hapus
    Semua Setahun"). Dengan month terisi, perilaku legacy persis.
  * otorisasi legacy menulis otorisasi_date/user walau status=0; remake ikut
    konvensi service.set_authorized (status=0 -> date/user di-NULL-kan).
  * PUT tidak ada padanannya di legacy (grid disimpan ulang via
    delete_all+create). PUT yang disediakan hanya mengubah nominal
    (budget/balance) — kolom identitas tetap sebagai locator baris.
  * list budget membuka lebar FieldName combo legacy (IDDepartment/All/
    AllAktif/StatusOtorisasi x AccountClass/AccountFlag/BudgetType): FE
    memakai filter langsung year/month/dept; q1 = ILIKE gl_account.
  * register_io TIDAK dipasang: export xlsx generik /io tidak dirancang utk
    tabel PK-composite tanpa id column (lihat pola single-id di setup.py).
"""
from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.metadata import get_table
from ..core.params import map_payload
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    as_date,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    row_to_json,
)

router = APIRouter()

BUDGET_TABLE = "department_budget"
OPENING_TABLE = "department_opening_balance"

BUDGET_ID_COLS = ("id_department", "gl_account", "budget_type", "year", "month")
OPENING_ID_COLS = ("id_department", "opening_balance_date", "gl_account")


# ------------------------------------------------------------------ shared bits

async def _gl_names(session, kantor: str, accounts: set[str]) -> dict[str, str]:
    """gl_account(=account_no) -> account_name, utk dekorasi baris list."""
    if not accounts:
        return {}
    sg = await get_table("setup_gl_master")
    res = await session.execute(
        select(sg.c.account_no, sg.c.account_name).where(
            sg.c.id_kantor == kantor, sg.c.account_no.in_(accounts)
        )
    )
    return {str(r._mapping.account_no): r._mapping.account_name for r in res}


def _clean_id(values: dict, cols: tuple[str, ...]) -> dict:
    """Nilai locator baris (bagian PK) — string di-strip, tanggal dinormal."""
    out: dict = {}
    for c in cols:
        v = values.get(c)
        if c == "opening_balance_date":
            v = as_date(v)
            if v is None:
                raise ApiLogicError("opening_balance_date wajib diisi (format yyyy-mm-dd)")
        elif c == "budget_type":
            try:
                v = int(v or 0)
            except (TypeError, ValueError):
                raise ApiLogicError("budget_type harus integer (default 0)")
        elif c in ("year", "month"):
            try:
                v = int(v)
            except (TypeError, ValueError):
                raise ApiLogicError(f"{c} wajib diisi sebagai angka")
            if c == "year" and not 1900 <= v <= 9999:
                raise ApiLogicError("year tidak valid (1900..9999)")
            if c == "month" and not 1 <= v <= 12:
                raise ApiLogicError("month harus 1..12")
        else:
            v = str(v or "").strip()
            if not v:
                raise ApiLogicError(f"field '{c}' wajib diisi")
        out[c] = v
    return out


def _opt_year_month(body: dict) -> tuple[int, int | None]:
    """Filter (year, month|None) utk delete-all/otorisasi budget.
    month kosong -> None (= semua bulan setahun)."""
    try:
        year = int(body.get("year"))
    except (TypeError, ValueError):
        raise ApiLogicError("year wajib diisi sebagai angka (4 digit)")
    if not 1900 <= year <= 9999:
        raise ApiLogicError("year tidak valid (1900..9999)")
    raw = body.get("month")
    if raw in (None, "", 0):  # 0 ikut dianggap "semua bulan" (list FE pakai 0)
        return year, None
    try:
        month = int(raw)
    except (TypeError, ValueError):
        raise ApiLogicError("month harus 1..12 (kosongkan utk semua bulan)")
    if not 1 <= month <= 12:
        raise ApiLogicError("month harus 1..12")
    return year, month


def _status(body: dict) -> int:
    status = int(body.get("status", 1))
    if status not in (0, 1):
        raise ApiLogicError("status harus 0 atau 1")
    return status


async def _authorize_guard(session, tbl, conds, status: int, scope_msg: str, user: dict) -> int:
    """Update status_otorisasi utk semua baris yang cocok `conds` + guard:
      * status=1  -> tolak kalau SEMUA baris sasaran sudah terotorisasi
        ("otorisasi-ulang" ditolak; sebagian 0 -> jalan terus, set semua 1);
      * status=0  -> tolak kalau belum ada satu pun yang terotorisasi.
    Deviasi tanggal/user: ikut konvensi service — status=0 men-NULL-kan
    otorisasi_date/user (legacy tetap menulis walau batal). Return rowcount."""
    rows = (await session.execute(select(tbl.c.status_otorisasi).where(*conds))).all()
    if not rows:
        raise ApiLogicError("Tidak ada baris pada " + scope_msg)
    auth = sum(1 for r in rows if int(r._mapping.status_otorisasi or 0) == 1)
    if status == 1 and auth == len(rows):
        raise ApiLogicError(f"{scope_msg} sudah diautorisasi semua — batalkan otorisasi dulu untuk mengubah")
    if status == 0 and auth == 0:
        raise ApiLogicError(f"{scope_msg} belum diautorisasi — tidak ada yang perlu dibatalkan")
    now = dt.datetime.now()
    res = await session.execute(
        update(tbl).where(*conds).values(
            status_otorisasi=status,
            otorisasi_date=now if status == 1 else None,
            otorisasi_user=user["sub"] if status == 1 else None,
            update_user=user["sub"],
            update_date=now,
        )
    )
    return int(res.rowcount or 0)


# ====================================================== department_budget ===

@router.get("/setup/budget")
async def budget_list(
    id_department: str = Query("", description="filter department (kosong = semua)"),
    year: int = Query(0, description="filter tahun (0 = semua)"),
    month: int = Query(0, ge=0, le=12, description="filter bulan 1..12 (0 = semua)"),
    q1: str = Query("", description="ILIKE gl_account"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_budget_display (combo FieldName legacy diperlebar jadi filter
    eksplisit). Baris didekorasi account_name (join legacy a.gl_account =
    sgm.account_no). Hanya status_data=1 AND status_aktif=1 — sama dgn combo
    AllAktif legacy; baris dihapus (status_data=0) tidak pernah tampil."""
    kantor, cabang = ctx(user)
    tbl = await get_table(BUDGET_TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
             tbl.c.status_data == 1, tbl.c.status_aktif == 1]
    if id_department:
        conds.append(tbl.c.id_department == id_department)
    if year:
        conds.append(tbl.c.year == year)
    if month:
        conds.append(tbl.c.month == month)
    if q1:
        conds.append(tbl.c.gl_account.ilike(f"%{q1}%"))
    total = await session.scalar(select(func.count()).select_from(tbl).where(*conds)) or 0
    res = await session.execute(
        select(tbl).where(*conds)
        .order_by(tbl.c.gl_account, tbl.c.year, tbl.c.month, tbl.c.budget_type)
        .limit(int(page_size)).offset((int(page) - 1) * int(page_size))
    )
    rows = [row_to_json(dict(r._mapping)) for r in res]
    names = await _gl_names(session, kantor, {str(r["gl_account"]) for r in rows})
    for r in rows:
        r["account_name"] = names.get(str(r["gl_account"]))
    return {"rows": rows, "total": int(total), "page": int(page),
            "page_size": int(page_size), "result_sets": 1}


@router.post("/setup/budget/rows")
async def budget_row_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_budget_create: {id_department, gl_account, year, month,
    budget, budget_type?=0, longitude?, latitude?}. Guard duplikat legacy
    TANPA budget_type (lihat header). Baris lama hasil soft-delete di-revive
    (legacy hard-delete jadi tidak pernah ada hantu PK)."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, BUDGET_TABLE, None)
    ident = _clean_id(values, BUDGET_ID_COLS)
    if values.get("budget") in (None, ""):
        raise ApiLogicError("budget (nominal) wajib diisi")

    tbl = await get_table(BUDGET_TABLE)
    pk_where = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                tbl.c.id_department == ident["id_department"],
                tbl.c.gl_account == ident["gl_account"],
                tbl.c.year == ident["year"], tbl.c.month == ident["month"]]
    existing = (await session.execute(select(tbl).where(*pk_where))).first()
    if existing is not None:
        if int(existing._mapping.status_data or 0) == 1:
            # guard legacy: tanpa filter status_data, TANPA budget_type
            raise ApiLogicError("Data department budget already exists.")
        await session.execute(
            update(tbl).where(*pk_where, tbl.c.status_data == 0).values(
                budget=values.get("budget"), status_aktif=1, status_data=1,
                delete_date=None, delete_user=None,
                update_user=user["sub"], update_date=dt.datetime.now(),
            )
        )
        await commit_or_400(session)
        return envelope(message="Baris lama (pernah dihapus) dihidupkan kembali.",
                        id_register=_budget_key(ident))

    await insert_row(session, BUDGET_TABLE, {
        "id_department": ident["id_department"],
        "gl_account": ident["gl_account"],
        "budget_type": ident["budget_type"],
        "year": ident["year"],
        "month": ident["month"],
        "budget": values.get("budget"),
        "longitude": values.get("longitude") or "",
        "latitude": values.get("latitude") or "",
    }, user)
    await commit_or_400(session)
    return envelope(id_register=_budget_key(ident))


def _budget_key(ident: dict) -> str:
    return (f"{ident['id_department']}/{ident['gl_account']}/"
            f"{ident['year']}-{ident['month']:02d}")


@router.put("/setup/budget/rows")
async def budget_row_update(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Deviasi: tidak ada SP update legacy (grid disimpan ulang via
    delete_all + create). PUT ini hanya mengubah nominal `budget`; kolom
    identitas (department/gl/type/year/month) adalah locator, tidak diganti.
    Baris terotorisasi DITOLAK (legacy membolehkan — deviasi, lihat header).
    Reset status_otorisasi=0 ala day-off tidak perlu: baris authorized tidak
    bisa disentuh sama sekali."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, BUDGET_TABLE, None)
    ident = _clean_id(values, BUDGET_ID_COLS)
    if values.get("budget") in (None, ""):
        raise ApiLogicError("budget (nominal) wajib diisi")

    tbl = await get_table(BUDGET_TABLE)
    row_where = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                 tbl.c.status_data == 1,
                 tbl.c.id_department == ident["id_department"],
                 tbl.c.gl_account == ident["gl_account"],
                 tbl.c.budget_type == ident["budget_type"],
                 tbl.c.year == ident["year"], tbl.c.month == ident["month"]]
    row = (await session.execute(select(tbl).where(*row_where))).first()
    if row is None:
        raise ApiLogicError("Baris budget tidak ditemukan")
    if int(row._mapping.status_otorisasi or 0) == 1:
        raise ApiLogicError("Baris sudah diautorisasi; batalkan otorisasi dulu sebelum mengubah")
    await session.execute(
        update(tbl).where(*row_where).values(
            budget=values.get("budget"),
            update_user=user["sub"], update_date=dt.datetime.now(),
        )
    )
    await commit_or_400(session)
    return envelope(id_register=_budget_key(ident))


@router.delete("/setup/budget/rows")
async def budget_row_delete(
    id_department: str = Query(...),
    gl_account: str = Query(...),
    year: int = Query(...),
    month: int = Query(..., ge=1, le=12),
    budget_type: int = Query(0),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Soft-delete satu baris budget (legacy hanya punya delete_all hard —
    penghapusan per baris adalah kemudahan remake). Guard authorized."""
    kantor, cabang = ctx(user)
    ident = _clean_id({"id_department": id_department, "gl_account": gl_account,
                       "budget_type": budget_type, "year": year, "month": month},
                      BUDGET_ID_COLS)
    tbl = await get_table(BUDGET_TABLE)
    row_where = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                 tbl.c.status_data == 1,
                 tbl.c.id_department == ident["id_department"],
                 tbl.c.gl_account == ident["gl_account"],
                 tbl.c.budget_type == ident["budget_type"],
                 tbl.c.year == ident["year"], tbl.c.month == ident["month"]]
    row = (await session.execute(select(tbl).where(*row_where))).first()
    if row is None:
        raise ApiLogicError("Baris budget tidak ditemukan")
    if int(row._mapping.status_otorisasi or 0) == 1:
        raise ApiLogicError("Baris sudah diautorisasi; batalkan otorisasi dulu sebelum menghapus")
    await session.execute(
        update(tbl).where(*row_where).values(
            status_data=0, delete_date=dt.datetime.now(), delete_user=user["sub"],
            update_user=user["sub"], update_date=dt.datetime.now(),
        )
    )
    await commit_or_400(session)
    return envelope(id_register=_budget_key(ident))


@router.post("/setup/budget/rows/delete-all")
async def budget_delete_all(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_budget_delete_all: {id_department, year, month?}.
    Deviasi: month opsional — kosong = SEMUA bulan setahun (legacy selalu
    satu bulan via BudgetMonth). Ditolak kalau ada baris terotorisasi di
    scope (legacy menghapus apa pun tanpa guard)."""
    kantor, cabang = ctx(user)
    department = str(body.get("id_department") or "").strip()
    if not department:
        raise ApiLogicError("id_department wajib diisi")
    year, month = _opt_year_month(body)

    tbl = await get_table(BUDGET_TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
             tbl.c.status_data == 1, tbl.c.id_department == department,
             tbl.c.year == year]
    if month is not None:
        conds.append(tbl.c.month == month)
    rows = (await session.execute(select(tbl.c.status_otorisasi).where(*conds))).all()
    if not rows:
        raise ApiLogicError("Tidak ada baris budget pada scope itu")
    n_auth = sum(1 for r in rows if int(r._mapping.status_otorisasi or 0) == 1)
    if n_auth:
        raise ApiLogicError(
            f"{n_auth} baris pada scope itu sudah diautorisasi — batalkan otorisasi dulu"
        )
    res = await session.execute(
        update(tbl).where(*conds).values(
            status_data=0, delete_date=dt.datetime.now(), delete_user=user["sub"],
            update_user=user["sub"], update_date=dt.datetime.now(),
        )
    )
    await commit_or_400(session)
    scope = f"{year}-{month:02d}" if month else str(year)
    return envelope(message=f"{int(res.rowcount or 0)} baris budget {department} {scope} dihapus")


@router.post("/setup/budget/authorize")
async def budget_authorize(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_budget_otorisasi: {id_department, year, month?, status}.
    month kosong -> semua bulan setahun (pelonggaran remake; legacy selalu
    per bulan). Guard otorisasi-ulang/unauthorize-noop lewat _authorize_guard."""
    kantor, cabang = ctx(user)
    department = str(body.get("id_department") or "").strip()
    if not department:
        raise ApiLogicError("id_department wajib diisi")
    year, month = _opt_year_month(body)
    status = _status(body)

    tbl = await get_table(BUDGET_TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
             tbl.c.status_data == 1, tbl.c.id_department == department,
             tbl.c.year == year]
    if month is not None:
        conds.append(tbl.c.month == month)
    scope = f"budget {department} {year}-{month:02d}" if month else f"budget {department} {year}"
    n = await _authorize_guard(session, tbl, conds, status, scope, user)
    await commit_or_400(session)
    verb = "diautorisasi" if status == 1 else "batal otorisasi"
    return envelope(message=f"{n} baris {verb}")


# ============================================ department_opening_balance ===

@router.get("/setup/dept-openings")
async def opening_list(
    id_department: str = Query("", description="filter department (kosong = semua)"),
    q1: str = Query("", description="ILIKE gl_account"),
    date_from: str = Query("", alias="from", description="yyyy-mm-dd inklusif"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd inklusif"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_opening_balance_display (FieldName combo legacy -> filter
    eksplisit). Dekorasi account_name ala display legacy (join gl_account =
    account_no). Hanya status_data=1 AND status_aktif=1."""
    kantor, cabang = ctx(user)
    tbl = await get_table(OPENING_TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
             tbl.c.status_data == 1, tbl.c.status_aktif == 1]
    if id_department:
        conds.append(tbl.c.id_department == id_department)
    if q1:
        conds.append(tbl.c.gl_account.ilike(f"%{q1}%"))
    if date_from:
        conds.append(tbl.c.opening_balance_date >= as_date(date_from))
    if date_to:
        conds.append(tbl.c.opening_balance_date <= as_date(date_to))
    total = await session.scalar(select(func.count()).select_from(tbl).where(*conds)) or 0
    res = await session.execute(
        select(tbl).where(*conds)
        .order_by(tbl.c.opening_balance_date, tbl.c.gl_account)
        .limit(int(page_size)).offset((int(page) - 1) * int(page_size))
    )
    rows = [row_to_json(dict(r._mapping)) for r in res]
    names = await _gl_names(session, kantor, {str(r["gl_account"]) for r in rows})
    for r in rows:
        r["account_name"] = names.get(str(r["gl_account"]))
    return {"rows": rows, "total": int(total), "page": int(page),
            "page_size": int(page_size), "result_sets": 1}


def _opening_key(ident: dict) -> str:
    d = ident["opening_balance_date"]
    return f"{ident['id_department']}/{ident['gl_account']}/{d.isoformat() if d else ''}"


@router.post("/setup/dept-openings/rows")
async def opening_row_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_opening_balance_create: {id_department, gl_account,
    opening_balance_date, balance}. Guard duplikat PK penuh — legacy
    'Data department opening balance already exists.' Soft-deleted key
    di-revive (lihat header)."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, OPENING_TABLE, None)
    ident = _clean_id(values, OPENING_ID_COLS)
    if values.get("balance") in (None, ""):
        raise ApiLogicError("balance (saldo) wajib diisi")

    tbl = await get_table(OPENING_TABLE)
    pk_where = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                tbl.c.id_department == ident["id_department"],
                tbl.c.gl_account == ident["gl_account"],
                tbl.c.opening_balance_date == ident["opening_balance_date"]]
    existing = (await session.execute(select(tbl).where(*pk_where))).first()
    if existing is not None:
        if int(existing._mapping.status_data or 0) == 1:
            raise ApiLogicError("Data department opening balance already exists.")
        await session.execute(
            update(tbl).where(*pk_where, tbl.c.status_data == 0).values(
                balance=values.get("balance"), status_aktif=1, status_data=1,
                delete_date=None, delete_user=None,
                update_user=user["sub"], update_date=dt.datetime.now(),
            )
        )
        await commit_or_400(session)
        return envelope(message="Baris lama (pernah dihapus) dihidupkan kembali.",
                        id_register=_opening_key(ident))

    await insert_row(session, OPENING_TABLE, {
        "id_department": ident["id_department"],
        "gl_account": ident["gl_account"],
        "opening_balance_date": ident["opening_balance_date"],
        "balance": values.get("balance"),
        "longitude": values.get("longitude") or "",
        "latitude": values.get("latitude") or "",
    }, user)
    await commit_or_400(session)
    return envelope(id_register=_opening_key(ident))


@router.put("/setup/dept-openings/rows")
async def opening_row_update(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Deviasi remake (tidak ada SP update legacy): PUT hanya mengubah
    `balance`. Tanggal & akun adalah bagian PK -> tidak diganti (mau ganti
    tanggal/akun: hapus baris lalu tambah baru). Baris terotorisasi ditolak."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, OPENING_TABLE, None)
    ident = _clean_id(values, OPENING_ID_COLS)
    if values.get("balance") in (None, ""):
        raise ApiLogicError("balance (saldo) wajib diisi")

    tbl = await get_table(OPENING_TABLE)
    row_where = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                 tbl.c.status_data == 1,
                 tbl.c.id_department == ident["id_department"],
                 tbl.c.gl_account == ident["gl_account"],
                 tbl.c.opening_balance_date == ident["opening_balance_date"]]
    row = (await session.execute(select(tbl).where(*row_where))).first()
    if row is None:
        raise ApiLogicError("Baris opening balance tidak ditemukan")
    if int(row._mapping.status_otorisasi or 0) == 1:
        raise ApiLogicError("Baris sudah diautorisasi; batalkan otorisasi dulu sebelum mengubah")
    await session.execute(
        update(tbl).where(*row_where).values(
            balance=values.get("balance"),
            update_user=user["sub"], update_date=dt.datetime.now(),
        )
    )
    await commit_or_400(session)
    return envelope(id_register=_opening_key(ident))


@router.delete("/setup/dept-openings/rows")
async def opening_row_delete(
    id_department: str = Query(...),
    gl_account: str = Query(...),
    opening_balance_date: str = Query(..., description="yyyy-mm-dd"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Soft-delete satu baris opening balance (legacy cuma punya delete_all
    hard). Guard authorized."""
    kantor, cabang = ctx(user)
    ident = _clean_id({"id_department": id_department, "gl_account": gl_account,
                       "opening_balance_date": opening_balance_date}, OPENING_ID_COLS)
    tbl = await get_table(OPENING_TABLE)
    row_where = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                 tbl.c.status_data == 1,
                 tbl.c.id_department == ident["id_department"],
                 tbl.c.gl_account == ident["gl_account"],
                 tbl.c.opening_balance_date == ident["opening_balance_date"]]
    row = (await session.execute(select(tbl).where(*row_where))).first()
    if row is None:
        raise ApiLogicError("Baris opening balance tidak ditemukan")
    if int(row._mapping.status_otorisasi or 0) == 1:
        raise ApiLogicError("Baris sudah diautorisasi; batalkan otorisasi dulu sebelum menghapus")
    await session.execute(
        update(tbl).where(*row_where).values(
            status_data=0, delete_date=dt.datetime.now(), delete_user=user["sub"],
            update_user=user["sub"], update_date=dt.datetime.now(),
        )
    )
    await commit_or_400(session)
    return envelope(id_register=_opening_key(ident))


@router.post("/setup/dept-openings/rows/delete-all")
async def opening_delete_all(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_opening_balance_delete_all: {id_department}.
    Deviasi besar (sengaja): legacy discoping ke window FOM..EOM system_date
    (cuma baris di bulan periode aktif yang hilang). Remake menghapus SEMUA
    baris (non-authorized) department tsb — lebih bisa diprediksi user."""
    kantor, cabang = ctx(user)
    department = str(body.get("id_department") or "").strip()
    if not department:
        raise ApiLogicError("id_department wajib diisi")

    tbl = await get_table(OPENING_TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
             tbl.c.status_data == 1, tbl.c.id_department == department]
    rows = (await session.execute(select(tbl.c.status_otorisasi).where(*conds))).all()
    if not rows:
        raise ApiLogicError(f"Tidak ada baris opening balance untuk department {department}")
    n_auth = sum(1 for r in rows if int(r._mapping.status_otorisasi or 0) == 1)
    if n_auth:
        raise ApiLogicError(
            f"{n_auth} baris department ini sudah diautorisasi — batalkan otorisasi dulu"
        )
    res = await session.execute(
        update(tbl).where(*conds).values(
            status_data=0, delete_date=dt.datetime.now(), delete_user=user["sub"],
            update_user=user["sub"], update_date=dt.datetime.now(),
        )
    )
    await commit_or_400(session)
    return envelope(message=f"{int(res.rowcount or 0)} baris opening balance {department} dihapus")


@router.post("/setup/dept-openings/authorize")
async def opening_authorize(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """department_opening_balance_otorisasi: {id_department, status}.
    Legacy discoping ke window FOM..EOM (lihat header); remake menyetatus
    SEMUA baris department tsb. Guard otorisasi-ulang via _authorize_guard."""
    kantor, cabang = ctx(user)
    department = str(body.get("id_department") or "").strip()
    if not department:
        raise ApiLogicError("id_department wajib diisi")
    status = _status(body)

    tbl = await get_table(OPENING_TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
             tbl.c.status_data == 1, tbl.c.id_department == department]
    n = await _authorize_guard(session, tbl, conds, status, f"opening balance {department}", user)
    await commit_or_400(session)
    verb = "diautorisasi" if status == 1 else "batal otorisasi"
    return envelope(message=f"{n} baris {verb}")
