"""Report endpoints on the SQLAlchemy session:
- dashboard for the logged-in user's kantor/cabang;
- GL transaction listing over the view_all_transaksi legacy view;
- Balance Sheet and Profit & Loss computed from the GL journal
  (master_transaksi) against the COA tree (setup_gl_master) — the Odoo-style
  reports the remake shows in /reports/*;
- /reports/*/export — the same reports rendered to PDF/XLSX server-side
  (be/app/reports_export.py) and downloaded as attachment files."""
import datetime as dt
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import reports_export
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.models import (
    Customer,
    DeliveryOrder,
    Item,
    ItemAdjustment,
    ItemOpeningBalance,
    ItemTransfer,
    PurchaseOrder,
    PurchaseQuotation,
    ReceiveItem,
    SalesOrder,
    SalesQuotation,
    TransactionInvoice,
    Vendor,
    view_all_transaksi,
)
from ..core.security import get_current_user

router = APIRouter()

MASTER_MODELS = (("item", Item), ("customer", Customer), ("vendor", Vendor))

DOC_MODELS = (
    SalesOrder,
    SalesQuotation,
    DeliveryOrder,
    TransactionInvoice,
    PurchaseOrder,
    PurchaseQuotation,
    ReceiveItem,
    ItemTransfer,
    ItemAdjustment,
)


@router.get("/dashboard")
async def dashboard(user: dict = Depends(get_current_user), session: AsyncSession = Depends(get_session)):
    kantor, cabang = user.get("id_kantor"), user.get("id_cabang")

    def scoped(model, *conds):
        return (model.id_kantor == kantor, model.id_cabang == cabang, *conds)

    counts: dict = {}
    for label, model in MASTER_MODELS:
        n = await session.scalar(
            select(func.count()).select_from(model).where(*scoped(model, model.status_data == 1))
        )
        counts[label] = n or 0

    unapproved: dict = {}
    for model in DOC_MODELS:
        n = await session.scalar(
            select(func.count())
            .select_from(model)
            .where(*scoped(model, model.status_otorisasi == 0, model.status_data == 1))
        )
        unapproved[model.__tablename__] = n or 0

    # Stock value: latest opening-balance row per item+warehouse. NOT item_saldo
    # (GL ledger fed only by the posting module, out of scope Tahap 1 -> always
    # empty) and NOT item.current_qty (maintained by posting triggers -> 0).
    latest = (
        select(
            ItemOpeningBalance.id_item,
            ItemOpeningBalance.id_warehouse,
            func.max(ItemOpeningBalance.tanggal).label("max_tgl"),
        )
        .where(
            ItemOpeningBalance.id_kantor == kantor,
            ItemOpeningBalance.id_cabang == cabang,
            ItemOpeningBalance.flag_data == 1,
        )
        .group_by(ItemOpeningBalance.id_item, ItemOpeningBalance.id_warehouse)
        .subquery()
    )
    total = await session.scalar(
        select(func.coalesce(func.sum(ItemOpeningBalance.total), 0))
        .select_from(ItemOpeningBalance)
        .join(
            latest,
            (ItemOpeningBalance.id_item == latest.c.id_item)
            & (ItemOpeningBalance.id_warehouse == latest.c.id_warehouse)
            & (ItemOpeningBalance.tanggal == latest.c.max_tgl),
        )
        .where(
            ItemOpeningBalance.id_kantor == kantor,
            ItemOpeningBalance.id_cabang == cabang,
            ItemOpeningBalance.flag_data == 1,
        )
    )
    if isinstance(total, Decimal):
        total = float(total)

    return {
        "id_kantor": kantor,
        "id_cabang": cabang,
        "counts": counts,
        "unapproved": unapproved,
        "total_stock_value": total or 0.0,
    }


@router.get("/transactions")
async def transactions(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd inclusive"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd inclusive"),
    type: str = Query("", description="kode_transaksi exact match"),
    limit: int = Query(500, le=500),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    def parse(d: str, name: str) -> date | None:
        if not d:
            return None
        try:
            return date.fromisoformat(d)
        except ValueError:
            raise HTTPException(status_code=422, detail=f"invalid {name}: {d!r} (use yyyy-mm-dd)")

    stmt = (
        select(view_all_transaksi)
        .where(view_all_transaksi.c.id_cabang == user.get("id_cabang"))
        .order_by(  # newest journal on top
            view_all_transaksi.c.tanggal_transaksi.desc(),
            view_all_transaksi.c.no_dokumen.desc(),
            view_all_transaksi.c.reg_no.desc(),
        )
        .limit(int(limit))
    )
    if f := parse(date_from, "from"):
        stmt = stmt.where(view_all_transaksi.c.tanggal_transaksi >= f)
    if t := parse(date_to, "to"):
        stmt = stmt.where(view_all_transaksi.c.tanggal_transaksi <= t)
    if type:
        stmt = stmt.where(view_all_transaksi.c.kode_transaksi == type)

    rows = [dict(r._mapping) for r in (await session.execute(stmt)).fetchall()]
    return {"rows": rows, "count": len(rows)}


# ===========================================================================
# Accounting reports (Odoo-style): Balance Sheet & Profit & Loss.
#
# Single source of truth = the GL journal `master_transaksi`
# (status_transaksi=1). Account balances are computed cumulatively against
# the COA tree in `setup_gl_master` (account_class + account_no_parent),
# so opening balances, period movement and totals all come out of one place
# — no gl_saldo/saldoharian recompute tables needed (those were maintained
# by the retired stored procedures).
# ===========================================================================

CLASS_LABELS = {
    "1": "ASET",
    "2": "KEWAJIBAN",
    "3": "MODAL",
    "4": "PENDAPATAN",
    "5": "HARGA POKOK PENJUALAN",
    "6": "BEBAN",
}


@dataclass
class _Account:
    account_no: str
    account_name: str
    account_class: str
    normal_balance: str
    parent: str
    level: int = 0
    is_group: bool = False
    own: float = 0.0
    total: float = 0.0


async def _coa_accounts(session, kantor: str) -> list[_Account]:
    sg = await get_table("setup_gl_master")
    res = await session.execute(
        select(sg).where(sg.c.id_kantor == kantor, sg.c.status_data == 1).order_by(sg.c.account_no)
    )
    accounts = [
        _Account(
            account_no=r._mapping.account_no,
            account_name=r._mapping.account_name or "",
            account_class=str(r._mapping.account_class or ""),
            normal_balance=(r._mapping.normal_balance or "D").upper(),
            parent=r._mapping.account_no_parent or "",
        )
        for r in res
    ]
    by_no = {a.account_no: a for a in accounts}
    for a in accounts:
        p = by_no.get(a.parent)
        a.level = (p.level + 1) if p else 0
    for a in accounts:
        if any(b.parent == a.account_no for b in accounts):
            a.is_group = True
    return accounts


async def _signed_balances(session, kantor: str, cabang: str, upto: dt.date) -> dict[str, float]:
    """Balance (on the account's normal side) of every account for journal rows
    dated <= `upto`. Debits hit acc_debit, credits hit acc_credit."""
    mt = await get_table("master_transaksi")
    base = [mt.c.status_transaksi == 1, mt.c.tanggal_transaksi <= upto]
    if cabang:
        base.append(mt.c.id_cabang == cabang)
    debits = dict(
        (
            await session.execute(
                select(mt.c.acc_debit, func.coalesce(func.sum(mt.c.nominal), 0))
                .where(*base, mt.c.acc_debit.isnot(None))
                .group_by(mt.c.acc_debit)
            )
        ).all()
    )
    credits = dict(
        (
            await session.execute(
                select(mt.c.acc_credit, func.coalesce(func.sum(mt.c.nominal), 0))
                .where(*base, mt.c.acc_credit.isnot(None))
                .group_by(mt.c.acc_credit)
            )
        ).all()
    )
    return {
        acc: float(debits.get(acc, 0) or 0) - float(credits.get(acc, 0) or 0)
        for acc in set(debits) | set(credits)
    }


def _apply_balances(accounts: list[_Account], signed: dict[str, float]) -> None:
    # report sign follows the ACCOUNT CLASS (Odoo behaviour), not the row's
    # normal_balance flag — so contra accounts (e.g. Accumulated Depreciation,
    # class 1 but credit-normal) display negative inside their section.
    debit_normal_classes = ("1", "5", "6")
    by_no = {a.account_no: a for a in accounts}
    for a in accounts:
        s = signed.get(a.account_no, 0.0)
        a.own = s if a.account_class in debit_normal_classes else -s
        a.total = a.own
    # rollup parents = own postings + sum(children) (deepest children first)
    for a in sorted(accounts, key=lambda a: -a.level):
        p = by_no.get(a.parent)
        if p is not None:
            p.total += a.total


def _section_rows(accounts: list[_Account], classes: tuple[str, ...]) -> list[dict]:
    rows: list[dict] = []
    for a in accounts:
        if a.account_class not in classes:
            continue
        if a.total == 0 and not a.own:
            # prune empty leaves AND groups whose subtree nets to zero
            continue
        rows.append({
            "account_no": a.account_no,
            "account_name": a.account_name,
            "level": a.level,
            "is_group": a.is_group,
            "balance": round(a.total, 2),
        })
    return rows


def _shift_year(d: dt.date) -> dt.date:
    try:
        return d.replace(year=d.year - 1)
    except ValueError:  # Feb 29
        return d.replace(year=d.year - 1, day=28)


def _money(v) -> float:
    return float(v) if isinstance(v, Decimal) else (v if isinstance(v, (int, float)) else 0.0)


async def build_balance_sheet(
    session: AsyncSession, kantor: str, cabang: str, anchor: dt.date, compare: str
) -> dict:
    """Pure report builder: same dict the JSON endpoint returns, given an
    already-resolved scope (the /export endpoints reuse it for the files)."""
    accounts = await _coa_accounts(session, kantor)
    signed_now = await _signed_balances(session, kantor, cabang, anchor)
    # opening = balance right before Jan 1 of the anchor year (Odoo shows that
    # as the "previous period" column on the balance sheet)
    opening_day = dt.date(anchor.year - 1, 12, 31)
    signed_open_year = await _signed_balances(session, kantor, cabang, opening_day)
    signed_prev = signed_open_year if compare != "none" else {}

    def pnl_between(signed_a: dict[str, float], signed_b: dict[str, float]) -> float:
        """Net P&L (revenue - cost - expense) between two debit-minus-credit
        snapshots: every class 4/5/6 account contributes -(delta debit-credit)
        to net income (revenue is a credit, costs/expenses are debits)."""
        total = 0.0
        for a in accounts:
            if a.account_class not in ("4", "5", "6"):
                continue
            na = signed_a.get(a.account_no, 0.0) - signed_b.get(a.account_no, 0.0)
            total += -na
        return round(total, 2)

    # cumulative unclosed P&L (the remake has no closing module, so retained
    # earnings never absorb it — same plug Odoo shows as "Unallocated Earnings")
    pnl_year_now = pnl_between(signed_now, {})
    pnl_year_prev = pnl_between(signed_open_year, {}) if compare != "none" else 0.0

    _apply_balances(accounts, signed_prev)
    prev_rows = {(r["account_no"]): r["balance"] for r in _section_rows(accounts, ("1", "2", "3"))}
    _apply_balances(accounts, signed_now)

    sections = []
    for label, classes in (
        ("ASET", ("1",)),
        ("KEWAJIBAN", ("2",)),
        ("MODAL", ("3",)),
    ):
        rows = _section_rows(accounts, classes)
        top = round(sum(r["balance"] for r in rows if r["level"] == 0), 2)
        for r in rows:
            if compare != "none":
                r["prev_balance"] = prev_rows.get(r["account_no"], 0.0)
        if label == "MODAL":
            # Odoo-style plug: current-year earnings not yet closed to retained
            rows.append({
                "account_no": "0000", "account_name": "Laba Tahun Berjalan (belum ditutup)",
                "level": 0, "is_group": False,
                "balance": pnl_year_now,
                "prev_balance": pnl_year_prev if compare != "none" else None,
            })
            top = round(top + pnl_year_now, 2)
        sections.append({
            "label": label,
            "rows": rows,
            "total": top,
            "total_prev": (
                round(sum(v for k, v in prev_rows.items()
                          if any(a.account_no == k and a.level == 0 and a.account_class in classes
                                 for a in accounts))
                      + (pnl_year_prev if label == "MODAL" else 0.0), 2)
                if compare != "none" else None
            ),
        })

    equity_liab = sections[1]["total"] + sections[2]["total"]
    return {
        "meta": {
            "id_kantor": kantor, "id_cabang": cabang,
            "as_of": anchor.isoformat(),
            "opening_as_of": opening_day.isoformat() if compare != "none" else None,
            "compare": compare,
        },
        "sections": sections,
        "totals": {
            "total_aset": round(sections[0]["total"], 2),
            "total_kewajiban_modal": round(equity_liab, 2),
            "balanced": abs(sections[0]["total"] - equity_liab) < 0.51,
            "total_aset_prev": round(sections[0]["total_prev"], 2) if compare != "none" else None,
        },
    }


def _resolve_format(fmt: str) -> tuple[str, str, str]:
    """format query param -> (ext, media type, reports_export kind). 'excel'
    is an alias for 'xlsx'; anything else is a 422."""
    f = (fmt or "").lower()
    if f == "pdf":
        return "pdf", "application/pdf", "pdf"
    if f in ("xlsx", "excel"):
        return "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"
    raise HTTPException(status_code=422, detail=f"invalid format: {fmt!r} (use pdf or xlsx)")


@router.get("/balance-sheet")
async def balance_sheet(
    as_of: str = Query("", description="yyyy-mm-dd (default today)"),
    compare: str = Query("year", description="'none' or 'year' (saldo 31 Des tahun sebelumnya)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    try:
        anchor = dt.date.fromisoformat(as_of) if as_of else dt.date.today()
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid as_of (use yyyy-mm-dd)")
    return await build_balance_sheet(session, user.get("id_kantor"), user.get("id_cabang"), anchor, compare)


@router.get("/balance-sheet/export")
async def balance_sheet_export(
    as_of: str = Query("", description="yyyy-mm-dd (default today)"),
    compare: str = Query("year", description="'none' or 'year' (saldo 31 Des tahun sebelumnya)"),
    format: str = Query(..., description="pdf | xlsx (alias: excel)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    try:
        anchor = dt.date.fromisoformat(as_of) if as_of else dt.date.today()
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid as_of (use yyyy-mm-dd)")
    ext, media_type, kind = _resolve_format(format)

    data = await build_balance_sheet(session, user.get("id_kantor"), user.get("id_cabang"), anchor, compare)
    content = reports_export.render_report("balance_sheet", data, kind)
    fname = f"neraca_{data['meta']['as_of']}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


async def build_profit_loss(
    session: AsyncSession, kantor: str, cabang: str, lo: dt.date, hi: dt.date, compare: str
) -> dict:
    """Pure report builder for the P&L, same dict shape as the JSON endpoint."""
    accounts = await _coa_accounts(session, kantor)

    async def period_balances(end: dt.date) -> dict[str, float]:
        return await _signed_balances(session, kantor, cabang, end)

    # previous window of identical length ending right before `lo`
    length = (hi - lo).days + 1
    prev_hi = lo - dt.timedelta(days=1)
    prev_lo = prev_hi - dt.timedelta(days=length - 1)

    acc_now_hi = await period_balances(hi)
    acc_now_lo = await period_balances(lo - dt.timedelta(days=1))
    acc_prev_hi = await period_balances(prev_hi) if compare != "none" else {}
    acc_prev_lo = await period_balances(prev_lo - dt.timedelta(days=1)) if compare != "none" else {}

    def diff(signed_a: dict[str, float], signed_b: dict[str, float]) -> dict[str, float]:
        return {k: signed_a.get(k, 0.0) - signed_b.get(k, 0.0) for k in set(signed_a) | set(signed_b)}

    moved_now = diff(acc_now_hi, acc_now_lo)
    moved_prev = diff(acc_prev_hi, acc_prev_lo) if compare != "none" else {}

    def section(classes: tuple[str, ...], moved: dict[str, float]) -> tuple[list[dict], float]:
        _apply_balances(accounts, moved)
        rows = _section_rows(accounts, classes)
        return rows, round(sum(r["balance"] for r in rows if r["level"] == 0), 2)

    rev_rows, rev_total = section(("4",), moved_now)
    hpp_rows, hpp_total = section(("5",), moved_now)
    opex_rows, opex_total = section(("6",), moved_now)
    if compare != "none":
        prev_rev = section(("4",), moved_prev)[1]
        prev_hpp = section(("5",), moved_prev)[1]
        prev_opex = section(("6",), moved_prev)[1]
        # prev per-row for display
        for rowspec, classes in ((rev_rows, ("4",)), (hpp_rows, ("5",)), (opex_rows, ("6",))):
            prev_map = {r["account_no"]: r["balance"] for r in _section_rows_after(accounts, classes, moved_prev)}
            for r in rowspec:
                r["prev_balance"] = prev_map.get(r["account_no"], 0.0)
        prev_summary = {"revenue": prev_rev, "hpp": prev_hpp, "opex": prev_opex,
                        "gross": round(prev_rev - prev_hpp, 2),
                        "net": round(prev_rev - prev_hpp - prev_opex, 2)}
    else:
        prev_summary = None

    return {
        "meta": {
            "id_kantor": kantor, "id_cabang": cabang,
            "from": lo.isoformat(), "to": hi.isoformat(),
            "compare": compare,
            "prev_from": prev_lo.isoformat() if compare != "none" else None,
            "prev_to": prev_hi.isoformat() if compare != "none" else None,
        },
        "sections": [
            {"label": "PENDAPATAN", "rows": rev_rows, "total": rev_total},
            {"label": "HARGA POKOK PENJUALAN", "rows": hpp_rows, "total": hpp_total},
            {"label": "BEBAN", "rows": opex_rows, "total": opex_total},
        ],
        "summary": {
            "revenue": rev_total,
            "hpp": hpp_total,
            "gross_profit": round(rev_total - hpp_total, 2),
            "opex": opex_total,
            "net_profit": round(rev_total - hpp_total - opex_total, 2),
        },
        "prev_summary": prev_summary,
    }


def _section_rows_after(accounts: list[_Account], classes: tuple[str, ...],
                        moved: dict[str, float]) -> list[dict]:
    _apply_balances(accounts, moved)
    return _section_rows(accounts, classes)


@router.get("/profit-loss")
async def profit_loss(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd (default: 1st of current month)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default: today)"),
    compare: str = Query("previous", description="'none' or 'previous' (periode sebelumnya dgn panjang sama)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    today = dt.date.today()
    try:
        lo = dt.date.fromisoformat(date_from) if date_from else today.replace(day=1)
        hi = dt.date.fromisoformat(date_to) if date_to else today
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid from/to (use yyyy-mm-dd)")
    if lo > hi:
        raise HTTPException(status_code=422, detail="'from' must be <= 'to'")
    return await build_profit_loss(session, user.get("id_kantor"), user.get("id_cabang"), lo, hi, compare)


@router.get("/profit-loss/export")
async def profit_loss_export(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd (default: 1st of current month)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default: today)"),
    compare: str = Query("previous", description="'none' or 'previous' (periode sebelumnya dgn panjang sama)"),
    format: str = Query(..., description="pdf | xlsx (alias: excel)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    today = dt.date.today()
    try:
        lo = dt.date.fromisoformat(date_from) if date_from else today.replace(day=1)
        hi = dt.date.fromisoformat(date_to) if date_to else today
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid from/to (use yyyy-mm-dd)")
    if lo > hi:
        raise HTTPException(status_code=422, detail="'from' must be <= 'to'")
    ext, media_type, kind = _resolve_format(format)

    data = await build_profit_loss(session, user.get("id_kantor"), user.get("id_cabang"), lo, hi, compare)
    content = reports_export.render_report("profit_loss", data, kind)
    fname = f"laba_rugi_{data['meta']['from']}_{data['meta']['to']}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )
