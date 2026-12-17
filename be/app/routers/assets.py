"""Fixed Assets (Aset Tetap) — master aset, akuisisi ber-jurnal, penyusutan
garis lurus (straight line) per bulan, dan disposisi.

Satu-satunya penulis GL adalah post_pairs/void_legs (core/posting.py) — tiap
baris master_transaksi adalah PASANGAN balance, jadi semua jurnal di modul ini
balance by construction:

  * Otorisasi   -> jurnal kode 'FAS' (paket FAS-nnnnn, ref_sys FASN):
        (master_acc debit, sumber_akun kredit @ acquisition_date)
    Unauthorize -> void_legs kode 'FAS' (edit/hapus hanya boleh saat aset
    belum berautorisasi).
  * Depresiasi bulanan -> SATU jurnal per aset, kode 'DEPR' (paket DEP-nnnnn,
        ref_sys DEPN): (beban_penyusutan debit, akumulasi_penyusutan kredit).
        Tanggal posting = min(akhir bulan, hari ini). Nominal = nilai bulanan
        ((perolehan - residu) / useful_life dalam BULAN), dibulatkan 2 desimal
        dan dibatasi sampai nilai susut tersisa — NBV tidak pernah turun di
        bawah nilai residu (aset jadi 'FULL'). Guard: satu DEPR aktif per aset
        per bulan.
  * Disposisi -> jurnal kode 'DSP' (paket DSP-nnnnn, ref_sys DISP). Disposal
        standar  DR Kas(price) + DR 1202(accum) + [DR 6102 rugi L | CR 4102
        laba G] = CR 1201(acq)  didekomposisi (greedy) jadi pasangan-pasangan
        balance yang total debit = total kredit DAN akun aset benar-benar
        keluar dari buku — kredit bersih 1201 = acq, debit bersih 1202 =
        accumulated (kebalikan persis posting FAS + seluruh DEPR), kas debit
        bersih = price, P&L: 4102 kredit = gain / 6102 debit = rugi. Urutan
        pasangan (nominal > 0 saja): (cash -> 1201 <= price), (cash -> 4102
        bila price > acq), (1202 -> 1201 <= accum vs sisa acq), (1202 -> 4102
        sisa akumulasi = komponen laba), (6102 -> 1201 = rugi). Setiap baris
        balance, tanpa akun perantara.
        Setelah posting: asset_status='DISPOSED' dan status_aktif=0 — BUKAN
        status_data=0, supaya jejak GL-nya tetap bisa ditelusuri.

Akun selalu divalidasi terhadap COA (setup_gl_master kantor, status_data=1,
header_status=0) dengan ApiLogicError berbahasa Indonesia.
"""
import calendar
from datetime import date, datetime

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from openpyxl import Workbook
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.accounts import AccountCtx
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.posting import post_pairs, void_legs
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    as_date,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    list_rows,
    row_to_json,
    set_authorized,
    soft_delete,
    update_row,
)
from ..core.uploadgrid import read_grid
from .io import _resp, _sheet, _short_err

router = APIRouter()

# Fallback akun susut/disposisi kini hidup di core/accounts.FIELDS (tier
# "default demo"): depreciation_expense 6103, accumulated_depreciation 1202,
# realized_gain_or_loss (laba disposisi) 4102, unrealized_gain_or_loss (rugi
# disposisi) 6102 — bisa digeser dari Setup > Akun Default / akun per aset.

FA_COLS = (
    "id_fixed_assets", "inventory_number", "inventory_name", "master_acc",
    "accumulated_depreciation_acc", "depreciation_expense_acc", "id_department",
    "classification", "asset_type", "useful_life", "acquisition_date",
    "acquisition_value", "residual_value", "start_date_amortization", "book_value",
    "asset_status", "deskripsi", "status_aktif", "status_otorisasi",
)


async def _coa(session, kantor: str) -> dict[str, dict]:
    sg = await get_table("setup_gl_master")
    res = await session.execute(
        select(sg.c.account_no, sg.c.account_name, sg.c.header_status).where(
            sg.c.id_kantor == kantor, sg.c.status_data == 1
        )
    )
    return {
        str(r._mapping.account_no).strip(): {
            "name": r._mapping.account_name,
            "header": int(r._mapping.header_status or 0),
        }
        for r in res
    }


def _check_acc(accounts: dict[str, dict], acc: str, label: str) -> None:
    info = accounts.get(acc)
    if info is None:
        raise ApiLogicError(f"akun GL '{acc}' ({label}) tidak dikenal untuk kantor ini")
    if info["header"]:
        raise ApiLogicError(
            f"akun GL '{acc}' ({label}) adalah akun induk (header) — pilih akun rincian"
        )


def _month_bounds(month: str) -> tuple[date, date]:
    try:
        y, m = (int(p) for p in str(month).strip().split("-"))
        start = date(y, m, 1)
    except ValueError:
        raise ApiLogicError(f"bulan {month!r} tidak valid (pakai format YYYY-MM)")
    last = calendar.monthrange(start.year, start.month)[1]
    return start, start.replace(day=last)


async def _get_asset(session, kantor: str, cabang: str, asset_id: str):
    fa = await get_table("fixed_assets")
    row = (await session.execute(
        select(fa).where(fa.c.id_kantor == kantor,
                         fa.c.id_fixed_assets == asset_id, fa.c.status_data == 1)
    )).first()
    if row is None:
        raise HTTPException(status_code=404, detail="aset tidak ditemukan")
    return dict(row._mapping)


async def _depr_sums(session, kantor: str, ids: list[str]) -> dict[str, float]:
    """SUM akumulasi penyusutan aktif (kumpulan pair DEPR) per aset — satu
    query grouped untuk seluruh halaman/preview."""
    if not ids:
        return {}
    mt = await get_table("master_transaksi")
    res = await session.execute(
        select(mt.c.no_dokumen, func.coalesce(func.sum(mt.c.nominal), 0).label("total"))
        .where(mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
               mt.c.kode_transaksi == "DEPR", mt.c.no_dokumen.in_(ids))
        .group_by(mt.c.no_dokumen)
    )
    return {str(r._mapping.no_dokumen): float(r._mapping.total or 0) for r in res}


