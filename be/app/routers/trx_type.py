"""Setup Tipe Transaksi — port of legacy Pages/Setup/Transactions.aspx.

PENTING: tabel setup_transaksi adalah MURNI referensi/master legacy (kode
transaksi + pasangan modul + limit). Posting GL remake (core/posting.py,
journal/payments/cashbook) TIDAK membaca tabel ini — kode jurnal remake
(JU/OB/MJE/JINV/...) tidak dialokasikan dari sini. Modul ini dip port utk
parity layar setup, bukan utk menggerakkan jurnal.

SPs ported (logika ditulis ulang di Python):
  setup_transaksi_display   -> GET /setup/transaction-types (field2 AllAktif /
                               All / StatusOtorisasi+q2; q1 ILIKE kode/keterangan;
                               dekorasi label ref 00012/00013 + nama akun —
                               sama seperti kolom dekorasi legacy display SP)
  setup_transaksi_create    -> POST: kode = ModulDebit+ModulCredit+NNN
                               (NNN = max(reg_no) dlm parent_code sama + 1,
                               3 digit; parent_code = CONCAT(modul_debit,
                               modul_credit); flag_status=1)
  setup_transaksi_update    -> PUT: pasangan modul berubah -> kode LAMA dilepas,
                               kode BARU di-generate; kedua cabang me-reset
                               status_otorisasi=0 (persis SP legacy)
  setup_transaksi_delete    -> DELETE: soft delete (status_data=0)
  setup_transaksi_otorisasi -> POST /setup/transaction-types/{kode}/authorize

Deviasi dari legacy (disengaja):
  * GUARD baris terpakai: SP update/delete legacy mengecek `history_gl` (tabel
    jurnal legacy; guard delete-nya malah terbalik: menOLAK delete ketika TIDAK
    ada history). Remake memposting ke master_transaksi -> guard jadi:
    master_transaksi WHERE kode_transaksi = kode AND status_transaksi = 1 utk
    SEMUA cabang kantor itu -> 400 "Tipe transaksi sudah dipakai jurnal —
    tidak bisa diubah/dihapus." (guard delete legacy yang terbalik diperbaiki).
  * Guard max reg_no legacy (`max > 999` baru meledak di padding loop) ditulis
    sehat: reg_no berikutnya tidak boleh > 999 -> 400 pesan Indonesia.
  * otorisasi legacy menulis otorisasi_date/user walau status=0; remake
    mengikuti konvensi service.set_authorized (batal -> date/user NULL).

Tabel kantor-scoped: PK (id_kantor, kode) — TANPA id_cabang.
"""
from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.metadata import get_table
from ..core.models import RefUmumDetil
from ..core.params import map_payload
from ..core.registry import register_io
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    _coerce_values,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    row_to_json,
    set_authorized,
    soft_delete,
)

router = APIRouter()

TABLE = "setup_transaksi"
IN_USE_MSG = "Tipe transaksi sudah dipakai jurnal — tidak bisa diubah/dihapus."
MAX_LIMIT_MSG = "Pengaturan transaksi sudah mencapai batas maksimal."
LIST_COLS = (
    "kode", "parent_code", "reg_no", "keterangan", "jenis_trx",
    "modul_debit", "modul_credit", "acc_debit", "acc_credit",
    "limit_debit", "limit_credit", "cetak_validasi", "cetak_slip",
    "narasi_trx", "deskripsi", "status_aktif", "status_otorisasi",
)


async def _cabang_of_kantor(session, kantor: str) -> list[str]:
    sk = await get_table("setup_kantor")
    return [str(r._mapping.id_cabang) for r in (await session.execute(
        select(sk.c.id_cabang).where(sk.c.id_kantor == kantor, sk.c.status_data == 1)
    ))]


async def _used_in_journal(session, kantor: str, kode: str) -> bool:
    """Guard legacy (diperbaiki — lihat header): baris yang sudah diposting ke
    jurnal aktif tidak boleh diedit/dihapus. master_transaksi kantor-scoped via
    setup_kantor (tabel jurnal tidak punya id_kantor)."""
    mt = await get_table("master_transaksi")
    cabang = await _cabang_of_kantor(session, kantor)
    if not cabang:
        return False
    count = await session.scalar(
        select(func.count()).select_from(mt).where(
            mt.c.kode_transaksi == kode,
            mt.c.status_transaksi == 1,
            mt.c.id_cabang.in_(cabang),
        )
    )
    return bool(count)


