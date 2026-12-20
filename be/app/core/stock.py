"""Stock posting (mutasi masuk/keluar) — port of the legacy stock ledger engine
(SP transaksi_inventory_update + item_saldo_create / qty_item_by_warehouse_create
+ recalculate_item_saldo / recalculate_qty_item_by_warehouse,
dump median-20261102.sql ~baris 43943).

Legacy design: authorizing a document wrote a master_transaksi package;
transaksi_authorize_create -> master_transaksi_bl dispatched each pair to
transaksi_inventory_update whenever setup_transaksi.modul_debit/credit = '007'
(stock accounts). The SP ensured day rows in item_saldo + qty_item_by_warehouse
for the posting month, added the dr/cr mutasi, SIGNAL-ed on negative stock
(global item.current_qty AND the warehouse day-row end_balance), rewrote
item.current_qty/current_total (moving-average current_price on the
purchase-side key params), wrote item_history, and recomputed that month's
day balances forward from the posting date.

The remake has no setup_transaksi engine (never ported), so the DOCUMENT TYPE
drives the direction — see STOCK_DOCS. Lifecycle mirrors the JINV/PINV journal
pattern: authorize posts, un-authorize reverses. Registered here once;
doc_crud's authorize endpoint and app.scripts.recalc_stock both read STOCK_DOCS,
so this dict is the single source of truth (the DocSpec registrations in the
routers must keep the same table/id_col/date_col/details_table names).

Deliberate deviations from the legacy SPs:
- Day rows exist only for days that actually mutate (legacy pre-created ~31
  zero rows per item+warehouse+month); balance recalc walks from the posting
  day to the LAST row of that pair, any month — legacy only recomputed the
  posting month and silently froze later months.
- start_balance carries from the last existing row (or from the seeded
  item_opening_balance rows when no older row exists); legacy inserted month
  rows with start_balance=0 and relied on the saldoharian_* monthly snapshots,
  which the remake never writes.
- The un-post (un-authorize) path validates stock too: legacy let reversing an
  already-consumed document drift balances negative; "Batal Otorisasi" here is
  refused instead (message names the item) so the ledger can't corrupt itself.
- item_history rows are keyed by transaction date (the PG primary key includes
  it; the legacy SP's UPDATE matched rows ignoring the date).

Moving-average costing: IN movements price at the document line price
(receive_item base_price, sales_return item_cost — falling back to the item's
current average) and re-price the average; OUT movements (delivery, purchase
return, transfer-out, minus adjustment) always price at the item's current
average, so current_total only ever drifts by whole receipts. Un-post reverses
the exact value the post added but does NOT re-blend the average (legacy C
branch never repriced either).
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import case, delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .metadata import get_table
from .service import ApiLogicError, as_date, ctx, list_details

CENTRE = "CENTRE"  # legacy display name for the '' (no) warehouse
_Q2 = Decimal("0.01")

# Item types that NEVER touch the warehouse ledger (adjustment 2026-11-21):
# ref_umum_detil 00015 — 1 Inventory Part, 2 Non Inventory Part, 3 Service,
# 4 Group. Posting a service/non-stock line created day rows + an OUT
# movement that died on the no-negative-stock gate, so selling services blew
# up with "stok tidak cukup" (the legacy engine routed stock accounts per
# setup_transaksi modul 007 instead and skipped these items). Empty/NULL type
# stays stockable — legacy/demo items predate the field being set.
NON_STOCK_TYPES = frozenset({"2", "3", "4"})


async def _item_types(session, kantor, cabang, items: set[str]) -> dict[str, str]:
    if not items:
        return {}
    it = await get_table("item")
    res = await session.execute(
        select(it.c.id_item, it.c.item_type).where(
            it.c.id_kantor == kantor, it.c.id_item.in_(items))
    )
    return {str(r.id_item): str(r.item_type or "").strip() for r in res}


def _dec(value) -> Decimal | None:
    if value in (None, ""):
        return None
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def _money(value: Decimal) -> Decimal:
    return value.quantize(_Q2, rounding=ROUND_HALF_UP)


def _dec0(value) -> Decimal:
    return _dec(value) or Decimal(0)


# ---------------------------------------------------------------------------
# What each document does to stock (single source of truth)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class StockSpec:
    kind: str                      # "in" | "out" | "transfer" | "typed"
    qty_col: str                   # detail quantity column
    wh_col: str | None = None      # detail row carries the warehouse
    wh_header_col: str | None = None   # header carries the warehouse (adjustment)
    wh_from_col: str | None = None     # transfer header pair ...
    wh_to_col: str | None = None       # ...
    type_col: str | None = None        # "typed": 1 = Penambahan (in), 2 = Pengurangan (out)
    price_cols: tuple[str, ...] = ()   # in-lines: first non-null column = unit price
    history_key: str = ""              # item_history.key_param marker (<=10 chars)


@dataclass(frozen=True)
class StockDoc:
    table: str
    id_col: str
    date_col: str
    details_table: str
    spec: StockSpec


# item_order (permintaan) and material_in_used carry no posting in the remake:
# item_order is only a request document; material_in_used has no remake UI/router.
# purchase_return lines warehouse into id_warehouse, receive/delivery into
# "warehouse" — the legacy naming inconsistency, kept as-is.
STOCK_DOCS: dict[str, StockDoc] = {
    "receive_item": StockDoc(
        "receive_item", "id_receive_item", "receive_item_date",
        "receive_item_item_details",
        StockSpec("in", "quantity", wh_col="warehouse",
                  price_cols=("base_price", "price"), history_key="RI")),
    "purchase_return": StockDoc(
        "purchase_return", "id_purchase_return", "purchase_return_date",
        "purchase_return_item_details",
        StockSpec("out", "quantity", wh_col="id_warehouse", history_key="PR")),
    "delivery_order": StockDoc(
        "delivery_order", "id_delivery_order", "delivery_order_date",
        "delivery_order_item_details",
        StockSpec("out", "quantity", wh_col="warehouse", history_key="DO")),
    "sales_return": StockDoc(
        "sales_return", "id_sales_return", "sales_return_date",
        "sales_return_item_details",
        StockSpec("in", "quantity", wh_col="id_warehouse",
                  price_cols=("item_cost", "price"), history_key="SR")),
    "item_transfer": StockDoc(
        "item_transfer", "id_item_transfer", "item_transfer_date",
        "item_transfer_details",
        StockSpec("transfer", "quantity", wh_from_col="warehouse_from",
                  wh_to_col="warehouse_to", history_key="TRF")),
    "item_adjustment": StockDoc(
        "item_adjustment", "id_item_adjustment", "item_adjustment_date",
        "item_adjustment_details",
        StockSpec("typed", "adjustment_quantity", wh_header_col="id_warehouse",
                  type_col="adjustment_type", history_key="ADJ")),
}


@dataclass
class Movement:
    item: str
    warehouse: str          # '' = centre (legacy Coalesce(IDWarehouse,''))
    qty: Decimal            # always > 0
    direction: str          # 'D' stock in, 'C' stock out
    value: Decimal          # amount added/removed on item.current_total
    unit_price: Decimal | None   # set for in-lines with a real doc price -> item_history
    reprice: bool           # recompute moving-average current_price


async def _item_snapshot(session, kantor, cabang, item: str):
    """Locked (FOR UPDATE — legacy SP ran in the doc txn) item row:
    (nama_item, current_qty, current_price, current_total)."""
    it = await get_table("item")
    row = (await session.execute(
        select(it.c.nama_item, it.c.current_qty, it.c.current_price, it.c.current_total)
        .where(it.c.id_kantor == kantor, it.c.id_item == item)
        .with_for_update()
    )).first()
    if row is None:
        raise ApiLogicError(f"item '{item}' tidak ditemukan")
    return row


async def _wh_label(session, kantor, cabang, warehouse: str, cache: dict) -> str:
    """'' = centre; any other code must exist in setup_warehouse (typo guard:
    a ghost code would otherwise quietly grow its own ledger rows)."""
    if not warehouse:
        return CENTRE
    if warehouse not in cache:
        sw = await get_table("setup_warehouse")
        name = await session.scalar(
            select(sw.c.warehouse_name).where(
                sw.c.id_kantor == kantor, sw.c.id_warehouse == warehouse)
        )
        if not name:
            raise ApiLogicError(f"gudang '{warehouse}' tidak dikenal")
        cache[warehouse] = name
    return cache[warehouse]


async def _build_movements(session, kantor, cabang, sdoc: StockDoc,
                           header: dict, details: list[dict]) -> list[Movement]:
    """Direction + valuation per doc kind (the legacy KeyParam/module-007
    routing replaced by the document type — see module docstring)."""
    sp = sdoc.spec
    mv: list[Movement] = []
    types = await _item_types(
        session, kantor, cabang,
        {str(r.get("id_item") or "").strip() for r in details if r.get("id_item")},
    )
    for row in details:
        item = str(row.get("id_item") or "").strip()
        if not item:
            continue
        if types.get(item, "") in NON_STOCK_TYPES:
            continue  # service / non-inventory / group — no warehouse ledger
        qty = _dec(row.get(sp.qty_col)) or Decimal(0)
        if qty < 0:
            raise ApiLogicError(f"item '{item}': quantity tidak boleh negatif")
        if qty == 0:
            continue
        if sp.kind == "transfer":
            wh_from = str(header.get(sp.wh_from_col) or "").strip()
            wh_to = str(header.get(sp.wh_to_col) or "").strip()
            if not wh_from or not wh_to:
                raise ApiLogicError(
                    "warehouse_from/warehouse_to wajib diisi untuk transfer item")
            if wh_from == wh_to:
                continue  # in/out on the same warehouse nets to zero
            price = _dec0((await _item_snapshot(session, kantor, cabang, item)).current_price)
            value = _money(price * qty)
            mv.append(Movement(item, wh_from, qty, "C", value, None, False))
            mv.append(Movement(item, wh_to, qty, "D", value, None, False))
        elif sp.kind == "typed":
            wh = str(header.get(sp.wh_header_col) or "").strip() if sp.wh_header_col else ""
            typ = int(row.get(sp.type_col) or 1)
            price = _dec0((await _item_snapshot(session, kantor, cabang, item)).current_price)
            value = _money(price * qty)
            if typ == 1:   # Penambahan — valued at the current average, average unchanged
                mv.append(Movement(item, wh, qty, "D", value, None, False))
            else:          # Pengurangan
                mv.append(Movement(item, wh, qty, "C", value, None, False))
        elif sp.kind == "in":
            wh = str(row.get(sp.wh_col) or "").strip() if sp.wh_col else ""
            price = None
            for col in sp.price_cols:
                price = _dec(row.get(col))
                if price is not None and price > 0:
                    break
            if price is None:  # no real doc price -> value at the current average
                price = _dec0((await _item_snapshot(session, kantor, cabang, item)).current_price)
                mv.append(Movement(item, wh, qty, "D", _money(price * qty), None, True))
            else:
                mv.append(Movement(item, wh, qty, "D", _money(price * qty), price, True))
        else:  # "out" — always at the moving average (COGS-style)
            wh = str(row.get(sp.wh_col) or "").strip() if sp.wh_col else ""
            price = _dec0((await _item_snapshot(session, kantor, cabang, item)).current_price)
            mv.append(Movement(item, wh, qty, "C", _money(price * qty), None, False))
    return mv


# ---------------------------------------------------------------------------
# Applying movements: locks, day rows, availability checks, balances
# ---------------------------------------------------------------------------

async def _carry(session, tbl, base_conds, tgl: dt.date, kantor, cabang,
                 item: str, warehouse: str | None) -> Decimal:
    """start_balance for a fresh day row = end_balance of the latest existing
    row BEFORE tgl; when the pair has no history yet, the seeded
    item_opening_balance rows (flag_data=1, dated on/before tgl) carry it —
    warehouse=None aggregates every warehouse (item_saldo side)."""
    row = (await session.execute(
        select(tbl.c.end_balance).where(*base_conds, tbl.c.tanggal_transaksi < tgl)
        .order_by(tbl.c.tanggal_transaksi.desc()).limit(1)
    )).scalar()
    if row is not None:
        return _dec0(row)
    ob = await get_table("item_opening_balance")
    conds = [ob.c.id_kantor == kantor, ob.c.id_cabang == cabang,
             ob.c.id_item == item, ob.c.flag_data == 1, ob.c.tanggal <= tgl]
    if warehouse is not None:
        conds.append(ob.c.id_warehouse == warehouse)
    return _dec0(await session.scalar(
        select(func.coalesce(func.sum(ob.c.qty), 0)).where(*conds)
    ))


async def _ensure_day_row(session, kantor, cabang, tgl, item, warehouse, *, for_update=True):
    """get-or-create the qty_item_by_warehouse day row (legacy
    qty_item_by_warehouse_create). Locked when in a user txn."""
    qb = await get_table("qty_item_by_warehouse")
    pair = [qb.c.id_kantor == kantor, qb.c.id_cabang == cabang,
            qb.c.id_item == item, qb.c.id_warehouse == warehouse]
    conds = pair + [qb.c.tanggal_transaksi == tgl]
    stmt = select(qb.c.start_balance, qb.c.dr_mutasi, qb.c.cr_mutasi, qb.c.end_balance)
    if for_update:
        stmt = stmt.with_for_update()
    row = (await session.execute(stmt.where(*conds))).first()
    if row is None:
        carry = _money(await _carry(session, qb, pair, tgl, kantor, cabang, item, warehouse))
        await session.execute(insert(qb).values(
            id_kantor=kantor, id_cabang=cabang, tanggal_transaksi=tgl, id_item=item,
            id_warehouse=warehouse, start_balance=carry, dr_mutasi=Decimal(0),
            cr_mutasi=Decimal(0), end_balance=carry))
    return qb, conds


async def _ensure_saldo_row(session, kantor, cabang, tgl, item, *, for_update=True):
    """get-or-create the item_saldo day row (legacy item_saldo_create);
    PK key account_no_actual = id_cabang || id_item (legacy concat)."""
    ist = await get_table("item_saldo")
    key = f"{cabang}{item}"
    pair = [ist.c.id_kantor == kantor, ist.c.id_cabang == cabang,
            ist.c.account_no_actual == key]
    conds = pair + [ist.c.tanggal_transaksi == tgl]
    stmt = select(ist.c.start_balance)
    if for_update:
        stmt = stmt.with_for_update()
    row = (await session.execute(stmt.where(*conds))).first()
    if row is None:
        carry = _money(await _carry(session, ist, pair, tgl, kantor, cabang, item, None))
        await session.execute(insert(ist).values(
            id_kantor=kantor, id_cabang=cabang, tanggal_transaksi=tgl,
            account_no_actual=key, account_no=item, start_balance=carry,
            dr_mutasi=Decimal(0), cr_mutasi=Decimal(0), end_balance=carry))
    return ist, conds


async def _apply_movement(session, kantor, cabang, tgl, m: Movement, *,
                          validate: bool, wh_names: dict, for_update: bool) -> None:
    it = await get_table("item")
    if validate and m.direction == "C":
        snap = await _item_snapshot(session, kantor, cabang, m.item)
        if _dec0(snap.current_qty) - m.qty < 0:
            raise ApiLogicError(
                f"stok item '{snap.nama_item}' tidak cukup: saldo global "
                f"{_dec0(snap.current_qty)}, keluar {m.qty}")
    qb, conds = await _ensure_day_row(session, kantor, cabang, tgl, m.item,
                                      m.warehouse, for_update=for_update)
    if validate and m.direction == "C":
        # live day balance (start + dr - cr) instead of the not-yet-recalculated
        # end_balance column: catches multi-line over-draw within this document
        # — legacy re-read the stale end_balance column and let it slip
        stmt = select(qb.c.start_balance + qb.c.dr_mutasi - qb.c.cr_mutasi).where(*conds)
        if for_update:
            stmt = stmt.with_for_update()
        bal = _dec0((await session.execute(stmt)).scalar())
        if bal - m.qty < 0:
            name = await _wh_label(session, kantor, cabang, m.warehouse, wh_names)
            hint = ("" if m.warehouse else
                    " — baris detail ini tanpa gudang (CENTRE = bucket tanpa gudang); "
                    "isi Warehouse di baris detail, cek alokasi stok di "
                    "Inventory > Stok Sekarang")
            raise ApiLogicError(
                f"stok item '{m.item}' di gudang '{name}' tidak cukup: saldo {bal}, "
                f"keluar {m.qty}{hint}")
    # per-movement day row first (the per-movement day-row locking matches
    # the legacy order; the day's balances are re-walked once per touched
    # pair at the end)
    if m.direction == "D":
        await session.execute(update(qb).where(*conds).values(
            dr_mutasi=qb.c.dr_mutasi + m.qty))
        await session.execute(update(it).where(
            it.c.id_kantor == kantor, it.c.id_item == m.item
        ).values(
            current_qty=it.c.current_qty + m.qty,
            current_total=it.c.current_total + m.value,
        ))
        if m.reprice:  # moving average after the receipt (legacy D-branch reprice)
            await session.execute(update(it).where(
                it.c.id_kantor == kantor, it.c.id_item == m.item
            ).values(current_price=case(
                (it.c.current_qty > 0,
                 func.round(it.c.current_total / func.nullif(it.c.current_qty, 0), 2)),
                else_=it.c.current_price)))
    else:
        await session.execute(update(qb).where(*conds).values(
            cr_mutasi=qb.c.cr_mutasi + m.qty))
        await session.execute(update(it).where(
            it.c.id_kantor == kantor, it.c.id_item == m.item
        ).values(
            current_qty=it.c.current_qty - m.qty,
            current_total=it.c.current_total - m.value,
        ))
    ist, sconds = await _ensure_saldo_row(session, kantor, cabang, tgl, m.item,
                                          for_update=for_update)
    if m.direction == "D":
        await session.execute(update(ist).where(*sconds).values(
            dr_mutasi=ist.c.dr_mutasi + m.qty))
    else:
        await session.execute(update(ist).where(*sconds).values(
            cr_mutasi=ist.c.cr_mutasi + m.qty))


async def _recalc_forward(session, tbl, conds, tgl, kantor, cabang, item,
                          warehouse: str | None) -> None:
    """Port of recalculate_qty_item_by_warehouse / recalculate_item_saldo,
    extended: walk from tgl to the LAST row of the pair (any month — legacy
    stopped at month end and silently froze later months)."""
    rows = (await session.execute(
        select(tbl).where(*conds, tbl.c.tanggal_transaksi >= tgl)
        .order_by(tbl.c.tanggal_transaksi).with_for_update()
    )).all()
    carry = await _carry(session, tbl, conds, tgl, kantor, cabang, item, warehouse)
    for r in rows:
        start = _money(carry)
        end = _money(start + _dec0(r.dr_mutasi) - _dec0(r.cr_mutasi))
        await session.execute(update(tbl).where(
            *conds, tbl.c.tanggal_transaksi == r.tanggal_transaksi
        ).values(start_balance=start, end_balance=end))
        carry = end


def _qbc_conds(qb, kantor, cabang, item, warehouse):
    return [qb.c.id_kantor == kantor, qb.c.id_cabang == cabang,
            qb.c.id_item == item, qb.c.id_warehouse == warehouse]


def _ist_c_conds(ist, kantor, cabang, item):
    return [ist.c.id_kantor == kantor, ist.c.id_cabang == cabang,
            ist.c.account_no_actual == f"{cabang}{item}"]


async def apply_movements(session, kantor, cabang, tgl, movements, *,
                          validate=True, for_update=True) -> None:
    """Apply day rows + item mutation + balance recalc, one posting date.
    validate=False is used by the rebuild script: documents that consumed
    stock that was never booked (demo/legacy data) must rebuild into visible
    negative balances instead of aborting the rebuild."""
    wh_names: dict = {}
    pairs: set[tuple[str, str]] = set()
    items: set[str] = set()
    for m in movements:
        if m.warehouse not in wh_names and m.warehouse:  # fail early on typos
            await _wh_label(session, kantor, cabang, m.warehouse, wh_names)
        await _apply_movement(session, kantor, cabang, tgl, m,
                              validate=validate, wh_names=wh_names,
                              for_update=for_update)
        pairs.add((m.item, m.warehouse))
        items.add(m.item)
    qb = await get_table("qty_item_by_warehouse")
    for item, wh in pairs:
        await _recalc_forward(session, qb, _qbc_conds(qb, kantor, cabang, item, wh),
                              tgl, kantor, cabang, item, wh)
    ist = await get_table("item_saldo")
    for item in items:
        await _recalc_forward(session, ist, _ist_c_conds(ist, kantor, cabang, item),
                              tgl, kantor, cabang, item, None)


# ---------------------------------------------------------------------------
# item_history (legacy purchase-price history aggregate). PG PK includes the
# date — the sane keying the legacy SP UPDATE never used (it matched item +
# key_param + price and stacked quantity onto whichever row it found first).
# ---------------------------------------------------------------------------

async def _history_add(session, kantor, cabang, tgl, item, key, unit_price, qty: Decimal):
    if not key or unit_price is None or qty == 0:
        return
    ih = await get_table("item_history")
    price = _money(unit_price)
    conds = [ih.c.id_kantor == kantor, ih.c.id_cabang == cabang,
             ih.c.tanggal_transaksi == tgl, ih.c.id_item == item,
             ih.c.key_param == key, ih.c.price == price]
    res = await session.execute(update(ih).where(*conds).values(
        quantity=func.coalesce(ih.c.quantity, 0) + qty))
    if res.rowcount == 0 and qty > 0:
        await session.execute(insert(ih).values(
            id_kantor=kantor, id_cabang=cabang, tanggal_transaksi=tgl, id_item=item,
            key_param=key, price=price, quantity=qty))


async def _history_sub(session, kantor, cabang, tgl, item, key, unit_price, qty: Decimal):
    if not key or unit_price is None:
        return
    ih = await get_table("item_history")
    price = _money(unit_price)
    conds = [ih.c.id_kantor == kantor, ih.c.id_cabang == cabang,
             ih.c.tanggal_transaksi == tgl, ih.c.id_item == item,
             ih.c.key_param == key, ih.c.price == price]
    await session.execute(update(ih).where(*conds).values(
        quantity=func.coalesce(ih.c.quantity, 0) - qty))
    await session.execute(delete(ih).where(*conds, ih.c.quantity == 0))


# ---------------------------------------------------------------------------
# Authorize / un-authorize entry points (doc_crud hook)
# ---------------------------------------------------------------------------

async def post_document(session, user, sdoc: StockDoc, row_id, header: dict) -> str:
    """Authorize path: validate availability + write the stock mutation."""
    kantor, cabang = ctx(user)
    tgl = as_date(header.get(sdoc.date_col))
    if tgl is None:
        raise ApiLogicError(f"tanggal dokumen ({sdoc.date_col}) belum diisi")
    details = await list_details(session, sdoc.details_table, sdoc.id_col,
                                 row_id, kantor, cabang)
    movements = await _build_movements(session, kantor, cabang, sdoc, header, details)
    await apply_movements(session, kantor, cabang, tgl, movements, validate=True)
    for m in movements:
        if m.direction == "D":
            await _history_add(session, kantor, cabang, tgl, m.item,
                               sdoc.spec.history_key, m.unit_price, m.qty)
    if not movements:
        return "Dokumen tanpa item — tidak ada mutasi stok."
    return f"Mutasi stok dicatat: {len(movements)} baris."


async def unpost_document(session, user, sdoc: StockDoc, row_id, header: dict) -> str:
    """Un-authorize path: exactly the inverse movements, validated so the
    ledger cannot go negative (legacy let it — see module docstring)."""
    kantor, cabang = ctx(user)
    tgl = as_date(header.get(sdoc.date_col))
    if tgl is None:
        raise ApiLogicError(f"tanggal dokumen ({sdoc.date_col}) belum diisi")
    details = await list_details(session, sdoc.details_table, sdoc.id_col,
                                 row_id, kantor, cabang)
    movements = await _build_movements(session, kantor, cabang, sdoc, header, details)
    for m in movements:
        m.direction = "C" if m.direction == "D" else "D"
        m.reprice = False  # reversal never re-blends the average
    await apply_movements(session, kantor, cabang, tgl, movements, validate=True)
    # undo the history rows the ORIGINAL in-movements wrote — after the flip
    # those are the direction-C ones that still carry a real unit_price
    # (out-movement reversals become direction D with unit_price None: no
    # history was ever written for them)
    for m in movements:
        if m.direction == "C" and m.unit_price is not None:
            await _history_sub(session, kantor, cabang, tgl, m.item,
                               sdoc.spec.history_key, m.unit_price, m.qty)
    if not movements:
        return "Dokumen tanpa item — tidak ada mutasi stok yang dibatalkan."
    return f"Mutasi stok dibatalkan: {len(movements)} baris."


# ---------------------------------------------------------------------------
# Full rebuild (migration/repair): ledger = openings + authorized documents
# ---------------------------------------------------------------------------

async def rebuild_stock(session, kantor: str, cabang: str, *, log=print) -> dict:
    """Re-derive item_saldo / qty_item_by_warehouse / item_history and
    item.current_qty/current_total from the seeded item_opening_balance rows
    plus every authorized stock document, in document-date order.

    Validation is OFF (older documents may legitimately predate bookings —
    the point is to rebuild, not to refuse); the resulting negative on-hand
    balances are reported instead. Run this ONCE after deploying stock
    posting (previously authorized documents never wrote the ledger), and
    again any time the ledger needs repair."""
    for name in ("item_saldo", "qty_item_by_warehouse", "item_history"):
        t = await get_table(name)
        await session.execute(delete(t).where(t.c.id_kantor == kantor,
                                              t.c.id_cabang == cabang))
    it = await get_table("item")
    await session.execute(update(it).where(
        it.c.id_kantor == kantor
    ).values(current_qty=0, current_total=0))

    OB_EV, DOC_EV = 0, 1  # openings first on the same date (they seed the balance)
    events: list[tuple[dt.date, int, tuple]] = []
    ob = await get_table("item_opening_balance")
    ob_rows = (await session.execute(
        select(ob).where(ob.c.id_kantor == kantor, ob.c.id_cabang == cabang,
                         ob.c.flag_data == 1).order_by(ob.c.tanggal, ob.c.reg_no)
    )).all()
    ob_types = await _item_types(session, kantor, cabang,
                                 {str(r.id_item) for r in ob_rows if r.id_item})
    for r in ob_rows:
        tgl = as_date(r.tanggal)
        if tgl is None:
            log(f"  skip opening balance item={r.id_item} reg={r.reg_no}: tanggal tidak valid")
            continue
        if ob_types.get(str(r.id_item), "") in NON_STOCK_TYPES:
            continue  # service/non-inventory opening rows never hit the ledger
        events.append((tgl, OB_EV, ("OB", r, "")))
    for sdoc in STOCK_DOCS.values():
        h = await get_table(sdoc.table)
        for doc_id, doc_date in await session.execute(
            select(h.c[sdoc.id_col], h.c[sdoc.date_col]).where(
                h.c.id_kantor == kantor,
                h.c.status_otorisasi == 1, h.c.status_data == 1)
        ):
            tgl = as_date(doc_date)
            if tgl is None:
                log(f"  skip {sdoc.table} {doc_id}: tanggal tidak valid")
                continue
            events.append((tgl, DOC_EV, (sdoc.table, None, str(doc_id))))
    events.sort(key=lambda e: (e[0], e[1], e[2][2]))

    stats = {"openings": 0, "documents": 0, "movements": 0}
    for tgl, _hint, (kind, ob_row, doc_id) in events:
        if kind == "OB":
            r = ob_row
            mvs = [Movement(str(r.id_item), str(r.id_warehouse or "").strip(), _dec0(r.qty),
                            "D", _money(_dec0(r.unit_price) * _dec0(r.qty)),
                            _dec(r.unit_price), True)]
            if _dec0(r.qty) > 0:
                await apply_movements(session, kantor, cabang, tgl, mvs, validate=False,
                                      for_update=False)
                await _history_add(session, kantor, cabang, tgl, str(r.id_item), "OB",
                                   r.unit_price, _dec0(r.qty))
                stats["openings"] += 1
            continue
        sdoc = STOCK_DOCS[kind]
        h = await get_table(sdoc.table)
        hdr = (await session.execute(
            select(h).where(h.c.id_kantor == kantor, h.c[sdoc.id_col] == doc_id)
        )).first()
        if hdr is None:
            continue
        header = dict(hdr._mapping)
        drows = await list_details(session, sdoc.details_table, sdoc.id_col, doc_id,
                                   kantor, cabang)
        mvs = await _build_movements(session, kantor, cabang, sdoc, header, drows)
        await apply_movements(session, kantor, cabang, tgl, mvs, validate=False,
                              for_update=False)
        for m in mvs:
            if m.direction == "D":
                await _history_add(session, kantor, cabang, tgl, m.item,
                                   sdoc.spec.history_key, m.unit_price, m.qty)
        stats["documents"] += 1
        stats["movements"] += len(mvs)

    # on-hand at the end of the day = the LAST dated row of each
    # item+warehouse pair (kept in Python: the tables stay small per pair,
    # and it dodges the correlated-subquery gymnastics a SQL version needs)
    qb = await get_table("qty_item_by_warehouse")
    latest: dict[tuple[str, str], Decimal] = {}
    for r in (await session.execute(
        select(qb.c.id_item, qb.c.id_warehouse, qb.c.end_balance)
        .where(qb.c.id_kantor == kantor, qb.c.id_cabang == cabang)
        .order_by(qb.c.tanggal_transaksi)
    )).all():
        latest[(str(r.id_item), str(r.id_warehouse))] = _dec0(r.end_balance)
    neg = [(i, w, b) for (i, w), b in sorted(latest.items()) if b < 0]
    stats["negatives"] = len(neg)
    for i, w, b in neg:
        log(f"  WARNING stok akhir negatif: item={i} gudang={w or CENTRE} saldo={b}")
    log(f"rebuild {kantor}/{cabang}: openings={stats['openings']} "
        f"documents={stats['documents']} movements={stats['movements']} "
        f"negatif={len(neg)}")
    return stats
