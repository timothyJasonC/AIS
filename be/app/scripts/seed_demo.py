"""Optional DEMO dataset — deliberately separate from the startup bootstrap.

  docker compose up -d                      -> app is EMPTY (prod-like)
  docker compose exec -T be python -m app.scripts.seed_demo   -> app is POPULATED

Everything goes through the same service layer the API uses (counters, audit,
soft-delete flags), so the demo exercises exactly the production code paths.
GL journals (master_transaksi) are inserted directly — the posting module that
generates them from documents is not part of the remake scope, but reports
(Balance Sheet / P&L / /transactions) read journals as their single source.

Data is randomized with a FIXED seed (7) so reruns on a fresh DB are repeatable.
Safe to run twice? No — it assumes a blank-ish DB (bootstrap already ran).
"""
import asyncio
import calendar
import datetime as dt
import random
from decimal import Decimal

from sqlalchemy import func, insert, select, text, update

from ..core.db import close_engine, get_session_factory, init_engine
from ..core.metadata import get_table
from ..core.models import RemakeUsers
from ..core.security import hash_password
from ..core.service import add_detail, ctx, insert_row, next_id
from ..core.stock import rebuild_stock

R = random.Random(7)
KANTOR, CABANG = "02040001", "000001"
# user demo non-admin (role user + grant per modul; admin bypass ACL)
DEMO_USERS = (
    ("sales1", "Sales Operandi", {"masters": "read", "sales": "write", "reports": "read"}),
    ("purch1", "Purchasing Operandi", {"masters": "read", "purchase": "write", "reports": "read"}),
    # inventory authorize (2026-12-22): gudang1 harus bisa otorisasi item
    # order/transfer/adjustment — tombol Otorisasi butuh level 3.
    ("gudang1", "Gudang Operandi", {"masters": "read", "inventory": "authorize"}),
    ("keu1", "Keuangan Operandi", {"journal": "authorize", "reports": "authorize"}),
)
DEMO_PASSWORD = "Demo1234!"
USER = {"sub": "admin", "id_kantor": KANTOR, "id_cabang": CABANG}
TODAY = dt.date.today()
MONTH_START = TODAY.replace(day=1)
EOM = TODAY.replace(day=calendar.monthrange(TODAY.year, TODAY.month)[1])


def rnd_date():
    return MONTH_START + dt.timedelta(days=R.randint(0, (min(TODAY, EOM) - MONTH_START).days))


def money(v):
    return round(v, 2)


async def _exists(session, table, **conds):
    tbl = await get_table(table)
    n = await session.scalar(
        select(func.count()).select_from(tbl).where(
            *[tbl.c[k] == v for k, v in conds.items()]
        )
    )
    return bool(n)


async def seed_users(session):
    """Demo users + module grants (remake_access). Idempotent per username."""
    for username, fullname, access in DEMO_USERS:
        if await session.scalar(
                select(func.count()).select_from(RemakeUsers)
                .where(RemakeUsers.username == username)):
            continue
        session.add(RemakeUsers(
            username=username, password_hash=hash_password(DEMO_PASSWORD),
            fullname=fullname, role="user", id_kantor=KANTOR, id_cabang=CABANG))
        await session.commit()
        for module, level in access.items():
            await session.execute(text(
                "INSERT INTO remake_access (username, module, level) "
                "VALUES (:u, :m, :l) ON CONFLICT (username, module) DO NOTHING"),
                {"u": username, "m": module, "l": level})
    await session.commit()


async def seed_setup(session):
    for kode, ket in (("PCS", "Pieces"), ("KGM", "Kilogram"), ("LTR", "Liter")):
        if not await _exists(session, "setup_item_unit", id_kantor=KANTOR, kode=kode):
            await insert_row(session, "setup_item_unit",
                             {"kode": kode, "keterangan": ket, "id_kantor": KANTOR,
                              "status_otorisasi": 1}, USER)
    if not await _exists(session, "setup_department", id_kantor=KANTOR, id_department="DP001"):
        await insert_row(session, "setup_department",
                         {"id_department": "DP001", "nama_department": "Operasional",
                          "status_otorisasi": 1}, USER)
    if not await _exists(session, "setup_warehouse", id_kantor=KANTOR, id_cabang=CABANG, id_warehouse="WH001"):
        await insert_row(session, "setup_warehouse",
                         {"id_warehouse": "WH001", "warehouse_name": "Gudang Utama",
                          "id_kantor": KANTOR, "id_cabang": CABANG, "status_otorisasi": 1}, USER)
    if not await _exists(session, "setup_taxes", id_kantor=KANTOR, tax_code="PPN"):
        await insert_row(session, "setup_taxes",
                         {"tax_code": "PPN", "tax_name": "PPN 11%", "tax_rate": 11,
                          "status_otorisasi": 1}, USER)
    if not await _exists(session, "setup_terms", id_kantor=KANTOR, id_terms="TRM01"):
        await insert_row(session, "setup_terms",
                         {"id_terms": "TRM01", "terms_name": "Tunai / COD",
                          "net_due_in": 0, "id_kantor": KANTOR, "status_otorisasi": 1}, USER)
    await session.commit()


