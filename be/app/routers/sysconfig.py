"""Parameter Sistem — port of legacy Pages/Setup/GlobalParam.aspx (menu 00019).

SPs ported (logika ditulis ulang di Python, SP tidak diport — PostgreSQL move):
  system_config_display  -> GET /setup/config/rows   (paginated + q1; SP legacy
                            cuma terima IDKantor tanpa filter search apa pun —
                            q1 ILIKE kode/description + page/page_size =
                            KEMUDAHAN REMAKE, bukan legacy)
  system_config_update   -> PUT /setup/config (by kode; kode = PK, tidak bisa
                            berganti nama — sama seperti legacy)
  system_config_create   -> POST /setup/config
  system_config_delete   -> DELETE /setup/config/{kode} (HARD DELETE)
  system_config_delete_all TIDAK diport — legacy punya tombol "hapus semua
    parameter sekantor" yang merusak total; remake pakai hapus per baris.

DEVIASI DIPERSETUJUI PROJECT: legacy GlobalParam.aspx hanya bisa EDIT baris
yang sudah ada (tombol Process -> system_config_update utk semua baris repeater;
tidak ada UI create) dan tabel system_config di lapangan kosong selamanya.
Remake boleh CRUD penuh (create/edit/delete) supaya parameter global bisa
diisi dari UI.

Kenapa register_setup() (routers/setup.py) TIDAK dipakai di sini:
  * system_config TIDAK punya status_data/status_aktif/status_otorisasi maupun
    audit cols — guard create register_setup mereferensi tbl.c.status_data
    (AttributeError), soft_delete/update_row/set_authorized sama asumsinya,
    dan endpoint authorize tidak ada artinya.
  * register_setup memanggil register_io; modul ini sengaja TIDAK daftar io.
  * tabel ini kantor-scoped murni (PK = id_kantor+kode, tanpa id_cabang) ->
    list_rows(cabang_scoped=False); helper me-guard kolom yang tidak ada,
    jadi hide_inactive aman (tidak menambah filter apa-apa).
DELETE fisik boleh (keputusan sama dgn day-off): tidak ada status_data utk
di-set 0, dan tidak ada FK/referensi ke system_config di remake.
"""
from __future__ import annotations

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.metadata import get_table
from ..core.params import map_payload
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    _coerce_values,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    list_rows,
)

router = APIRouter()

TABLE = "system_config"


# ------------------------------------------------------------------ list (display)

@router.get("/setup/config/rows")
async def config_list(
    q1: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """system_config_display + kemudahan remake (q1/pagination). Kantor-scoped
    murni — tanpa id_cabang, tanpa status_data (list_rows me-guard kolom yang
    tidak ada sehingga hide_inactive/status_data tidak menambah filter)."""
    kantor, cabang = ctx(user)
    tbl = await get_table(TABLE)
    extra = None
    if q1:
        like = f"%{q1}%"
        extra = [or_(tbl.c.kode.ilike(like), tbl.c.description.ilike(like))]
    data = await list_rows(
        session, TABLE, kantor, cabang,
        search_pairs=[], cabang_scoped=False,
        extra_where=extra, order_by="kode",
        page=page, page_size=page_size,
    )
    return {**data, "result_sets": 1}


# ------------------------------------------------------------------------ create

@router.post("/setup/config")
async def config_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Deviasi: create penuh (legacy cuma edit baris existing). Guard duplikat
    tanpa status_data (kolomnya tidak ada; PK id_kantor+kode melindungi juga —
    insert_row memetakan IntegrityError ke 400 kalau ada race)."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, TABLE, None)
    values.pop("id_kantor", None)  # tenant selalu dari token
    ident = str(values.get("kode", "") or "").strip()
    if not ident:
        raise ApiLogicError("field 'kode' is required")
    values["kode"] = ident
    tbl = await get_table(TABLE)
    dup = await session.scalar(
        select(func.count()).select_from(tbl).where(
            tbl.c.id_kantor == kantor, tbl.c.kode == ident
        )
    )
    if dup:
        raise ApiLogicError("ID already exists.")
    await insert_row(session, TABLE, values, user)
    await commit_or_400(session)
    return envelope(id_register=ident)


# ------------------------------------------------------------------------ update

@router.put("/setup/config")
async def config_update(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """system_config_update: kunci = Kode (PK, tidak bisa ganti nama — persis
    legacy yang memperlakukan Kode sbg identifier baris). update_row TIDAK
    dipakai (asumsi status_data); coercion manual via _coerce_values."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, TABLE, None)
    kode = str(values.get("kode", "") or "").strip()
    if not kode:
        raise ApiLogicError("field 'kode' is required")
    values.pop("id_kantor", None)
    values.pop("kode", None)
    tbl = await get_table(TABLE)
    row = (await session.execute(
        select(tbl).where(tbl.c.id_kantor == kantor, tbl.c.kode == kode)
    )).first()
    if row is None:
        raise ApiLogicError("Parameter tidak ditemukan")
    clean = _coerce_values(tbl, values)
    if clean:
        await session.execute(
            update(tbl).where(tbl.c.id_kantor == kantor, tbl.c.kode == kode).values(**clean)
        )
    await commit_or_400(session)
    return envelope(id_register=kode)


# ------------------------------------------------------------------------ delete

@router.delete("/setup/config/{kode}")
async def config_delete(
    kode: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """HARD DELETE (tabel tanpa status_data; keputusan sama seperti day-off).
    system_config_delete_all legacy TIDAK diport (lihat header)."""
    kantor, cabang = ctx(user)
    tbl = await get_table(TABLE)
    res = await session.execute(
        tbl.delete().where(tbl.c.id_kantor == kantor, tbl.c.kode == kode)
    )
    if not res.rowcount:
        await session.rollback()
        raise ApiLogicError("Parameter tidak ditemukan")
    await commit_or_400(session)
    return envelope(id_register=kode)
