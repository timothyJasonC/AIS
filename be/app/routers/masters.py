"""Master-data endpoints — pure API logic (no stored procedures are called).

Reference implementation of the service-layer pattern (see core/service.py).
Semantics ported from item_*/customer_*/vendor_*/bank_account_* SPs:

- create: optional explicit id + duplicate guard ("ID already exists."),
  otherwise ref_sys counter (ITEM / CSTMR / VNDOR; bank_account has no legacy
  counter — account number is required);
- list: legacy combos — field2 All (include inactive) / AllAktif (active only)
  / StatusOtorisasi (filter by q2), q1..q3 LIKE-search field1..3; rows are
  decorated with the same keterangan_* alias columns the *_display SPs gave;
- PUT update, DELETE soft-delete (status_data=0), authorize toggle.
"""
from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.metadata import get_table
from ..core.params import map_payload
from ..core.registry import register_io
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    list_rows,
    next_id,
    row_to_json,
    set_authorized,
    soft_delete,
    update_row,
)

router = APIRouter()


# ---------- display decoration (mirrors *_display SP keterangan_* columns) ----------

async def _maps_for(session, kantor: str, cabang: str) -> dict:
    """Lookup maps used to decorate list rows with keterangan_* labels."""
    ru = await get_table("ref_umum_detil")
    refs = (await session.execute(select(ru))).all()
    refmap: dict[tuple[str, str], str] = {}
    for r in refs:
        d = r._mapping
        refmap[(str(d["Kode_Referensi_Umum"]), str(d["Kode"]))] = d["Keterangan"]

    su = await get_table("setup_item_unit")
    units = {str(r._mapping["kode"]): r._mapping["keterangan"] for r in (
        await session.execute(select(su).where(su.c.id_kantor == kantor))
    )}
    sd = await get_table("setup_department")
    deps = {str(r._mapping["id_department"]): r._mapping["nama_department"] for r in (
        await session.execute(select(sd).where(sd.c.id_kantor == kantor))
    )}
    sw = await get_table("setup_warehouse")
    whs = {str(r._mapping["id_warehouse"]): r._mapping["warehouse_name"] for r in (
        await session.execute(
            select(sw).where(sw.c.id_kantor == kantor, sw.c.id_cabang == cabang)
        )
    )}
    return {"ref": refmap, "unit": units, "dep": deps, "wh": whs}


def _decorate(rows: list[dict], maps: dict, table: str) -> list[dict]:
    ref = maps["ref"]

    def label(code_ref, code):
        return ref.get((code_ref, str(code))) if code not in (None, "") else None

    for row in rows:
        row["keterangan_status_aktif"] = label("00001", row.get("status_aktif"))
        row["keterangan_status_otorisasi"] = label("00002", row.get("status_otorisasi"))
        if table == "item":
            row["keterangan_item_type"] = label("00015", row.get("item_type"))
            row["keterangan_inventory_part_type"] = label("00016", row.get("inventory_part_type"))
            row["keterangan_time_unit"] = label("00017", row.get("time_unit"))
            row["keterangan_item_unit"] = maps["unit"].get(str(row.get("item_unit") or ""))
            row["nama_department"] = maps["dep"].get(str(row.get("id_department") or ""))
            row["warehouse_name"] = maps["wh"].get(str(row.get("id_warehouse") or ""), "CENTRE")
            if row.get("sub_item_no"):
                row["sub_item_name"] = row.get("sub_item_no")  # resolved below when needed
    return rows


# ---------- generic master CRUD factory ----------

