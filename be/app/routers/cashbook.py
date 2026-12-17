"""Buku Kas / Cash Book — running-balance ledger for ONE COA leaf account
(typically 1101 Kas / 1102 Bank).

Same read path as the other accounting reports: every active
`master_transaksi` leg (status_transaksi=1) touching the account inside
[from..to] becomes one row — acc_debit=account is money in (debit column),
acc_credit=account is money out (kredit column) — ordered tanggal, reg_no.

  GET /cashbook?account=1101&from=&to=
      defaults: to=today, from=first day of `to`'s month.
      saldo_awal = net (debit - credit) of ALL active active legs dated before
      `from`; displayed on the account's NORMAL side (COA normal_balance): a
      credit-normal account (e.g. 2101 Hutang) shows its opening balance in
      the kredit column. `normal` + the same swap rule are echoed so the FE
      never has to guess — `saldo` per row is the signed running balance
      (debit-positive for D accounts, credit-positive for C accounts) and the
      running math itself always follows raw debit-credit.
      Rows: {tanggal, ref: no_dokumen, paket: no_package, kode, keterangan,
             debit, kredit, saldo, debit_normal, saldo_normal}.
      Totals + saldo akhir (raw and normal-side) in `totals`.
"""
import datetime as dt
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.company import company_name
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.security import get_current_user
from ..core.service import ApiLogicError, ctx

router = APIRouter()


def _money(v) -> float:
    return float(v) if isinstance(v, Decimal) else (v if isinstance(v, (int, float)) else 0.0)


async def _leaf_account(session, kantor: str, account: str) -> dict:
    if not account:
        raise ApiLogicError("akun wajib dipilih")
    sg = await get_table("setup_gl_master")
    row = (await session.execute(
        select(sg.c.account_no, sg.c.account_name, sg.c.normal_balance, sg.c.header_status)
        .where(sg.c.id_kantor == kantor, sg.c.account_no == account, sg.c.status_data == 1)
        .limit(1)
    )).first()
    if row is None:
        raise ApiLogicError(f"akun {account} tidak dikenal untuk kantor ini")
    if int(row.header_status or 0) == 1:
        raise ApiLogicError(f"akun {account} adalah akun induk (header), pilih akun rincian")
    return {
        "account_no": str(row.account_no or "").strip(),
        "account_name": row.account_name or "",
        "normal": (row.normal_balance or "D").upper(),
    }


@router.get("/cashbook")
async def cashbook(
    account: str = Query("1101", description="kode COA leaf (1101 Kas, 1102 Bank, ...)"),
    date_from: str = Query("", alias="from", description="yyyy-mm-dd (default: awal bulan `to`)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default: hari ini)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    acc = await _leaf_account(session, kantor, str(account).strip())

    try:
        hi = dt.date.fromisoformat(date_to) if date_to else dt.date.today()
        lo = dt.date.fromisoformat(date_from) if date_from else hi.replace(day=1)
    except ValueError:
        raise ApiLogicError("invalid from/to (use yyyy-mm-dd)")
    if lo > hi:
        raise ApiLogicError("'from' must be <= 'to'")

    mt = await get_table("master_transaksi")
    active = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1]
    hits = or_(mt.c.acc_debit == acc["account_no"], mt.c.acc_credit == acc["account_no"])

    # opening: signed net (debit - credit) strictly before the window — two
    # plain SUMs (no CASE, no dialect tricks)
    async def _sum_before(where_col) -> float:
        return _money(await session.scalar(
            select(func.coalesce(func.sum(mt.c.nominal), 0))
            .where(*active, where_col == acc["account_no"], mt.c.tanggal_transaksi < lo)
        ))

    awal = await _sum_before(mt.c.acc_debit) - await _sum_before(mt.c.acc_credit)

    res = await session.execute(
        select(mt.c.tanggal_transaksi, mt.c.reg_no, mt.c.no_dokumen, mt.c.no_package,
               mt.c.kode_transaksi, mt.c.keterangan, mt.c.acc_debit, mt.c.nominal)
        .where(*active, hits,
               mt.c.tanggal_transaksi >= lo, mt.c.tanggal_transaksi <= hi)
        .order_by(mt.c.tanggal_transaksi, mt.c.reg_no)
    )

    rows, running = [], awal
    total_debit = total_kredit = 0.0
    for r in res.fetchall():
        m = r._mapping
        amt = _money(m.nominal)
        is_debit = str(m.acc_debit or "").strip() == acc["account_no"]
        debit = amt if is_debit else 0.0
        kredit = 0.0 if is_debit else amt
        total_debit += debit
        total_kredit += kredit
        running += debit - kredit
        rows.append({
            "tanggal": m.tanggal_transaksi.isoformat() if m.tanggal_transaksi else None,
            "ref": m.no_dokumen or "",
            "paket": m.no_package or "",
            "kode": m.kode_transaksi or "",
            "keterangan": m.keterangan or "",
            "debit": round(debit, 2),
            "kredit": round(kredit, 2),
            "saldo": round(running, 2),
            # presentation swap: a credit-normal account shows its balance in
            # the kredit column (Odoo does the same on liability ledgers)
            "debit_normal": round(running, 2) if acc["normal"] != "C" else round(-running, 2),
        })

    saldo_normal = round(awal, 2) if acc["normal"] != "C" else round(-awal, 2)
    return {
        "meta": {
            "id_kantor": kantor, "company_name": await company_name(session, kantor),
            "account_no": acc["account_no"], "account_name": acc["account_name"],
            "normal": acc["normal"],
            "from": lo.isoformat(), "to": hi.isoformat(),
        },
        "saldo_awal": saldo_normal,
        "saldo_awal_signed": round(awal, 2),
        "rows": rows,
        "totals": {
            "debit": round(total_debit, 2),
            "kredit": round(total_kredit, 2),
            "saldo_akhir": rows[-1]["saldo"] if rows else round(awal, 2),
            "saldo_akhir_normal": (
                rows[-1]["debit_normal"] if rows else saldo_normal
            ),
            "count": len(rows),
        },
    }
