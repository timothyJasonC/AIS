"""Trial Balance (Neraca Saldo) + annual Closing Journal (Tutup Buku Tahunan).

Same single source of truth as routers/reports.py: every active
`master_transaksi` leg is a balanced pair (acc_debit + acc_credit + nominal,
status_transaksi=1), scoped to the token's company (id_kantor); COA leaves come from
`setup_gl_master` (status_data=1, header_status=0, id_kantor from ctx).

  GET  /reports/trial-balance?from=&to=   classic 3x(D/K) TB per leaf account:
        saldo_awal = net (debit - credit) of ALL active legs dated before
        `from` (0 without from); periode = debit/credit movement inside
        [from..to]; saldo_akhir = awal + dr - cr. Negative nets swap to the
        opposite column. Totals D = K by construction (every leg carries both
        sides) — exposed as `balanced` like the balance sheet envelope.
  GET  /reports/trial-balance/export      same rows as xlsx (io._sheet/_resp).
  GET  /reports/closing/preview?year=     net per P&L leaf (class 4/5/6) over
        Jan1..Dec31 + laba/rugi total + already_closed guard info. The year's
        own ACTIVE closing legs (kode JCL, dok JCL-YYYY) are excluded so the
        preview still shows the true P&L after a close.
  POST /reports/closing/post {year, retained_acc='3102'}
        one JCL package (ref_sys counter JCLN -> JCL-00001) dated Dec 31 of
        the year (today when year == current): revenue pairs debit the P&L
        account and credit retained earnings, expense pairs the other way.
        Refuses re-closing an open JCL-YYYY or a year without P&L movement.
        Gate (port closing_verification legacy): ALSO refused while department
        budget / opening-balance rows are un-authorized — the preview exposes
        the same counts as guard.closing_gate so the FE can warn up front.
  POST /reports/closing/unpost {year}     void_legs() all active JCL-YYYY legs.

post_pairs()/void_legs() (core/posting.py) stay the ONLY GL write path.
"""
import datetime as dt
from decimal import Decimal

from fastapi import APIRouter, Body, Depends, Query
from openpyxl import Workbook
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.accounts import AccountCtx
from ..core.company import company_name
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.posting import post_pairs, void_legs
from ..core.security import get_current_user
from ..core.service import ApiLogicError, commit_or_400, ctx, envelope
from .io import _resp, _sheet

router = APIRouter()

PNL_CLASSES = ("4", "5", "6")


def _money(v) -> float:
    return float(v) if isinstance(v, Decimal) else (v if isinstance(v, (int, float)) else 0.0)


def _parse_day(s: str, name: str) -> dt.date | None:
    if not s:
        return None
    try:
        return dt.date.fromisoformat(s)
    except ValueError:
        raise ApiLogicError(f"invalid {name}: {s!r} (use yyyy-mm-dd)")


def _parse_year(raw) -> int:
    try:
        year = int(str(raw).strip())
    except (TypeError, ValueError):
        raise ApiLogicError(f"year must be a number, got {raw!r}")
    if not (1970 <= year <= 9999):
        raise ApiLogicError(f"year {year} out of range (1970..9999)")
    return year


# ------------------------------------------------------------------ COA + legs

async def _coa_leaves(session, kantor: str) -> list[dict]:
    """Leaf COA rows (header_status=0, status_data=1) ordered by account_no."""
    sg = await get_table("setup_gl_master")
    res = await session.execute(
        select(sg.c.account_no, sg.c.account_name, sg.c.account_class, sg.c.normal_balance)
        .where(sg.c.id_kantor == kantor, sg.c.status_data == 1,
               or_(sg.c.header_status == 0, sg.c.header_status.is_(None)))
        .order_by(sg.c.account_no)
    )
    return [
        {
            "account_no": str(r._mapping.account_no or "").strip(),
            "account_name": r._mapping.account_name or "",
            "account_class": str(r._mapping.account_class or ""),
            "normal_balance": (r._mapping.normal_balance or "D").upper(),
        }
        for r in res
    ]


async def _leaf_info(session, kantor: str, account: str) -> dict:
    """Validate one account for posting: must be a live COA leaf.

    (setup_gl_master rows are UNIQUE on account_no within a kantor — io.py's
    COA guard relies on it — so limit(1) is deterministic, no reg_no needed.)
    """
    if not account:
        raise ApiLogicError("akun wajib diisi")
    sg = await get_table("setup_gl_master")
    row = (await session.execute(
        select(sg.c.account_no, sg.c.account_name, sg.c.normal_balance, sg.c.header_status)
        .where(sg.c.id_kantor == kantor, sg.c.account_no == account, sg.c.status_data == 1)
        .limit(1)
    )).first()
    if row is None:
        raise ApiLogicError(f"akun {account} tidak dikenal untuk kantor ini")
    if int(row.header_status or 0) == 1:
        raise ApiLogicError(f"akun {account} adalah akun induk (header), pakai akun rincian")
    return {
        "account_no": str(row.account_no or "").strip(),
        "account_name": row.account_name or "",
        "normal_balance": (row.normal_balance or "D").upper(),
    }


async def _leg_sums(session, kantor: str, lo, hi, extra_conds=()) -> tuple[dict, dict]:
    """Sum of active leg nominals per account inside [lo..hi] (both optional),
    returned as (debits keyed by acc_debit, credits keyed by acc_credit)."""
    mt = await get_table("master_transaksi")
    base = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1, *extra_conds]
    if lo is not None:
        base.append(mt.c.tanggal_transaksi >= lo)
    if hi is not None:
        base.append(mt.c.tanggal_transaksi <= hi)
    debits: dict[str, float] = {}
    credits: dict[str, float] = {}
    for col, sink in ((mt.c.acc_debit, debits), (mt.c.acc_credit, credits)):
        res = await session.execute(
            select(col, func.coalesce(func.sum(mt.c.nominal), 0))
            .where(*base, col.isnot(None), col != "")
            .group_by(col)
        )
        for acc, total in res.fetchall():
            key = str(acc).strip()
            sink[key] = sink.get(key, 0.0) + _money(total)
    return debits, credits


# --------------------------------------------------------------- trial balance

def _tb_rows(leaves: list[dict], awal_d: dict, awal_c: dict,
             per_d: dict, per_c: dict) -> list[dict]:
    rows = []
    for a in leaves:
        acc = a["account_no"]
        aw = (awal_d.get(acc, 0.0) or 0.0) - (awal_c.get(acc, 0.0) or 0.0)
        dr = per_d.get(acc, 0.0) or 0.0
        cr = per_c.get(acc, 0.0) or 0.0
        ak = aw + dr - cr
        if not aw and not dr and not cr:
            continue  # no trace at all in this window/scope
        rows.append({
            "account_no": acc,
            "account_name": a["account_name"],
            "awal_debit": round(aw, 2) if aw > 0 else 0.0,
            "awal_kredit": round(-aw, 2) if aw < 0 else 0.0,
            "debet": round(dr, 2),
            "kredit": round(cr, 2),
            "akhir_debit": round(ak, 2) if ak > 0 else 0.0,
            "akhir_kredit": round(-ak, 2) if ak < 0 else 0.0,
        })
    return rows


async def build_trial_balance(
    session: AsyncSession, kantor: str, cabang: str,
    lo: dt.date | None, hi: dt.date | None, journal: str = "",
) -> dict:
    """Pure report builder: same dict the JSON endpoint returns (the /export
    endpoint reuses it for the file — same shape as reports.py builders).
    `journal` (addition 2026-12-02) restricts every window to one journal."""
    leaves = await _coa_leaves(session, kantor)
    jconds = []
    if journal:
        mt = await get_table("master_transaksi")
        jconds = [mt.c.journal_code == journal]
    awal_d, awal_c = ({}, {}) if lo is None else await _leg_sums(session, kantor, None, lo - dt.timedelta(days=1), extra_conds=jconds)
    per_d, per_c = await _leg_sums(session, kantor, lo, hi, extra_conds=jconds)
    rows = _tb_rows(leaves, awal_d, awal_c, per_d, per_c)

    def total(key: str) -> float:
        return round(sum(r[key] for r in rows), 2)

    totals = {
        "awal_debit": total("awal_debit"), "awal_kredit": total("awal_kredit"),
        "debet": total("debet"), "kredit": total("kredit"),
        "akhir_debit": total("akhir_debit"), "akhir_kredit": total("akhir_kredit"),
    }
    # every active leg carries one debit AND one credit of the same nominal,
    # so each D/K pair is equal by construction — report it like the balance
    # sheet's `balanced` plug check (0.51 tolerance absorbs cent-rounding).
    balanced = (
        abs(totals["debet"] - totals["kredit"]) < 0.51
        and abs(totals["awal_debit"] - totals["awal_kredit"]) < 0.51
        and abs(totals["akhir_debit"] - totals["akhir_kredit"]) < 0.51
    )
    return {
        "meta": {
            "id_kantor": kantor, "company_name": await company_name(session, kantor),
            "from": lo.isoformat() if lo else None,
            "to": hi.isoformat() if hi else None,
            "journal": journal,
        },
        "rows": rows,
        "totals": {**totals, "balanced": balanced},
    }


@router.get("/reports/trial-balance")
async def trial_balance(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd inclusive (opsional)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd inclusive (opsional)"),
    journal: str = Query("", description="filter jurnal (setup_journal.journal_code); kosong = semua jurnal"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    lo = _parse_day(date_from, "from")
    hi = _parse_day(date_to, "to")
    if lo and hi and lo > hi:
        raise ApiLogicError("'from' must be <= 'to'")
    return await build_trial_balance(session, kantor, cabang, lo, hi,
                                     journal=journal.strip().upper())


TB_COLS = ["account_no", "account_name", "awal_debit", "awal_kredit",
           "debet", "kredit", "akhir_debit", "akhir_kredit"]


@router.get("/reports/trial-balance/export")
async def trial_balance_export(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd inclusive (opsional)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd inclusive (opsional)"),
    journal: str = Query("", description="filter jurnal; kosong = semua"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    lo = _parse_day(date_from, "from")
    hi = _parse_day(date_to, "to")
    if lo and hi and lo > hi:
        raise ApiLogicError("'from' must be <= 'to'")
    data = await build_trial_balance(session, kantor, cabang, lo, hi,
                                     journal=journal.strip().upper())
    wb = Workbook()
    _sheet(wb, "Neraca Saldo", TB_COLS, data["rows"])
    span = dt.date.today().isoformat() if not (lo or hi) else \
        f"{(lo or dt.date(1970, 1, 1)).isoformat()}_{(hi or dt.date.today()).isoformat()}"
    return _resp(wb, f"trial_balance_{span}.xlsx")


# ----------------------------------------------------------------- year closing

def _closing_cond(mt, year: int):
    """The year's own (active) closing legs — the guard for re-posting, and
    the exclusion that keeps the preview honest after a close."""
    return and_(mt.c.kode_transaksi == "JCL",
                mt.c.no_dokumen == f"JCL-{year}",
                mt.c.status_transaksi == 1)


async def _active_closing_legs(session, kantor: str, year: int) -> list:
    mt = await get_table("master_transaksi")
    return (await session.execute(
        select(mt.c.no_package).where(mt.c.id_kantor == kantor, _closing_cond(mt, year))
    )).fetchall()


async def _closing_gate(session, kantor: str) -> dict:
    """Port of the closing-verification check inside the legacy
    closing_verification(_unauthorize) SPs: year closing is REFUSED while
    department setup data is still un-authorized. The SP counted active rows
    scoped by id_kantor only (no cabang filter) — kept as-is. Only the two
    department tables are checked here; the legacy SP swept more modules
    (purchase returns etc.), those verifiers were never part of the remake's
    posting path.

    Returns {label: count} for offending tables; empty dict = gate clear.
    """
    gate = {}
    for table, label in (("department_budget", "Budget Department"),
                         ("department_opening_balance", "OB Department")):
        t = await get_table(table)
        n = await session.scalar(
            select(func.count()).select_from(t).where(
                t.c.id_kantor == kantor,
                t.c.status_data == 1,
                t.c.status_otorisasi == 0,
            )
        ) or 0
        if n:
            gate[label] = int(n)
    return gate


def _gate_message(gate: dict) -> str:
    return ("Tutup buku ditolak — masih ada data setup BELUM diotorisasi: "
            + ", ".join(f"{label} ({n} baris)" for label, n in gate.items())
            + ". Otorisasi dulu lewat menu Setup > Budget Department / "
              "OB Department (atau hapus barisnya).")


async def _pnl_nets(session, kantor: str, cabang: str, year: int) -> tuple[list[dict], dict, float]:
    """Net movement per P&L LEAF account (class 4/5/6) over Jan1..Dec31 of
    `year`, excluding the year's own active JCL closing legs.

    Returns (rows, nets, laba_rugi):
      nets    account_no -> signed net for the P&L side (revenue: credit-
              positive; expense: debit-positive) — the exact amount the
              closing journal moves to retained earnings;
      rows    preview rows; amount = |net|, saldo_kena = the side holding it;
      laba_rugi = sum of all nets (revenue minus cost/expense; negative = loss).
    """
    lo, hi = dt.date(year, 1, 1), dt.date(year, 12, 31)
    leaves = await _coa_leaves(session, kantor)
    mt = await get_table("master_transaksi")
    debits, credits = await _leg_sums(session, kantor, lo, hi,
                                      extra_conds=[~_closing_cond(mt, year)])
    rows, nets = [], {}
    laba_rugi = 0.0
    for a in leaves:
        if a["account_class"] not in PNL_CLASSES:
            continue
        acc = a["account_no"]
        signed_debit = (debits.get(acc, 0.0) or 0.0) - (credits.get(acc, 0.0) or 0.0)
        net = -signed_debit if a["account_class"] == "4" else signed_debit
        net = round(net, 2)
        if not net:
            continue
        nets[acc] = net
        laba_rugi += net
        rows.append({
            "account_no": acc,
            "name": a["account_name"],
            "kelas": a["account_class"],
            "saldo_kena": "KREDIT" if net > 0 else "DEBIT",
            "amount": abs(net),
        })
    return rows, nets, round(laba_rugi, 2)


async def _closing_plan(session, kantor: str, cabang: str, year: int,
                        retained: dict) -> tuple[list[tuple[str, str, float, str]], list[dict], float]:
    """post_pairs lines for the year: revenue pairs (debit revenue, credit
    retained) and expense pairs (debit retained, credit expense); contra-side
    outliers flip. Zero-net accounts are skipped. Also returns the preview
    rows + laba/rugi total so the post envelope can echo them."""
    rows, nets, laba_rugi = await _pnl_nets(session, kantor, cabang, year)
    lines: list[tuple[str, str, float, str]] = []
    for acc, net in nets.items():
        ket = f"Tutup buku {acc}"
        amount = abs(net)
        if net > 0:  # income side carries a credit balance -> debit it away
            lines.append((acc, retained["account_no"], amount, ket))
        else:        # cost/expense (or contra revenue) -> credit it away
            lines.append((retained["account_no"], acc, amount, ket))
    return lines, rows, laba_rugi


@router.get("/reports/closing/preview")
async def closing_preview(
    year: int = Query(..., ge=1970, le=9999, description="tahun buku yang akan ditutup"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    rows, _nets, laba_rugi = await _pnl_nets(session, kantor, cabang, year)
    legs = await _active_closing_legs(session, kantor, year)
    return {
        "meta": {
            "id_kantor": kantor, "company_name": await company_name(session, kantor), "year": year,
            "from": dt.date(year, 1, 1).isoformat(),
            "to": dt.date(year, 12, 31).isoformat(),
        },
        "rows": rows,
        "laba_rugi": laba_rugi,
        "guard": {
            "already_closed": bool(legs),
            "package": legs[0].no_package if legs else None,
            "no_dokumen": f"JCL-{year}",
            # empty dict = clear; {label: count} = post would be rejected
            "closing_gate": await _closing_gate(session, kantor),
        },
    }


@router.post("/reports/closing/post")
async def closing_post(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    year = _parse_year(body.get("year"))
    # akun Laba Ditahan: pilihan di form > akun default global
    # (Setup>Akun Default, retained_earning) > fallback demo 3102
    # (di dalam resolve()).
    jctx = await AccountCtx.load(session, kantor)
    retained_acc = str(body.get("retained_acc") or "").strip() or \
        jctx.resolve("retained_earning")

    if await _active_closing_legs(session, kantor, year):
        raise ApiLogicError(
            f"Tahun {year} sudah ditutup (jurnal JCL-{year}) — unpost dulu")

    gate = await _closing_gate(session, kantor)
    if gate:
        raise ApiLogicError(_gate_message(gate))

    retained = await _leaf_info(session, kantor, retained_acc)
    if retained["account_no"] == "":
        raise ApiLogicError("kode akun Laba Ditahan tidak valid")

    lines, rows, laba_rugi = await _closing_plan(session, kantor, cabang, year, retained)
    if not lines:
        raise ApiLogicError(f"Tahun {year} tidak punya mutasi Laba Rugi — tidak ada yang ditutup")

    today = dt.date.today()
    tgl = today if year == today.year else dt.date(year, 12, 31)
    pkg = await post_pairs(
        session, user, tgl=tgl, kode="JCL", no_dok=f"JCL-{year}", lines=lines,
        counter_ref="JCLN", prefix="JCL",
    )
    await commit_or_400(session)
    return envelope(
        message=(f"Tahun {year} ditutup: Laba/Rugi {laba_rugi:,.2f} "
                 f"dipindah ke {retained['account_no']} {retained['account_name']}"),
        id_register=pkg,
        rows=rows,  # the closed P&L lines, same shape as the preview
    )


@router.post("/reports/closing/unpost")
async def closing_unpost(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    _kantor, cabang = ctx(user)
    year = _parse_year(body.get("year"))
    n = await void_legs(session, user, kode="JCL", no_dok=f"JCL-{year}")
    if not n:
        raise ApiLogicError(f"Tidak ada jurnal penutup aktif JCL-{year} untuk dibatalkan")
    await commit_or_400(session)
    return envelope(message=f"{n} baris jurnal JCL-{year} dibatalkan",
                    id_register=f"JCL-{year}")
