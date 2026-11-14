"""Setup Day-Off — port of legacy Pages/Setup/DayOff/Manual.aspx + Automatic.aspx.

SPs ported (logika ditulis ulang di Python, SP tidak diport):
  setup_day_off_create   -> POST /setup/day-offs/generate (Automatic.aspx; Manual
                            pakai generate dengan TanggalAkhir = TanggalMulai
                            atau endpoint POST tunggal di bawah)
  setup_day_off_update   -> PUT /setup/day-offs
  setup_day_off_delete   -> DELETE /setup/day-offs/{kode}  (DELETE FISIK —
                            tabel ini tidak punya status_data, legacy juga
                            hard DELETE)
  setup_day_off_display  -> GET /setup/day-offs (q1 + rentang tanggal)
  setup_day_off_otorisasi-> POST /setup/day-offs/{kode}/authorize +
                            POST /setup/day-offs/all/authorize (kemudahan
                            remake, bukan legacy)

Deviasi dari legacy (disengaja):
  * legacy memanggil SP helper `update_next_working_day` setelah otorisasi
    (menulis ulang tabel kalender hari kerja). Remake tidak punya tabel/pembaca
    itu sama sekali (grep: nol referensi) sehingga recomputenya tidak relevan
    dan TIDAK diport.
  * setup_day_off_update legacy hanya mengubah keterangan (tanggal adalah PK
    YYYYMMDD). Permintaan remake: tanggal boleh diedit; kalau berubah, kode
    ikut berubah (guard duplikat). Reset status_otorisasi=0 tiap edit DIPERTAHANKAN
    persis legacy.
  * otorisasi legacy menulis otorisasi_date/user walau status=0; remake
    mengikuti konvensi service.set_authorized (status=0 -> date/user di-NULL-kan).
  * POST/PUT/generate tunggal Manual: kode selalu YYYYMMDD dari tanggal.

Tabel setup_day_off TIDAK punya status_data/status_aktif -> helper service yang
memfilter status_data (update_row/soft_delete/set_authorized/_list/list_rows)
TIDAK dipakai di sini; insert_row aman (dia skip kolom yang tidak ada).
"""
from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.metadata import get_table
from ..core.params import map_payload
from ..core.registry import register_io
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

TABLE = "setup_day_off"

# batas waras rentang generate — legacy SP loop per-hari tanpa batas; satu
# klik "sampai 31 Des" tidak boleh jadi jutaan INSERT
GENERATE_MAX_DAYS = 3660  # ~10 tahun


def _kode_of(d: dt.date) -> str:
    """legacy: CONCAT(YEAR, '%m', '%d') -> YYYYMMDD (8 char)."""
    return d.strftime("%Y%m%d")


def _weekday_flags(body: dict) -> list[int]:
    """DayNo legacy: Senin=0 .. Minggu=6 — sama persis dgn Python date.weekday()."""
    names = ("HariSenin", "HariSelasa", "HariRabu", "HariKamis", "HariJumat", "HariSabtu", "HariMinggu")
    return [int(body.get(n) or 0) for n in names]


async def _existing_kode(session, kantor: str, cabang: str, kode: str) -> bool:
    tbl = await get_table(TABLE)
    count = await session.scalar(
        select(func.count()).select_from(tbl).where(
            tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang, tbl.c.kode == kode
        )
    )
    return bool(count)


# ------------------------------------------------------------------ list (display)