def register_master(
    *,
    path: str,
    table: str,
    id_col: str,
    ref_code: str | None,
    search_cols: tuple[str, str, str],
    name_col: str | None = None,
    required: tuple[str, ...] = ("id_col_sentinel",),
    cabang_scoped: bool = True,
    list_cols: tuple[str, ...] = (),
):
    """Registers GET/POST/PUT/DELETE/{id} + /{id}/authorize for one master.
    `list_cols` projects the list query down to what the grid + edit form
    prefill actually read; empty = full row."""

    @router.get(path)
    async def lst(
        field2: str = Query("AllAktif"),
        q1: str = Query(""),
        q2: str = Query(""),
        q3: str = Query(""),
        page: int = Query(1, ge=1),
        page_size: int = Query(25, ge=1, le=200),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        kantor, cabang = ctx(user)
        hide_inactive = field2 != "All"
        only_auth = None
        if field2 == "StatusOtorisasi":
            only_auth = int(q2) if q2 in ("0", "1") else None
        extra = None
        if q1:
            tbl = await get_table(table)
            like = or_(tbl.c[search_cols[0]].ilike(f"%{q1}%"),
                       tbl.c[id_col].ilike(f"%{q1}%"))
            if name_col:
                like = or_(like, tbl.c[name_col].ilike(f"%{q1}%"))
            extra = [like]
        page_data = await list_rows(
            session, table, kantor, cabang,
            search_pairs=list(zip(search_cols[1:], (q2, q3))),
            hide_inactive=hide_inactive,
            only_authorized=only_auth,
            cabang_scoped=cabang_scoped,
            extra_where=extra,
            order_by=id_col,
            columns=list_cols or None,
            page=page,
            page_size=page_size,
        )
        page_data["rows"] = _decorate(page_data["rows"], await _maps_for(session, kantor, cabang), table)
        return {**page_data, "result_sets": 1}

    @router.get(f"{path}/{{row_id}}")
    async def get_row(
        row_id: str,
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        """Full (und projected) decorated row — the record detail pages and
        edit prefills read this instead of a slim list row."""
        kantor, cabang = ctx(user)
        tbl = await get_table(table)
        conds = [tbl.c.id_kantor == kantor, tbl.c[id_col] == row_id, tbl.c.status_data == 1]
        if cabang_scoped and "id_cabang" in tbl.c:
            conds.append(tbl.c.id_cabang == cabang)
        rows = [row_to_json(dict(r._mapping)) for r in (await session.execute(select(tbl).where(*conds)))]
        if not rows:
            raise ApiLogicError("data not found")
        return {"rows": _decorate(rows, await _maps_for(session, kantor, cabang), table)}

    @router.post(path)
    async def create(
        body: dict = Body(...),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        kantor, cabang = ctx(user)
        values = await map_payload(body, table, None)
        ident = str(values.get(id_col, "") or "").strip()
        tbl = await get_table(table)
        if ident:
            # NB: no status_data filter — a soft-deleted row still holds the
            # PK, so its id can never be reused (legacy behaviour).
            dup = await session.scalar(
                select(func.count()).select_from(tbl).where(
                    tbl.c.id_kantor == kantor, tbl.c[id_col] == ident
                )
            )
            if dup:
                raise ApiLogicError("ID already exists (possibly a deleted record).")
        else:
            if ref_code is None:
                raise ApiLogicError(f"{id_col} is required")
            ident = await next_id(session, kantor, ref_code, table, id_col)
        values[id_col] = ident
        for f in required:
            if f in ("id_col_sentinel",):
                continue
            if not str(values.get(f, "") or "").strip():
                raise ApiLogicError(f"field '{f}' is required")
        await insert_row(session, table, values, user)
        await commit_or_400(session)
        return envelope(id_register=ident)

    @router.put(path)
    async def upd(
        body: dict = Body(...),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        values = await map_payload(body, table, None)
        ident = str(values.get(id_col, "") or "").strip()
        if not ident:
            raise ApiLogicError(f"{id_col} is required")
        await update_row(session, table, id_col, ident, values, user,
                         cabang_scoped=cabang_scoped)
        await commit_or_400(session)
        return envelope(id_register=ident)

    @router.delete(f"{path}/{{row_id}}")
    async def dele(
        row_id: str,
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        await soft_delete(session, table, id_col, row_id, user,
                          cabang_scoped=cabang_scoped)
        await commit_or_400(session)
        return envelope(id_register=row_id)

    @router.post(f"{path}/{{row_id}}/authorize")
    async def authorize(
        row_id: str,
        body: dict = Body(default={"status": 1}),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        status = int(body.get("status", 1))
        await set_authorized(session, table, id_col, row_id, user, status,
                             cabang_scoped=cabang_scoped)
        await commit_or_400(session)
        return envelope(id_register=row_id)

    register_io(path, kind="master", table=table, id_col=id_col, name_col=name_col,
                list_cols=list_cols, required=required, cabang_scoped=cabang_scoped)


# ---------- entity wiring (counter codes from the legacy *_create SP bodies) ----------
# list_cols = grid columns + decoration sources + the columns the edit form
# prefills from the row. Audit/geo/derived columns the UI never reads (and the
# image_data blob on item) are left out on purpose. bank_account keeps the
# full select: no FE page config exists for it, so a projection would guess.

register_master(
    path="/items", table="item", id_col="id_item", ref_code="ITEMS", name_col="nama_item",
    search_cols=("id_item", "nama_item", "item_unit"),
    required=("nama_item",),
    list_cols=("id_item", "sub_item_no", "nama_item", "item_type", "time_unit", "item_unit",
               "id_department", "id_warehouse", "default_standard_cost", "deskripsi",
               "inventory_part_type", "delivery_lead_time", "barcode_no",
               "status_aktif", "status_otorisasi"),
)
register_master(
    path="/customers", table="customer", id_col="id_customer", ref_code="CSTMR", name_col="nama_customer",
    search_cols=("id_customer", "nama_customer", "email_customer"),
    required=("nama_customer",),
    list_cols=("id_customer", "nama_customer", "phone_customer", "hp_customer", "fax_customer",
               "email_customer", "web_customer", "default_currency", "billing_address",
               "billing_area", "billing_postall_code", "billing_country", "delivery_address",
               "delivery_area", "delivery_postall_code", "delivery_country",
               "default_sales_discount", "default_sales_desc", "deskripsi",
               "status_aktif", "status_otorisasi"),
)
register_master(
    path="/vendors", table="vendor", id_col="id_vendor", ref_code="VNDOR", name_col="nama_vendor",
    search_cols=("id_vendor", "nama_vendor", "email"),
    required=("nama_vendor",),
    list_cols=("id_vendor", "nama_vendor", "alamat", "dati2", "kodepos", "id_negara",
               "no_telp", "no_hp", "no_fax", "email", "contact_person", "webpage", "valuta",
               "deskripsi", "status_aktif", "status_otorisasi"),
)
# NB: the REAL PK of bank_account is (id_kantor, id_cabang, nomor_rekening) —
# the old id_col="account_no" was a phantom column (GET/POST/PUT/DELETE all
# failed with KeyError). Fixed to nomor_rekening, matching the FE page.
register_master(
    path="/bank-accounts", table="bank_account", id_col="nomor_rekening", ref_code=None, name_col="nama_pemilik",
    search_cols=("nomor_rekening", "nama_pemilik", "jenis_penempatan"),
    required=("nomor_rekening", "nama_pemilik"),
    # NB: bank_account has NO status_aktif column — AllAktif combo degrades
    # to "authorized only" here (same as setup_item_unit).
    list_cols=("nomor_rekening", "nama_pemilik", "sandi_bank", "jenis_penempatan", "valuta",
               "lokasi_bank", "tanggal_buka", "saldo_awal", "gl_induk",
               "status_data", "status_otorisasi"),
)


# ---------- related documents (chatter) — halaman record customer/vendor ----------
# Odoo-style chatter: semua dokumen yang merujuk partner ini (quotations s/d
# returns), digabung per tanggal desc. Items sengaja TIDAK dapat chatter: item
# bukan entitas transaksional — pelacakan per item butuh scan 8 tabel detail
# dan tidak ada presedennya di app lama.

_PARTNER_DOCS = {
    "customers": [
        ("Sales Quotation", "sales_quotation", "id_sales_quotation", "sales_quotation_date", "id_customer", None),
        ("Sales Order", "sales_order", "id_sales_order", "sales_order_date", "id_customer", None),
        ("Delivery Order", "delivery_order", "id_delivery_order", "delivery_order_date", "id_customer", None),
        ("Sales Invoice", "transaction_invoice", "id_transaction_invoice", "transaction_invoice_date", "id_customer_and_vendor", 1),
        ("Sales Return", "sales_return", "id_sales_return", "sales_return_date", "id_customer", None),
    ],
    "vendors": [
        ("Purchase Quotation", "purchase_quotation", "id_purchase_quotation", "purchase_quotation_date", "id_vendor", None),
        ("Purchase Order", "purchase_order", "id_purchase_order", "purchase_order_date", "id_vendor", None),
        ("Receive Item", "receive_item", "id_receive_item", "receive_item_date", "id_vendor", None),
        ("Purchase Invoice", "transaction_invoice", "id_transaction_invoice", "transaction_invoice_date", "id_customer_and_vendor", 2),
        ("Purchase Return", "purchase_return", "id_purchase_return", "purchase_return_date", "id_vendor", None),
    ],
}


async def _partner_documents(entity: str, row_id: str, user: dict, session: AsyncSession) -> list[dict]:
    kantor, cabang = ctx(user)
    rows: list[dict] = []
    for label, table, id_col, date_col, fk, tval in _PARTNER_DOCS[entity]:
        tbl = await get_table(table)
        conds = [tbl.c.id_kantor == kantor, tbl.c.id_cabang == cabang,
                 tbl.c.status_data == 1, tbl.c[fk] == row_id]
        if tval is not None:
            conds.append(tbl.c.transaction_type == tval)
        sel_cols = [tbl.c[id_col], tbl.c[date_col], tbl.c.status_aktif, tbl.c.status_otorisasi]
        has_money = "grand_total" in tbl.c
        if has_money:
            sel_cols.append(tbl.c.grand_total)
        res = await session.execute(
            select(*sel_cols).where(*conds).order_by(tbl.c[date_col].desc()).limit(10)
        )
        for r in res:
            m = r._mapping
            rows.append(row_to_json({
                "tipe": label, "no_dok": m[id_col], "tanggal": m[date_col],
                "status_aktif": m.status_aktif, "status_otorisasi": m.status_otorisasi,
                "grand_total": m.grand_total if has_money else None,
            }))
    rows.sort(key=lambda x: str(x.get("tanggal") or ""), reverse=True)
    return rows[:25]


@router.get("/customers/{row_id}/documents")
async def customer_documents(
    row_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return {"rows": await _partner_documents("customers", row_id, user, session)}


@router.get("/vendors/{row_id}/documents")
async def vendor_documents(
    row_id: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    return {"rows": await _partner_documents("vendors", row_id, user, session)}
