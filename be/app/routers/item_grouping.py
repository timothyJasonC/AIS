"""Item Grouping (master + detail item) — port SP item_grouping_* (lihat
docs/sp_signatures.txt 1219-1285) + Pages/Inventory/ItemGrouping.aspx.cs ke
service layer Python (core/service.py); SP tidak pernah di-CALL.

Endpoint:
  GET    /inventory/item-groupings                list (field2/q1/page)
  GET    /inventory/item-groupings/{id}           baris penuh (deep-link edit FE)
  POST   /inventory/item-groupings                create (kode hybrid: manual/auto ITMGR)
  PUT    /inventory/item-groupings                update (id di body) — DITOLAK bila terotorisasi
  DELETE /inventory/item-groupings/{id}           soft delete — ditolak bila terotorisasi
  POST   /inventory/item-groupings/{id}/authorize {status:0|1}
  GET    /inventory/item-groupings/{id}/details   + dekorasi nama_item/nama_unit
  POST   /inventory/item-groupings/{id}/details   tambah 1 item (validasi item status_data=1)
  PUT    /inventory/item-groupings/{id}/details/{id_item}
  DELETE /inventory/item-groupings/{id}/details/{id_item}
  POST   /inventory/item-groupings/{id}/details/delete_all  (flow legacy delete-all + re-add)

Deviasi legacy (disengaja):
  * create legacy HYBRID — kode manual dari form kalau diisi (guard 'ID Item
    Grouping already exists.'), kalau kosong counter ref_sys 'ITMGR' pad 5
    digit. Diport persis via service.next_id. Guard duplikat TANPA filter
    status_data: baris soft-delete tetap menahan PK (konvensi masters.py).
  * Acc*_name tidak pernah dipercaya dari FE (legacy malah mengirim
    accsales.Text sebagai AccSalesName — bug). Nama selalu di-resolve ulang
    dari setup_gl_master saat save (pola doc_crud.fees_add); akun tidak
    dikenal -> 400.
  * display legacy: grid default 'KodeItemUnit/AllAktif' TIDAK ada di
    whitelist SP (FieldName1 harus ''/IDItemGrouping) -> cabang mati, grid
    default legacy sebenarnya kosong. Semua pencarian legacy hanya di
    id_item_grouping. Remake: q1 ILIKE id_item_grouping/unit/deskripsi.
    field2 AllAktif = aktif saja (konvensi masters.py) — versi SP juga
    menuntut status_otorisasi=1 yang akan menyembunyikan draf belum
    otorisasi dari grid tempat tombol Otorisasi berada.
  * update legacy me-RESET status_otorisasi=0; remake MENOLAK update master
    & mutasi detail saat status_otorisasi=1 (sesi requirement: un-authorize
    dulu). Konsekuensi: reset otorisasi tiap edit ala day-off TIDAK dipakai.
  * guard legacy 'status_aktif harus 1' pada update/delete/otorisasi (pesan
    'already reference this document') tidak diport — tidak ada mekanisme
    referensi yang membalik status_aktif di remake; guard itu cuma mengunci
    baris nonaktif selamanya (tidak bisa diaktifkan ulang lewat edit).
  * selling_price legacy: nilai <= 0 dipaksa 0; remake menolak angka negatif
    dengan 400 (jelas, tidak diam-diam mengubah input user).
  * otorisasi legacy menulis otorisasi_date/user walau status=0; remake
    ikut service.set_authorized (status=0 -> di-NULL-kan).
  * detail_create legacy tanpa validasi apa pun; remake memvalidasi item
    ada (status_data=1) + quantity wajib non-negatif.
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
    add_detail,
    clear_details,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    list_details,
    list_rows,
    next_id,
    row_to_json,
    set_authorized,
    soft_delete,
    update_row,
)

router = APIRouter()

TABLE = "item_grouping"
DETAIL = "item_grouping_details"
ID_COL = "id_item_grouping"
COUNTER = "ITMGR"  # kode counter ref_sys warisan (item_grouping_create)

ACC_PAIRS = (
    ("acc_sales", "acc_sales_name"),
    ("acc_sales_ret", "acc_sales_ret_name"),
    ("acc_sales_disc", "acc_sales_disc_name"),
)


# ---------- helpers ----------

async def _master_row(session, kantor: str, cabang: str, ident: str):
    tbl = await get_table(TABLE)
    return (await session.execute(
        select(tbl).where(tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                          tbl.c[ID_COL] == ident, tbl.c.status_data == 1)
    )).first()


async def _require_mutable_master(session, kantor: str, cabang: str, ident: str):
    """Detail hanya boleh dimutasi selama master belum diotorisasi (padanan
    legacy yang menyusun ulang detail lewat item_grouping_update)."""
    row = await _master_row(session, kantor, cabang, ident)
    if row is None:
        raise ApiLogicError("Item grouping tidak ditemukan")
    if int(row.status_otorisasi or 0) == 1:
        raise ApiLogicError(
            "Grouping sudah diotorisasi; batalkan otorisasinya dulu sebelum mengubah detail")
    return row


def _check_price(value) -> None:
    """selling_price: kosong/None boleh (default 0 di create), negatif ditolak
    (legacy memaksa <=0 jadi 0 secara diam-diam — remake: tolak dengan pesan)."""
    if value in (None, ""):
        return
    try:
        neg = float(str(value)) < 0
    except ValueError:
        raise ApiLogicError(f"field 'selling_price' expects a number, got {value!r}")
    if neg:
        raise ApiLogicError("field 'selling_price' tidak boleh negatif")


async def _apply_acc_accounts(session, kantor: str, values: dict) -> None:
    """Acc*_name SENANTIASA di-resolve ulang dari setup_gl_master — FE (dan
    bug legacy) tidak pernah dipercaya mengisi nama (pola doc_crud.fees_add).
    Hanya dipanggil utk kolom yang dikirim; akun kosong -> akun+nama di-NULL."""
    sg = await get_table("setup_gl_master")
    for acc_col, name_col in ACC_PAIRS:
        if acc_col not in values and name_col not in values:
            continue
        acc = str(values.get(acc_col) or "").strip()
        if not acc:
            values[acc_col] = None
            values[name_col] = None
            continue
        nm = (await session.execute(
            select(sg.c.account_name).where(
                sg.c.id_kantor == kantor, sg.c.account_no == acc,
                sg.c.status_data == 1).limit(1)
        )).scalar()
        if nm is None:
            raise ApiLogicError(f"Akun GL '{acc}' tidak ditemukan (setup_gl_master)")
        values[acc_col] = acc
        values[name_col] = nm


async def _decorate(session, kantor: str, rows: list[dict]) -> list[dict]:
    """Aliasing keterangan_* + nama_unit ala item_grouping_display SP."""
    ru = await get_table("ref_umum_detil")
    refmap: dict[tuple[str, str], str] = {}
    for r in (await session.execute(select(ru))).all():
        d = r._mapping
        refmap[(str(d["Kode_Referensi_Umum"]), str(d["Kode"]))] = d["Keterangan"]
    su = await get_table("setup_item_unit")
    units = {str(r._mapping["kode"]): r._mapping["keterangan"] for r in (
        await session.execute(select(su).where(su.c.id_kantor == kantor))
    )}
    for row in rows:
        row["keterangan_status_aktif"] = refmap.get(("00001", str(row.get("status_aktif"))))
        row["keterangan_status_otorisasi"] = refmap.get(("00002", str(row.get("status_otorisasi"))))
        row["nama_unit"] = units.get(str(row.get("unit") or ""))
        # label utk picker SearchSelect FE (kartu grouping di halaman item):
        # grouping gak punya kolom nama, deskripsi bisa kosong -> fallback kode
        row["nama_grouping"] = str(row.get("deskripsi") or "").strip() or row.get(ID_COL)
    return rows


# ---------- master ----------

@router.get("/inventory/item-groupings")
async def lst(
    field2: str = Query("AllAktif"),
    q1: str = Query(""),
    q2: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """item_grouping_display. q1 ILIKE id_item_grouping/unit/deskripsi
    (grouping tidak punya kolom nama). field2: All (sertakan nonaktif) /
    StatusOtorisasi (saring status_otorisasi=q2) / lainnya = aktif saja."""
    kantor, cabang = ctx(user)
    hide_inactive = field2 != "All"
    only_auth = int(q2) if field2 == "StatusOtorisasi" and q2 in ("0", "1") else None
    extra = None
    if q1:
        tbl = await get_table(TABLE)
        extra = [or_(tbl.c[ID_COL].ilike(f"%{q1}%"),
                     tbl.c.unit.ilike(f"%{q1}%"),
                     tbl.c.deskripsi.ilike(f"%{q1}%"))]
    data = await list_rows(session, TABLE, kantor, cabang,
                           search_pairs=[], hide_inactive=hide_inactive,
                           only_authorized=only_auth, extra_where=extra,
                           order_by=ID_COL, page=page, page_size=page_size)
    data["rows"] = await _decorate(session, kantor, data["rows"])
    return {**data, "result_sets": 1}


@router.get("/inventory/item-groupings/{row_id}")
async def get_row(
    row_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Baris penuh (prefill dialog edit FE saat deep-link ?edit=...)."""
    kantor, cabang = ctx(user)
    row = await _master_row(session, kantor, cabang, row_id)
    if row is None:
        raise ApiLogicError("Item grouping tidak ditemukan")
    return {"rows": await _decorate(session, kantor, [row_to_json(dict(row._mapping))])}