def _depr_state(a: dict, accumulated: float) -> dict:
    """Dekorasi terhitung: accumulated, nilai bulanan, NBV, bulan susut, FULL."""
    acq = float(a.get("acquisition_value") or 0)
    residual = float(a.get("residual_value") or 0)
    life = int(a.get("useful_life") or 0)
    depreciable = acq - residual
    monthly = round(depreciable / life, 2) if (life >= 1 and depreciable > 0) else 0.0
    a["accumulated_depreciation"] = round(accumulated, 2)
    a["depreciable_value"] = round(max(depreciable, 0.0), 2)
    a["monthly_depreciation"] = monthly
    a["nbv"] = round(acq - accumulated, 2)
    a["depreciated_months"] = int(round(accumulated / monthly)) if monthly > 0 else 0
    a["fully_depreciated"] = bool(depreciable > 0 and accumulated >= depreciable - 0.005)
    return a


async def _preview_rows(session, kantor: str, cabang: str, month: str,
                        month_start: date, month_end: date) -> list[dict]:
    """Garis lurus per aset ACTIVE berautorisasi yang belum FULL dan belum ada
    DEPR aktif di bulan itu. Nominal dibulatkan dan dibatasi nilai susut
    tersisa (pair balance post_pairs tidak bisa memuat plug laba/rugi, jadi
    bulan terakhir memakai nilai tersisa, bukan bulanan penuh)."""
    fa = await get_table("fixed_assets")
    assets = [dict(r._mapping) for r in (await session.execute(
        select(fa).where(fa.c.id_kantor == kantor,
                         fa.c.status_data == 1, fa.c.status_otorisasi == 1,
                         fa.c.status_aktif == 1,
                         or_(fa.c.asset_status.is_(None), fa.c.asset_status != "JUAL",
                             fa.c.asset_status != "DISPOSED"))
    ))]
    ids = [a["id_fixed_assets"] for a in assets]
    sums = await _depr_sums(session, kantor, ids)
    done: set[str] = set()
    if ids:
        mt = await get_table("master_transaksi")
        res = await session.execute(
            select(mt.c.no_dokumen).where(
                mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
                mt.c.kode_transaksi == "DEPR",
                mt.c.tanggal_transaksi >= month_start, mt.c.tanggal_transaksi <= month_end,
                mt.c.no_dokumen.in_(ids),
            ).group_by(mt.c.no_dokumen)
        )
        done = {str(r._mapping.no_dokumen) for r in res}
    # fallback akun susut: aset > akun default global (Setup>Akun Default) >
    # demo COA. Divalidasi leaf di sini biar preview gak nampilin akun mati.
    acc_ctx = await AccountCtx.load(session, kantor)
    rows: list[dict] = []
    for a in assets:
        life = int(a.get("useful_life") or 0)
        acq = float(a.get("acquisition_value") or 0)
        residual = float(a.get("residual_value") or 0)
        if life < 1 or acq <= 0 or acq - residual <= 0:
            continue  # nol nilai susut -> skip
        aid = a["id_fixed_assets"]
        if aid in done:
            continue
        start = a.get("start_date_amortization") or a.get("acquisition_date")
        if start is not None and start > month_end:
            continue
        accumulated = sums.get(aid, 0.0)
        remaining = (acq - residual) - accumulated
        if remaining <= 0.005:
            continue  # sudah FULL
        monthly = round((acq - residual) / life, 2)
        amount = round(min(monthly, remaining), 2)
        if amount <= 0:
            continue
        rows.append({
            "id": aid,
            "name": a.get("inventory_name"),
            "monthly": monthly,
            "amount": amount,
            "accumulated": round(accumulated, 2),
            "nbv": round(acq - accumulated, 2),
            "nbv_after": round(acq - accumulated - amount, 2),
            "fully_this_month": amount >= remaining - 0.005,
            "expense_acc": str(a.get("depreciation_expense_acc") or "").strip()
                           or acc_ctx.resolve("depreciation_expense"),
            "accum_acc": str(a.get("accumulated_depreciation_acc") or "").strip()
                         or acc_ctx.resolve("accumulated_depreciation"),
        })
    return rows
# ----------------------------------------------------------------------- list/detail
# GET /assets?field2&q1&page&page_size — field2 mengikuti combo legacy setup:
#   AllAktif -> aktif + berautorisasi; StatusOtorisasi -> per q2; selainnya semua.
# Baris didekorasi accumulated/nbv/bulanan/bulan-susut/FULL dari SATU query
# grouped DEPR untuk seluruh halaman.

