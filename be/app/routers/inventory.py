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
    list_cols=("id_item_transfer", "item_transfer_date", "warehouse_from", "warehouse_to",
               "id_item_order", "deskripsi", "status_aktif", "status_otorisasi"),
))

register_doc(router, "/inventory/adjustments", DocSpec(
    table="item_adjustment", id_col="id_item_adjustment", ref_code="ITMAJ",
    date_col="item_adjustment_date", title="Item Adjustment",
    details_table="item_adjustment_details", id_warehouse="id_warehouse",
    required=("id_warehouse", "gl_account"),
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
    """Current on-hand qty per item+warehouse = latest item_opening_balance
    row (flag_data=1) per (item, warehouse). Rows carry `qty`."""
    kantor, cabang = ctx(user)
    ob = await get_table("item_opening_balance")
    conds = [ob.c.id_kantor == kantor, ob.c.id_cabang == cabang, ob.c.flag_data == 1]
    if id_item:
        conds.append(ob.c.id_item == id_item)
    latest = (
        select(ob.c.id_item, ob.c.id_warehouse, func.max(ob.c.tanggal).label("max_tgl"))
        .where(*conds)
        .group_by(ob.c.id_item, ob.c.id_warehouse)
        .subquery()
    )
    res = await session.execute(
        select(ob).where(
            ob.c.id_kantor == kantor, ob.c.id_cabang == cabang, ob.c.flag_data == 1,
            ob.c.id_item == latest.c.id_item,
            ob.c.id_warehouse == latest.c.id_warehouse,
            ob.c.tanggal == latest.c.max_tgl,
        )
    )
    return {"rows": [row_to_json(dict(r._mapping)) for r in res]}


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
