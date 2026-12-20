"""Service-layer document CRUD — the Python replacement for the legacy
document stored procedures (*_create/_update/_delete/_otorisasi/_display/
*_details_*), which were dropped with the move to PostgreSQL.

Endpoints per entity (same REST shape the FE already consumes):
  GET    {path}                       -> slim paginated rows {rows,total,page,page_size}
                                         + legacy display aliases
  GET    {path}/{id}                  -> full decorated header row (edit-form prefill)
  POST   {path}                       -> create (counter id, dup guard, period gate)
  PUT    {path}                       -> update (period gate)
  DELETE {path}/{id}                  -> soft delete (must un-authorize first)
  POST   {path}/{id}/authorize        -> authorize / un-authorize
                                         (inventory docs also post/reverse
                                          the stock mutasi — core/stock.py)
  GET|POST|DELETE {path}/{id}/details -> child rows (blocked while authorized)
  GET|POST|DELETE {path}/{id}/other-fees (optional)

Parity with the legacy SP bodies:
  - explicit id -> "ID already exists." guard; empty id -> padded ref_sys counter
    (SLQUO/SLORD/DLORD/TRINV/SLRET/PRQUO/PRORD/RITEM/PRRET/ITMTR/ITMAJ/ITMOR);
  - *_display aliases: customer_name, vendor_name, payment_type_name, fob_name,
    keterangan_status_aktif/otorisasi, warehouse_from_name/warehouse_to_name,
    nama_warehouse, so_total_price; details get nama_item/nama_unit/nama_department;
  - field2 combos All / AllAktif (aktif+otorisasi) / StatusOtorisasi (q2);
  - detail mutation requires an un-authorized header (legacy quirk).
"""
from __future__ import annotations

from dataclasses import dataclass, field

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import and_, case, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .accounts import AccountCtx
from .db import get_session
from .metadata import get_table
from .params import map_payload
from .posting import post_pairs, resolve_journal, void_legs
from .stock import STOCK_DOCS, post_document, unpost_document
from .registry import register_io
from .security import get_current_user
from .service import (
    ApiLogicError,
    add_detail,
    check_period,
    clear_details,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    jsonable,
    next_id,
    row_to_json,
    set_authorized,
    soft_delete,
    update_row,
)


@dataclass(frozen=True)
class DocSpec:
    table: str
    id_col: str
    ref_code: str
    date_col: str
    title: str = "document"
    invoice_type: int | None = None          # transaction_invoice: 1 sales / 2 purchase
    customer_fk: str | None = None          # header column holding a customer id
    vendor_fk: str | None = None            # header column holding a vendor id
    partner_fk: str | None = None           # invoice: one column holding either
    terms_fk: str | None = "payment_type"   # -> setup_terms.terms_name
    fob: str | None = "fob"                 # -> ref_umum_detil 00024
    wh_from: str | None = None              # item_transfer.warehouse_from
    wh_to: str | None = None                # item_transfer.warehouse_to
    id_warehouse: str | None = None         # -> nama_warehouse (adjustment/order)
    details_table: str | None = None
    other_fees_table: str | None = None
    required: tuple[str, ...] = ()
    # (out_key, ref_table, header_ref_col, ref_id_col, ref_out_col)
    synth_totals: tuple[tuple[str, str, str, str, str], ...] = ()
    # (out_key, detail_table, detail_id_col, detail_wh_col)
    wh_from_detail: tuple[str, str, str, str] | None = None
    # receive_item rows bump purchase_order_item_details.quantity_received
    # (the legacy receive_item_item_details_create SP kept that column in sync)
    po_received_sync: bool = False
    # Legacy "*_update_status_aktif_*" consumed-marking (port):
    # (this doc's header ref col, source table, source id col, mode,
    #  source details table). Creating / updating / deleting THIS doc (and,
    # for qty mode, mutating its details) recomputes the source's status_aktif:
    #   mode ""   : 4 = any live doc of this type links it, else 1
    #               (so_update_status_aktif_sq, po_update_status_aktif_pq)
    #   mode "qty": per-item quantity compare (do_update_status_aktif_so,
    #               ri_update_status_aktif_po): all source lines fully sent
    #               -> 4, some sent -> 5, none -> 1. "Sent" = sum over THIS
    #               doc's live details whose header links the source.
    # Pickers run with field2=AllAktif so a fully-consumed source disappears
    # from the list — the one2one the legacy app enforced (DO/RI pickers pass
    # field2=All instead, since partial delivery/receipt is legitimate).
    consumes: tuple[tuple[str, str, str, str, str], ...] = ()
    # Delivery / receipt lines carry quantity but NO money of their own
    # (delivery_order_item_details has no price column at all,
    # receive_item_item_details only base_price). Legacy
    # delivery_order_item_details_display / receive_item_item_details_display
    # therefore joined the linked source document's line for the SAME item
    # (so_sales_price / so_vat / so_tax_code / so_tax_rate / so_total_price /
    # so_discount_percent / so_discount_decimal, po_* on the purchase side) plus
    # the item's default price (item_sales.default_selling_price /
    # item_purchase.purchase_price) — without it an invoice built from a DO/RI
    # has nothing to bill. Same decoration here, named {prefix}{column}:
    #   (source details table, this doc's header ref col, prefix,
    #    fallback item table, fallback price column)
    price_from_source: tuple[str, str, str, str, str] | None = None
    # Columns the list endpoint SELECTs (empty -> auto set from the spec, see
    # _auto_list_cols). The list view only renders these + the decoration
    # aliases; the full header row is fetched via GET {path}/{id}.
    list_cols: tuple[str, ...] = ()
    # Column defaults applied on EVERY detail-row add (chain-copy bodies and
    # hand-built bodies alike) — exists because some legacy detail tables are
    # NOT NULL on snapshot columns the copy has nothing for
    # (item_transfer/item_adjustment_details.current_quantity).
    detail_defaults: dict = field(default_factory=dict)
    # Extra columns q1 LIKE-searches in addition to the id column.
    search_cols: tuple[str, ...] = ()


def _only_cols(tbl, cols) -> list:
    """Filter/dedupe a column-name list down to columns the table really has."""
    seen, out = set(), []
    for c in cols:
        if c and c in tbl.c and c not in seen:
            seen.add(c)
            out.append(c)
    return out


def _auto_list_cols(spec: DocSpec, tbl) -> list:
    """Default slim projection: keys + status columns + everything the
    decoration/lookup logic reads + the money totals the grids render."""
    cols = [spec.id_col, spec.date_col, "status_aktif", "status_otorisasi", "status_data"]
    cols += [spec.customer_fk, spec.vendor_fk, spec.partner_fk, spec.terms_fk, spec.fob,
             spec.wh_from, spec.wh_to, spec.id_warehouse]
    cols += [hdr_col for _out, _ref, hdr_col, *_rest in spec.synth_totals]
    cols += ["po_number", "po_and_invoice_number", "receipt_no", "subtotal", "total_vat",
             "grand_total", "total_paid", "shipment_date", "deskripsi"]
    return _only_cols(tbl, cols)


# ---------- lookups used for list/detail decoration ----------