@router.get("/assets")
async def assets_list(
    field2: str = Query("All"),
    q1: str = Query(""),
    q2: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    only_authorized = None
    if field2 == "AllAktif":
        only_authorized = True
    elif field2 == "StatusOtorisasi" and q2 in ("0", "1"):
        only_authorized = q2 == "1"
    data = await list_rows(
        session, "fixed_assets", kantor, cabang,
        search_pairs=[("id_fixed_assets", q1), ("inventory_name", q1)],
        only_authorized=only_authorized,
        hide_inactive=(field2 != "All"),
        columns=FA_COLS, order_by="id_fixed_assets",
        page=page, page_size=page_size,
    )
    sums = await _depr_sums(session, kantor, [r["id_fixed_assets"] for r in data["rows"]])
    for r in data["rows"]:
        _depr_state(r, sums.get(str(r["id_fixed_assets"]), 0.0))
    return data


@router.get("/assets/depreciation/preview")
async def depreciation_preview(
    month: str = Query(..., description="YYYY-MM"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    month_start, month_end = _month_bounds(month)
    rows = await _preview_rows(session, kantor, cabang, month, month_start, month_end)
    return {"month": month, "rows": rows, "total": round(sum(r["amount"] for r in rows), 2)}


# ------------------------------------------------------------------------- export
# GET /assets/export?field2&q1&q2 — filter persis GET /assets, tanpa paging
# (maks EXPORT_CAP baris). Header = nama kolom mentah (pola _sheet di io.py /
# export jurnal) supaya file hasil export bisa langsung di-POST ke
# /assets/import — round-trip penuh. Hanya kolom yang dibaca validator import
# yang dijamin ada; tanpa nilai terhitung (accumulated/nbv) — angka mentah.
# PENTING urutan route: dideklarasikan SEBELUM GET /assets/{asset_id},
# kalau tidak "export" terserot sebagai asset_id (FastAPI match urut deklarasi).

EXPORT_CAP = 5000
EXPORT_COLS = (
    "id_fixed_assets", "inventory_number", "inventory_name", "asset_type",
    "acquisition_date", "acquisition_value", "residual_value", "useful_life",
    "master_acc", "accumulated_depreciation_acc", "depreciation_expense_acc",
    "status_otorisasi",
)


@router.get("/assets/export")
async def assets_export(
    field2: str = Query("All"),
    q1: str = Query(""),
    q2: str = Query(""),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    only_authorized = None
    if field2 == "AllAktif":
        only_authorized = True
    elif field2 == "StatusOtorisasi" and q2 in ("0", "1"):
        only_authorized = q2 == "1"
    data = await list_rows(
        session, "fixed_assets", kantor, cabang,
        search_pairs=[("id_fixed_assets", q1), ("inventory_name", q1)],
        only_authorized=only_authorized,
        hide_inactive=(field2 != "All"),
        columns=EXPORT_COLS, order_by="id_fixed_assets",
        page=1, page_size=EXPORT_CAP,
    )
    wb = Workbook()
    _sheet(wb, "Export", list(EXPORT_COLS), data["rows"])
    return _resp(wb, f"aset_tetap_{date.today().isoformat()}.xlsx")


@router.get("/assets/{asset_id}")
async def asset_detail(
    asset_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    row = await _get_asset(session, kantor, cabang, asset_id)
    sums = await _depr_sums(session, kantor, [asset_id])
    _depr_state(row, sums.get(asset_id, 0.0))
    mt = await get_table("master_transaksi")
    history = [
        row_to_json(dict(r._mapping))
        for r in (await session.execute(
            select(mt).where(mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
                             mt.c.kode_transaksi == "DEPR", mt.c.no_dokumen == asset_id)
            .order_by(mt.c.tanggal_transaksi, mt.c.reg_no)
        ))
    ]
    return {"asset": row, "depreciation_history": history}


# --------------------------------------------------------------------------- create

@router.post("/assets")
async def asset_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    ident = str(body.get("id_fixed_assets") or "").strip()
    if not ident:
        raise ApiLogicError("kode aset (id_fixed_assets) wajib diisi")
    if len(ident) > 10:
        raise ApiLogicError("kode aset maksimal 10 karakter")
    name = str(body.get("inventory_name") or "").strip()
    if not name:
        raise ApiLogicError("nama aset (inventory_name) wajib diisi")

    fa = await get_table("fixed_assets")
    dup = await session.scalar(
        select(func.count()).select_from(fa).where(
            fa.c.id_kantor == kantor, fa.c.id_fixed_assets == ident, fa.c.status_data == 1
        )
    )
    if dup:
        raise ApiLogicError("ID already exists.")

    tgl_perolehan = as_date(body.get("acquisition_date"))
    if tgl_perolehan is None:
        raise ApiLogicError("tanggal perolehan (acquisition_date) wajib diisi")
    try:
        acq_value = float(str(body.get("acquisition_value") or ""))
    except ValueError:
        raise ApiLogicError("nilai perolehan (acquisition_value) harus angka")
    if acq_value <= 0:
        raise ApiLogicError("nilai perolehan (acquisition_value) harus lebih besar dari 0")
    try:
        residual = float(body.get("residual_value") or 0)
    except ValueError:
        raise ApiLogicError("nilai residu (residual_value) harus angka")
    if residual < 0:
        raise ApiLogicError("nilai residu (residual_value) tidak boleh negatif")
    if residual >= acq_value:
        raise ApiLogicError("nilai residu (residual_value) harus lebih kecil dari nilai perolehan")
    try:
        life = int(float(str(body.get("useful_life") or "")))
    except ValueError:
        raise ApiLogicError("masa manfaat (useful_life) wajib berupa jumlah bulan (>= 1)")
    if life < 1:
        raise ApiLogicError("masa manfaat (useful_life) minimal 1 bulan")

    accounts = await _coa(session, kantor)
    acc_ctx = await AccountCtx.load(session, kantor)
    master_acc = str(body.get("master_acc") or "").strip()
    accum_acc = str(body.get("accumulated_depreciation_acc") or "").strip() \
        or acc_ctx.resolve("accumulated_depreciation")
    expense_acc = str(body.get("depreciation_expense_acc") or "").strip() \
        or acc_ctx.resolve("depreciation_expense")
    for acc, label in ((master_acc, "akun aset tetap"),
                       (accum_acc, "akun akumulasi penyusutan"),
                       (expense_acc, "akun beban penyusutan")):
        _check_acc(accounts, acc, label)

    tgl_amortisasi = as_date(body.get("start_date_amortization")) or tgl_perolehan
    values = {
        "id_fixed_assets": ident,
        "inventory_number": str(body.get("inventory_number") or "").strip() or ident,
        "inventory_name": name,
        "master_acc": master_acc,
        "accumulated_depreciation_acc": accum_acc,
        "depreciation_expense_acc": expense_acc,
        "id_department": str(body.get("id_department") or "").strip(),
        "classification": str(body.get("classification") or "").strip(),
        "asset_type": str(body.get("asset_type") or "").strip(),
        "useful_life": life,
        "acquisition_date": tgl_perolehan,
        "acquisition_value": acq_value,
        "residual_value": residual,
        "start_date_amortization": tgl_amortisasi,
        "book_value": acq_value,
        "asset_status": "AKTIF",  # varchar(5) legacy kolom
        "deskripsi": str(body.get("deskripsi") or "").strip(),
        # jurnal akuisisi/disposisi aset ini (kosong = mapping FAS/DEPR/DSP)
        "journal_code": str(body.get("journal") or "").strip().upper() or None,
        "status_aktif": 1,
        "status_otorisasi": 0,
    }
    await insert_row(session, "fixed_assets", values, user)
    await commit_or_400(session)
    return envelope(id_register=ident)


# --------------------------------------------------------------------- import (batch)
# POST /assets/import — multipart field 'file' (.xlsx/.csv via core/uploadgrid
# read_grid — parser yang SAMA dengan /io/preview dan /journal/import/*) ATAU
# JSON {"rows": [{kolom: nilai}, ...]} untuk pemanggil non-browser (curl/test).
# Header file & kunci JSON: nama kolom mentah ATAU alias Indonesia (IMP_ALIASES),
# urutan kolom bebas — header export /assets/export bisa langsung diimpor balik.
#
# Validasi per baris = persis POST /assets (create tunggal = sumber kebenaran:
# kode wajib maks 10 karakter, "ID already exists.", tanggal, angka, akun GL
# vs COA) PLUS guard setup yang create tunggal tidak butuh (input tunggal
# memilih asset_type/departemen dari picker, file massal tidak): asset_type
# yang diisi wajib ada di setup_fixed_asset_type dan fiscal type yang
# dirujuknya wajib ada di setup_fixed_asset_fiscal_type; id_department yang
# diisi wajib ada di setup_department. Duplikat dicek terhadap DB DAN terhadap
# baris lain di file yang sama.
#
# Baris valid di-insert via insert_row (status_otorisasi=0 — import TIDAK PERNAH
# posting jurnal; jurnal akuisisi FAS tetap eksplisit lewat authorize).
# Savepoint per baris (pola io_commit / journal_import_commit): satu baris
# rusak tidak membatalkan sisanya. Balasan {ok, inserted, errors: [{row,
# message}]} — message gabungan semua masalah baris itu (pola _short_err).
# DEVIASI: import (dan bulk authorize) tidak menjalankan depresiasi otomatis
# seperti SP legacy *_otorisasi; di remake depresiasi hanya lewat
# /assets/depreciation/run — lihat komentar /assets/bulk/authorize.

IMPORT_CAP = 2000
IMP_ALIASES: dict[str, str] = {
    "id_fixed_assets": "id_fixed_assets", "kode aset": "id_fixed_assets",
    "id aset": "id_fixed_assets", "kode": "id_fixed_assets",
    "inventory_name": "inventory_name", "nama aset": "inventory_name",
    "nama": "inventory_name",
    "inventory_number": "inventory_number", "nomor inventaris": "inventory_number",
    "acquisition_date": "acquisition_date", "tanggal perolehan": "acquisition_date",
    "tgl perolehan": "acquisition_date",
    "start_date_amortization": "start_date_amortization",
    "mulai amortisasi": "start_date_amortization",
    "acquisition_value": "acquisition_value", "nilai perolehan": "acquisition_value",
    "harga perolehan": "acquisition_value",
    "residual_value": "residual_value", "nilai residu": "residual_value",
    "residu": "residual_value",
    "useful_life": "useful_life", "masa manfaat": "useful_life",
    "master_acc": "master_acc", "akun aset": "master_acc",
    "akun aset tetap": "master_acc",
    "accumulated_depreciation_acc": "accumulated_depreciation_acc",
    "akun akumulasi": "accumulated_depreciation_acc",
    "akumulasi penyusutan": "accumulated_depreciation_acc",
    "depreciation_expense_acc": "depreciation_expense_acc",
    "akun beban": "depreciation_expense_acc",
    "beban penyusutan": "depreciation_expense_acc",
    "id_department": "id_department", "departemen": "id_department",
    "asset_type": "asset_type", "tipe aset": "asset_type", "tipe": "asset_type",
    "deskripsi": "deskripsi", "keterangan": "deskripsi",
}


def _imp_fill(v) -> bool:
    return v is not None and str(v).strip() != ""


def _imp_canon(key) -> str | None:
    return IMP_ALIASES.get(str(key or "").strip().lower())


def _imp_date(raw):
    """Tanggal sel xlsx/CSV/JSON — pola sama dengan import jurnal (_jdate):
    date/datetime native, ISO, atau dd/mm/yyyy kebiasaan Excel ID."""
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    s = str(raw or "").strip()
    try:
        return date.fromisoformat(s)
    except ValueError:
        try:
            d, m, y = s.split("/")
            return date(int(y), int(m), int(d))
        except ValueError:
            raise ApiLogicError(f"tanggal {s!r} tidak valid (pakai yyyy-mm-dd)")


def _imp_num(raw, label: str) -> float:
    """Angka polos; koma desimal diterima (permisif ala import jurnal) —
    pemisah ribuan tetap ditolak biar tidak salah nominal."""
    try:
        return float(str(raw).strip().replace(",", "."))
    except ValueError:
        raise ApiLogicError(
            f"angka {label} {str(raw)!r} tidak valid (tanpa pemisah ribuan)")


async def _imp_setups(session, kantor: str) -> tuple[dict, set, set]:
    """(tipe aset aktif -> id_fiscal_type yang dirujuk, fiscal type aktif,
    departemen aktif) — guard master yang tidak ada di create tunggal."""
    at = await get_table("setup_fixed_asset_type")
    types = {
        str(r._mapping.id_asset_type).strip(): str(r._mapping.id_fiscal_type or "").strip()
        for r in (await session.execute(
            select(at.c.id_asset_type, at.c.id_fiscal_type).where(
                at.c.id_kantor == kantor, at.c.status_data == 1
            )
        ))
    }
    ft = await get_table("setup_fixed_asset_fiscal_type")
    fiscals = {
        str(r._mapping.id_fiscal_type).strip()
        for r in (await session.execute(
            select(ft.c.id_fiscal_type).where(
                ft.c.id_kantor == kantor, ft.c.status_data == 1
            )
        ))
    }
    dp = await get_table("setup_department")
    deps = {
        str(r._mapping.id_department).strip()
        for r in (await session.execute(
            select(dp.c.id_department).where(dp.c.id_kantor == kantor)
        ))
    }
    return types, fiscals, deps


@router.post("/assets/import")
async def asset_import(
    request: Request,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    imp_rows: list[tuple[int, dict]] = []  # (nomor baris utk laporan, values)
    unknown: list[str] = []  # header/keys yang tidak dikenali — diabaikan, dilaporkan
    if request.headers.get("content-type", "").lower().startswith("multipart/"):
        form = await request.form()
        upload = form.get("file")
        # Duck-typing sengaja, bukan isinstance(UploadFile): nilai form() adalah
        # starlette.datastructures.UploadFile sementara fastapi.UploadFile adalah
        # subclass-nya di fastapi versi ini — isinstance bisa meleset.
        if upload is None or not hasattr(upload, "read"):
            raise ApiLogicError("multipart: kirim field 'file' berisi .xlsx/.csv "
                                "(atau kirim JSON {\"rows\": [...]})")
        content = await upload.read()
        try:
            grid = read_grid(upload.filename or "", content)
        except Exception:
            raise ApiLogicError("file bukan Excel (.xlsx) atau CSV yang valid")
        if not grid or not grid[0]:
            raise ApiLogicError("sheet pertama kosong / tanpa header")
        canon: dict[int, str] = {}
        for i, h in enumerate(grid[0]):
            col = _imp_canon(h)
            if col:
                canon[i] = col
            elif _imp_fill(h):
                unknown.append(str(h).strip())
        if "id_fixed_assets" not in canon.values():
            raise ApiLogicError("file wajib punya kolom header 'id_fixed_assets' "
                                "(pakai header hasil /assets/export)")
        for n, raw in enumerate(grid[1:], start=2):  # baris 1 = header
            if raw is None or not any(_imp_fill(v) for v in raw):
                continue
            vals: dict = {}
            for i, col in canon.items():
                if i < len(raw) and _imp_fill(raw[i]):
                    vals[col] = raw[i]
            imp_rows.append((n, vals))
    else:
        try:
            body = await request.json()
        except Exception:
            raise ApiLogicError("kirim multipart field 'file' (.xlsx/.csv) "
                                "atau body JSON {\"rows\": [...]}")
        raw_rows = body.get("rows") if isinstance(body, dict) else body
        if not isinstance(raw_rows, list):
            raise ApiLogicError('body harus JSON {"rows": [{kolom: nilai}, ...]}')
        for i, obj in enumerate(raw_rows, start=1):
            if not isinstance(obj, dict):
                imp_rows.append((i, {}))
                continue
            vals = {}
            for key, v in obj.items():
                col = _imp_canon(key)
                if col and _imp_fill(v):
                    vals[col] = v
            imp_rows.append((i, vals))

    if not imp_rows:
        raise ApiLogicError("tidak ada baris data untuk diimpor")
    if len(imp_rows) > IMPORT_CAP:
        raise ApiLogicError(f"baris terlalu banyak (maks {IMPORT_CAP}, dapat "
                            f"{len(imp_rows)})")

    accounts = await _coa(session, kantor)
    # default akun susut utk baris import tanpa akun = akun default global
    _imp_acc = await AccountCtx.load(session, kantor)
    accum_default = _imp_acc.resolve("accumulated_depreciation")
    expense_default = _imp_acc.resolve("depreciation_expense")
    types, fiscals, deps = await _imp_setups(session, kantor)
    fa = await get_table("fixed_assets")
    inserted, errors = 0, []
    seen_ids: set[str] = set()
    for n, vals in imp_rows:
        errs: list[str] = []
        ident = str(vals.get("id_fixed_assets") or "").strip()
        if not ident:
            errs.append("kode aset (id_fixed_assets) wajib diisi")
        elif len(ident) > 10:
            errs.append("kode aset maksimal 10 karakter")
        if not str(vals.get("inventory_name") or "").strip():
            errs.append("nama aset (inventory_name) wajib diisi")

        tgl = None
        try:
            if not _imp_fill(vals.get("acquisition_date")):
                raise ApiLogicError("tanggal perolehan (acquisition_date) wajib diisi")
            tgl = _imp_date(vals["acquisition_date"])
        except ApiLogicError as ex:
            errs.append(ex.message)
        acq_value = None
        try:
            if not _imp_fill(vals.get("acquisition_value")):
                raise ApiLogicError("nilai perolehan (acquisition_value) wajib diisi")
            acq_value = _imp_num(vals["acquisition_value"], "nilai perolehan (acquisition_value)")
        except ApiLogicError as ex:
            errs.append(ex.message)
        residual = 0.0
        try:
            if _imp_fill(vals.get("residual_value")):
                residual = _imp_num(vals["residual_value"], "nilai residu (residual_value)")
        except ApiLogicError as ex:
            errs.append(ex.message)
        life = None
        try:
            if not _imp_fill(vals.get("useful_life")):
                raise ApiLogicError("masa manfaat (useful_life) wajib diisi")
            life = int(_imp_num(vals["useful_life"], "masa manfaat (useful_life)"))
        except ApiLogicError as ex:
            errs.append(ex.message)
        if acq_value is not None and acq_value <= 0:
            errs.append("nilai perolehan (acquisition_value) harus lebih besar dari 0")
        if residual < 0:
            errs.append("nilai residu (residual_value) tidak boleh negatif")
        if acq_value is not None and residual >= acq_value:
            errs.append("nilai residu (residual_value) harus lebih kecil dari nilai perolehan")
        if life is not None and life < 1:
            errs.append("masa manfaat (useful_life) minimal 1 bulan")

        master_acc = str(vals.get("master_acc") or "").strip()
        accum_acc = str(vals.get("accumulated_depreciation_acc") or "").strip() or accum_default
        expense_acc = str(vals.get("depreciation_expense_acc") or "").strip() or expense_default
        if not master_acc:
            errs.append("akun aset tetap (master_acc) wajib diisi")
        for acc, label in ((master_acc, "akun aset tetap"),
                           (accum_acc, "akun akumulasi penyusutan"),
                           (expense_acc, "akun beban penyusutan")):
            if not acc:
                continue
            try:
                _check_acc(accounts, acc, label)
            except ApiLogicError as ex:
                errs.append(ex.message)

        atype = str(vals.get("asset_type") or "").strip()
        if atype:
            if atype not in types:
                errs.append(f"tipe aset {atype!r} tidak ada di setup_fixed_asset_type")
            else:
                ft = types[atype]
                if ft and ft not in fiscals:
                    errs.append(f"tipe aset {atype!r} merujuk fiscal type {ft!r} "
                                "yang tidak ada di setup_fixed_asset_fiscal_type")
        dept = str(vals.get("id_department") or "").strip()
        if dept and dept not in deps:
            errs.append(f"departemen {dept!r} tidak ada di setup_department")

        if ident and not errs:
            if ident in seen_ids:
                errs.append("ID already exists. (kode sama dipakai baris lain di file ini)")
            else:
                dup = await session.scalar(
                    select(func.count()).select_from(fa).where(
                        fa.c.id_kantor == kantor, fa.c.id_fixed_assets == ident,
                        fa.c.status_data == 1)
                )
                if dup:
                    errs.append("ID already exists.")
        if ident:
            seen_ids.add(ident)

        if errs:
            errors.append({"row": n, "message": "; ".join(errs)})
            continue

        values = {
            "id_fixed_assets": ident,
            "inventory_number": str(vals.get("inventory_number") or "").strip() or ident,
            "inventory_name": str(vals.get("inventory_name") or "").strip(),
            "master_acc": master_acc,
            "accumulated_depreciation_acc": accum_acc,
            "depreciation_expense_acc": expense_acc,
            "id_department": dept,
            "classification": "",
            "asset_type": atype,
            "useful_life": life,
            "acquisition_date": tgl,
            "acquisition_value": acq_value,
            "residual_value": residual,
            "start_date_amortization": None,
            "book_value": acq_value,
            "asset_status": "AKTIF",
            "deskripsi": str(vals.get("deskripsi") or "").strip(),
            "status_aktif": 1,
            "status_otorisasi": 0,  # TIDAK ada posting jurnal saat import
        }
        if _imp_fill(vals.get("start_date_amortization")):
            try:
                values["start_date_amortization"] = _imp_date(vals["start_date_amortization"])
            except ApiLogicError as ex:
                errors.append({"row": n, "message": ex.message})
                continue
        else:
            values["start_date_amortization"] = tgl
        try:
            async with session.begin_nested():  # savepoint per baris (pola io_commit)
                await insert_row(session, "fixed_assets", values, user)
            inserted += 1
        except Exception as ex:
            errors.append({"row": n, "message": _short_err(ex)})
    await commit_or_400(session)
    return {
        "ok": not errors,
        "inserted": inserted,
        "total_rows": len(imp_rows),
        "message": f"{inserted} aset diimpor, {len(errors)} baris ditolak",
        "unknown_columns": unknown,
        "errors": errors,
    }


@router.put("/assets")
async def asset_update(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    ident = str(body.get("id_fixed_assets") or "").strip()
    if not ident:
        raise ApiLogicError("kode aset (id_fixed_assets) wajib diisi")
    current = await _get_asset(session, kantor, cabang, ident)
    if int(current.get("status_otorisasi") or 0) == 1:
        raise ApiLogicError("aset sudah berautorisasi — batalkan otorisasi dulu untuk mengubah")
    for k in ("id_kantor", "id_cabang", "status_otorisasi", "status_data"):
        body.pop(k, None)
    # FE mengirim "journal"; kolom fixed_assets namanya journal_code (update_row
    # di sini menerima body mentah = kolom, bukan map_payload) — dinormalkan.
    if "journal" in body:
        body["journal_code"] = str(body.pop("journal") or "").strip().upper() or None
    if str(body.get("master_acc") or "").strip():
        accounts = await _coa(session, kantor)
        _check_acc(accounts, str(body["master_acc"]).strip(), "akun aset tetap")
    await update_row(session, "fixed_assets", "id_fixed_assets", ident, body, user)
    await commit_or_400(session)
    return envelope(id_register=ident)


@router.delete("/assets/{asset_id}")
async def asset_delete(
    asset_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    # soft_delete forbid_authorized default True: terblokir bila sudah berautorisasi
    await soft_delete(session, "fixed_assets", "id_fixed_assets", asset_id, user)
    await commit_or_400(session)
    return envelope(id_register=asset_id)


# ----------------------------------------------------------------- bulk authorize
# POST /assets/bulk/authorize {ids: [...], source_account?: "1101"} — otorisasi
# banyak aset sekaligus: status_otorisasi=1 via set_authorized + posting jurnal
# akuisisi FAS per aset (persis jalur /assets/{id}/authorize status=1, hanya
# sumber akun default yang dipakai bersama). Error DIKUMPULKAN per id (bukan
# fail-fast): aset tidak ditemukan / sudah berautorisasi / akun sumber invalid.
# Savepoint per aset (pola depreciation_run): satu aset gagal tidak membatalkan
# batch. RBAC middleware sudah menuntut level 'authorize' karena path berakhir
# '/authorize'.
# PENTING urutan route: dideklarasikan SEBELUM POST /assets/{asset_id}/authorize
# — kalau tidak, "bulk" termakan sebagai asset_id.
#
# DEVIASI SAFETY (disetujui): otorisasi per-aset warisan (SP legacy *_otorisasi)
# bisa sekalian menjalankan depresiasi; bulk ini SENGAJA tidak. Jalur otorisasi
# yang aman di remake = set_authorized + post_pairs FAS saja (sama dengan
# per-aset di file ini yang juga tidak auto-depresiasi); penyusutan selalu
# eksplisit lewat /assets/depreciation/run yang sudah punya guard anti dobel
# per bulan. Jadi setelah bulk, aset siap disusutkan, bukan sudah disusutkan.

@router.post("/assets/bulk/authorize")
async def asset_bulk_authorize(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    raw_ids = body.get("ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        raise ApiLogicError("body {ids: [...]} wajib berisi daftar kode aset non-kosong")
    source = str(body.get("source_account") or "").strip() or "1101"
    fa = await get_table("fixed_assets")
    accounts = await _coa(session, kantor)
    try:
        _check_acc(accounts, source, "sumber akun akuisisi")
    except ApiLogicError as ex:
        # sumber sama untuk semua id — lebih ramah memvalidasinya sekali di depan
        raise ApiLogicError(ex.message)
    authorized, errors = [], []
    seen: set[str] = set()
    for raw in raw_ids:
        asset_id = str(raw or "").strip()
        if not asset_id:
            errors.append({"id": str(raw), "message": "kode aset kosong"})
            continue
        if asset_id in seen:
            errors.append({"id": asset_id, "message": "kode sama dipakai dua kali di daftar ini"})
            continue
        seen.add(asset_id)
        try:
            async with session.begin_nested():
                row = (await session.execute(
                    select(fa).where(fa.c.id_kantor == kantor,
                                     fa.c.id_fixed_assets == asset_id, fa.c.status_data == 1)
                )).first()
                if row is None:
                    raise ApiLogicError("aset tidak ditemukan")
                asset = dict(row._mapping)
                if int(asset.get("status_otorisasi") or 0) == 1:
                    raise ApiLogicError("aset sudah berautorisasi")
                master = str(asset.get("master_acc") or "").strip()
                _check_acc(accounts, master, "akun aset tetap")
                if source == master:
                    raise ApiLogicError(
                        "sumber akun akuisisi tidak boleh sama dengan akun aset tetap")
                amount = round(float(asset.get("acquisition_value") or 0), 2)
                if amount <= 0:
                    raise ApiLogicError("nilai perolehan aset tidak valid untuk diposting")
                await set_authorized(session, "fixed_assets", "id_fixed_assets",
                                     asset_id, user, 1)
                pkg = await post_pairs(
                    session, user, tgl=asset.get("acquisition_date") or date.today(),
                    kode="FAS", no_dok=asset_id,
                    lines=[(master, source, amount,
                            f"Akuisisi {asset.get('inventory_name') or asset_id}")],
                    counter_ref="FASN", prefix="FAS",
                    journal=asset.get("journal_code"),
                )
            authorized.append({"id": asset_id, "no_package": pkg})
        except Exception as ex:  # per-aset: satu gagal tidak membatalkan sisanya
            errors.append({"id": asset_id, "message": _short_err(ex)})
    await commit_or_400(session)
    return {
        "ok": not errors,
        "authorized": authorized,
        "message": f"{len(authorized)} aset berautorisasi (jurnal FAS posted), "
                   f"{len(errors)} gagal",
        "errors": errors,
    }


@router.post("/assets/{asset_id}/authorize")
async def asset_authorize(
    asset_id: str,
    body: dict = Body(default={"status": 1}),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    status = int(body.get("status", 1))
    asset = await _get_asset(session, kantor, cabang, asset_id)
    if status == 1:
        if int(asset.get("status_otorisasi") or 0) == 1:
            raise ApiLogicError("aset sudah berautorisasi")
        accounts = await _coa(session, kantor)
        source = str(body.get("source_account") or "").strip() or "1101"
        _check_acc(accounts, source, "sumber akun akuisisi")
        master = str(asset.get("master_acc") or "").strip()
        _check_acc(accounts, master, "akun aset tetap")
        if source == master:
            raise ApiLogicError("sumber akun akuisisi tidak boleh sama dengan akun aset tetap")
        amount = round(float(asset.get("acquisition_value") or 0), 2)
        if amount <= 0:
            raise ApiLogicError("nilai perolehan aset tidak valid untuk diposting")
        await set_authorized(session, "fixed_assets", "id_fixed_assets", asset_id, user, 1)
        pkg = await post_pairs(
            session, user, tgl=asset.get("acquisition_date") or date.today(),
            kode="FAS", no_dok=asset_id,
            lines=[(master, source, amount, f"Akuisisi {asset.get('inventory_name') or asset_id}")],
            counter_ref="FASN", prefix="FAS",
            journal=asset.get("journal_code"),
        )
        await commit_or_400(session)
        return envelope(id_register=asset_id, message=f"Jurnal akuisisi posted: {pkg}")
    await set_authorized(session, "fixed_assets", "id_fixed_assets", asset_id, user, 0)
    n = await void_legs(session, user, kode="FAS", no_dok=asset_id)
    await commit_or_400(session)
    return envelope(id_register=asset_id, message=f"Otorisasi dibatalkan, {n} baris jurnal FAS di-void")
# ------------------------------------------------------------------- depreciation run

@router.post("/assets/depreciation/run")
async def depreciation_run(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Validasi ulang preview (anti dobel-posting per bulan), lalu posting SATU
    jurnal DEPR per aset + update fixed_assets.book_value = nbv_after. Satu
    savepoint per aset: aset yang gagal tidak membatalkan sisanya."""
    kantor, cabang = ctx(user)
    month = str(body.get("month") or "").strip()
    month_start, month_end = _month_bounds(month)
    rows = await _preview_rows(session, kantor, cabang, month, month_start, month_end)
    accounts = await _coa(session, kantor)
    for r in rows:
        _check_acc(accounts, r["expense_acc"], "akun beban penyusutan")
        _check_acc(accounts, r["accum_acc"], "akun akumulasi penyusutan")
    tgl = min(month_end, date.today())
    fa = await get_table("fixed_assets")
    posted, skipped = [], []
    for r in rows:
        try:
            async with session.begin_nested():
                pkg = await post_pairs(
                    session, user, tgl=tgl, kode="DEPR", no_dok=r["id"],
                    lines=[(r["expense_acc"], r["accum_acc"], r["amount"],
                            f"Penyusutan {month} {r['name'] or r['id']}")],
                    counter_ref="DEPN", prefix="DEP",
                )
                await session.execute(
                    update(fa).where(fa.c.id_kantor == kantor,
                                     fa.c.id_fixed_assets == r["id"]).values(
                        book_value=r["nbv_after"],
                        update_user=user.get("sub", ""), update_date=datetime.now(),
                    )
                )
            posted.append({"id": r["id"], "name": r["name"], "amount": r["amount"],
                           "nbv_after": r["nbv_after"], "no_package": pkg})
        except Exception as ex:
            skipped.append({"id": r["id"], "name": r["name"], "pesan": _short_err(ex)})
    await commit_or_400(session)
    return {
        **envelope(message=f"{len(posted)} aset disusutkan untuk bulan {month}, "
                           f"{len(skipped)} dilewati", rows=posted),
        "skipped": skipped,
        "tanggal": tgl.isoformat(),
    }


# ------------------------------------------------------------------------ dispose

@router.post("/assets/{asset_id}/dispose")
async def asset_dispose(
    asset_id: str,
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Buang aset dari pembukuan. Syarat: sudah berautorisasi dan belum
    DISPOSED (aset yang sudah FULL boleh didisposalkan). Laba/rugi disposisi:
    gain = price - (acquisition - accumulated); gain dikredit ke 4102, rugi
    didebit ke 6102 (lihat docstring module untuk dekomposisi pair-nya)."""
    kantor, cabang = ctx(user)
    asset = await _get_asset(session, kantor, cabang, asset_id)
    if int(asset.get("status_otorisasi") or 0) != 1:
        raise ApiLogicError("aset belum berautorisasi — otorisasi dulu sebelum disposisi")
    if str(asset.get("asset_status") or "").strip().upper() in ("JUAL", "DISPOSED"):
        raise ApiLogicError("aset sudah didisposalkan")
    raw_date = str(body.get("tanggal") or "").strip()
    tgl = as_date(raw_date) or date.today()
    try:
        price = round(float(body.get("price") or 0), 2)
    except ValueError:
        raise ApiLogicError("harga jual (price) harus angka")
    if price < 0:
        raise ApiLogicError("harga jual (price) tidak boleh negatif")

    accounts = await _coa(session, kantor)
    acc_ctx = await AccountCtx.load(session, kantor)
    master = str(asset.get("master_acc") or "").strip()
    accum_acc = str(asset.get("accumulated_depreciation_acc") or "").strip() \
        or acc_ctx.resolve("accumulated_depreciation")
    cash = str(body.get("cash_account") or "").strip() or "1101"
    _check_acc(accounts, master, "akun aset tetap")
    _check_acc(accounts, accum_acc, "akun akumulasi penyusutan")
    _check_acc(accounts, cash, "akun kas/bank penerima")

    acq = round(float(asset.get("acquisition_value") or 0), 2)
    accumulated = round((await _depr_sums(session, kantor, [asset_id])).get(asset_id, 0.0), 2)
    book = round(acq - accumulated, 2)
    gain = round(price - book, 2)
    if gain == 0:
        gain_acc = ""
    elif gain > 0:
        gain_acc = str(body.get("gain_account") or "").strip() \
            or acc_ctx.resolve("realized_gain_or_loss")
        _check_acc(accounts, gain_acc, "akun pendapatan lain-lain (laba disposisi)")
    else:
        gain_acc = str(body.get("loss_account") or "").strip() \
            or acc_ctx.resolve("unrealized_gain_or_loss")
        _check_acc(accounts, gain_acc, "akun beban lain-lain (rugi disposisi)")
    for a, b, lbl in ((master, accum_acc, "master/akumulasi"), (master, cash, "master/kas"),
                      (accum_acc, cash, "akumulasi/kas")):
        if a == b:
            raise ApiLogicError(f"akun {lbl} tidak boleh sama")

    name = asset.get("inventory_name") or asset_id
    ket = f"Disposisi {name}"
    # Greedy pairing debit pool (kas=price, 1202=accum, 6102=rugi) against
    # credit pool (1201=acq, 4102=laba). Karena kedua pool totalnya sama
    # (price + accum + L == acq + G), setiap sisi habis terlambat —
    # assert di bawah membuktikan tidak ada sisa.
    pl_debit = round(-gain, 2) if gain < 0 else 0.0   # rugi -> debit 6102
    pl_credit = round(gain, 2) if gain > 0 else 0.0   # laba -> kredit 4102
    d_cash, d_accum, c_master = price, accumulated, acq
    pairs: list[tuple[str, str, float, str]] = []

    def pair(dr_acc: str, cr_acc: str, left_dr: float, left_cr: float, label: str):
        amt = round(min(left_dr, left_cr), 2)
        if amt > 0:
            pairs.append((dr_acc, cr_acc, amt, f"{ket} - {label}"))
        return round(left_dr - amt, 2), round(left_cr - amt, 2)

    if price > 0:
        d_cash, c_master = pair(cash, master, d_cash, c_master, "penerimaan")
    if d_cash > 0 and pl_credit > 0:
        d_cash, pl_credit = pair(cash, gain_acc, d_cash, pl_credit, "harga di atas perolehan")
    if d_accum > 0 and c_master > 0:
        d_accum, c_master = pair(accum_acc, master, d_accum, c_master, "lepas akumulasi")
    if d_accum > 0 and pl_credit > 0:
        d_accum, pl_credit = pair(accum_acc, gain_acc, d_accum, pl_credit, "laba disposisi")
    if pl_debit > 0 and c_master > 0:
        pl_debit, c_master = pair(gain_acc, master, pl_debit, c_master, "rugi disposisi")
    leftover = (d_cash, d_accum, c_master, pl_debit, pl_credit)
    if any(abs(x) > 0.01 for x in leftover) or not pairs:
        # seharusnya mustahil selama accumulated == total DEPR aktif
        raise ApiLogicError(
            f"dekomposisi jurnal disposisi tidak balance (sisa {leftover}) — "
            "kemungkinan akumulasi di GL tidak cocok dengan nilai aset"
        )

    pkg = await post_pairs(session, user, tgl=tgl, kode="DSP", no_dok=asset_id,
                           lines=pairs, counter_ref="DISP", prefix="DSP",
                           journal=asset.get("journal_code"))
    fa = await get_table("fixed_assets")
    await session.execute(
        update(fa).where(fa.c.id_kantor == kantor,
                         fa.c.id_fixed_assets == asset_id).values(
            asset_status="JUAL", status_aktif=0, book_value=0.0,
            update_user=user.get("sub", ""), update_date=datetime.now(),
        )
    )
    await commit_or_400(session)
    laba_rugi = f"laba {gain}" if gain > 0 else (f"rugi {-gain}" if gain < 0 else "netral")
    return envelope(id_register=asset_id,
                    message=f"Disposisi posted: {pkg} (nilai buku {book}, harga {price}, {laba_rugi})")

