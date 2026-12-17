"""Report endpoints on the SQLAlchemy session:
- dashboard for the logged-in user's kantor/cabang;
- GL transaction listing over the view_all_transaksi legacy view;
- Balance Sheet and Profit & Loss computed from the GL journal
  (master_transaksi) against the COA tree (setup_gl_master) — the Odoo-style
  reports the remake shows in /reports/*;
- /reports/*/export — the same reports rendered to PDF/XLSX server-side
  (be/app/reports_export.py) and downloaded as attachment files."""
import calendar
import datetime as dt
from dataclasses import dataclass
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import reports_export
from ..core.access import load_levels
from ..core.accounts import AccountCtx
from ..core.company import company_name
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.models import ItemOpeningBalance, RemakeUsers, view_all_transaksi
from ..core.security import get_current_user
from ..core.service import ApiLogicError

router = APIRouter()

# Dashboard tiles per RBAC module (core/access.py). A section renders only for
# modules the caller can read (level>=1; admin sees all). Tuples:
#   (table, label, href, extra conds on that table)
UNAPPROVED_DOCS: dict[str, list[tuple[str, str, str, tuple]]] = {
    "sales": [
        ("sales_quotation", "Sales Quotation", "/sales/quotations", ()),
        ("sales_order", "Sales Order", "/sales/orders", ()),
        ("delivery_order", "Delivery Order", "/sales/delivery-orders", ()),
        ("transaction_invoice", "Sales Invoice", "/sales/invoices", (("transaction_type", 1),)),
        ("sales_return", "Sales Return", "/sales/returns", ()),
    ],
    "purchase": [
        ("purchase_quotation", "Purchase Quotation", "/purchase/quotations", ()),
        ("purchase_order", "Purchase Order", "/purchase/orders", ()),
        ("receive_item", "Receive Item", "/purchase/receive-items", ()),
        ("transaction_invoice", "Purchase Invoice", "/purchase/invoices", (("transaction_type", 2),)),
        ("purchase_return", "Purchase Return", "/purchase/returns", ()),
    ],
    "inventory": [
        ("item_order", "Item Order", "/inventory/orders", ()),
        ("item_transfer", "Item Transfer", "/inventory/transfers", ()),
        ("item_adjustment", "Item Adjustment", "/inventory/adjustments", ()),
    ],
}