async def _next_reg_no(session, kantor: str, parent: str) -> int:
    """legacy: MAX(reg_no) dlm parent_code yang sama + 1 (termasuk baris
    status_data=0 — kode lama tidak boleh dipakai ulang)."""
    tbl = await get_table(TABLE)
    max_no = await session.scalar(
        select(func.coalesce(func.max(tbl.c.reg_no), 0)).where(
            tbl.c.id_kantor == kantor, tbl.c.parent_code == parent
        )
    )
    nxt = int(max_no or 0) + 1
    if nxt > 999:
        raise ApiLogicError(MAX_LIMIT_MSG)
    return nxt


def _make_kode(parent: str, reg_no: int) -> str:
    return f"{parent}{str(reg_no).zfill(3)}"  # legacy: pad 3 digit


async def _kode_free(session, kantor: str, kode: str) -> bool:
    tbl = await get_table(TABLE)
    count = await session.scalar(
        select(func.count()).select_from(tbl).where(
            tbl.c.id_kantor == kantor, tbl.c.kode == kode
        )
    )
    return not count


# ------------------------------------------------------------------ list (display)

@router.get("/setup/transaction-types")
async def trx_type_list(
    field2: str = Query("AllAktif"),
    q1: str = Query(""),
    q2: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_transaksi_display, kantor-scoped (tanpa cabang). q1 ILIKE kode/
    keterangan. field2: AllAktif (aktif+otorisasi) / All / StatusOtorisasi (q2)."""
    kantor, _ = ctx(user)
    tbl = await get_table(TABLE)
    conds = [tbl.c.id_kantor == kantor, tbl.c.status_data == 1]
    if field2 == "AllAktif":
        conds.append(tbl.c.status_aktif == 1)
        conds.append(tbl.c.status_otorisasi == 1)
    elif field2 == "StatusOtorisasi" and q2 in ("0", "1"):
        conds.append(tbl.c.status_otorisasi == int(q2))
    if q1:
        conds.append(or_(tbl.c.kode.ilike(f"%{q1}%"), tbl.c.keterangan.ilike(f"%{q1}%")))
    total = await session.scalar(
        select(func.count()).select_from(tbl).where(*conds)
    ) or 0
    sel = select(*(tbl.c[c] for c in LIST_COLS)).where(*conds)
    res = await session.execute(sel.order_by(tbl.c.kode).limit(int(page_size)).offset((int(page) - 1) * int(page_size)))
    rows = [row_to_json(dict(r._mapping)) for r in res]

    # dekorasi label ala display SP legacy: ref 00012 (jenis trx), ref 00013
    # (modul), nama akun COA utk acc_debit/acc_credit
    ref = (await session.execute(
        select(RefUmumDetil.kode_referensi_umum, RefUmumDetil.kode, RefUmumDetil.keterangan)
        .where(RefUmumDetil.kode_referensi_umum.in_(("00012", "00013")))
    )).all()
    jenis = {str(r.kode): r.keterangan for r in ref if r.kode_referensi_umum == "00012"}
    modul = {str(r.kode): r.keterangan for r in ref if r.kode_referensi_umum == "00013"}
    sg = await get_table("setup_gl_master")
    acc = {str(r._mapping.account_no).strip(): r._mapping.account_name for r in (
        await session.execute(select(sg.c.account_no, sg.c.account_name).where(
            sg.c.id_kantor == kantor, sg.c.status_data == 1
        ))
    )}
    for r in rows:
        r["jenis_transaksi"] = jenis.get(str(r.get("jenis_trx") or ""), None)
        r["keterangan_modul_debit"] = modul.get(str(r.get("modul_debit") or ""), None)
        r["keterangan_modul_credit"] = modul.get(str(r.get("modul_credit") or ""), None)
        r["account_name_debit_acc"] = acc.get(str(r.get("acc_debit") or "").strip())
        r["account_name_credit_acc"] = acc.get(str(r.get("acc_credit") or "").strip())
    return {"rows": rows, "total": int(total), "page": int(page),
            "page_size": int(page_size), "result_sets": 1}


# ------------------------------------------------------------------------ create

@router.post("/setup/transaction-types")
async def trx_type_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_transaksi_create: kode auto = ModulDebit+ModulCredit+NNN.
    Field FE PascalCase (KeteranganTrx, ModulDebit, ...) dipeta params.py."""
    kantor, _ = ctx(user)
    values = await map_payload(body, TABLE, None)
    modul_d = str(values.get("modul_debit") or "").strip()
    modul_c = str(values.get("modul_credit") or "").strip()
    if not modul_d or not modul_c:
        raise ApiLogicError("ModulDebit dan ModulCredit wajib dipilih")
    parent = modul_d + modul_c
    reg_no = await _next_reg_no(session, kantor, parent)
    kode = _make_kode(parent, reg_no)
    if not await _kode_free(session, kantor, kode):
        raise ApiLogicError("Data sudah terdaftar (kode sama)")

    values.update({
        "kode": kode,
        "parent_code": parent,
        "reg_no": reg_no,
        "flag_status": 1,  # persis SP: baris hasil create selalu flag_status=1
        "status_otorisasi": 0,
        "status_data": 1,
    })
    await insert_row(session, TABLE, values, user)
    await commit_or_400(session)
    return envelope(id_register=kode)


# ------------------------------------------------------------------------ update

@router.put("/setup/transaction-types")
async def trx_type_update(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_transaksi_update. Kode lama di body (KodeTrx/kode). Kalau pasangan
    modul D/C BERUBAH: kode lama dilepas, kode baru di-generate dari parent_code
    baru (persis SP). Dua-duanya me-reset status_otorisasi=0 (SP legacy begitu —
    hasil edit harus diotorisasi ulang). Guard: baris terpakai jurnal -> 400."""
    kantor, _ = ctx(user)
    kode_lama = str(body.get("KodeTrx") or body.get("Kode") or body.get("kode") or "").strip()
    if not kode_lama:
        raise ApiLogicError("field 'KodeTrx' is required")
    tbl = await get_table(TABLE)
    row = (await session.execute(
        select(tbl).where(tbl.c.id_kantor == kantor, tbl.c.kode == kode_lama,
                          tbl.c.status_data == 1)
    )).first()
    if row is None:
        raise ApiLogicError("data not found")
    if await _used_in_journal(session, kantor, kode_lama):
        raise ApiLogicError(IN_USE_MSG)

    values = await map_payload(body, TABLE, None)
    # kolom identitas/PK tidak boleh ditimpa lewat body mentah
    for k in ("id_kantor", "kode", "parent_code", "reg_no", "flag_status"):
        values.pop(k, None)

    modul_d = str(values.get("modul_debit", row._mapping.modul_debit) or "").strip()
    modul_c = str(values.get("modul_credit", row._mapping.modul_credit) or "").strip()
    if not modul_d or not modul_c:
        raise ApiLogicError("ModulDebit dan ModulCredit wajib dipilih")
    parent_lama = str(row._mapping.parent_code or "")
    parent_baru = modul_d + modul_c

    now = dt.datetime.now()
    kode_baru = kode_lama
    if parent_baru != parent_lama:
        reg_no = await _next_reg_no(session, kantor, parent_baru)
        kode_baru = _make_kode(parent_baru, reg_no)
        if not await _kode_free(session, kantor, kode_baru):
            raise ApiLogicError("Data sudah terdaftar (kode sama)")
        values.update({"kode": kode_baru, "parent_code": parent_baru, "reg_no": reg_no})

    clean = _coerce_values(tbl, values)
    # reset otorisasi + audit — persis kedua cabang SP update legacy
    clean.update({
        "status_otorisasi": 0, "otorisasi_date": None, "otorisasi_user": None,
        "update_user": user["sub"], "update_date": now,
    })
    await session.execute(
        update(tbl).where(tbl.c.id_kantor == kantor, tbl.c.kode == kode_lama,
                          tbl.c.status_data == 1).values(**clean)
    )
    await commit_or_400(session)
    return envelope(id_register=kode_baru)


# ------------------------------------------------------------------------ delete

@router.delete("/setup/transaction-types/{kode}")
async def trx_type_delete(
    kode: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_transaksi_delete: soft delete (status_data=0). Guard legacy:
    terpakai jurnal -> 400 (guard legacy terbalik — lihat header). Tambahan
    konvensi remake: baris terotorisasi harus di-un-authorize dulu."""
    kantor, _ = ctx(user)
    if await _used_in_journal(session, kantor, kode):
        raise ApiLogicError(IN_USE_MSG)
    await soft_delete(session, TABLE, "kode", kode, user, cabang_scoped=False)
    await commit_or_400(session)
    return envelope(id_register=kode)


# --------------------------------------------------------------------- otorisasi

@router.post("/setup/transaction-types/{kode}/authorize")
async def trx_type_authorize(
    kode: str,
    body: dict = Body(default={"status": 1}),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """setup_transaksi_otorisasi (tanpa guard jurnal — otorisasi master aman;
    guard cuma utk edit/hapus, persis SP). Helper set_authorized dipakai."""
    kantor, _ = ctx(user)
    await set_authorized(session, TABLE, "kode", kode, user,
                         int(body.get("status", 1)), cabang_scoped=False)
    await commit_or_400(session)
    return envelope(id_register=kode)


# Murni referensi legacy; posting GL remake tidak membaca tabel ini (header).
# Import dinonaktifkan: kode selalu ter-generate dari pasangan modul, bukan
# dari sheet. kantor-scoped: cabang_scoped=False.
register_io("/setup/transaction-types", kind="setup", table="setup_transaksi",
            id_col="kode", name_col="keterangan", list_cols=LIST_COLS,
            cabang_scoped=False, allow_import=False)
