"""Reconciliation (Rekening Koran Pelanggan / Pemasok) — read-only AR/AP view.

Side 1 = Penjualan (piutang, partner = customer), side 2 = Pembelian (hutang,
partner = vendor). Numbers come straight from the two sources payments.py keeps
in sync: transaction_invoice.total_paid (bumped on payment authorize, walked
back on un-authorize) and the authorized advance_payment allocations. No GL
scan needed — total_paid IS the allocation ledger total by construction.

Assumption: the statement includes authorized invoices only (same filter as
the recon list), so the running balance always ends at the outstanding figure
the aging row shows; draft invoices intentionally stay out of both views.

Endpoints:
  GET /recon?side=1|2&q1=
      one row per authorized invoice, oldest due first:
      id / tanggal / jatuh_tempo / partner / tagihan(grand_total) /
      dibayar(total_paid) / kurang / days late (today - due) / aging bucket
      current | 1-30 | 31-60 | 61-90 | 90+  + page-wide totals per bucket
  GET /recon/statement/{type}/{partner}
      chronological account statement: invoice rows (debit = grand_total) and
      authorized payment rows (credit = payment grand_total), running balance,
      totals. type 1 = sales/customer, 2 = purchase/vendor.
"""
from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.metadata import get_table
from ..core.security import get_current_user
from ..core.service import ApiLogicError, ctx, row_to_json

router = APIRouter()

BUCKETS = ("current", "1-30", "31-60", "61-90", "90+")


def _bucket(days_late: int | None) -> str:
    if not days_late or days_late <= 0:
        return "current"
    if days_late <= 30:
        return "1-30"
    if days_late <= 60:
        return "31-60"
    if days_late <= 90:
        return "61-90"
    return "90+"


async def _partner_map(session, kantor: str, side: int) -> dict:
    table, key, name = ("customer", "id_customer", "nama_customer") if side == 1 \
        else ("vendor", "id_vendor", "nama_vendor")
    tbl = await get_table(table)
    res = await session.execute(
        select(tbl.c[key], tbl.c[name]).where(tbl.c.id_kantor == kantor, tbl.c.status_data == 1)
    )
    return {str(r._mapping[key]): r._mapping[name] for r in res}


@router.get("/recon")
async def recon_list(
    side: int = Query(1, description="1 penjualan (piutang) / 2 pembelian (hutang)"),
    q1: str = Query("", description="ILIKE invoice id or partner name"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    if side not in (1, 2):
        raise ApiLogicError("side must be 1 (penjualan) or 2 (pembelian)")
    kantor, cabang = ctx(user)
    inv = await get_table("transaction_invoice")
    conds = [inv.c.id_kantor == kantor, inv.c.id_cabang == cabang,
             inv.c.transaction_type == side, inv.c.status_data == 1,
             inv.c.status_otorisasi == 1]
    partners = await _partner_map(session, kantor, side)
    if q1:
        name_ids = [pid for pid, nm in partners.items()
                    if q1.lower() in str(nm or "").lower()]
        like = inv.c.id_transaction_invoice.ilike(f"%{q1}%")
        if name_ids:
            conds.append(or_(like, inv.c.id_customer_and_vendor.in_(name_ids)))
        else:
            conds.append(like)
    res = await session.execute(
        select(inv.c.id_transaction_invoice, inv.c.transaction_invoice_date,
               inv.c.due_date, inv.c.id_customer_and_vendor, inv.c.grand_total,
               inv.c.total_paid).where(*conds)
        # oldest due first — the whole point of an aging list
        .order_by(inv.c.due_date.asc().nullslast(), inv.c.transaction_invoice_date.asc(),
                  inv.c.id_transaction_invoice.asc())
    )
    today = date.today()
    rows, totals = [], {b: {"count": 0, "outstanding": 0.0} for b in BUCKETS}
    sums = {"grand_total": 0.0, "paid": 0.0, "outstanding": 0.0}
    for r in res:
        m = r._mapping
        gt, paid = float(m.grand_total or 0), float(m.total_paid or 0)
        outstanding = round(gt - paid, 2)
        due = m.due_date
        days_late = (today - due).days if due is not None else None
        b = _bucket(days_late)
        row = {
            "id_transaction_invoice": m.id_transaction_invoice,
            "transaction_invoice_date": row_to_json({"v": m.transaction_invoice_date})["v"],
            "due_date": row_to_json({"v": due})["v"],
            "id_customer_and_vendor": m.id_customer_and_vendor,
            "partner_name": partners.get(str(m.id_customer_and_vendor or "")),
            "grand_total": row_to_json({"v": m.grand_total})["v"],
            "paid": row_to_json({"v": m.total_paid})["v"],
            "outstanding": outstanding,
            "days_late": days_late,
            "bucket": b,
        }
        rows.append(row)
        totals[b]["count"] += 1
        totals[b]["outstanding"] = round(totals[b]["outstanding"] + outstanding, 2)
        sums["grand_total"] += gt
        sums["paid"] += paid
        sums["outstanding"] += outstanding
    sums = {k: round(v, 2) for k, v in sums.items()}
    return {"rows": rows, "total": len(rows), "totals": sums, "buckets": totals,
            "page": 1, "page_size": len(rows)}


@router.get("/recon/statement/{side}/{partner}")
async def recon_statement(
    side: int,
    partner: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Koran akun satu partner — faktur (debit) dan pembayaran ber-otorisasi
    (kredit) kronologis dengan saldo berjalan. Saldo akhir = kurang di list
    aging partner yang sama (sumber angkanya sama-sama total_paid)."""
    if side not in (1, 2):
        raise ApiLogicError("type must be 1 (penjualan) or 2 (pembelian)")
    kantor, cabang = ctx(user)
    inv = await get_table("transaction_invoice")
    ap = await get_table("advance_payment")
    partners = await _partner_map(session, kantor, side)

    res = await session.execute(
        select(inv.c.id_transaction_invoice, inv.c.transaction_invoice_date,
               inv.c.grand_total, inv.c.po_and_invoice_number).where(
            inv.c.id_kantor == kantor, inv.c.id_cabang == cabang,
            inv.c.transaction_type == side, inv.c.status_data == 1,
            inv.c.status_otorisasi == 1,
            inv.c.id_customer_and_vendor == partner,
        )
    )
    entries = [{
        "date": r.transaction_invoice_date,
        "ref": r.id_transaction_invoice,
        "kind": "invoice",
        "keterangan": r.po_and_invoice_number or "",
        "debit": float(r.grand_total or 0),
        "credit": 0.0,
    } for r in res]

    res = await session.execute(
        select(ap.c.id_advance_payment, ap.c.advance_payment_date,
               ap.c.grand_total, ap.c.deskripsi).where(
            ap.c.id_kantor == kantor, ap.c.id_cabang == cabang,
            ap.c.transaction_type == side, ap.c.status_data == 1,
            ap.c.status_otorisasi == 1,
            ap.c.id_customer_and_vendor == partner,
        )
    )
    entries += [{
        "date": r.advance_payment_date,
        "ref": r.id_advance_payment,
        "kind": "payment",
        "keterangan": r.deskripsi or "",
        "debit": 0.0,
        "credit": float(r.grand_total or 0),
    } for r in res]

    entries.sort(key=lambda e: (e["date"], 0 if e["kind"] == "invoice" else 1, e["ref"]))
    balance = 0.0
    rows = []
    for e in entries:
        balance = round(balance + e["debit"] - e["credit"], 2)
        rows.append({
            "date": row_to_json({"v": e["date"]})["v"],
            "ref": e["ref"],
            "kind": e["kind"],
            "keterangan": e["keterangan"],
            "debit": round(e["debit"], 2),
            "credit": round(e["credit"], 2),
            "balance": balance,
        })
    total_debit = round(sum(e["debit"] for e in entries), 2)
    total_credit = round(sum(e["credit"] for e in entries), 2)
    return {
        "rows": rows,
        "partner_name": partners.get(partner),
        "totals": {"debit": total_debit, "credit": total_credit,
                   "balance": round(total_debit - total_credit, 2)},
    }