@router.get("/dashboard")
async def dashboard(user: dict = Depends(get_current_user), session: AsyncSession = Depends(get_session)):
    """Role-aware home dashboard: one section per RBAC module the caller can
    read (level>=1). Content mirrors what that module's pages actually manage
    (pending approvals, month turnover, outstanding balances) so every tile is
    actionable from the module itself. Not module-guarded in the middleware —
    the endpoint filters per caller instead; with no readable module the FE
    shows an access-request empty state."""
    kantor, cabang = user.get("id_kantor"), user.get("id_cabang")
    role = user.get("role")
    all_modules = ("masters", "sales", "purchase", "inventory", "assets",
                   "journal", "reports", "setup")
    levels: dict[str, int] = (
        dict.fromkeys(all_modules, 3) if role == "admin"
        else await load_levels(session, user.get("sub") or "")
    )
    today = dt.date.today()
    month_start = today.replace(day=1)

    async def count_of(t, *conds) -> int:
        # company-level: id_cabang is a writer tag, never a filter (sesi 25)
        where = [t.c.id_kantor == kantor]
        return await session.scalar(select(func.count()).select_from(t).where(*where, *conds)) or 0

    def stat(label, value, href="", money=False):
        return {"label": label, "value": round(float(value), 2) if money else int(value or 0),
                "href": href, "money": money}

    def scoped_docs(table, conds):
        return (table.c.id_kantor == kantor,
                table.c.status_data == 1, *conds)

    sections: list[dict] = []

    def add(module: str, title: str, stats: list[dict], table: dict | None = None):
        if levels.get(module, 0) < 1:
            return
        sec = {"module": module, "title": title, "level": levels.get(module, 0), "stats": stats}
        if table:
            sec["table"] = table
        sections.append(sec)

    # ---- Penjualan & Pembelian ------------------------------------------------
    ti = await get_table("transaction_invoice")
    inv_ok = (ti.c.status_otorisasi == 1, ti.c.status_data == 1)

    async def inv_sum(type_: int, expr, *extra) -> float:
        v = await session.scalar(
            select(func.coalesce(func.sum(expr), 0)).where(
                *scoped_docs(ti, (ti.c.transaction_type == type_, *inv_ok, *extra))
            )
        )
        return float(v or 0)

    async def month_turnover(type_: int) -> float:
        return await inv_sum(type_, ti.c.grand_total,
                             ti.c.transaction_invoice_date >= month_start,
                             ti.c.transaction_invoice_date <= today)

    async def unpaid_total(type_: int) -> tuple[float, int]:
        total = await inv_sum(type_, ti.c.grand_total - func.coalesce(ti.c.total_paid, 0))
        n = await session.scalar(
            select(func.count()).select_from(ti).where(
                *scoped_docs(ti, (ti.c.transaction_type == type_, *inv_ok,
                                  ti.c.grand_total - func.coalesce(ti.c.total_paid, 0) > 0))
            )
        ) or 0
        return round(total, 2), int(n)

    async def unapproved_tiles(module: str) -> list[dict]:
        tiles = []
        for tname, label, href, extra in UNAPPROVED_DOCS[module]:
            t = await get_table(tname)
            conds = [t.c.id_kantor == kantor,
                     t.c.status_otorisasi == 0, t.c.status_data == 1]
            for col, val in extra:
                conds.append(t.c[col] == val)
            n = await session.scalar(select(func.count()).select_from(t).where(*conds)) or 0
            tiles.append(stat(f"{label} belum diotorisasi", n, href))
        return tiles

    piutang_total, piutang_n = await unpaid_total(1)
    utang_total, utang_n = await unpaid_total(2)
    add("sales", "Penjualan", [
        stat("Penjualan bulan ini", await month_turnover(1), "/sales/invoices", money=True),
        stat(f"Piutang belum lunas ({piutang_n} invoice)", piutang_total, "/recon", money=True),
        *(await unapproved_tiles("sales")),
    ])
    add("purchase", "Pembelian", [
        stat("Pembelian bulan ini", await month_turnover(2), "/purchase/invoices", money=True),
        stat(f"Utang belum bayar ({utang_n} invoice)", utang_total, "/recon", money=True),
        *(await unapproved_tiles("purchase")),
    ])

    # ---- Inventory --------------------------------------------------------------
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
            ItemOpeningBalance.flag_data == 1,
        )
        .group_by(ItemOpeningBalance.id_item, ItemOpeningBalance.id_warehouse)
        .subquery()
    )
    stock_row = (
        await session.execute(
            select(
                func.coalesce(func.sum(ItemOpeningBalance.total), 0),
                func.count(func.distinct(latest.c.id_item)),
            ).select_from(ItemOpeningBalance).join(
                latest,
                (ItemOpeningBalance.id_item == latest.c.id_item)
                & (ItemOpeningBalance.id_warehouse == latest.c.id_warehouse)
                & (ItemOpeningBalance.tanggal == latest.c.max_tgl),
            ).where(
                ItemOpeningBalance.id_kantor == kantor,
                    ItemOpeningBalance.flag_data == 1,
            )
        )
    ).one()
    add("inventory", "Inventory", [
        stat("Nilai stok", stock_row[0], "/inventory/transfers", money=True),
        stat("Item punya kartu stok", stock_row[1], "/items"),
        *(await unapproved_tiles("inventory")),
    ])

    # ---- Jurnal & Pembayaran ----------------------------------------------------
    mt = await get_table("master_transaksi")
    journal_ok = (mt.c.id_kantor == kantor, mt.c.status_transaksi == 1)
    journal_month = stat("Jurnal dibuat bulan ini", await session.scalar(
        select(func.count(func.distinct(mt.c.no_package))).where(
            *journal_ok, mt.c.tanggal_transaksi >= month_start, mt.c.tanggal_transaksi <= today)
    ) or 0, "/journal")
    journal_turn = stat("Mutasi jurnal bulan ini", await session.scalar(
        select(func.coalesce(func.sum(mt.c.nominal), 0)).where(
            *journal_ok, mt.c.tanggal_transaksi >= month_start, mt.c.tanggal_transaksi <= today)
    ) or 0, "/journal", money=True)
    ap = await get_table("advance_payment")
    pending_pay = stat("Pembayaran belum diotorisasi", await count_of(
        ap, ap.c.status_otorisasi == 0, ap.c.status_data == 1), "/payments")
    recent = (await session.execute(
        select(
            mt.c.no_package,
            func.max(mt.c.tanggal_transaksi).label("tgl"),
            func.min(mt.c.kode_transaksi).label("kode"),
            func.min(mt.c.no_dokumen).label("no_dok"),
            func.min(mt.c.keterangan).label("ket"),
            func.sum(mt.c.nominal).label("nominal"),
        ).where(*journal_ok).group_by(mt.c.no_package)
        .order_by(func.max(mt.c.tanggal_transaksi).desc(), mt.c.no_package.desc()).limit(5)
    )).all()
    add("journal", "Jurnal & Pembayaran", [journal_month, journal_turn, pending_pay], table={
        "title": "Entri jurnal terbaru",
        "columns": ["tanggal", "no_dokumen", "kode_transaksi", "keterangan", "nominal"],
        "rows": [[r.tgl.isoformat() if r.tgl else "", r.no_dok or r.no_package, r.kode,
                  r.ket or "", float(r.nominal or 0)] for r in recent],
    })

    # ---- Aset Tetap ---------------------------------------------------------------
    fa = await get_table("fixed_assets")
    assets_ok = (fa.c.status_data == 1, fa.c.status_aktif == 1, fa.c.status_otorisasi == 1,
                 fa.c.asset_status.is_(None) | (fa.c.asset_status.notin_(("JUAL", "DISPOSED"))))
    asset_sums = (await session.execute(
        select(func.count(), func.coalesce(func.sum(fa.c.acquisition_value), 0),
               func.coalesce(func.sum(fa.c.book_value), 0)).where(
            fa.c.id_kantor == kantor, *assets_ok)
    )).one()
    add("assets", "Aset Tetap", [
        stat("Aset aktif terotorisasi", asset_sums[0], "/assets"),
        stat("Nilai perolehan", asset_sums[1], "/assets", money=True),
        stat("Nilai buku", asset_sums[2], "/assets", money=True),
        stat("Belum diotorisasi", await count_of(
            fa, fa.c.status_otorisasi == 0, fa.c.status_data == 1), "/assets"),
    ])

    # ---- Laporan Keuangan (angka == halaman Neraca/Laba Rugi) ---------------------
    accounts = await _coa_accounts(session, kantor)
    pnl_acc = [a.account_no for a in accounts if a.account_class in ("4", "5", "6")
               and not a.is_group]
    aset_acc = [a.account_no for a in accounts if a.account_class == "1" and not a.is_group]

    def pnl_between(signed_a: dict[str, float], signed_b: dict[str, float]) -> float:
        return round(-sum(signed_a.get(a, 0.0) - signed_b.get(a, 0.0) for a in pnl_acc), 2)

    signed_today = await _signed_balances(session, kantor, cabang, today)
    signed_eom_prev = await _signed_balances(session, kantor, cabang, month_start - dt.timedelta(days=1))
    add("reports", "Laporan Keuangan", [
        stat("Total aset s/d hari ini",
             round(sum(signed_today.get(a, 0.0) for a in aset_acc), 2), "/reports/balance-sheet", money=True),
        stat("Laba bulan ini", pnl_between(signed_today, signed_eom_prev), "/reports/profit-loss", money=True),
        stat("Laba berjalan (belum ditutup)", pnl_between(signed_today, {}), "/reports/balance-sheet", money=True),
    ])

    # ---- Master Data & Setup --------------------------------------------------------
    master_stats = []
    for tname, label, href in (
        ("item", "Item", "/items"),
        ("customer", "Customer", "/customers"),
        ("vendor", "Vendor", "/vendors"),
        ("bank_account", "Rekening bank", "/setup/bank-accounts"),
    ):
        t = await get_table(tname)
        master_stats.append(stat(f"{label} aktif", await count_of(t, t.c.status_data == 1), href))
    if role == "admin":
        users_n = await session.scalar(
            select(func.count()).select_from(RemakeUsers)
            .where(RemakeUsers.id_kantor == kantor)
        ) or 0
        master_stats.append(stat("Pengguna", users_n, "/setup/users"))
    add("masters", "Master Data", master_stats)

    sg_ = await get_table("setup_gl_master")
    coa_n = await session.scalar(
        select(func.count()).select_from(sg_)
        .where(sg_.c.id_kantor == kantor, sg_.c.status_data == 1)
    ) or 0
    setup_stats = []
    for tname, label, href in (
        ("setup_warehouse", "Gudang", "/setup/warehouses"),
        ("setup_department", "Departemen", "/setup/departments"),
    ):
        t = await get_table(tname)
        setup_stats.append(stat(label, await count_of(t, t.c.status_data == 1), href))
    setup_stats.append(stat("Akun COA", coa_n, "/setup/gl-accounts"))
    emp = await get_table("setup_employee")
    setup_stats.append(stat("Karyawan", await count_of(emp, emp.c.status_data == 1), "/setup/employees"))
    add("setup", "Setup / Referensi", setup_stats)

    return {
        "id_kantor": kantor,
        "id_cabang": cabang,
        "role": role,
        "levels": levels,
        "today": today.isoformat(),
        "sections": sections,
    }


MONTH_NAMES = ("Januari", "Februari", "Maret", "April", "Mei", "Juni",
               "Juli", "Agustus", "September", "Oktober", "November", "Desember")
MONTH_SHORT = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
               "Jul", "Agu", "Sep", "Okt", "Nov", "Des")


def _month_end(d: date) -> date:
    return d.replace(day=calendar.monthrange(d.year, d.month)[1])


def _month_label(d: date, short: bool = False) -> str:
    names = MONTH_SHORT if short else MONTH_NAMES
    return f"{names[d.month - 1]} {d.year}"


@router.get("/dashboard/overview")
async def dashboard_overview(
    months: int = Query(6, ge=3, le=12, description="jumlah bulan jendela arus kas"),
    bulan: str = Query("", description="YYYY-MM bulan anchor; kosong = bulan berjalan"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Dashboard visual ala referensi AIS Web (KPI + arus kas + periode +
    transaksi terbaru + persetujuan). Semua angka GL bersumber dari
    master_transaksi terhadap COA (sama dengan Neraca/Laba Rugi), jadi KPI
    tidak pernah beda dengan laporan. RBAC: widget GL hanya untuk pemegang
    modul journal/reports, kartu approval per modul, tombol tutup periode
    butuh setup level write — FE menyembunyikan yang tidak boleh dilihat."""
    kantor, cabang = user.get("id_kantor"), user.get("id_cabang")
    role = user.get("role")
    all_modules = ("masters", "sales", "purchase", "inventory", "assets",
                   "journal", "reports", "setup")
    levels: dict[str, int] = (
        dict.fromkeys(all_modules, 3) if role == "admin"
        else await load_levels(session, user.get("sub") or "")
    )
    today = dt.date.today()
    if bulan:
        try:
            y, m = (int(x) for x in bulan.split("-"))
            anchor_month = date(y, m, 1)
        except (ValueError, TypeError):
            raise HTTPException(status_code=422, detail=f"invalid bulan: {bulan!r} (use YYYY-MM)")
        anchor_month = min(anchor_month, today.replace(day=1))
    else:
        anchor_month = today.replace(day=1)
    anchor = min(today, _month_end(anchor_month))
    prev_eom = anchor_month - dt.timedelta(days=1)
    prev2_eom = prev_eom.replace(day=1) - dt.timedelta(days=1)

    # ---- himpunan akun (kas/bank, piutang, hutang, pendapatan) ---------------
    accounts = await _coa_accounts(session, kantor)
    leaves = {a.account_no: a for a in accounts if not a.is_group}

    def safe_resolve(ctx: AccountCtx, key: str, side: str) -> str:
        try:
            return ctx.resolve(key, journal_side=side)
        except ApiLogicError:
            return ""  # setup salah konfigurasi: dashboard tetap hidup

    ctx_sales = await AccountCtx.load(session, kantor, "PENJUALAN")
    ctx_purchase = await AccountCtx.load(session, kantor, "PEMBELIAN")
    ctx_pay = await AccountCtx.load(session, kantor, "PEMBAYARAN")
    ar = {safe_resolve(ctx_sales, "receivable", "debit")} - {""}
    ap = {safe_resolve(ctx_purchase, "payable", "credit")} - {""}
    cash = {ctx_pay.journal_debit, ctx_pay.journal_credit} - {""}
    sg = await get_table("setup_gl_master")
    cash |= {str(r[0]).strip() for r in await session.execute(
        select(sg.c.account_no).where(
            sg.c.id_kantor == kantor, sg.c.status_data == 1,
            sg.c.account_flag.in_(("02", "03")))  # Cash / Bank Account legacy
    )}
    ba = await get_table("bank_account")
    cash |= {str(r[0]).strip() for r in await session.execute(
        select(ba.c.gl_induk).where(
            ba.c.id_kantor == kantor, ba.c.status_data == 1, ba.c.gl_induk.isnot(None))
    )}
    cash |= {"1101", "1102"}  # fallback demo COA (core/accounts.py tier 4)
    cash &= set(leaves)
    ar &= set(leaves)
    ap &= set(leaves)
    revenue = [no for no, a in leaves.items() if a.account_class == "4"]

    def own(signed: dict[str, float], no: str) -> float:
        s = signed.get(no, 0.0)
        return s if leaves[no].account_class in DEBIT_NORMAL_CLASSES else -s

    signed_a = await _signed_balances(session, kantor, cabang, anchor)
    signed_p = await _signed_balances(session, kantor, cabang, prev_eom)
    signed_p2 = await _signed_balances(session, kantor, cabang, prev2_eom)

    def bal(signed: dict[str, float], nos) -> float:
        return round(sum(own(signed, n) for n in nos), 2)

    def income(signed_hi: dict[str, float], signed_lo: dict[str, float]) -> float:
        return round(-sum(signed_hi.get(n, 0.0) - signed_lo.get(n, 0.0) for n in revenue), 2)

    show_gl = max(levels.get("journal", 0), levels.get("reports", 0)) >= 1
    kpis = []
    if show_gl:
        kpis = [
            {"key": "kas_bank", "label": "Kas & Bank", "href": "/cashbook",
             "value": bal(signed_a, cash), "prev": bal(signed_p, cash)},
            {"key": "piutang", "label": "Piutang Usaha", "href": "/recon",
             "value": bal(signed_a, ar), "prev": bal(signed_p, ar)},
            {"key": "hutang", "label": "Hutang Usaha", "href": "/recon",
             "value": bal(signed_a, ap), "prev": bal(signed_p, ap)},
            {"key": "pendapatan", "label": "Pendapatan Bulan Ini", "href": "/reports/profit-loss",
             "value": income(signed_a, signed_p), "prev": income(signed_p, signed_p2)},
        ]

    # ---- arus kas N bulan (masuk/keluar per bulan + saldo akhir berjalan) ---
    cashflow: list[dict] = []
    if show_gl:
        first = anchor_month
        for _ in range(months - 1):
            first = (first - dt.timedelta(days=1)).replace(day=1)
        opening = bal(await _signed_balances(
            session, kantor, cabang, first - dt.timedelta(days=1)), cash)
        mt = await get_table("master_transaksi")
        mcol = func.date_trunc("month", mt.c.tanggal_transaksi)
        in_cash = mt.c.acc_debit.in_(cash or {""})
        out_cash = mt.c.acc_credit.in_(cash or {""})
        flows = {
            r.m.date(): (float(r.masuk or 0), float(r.keluar or 0))
            for r in (await session.execute(
                select(
                    mcol.label("m"),
                    func.coalesce(func.sum(case((in_cash, mt.c.nominal), else_=0)), 0).label("masuk"),
                    func.coalesce(func.sum(case((out_cash, mt.c.nominal), else_=0)), 0).label("keluar"),
                ).where(
                    mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
                    mt.c.tanggal_transaksi >= first, mt.c.tanggal_transaksi <= anchor,
                ).group_by(mcol)
            )).all()
        }
        running = opening
        cur = first
        while cur <= anchor_month:
            masuk, keluar = flows.get(cur, (0.0, 0.0))
            running += masuk - keluar
            cashflow.append({
                "bulan": cur.isoformat()[:7], "label": _month_label(cur, short=True),
                "masuk": round(masuk, 2), "keluar": round(keluar, 2),
                "saldo": round(running, 2),
            })
            cur = _month_end(cur) + dt.timedelta(days=1)

    # ---- transaksi terbaru (5 paket jurnal terakhir s/d anchor) -------------
    recent: list[dict] = []
    if show_gl:
        mt = await get_table("master_transaksi")
        pk = (await session.execute(
            select(mt.c.no_package, func.max(mt.c.tanggal_transaksi).label("tgl"))
            .where(mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
                   mt.c.tanggal_transaksi <= anchor)
            .group_by(mt.c.no_package)
            .order_by(func.max(mt.c.tanggal_transaksi).desc(), mt.c.no_package.desc())
            .limit(5)
        )).all()
        if pk:
            legs = (await session.execute(
                select(mt.c.no_package, mt.c.tanggal_transaksi, mt.c.no_dokumen,
                       mt.c.keterangan, mt.c.acc_debit, mt.c.acc_credit, mt.c.nominal)
                .where(mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
                       mt.c.no_package.in_([p.no_package for p in pk]))
            )).all()
            by_pkg: dict[str, list] = {}
            for r in legs:
                by_pkg.setdefault(r.no_package, []).append(r)
            for p in pk:
                ls = by_pkg.get(p.no_package, [])
                if not ls:
                    continue
                # kaki perwakilan: sisi non-kas dulu (D lalu K), kalau jurnal
                # kas-ke-kas (transfer) ambil sisi keluar — sama seperti daftar
                # transaksi referensi yang menampilkan akun "lawan" dokumen.
                pick = (
                    next((r for r in ls if r.acc_debit and r.acc_debit not in cash), None)
                    or next((r for r in ls if r.acc_credit and r.acc_credit not in cash), None)
                    or next((r for r in ls if r.acc_credit), None)
                    or ls[0]
                )
                is_debit = bool(pick.acc_debit)
                acc = pick.acc_debit if is_debit else pick.acc_credit
                recent.append({
                    "tanggal": p.tgl.isoformat() if p.tgl else "",
                    "no_dokumen": pick.no_dokumen or p.no_package,
                    "no_package": p.no_package,
                    "keterangan": pick.keterangan or "",
                    "akun": leaves[acc].account_name if acc in leaves else (acc or ""),
                    "debit": round(float(pick.nominal or 0), 2) if is_debit else 0.0,
                    "kredit": 0.0 if is_debit else round(float(pick.nominal or 0), 2),
                    "status": "Posted",
                })

    # ---- persetujuan & tugas -------------------------------------------------
    async def pending(tname: str, *extra) -> int:
        t = await get_table(tname)
        return int(await session.scalar(
            select(func.count()).select_from(t).where(
                t.c.id_kantor == kantor, t.c.status_otorisasi == 0,
                t.c.status_data == 1, *extra)
        ) or 0)

    approvals: list[dict] = []

    def approval(key, label, count, href, tone, primary=True, sub=None):
        approvals.append({
            "key": key, "label": label, "count": count, "href": href, "tone": tone,
            "primary": primary, "sub": sub if sub is not None else f"{count} transaksi",
        })

    if levels.get("journal", 0) >= 1:
        approval("payments", "Pembayaran menunggu otorisasi",
                 await pending("advance_payment"), "/payments", "amber")
    if levels.get("purchase", 0) >= 1:
        ti = await get_table("transaction_invoice")
        approval("purchase_invoice", "Purchase Invoice menunggu persetujuan",
                 await pending("transaction_invoice", ti.c.transaction_type == 2),
                 "/purchase/invoices", "blue")
    if levels.get("sales", 0) >= 1:
        ti = await get_table("transaction_invoice")
        approval("sales_invoice", "Sales Invoice menunggu persetujuan",
                 await pending("transaction_invoice", ti.c.transaction_type == 1),
                 "/sales/invoices", "green")
    for module in ("sales", "purchase", "inventory"):
        if levels.get(module, 0) < 1:
            continue
        for tname, label, href, extra in UNAPPROVED_DOCS[module]:
            if tname == "transaction_invoice":
                continue  # sudah jadi baris primary di atas
            t = await get_table(tname)
            conds = [t.c[col] == val for col, val in extra]
            approval(f"{module}:{tname}", f"{label} menunggu persetujuan",
                     await pending(tname, *conds), href, "slate", primary=False)
    if levels.get("journal", 0) >= 1:
        approval("recon", "Rekonsiliasi Piutang/Utang belum dilakukan", None, "/recon",
                 "slate", sub=f"Periode {_month_label(anchor_month)}")

    # ---- periode akuntansi terbuka ------------------------------------------
    sd = await get_table("system_date")
    prow = (await session.execute(
        select(sd).where(sd.c.id_kantor == kantor, sd.c.id_date == "EOM")
    )).first()
    period = None
    if prow is not None and prow._mapping.date_01 and prow._mapping.date_02:
        lo, hi = prow._mapping.date_01, prow._mapping.date_02
        period = {"date_01": lo.isoformat(), "date_02": hi.isoformat(),
                  "label": _month_label(lo), "open": True}

    return {
        "id_kantor": kantor,
        "role": role,
        "levels": levels,
        "today": today.isoformat(),
        "anchor": anchor.isoformat(),
        "bulan": anchor_month.isoformat()[:7],
        "company": await company_name(session, kantor),
        "show_gl": show_gl,
        "show_period": max(levels.get("setup", 0), levels.get("journal", 0)) >= 1,
        "can_close": levels.get("setup", 0) >= 2,
        "kpis": kpis,
        "cashflow": cashflow,
        "recent": recent,
        "approvals": approvals,
        "period": period,
    }


@router.get("/reports/general-ledger")
async def general_ledger(
    account: str = Query(..., description="kode COA leaf (mis. 1101)"),
    date_from: str = Query("", alias="from", description="yyyy-mm-dd (default: awal bulan `to`)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default: hari ini)"),
    journal: str = Query("", description="filter journal_code; kosong = semua"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """General Ledger per akun ala referensi AIS Web (sesi 33): saldo awal
    sebelum window + baris mutasi berurut tanggal dengan saldo berjalan +
    total debit/kredit + saldo akhir. Sisi tampilan mengikuti normal_balance
    akun (konvensi /cashbook): akun normal-kredit menampilkan saldo positif
    di sisi kredit. Sumber sama dengan laporan lain: master_transaksi aktif."""
    kantor, cabang = user.get("id_kantor"), user.get("id_cabang")
    no = str(account or "").strip()
    accounts = await _coa_accounts(session, kantor)
    acc = next((a for a in accounts if a.account_no == no), None)
    if acc is None:
        raise HTTPException(status_code=404, detail=f"akun {no} tidak dikenal untuk kantor ini")
    if acc.is_group:
        raise HTTPException(status_code=400, detail=f"akun {no} adalah akun induk (header), pilih akun rincian")
    try:
        hi = dt.date.fromisoformat(date_to) if date_to else dt.date.today()
        lo = dt.date.fromisoformat(date_from) if date_from else hi.replace(day=1)
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid from/to (use yyyy-mm-dd)")
    if lo > hi:
        raise HTTPException(status_code=400, detail="'from' must be <= 'to'")

    mt = await get_table("master_transaksi")
    active = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1]
    if journal:
        active.append(mt.c.journal_code == journal)
    hits = or_(mt.c.acc_debit == no, mt.c.acc_credit == no)

    async def sum_before(col) -> float:
        return float(await session.scalar(
            select(func.coalesce(func.sum(mt.c.nominal), 0))
            .where(*active, col == no, mt.c.tanggal_transaksi < lo)
        ) or 0)

    awal_signed = await sum_before(mt.c.acc_debit) - await sum_before(mt.c.acc_credit)
    sign = 1 if acc.normal_balance != "C" else -1

    res = await session.execute(
        select(mt.c.tanggal_transaksi, mt.c.reg_no, mt.c.no_dokumen, mt.c.no_package,
               mt.c.kode_transaksi, mt.c.keterangan, mt.c.acc_debit, mt.c.nominal,
               mt.c.journal_code)
        .where(*active, hits, mt.c.tanggal_transaksi >= lo, mt.c.tanggal_transaksi <= hi)
        .order_by(mt.c.tanggal_transaksi, mt.c.reg_no)
    )
    rows, running = [], awal_signed
    total_debit = total_kredit = 0.0
    for r in res.fetchall():
        m = r._mapping
        amt = float(m.nominal or 0)
        is_debit = str(m.acc_debit or "").strip() == no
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
            "saldo": round(running * sign, 2),
            "journal_code": m.journal_code or "",
        })
    sg = await get_table("setup_gl_master")
    deskripsi = await session.scalar(
        select(sg.c.deskripsi).where(sg.c.id_kantor == kantor, sg.c.account_no == no)
    ) or ""
    return {
        "meta": {
            "id_kantor": kantor,
            "company_name": await company_name(session, kantor),
            "account_no": no,
            "account_name": acc.account_name,
            "deskripsi": deskripsi,
            "normal": acc.normal_balance,
            "from": lo.isoformat(),
            "to": hi.isoformat(),
        },
        "saldo_awal": round(awal_signed * sign, 2),
        "saldo_awal_signed": round(awal_signed, 2),
        "rows": rows,
        "totals": {
            "debit": round(total_debit, 2),
            "kredit": round(total_kredit, 2),
            "saldo_akhir": round(running * sign, 2),
            "count": len(rows),
        },
    }


@router.get("/reports/general-ledger/export")
async def general_ledger_export(
    fmt: str = Query("xlsx", description="xlsx | pdf"),
    account: str = Query(...),
    date_from: str = Query("", alias="from"),
    date_to: str = Query("", alias="to"),
    journal: str = Query(""),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    data = await general_ledger(account, date_from, date_to, journal, user, session)
    if fmt not in ("xlsx", "pdf"):
        raise HTTPException(status_code=422, detail=f"unknown format: {fmt!r}")
    content = (reports_export.general_ledger_xlsx(data) if fmt == "xlsx"
               else reports_export.general_ledger_pdf(data))
    mime = ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            if fmt == "xlsx" else "application/pdf")
    fname = f"general_ledger_{data['meta']['account_no']}_{data['meta']['to']}.{fmt}"
    return Response(content=content, media_type=mime,
                    headers={"Content-Disposition": f'attachment; filename="{fname}"'})


@router.get("/transactions")
async def transactions(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd inclusive"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd inclusive"),
    type: str = Query("", description="kode_transaksi exact match"),
    q: str = Query("", description="ILIKE no_dokumen / keterangan / akun / no_package"),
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
        .where(view_all_transaksi.c.id_kantor == user.get("id_kantor"))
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
    if q := q.strip():
        like = f"%{q}%"
        stmt = stmt.where(or_(
            view_all_transaksi.c.no_dokumen.ilike(like),
            view_all_transaksi.c.keterangan.ilike(like),
            view_all_transaksi.c.account_name.ilike(like),
        ))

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
    # GL-style columns (adjustment 2026-11-21): raw movement inside the
    # inquiry window (1 Jan s.d. tanggal) — Saldo stays the cumulative balance.
    own_dr: float = 0.0
    own_cr: float = 0.0
    total_dr: float = 0.0
    total_cr: float = 0.0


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


async def _signed_balances(session, kantor: str, cabang: str, upto: dt.date,
                           journal: str = "") -> dict[str, float]:
    """Balance (on the account's normal side) of every account for journal rows
    dated <= `upto`. Debits hit acc_debit, credits hit acc_credit.
    `journal` (Odoo-style filter, 2026-12-02) restricts to one journal code;
    empty = all journals."""
    mt = await get_table("master_transaksi")
    base = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
            mt.c.tanggal_transaksi <= upto]
    if journal:
        base.append(mt.c.journal_code == journal)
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


DEBIT_NORMAL_CLASSES = ("1", "5", "6")


def _apply_balances(accounts: list[_Account], signed: dict[str, float],
                    movement: tuple[dict[str, float], dict[str, float]] | None = None) -> None:
    """signed = cumulative debit-minus-credit per account (Saldo column);
    movement = (debits, credits) inside the inquiry window (Debit/Kredit cols)."""
    # report sign follows the ACCOUNT CLASS (Odoo behaviour), not the row's
    # normal_balance flag — so contra accounts (e.g. Accumulated Depreciation,
    # class 1 but credit-normal) display negative inside their section.
    by_no = {a.account_no: a for a in accounts}
    dr, cr = movement or ({}, {})
    for a in accounts:
        s = signed.get(a.account_no, 0.0)
        a.own = s if a.account_class in DEBIT_NORMAL_CLASSES else -s
        a.total = a.own
        a.own_dr = float(dr.get(a.account_no, 0.0) or 0.0)
        a.own_cr = float(cr.get(a.account_no, 0.0) or 0.0)
        a.total_dr, a.total_cr = a.own_dr, a.own_cr
    # rollup parents = own postings + sum(children) (deepest children first)
    for a in sorted(accounts, key=lambda a: -a.level):
        p = by_no.get(a.parent)
        if p is not None:
            p.total += a.total
            p.total_dr += a.total_dr
            p.total_cr += a.total_cr


def _section_rows(accounts: list[_Account], classes: tuple[str, ...]) -> list[dict]:
    # keep a row when IT or its subtree has a balance OR a window movement
    # (an account can be fully flat at 31 Nov yet have moved YTD — the GL
    # drill-down must be reachable from it, like the Odoo GL list view)
    by_no = {a.account_no: a for a in accounts}
    keep: set[str] = set()
    for a in sorted(accounts, key=lambda a: -a.level):
        if a.account_class not in classes:
            continue
        if (abs(a.total) > 0.005 or abs(a.total_dr) > 0.005 or abs(a.total_cr) > 0.005
                or any(b.parent == a.account_no and b.account_no in keep for b in accounts
                       if b.account_class in classes)):
            keep.add(a.account_no)
    rows: list[dict] = []
    for a in accounts:
        if a.account_class not in classes or a.account_no not in keep:
            continue
        rows.append({
            "account_no": a.account_no,
            "account_name": a.account_name,
            "level": a.level,
            "is_group": a.is_group,
            "debit": round(a.total_dr, 2),
            "credit": round(a.total_cr, 2),
            "balance": round(a.total, 2),
        })
    return rows


async def _window_movement(session, kantor: str, cabang: str, lo: dt.date,
                           hi: dt.date, journal: str = "") -> tuple[dict[str, float], dict[str, float]]:
    """Raw debit / credit totals per account for journal rows dated inside
    [lo, hi] — the Debit/Kredit columns of the GL-style reports."""
    mt = await get_table("master_transaksi")
    base = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
            mt.c.tanggal_transaksi >= lo, mt.c.tanggal_transaksi <= hi]
    if journal:
        base.append(mt.c.journal_code == journal)
    debits = {
        str(acc): float(v or 0)
        for acc, v in (await session.execute(
            select(mt.c.acc_debit, func.coalesce(func.sum(mt.c.nominal), 0))
            .where(*base, mt.c.acc_debit.isnot(None)).group_by(mt.c.acc_debit)
        )).all()
    }
    credits = {
        str(acc): float(v or 0)
        for acc, v in (await session.execute(
            select(mt.c.acc_credit, func.coalesce(func.sum(mt.c.nominal), 0))
            .where(*base, mt.c.acc_credit.isnot(None)).group_by(mt.c.acc_credit)
        )).all()
    }
    return debits, credits




async def build_balance_sheet(session: AsyncSession, kantor: str, cabang: str,
                              anchor: dt.date, journal: str = "") -> dict:
    """GL-style neraca (adjustment 2026-11-21): the inquiry is one date —
    data is taken from 1 Jan of the anchor year s.d. the anchor (Debit/Kredit
    movement columns), while the Saldo column keeps the CUMULATIVE balance up
    to the anchor (opening balances from OB journals dated before Jan 1 stay
    in Saldo, otherwise the sheet wouldn't balance — the drill-down lines
    endpoint shows that opening as the first line of every account).
    Same dict the JSON endpoint + /export files use."""
    accounts = await _coa_accounts(session, kantor)
    lo = dt.date(anchor.year, 1, 1)
    signed_now = await _signed_balances(session, kantor, cabang, anchor, journal=journal)
    movement = await _window_movement(session, kantor, cabang, lo, anchor, journal=journal)

    def pnl_between(signed_a: dict[str, float]) -> float:
        """Net P&L (revenue - cost - expense) up to a debit-minus-credit
        snapshot: every class 4/5/6 account contributes -(debit-credit)."""
        total = 0.0
        for a in accounts:
            if a.account_class not in ("4", "5", "6"):
                continue
            total += -signed_a.get(a.account_no, 0.0)
        return round(total, 2)

    # cumulative unclosed P&L (the remake has no closing module, so retained
    # earnings never absorb it — same plug Odoo shows as "Unallocated Earnings")
    pnl_now = pnl_between(signed_now)

    _apply_balances(accounts, signed_now, movement)

    sections = []
    for label, classes in (
        ("ASET", ("1",)),
        ("KEWAJIBAN", ("2",)),
        ("MODAL", ("3",)),
    ):
        rows = _section_rows(accounts, classes)
        top = round(sum(r["balance"] for r in rows if r["level"] == 0), 2)
        tdr = round(sum(r["debit"] for r in rows if r["level"] == 0), 2)
        tcr = round(sum(r["credit"] for r in rows if r["level"] == 0), 2)
        if label == "MODAL":
            # Odoo-style plug: current-year earnings not yet closed to retained
            rows.append({
                "account_no": "0000", "account_name": "Laba Tahun Berjalan (belum ditutup)",
                "level": 0, "is_group": False,
                "debit": None, "credit": None,  # plug row — no own postings
                "balance": pnl_now,
            })
            top = round(top + pnl_now, 2)
        sections.append({
            "label": label,
            "rows": rows,
            "total": top,
            "total_debit": tdr,
            "total_credit": tcr,
        })

    equity_liab = sections[1]["total"] + sections[2]["total"]
    return {
        "meta": {
            "id_kantor": kantor,
            "company_name": await company_name(session, kantor),
            "as_of": anchor.isoformat(),
            "window_from": lo.isoformat(),
            "journal": journal,
        },
        "sections": sections,
        "totals": {
            "total_aset": round(sections[0]["total"], 2),
            "total_kewajiban_modal": round(equity_liab, 2),
            "balanced": abs(sections[0]["total"] - equity_liab) < 0.51,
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


async def _anchor_or_today(raw: str, param: str) -> dt.date:
    try:
        return dt.date.fromisoformat(raw) if raw else dt.date.today()
    except ValueError:
        raise HTTPException(status_code=422, detail=f"invalid {param} (use yyyy-mm-dd)")


@router.get("/balance-sheet")
async def balance_sheet(
    as_of: str = Query("", description="yyyy-mm-dd (default today) — inquiry tunggal: data 1 Jan s.d. tanggal ini"),
    journal: str = Query("", description="filter jurnal (setup_journal.journal_code); kosong = semua jurnal"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    anchor = await _anchor_or_today(as_of, "as_of")
    return await build_balance_sheet(session, user.get("id_kantor"), user.get("id_cabang"),
                                     anchor, journal=journal.strip().upper())


@router.get("/balance-sheet/export")
async def balance_sheet_export(
    as_of: str = Query("", description="yyyy-mm-dd (default today)"),
    journal: str = Query("", description="filter jurnal; kosong = semua"),
    format: str = Query(..., description="pdf | xlsx (alias: excel)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    anchor = await _anchor_or_today(as_of, "as_of")
    ext, media_type, kind = _resolve_format(format)

    data = await build_balance_sheet(session, user.get("id_kantor"), user.get("id_cabang"),
                                     anchor, journal=journal.strip().upper())
    content = reports_export.render_report("balance_sheet", data, kind)
    fname = f"neraca_{data['meta']['as_of']}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


# ------------------------------------------------------------------ drill-down
# Buku-besar per akun: baris jurnal akun tsb DALAM WINDOW inquiry (1 Jan s.d.
# tanggal), dengan saldo berjalan yang SUDAH memperhitungkan saldo opening
# sebelum window (baris "Saldo awal periode") — persis cara Odoo menampilkan
# GL, dan membuat Saldo baris akun = saldo baris terakhir + tak ada jejak
# tersembunyi. Ditempatkan di kedua prefix (balance-sheet / profit-loss) supaya
# guard RBAC per-first-segment (core/access.py) ikut memetakan ke modul reports.

async def _account_lines(session, kantor: str, cabang: str, account_no: str,
                         hi: dt.date, journal: str = "") -> dict:
    accounts = await _coa_accounts(session, kantor)
    acct = {a.account_no: a for a in accounts}.get((account_no or "").strip())
    if acct is None:
        raise HTTPException(status_code=404, detail="akun tidak dikenal untuk kantor ini")
    account = acct.account_no
    lo = dt.date(hi.year, 1, 1)
    opening_signed = (await _signed_balances(session, kantor, cabang,
                                             lo - dt.timedelta(days=1),
                                             journal=journal)).get(account, 0.0)
    mt = await get_table("master_transaksi")
    conds = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
             mt.c.tanggal_transaksi >= lo, mt.c.tanggal_transaksi <= hi,
             or_(mt.c.acc_debit == account, mt.c.acc_credit == account)]
    if journal:
        conds.append(mt.c.journal_code == journal)
    legs = (await session.execute(
        select(mt).where(*conds).order_by(mt.c.tanggal_transaksi, mt.c.reg_no, mt.c.no_package)
    )).all()

    # best-effort partner: jurnal dokumen menaruh no_dokumen = id dokumen asal;
    # invoice & pembayaran menyimpan id partner di kolom yang sama.
    docs = {str(r._mapping.no_dokumen or "").strip() for r in legs}
    docs.discard("")
    partners: dict[str, str] = {}
    if docs:
        ti = await get_table("transaction_invoice")
        inv: dict[str, tuple[int, str]] = {
            str(r.id_transaction_invoice): (int(r.transaction_type or 0),
                                            str(r.id_customer_and_vendor or ""))
            for r in (await session.execute(
                select(ti.c.id_transaction_invoice, ti.c.transaction_type,
                       ti.c.id_customer_and_vendor)
                .where(ti.c.id_transaction_invoice.in_(docs))))
        }
        ap = await get_table("advance_payment")
        for r in (await session.execute(
                select(ap.c.id_advance_payment, ap.c.id_customer_and_vendor)
                .where(ap.c.id_advance_payment.in_(docs)))):
            inv.setdefault(str(r.id_advance_payment), (0, str(r.id_customer_and_vendor or "")))
        pids = {p for _, p in inv.values() if p}
        cust_map: dict[str, str] = {}
        vend_map: dict[str, str] = {}
        if pids:
            cu = await get_table("customer")
            for r in (await session.execute(
                    select(cu.c.id_customer, cu.c.nama_customer).where(cu.c.id_customer.in_(pids)))):
                cust_map[str(r.id_customer)] = str(r.nama_customer or "")
            vd = await get_table("vendor")
            for r in (await session.execute(
                    select(vd.c.id_vendor, vd.c.nama_vendor).where(vd.c.id_vendor.in_(pids)))):
                vend_map[str(r.id_vendor)] = str(r.nama_vendor or "")
        # customer & vendor share the same 5-char id space — resolve per the
        # invoice's own transaction_type, payment (type 0) falls back to either
        for dok, (t, pid) in inv.items():
            if not pid:
                continue
            name = vend_map.get(pid) if t == 2 else cust_map.get(pid)
            partners[dok] = name or cust_map.get(pid) or vend_map.get(pid) or ""

    debit_normal = acct.account_class in DEBIT_NORMAL_CLASSES
    disp = lambda s: round(s if debit_normal else -s, 2)
    running = opening_signed
    rows = []
    for r in legs:
        m = r._mapping
        debit = float(m.nominal or 0) if str(m.acc_debit or "") == account else 0.0
        credit = float(m.nominal or 0) if str(m.acc_credit or "") == account else 0.0
        running += debit - credit
        rows.append({
            "tanggal_transaksi": m.tanggal_transaksi.isoformat() if m.tanggal_transaksi else "",
            "kode_transaksi": str(m.kode_transaksi or ""),
            "no_dokumen": str(m.no_dokumen or ""),
            "keterangan": str(m.keterangan or ""),
            "partner": partners.get(str(m.no_dokumen or "").strip(), ""),
            "currency": "IDR",  # jurnal single-currency (sama seperti app lama)
            "debit": round(debit, 2),
            "credit": round(credit, 2),
            "balance": disp(running),
        })
    return {
        "account_no": account,
        "account_name": acct.account_name,
        "window_from": lo.isoformat(),
        "window_to": hi.isoformat(),
        "opening": disp(opening_signed),
        "rows": rows,
    }


@router.get("/balance-sheet/lines")
async def balance_sheet_lines(
    account_no: str = Query(...),
    as_of: str = Query("", description="yyyy-mm-dd (default today)"),
    journal: str = Query("", description="filter jurnal; kosong = semua"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    hi = await _anchor_or_today(as_of, "as_of")
    return await _account_lines(session, user.get("id_kantor"), user.get("id_cabang"),
                                account_no, hi, journal=journal.strip().upper())


async def build_profit_loss(session: AsyncSession, kantor: str, cabang: str,
                            hi: dt.date, journal: str = "") -> dict:
    """Laba rugi akumulasi tahun berjalan (adjustment 2026-11-21): inquiry
    tunggal — window selalu 1 Jan s.d. tanggal yang dipilih. Sama seperti
    neraca, baris akun menampilkan Debit/Kredit (mutasi window) + Saldo
    (net-nya), dan bisa di-expand ke baris jurnal ala buku besar."""
    accounts = await _coa_accounts(session, kantor)
    lo = dt.date(hi.year, 1, 1)
    dr, cr = await _window_movement(session, kantor, cabang, lo, hi, journal=journal)
    signed_net = {k: dr.get(k, 0.0) - cr.get(k, 0.0) for k in set(dr) | set(cr)}

    def section(classes: tuple[str, ...]) -> tuple[list[dict], float, float, float]:
        _apply_balances(accounts, signed_net, (dr, cr))
        rows = _section_rows(accounts, classes)
        return (rows,
                round(sum(r["balance"] for r in rows if r["level"] == 0), 2),
                round(sum(r["debit"] for r in rows if r["level"] == 0), 2),
                round(sum(r["credit"] for r in rows if r["level"] == 0), 2))

    rev_rows, rev_total, rev_dr, rev_cr = section(("4",))
    hpp_rows, hpp_total, hpp_dr, hpp_cr = section(("5",))
    opex_rows, opex_total, opex_dr, opex_cr = section(("6",))

    return {
        "meta": {
            "id_kantor": kantor,
            "company_name": await company_name(session, kantor),
            "from": lo.isoformat(), "to": hi.isoformat(),
            "window_from": lo.isoformat(),
            "journal": journal,
        },
        "sections": [
            {"label": "PENDAPATAN", "rows": rev_rows, "total": rev_total,
             "total_debit": rev_dr, "total_credit": rev_cr},
            {"label": "HARGA POKOK PENJUALAN", "rows": hpp_rows, "total": hpp_total,
             "total_debit": hpp_dr, "total_credit": hpp_cr},
            {"label": "BEBAN", "rows": opex_rows, "total": opex_total,
             "total_debit": opex_dr, "total_credit": opex_cr},
        ],
        "summary": {
            "revenue": rev_total,
            "hpp": hpp_total,
            "gross_profit": round(rev_total - hpp_total, 2),
            "opex": opex_total,
            "net_profit": round(rev_total - hpp_total - opex_total, 2),
        },
    }


@router.get("/profit-loss")
async def profit_loss(
    date_to: str = Query("", alias="to",
                         description="yyyy-mm-dd (default today) — inquiry tunggal: data 1 Jan s.d. tanggal ini"),
    journal: str = Query("", description="filter jurnal (setup_journal.journal_code); kosong = semua jurnal"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    hi = await _anchor_or_today(date_to, "to")
    return await build_profit_loss(session, user.get("id_kantor"), user.get("id_cabang"),
                                   hi, journal=journal.strip().upper())


@router.get("/profit-loss/lines")
async def profit_loss_lines(
    account_no: str = Query(...),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default today)"),
    journal: str = Query("", description="filter jurnal; kosong = semua"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    hi = await _anchor_or_today(date_to, "to")
    return await _account_lines(session, user.get("id_kantor"), user.get("id_cabang"),
                                account_no, hi, journal=journal.strip().upper())


@router.get("/profit-loss/export")
async def profit_loss_export(
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default today)"),
    journal: str = Query("", description="filter jurnal; kosong = semua"),
    format: str = Query(..., description="pdf | xlsx (alias: excel)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    hi = await _anchor_or_today(date_to, "to")
    ext, media_type, kind = _resolve_format(format)

    data = await build_profit_loss(session, user.get("id_kantor"), user.get("id_cabang"),
                                   hi, journal=journal.strip().upper())
    content = reports_export.render_report("profit_loss", data, kind)
    fname = f"laba_rugi_{data['meta']['from']}_{data['meta']['to']}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


# ---------- Laporan Analitic Pembelian (sesi 2026-11-18) ----------
# Bukukan biaya procurement per analytic_account (tabel baru remake — bukan
# legacy). Dua sisi, tanpa jurnal analytic tambahan: pola angkanya sengaja
# mengikuti cara neraca/laba-rugi membaca dokumen, supaya un-authorize otomatis
# "void" tanpa sinkronisasi apa pun:
#   COMMITMENT : baris purchase_order (item + other fees) terotorisasi,
#                tanggal PO dalam rentang — berapa yang SUDAH DIJANJIKAN.
#   AKTUAL     : baris transaction_invoice transaction_type=2 (item + other
#                fees) terotorisasi, tanggal invoice dalam rentang — berapa
#                yang SUDAH DIKIRIM vendor. Baris tanpa tag analytic masuk
#                bucket "(belum di-tag)" supaya totals tetap bisa dicek silang
#                ke grand total dokumen.
# Catatan v1: purchase_return belum mengurangi aktual (tabelnya beda, dan
# return jarang menganut analytic tag); selisih negatif per akun tetap terbaca
# kalau nanti return ikut diport.


async def _analytic_side(session, kantor: str, cabang: str, lo: dt.date, hi: dt.date,
                         header: str, date_col: str, id_col: str,
                         detail_tables: tuple[tuple[str, str], ...],
                         extra_where: tuple = ()) -> dict[str, float]:
    """Sum one money column per analytic account for one document side."""
    tbl = await get_table(header)
    conds = [tbl.c.id_kantor == kantor,
             tbl.c[date_col] >= lo, tbl.c[date_col] <= hi,
             tbl.c.status_otorisasi == 1, tbl.c.status_data == 1, *extra_where]
    out: dict[str, float] = {}
    for det, money_col in detail_tables:
        d = await get_table(det)
        # NB: transaction_invoice_item_details has NO transaction_type column —
        # the PI filter lives entirely on the header (extra_where below).
        # and_() is MANDATORY here: Table.join(t, c1, c2, ...) silently keeps
        # only the first on-clause when it's a constant-vs-column comparison
        # (verified on the exact SA in use) — without it detail rows fan out
        # across every matching header and every sum doubles.
        djoin = and_(d.c.id_kantor == tbl.c.id_kantor,
                     d.c[id_col] == tbl.c[id_col])
        res = await session.execute(
            select(d.c.id_analytic_account,
                   func.coalesce(func.sum(d.c[money_col]), 0))
            .select_from(d.join(tbl, djoin))
            .where(*conds)
            .group_by(d.c.id_analytic_account)
        )
        # NULL (untagged) folds into the "" bucket — grouping on the raw column
        # (a coalesce in GROUP BY would need to match select's bind literally)
        for code, amount in res:
            key = str(code or "")
            out[key] = out.get(key, 0.0) + float(amount or 0)
    return out


async def build_analytic_report(session, kantor: str, cabang: str,
                                lo: dt.date, hi: dt.date) -> dict:
    commitment = await _analytic_side(
        session, kantor, cabang, lo, hi,
        "purchase_order", "purchase_order_date", "id_purchase_order",
        (("purchase_order_item_details", "total_price"),
         ("purchase_order_other_fees", "price")))
    actual = await _analytic_side(
        session, kantor, cabang, lo, hi,
        "transaction_invoice", "transaction_invoice_date", "id_transaction_invoice",
        (("transaction_invoice_item_details", "total_price"),
         ("transaction_invoice_other_fees", "price")),
        extra_where=((await get_table("transaction_invoice")).c.transaction_type == 2,))

    names: dict[str, str] = {}
    aa = await get_table("analytic_account")
    for r in await session.execute(
        select(aa.c.id_analytic_account, aa.c.nama_analytic_account)
        .where(aa.c.id_kantor == kantor)
    ):
        names[str(r.id_analytic_account)] = str(r.nama_analytic_account or "")

    codes = sorted(set(commitment) | set(actual), key=lambda c: (c == "", c))
    rows = []
    for code in codes:
        com, act = round(commitment.get(code, 0.0), 2), round(actual.get(code, 0.0), 2)
        rows.append({
            "id_analytic_account": code,
            "nama_analytic_account": names.get(code) or ("(belum di-tag)" if not code else code),
            "commitment": com, "actual": act, "variance": round(act - com, 2),
        })
    totals = {
        "commitment": round(sum(r["commitment"] for r in rows), 2),
        "actual": round(sum(r["actual"] for r in rows), 2),
        "variance": round(sum(r["variance"] for r in rows), 2),
    }
    return {
        "meta": {"id_kantor": kantor,
                 "company_name": await company_name(session, kantor),
                 "from": lo.isoformat(), "to": hi.isoformat()},
        "rows": rows,
        "totals": totals,
    }


def _analytic_window(date_from: str, date_to: str) -> tuple[dt.date, dt.date]:
    today = dt.date.today()
    try:
        lo = dt.date.fromisoformat(date_from) if date_from else today.replace(month=1, day=1)
        hi = dt.date.fromisoformat(date_to) if date_to else today
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid from/to (use yyyy-mm-dd)")
    if lo > hi:
        raise HTTPException(status_code=422, detail="'from' must be <= 'to'")
    return lo, hi


@router.get("/reports/analytic")
async def analytic_report(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd (default: 1 Jan tahun berjalan)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default: today)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    lo, hi = _analytic_window(date_from, date_to)
    return await build_analytic_report(session, user.get("id_kantor"), user.get("id_cabang"), lo, hi)


@router.get("/reports/analytic/export")
async def analytic_export(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd (default: 1 Jan tahun berjalan)"),
    date_to: str = Query("", alias="to", description="yyyy-mm-dd (default: today)"),
    format: str = Query(..., description="pdf | xlsx (alias: excel)"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    lo, hi = _analytic_window(date_from, date_to)
    ext, media_type, kind = _resolve_format(format)
    data = await build_analytic_report(session, user.get("id_kantor"), user.get("id_cabang"), lo, hi)
    content = reports_export.render_report("analytic", data, kind)
    fname = f"analitik_{data['meta']['from']}_{data['meta']['to']}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )
