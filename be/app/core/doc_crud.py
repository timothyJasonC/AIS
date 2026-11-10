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

from dataclasses import dataclass

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .db import get_session
from .metadata import get_table
from .params import map_payload
from .posting import post_pairs, void_legs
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
    # Columns the list endpoint SELECTs (empty -> auto set from the spec, see
    # _auto_list_cols). The list view only renders these + the decoration
    # aliases; the full header row is fetched via GET {path}/{id}.
    list_cols: tuple[str, ...] = ()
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

def _base_conds(spec: DocSpec, tbl, kantor: str, cabang: str) -> list:
    conds = [tbl.c.id_kantor == kantor, tbl.c[spec.id_col] != "", tbl.c.status_data == 1]
    if "id_cabang" in tbl.c:
        conds.append(tbl.c.id_cabang == cabang)
    if spec.invoice_type is not None:
        conds.append(tbl.c.transaction_type == spec.invoice_type)
    return conds


async def _header_row(session, spec: DocSpec, ident: str, kantor: str, cabang: str):
    tbl = await get_table(spec.table)
    return (
        await session.execute(
            select(tbl).where(*_base_conds(spec, tbl, kantor, cabang), tbl.c[spec.id_col] == ident)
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
    for row in rows:
        if "id_item" in row:
            row.setdefault("nama_item", items.get(str(row.get("id_item") or "")))
        if "unit" in row:
            row["nama_unit"] = units.get(str(row.get("unit") or "").strip())
        if "id_department" in row:
            row["nama_department"] = depts.get(str(row.get("id_department") or ""))
    return rows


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
        conds = _base_conds(spec, tbl, kantor, cabang)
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
        await commit_or_400(session)
        return envelope(id_register=ident)

    @router.put(path)
    async def update_row_ep(
        body: dict = Body(...),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        values = await map_payload(body, spec.table, None)
        ident = str(values.get(spec.id_col, "") or "").strip()
        if not ident:
            raise ApiLogicError(f"{spec.id_col} is required")
        await update_row(session, spec.table, spec.id_col, ident, values, user,
                         date_field=spec.date_col,
                         extra_where=[await _invoice_cond(spec)] if spec.invoice_type is not None else None)
        await commit_or_400(session)
        return envelope(id_register=ident)

    @router.delete(f"{path}/{{row_id}}")
    async def delete_row(
        row_id: str,
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        await soft_delete(session, spec.table, spec.id_col, row_id, user,
                          date_field=spec.date_col, extra_where=[await _invoice_cond(spec)] if spec.invoice_type is not None else None)
        await commit_or_400(session)
        return envelope(id_register=row_id)

    @router.post(f"{path}/{{row_id}}/authorize")
    async def authorize_row(
        row_id: str,
        body: dict = Body(default={"status": 1}),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        """Authorize / un-authorize. For sales & purchase INVOICES this also
        posts / voids the GL journal (kode JINV/PINV, no_dokumen = invoice id):
        sales -> Piutang 1103 / Pendapatan 4101 + PPN 2102 (all demo COA leaf
        codes) plus HPP 5101 / Persediaan 1104 when the header carries a
        total_cost; purchase -> Persediaan 1104 + PPN Masukan 2102 credit
        Hutang 2101. Idempotent: re-authorizing an invoice that already has
        active legs does NOT double-post; un-authorize voids them (so the
        un-authorize-then-delete flow leaves no ghost journals)."""
        status = int(body.get("status", 1))
        kantor, cabang = ctx(user)
        header = None
        if spec.invoice_type is not None:
            header = await _header_row(session, spec, row_id, kantor, cabang)
            if header is None:
                raise ApiLogicError("data not found")
        await set_authorized(session, spec.table, spec.id_col, row_id, user, status,
                             date_field=spec.date_col, extra_where=[await _invoice_cond(spec)] if spec.invoice_type is not None else None)
        message = ""
        if spec.invoice_type is not None:
            kode = "JINV" if spec.invoice_type == 1 else "PINV"
            mt = await get_table("master_transaksi")
            if status == 1:
                posted = await session.scalar(
                    select(func.count()).select_from(mt).where(
                        mt.c.id_cabang == cabang, mt.c.kode_transaksi == kode,
                        mt.c.no_dokumen == row_id, mt.c.status_transaksi == 1)
                ) or 0
                if not posted:
                    h = row_to_json(dict(header._mapping))
                    legs = _invoice_legs(h)
                    if legs:
                        await post_pairs(
                            session, user, tgl=h.get(spec.date_col), kode=kode, no_dok=row_id,
                            lines=legs,
                            counter_ref="JIVN" if spec.invoice_type == 1 else "JPVN",
                            prefix="JIV" if spec.invoice_type == 1 else "JPU",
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
            await add_detail(session, spec.details_table, spec.id_col, row_id, values, user)
            if spec.po_received_sync:
                await _bump_po_received(session, values)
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
            await commit_or_400(session)
            return envelope()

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
            if "id_cabang" in tbl.c:
                conds.append(tbl.c.id_cabang == cabang)
            res = await session.execute(select(tbl).where(*conds))
            return {"rows": [row_to_json(dict(r._mapping)) for r in res]}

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
            await add_detail(session, spec.other_fees_table, spec.id_col, row_id, values, user)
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
            await commit_or_400(session)
            return envelope()

    register_io(path, kind="doc", table=spec.table, id_col=spec.id_col,
                list_cols=spec.list_cols, allow_import=False, spec=spec)


# ---------- small shared helpers used by the endpoints above ----------

# Demo-COA leaf codes used by the auto invoice posting (v1 hardcode; per-
# partner/per-item account mapping (customer_gl_account / item_gl_account) is
# a future refinement). Mirrors the JINV/PINV demo journals exactly.
INV_PIUTANG, INV_PENDAPATAN, INV_PPN = "1103", "4101", "2102"
INV_HPP, INV_PERSEDIAAN = "5101", "1104"
PUR_PERSEDIAAN, PUR_HUTANG = "1104", "2101"


def _invoice_legs(h: dict) -> list[tuple[str, str, float, str]]:
    """Balanced debit/credit pairs for one transaction_invoice header."""
    g = float(h.get("grand_total") or 0)
    vat = float(h.get("total_vat") or 0)
    cost = float(h.get("total_cost") or 0)
    tt = int(h.get("transaction_type") or 0)
    legs: list[tuple[str, str, float, str]] = []
    if tt == 1:  # sales: Piutang full grand, revenue net, PPN on top; HPP from cost
        base = round(g - vat, 2)
        if base > 0:
            legs.append((INV_PIUTANG, INV_PENDAPATAN, base, "Penjualan"))
        if vat > 0:
            legs.append((INV_PIUTANG, INV_PPN, vat, "PPN keluaran"))
        if cost > 0:
            legs.append((INV_HPP, INV_PERSEDIAAN, cost, "HPP penjualan"))
    elif tt == 2:  # purchase: Persediaan + PPN masukan against Hutang
        base = round(g - vat, 2)
        if base > 0:
            legs.append((PUR_PERSEDIAAN, PUR_HUTANG, base, "Pembelian barang"))
        if vat > 0:
            legs.append((INV_PPN, PUR_HUTANG, vat, "PPN pembelian"))
    return legs


async def _invoice_cond(spec: DocSpec):
    """Extra filter keeping sales/purchase invoices apart (TransactionType)."""
    if spec.invoice_type is None:
        return None
    tbl = await get_table(spec.table)
    return tbl.c.transaction_type == spec.invoice_type


def check_required(spec: DocSpec, values: dict) -> None:
    for f in spec.required:
        if not str(values.get(f, "") or "").strip():
            raise ApiLogicError(f"field '{f}' is required")


async def _header_row_or_fail(session, spec: DocSpec, row_id: str, kantor: str, cabang: str):
    if await _header_row(session, spec, row_id, kantor, cabang) is None:
        raise ApiLogicError("data not found")


async def _details_all(session, spec: DocSpec, row_id: str, kantor: str, cabang: str) -> list[dict]:
    tbl = await get_table(spec.details_table)
    conds = [tbl.c.id_kantor == kantor, tbl.c[spec.id_col] == row_id]
    if "id_cabang" in tbl.c:
        conds.append(tbl.c.id_cabang == cabang)
    res = await session.execute(select(tbl).where(*conds))
    rows = [row_to_json(dict(r._mapping)) for r in res]
    return await _decorate_details(session, rows, kantor)