async def seed_partners(session):
    customers = [("PT MAJU JAYA", "021-5550101"), ("CV SENTOSA RIADY", "021-5550102")]
    vendors = [("PT SUMBER REZEKI", "021-6660201"), ("CV BAHAN TEMAN", "021-6660202")]
    cust_ids, vend_ids = [], []
    for nama, telp in customers:
        cid = await next_id(session, KANTOR, "CSTMR", "customer", "id_customer")
        await insert_row(session, "customer", {
            "id_customer": cid, "nama_customer": nama, "telepon": telp,
            "email": nama.lower().replace(" ", ".").replace("pt.", "").replace("cv.", "") + "@example.com",
            "status_otorisasi": 1, "id_kantor": KANTOR, "id_cabang": CABANG}, USER)
        cust_ids.append(cid)
    for nama, telp in vendors:
        vid = await next_id(session, KANTOR, "VNDOR", "vendor", "id_vendor")
        await insert_row(session, "vendor", {
            "id_vendor": vid, "nama_vendor": nama, "telepon": telp,
            "email": nama.lower().replace(" ", ".") + "@example.com",
            "status_otorisasi": 1, "id_kantor": KANTOR, "id_cabang": CABANG}, USER)
        vend_ids.append(vid)

    items = [
        ("Beras Pandan Wangi 5kg", "PCS", 68000),
        ("Gula Pasir Premium 1kg", "KGM", 16500),
        ("Minita Minyak Goreng 2L", "LTR", 34000),
        ("Tepung Terigu Segitiga 1kg", "KGM", 12500),
        ("Telur Ayam Negeri 1kg", "KGM", 28500),
    ]
    item_ids = []
    for nama, unit, price in items:
        iid = await next_id(session, KANTOR, "ITEMS", "item", "id_item")
        await insert_row(session, "item", {
            "id_item": iid, "nama_item": nama, "item_unit": unit,
            "current_price": price, "harga_jual": price,
            "status_otorisasi": 1, "id_kantor": KANTOR, "id_cabang": CABANG}, USER)
        item_ids.append((iid, nama, unit, price))

    ob_reg = 0
    ob_total = 0.0
    for iid, _n, _u, price in item_ids:
        ob_reg += 1
        qty = R.choice([50, 80, 100, 120])
        total = money(qty * price * 0.7)  # purchase cost basis
        ob_total += total
        await insert_row(session, "item_opening_balance", {
            "id_item": iid, "reg_no": ob_reg, "id_warehouse": "WH001",
            "tanggal": MONTH_START, "qty": qty, "unit_price": money(price * 0.7),
            "total": total, "flag_data": 1, "status_trx": 1, "status_otorisasi": 1,
            "id_kantor": KANTOR, "id_cabang": CABANG}, USER)
    await session.commit()
    return cust_ids, vend_ids, item_ids, money(ob_total)


# ---------------------------------------------------------------------------
# documents (headers go through next_id + insert_row like the API does)
# ---------------------------------------------------------------------------

def _line(item, qty, price, warehouse=None):
    row = {"id_item": item[0], "quantity": qty, "unit": item[2], "price": price,
           "total_price": money(qty * price), "total_vat": money(qty * price * 0.11)}
    if warehouse is not None:
        row["warehouse"] = warehouse
    return row


def _totals(lines):
    subtotal = money(sum(l["total_price"] for l in lines))
    vat = money(sum(l["total_vat"] for l in lines))
    return subtotal, vat, money(subtotal + vat)


