"""Inventory module routers: transfers, adjustments, item orders, and stock
lookups (service-layer; the item_* stored procedures are gone).

Stock lookups keep the legacy page semantics:
  * /inventory/stock -> latest item_opening_balance row per item+warehouse
    (the legacy adjustment-picker got current qty from item_opening_balance_display).
  * /inventory/stock/by-warehouse -> qty_item_by_warehouse snapshot row(s).
"""
import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.doc_crud import DocSpec, register_doc
from ..core.metadata import get_table
from ..core.security import get_current_user
from ..core.service import ctx, row_to_json

router = APIRouter()

register_doc(router, "/inventory/transfers", DocSpec(
    table="item_transfer", id_col="id_item_transfer", ref_code="ITMTR",
    date_col="item_transfer_date", title="Item Transfer",
    details_table="item_transfer_details",
    wh_from="warehouse_from", wh_to="warehouse_to",
    required=("warehouse_from", "warehouse_to"),
    # current_quantity is a NOT NULL snapshot the FE fills on pick; a
    # chain-copied line (from the referenced item order) has none -> default
    detail_defaults={"current_quantity": 0},
    list_cols=("id_item_transfer", "item_transfer_date", "warehouse_from", "warehouse_to",
               "id_item_order", "deskripsi", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/inventory/adjustments", DocSpec(
    table="item_adjustment", id_col="id_item_adjustment", ref_code="ITMAJ",
    date_col="item_adjustment_date", title="Item Adjustment",
    details_table="item_adjustment_details", id_warehouse="id_warehouse",
    required=("id_warehouse", "gl_account"),
    detail_defaults={"current_quantity": 0},
    list_cols=("id_item_adjustment", "item_adjustment_date", "id_warehouse", "gl_account",
               "deskripsi", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/inventory/orders", DocSpec(
    table="item_order", id_col="id_item_order", ref_code="ITMOR",
    date_col="item_order_date", title="Item Order",
    details_table="item_order_details", id_warehouse="id_warehouse",
    required=("id_warehouse", "tipe_permintaan"),
    # tipe_permintaan = ref_umum_detil 00021 ("1" Purchase Item, "2" Sent Item)
    list_cols=("id_item_order", "item_order_date", "id_warehouse", "tipe_permintaan",
               "status_aktif", "status_otorisasi"),
))


# ---------------------------------------------------------------------------
# Stock lookups
# ---------------------------------------------------------------------------
@router.get("/inventory/stock")
async def stock_by_item(
    id_item: str = Query("", description="item code; empty lists every item"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Current on-hand qty per item+warehouse.

    Primary source = the stock ledger (core/stock.py): the LATEST
    qty_item_by_warehouse row per (item, warehouse); rows carry `qty`
    (= end_balance) + tanggal_transaksi. Items that never had a mutation
    fall back to their latest item_opening_balance row (flag_data=1) —
    the pre-stock-engine contract — so the view is complete either way."""
    kantor, cabang = ctx(user)
    qb = await get_table("qty_item_by_warehouse")
    conds = [qb.c.id_kantor == kantor, qb.c.id_cabang == cabang]
    if id_item:
        conds.append(qb.c.id_item == id_item)
    latest = (
        select(qb.c.id_item, qb.c.id_warehouse,
               func.max(qb.c.tanggal_transaksi).label("max_tgl"))
        .where(*conds)
        .group_by(qb.c.id_item, qb.c.id_warehouse)
        .subquery()
    )
    rows = []
    res = await session.execute(
        select(qb).where(
            qb.c.id_kantor == kantor, qb.c.id_cabang == cabang,
            qb.c.id_item == latest.c.id_item,
            qb.c.id_warehouse == latest.c.id_warehouse,
            qb.c.tanggal_transaksi == latest.c.max_tgl,
        )
    )
    for r in res:
        d = row_to_json(dict(r._mapping))
        d["qty"] = d["end_balance"]
        rows.append(d)
    covered = {r["id_item"] for r in rows}

    ob = await get_table("item_opening_balance")
    oconds = [ob.c.id_kantor == kantor, ob.c.id_cabang == cabang, ob.c.flag_data == 1]
    if id_item:
        oconds.append(ob.c.id_item == id_item)
    ob_latest = (
        select(ob.c.id_item, ob.c.id_warehouse, func.max(ob.c.tanggal).label("max_tgl"))
        .where(*oconds)
        .group_by(ob.c.id_item, ob.c.id_warehouse)
        .subquery()
    )
    res = await session.execute(
        select(ob).where(
            ob.c.id_kantor == kantor, ob.c.id_cabang == cabang, ob.c.flag_data == 1,
            ob.c.id_item == ob_latest.c.id_item,
            ob.c.id_warehouse == ob_latest.c.id_warehouse,
            ob.c.tanggal == ob_latest.c.max_tgl,
        )
    )
    for r in res:
        d = row_to_json(dict(r._mapping))
        if d["id_item"] in covered:
            continue  # ledger wins once an item has any mutation
        rows.append({"id_item": d["id_item"], "id_warehouse": d["id_warehouse"],
                     "qty": d["qty"], "tanggal_transaksi": d["tanggal"]})
    return {"rows": await _decorate_stock_rows(session, kantor, rows)}


async def _decorate_stock_rows(session, kantor: str, rows: list[dict]) -> list[dict]:
    """nama_item / unit / warehouse_name on stock rows ('' -> CENTRE)."""
    items = await _stock_map(session, "item", "id_item",
                             ["nama_item", "item_unit", "current_price", "current_total"], kantor)
    whs = await _stock_map(session, "setup_warehouse", "id_warehouse", ["warehouse_name"], kantor)
    for r in rows:
        it = items.get(str(r.get("id_item") or "")) or {}
        wh = str(r.get("id_warehouse") or "")
        r["nama_item"] = it.get("nama_item")
        r["item_unit"] = it.get("item_unit")
        r["current_price"] = it.get("current_price")
        r["current_total"] = it.get("current_total")
        r["warehouse_name"] = (whs.get(wh) or {}).get("warehouse_name") or ("CENTRE" if not wh else wh)
    return rows


async def _stock_map(session, table: str, key_col: str, cols: list[str], kantor: str) -> dict:
    tbl = await get_table(table)
    res = await session.execute(
        select(*(tbl.c[c] for c in [key_col, *cols] if c in tbl.c)).where(tbl.c.id_kantor == kantor)
    )
    out: dict = {}
    for r in res:
        m = row_to_json(dict(r._mapping))
        out.setdefault(str(m.get(key_col)), m)
    return out


@router.get("/inventory/stock/ledger")
async def stock_ledger(
    id_item: str = Query(..., description="kode item"),
    id_warehouse: str = Query("", description="kode gudang; kosong = CENTRE"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Stock card (kartu mutasi): the qty_item_by_warehouse day rows for one
    item+warehouse in posting-date order — start/masuk(dr)/keluar(cr)/end per
    day — plus `meta` (item name/unit, warehouse name, current balances).
    Rows only exist for days that actually mutated (the remake engine does
    not pre-create zero rows like the legacy SPs did)."""
    kantor, cabang = ctx(user)
    qb = await get_table("qty_item_by_warehouse")
    res = await session.execute(
        select(qb).where(
            qb.c.id_kantor == kantor, qb.c.id_cabang == cabang,
            qb.c.id_item == id_item, qb.c.id_warehouse == id_warehouse,
        ).order_by(qb.c.tanggal_transaksi, qb.c.id_warehouse)
    )
    rows = [row_to_json(dict(r._mapping)) for r in res]
    itbl = await get_table("item")
    ihdr = (await session.execute(
        select(itbl.c.nama_item, itbl.c.item_unit, itbl.c.current_qty,
               itbl.c.current_price, itbl.c.current_total)
        .where(itbl.c.id_kantor == kantor, itbl.c.id_cabang == cabang,
               itbl.c.id_item == id_item)
    )).first()
    rows = await _decorate_stock_rows(session, kantor, list(rows))
    meta: dict = {
        "id_item": id_item, "id_warehouse": id_warehouse,
        "warehouse_name": "CENTRE" if not id_warehouse else id_warehouse,
    }
    if ihdr:
        meta.update(row_to_json(dict(ihdr._mapping)))
    if id_warehouse:
        wm = await _stock_map(session, "setup_warehouse", "id_warehouse",
                              ["warehouse_name"], kantor)
        meta["warehouse_name"] = (wm.get(id_warehouse) or {}).get("warehouse_name") or id_warehouse
    return {"rows": rows, "meta": meta}


@router.get("/inventory/stock/by-warehouse")
async def stock_by_warehouse(
    id_item: str = Query(...),
    id_warehouse: str = Query(...),
    tanggal: str = Query("", description="snapshot date yyyy-mm-dd; defaults to today"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Per-day stock snapshot for one item+warehouse (qty_item_by_warehouse)."""
    kantor, cabang = ctx(user)
    if not tanggal:
        tanggal = datetime.date.today().isoformat()
    qb = await get_table("qty_item_by_warehouse")
    res = await session.execute(
        select(qb).where(
            qb.c.id_kantor == kantor, qb.c.id_cabang == cabang,
            qb.c.id_item == id_item, qb.c.id_warehouse == id_warehouse,
            qb.c.tanggal_transaksi == datetime.date.fromisoformat(tanggal),
        )
    )
    return {"rows": [row_to_json(dict(r._mapping)) for r in res]}