@router.post("/inventory/item-groupings")
async def create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """item_grouping_create. Kode hybrid persis legacy: diisi -> pakai (guard
    duplikat), kosong -> counter ITMGR. status_otorisasi=0 / status_data=1 /
    audit via service.insert_row (sama dgn INSERT legacy)."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, TABLE, None)
    ident = str(values.get(ID_COL, "") or "").strip()
    if ident:
        # TANPA filter status_data: baris soft-delete masih memegang PK.
        tbl = await get_table(TABLE)
        dup = await session.scalar(
            select(func.count()).select_from(tbl).where(
                tbl.c.id_kantor == kantor, tbl.c[ID_COL] == ident)
        )
        if dup:
            raise ApiLogicError("ID Item Grouping already exists.")
    else:
        ident = await next_id(session, kantor, COUNTER, TABLE, ID_COL)
    values[ID_COL] = ident
    if not str(values.get("unit") or "").strip():
        raise ApiLogicError("field 'unit' is required")
    _check_price(values.get("selling_price"))
    for f in ("selling_price", "auto_calculate", "print_on_invoice"):
        if values.get(f) in (None, ""):
            values[f] = 0
    await _apply_acc_accounts(session, kantor, values)
    await insert_row(session, TABLE, values, user)
    await commit_or_400(session)
    return envelope(id_register=ident)


@router.put("/inventory/item-groupings")
async def upd(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """item_grouping_update. Deviasi: baris terotorisasi DITOLAK (legacy diam-
    diam me-reset otorisasi ke 0; sesi ini minta un-authorize eksplisit dulu).
    Kode tidak boleh berubah (PK) — update_row mengecualikan id_col."""
    kantor, cabang = ctx(user)
    values = await map_payload(body, TABLE, None)
    ident = str(values.get(ID_COL, "") or "").strip()
    if not ident:
        raise ApiLogicError(f"field '{ID_COL}' is required")
    row = await _master_row(session, kantor, cabang, ident)
    if row is None:
        raise ApiLogicError("Item grouping tidak ditemukan")
    if int(row.status_otorisasi or 0) == 1:
        raise ApiLogicError(
            "Grouping sudah diotorisasi; batalkan otorisasinya dulu (un-authorize) sebelum mengubah")
    if "unit" in values and not str(values.get("unit") or "").strip():
        raise ApiLogicError("field 'unit' is required")
    _check_price(values.get("selling_price"))
    await _apply_acc_accounts(session, kantor, values)
    await update_row(session, TABLE, ID_COL, ident, values, user)
    await commit_or_400(session)
    return envelope(id_register=ident)


@router.delete("/inventory/item-groupings/{row_id}")
async def dele(
    row_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """item_grouping_delete: soft (status_data=0). Legacy melarang hapus baris
    nonaktif dengan pesan 'already referenced' — tidak diport (lihat header);
    guard wajib sesi: tolak bila terotorisasi (default service.soft_delete)."""
    await soft_delete(session, TABLE, ID_COL, row_id, user)
    await commit_or_400(session)
    return envelope(id_register=row_id)


@router.post("/inventory/item-groupings/{row_id}/authorize")
async def authorize(
    row_id: str,
    body: dict = Body(default={"status": 1}),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """item_grouping_otorisasi via service.set_authorized (status=0 ->
    otorisasi_date/user di-NULL-kan; legacy menulisnya walau batal)."""
    status = int(body.get("status", 1))
    if status not in (0, 1):
        raise ApiLogicError("status harus 0 atau 1")
    await set_authorized(session, TABLE, ID_COL, row_id, user, status)
    await commit_or_400(session)
    return envelope(id_register=row_id)


# ---------- details (child rows; tabel tanpa status_data -> DELETE fisik, persis
# item_grouping_details_delete_all legacy) ----------

async def _item_names(session, kantor: str, rows: list[dict]) -> list[dict]:
    """Dekorasi nama_item + nama_unit ala item_grouping_details_display."""
    if not rows:
        return rows
    ids = [str(r.get("id_item") or "") for r in rows if r.get("id_item")]
    units = sorted({str(r.get("unit") or "") for r in rows if r.get("unit")})
    it = await get_table("item")
    names = {str(r._mapping["id_item"]): r._mapping["nama_item"] for r in (
        await session.execute(select(it.c.id_item, it.c.nama_item).where(
            it.c.id_kantor == kantor, it.c.id_item.in_(ids)))
    )}
    su = await get_table("setup_item_unit")
    unitmap = {str(r._mapping["kode"]): r._mapping["keterangan"] for r in (
        await session.execute(select(su.c.kode, su.c.keterangan).where(
            su.c.id_kantor == kantor, su.c.kode.in_(units)))
    )} if units else {}
    for r in rows:
        r["nama_item"] = names.get(str(r.get("id_item") or ""))
        r["nama_unit"] = unitmap.get(str(r.get("unit") or ""))
    return rows


@router.get("/inventory/item-groupings/by-item/{id_item}")
async def details_by_item(
    id_item: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Grouping mana saja yang memuat item ini — dipakai kartu "Item Grouping"
    di halaman detail item (FE /items/[slug]). Master aktif saja (status_data=1);
    status_otorisasi master ikut dikirim supaya FE bisa menyembunyikan tombol
    mutasi sesuai guard _require_mutable_master di bawah."""
    kantor, cabang = ctx(user)
    dtl = await get_table(DETAIL)
    mst = await get_table(TABLE)
    res = await session.execute(
        select(dtl.c[ID_COL], dtl.c.quantity, dtl.c.unit,
               mst.c.unit.label("master_unit"), mst.c.deskripsi,
               mst.c.status_aktif, mst.c.status_otorisasi)
        .select_from(dtl.join(mst, dtl.c[ID_COL] == mst.c[ID_COL]))
        .where(dtl.c.id_kantor == kantor, dtl.c.id_cabang == cabang,
               dtl.c.id_item == id_item,
               mst.c.id_kantor == kantor, mst.c.id_cabang == cabang,
               mst.c.status_data == 1)
        .order_by(dtl.c[ID_COL])
    )
    rows = [row_to_json(dict(r._mapping)) for r in res]
    units = sorted({str(r.get("unit") or "") for r in rows if r.get("unit")})
    su = await get_table("setup_item_unit")
    unitmap = {str(r._mapping["kode"]): r._mapping["keterangan"] for r in (
        await session.execute(select(su.c.kode, su.c.keterangan).where(
            su.c.id_kantor == kantor, su.c.kode.in_(units)))
    )} if units else {}
    for r in rows:
        r["nama_unit"] = unitmap.get(str(r.get("unit") or ""))
    return {"rows": rows}


@router.get("/inventory/item-groupings/{row_id}/details")
async def details_list(
    row_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    if await _master_row(session, kantor, cabang, row_id) is None:
        raise ApiLogicError("Item grouping tidak ditemukan")
    rows = await list_details(session, DETAIL, ID_COL, row_id, kantor, cabang)
    return {"rows": await _item_names(session, kantor, rows)}


@router.post("/inventory/item-groupings/{row_id}/details")
async def details_add(
    row_id: str,
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """item_grouping_details_create + validasi remake: item harus ADA dan
    status_data=1 (legacy INSERT butu — bisa menaruh id_item karangan)."""
    kantor, cabang = ctx(user)
    await _require_mutable_master(session, kantor, cabang, row_id)
    values = await map_payload(body, DETAIL, None)
    id_item = str(values.get("id_item") or "").strip()
    if not id_item:
        raise ApiLogicError("field 'id_item' is required")
    it = await get_table("item")
    found = await session.scalar(
        select(func.count()).select_from(it).where(
            it.c.id_kantor == kantor, it.c.id_item == id_item, it.c.status_data == 1)
    )
    if not found:
        raise ApiLogicError(f"Item '{id_item}' tidak ditemukan (atau sudah dihapus)")
    # guard remake: item sudah jadi anggota grouping -> pesan jelas, bukan
    # UniqueViolation mentah dari PK (kartu grouping di halaman item membuat
    # do/tambah ulang kasus ini jadi umum)
    dtl = await get_table(DETAIL)
    dup = await session.scalar(
        select(func.count()).select_from(dtl).where(
            dtl.c.id_kantor == kantor, dtl.c.id_cabang == cabang,
            dtl.c[ID_COL] == row_id, dtl.c.id_item == id_item)
    )
    if dup:
        raise ApiLogicError(f"Item '{id_item}' sudah masuk grouping '{row_id}'")
    qty = values.get("quantity")
    if qty in (None, ""):
        raise ApiLogicError("field 'quantity' is required")
    try:
        neg = float(str(qty)) < 0
    except ValueError:
        raise ApiLogicError(f"field 'quantity' expects a number, got {qty!r}")
    if neg:
        raise ApiLogicError("field 'quantity' tidak boleh negatif")
    await add_detail(session, DETAIL, ID_COL, row_id, values, user)
    await commit_or_400(session)
    return envelope(id_register=id_item)


@router.put("/inventory/item-groupings/{row_id}/details/{id_item}")
async def details_update(
    row_id: str,
    id_item: str,
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Ubah quantity/unit satu baris (kenyamanan remake — legacy hanya punya
    delete_all + re-add lewat item_grouping_update)."""
    kantor, cabang = ctx(user)
    await _require_mutable_master(session, kantor, cabang, row_id)
    values = await map_payload(body, DETAIL, None)
    values.pop("id_item", None)
    if "quantity" in values:
        qty = values["quantity"]
        if qty in (None, ""):
            raise ApiLogicError("field 'quantity' is required")
        try:
            neg = float(str(qty)) < 0
        except ValueError:
            raise ApiLogicError(f"field 'quantity' expects a number, got {qty!r}")
        if neg:
            raise ApiLogicError("field 'quantity' tidak boleh negatif")
    if not values:
        raise ApiLogicError("tidak ada field yang mau diubah (quantity/unit)")
    dtl = await get_table(DETAIL)
    where = [dtl.c.id_kantor == kantor, dtl.c.id_cabang == cabang,
             dtl.c[ID_COL] == row_id, dtl.c.id_item == id_item]
    row = (await session.execute(select(dtl).where(*where))).first()
    if row is None:
        raise ApiLogicError("Detail item tidak ditemukan di grouping ini")
    clean = _coerce_values(dtl, values)
    if clean:
        await session.execute(update(dtl).where(*where).values(**clean))
    await commit_or_400(session)
    return envelope(id_register=id_item)


@router.delete("/inventory/item-groupings/{row_id}/details/{id_item}")
async def details_delete_one(
    row_id: str,
    id_item: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    await _require_mutable_master(session, kantor, cabang, row_id)
    dtl = await get_table(DETAIL)
    res = await session.execute(
        dtl.delete().where(dtl.c.id_kantor == kantor, dtl.c.id_cabang == cabang,
                           dtl.c[ID_COL] == row_id, dtl.c.id_item == id_item)
    )
    if not res.rowcount:
        await session.rollback()
        raise ApiLogicError("Detail item tidak ditemukan di grouping ini")
    await commit_or_400(session)
    return envelope(id_register=id_item)


@router.post("/inventory/item-groupings/{row_id}/details/delete_all")
async def details_delete_all(
    row_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """item_grouping_details_delete_all — DELETE fisik semua baris (tabel child
    warisan tanpa status_data), pola FE legacy save = delete_all lalu re-add."""
    kantor, cabang = ctx(user)
    await _require_mutable_master(session, kantor, cabang, row_id)
    n = await clear_details(session, DETAIL, ID_COL, row_id, kantor, cabang)
    await commit_or_400(session)
    return envelope(message=f"{n} baris detail dihapus")