async def seed_documents(session, cust_ids, vend_ids, item_ids):
    docs = {"inv_out": [], "inv_in": []}

    # --- purchase chain: PQ -> PO -> Receive -> Invoice(2) --------------------
    po_lines = [_line(item, R.randint(20, 60), money(item[3] * 0.7), "WH001")
                for item in item_ids[:3]]

    pq_id = await next_id(session, KANTOR, "PRQUO", "purchase_quotation", "id_purchase_quotation")
    await insert_row(session, "purchase_quotation", {
        "id_purchase_quotation": pq_id, "purchase_quotation_date": rnd_date(),
        "id_vendor": vend_ids[0], "payment_type": "TRM01", "status_otorisasi": 1}, USER)
    for l in po_lines:
        await add_detail(session, "purchase_quotation_item_details",
                         "id_purchase_quotation", pq_id, l, USER)

    po_id = await next_id(session, KANTOR, "PRORD", "purchase_order", "id_purchase_order")
    st, vt, gt = _totals(po_lines)
    await insert_row(session, "purchase_order", {
        "id_purchase_order": po_id, "id_purchase_quotation": pq_id,
        "purchase_order_date": rnd_date(), "id_vendor": vend_ids[0], "payment_type": "TRM01",
        "subtotal": st, "total_vat": vt, "grand_total": gt, "status_otorisasi": 1}, USER)
    for l in po_lines:
        await add_detail(session, "purchase_order_item_details", "id_purchase_order", po_id, l, USER)

    ri_id = await next_id(session, KANTOR, "RITEM", "receive_item", "id_receive_item")
    await insert_row(session, "receive_item", {
        "id_receive_item": ri_id, "id_purchase_order": po_id, "receive_item_date": rnd_date(),
        "id_vendor": vend_ids[0], "receipt_no": f"RT-{ri_id}", "status_otorisasi": 1}, USER)
    for l in po_lines:
        row = {**l, "id_purchase_order": po_id, "base_price": l["price"]}
        await add_detail(session, "receive_item_item_details", "id_receive_item", ri_id, row, USER)
        pod = await get_table("purchase_order_item_details")
        await session.execute(update(pod).where(
            pod.c.id_purchase_order == po_id, pod.c.id_item == l["id_item"]
        ).values(quantity_received=func.coalesce(pod.c.quantity_received, 0) + l["quantity"]))

    pinv_lines = [{**l, "price": l["price"]} for l in po_lines]
    st, vt, gt = _totals(pinv_lines)
    pinv_id = await next_id(session, KANTOR, "TRINV", "transaction_invoice", "id_transaction_invoice")
    await insert_row(session, "transaction_invoice", {
        "id_transaction_invoice": pinv_id, "transaction_type": 2,
        "transaction_invoice_date": rnd_date(), "id_customer_and_vendor": vend_ids[0],
        "payment_type": "TRM01", "po_and_invoice_number": po_id, "total_paid": 0,
        "subtotal": st, "total_vat": vt, "grand_total": gt, "status_otorisasi": 1}, USER)
    for l in pinv_lines:
        await add_detail(session, "transaction_invoice_item_details",
                         "id_transaction_invoice", pinv_id, l, USER)
    docs["inv_in"].append((pinv_id, gt, money(st)))

    # --- purchase return on the purchase invoice ------------------------------
    ret_lines = [_line(item_ids[1], R.randint(1, 5), money(item_ids[1][3] * 0.7), "WH001")]
    st, vt, gt = _totals(ret_lines)
    pret_id = await next_id(session, KANTOR, "PRRET", "purchase_return", "id_purchase_return")
    await insert_row(session, "purchase_return", {
        "id_purchase_return": pret_id, "id_transaction_invoice": pinv_id,
        "purchase_return_date": rnd_date(), "id_vendor": vend_ids[0],
        "subtotal": st, "total_vat": vt, "grand_total": gt, "status_otorisasi": 1}, USER)
    for l in ret_lines:
        await add_detail(session, "purchase_return_item_details", "id_purchase_return",
                         pret_id, {**l, "id_warehouse": "WH001"}, USER)
    await session.commit()
    return po_id, docs


async def seed_sales_loop(session, cust_ids, item_ids, docs):
    """Eight randomized sales chains Q->SO->DO->INV + one return, all authorized."""
    first_inv = None
    for _ in range(8):
        picks = R.sample(item_ids, R.randint(1, 3))
        lines = [_line(item, R.randint(2, 20), item[3]) for item in picks]
        st, vt, gt = _totals(lines)
        date = rnd_date()

        sq_id = await next_id(session, KANTOR, "SLQUO", "sales_quotation", "id_sales_quotation")
        await insert_row(session, "sales_quotation", {
            "id_sales_quotation": sq_id, "sales_quotation_date": date,
            "id_customer": R.choice(cust_ids), "payment_type": "TRM01",
            "subtotal": st, "total_vat": vt, "grand_total": gt, "status_otorisasi": 1}, USER)
        for l in lines:
            await add_detail(session, "sales_quotation_item_details", "id_sales_quotation", sq_id, l, USER)

        so_id = await next_id(session, KANTOR, "SLORD", "sales_order", "id_sales_order")
        await insert_row(session, "sales_order", {
            "id_sales_order": so_id, "id_sales_quotation": sq_id, "sales_order_date": date,
            "id_customer": R.choice(cust_ids), "payment_type": "TRM01",
            "subtotal": st, "total_vat": vt, "grand_total": gt, "status_otorisasi": 1}, USER)
        for l in lines:
            await add_detail(session, "sales_order_item_details", "id_sales_order", so_id, l, USER)

        do_id = await next_id(session, KANTOR, "DLORD", "delivery_order", "id_delivery_order")
        await insert_row(session, "delivery_order", {
            "id_delivery_order": do_id, "id_sales_order": so_id, "delivery_order_date": date,
            "id_customer": R.choice(cust_ids), "status_otorisasi": 1}, USER)
        for l in lines:
            await add_detail(session, "delivery_order_item_details", "id_delivery_order", do_id,
                             {**l, "warehouse": "WH001"}, USER)

        inv_id = await next_id(session, KANTOR, "TRINV", "transaction_invoice", "id_transaction_invoice")
        await insert_row(session, "transaction_invoice", {
            "id_transaction_invoice": inv_id, "transaction_type": 1, "transaction_invoice_date": date,
            "id_customer_and_vendor": R.choice(cust_ids), "payment_type": "TRM01",
            "po_and_invoice_number": so_id, "total_paid": 0,
            "subtotal": st, "total_vat": vt, "grand_total": gt, "status_otorisasi": 1}, USER)
        for l in lines:
            row = {**l, "item_cost": money(l["total_price"] * 0.65)}
            await add_detail(session, "transaction_invoice_item_details",
                             "id_transaction_invoice", inv_id, row, USER)
        cost = money(sum(r["item_cost"] for r in
                         [dict(l, item_cost=money(l["total_price"] * 0.65)) for l in lines]))
        docs["inv_out"].append((inv_id, date, gt, st, vt, cost))
        first_inv = first_inv or inv_id
    await session.commit()

    # --- one sales return on the first invoice -------------------------------
    if first_inv:
        ret_lines = [_line(R.choice(item_ids), R.randint(1, 3), R.choice(item_ids)[3])]
        st, vt, gt = _totals(ret_lines)
        ret_id = await next_id(session, KANTOR, "SLRET", "sales_return", "id_sales_return")
        await insert_row(session, "sales_return", {
            "id_sales_return": ret_id, "id_transaction_invoice": first_inv,
            "sales_return_date": rnd_date(), "id_customer": cust_ids[0],
            "subtotal": st, "total_vat": vt, "grand_total": gt, "status_otorisasi": 1}, USER)
        for l in ret_lines:
            # id_warehouse so the return lands in the stock ledger (a blank
            # warehouse posts against the ''/centre ledger)
            await add_detail(session, "sales_return_item_details", "id_sales_return",
                             ret_id, {**l, "id_warehouse": "WH001"}, USER)
    await session.commit()


async def seed_inventory_misc(session, item_ids):
    if not await _exists(session, "setup_warehouse", id_kantor=KANTOR, id_cabang=CABANG, id_warehouse="WH002"):
        await insert_row(session, "setup_warehouse", {
            "id_warehouse": "WH002", "warehouse_name": "Gudang Cabang",
            "id_kantor": KANTOR, "id_cabang": CABANG, "status_otorisasi": 1}, USER)

    tr_id = await next_id(session, KANTOR, "ITMTR", "item_transfer", "id_item_transfer")
    await insert_row(session, "item_transfer", {
        "id_item_transfer": tr_id, "item_transfer_date": rnd_date(),
        "warehouse_from": "WH001", "warehouse_to": "WH002", "status_otorisasi": 1}, USER)
    for item in item_ids[:2]:
        await add_detail(session, "item_transfer_details", "id_item_transfer", tr_id, {
            "id_item": item[0], "quantity": R.randint(5, 15), "unit": item[2],
            "current_quantity": 0}, USER)

    aj_id = await next_id(session, KANTOR, "ITMAJ", "item_adjustment", "id_item_adjustment")
    await insert_row(session, "item_adjustment", {
        "id_item_adjustment": aj_id, "item_adjustment_date": rnd_date(),
        "id_warehouse": "WH001", "gl_account": "6102", "status_otorisasi": 1}, USER)
    item = item_ids[0]
    await add_detail(session, "item_adjustment_details", "id_item_adjustment", aj_id, {
        "id_item": item[0], "adjustment_type": 2, "current_quantity": 0,
        "adjustment_quantity": R.randint(1, 5)}, USER)
    await session.commit()


# ---------------------------------------------------------------------------
# payments (advance_payment + alokasi invoice) — JPAY GL rows written by
# seed_journals; invoice.total_paid dijaga sinkron seperti payments_authorize
# ---------------------------------------------------------------------------

async def seed_payments(session):
    """Demo receipts/payments: satu terima kas penuh, satu terima bank separuh,
    satu bayar vendor penuh. Mengembalikan deskripsi buat GL JPAY."""
    ti = await get_table("transaction_invoice")
    rows = (await session.execute(
        select(ti.c.id_transaction_invoice, ti.c.transaction_type,
               ti.c.id_customer_and_vendor, ti.c.grand_total)
        .where(ti.c.id_kantor == KANTOR, ti.c.status_data == 1,
               ti.c.status_otorisasi == 1)
        .order_by(ti.c.transaction_type, ti.c.id_transaction_invoice)
    )).all()
    sales = [r for r in rows if int(r.transaction_type) == 1]
    purchases = [r for r in rows if int(r.transaction_type) == 2]
    plan = []
    if sales:
        plan.append((1, "TUNAI", "1101", [(sales[0], float(sales[0].grand_total or 0))]))
    if len(sales) >= 2:
        m = sales[1]
        plan.append((1, "BANK", "1102", [(m, round(float(m.grand_total or 0) * 0.5, 2))]))
    if purchases:
        plan.append((2, "BANK", "1102", [(purchases[0], float(purchases[0].grand_total or 0))]))

    out = []
    for tt, metode, cash, allocs in plan:
        partner = str(allocs[0][0].id_customer_and_vendor)
        tgl = rnd_date()
        pid = await next_id(session, KANTOR, "PAYMT", "advance_payment", "id_advance_payment")
        total = money(sum(float(a) for _i, a in allocs))
        await insert_row(session, "advance_payment", {
            "id_advance_payment": pid, "transaction_type": tt,
            "advance_payment_date": tgl, "id_customer_and_vendor": partner,
            "payment_type": metode, "id_reference_form": cash,
            "grand_total": total, "total_paid": 0, "status_otorisasi": 1,
            "deskripsi": f"Demo pembayaran {metode.lower()}"}, USER)
        clean = []
        for inv, amt in allocs:
            amt = money(amt)
            iid = str(inv.id_transaction_invoice)
            await add_detail(session, "transaction_invoice_advance_payment",
                             "id_advance_payment", pid,
                             {"id_transaction_invoice": iid, "grand_total": amt}, USER)
            await session.execute(update(ti).where(
                ti.c.id_kantor == KANTOR, ti.c.id_transaction_invoice == iid,
                ti.c.transaction_type == tt
            ).values(total_paid=func.coalesce(ti.c.total_paid, 0) + amt))
            clean.append((iid, amt))
        out.append({"pid": pid, "tt": tt, "cash": cash, "tgl": tgl, "allocs": clean})
    await session.commit()
    return out


# ---------------------------------------------------------------------------
# GL journals — the single source the Balance Sheet / P&L / /transactions read
# ---------------------------------------------------------------------------

# sama dengan default bootstrap _JOURNAL_DEFAULT_SEED (core/seed.py) — demo
# journals ikut ter-stempel jurnal supaya filter by-journal di laporan bekerja
async def seed_journals(session, docs, ob_total, payments):
    mt = await get_table("master_transaksi")
    reg = {"n": 0}
    by_kode = {"JU": "GENERAL", "OB": "GENERAL", "JCL": "GENERAL", "JINV": "PENJUALAN",
               "PINV": "PEMBELIAN", "JPAY": "PEMBAYARAN", "FAS": "ASET", "DEPR": "ASET",
               "DSP": "ASET"}

    async def j(tanggal, kode, acc_d, acc_c, nominal, no_dok, ket):
        reg["n"] += 1
        await session.execute(insert(mt).values(
            id_kantor=KANTOR, id_cabang=CABANG, flag_status=0, userid="admin", username="Administrator",
            tanggal_transaksi=tanggal, reg_no=reg["n"], no_package=f"PKG{reg['n']:04d}",
            no_package_reverse="", kode_transaksi=kode,
            no_account_debit="", no_account_credit="", acc_debit=acc_d, acc_credit=acc_c,
            no_dokumen=no_dok, nominal=money(nominal), keterangan=ket, status_transaksi=1,
            journal_code=by_kode.get(kode, "GENERAL"),
            create_date=dt.datetime.now(), create_user="admin",
        ))

    await j(MONTH_START, "OB", "1101", "3101", 75_000_000, "OB-001", "Saldo awal kas")
    await j(MONTH_START, "OB", "1102", "3101", 25_000_000, "OB-001", "Saldo awal bank")
    await j(MONTH_START, "OB", "1201", "1102", 25_000_000, "OB-002", "Peralatan (dari bank)")
    await j(MONTH_START, "OB", "1104", "3101", ob_total, "OB-003", "Saldo awal persediaan")

    for pinv_id, gt, subtotal in docs["inv_in"]:
        await j(MONTH_START + dt.timedelta(days=1), "PINV", "1104", "2101", subtotal, pinv_id, "Pembelian barang")
        await j(MONTH_START + dt.timedelta(days=1), "PINV", "2102", "2101", money(gt - subtotal), pinv_id, "PPN pembelian")

    for inv_id, date, gt, subtotal, vat, cost in docs["inv_out"]:
        await j(date, "JINV", "1101", "4101", subtotal, inv_id, "Penjualan tunai")
        await j(date, "JINV", "1101", "2102", vat, inv_id, "PPN penjualan")
        await j(date, "JINV", "5101", "1104", cost, inv_id, "HPP penjualan")

    await j(rnd_date(), "JU", "6101", "1101", 7_500_000, "GAJI", "Gaji operasional")
    for i in range(4):
        await j(rnd_date(), "JU", "6102", "1101", R.randint(300_000, 1_500_000), f"OM-{i+1}", "Beban operasional")
    await j(rnd_date(), "JU", "6103", "1202", 500_000, "DEP-1", "Penyusutan peralatan")
    await j(rnd_date(), "JU", "1101", "4102", R.randint(500_000, 2_000_000), "OTH-1", "Pendapatan lain-lain")
    # JPAY per alokasi (sama dengan routers/payments.py): terima D kas/K piutang,
    # bayar D hutang/K kas
    for p in payments:
        for iid, amt in p["allocs"]:
            if p["tt"] == 1:
                await j(p["tgl"], "JPAY", p["cash"], "1103", amt, p["pid"],
                        f"Pembayaran {p['pid']} {iid}")
            else:
                await j(p["tgl"], "JPAY", "2101", p["cash"], amt, p["pid"],
                        f"Pembayaran {p['pid']} {iid}")
    await session.commit()
    return reg["n"]


async def main() -> None:
    await init_engine()
    factory = await get_session_factory()
    async with factory() as session:
        await seed_users(session)
        await seed_setup(session)
        cust_ids, vend_ids, item_ids, ob_total = await seed_partners(session)
        _po_id, docs = await seed_documents(session, cust_ids, vend_ids, item_ids)
        await seed_sales_loop(session, cust_ids, item_ids, docs)
        await seed_inventory_misc(session, item_ids)
        payments = await seed_payments(session)
        journals = await seed_journals(session, docs, ob_total, payments)
        # stock ledger = opening balances + authorized docs (core/stock.py);
        # demo docs deliberately oversell some items -> the rebuild prints
        # negative-balance warnings, that is expected for the demo dataset
        stock = await rebuild_stock(session, KANTOR, CABANG)
        await session.commit()
    print("DEMO SEED OK")
    print(f"  demo users={len(DEMO_USERS)} (password {DEMO_PASSWORD})")
    print(f"  customers={len(cust_ids)} vendors={len(vend_ids)} items={len(item_ids)}")
    print(f"  payments={len(payments)} (JPAY GL rows included)")
    print(f"  sales invoices={len(docs['inv_out'])} purchase invoices={len(docs['inv_in'])}")
    print(f"  GL journal rows={journals}")
    print(f"  stock ledger: openings={stock['openings']} documents={stock['documents']} "
          f"movements={stock['movements']} negatives={stock['negatives']}")
    await close_engine()


if __name__ == "__main__":
    asyncio.run(main())