async def _map(session, table: str, key: str, value: str, kantor: str) -> dict:
    tbl = await get_table(table)
    res = await session.execute(
        select(tbl.c[key], tbl.c[value]).where(tbl.c.id_kantor == kantor)
    )
    return {str(r._mapping[key]): r._mapping[value] for r in res}


async def _ref_map(session, code_ref: str) -> dict:
    ru = await get_table("ref_umum_detil")
    res = await session.execute(
        select(ru.c["Kode"], ru.c["Keterangan"]).where(ru.c["Kode_Referensi_Umum"] == code_ref)
    )
    return {str(r._mapping["Kode"]).strip(): r._mapping["Keterangan"] for r in res}


async def _decorate_headers(session, spec: DocSpec, rows: list[dict], kantor: str) -> list[dict]:
    """Attach the alias columns the legacy *_display SPs returned."""
    if not rows:
        return rows
    customer = await _map(session, "customer", "id_customer", "nama_customer", kantor) \
        if (spec.customer_fk or spec.partner_fk) else {}
    vendor = await _map(session, "vendor", "id_vendor", "nama_vendor", kantor) \
        if (spec.vendor_fk or spec.partner_fk) else {}
    terms = await _map(session, "setup_terms", "id_terms", "terms_name", kantor) \
        if spec.terms_fk else {}
    fobs = await _ref_map(session, "00024") if spec.fob else {}
    aktif = await _ref_map(session, "00001")
    otor = await _ref_map(session, "00002")
    whs = {}
    if spec.wh_from or spec.wh_to or spec.id_warehouse or spec.wh_from_detail:
        whs = await _map_wh(session, kantor)
    # legacy *_display aliases (item_adjustment_display): nama_gl = account name.
    # NB keyed on the table's column, NOT on the row payload: _detail_wh below
    # injects `warehouse` keys into list rows, so a row-only check would pay
    # the COA lookup on every document list that has a warehouse detail.
    gls = await _map(session, "setup_gl_master", "account_no", "account_name", kantor) \
        if "gl_account" in (await get_table(spec.table)).c else {}
    totals: dict[str, dict] = {}
    for out_key, ref_table, hdr_col, ref_id_col, ref_out_col in spec.synth_totals:
        totals[(out_key, hdr_col)] = await _totals(
            session, ref_table, ref_id_col, ref_out_col,
            {str(r.get(hdr_col) or "") for r in rows if r.get(hdr_col)},
        )

    for row in rows:
        if spec.customer_fk:
            row["customer_name"] = customer.get(str(row.get(spec.customer_fk) or ""))
        if spec.vendor_fk:
            row["vendor_name"] = vendor.get(str(row.get(spec.vendor_fk) or ""))
        if spec.partner_fk:
            pid = str(row.get(spec.partner_fk) or "")
            row["customer_name"] = customer.get(pid)
            row["vendor_name"] = vendor.get(pid)
        if spec.terms_fk:
            row["payment_type_name"] = terms.get(str(row.get(spec.terms_fk) or ""))
        if spec.fob:
            row["fob_name"] = fobs.get(str(row.get(spec.fob) or "").strip())
        row["keterangan_status_aktif"] = aktif.get(str(row.get("status_aktif")))
        row["keterangan_status_otorisasi"] = otor.get(str(row.get("status_otorisasi")))
        if spec.wh_from:
            row["warehouse_from_name"] = whs.get(str(row.get(spec.wh_from) or ""))
        if spec.wh_to:
            row["warehouse_to_name"] = whs.get(str(row.get(spec.wh_to) or ""))
        if spec.id_warehouse:
            row["nama_warehouse"] = whs.get(str(row.get(spec.id_warehouse) or ""))
        if str(row.get("gl_account") or "").strip():
            row["nama_gl"] = gls.get(str(row["gl_account"]))
        for out_key, _ref_table, hdr_col, _ref_id_col, _ref_out_col in spec.synth_totals:
            row[out_key] = totals[(out_key, hdr_col)].get(str(row.get(hdr_col) or ""))
    if spec.wh_from_detail:
        await _detail_wh(session, spec, rows, whs)
    return rows


async def _map_wh(session, kantor: str) -> dict:
    tbl = await get_table("setup_warehouse")
    res = await session.execute(
        select(tbl.c.id_warehouse, tbl.c.warehouse_name).where(tbl.c.id_kantor == kantor)
    )
    seen: dict[str, str] = {}
    for r in res:
        seen.setdefault(str(r._mapping.id_warehouse), r._mapping.warehouse_name)
    return seen


async def _totals(session, ref_table: str, ref_id_col: str, ref_out_col: str,
                  wanted: set[str]) -> dict:
    wanted.discard("")
    if not wanted:
        return {}
    tbl = await get_table(ref_table)
    res = await session.execute(
        select(tbl.c[ref_id_col], tbl.c[ref_out_col]).where(tbl.c[ref_id_col].in_(wanted))
    )
    return {str(r._mapping[ref_id_col]): r._mapping[ref_out_col] for r in res}


async def _detail_wh(session, spec: DocSpec, rows: list[dict], whs: dict) -> None:
    """nama_warehouse on DO/receive lists = first detail row's warehouse."""
    out_key, det_table, det_id_col, det_wh_col = spec.wh_from_detail
    ids = [str(r.get(spec.id_col) or "") for r in rows if r.get(spec.id_col)]
    if not ids:
        return
    tbl = await get_table(det_table)
    res = await session.execute(
        select(tbl.c[det_id_col], tbl.c[det_wh_col]).where(tbl.c[det_id_col].in_(ids))
    )
    first: dict[str, str] = {}
    for r in res:
        first.setdefault(str(r._mapping[det_id_col]), r._mapping[det_wh_col])
    for row in rows:
        code = first.get(str(row.get(spec.id_col) or ""))
        row[out_key] = whs.get(str(code or ""))


# ---------- header helpers ----------

def _base_conds(spec: DocSpec, tbl, kantor: str) -> list:
    # MULTI-COMPANY (sesi 25): every document lookup is company-scoped. The
    # id_cabang column survives as the creating-branch tag only — it never
    # filters (one branch per company in active use, journals/reports are
    # separated per company, not per branch).
    conds = [tbl.c.id_kantor == kantor, tbl.c[spec.id_col] != "", tbl.c.status_data == 1]
    if spec.invoice_type is not None:
        conds.append(tbl.c.transaction_type == spec.invoice_type)
    return conds


async def _header_row(session, spec: DocSpec, ident: str, kantor: str, cabang: str):
    tbl = await get_table(spec.table)
    return (
        await session.execute(
            select(tbl).where(*_base_conds(spec, tbl, kantor), tbl.c[spec.id_col] == ident)
        )
    ).first()


async def _require_mutable_header(session, spec: DocSpec, ident: str, kantor: str, cabang: str):
    row = await _header_row(session, spec, ident, kantor, cabang)
    if row is None:
        raise ApiLogicError("data not found")
    if int(getattr(row, "status_otorisasi", 0) or 0) == 1:
        raise ApiLogicError("document is authorized; un-authorize it first")
    return row


# ---------- detail decoration (nama_item / nama_unit / nama_department) ----------

async def _decorate_details(session, rows: list[dict], kantor: str) -> list[dict]:
    if not rows:
        return rows
    keys = set().union(*(set(r.keys()) for r in rows))
    items = await _map(session, "item", "id_item", "nama_item", kantor) if "id_item" in keys else {}
    units = await _map(session, "setup_item_unit", "kode", "keterangan", kantor) if "unit" in keys else {}
    depts = await _map(session, "setup_department", "id_department", "nama_department", kantor) \
        if "id_department" in keys else {}
    analytics = await _map(session, "analytic_account", "id_analytic_account",
                           "nama_analytic_account", kantor) \
        if "id_analytic_account" in keys else {}
    # FE grids read `nama_warehouse`, but the column itself is `warehouse` on
    # DO/RI/invoice details and `id_warehouse` on the returns — previously only
    # _detail_wh (header lists) decorated it, so a detail grid's Warehouse cell
    # stayed blank even after a successful save ("edit warehouse ga update").
    # '' = CENTRE, the same display rule as core/stock.py.
    whs = await _map_wh(session, kantor) if ("warehouse" in keys or "id_warehouse" in keys) else {}
    for row in rows:
        if "id_item" in row:
            row.setdefault("nama_item", items.get(str(row.get("id_item") or "")))
        if "unit" in row:
            row["nama_unit"] = units.get(str(row.get("unit") or "").strip())
        if "id_department" in row:
            row["nama_department"] = depts.get(str(row.get("id_department") or ""))
        if "id_analytic_account" in row:
            row["nama_analytic_account"] = analytics.get(str(row.get("id_analytic_account") or ""))
        if whs and ("warehouse" in row or "id_warehouse" in row):
            wh = str(row.get("warehouse") or row.get("id_warehouse") or "")
            row.setdefault("nama_warehouse", whs.get(wh) or ("CENTRE" if not wh else wh))
    return rows


async def _default_line_warehouse(session, spec: DocSpec, values: dict, kantor: str) -> None:
    """Baris dokumen stok (DO/RI/return) yang gudangnya kosong ikut gudang
    default master item (item.id_warehouse). Salinan chain dari SO/PO tidak
    membawa gudang kalau baris sumbernya kosong, dan baris tanpa gudang
    mem-post ke bucket CENTRE ('' warehouse) yang biasanya tidak punya stok —
    otorisasi mati di "stok ... di gudang 'CENTRE' tidak cukup". Field gudang
    di form tetap bisa dipilih manual untuk alokasi ke gudang lain."""
    sdoc = STOCK_DOCS.get(spec.table)
    if not sdoc or not sdoc.spec.wh_col:
        return
    wh_col = sdoc.spec.wh_col
    if str(values.get(wh_col) or "").strip():
        return
    item_id = str(values.get("id_item") or "").strip()
    if not item_id:
        return
    if wh_col not in (await get_table(spec.details_table)).c:
        return
    it = await get_table("item")
    default_wh = (await session.execute(
        select(it.c.id_warehouse).where(it.c.id_kantor == kantor, it.c.id_item == item_id)
    )).scalar()
    if default_wh:
        values[wh_col] = str(default_wh).strip()


async def _bump_po_received(session, values: dict) -> None:
    """receive_item_item_details rows bump purchase_order_item_details.quantity_received
    (parity with the legacy receive SP that kept that column in sync)."""
    po, item, qty = values.get("id_purchase_order"), values.get("id_item"), values.get("quantity")
    if not (po and item and qty):
        return
    pod = await get_table("purchase_order_item_details")
    await session.execute(
        update(pod)
        .where(pod.c.id_purchase_order == po, pod.c.id_item == item)
        .values(quantity_received=func.coalesce(pod.c.quantity_received, 0) + float(qty))
    )


# ---------- the factory ----------

def register_doc(router: APIRouter, path: str, spec: DocSpec) -> None:
    """Register the full document lifecycle on `router` for one entity."""

    @router.get(path)
    async def list_rows(
        field1: str = Query(""),
        field2: str = Query("All"),
        field3: str = Query(""),
        q1: str = Query(""),
        q2: str = Query(""),
        q3: str = Query(""),
        page: int = Query(1, ge=1),
        page_size: int = Query(25, ge=1, le=200),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        """Slim paginated list: only spec.list_cols (or the auto projection)
        are SELECTed; the full header row comes from GET {path}/{id}."""
        kantor, cabang = ctx(user)
        tbl = await get_table(spec.table)
        conds = _base_conds(spec, tbl, kantor)
        if field2 == "AllAktif":
            conds += [tbl.c.status_aktif == 1, tbl.c.status_otorisasi == 1]
        elif field2 == "StatusOtorisasi" and q2 in ("0", "1"):
            conds.append(tbl.c.status_otorisasi == int(q2))
        if q1:
            like_cols = _only_cols(tbl, [spec.id_col, *spec.search_cols])
            conds.append(or_(*[tbl.c[c].ilike(f"%{q1}%") for c in like_cols]))
        cols = _only_cols(tbl, spec.list_cols) if spec.list_cols else _auto_list_cols(spec, tbl)
        total = await session.scalar(
            select(func.count()).select_from(tbl).where(*conds)
        ) or 0
        # newest first — latest document date on top, newest code as tie-break
        res = await session.execute(
            select(*(tbl.c[c] for c in cols)).where(*conds)
            .order_by(tbl.c[spec.date_col].desc(), tbl.c[spec.id_col].desc())
            .limit(page_size).offset((page - 1) * page_size)
        )
        rows = [row_to_json(dict(r._mapping)) for r in res]
        rows = await _decorate_headers(session, spec, rows, kantor)
        return {"rows": rows, "total": int(total), "page": page,
                "page_size": page_size, "result_sets": 1}

    @router.get(f"{path}/{{row_id}}")
    async def header_row(
        row_id: str,
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        """Full (decorated) header row — the FE opens a document from a slim
        list row, so the header edit form needs every column from here."""
        kantor, cabang = ctx(user)
        row = await _header_row(session, spec, row_id, kantor, cabang)
        if row is None:
            raise ApiLogicError("data not found")
        rows = await _decorate_headers(session, spec, [row_to_json(dict(row._mapping))], kantor)
        return {"rows": rows}

    @router.post(path)
    async def create_row(
        body: dict = Body(...),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        kantor, cabang = ctx(user)
        values = await map_payload(body, spec.table, None)
        if spec.invoice_type is not None:
            values["transaction_type"] = spec.invoice_type
        ident = str(values.pop(spec.id_col, "") or "").strip()
        tbl = await get_table(spec.table)
        if ident:
            dup = await session.scalar(
                select(func.count()).select_from(tbl).where(
                    tbl.c.id_kantor == kantor, tbl.c[spec.id_col] == ident
                )
            )
            if dup:
                raise ApiLogicError("ID already exists.")
        else:
            ident = await next_id(session, kantor, spec.ref_code, spec.table, spec.id_col)
        values[spec.id_col] = ident
        if not values.get(spec.date_col):
            raise ApiLogicError(f"field '{spec.date_col}' is required")
        check_required(spec, values)
        await check_period(session, kantor, values.get(spec.date_col))
        await insert_row(session, spec.table, values, user)
        if spec.consumes or spec.invoice_type is not None:
            # legacy *_update_status_aktif_* marking: the source quotation /
            # order stops being selectable while this doc live-references it
            await _consumed_touch(session, spec, ident, kantor, cabang)
        await commit_or_400(session)
        return envelope(id_register=ident)

    @router.put(path)
    async def update_row_ep(
        body: dict = Body(...),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        kantor, cabang = ctx(user)
        values = await map_payload(body, spec.table, None)
        ident = str(values.get(spec.id_col, "") or "").strip()
        if not ident:
            raise ApiLogicError(f"{spec.id_col} is required")
        prev_map = None
        if spec.consumes or spec.invoice_type is not None:
            # capture the old references BEFORE the write so a moved/removed
            # link frees its old source too
            tbl = await get_table(spec.table)
            old = (await session.execute(
                select(tbl).where(tbl.c.id_kantor == kantor, tbl.c[spec.id_col] == ident)
            )).first()
            prev_map = dict(old._mapping) if old else None
        await update_row(session, spec.table, spec.id_col, ident, values, user,
                         date_field=spec.date_col,
                         extra_where=[await _invoice_cond(spec)] if spec.invoice_type is not None else None)
        # header discount / include_ppn can change the grand total — recompute
        # it off the rows (only once rows exist, so header-only drafts survive)
        await _recalc_totals(session, spec, ident, kantor, cabang, require_lines=True)
        if spec.consumes or spec.invoice_type is not None:
            await _consumed_touch(session, spec, ident, kantor, cabang, prev_map=prev_map)
        await commit_or_400(session)
        return envelope(id_register=ident)

    @router.delete(f"{path}/{{row_id}}")
    async def delete_row(
        row_id: str,
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        kantor, cabang = ctx(user)
        await soft_delete(session, spec.table, spec.id_col, row_id, user,
                          date_field=spec.date_col, extra_where=[await _invoice_cond(spec)] if spec.invoice_type is not None else None)
        if spec.consumes or spec.invoice_type is not None:
            # the soft-deleted row drops out of the status_data=1 count, so
            # this recomputes the source back to selectable (1)
            await _consumed_touch(session, spec, row_id, kantor, cabang)
        await commit_or_400(session)
        return envelope(id_register=row_id)

    @router.post(f"{path}/{{row_id}}/authorize")
    async def authorize_row(
        row_id: str,
        body: dict = Body(default={"status": 1}),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        """Authorize / un-authorize.

        Stock movement (STOCK_DOCS in core/stock.py — receive_item,
        delivery_order, purchase/sales return, item transfer, item adjustment):
        authorize POSTS the mutasi (item.current_qty/total, item_saldo,
        qty_item_by_warehouse day rows, item_history) with a no-negative-stock
        gate; un-authorize reverses it (refused if the stock was already
        consumed). Posted exactly once per actual flag transition.

        For sales & purchase INVOICES this also
        posts / voids the GL journal (kode JINV/PINV, no_dokumen = invoice id):
        sales -> Piutang 1103 / Pendapatan 4101 + PPN 2102 (all demo COA leaf
        codes) plus HPP 5101 / Persediaan 1104 when the header carries a
        total_cost; purchase -> Persediaan 1104 + PPN Masukan 2102 credit
        Hutang 2101. Idempotent: re-authorizing an invoice that already has
        active legs does NOT double-post; un-authorize voids them (so the
        un-authorize-then-delete flow leaves no ghost journals)."""
        status = int(body.get("status", 1))
        kantor, cabang = ctx(user)
        sdoc = STOCK_DOCS.get(spec.table)
        header = None
        if spec.invoice_type is not None or sdoc is not None:
            header = await _header_row(session, spec, row_id, kantor, cabang)
            if header is None:
                raise ApiLogicError("data not found")
        message = ""
        if sdoc is not None:
            # the ledger mutation must run exactly once per real otorisasi
            # flip — the previous flag state guards against double posting
            # (a same-status re-send just re-stamps otorisasi_date below)
            if int(getattr(header, "status_otorisasi", 0) or 0) != status:
                hm = row_to_json(dict(header._mapping))
                message = (await post_document(session, user, sdoc, row_id, hm)
                           if status == 1 else
                           await unpost_document(session, user, sdoc, row_id, hm))
        await set_authorized(session, spec.table, spec.id_col, row_id, user, status,
                             date_field=spec.date_col, extra_where=[await _invoice_cond(spec)] if spec.invoice_type is not None else None)
        if spec.invoice_type is not None:
            kode = "JINV" if spec.invoice_type == 1 else "PINV"
            mt = await get_table("master_transaksi")
            if status == 1:
                posted = await session.scalar(
                    select(func.count()).select_from(mt).where(
                        mt.c.id_kantor == kantor, mt.c.kode_transaksi == kode,
                        mt.c.no_dokumen == row_id, mt.c.status_transaksi == 1)
                ) or 0
                if not posted:
                    h = row_to_json(dict(header._mapping))
                    # akun mengikuti JURNAL yang akan dipakai posting ini
                    # (pilihan dokumen > mapping kode_transaksi) — Odoo-style
                    jpick = h.get("journal_code") or None
                    jctx = await AccountCtx.load(
                        session, kantor,
                        await resolve_journal(session, kantor, kode, jpick))
                    line_discs = None
                    if spec.invoice_type == 1:
                        line_discs = await _invoice_disc_lines(
                            session, kantor, row_id, jctx)
                    legs = _invoice_legs(h, jctx, line_discs)
                    if legs:
                        await post_pairs(
                            session, user, tgl=h.get(spec.date_col), kode=kode, no_dok=row_id,
                            lines=legs,
                            counter_ref="JIVN" if spec.invoice_type == 1 else "JPVN",
                            prefix="JIV" if spec.invoice_type == 1 else "JPU",
                            # jurnal pilihan user di header (kosong -> mapping
                            # kode_transaksi default, lihat core/posting.py)
                            journal=h.get("journal_code") or None,
                        )
                        message = f"Jurnal GL {kode} otomatis diposting."
                    else:
                        message = "Invoice tanpa nilai — tidak ada jurnal yang diposting."
            else:
                n = await void_legs(session, user, kode=kode, no_dok=row_id)
                if n:
                    message = f"{n} baris jurnal {kode} dibatalkan."
        await commit_or_400(session)
        return envelope(message=message, id_register=row_id)

    if spec.details_table:
        @router.get(f"{path}/{{row_id}}/details")
        async def details_list(
            row_id: str,
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _header_row_or_fail(session, spec, row_id, kantor, cabang)
            rows = await _details_all(session, spec, row_id, kantor, cabang)
            return {"rows": rows}

        @router.post(f"{path}/{{row_id}}/details")
        async def details_add(
            row_id: str,
            body: dict = Body(...),
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _require_mutable_header(session, spec, row_id, kantor, cabang)
            values = await map_payload(body, spec.details_table, None)
            await _default_line_warehouse(session, spec, values, kantor)
            if not values.get("item_cost"):
                cost = await _invoice_line_cost(session, spec, kantor, cabang,
                                                values.get("id_item"), values.get("quantity"))
                if cost is not None:
                    values["item_cost"] = cost
            await add_detail(session, spec.details_table, spec.id_col, row_id, values, user,
                             defaults=spec.detail_defaults or None)
            if spec.po_received_sync:
                await _bump_po_received(session, values)
            await _recalc_totals(session, spec, row_id, kantor, cabang)
            if spec.consumes:
                # qty-aware consumed (DO→SO, RI→PO) reads these rows, so it
                # must be recomputed whenever they change
                await _consumed_touch(session, spec, row_id, kantor, cabang)
            await commit_or_400(session)
            return envelope()

        @router.delete(f"{path}/{{row_id}}/details")
        async def details_clear(
            row_id: str,
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _require_mutable_header(session, spec, row_id, kantor, cabang)
            await clear_details(session, spec.details_table, spec.id_col, row_id, kantor, cabang)
            await _recalc_totals(session, spec, row_id, kantor, cabang)
            if spec.consumes:
                await _consumed_touch(session, spec, row_id, kantor, cabang)
            await commit_or_400(session)
            return envelope()

        # ---- single detail-row edit / delete (remake convenience, sesi 2026-11-13) ----
        # Every *_item_details table in this schema has PK (id_kantor, id_cabang,
        # id_<doc>, id_item), so id_item is the natural row key. Previously the
        # only correction path was "Kosongkan Detail" + re-add everything.
        async def _single_detail(row_id: str, item_id: str, kantor: str, cabang: str, session):
            tbl = await get_table(spec.details_table)
            if "id_item" not in tbl.c:
                raise ApiLogicError("table detail dokumen ini tidak memakai id_item sebagai kunci baris")
            conds = [tbl.c.id_kantor == kantor, tbl.c[spec.id_col] == row_id,
                     tbl.c.id_item == item_id]
            return tbl, conds, (await session.execute(select(tbl).where(*conds))).first()

        @router.put(f"{path}/{{row_id}}/details/{{item_id}}")
        async def details_update(
            row_id: str,
            item_id: str,
            body: dict = Body(...),
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _require_mutable_header(session, spec, row_id, kantor, cabang)
            tbl, conds, old = await _single_detail(row_id, item_id, kantor, cabang, session)
            if old is None:
                raise ApiLogicError("baris detail tidak ditemukan")
            values = await map_payload(body, spec.details_table, None)
            values.pop(spec.id_col, None)
            values.pop("id_item", None)  # key stays — edit values only
            from .service import _coerce_values
            clean = _coerce_values(tbl, {k: v for k, v in values.items() if k in tbl.c})
            # cost masih kosong + qty berubah -> HPP ikut qty baru (cost manual
            # yang sudah terisi tidak disentuh)
            if "item_cost" not in clean and not float(getattr(old, "item_cost", 0) or 0):
                cost = await _invoice_line_cost(
                    session, spec, kantor, cabang, item_id,
                    clean.get("quantity", getattr(old, "quantity", 0)))
                if cost is not None:
                    clean["item_cost"] = cost
            if clean:
                await session.execute(update(tbl).where(*conds).values(**clean))
            if spec.po_received_sync:
                old_q = float(getattr(old, "quantity", 0) or 0)
                new_q = clean.get("quantity", old_q)
                try:
                    new_q = float(new_q or 0)
                except (TypeError, ValueError):
                    new_q = old_q
                delta = new_q - old_q
                po = getattr(old, "id_purchase_order", None) or values.get("id_purchase_order")
                if delta:
                    await _bump_po_received(session, {"id_purchase_order": po,
                                                      "id_item": item_id, "quantity": delta})
            await _recalc_totals(session, spec, row_id, kantor, cabang)
            if spec.consumes:
                await _consumed_touch(session, spec, row_id, kantor, cabang)
            await commit_or_400(session)
            return envelope(id_register=item_id)

        @router.delete(f"{path}/{{row_id}}/details/{{item_id}}")
        async def details_delete_one(
            row_id: str,
            item_id: str,
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _require_mutable_header(session, spec, row_id, kantor, cabang)
            tbl, conds, old = await _single_detail(row_id, item_id, kantor, cabang, session)
            if old is None:
                raise ApiLogicError("baris detail tidak ditemukan")
            if spec.po_received_sync:
                q = float(getattr(old, "quantity", 0) or 0)
                po = getattr(old, "id_purchase_order", None)
                if q:
                    await _bump_po_received(session, {"id_purchase_order": po,
                                                      "id_item": item_id, "quantity": -q})
            await session.execute(tbl.delete().where(*conds))
            await _recalc_totals(session, spec, row_id, kantor, cabang)
            if spec.consumes:
                await _consumed_touch(session, spec, row_id, kantor, cabang)
            await commit_or_400(session)
            return envelope(id_register=item_id)

    if spec.other_fees_table:
        @router.get(f"{path}/{{row_id}}/other-fees")
        async def fees_list(
            row_id: str,
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _header_row_or_fail(session, spec, row_id, kantor, cabang)
            tbl = await get_table(spec.other_fees_table)
            conds = [tbl.c.id_kantor == kantor, tbl.c[spec.id_col] == row_id]
            res = await session.execute(select(tbl).where(*conds))
            rows = [row_to_json(dict(r._mapping)) for r in res]
            # decoration same as item details (nama_analytic_account etc.) so the
            # FE fee grid can show names, not bare codes
            return {"rows": await _decorate_details(session, rows, kantor)}

        @router.post(f"{path}/{{row_id}}/other-fees")
        async def fees_add(
            row_id: str,
            body: dict = Body(...),
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _require_mutable_header(session, spec, row_id, kantor, cabang)
            values = await map_payload(body, spec.other_fees_table, None)
            # the legacy ASP.NET grid sent GlAccountName along; the remake FE
            # only picks the account, so resolve the name server-side
            otbl = await get_table(spec.other_fees_table)
            if "gl_account_name" in otbl.c and not str(values.get("gl_account_name") or "").strip():
                acc = str(values.get("gl_account") or "").strip()
                if acc:
                    sg = await get_table("setup_gl_master")
                    nm = (await session.execute(
                        select(sg.c.account_name).where(
                            sg.c.id_kantor == kantor, sg.c.account_no == acc,
                            sg.c.status_data == 1).limit(1)
                    )).scalar()
                    if nm:
                        values["gl_account_name"] = nm
            await add_detail(session, spec.other_fees_table, spec.id_col, row_id, values, user)
            await _recalc_totals(session, spec, row_id, kantor, cabang)
            await commit_or_400(session)
            return envelope()

        @router.delete(f"{path}/{{row_id}}/other-fees")
        async def fees_clear(
            row_id: str,
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            kantor, cabang = ctx(user)
            await _require_mutable_header(session, spec, row_id, kantor, cabang)
            await clear_details(session, spec.other_fees_table, spec.id_col, row_id, kantor, cabang)
            await _recalc_totals(session, spec, row_id, kantor, cabang)
            await commit_or_400(session)
            return envelope()

    register_io(path, kind="doc", table=spec.table, id_col=spec.id_col,
                list_cols=spec.list_cols, allow_import=False, spec=spec)


# ---------- small shared helpers used by the endpoints above ----------

# Demo-COA leaf codes used by the auto invoice posting (v1 hardcode; per-
# partner/per-item account mapping (customer_gl_account / item_gl_account) is
# a future refinement). Mirrors the JINV/PINV demo journals exactly.
# Demo-COA fallbacks (Piutang 1103 / Penjualan 4101 / PPN 2102 / HPP 5101 /
# Persediaan 1104 / Hutang 2101) hidup di core/accounts.FIELDS — posting
# resolve: akun default jurnal > akun default global > fallback demo itu.


async def _invoice_disc_lines(session, kantor: str, inv_id: str,
                              acc: AccountCtx) -> list[tuple[str, float]]:
    """Diskon PER BARIS invoice penjualan, mirror legacy
    transaksi_sales_invoice_create (kaki "Transaksi Sales Discount"):
    nominal = item_details.discount_decimal (FE sudah menyimpan nominal hasil
    diskon %, total_price = gross − nominal), akun =
    item_gl_account.acc_item_discount per item → fallback akun default global
    item_discount. Baris tanpa akun (dua-duanya kosong) TIDAK di-leg —
    diskonnya tetap terlipat ke Penjualan (perilaku lama, opt-in per bucket).
    Akun override yang terisi tapi bukan leaf aktif = 400 (sama ketatnya dgn
    Setup). Returns [(akun_debit, total_nominal)] sudah digabung per akun."""
    det = await get_table("transaction_invoice_item_details")
    rows = (await session.execute(
        select(det.c.id_item, func.sum(det.c.discount_decimal).label("d"))
        .where(det.c.id_kantor == kantor, det.c.id_transaction_invoice == inv_id)
        .group_by(det.c.id_item)
    )).all()
    per_item = [(str(r.id_item or "").strip(), round(float(r.d or 0), 2))
                for r in rows]
    per_item = [(i, d) for i, d in per_item if i and d > 0]
    if not per_item:
        return []
    igl = await get_table("item_gl_account")
    ov = (await session.execute(
        select(igl.c.id_item, igl.c.acc_item_discount).where(
            igl.c.id_kantor == kantor,
            igl.c.id_item.in_([i for i, _ in per_item]))
    )).all()
    ov_map = {str(r.id_item or "").strip():
              str(r.acc_item_discount or "").strip() for r in ov}
    glob = acc.resolve_optional("item_discount")
    merged: dict[str, float] = {}
    for item, d in per_item:
        a = ov_map.get(item, "")
        if a and a not in acc.leaves:
            raise ApiLogicError(
                f"akun diskon item {item} ({a}) dari Item › GL Account bukan "
                "akun rincian aktif di COA kantor ini — perbaiki dulu")
        a = a or glob
        if not a:
            continue  # tidak ada akun di mana pun: lipat ke Penjualan (net)
        merged[a] = round(merged.get(a, 0.0) + d, 2)
    return list(merged.items())


def _invoice_legs(h: dict, acc: AccountCtx,
                  line_discs: list[tuple[str, float]] | None = None
                  ) -> list[tuple[str, str, float, str]]:
    """Balanced debit/credit pairs for one transaction_invoice header.

    Odoo-style account routing (2026-12-09): sisi "wajah" invoice (piutang/
    hutang vs pendapatan/persediaan) ikut AKUN DEFAULT JURNAL yang resolved
    untuk kode transaksi ini (Setup>Journals), lalu fallback akun default
    global (Setup>Akun Default) / demo COA. PPN, HPP dan persediaan selalu
    dari akun default global — jurnal penjualan & pembelian memakai sisi
    D/K yang sama untuk PPN/HPP sehingga tidak aman jadi override per jurnal.

    Kaki DISKON penjualan (parity legacy, opt-in — 2026-12-09): kalau
    sales_discount (header) / item_discount atau override per item (baris)
    terisi, Penjualan di-post GROSS lalu tiap bucket diskon jadi kaki
    Dr Diskon / Cr Piutang — Piutang net tetap = grand_total dan revenue net
    tetap = base seperti sebelumnya. Bucket tanpa akun tetap terlipat (net).
    Pembelian tidak punya kaki diskon — legacy juga begitu: diskon pembelian
    dialokasikan ke nilai persediaan (transaksi_purchase_invoice_create
    Prorate Total×tp/Subtotal), akun item-discount cuma divalidasi, tidak
    pernah dipakai kaki."""
    g = float(h.get("grand_total") or 0)
    # PPN hanya jadi kaki jurnal kalau ditagihkan (include_ppn=1) — selaras
    # grand_total di _recalc_totals; tanpa ini base = g - vat akan mengurangi
    # pendapatan padahal PPN-nya tidak pernah masuk total invoice.
    vat = float(h.get("total_vat") or 0) if int(h.get("include_ppn") or 0) == 1 else 0.0
    cost = float(h.get("total_cost") or 0)
    tt = int(h.get("transaction_type") or 0)
    legs: list[tuple[str, str, float, str]] = []
    if tt == 1:  # sales: Piutang full grand, revenue net, PPN on top; HPP from cost
        piutang = acc.resolve("receivable", journal_side="debit")
        pendapatan = acc.resolve("item_sales", journal_side="credit")
        ppn = acc.resolve("vat_output")
        base = round(g - vat, 2)
        # header discount — prioritas sama dgn _recalc_totals: % dulu, lalu nominal
        subtotal = float(h.get("subtotal") or 0)
        disc_hdr = 0.0
        if h.get("discount_percent"):
            disc_hdr = round(float(h["discount_percent"]) * subtotal / 100.0, 2)
        elif h.get("discount_decimal"):
            disc_hdr = round(float(h["discount_decimal"] or 0), 2)
        hdr_acc = acc.resolve_optional("sales_discount") if disc_hdr > 0 else ""
        disc_legs: dict[str, float] = {}
        if hdr_acc and disc_hdr > 0:
            disc_legs[hdr_acc] = disc_hdr
        for a, v in (line_discs or []):
            if v and v > 0:
                disc_legs[str(a)] = round(disc_legs.get(str(a), 0.0) + float(v), 2)
        disc_posted = round(sum(disc_legs.values()), 2)
        gross = round(base + disc_posted, 2)
        if gross > 0:
            legs.append((piutang, pendapatan, gross, "Penjualan"))
        for a, v in disc_legs.items():
            if v > 0:
                legs.append((a, piutang, v, "Diskon Penjualan"))
        if vat > 0:
            legs.append((piutang, ppn, vat, "PPN keluaran"))
        if cost > 0:
            legs.append((acc.resolve("item_cogs"), acc.resolve("item_inventory"),
                         cost, "HPP penjualan"))
    elif tt == 2:  # purchase: Persediaan + PPN masukan against Hutang
        persediaan = acc.resolve("item_inventory", journal_side="debit")
        hutang = acc.resolve("payable", journal_side="credit")
        ppn = acc.resolve("vat_input")
        base = round(g - vat, 2)
        if base > 0:
            legs.append((persediaan, hutang, base, "Pembelian barang"))
        if vat > 0:
            legs.append((ppn, hutang, vat, "PPN pembelian"))
    return legs


async def _invoice_cond(spec: DocSpec):
    """Extra filter keeping sales/purchase invoices apart (TransactionType)."""
    if spec.invoice_type is None:
        return None
    tbl = await get_table(spec.table)
    return tbl.c.transaction_type == spec.invoice_type


# transaction_invoice: which table each reference_form_type points at, per
# transaction_type (1 sales / 2 purchase). Mirrors legacy
# ti_update_status_aktif_so_do_po_ri's IF branches.
INVOICE_SOURCE = {
    "SO": ("sales_order", "id_sales_order"),
    "DO": ("delivery_order", "id_delivery_order"),
    "PO": ("purchase_order", "id_purchase_order"),
    "RI": ("receive_item", "id_receive_item"),
}


async def _set_status_aktif(session, src_table: str, src_id_col: str, src_id: str,
                            kantor: str, cabang: str, value: int) -> None:
    st = await get_table(src_table)
    await session.execute(
        update(st)
        .where(st.c[src_id_col] == src_id,
               *( [st.c.id_kantor == kantor] if "id_kantor" in st.c else [] ))
        .values(status_aktif=value)
    )


async def _recompute_consumed(session, spec: DocSpec, kantor: str, cabang: str,
                              src_table: str, src_id_col: str, src_id: str,
                              count_stmt_conds: list) -> None:
    """Port of the legacy consumed-marking (mode ""): status_aktif=4 while ANY
    live (status_data=1) downstream doc still references the source, else back
    to 1. Recompute-based (not set-once) so deleting/editing the downstream doc
    frees the source again — exactly how the SP helpers behaved."""
    n = await session.scalar(
        select(func.count()).select_from(await get_table(spec.table)).where(*count_stmt_conds)
    ) or 0
    await _set_status_aktif(session, src_table, src_id_col, src_id, kantor, cabang,
                            4 if n else 1)


async def _recompute_consumed_qty(session, spec: DocSpec, kantor: str, cabang: str,
                                  src_table: str, src_id_col: str, src_id: str,
                                  ref_col: str, src_details_table: str) -> None:
    """do_update_status_aktif_so / ri_update_status_aktif_po port: compare each
    source detail line's quantity against the qty THIS doc type has sent for
    that item (summed over live headers that link the source).
      all lines fully sent -> 4, at least one line partially sent -> 5, else 1."""
    dt = await get_table(spec.details_table)
    hdr = await get_table(spec.table)
    sent = (
        select(dt.c.id_item, func.sum(dt.c.quantity).label("sent"))
        .select_from(dt.join(
            hdr, and_(hdr.c[spec.id_col] == dt.c[spec.id_col],
                      hdr.c.id_kantor == kantor, hdr.c.status_data == 1)))
        .where(hdr.c[ref_col] == src_id,
               *( [dt.c.id_kantor == kantor] if "id_kantor" in dt.c else [] ))
        .group_by(dt.c.id_item)
        .subquery()
    )
    sd = await get_table(src_details_table)
    total, full, any_sent = (await session.execute(
        select(func.count(),
               func.sum(case((sd.c.quantity <= func.coalesce(sent.c.sent, 0), 1), else_=0)),
               func.sum(case((func.coalesce(sent.c.sent, 0) > 0, 1), else_=0)))
        .select_from(sd.outerjoin(sent, sd.c.id_item == sent.c.id_item))
        .where(sd.c[src_id_col] == src_id,
               *( [sd.c.id_kantor == kantor] if "id_kantor" in sd.c else [] ))
    )).one()
    value = 1 if not total else (4 if full == total else (5 if any_sent else 1))
    await _set_status_aktif(session, src_table, src_id_col, src_id, kantor, cabang, value)


async def _consumed_touch(session, spec: DocSpec, row_id: str, kantor: str, cabang: str,
                          prev_map: dict | None = None) -> None:
    """Recompute consumed flags for every source this document references.
    Called after create / update / soft-delete of the downstream document.

    prev_map: header mapping captured BEFORE an update. Sources the row used to
    point at are recomputed too — editing a downstream doc's reference frees
    the old source (and it falls back to 1 when no other live doc needs it).
    Soft-deleted rows are skipped by the status_data=1 count filter, and the
    row itself is still present after a soft delete, so the same read works."""
    tbl = await get_table(spec.table)
    hdr = (await session.execute(
        select(tbl).where(tbl.c.id_kantor == kantor, tbl.c[spec.id_col] == row_id)
    )).first()
    if hdr is None and prev_map is None:
        return
    hm = dict(hdr._mapping) if hdr else dict(prev_map)
    pm = dict(prev_map or {})

    for ref_col, source_table, source_id_col, mode, src_details in spec.consumes:
        # {current, previous} — when an update moved the link, free the old one
        for src_id in {str(hm.get(ref_col) or "").strip(),
                       str(pm.get(ref_col) or "").strip()} - {""}:
            if mode == "qty":
                await _recompute_consumed_qty(
                    session, spec, kantor, cabang, source_table, source_id_col,
                    src_id, ref_col, src_details)
            else:
                await _recompute_consumed(
                    session, spec, kantor, cabang, source_table, source_id_col, src_id,
                    count_stmt_conds=[
                        tbl.c[ref_col] == src_id,
                        tbl.c.status_data == 1,
                        *( [tbl.c.id_kantor == kantor] if "id_kantor" in tbl.c else [] ),
                    ],
                )

    if spec.invoice_type is not None:
        it = await get_table("transaction_invoice")
        pairs = {(str(hm.get("id_reference_form") or "").strip(),
                  str(hm.get("reference_form_type") or "").strip().upper()),
                 (str(pm.get("id_reference_form") or "").strip(),
                  str(pm.get("reference_form_type") or "").strip().upper())}
        for ref, ftype in pairs:
            pair = INVOICE_SOURCE.get(ftype)
            if not ref or pair is None:
                continue
            src_table, src_id_col = pair
            await _recompute_consumed(
                session, spec, kantor, cabang, src_table, src_id_col, ref,
                count_stmt_conds=[
                    it.c.id_kantor == kantor,
                    it.c.transaction_type == spec.invoice_type,
                    it.c.reference_form_type == ftype,
                    it.c.id_reference_form == ref,
                    it.c.status_data == 1,
                ],
            )


async def _recalc_totals(session, spec: DocSpec, row_id: str, kantor: str, cabang: str,
                         *, require_lines: bool = False) -> None:
    """Port of the legacy client-side total math (CalculateFinalSuItemTotal /
    CalculateFinalotherCost / CalculateFinalSubtotal / CalculateFinalGrandTotal
    in the ASP.NET pages — the SPs never computed these):
      subtotal    = Σ detail.total_price + Σ other_fees.price
      total_vat   = Σ detail.total_vat
      grand_total = subtotal − header discount + total_vat WHEN include_ppn=1
                    (include_ppn = "PPN ditagihkan ke customer": dicentang →
                    PPN naik ke grand total; tidak → PPN tidak ditagihkan,
                    total_vat baris/header tetap tampil sebagai informasi)
                    clamped >= 0 exactly like the legacy
      total_cost  = Σ detail.item_cost
    Runs after EVERY detail/other-fee mutation and after a header PUT, so money
    columns can never drift from the rows — invoice JINV/PINV posting, recon and
    dashboard all read these columns. Docs without money columns (delivery
    order, receive item, inventory docs) are skipped by the column guard.

    require_lines: for header PUT we must NOT zero a header-only document that
    carries hand-entered totals and has no rows yet — only recompute once rows
    exist. Detail/fee mutations always recompute (clearing rows legitimately
    zeroes the header)."""
    if not spec.details_table:
        return
    tbl = await get_table(spec.table)
    if not any(c in tbl.c for c in ("subtotal", "total_vat", "grand_total", "total_cost")):
        return

    def where_on(t, extra: list | None = None):
        return [t.c.id_kantor == kantor, t.c[spec.id_col] == row_id] + (extra or [])

    hdr = (await session.execute(select(tbl).where(*where_on(tbl)))).first()
    if hdr is None:
        return
    hm = hdr._mapping

    dt = await get_table(spec.details_table)
    dconds = where_on(dt)

    if require_lines and not await session.scalar(
        select(func.count()).select_from(dt).where(*dconds)
    ):
        return

    async def dsum(col: str) -> float:
        if col not in dt.c:
            return 0.0
        return float(await session.scalar(
            select(func.coalesce(func.sum(dt.c[col]), 0)).where(*dconds)
        ) or 0)

    lines = await dsum("total_price")
    vat = await dsum("total_vat")
    cost = await dsum("item_cost")

    fees = 0.0
    if spec.other_fees_table:
        ot = await get_table(spec.other_fees_table)
        fees = float(await session.scalar(
            select(func.coalesce(func.sum(ot.c.price), 0)).where(*where_on(ot))
        ) or 0)

    subtotal = round(lines + fees, 2)
    # legacy preferred the % discount and recomputed the nominal from it; fall
    # back to a stored nominal discount when no percent is set
    disc = 0.0
    if "discount_percent" in tbl.c and hm.get("discount_percent"):
        disc = float(hm.discount_percent) * subtotal / 100.0
    elif "discount_decimal" in tbl.c and hm.get("discount_decimal"):
        disc = float(hm.discount_decimal)
    # include_ppn = PPN ditagihkan ke customer (keputusan user 2026-12-19;
    # sebelumnya kebalik: include=1 dianggap harga sudah tax-inclusive).
    # app.scripts.fix_include_ppn memigrasi dokumen lama ke semantik ini.
    ppn_charged = "include_ppn" in tbl.c and int(hm.get("include_ppn") or 0) == 1
    grand = max(round(subtotal - disc + (vat if ppn_charged else 0.0), 2), 0.0)

    vals: dict = {}
    if "subtotal" in tbl.c:
        vals["subtotal"] = subtotal
    if "total_vat" in tbl.c:
        vals["total_vat"] = round(vat, 2)
    if "grand_total" in tbl.c:
        vals["grand_total"] = grand
    if "total_cost" in tbl.c:
        vals["total_cost"] = round(cost, 2)
    if vals:
        await session.execute(update(tbl).where(*where_on(tbl)).values(**vals))


async def _invoice_line_cost(session, spec: DocSpec, kantor: str, cabang: str,
                             item_id, qty) -> float | None:
    """HPP baris sales invoice default = qty × item.current_price (harga
    rata-rata berjalan dari engine stok) — keputusan user 2026-12-19. Baris
    yang disalin dari DO tidak membawa cost (DO tidak menyimpannya), jadi
    tanpa default ini total_cost=0 dan kaki HPP 5101/Persediaan 1104 hilang
    saat otorisasi. Nilai manual user tetap menang (helper cuma dipanggil
    saat item_cost kosong)."""
    if spec.invoice_type != 1 or not item_id:
        return None
    dt = await get_table(spec.details_table)
    if "item_cost" not in dt.c:
        return None
    try:
        q = float(qty or 0)
    except (TypeError, ValueError):
        return None
    if q <= 0:
        return None
    it = await get_table("item")
    price = await session.scalar(select(it.c.current_price).where(
        it.c.id_kantor == kantor, it.c.id_item == str(item_id).strip()))
    if price is None:
        return None
    return round(float(price) * q, 2)


def check_required(spec: DocSpec, values: dict) -> None:
    for f in spec.required:
        if not str(values.get(f, "") or "").strip():
            raise ApiLogicError(f"field '{f}' is required")


async def _header_row_or_fail(session, spec: DocSpec, row_id: str, kantor: str, cabang: str):
    if await _header_row(session, spec, row_id, kantor, cabang) is None:
        raise ApiLogicError("data not found")


# Columns copied off the source document's line by _attach_source_prices. unit
# is included because a delivery/receipt line's own unit is often blank while
# the ordered line carries it.
# id_analytic_account rides along so a document built from a RI/DO line can
# carry the ordered line's analytic tag (FE lineAlias po_id_analytic_account).
PRICE_JOIN_COLS = ("price", "unit", "vat", "tax_code", "tax_rate", "total_price",
                   "discount_percent", "discount_decimal", "id_analytic_account")


async def _attach_source_prices(session, spec: DocSpec, row_id: str,
                                rows: list[dict], kantor: str, cabang: str) -> None:
    """Decorate DO / RI detail rows with the money the line itself does not
    store — the port of the SO / PO join inside the legacy
    delivery_order_item_details_display and receive_item_item_details_display
    SPs. For every item on this document we read the linked source document's
    line and expose its columns as {prefix}{column} (so_price, so_tax_rate,
    po_discount_percent, ...), plus {prefix}default_price from the item's
    own default. The FE chain copy (invoice <- DO/RI) reads exactly these."""
    src_details, ref_col, prefix, fb_table, fb_price_col = spec.price_from_source
    items = {str(r.get("id_item") or "").strip() for r in rows} - {""}
    if not items:
        return

    hdr = await _header_row(session, spec, row_id, kantor, cabang)
    src_id = str((hdr._mapping.get(ref_col) if hdr else None) or "").strip()

    lines: dict[str, dict] = {}
    if src_id:
        sd = await get_table(src_details)
        if ref_col in sd.c:
            conds = [sd.c.id_kantor == kantor, sd.c[ref_col] == src_id,
                     sd.c.id_item.in_(items)]
            for r in await session.execute(select(sd).where(*conds)):
                m = r._mapping
                lines[str(m["id_item"])] = {
                    f"{prefix}{c}": jsonable(m[c]) for c in PRICE_JOIN_COLS if c in sd.c
                }

    defaults = await _map(session, fb_table, "id_item", fb_price_col, kantor)
    for row in rows:
        item = str(row.get("id_item") or "")
        row.update(lines.get(item, {}))
        row[f"{prefix}default_price"] = jsonable(defaults.get(item))


async def _details_all(session, spec: DocSpec, row_id: str, kantor: str, cabang: str) -> list[dict]:
    tbl = await get_table(spec.details_table)
    conds = [tbl.c.id_kantor == kantor, tbl.c[spec.id_col] == row_id]
    res = await session.execute(select(tbl).where(*conds))
    rows = [row_to_json(dict(r._mapping)) for r in res]
    if spec.price_from_source:
        await _attach_source_prices(session, spec, row_id, rows, kantor, cabang)
    return await _decorate_details(session, rows, kantor)