@router.get("/setup/day-offs")
async def day_off_list(
    q1: str = Query(""),
    date_from: str = Query("", alias="from", description="yyyy-mm-dd inclusive"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd inclusive"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_day_off_display: q1 ILIKE kode/keterangan + filter rentang tanggal.
    Tidak ada field2 AllAktif/All — tabel ini tidak punya status_aktif/status_data;
    semua baris tampil (persis legacy)."""
    kantor, cabang = ctx(user)
    tbl = await get_table(TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang]
    if q1:
        conds.append(or_(tbl.c.kode.ilike(f"%{q1}%"),
                         tbl.c.keterangan_libur.ilike(f"%{q1}%")))
    if date_from:
        conds.append(tbl.c.tanggal_libur >= as_date(date_from))
    if date_to:
        conds.append(tbl.c.tanggal_libur <= as_date(date_to))
    total = await session.scalar(
        select(func.count()).select_from(tbl).where(*conds)
    ) or 0
    res = await session.execute(
        select(tbl).where(*conds)
        .order_by(tbl.c.tanggal_libur)
        .limit(int(page_size)).offset((int(page) - 1) * int(page_size))
    )
    return {"rows": [row_to_json(dict(r._mapping)) for r in res],
            "total": int(total), "page": int(page), "page_size": int(page_size),
            "result_sets": 1}


# ---------------------------------------------------- create (manual per tanggal)

@router.post("/setup/day-offs")
async def day_off_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Manual.aspx satu tanggal: {TanggalLibur, KeteranganLibur}; kode auto YYYYMMDD."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, TABLE, None)
    tanggal = as_date(values.get("tanggal_libur"))
    if tanggal is None:
        raise ApiLogicError("Tanggal libur wajib diisi (format yyyy-mm-dd)")
    kode = _kode_of(tanggal)
    if await _existing_kode(session, kantor, cabang, kode):
        raise ApiLogicError("Tanggal ini sudah terdaftar sebagai hari libur")
    await insert_row(session, TABLE, {
        "kode": kode,
        "tanggal_libur": tanggal,
        "keterangan_libur": values.get("keterangan_libur", ""),
    }, user)
    await commit_or_400(session)
    return envelope(id_register=kode)


# --------------------------------------------------------- generate (Automatic)

@router.post("/setup/day-offs/generate")
async def day_off_generate(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Automatic.aspx — satu endpoint utk dua mode (persis setup_day_off_create):

      * TanggalAkhir terisi  -> SEMUA tanggal di rentang [mulai..akhir] jadi
        hari libur (flag hari diabaikan);
      * TanggalAkhir kosong  -> rentang [mulai..31 Des TahunLibur] dan HANYA
        hari dengan flag 1 (Senin=0..Minggu=6 — WEEKDAY MySQL == Python weekday).

    kode = YYYYMMDD; baris dgn kode sudah ada -> dilewati (skip, bukan error).
    Return jumlah row yang dibuat.
    NB legacy: setelah insert, FE legacy memanggil setup_day_off_otorisasi +
    SP update_next_working_day — recomputenya TIDAK diport (remake tidak punya
    tabel/pembaca hari-kerja berikutnya; lihat header modul).
    """
    kantor, cabang = ctx(user)
    mulai = as_date(body.get("TanggalMulai"))
    if mulai is None:
        raise ApiLogicError("TanggalMulai wajib diisi (format yyyy-mm-dd)")
    # TanggalAkhir HANYA dianggap "diisi" kalau ada di body — legacy: tanggal
    # terisi -> DayCheck=1 utk semua hari (flag hari diabaikan)
    raw_akhir = body.get("TanggalAkhir")
    has_akhir = raw_akhir not in (None, "")
    akhir = as_date(raw_akhir) if has_akhir else None
    keterangan = str(body.get("KeteranganLibur") or "")
    flags = _weekday_flags(body)

    if akhir is None:
        tahun = body.get("TahunLibur")
        try:
            tahun = int(tahun) if tahun not in (None, "") else mulai.year
        except (TypeError, ValueError):
            raise ApiLogicError("TahunLibur tidak valid")
        akhir = dt.date(tahun, 12, 31)
    if akhir < mulai:
        raise ApiLogicError("TanggalAkhir tidak boleh sebelum TanggalMulai")
    n_days = (akhir - mulai).days + 1
    if n_days > GENERATE_MAX_DAYS:
        raise ApiLogicError(
            f"rentang terlalu panjang ({n_days} hari; maks {GENERATE_MAX_DAYS})"
        )

    created = 0
    skipped = 0
    day = mulai
    for _ in range(n_days):
        # TanggalAkhir terisi -> @DayCheck=1 selalu; kalau tidak -> flag hari itu
        selected = True if has_akhir else (flags[day.weekday()] == 1)
        if selected:
            kode = _kode_of(day)
            if await _existing_kode(session, kantor, cabang, kode):
                skipped += 1
            else:
                await insert_row(session, TABLE, {
                    "kode": kode,
                    "tanggal_libur": day,
                    "keterangan_libur": keterangan,
                }, user)
                created += 1
        day += dt.timedelta(days=1)
    await commit_or_400(session)
    return envelope(
        message=f"{created} hari libur dibuat" + (f", {skipped} dilewati (sudah ada)" if skipped else ""),
        id_register=None,
        rows=[{"dibuat": created, "dilewati": skipped}],
    )


# ------------------------------------------------------------------------ update

@router.put("/setup/day-offs")
async def day_off_update(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """PUT dgn Kode lama di body. Tanggal & keterangan boleh diedit; kalau
    tanggal berubah, kode ikut berubah (deviasi dari legacy yang melarang ganti
    tanggal — lihat header). Guard duplikat utk kode hasil baru. Persis legacy:
    SETIAP edit me-reset status_otorisasi=0 (baris hasil edit harus diotorisasi
    ulang). Helper update_row TIDAK dipakai (asumsi status_data — tabel ini
    tidak punya)."""
    kantor, cabang = ctx(user)
    kode_lama = str(body.get("Kode") or body.get("kode") or "").strip()
    if not kode_lama:
        raise ApiLogicError("field 'Kode' is required")
    tbl = await get_table(TABLE)
    row = (await session.execute(
        select(tbl).where(tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                          tbl.c.kode == kode_lama)
    )).first()
    if row is None:
        raise ApiLogicError("Hari libur tidak ditemukan")

    values = await map_payload(body, TABLE, None)
    tanggal_baru = as_date(values.get("tanggal_libur", row._mapping.tanggal_libur))
    if tanggal_baru is None:
        raise ApiLogicError("Tanggal libur wajib diisi (format yyyy-mm-dd)")
    kode_baru = _kode_of(tanggal_baru)
    if kode_baru != kode_lama and await _existing_kode(session, kantor, cabang, kode_baru):
        raise ApiLogicError("Tanggal ini sudah terdaftar sebagai hari libur")

    now = dt.datetime.now()
    await session.execute(
        update(tbl)
        .where(tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang, tbl.c.kode == kode_lama)
        .values(
            kode=kode_baru,
            tanggal_libur=tanggal_baru,
            keterangan_libur=values.get("keterangan_libur", row._mapping.keterangan_libur),
            status_otorisasi=0,
            otorisasi_date=None,
            otorisasi_user=None,
            update_user=user["sub"],
            update_date=now,
        )
    )
    await commit_or_400(session)
    return envelope(id_register=kode_baru)


# ------------------------------------------------------------------ otorisasi

@router.post("/setup/day-offs/all/authorize")
async def day_off_authorize_year(
    year: int = Query(..., ge=1900, le=9999),
    status: int = Query(1, ge=0, le=1),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Kemudahan remake (BUKAN legacy): otorisasi/batal massal semua hari libur
    setahun. Path berakhir '/authorize' -> middleware RBAC minta level authorize
    otomatis (lihat core/access.py — tidak disentuh)."""
    kantor, cabang = ctx(user)
    tbl = await get_table(TABLE)
    now = dt.datetime.now()
    res = await session.execute(
        update(tbl)
        .where(tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
               tbl.c.tanggal_libur >= dt.date(year, 1, 1),
               tbl.c.tanggal_libur <= dt.date(year, 12, 31))
        .values(
            status_otorisasi=status,
            otorisasi_date=now if status == 1 else None,
            otorisasi_user=user["sub"] if status == 1 else None,
            update_user=user["sub"],
            update_date=now,
        )
    )
    await commit_or_400(session)
    n = int(res.rowcount or 0)
    verb = "diautorisasi" if status == 1 else "dibatalkan otorisasinya"
    return envelope(message=f"{n} hari libur {year} {verb}")


@router.post("/setup/day-offs/{kode}/authorize")
async def day_off_authorize(
    kode: str,
    body: dict = Body(default={"status": 1}),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_day_off_otorisasi. set_authorized helper TIDAK dipakai (asumsi
    status_data). Deviasi: legacy menulis otorisasi_date/user walau status=0;
    kita NULL-kan saat batal (konvensi remake). update_next_working_day legacy
    tidak diport (lihat header)."""
    kantor, cabang = ctx(user)
    status = int(body.get("status", 1))
    if status not in (0, 1):
        raise ApiLogicError("status harus 0 atau 1")
    tbl = await get_table(TABLE)
    row = (await session.execute(
        select(tbl).where(tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                          tbl.c.kode == kode)
    )).first()
    if row is None:
        raise ApiLogicError("Hari libur tidak ditemukan")
    now = dt.datetime.now()
    await session.execute(
        update(tbl)
        .where(tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang, tbl.c.kode == kode)
        .values(
            status_otorisasi=status,
            otorisasi_date=now if status == 1 else None,
            otorisasi_user=user["sub"] if status == 1 else None,
            update_user=user["sub"],
            update_date=now,
        )
    )
    await commit_or_400(session)
    return envelope(id_register=kode)


# ------------------------------------------------------------------------ delete

@router.delete("/setup/day-offs/{kode}")
async def day_off_delete(
    kode: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_day_off_delete: DELETE FISIK (tabel tidak punya status_data;
    legacy juga hard delete, tanpa guard otorisasi)."""
    kantor, cabang = ctx(user)
    tbl = await get_table(TABLE)
    res = await session.execute(
        tbl.delete().where(tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                           tbl.c.kode == kode)
    )
    if not res.rowcount:
        await session.rollback()
        raise ApiLogicError("Hari libur tidak ditemukan")
    await commit_or_400(session)
    return envelope(id_register=kode)


# Export-only: day-off tidak punya status_data -> import generik (yang
# me-reuse guard service) tidak cocok; export cukup. Lihat catatan PROGRESS —
# kalau export /io/* tabel tanpa status_data ternyata perlu, guardnya ada di
# setup._list / service.list_rows (file milik owner lain, sengaja tidak disentuh).
register_io("/setup/day-offs", kind="setup", table="setup_day_off",
            id_col="kode", name_col="keterangan_libur", allow_import=False)
