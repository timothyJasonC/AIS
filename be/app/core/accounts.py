"""Default GL account resolution — the Odoo-style "accounting settings" layer
(addition 2026-12-09, pemisahan akun default jurnal vs akun default biasa).

Three tiers, consulted in order, first non-empty wins:

  1. EXPLICIT   — account carried by the document/master itself (chosen cash
     account on a payment, depreciation accounts on the asset form, item's
     own item_gl_account override, ...) — always #1.
  2. JURNAL     — setup_journal.acc_debit / acc_credit ("Akun default jurnal":
     the face of a journal, like Odoo's default debit/credit account on a
     journal). Only used where the posting direction is stable per journal:
     PENJUALAN (D=Piutang, K=Penjualan), PEMBELIAN (D=Persediaan, K=Hutang),
     PEMBAYARAN (D/K=sisi kas mengikuti arah). Edited at Setup>Journals.
  3. GLOBAL     — setup_references columns ("Akun default biasa", the page
     Setup>Akun Default: Company / Taxation / Currency / Fixed Assets /
     Project / Item Default Account sections).
  4. FALLBACK   — demo COA constants below, so posting never dies on the
      (typical dev) databases where setup_references is empty. Same codes the
      engine hardcoded before this module existed.

A configured (not fallback) account is validated to be an active COA *leaf*
at posting time: a stale code or a group header raises a readable 400 instead
of silently posting to a non-postable account.
"""
from __future__ import annotations

from sqlalchemy import insert, or_, select, update

from .metadata import get_table
from .service import ApiLogicError

# key -> (setup_references column, demo fallback code, label)
#
# [!] STATUS KONSUMSI — audit 2026-12-09 (detail: PROGRESS sesi 29 poin 7):
#   * tanpa tanda          = SUDAH dibaca mesin posting, nilainya muncul di GL
#   * [BELUM ADA KONSUMEN] = baru ke-SAVE dari halaman Setup > Akun Default,
#     belum ada jalur posting yang membacanya. JANGAN DIHAPUS — field+kolomnya
#     fondasi development berikutnya (project, PPh, advance, discount leg,
#     GL dokumen inventory, interoffice). Menghapus = data user hilang +
#     halaman settings bolong.
FIELDS: dict[str, tuple[str, str, str]] = {
    # --- Company (screenshot Odoo section 1) ---
    "opening_balance":        ("acc_opening_balance", "3101", "Opening Balance Account"),  # OB: core/opening.py (baca kolom langsung, bukan resolve)
    "incoming_current_year":  ("acc_incoming_current_year", "", "Earning Current Year Account"),  # [BELUM ADA KONSUMEN] closing JCL sekarang langsung ke retained_earning
    "incoming_last_year":     ("acc_incoming_last_year", "", "Incoming Last Year Account"),  # [BELUM ADA KONSUMEN] idem
    "retained_earning":       ("acc_retained_earning", "3102", "Retained Earning Account"),  # closing: routers/trial_balance.py (JCL)
    "asset_interoffice":      ("acc_asset_interoffice", "", "Asset Interoffice Account"),  # [BELUM ADA KONSUMEN] belum ada transaksi antar-kantor
    "liability_interoffice":  ("acc_liability_interoffice", "", "Liability Interoffice Account"),  # [BELUM ADA KONSUMEN] idem
    # --- Taxation ---
    "taxation_income":        ("taxation_income", "", "Income Tax Account"),  # [BELUM ADA KONSUMEN] mesin PPh belum ada
    "tax_advance":            ("acc_tax_advance", "", "Advance Tax Account"),  # [BELUM ADA KONSUMEN] idem
    "tax_estimate":           ("acc_tax_estimate", "", "Estimate Tax Account"),  # [BELUM ADA KONSUMEN] idem
    # PPN keluaran/masukan invoice — tidak ada di screenshot lama, tapi mesin
    # posting remake memakainya (menggantikan konstanta 2102 hardcode).
    "vat_output":             ("acc_tax_output", "2102", "PPN Keluaran (Sales VAT)"),  # JINV: core/doc_crud.py _invoice_legs
    "vat_input":              ("acc_tax_input", "2102", "PPN Masukan (Purchase VAT)"),  # PINV: idem
    # --- Currency / Trading (mitr bisnis) ---
    "payable":                ("acc_payable", "2101", "Account Payable"),  # PINV sisi K (override jurnal) + lawan JPAY bayar: routers/payments.py
    "receivable":             ("acc_receivable", "1103", "Account Receivable"),  # JINV sisi D (override jurnal) + lawan JPAY terima
    "advance_purchase":       ("acc_advance_purchase", "", "Advance Purchase"),  # [BELUM ADA KONSUMEN] advance payment saat ini diposting sebagai JPAY biasa
    "advance_sales":          ("acc_advance_sales", "", "Advance Sales"),  # [BELUM ADA KONSUMEN] idem
    "sales_discount":         ("acc_sales_discount", "", "Sales Discount"),  # JINV diskon HEADER: core/doc_crud.py _invoice_legs (opt-in: kosong = digabung ke Penjualan)
    "realized_gain_or_loss":  ("acc_realized_gain_or_loss", "4102", "Realized Gain or Loss"),  # DSP laba: routers/assets.py disposisi
    "unrealized_gain_or_loss": ("acc_unrealized_gain_or_loss", "6102", "Unrealized Gain or Loss"),  # DSP rugi: idem (nama legacy, dipakai untuk rugi disposisi)
    # --- Fixed Assets ---
    "fixed_assets":           ("acc_fixed_assets", "1201", "Fixed Assets Account"),  # [BELUM ADA KONSUMEN] form aset minta master_acc WAJIB diisi manual (assets.py:394); rencana: jadikan default master_acc saat create/import
    "accumulated_depreciation": ("acc_accmulated_depreciation", "1202", "Accumulated Depreciation Account"),  # DEPR + default form/import aset
    "depreciation_expense":   ("acc_depreciation_expense", "6103", "Depreciation Expense Account"),  # DEPR + default form/import aset
    # --- Project - Cost & Profit Center ---
    # (seluruh section: modul project belum memposting GL sama sekali)
    "labour_cost_expense":    ("acc_labour_cost_expense", "", "Labour Cost Expense Account"),  # [BELUM ADA KONSUMEN] project GL belum ada
    "project_in_process":     ("acc_project_in_process", "", "Project In Process"),  # [BELUM ADA KONSUMEN] idem
    "project_advanced_revenue": ("acc_project_advanced_revenue", "", "Project - Advanced Revenue"),  # [BELUM ADA KONSUMEN] idem
    "project_revenue":        ("acc_project_revenue", "", "Project - Revenue"),  # [BELUM ADA KONSUMEN] idem
    "cost_of_project_sold":   ("acc_cost_of_project_sold", "", "Cost of Project Sold"),  # [BELUM ADA KONSUMEN] idem
    # --- Item Default Account ---
    "item_inventory":         ("acc_item_inventory", "1104", "Inventory Account"),  # JINV kredit HPP + PINV debit (override jurnal) + OB (opening.py)
    "item_sales":             ("acc_item_sales", "4101", "Sales Account"),  # JINV kredit pendapatan (override jurnal)
    "sales_return":           ("acc_sales_return", "", "Sales Return Account"),  # [BELUM ADA KONSUMEN] return di remake = REVERSE jurnal dokumen asal (sesi 23), bukan akun kontra terpisah
    "item_discount":          ("acc_item_discount", "", "Item Discount Account"),  # JINV diskon PER-LINE (fallback item_gl_account.acc_item_discount): core/doc_crud.py, opt-in
    "goods_in_transit":       ("acc_item_goodsintransit", "", "Goods In Transit"),  # [BELUM ADA KONSUMEN] GL dokumen inventory masih gap lama (sesi 23)
    "item_cogs":              ("acc_item_cogs", "5101", "COGS Account"),  # JINV debit HPP
    "purchase_return":        ("acc_item_purchase_return", "", "Purchase Return Account"),  # [BELUM ADA KONSUMEN] lihat sales_return
    "item_expense":           ("acc_item_expense", "", "Item Expense Account"),  # [BELUM ADA KONSUMEN] expense/jurnal non-inventory belum numpang akun ini
    "unbilled_goods":         ("acc_item_unbilled_goods", "", "Unbilled Goods Account"),  # [BELUM ADA KONSUMEN] belum ada flow goods-received-not-invoiced
    "item_administrative":    ("acc_item_administrative", "", "Item Administrative Account"),  # [BELUM ADA KONSUMEN] idem
}

# Section order/labels mirror the legacy Accounting Settings page (screenshot
# user 2026-12-09). FE renders GET /setup/references generically from this.
# Field [BELUM ADA KONSUMEN] tetap ke-save — sengaja, biar konfigurasi user
# sudah terkumpul sebelum mesinnya dibangun (next dev). Di FE mereka digulung
# per section (daftar UNWIRED_KEYS di bawah; yang sudah terisi tetap tampil).
GROUPS: list[tuple[str, list[str]]] = [
    ("Company", ["opening_balance", "incoming_current_year", "incoming_last_year",
                  "retained_earning", "asset_interoffice", "liability_interoffice"]),
    ("Taxation", ["taxation_income", "tax_advance", "tax_estimate",
                  "vat_output", "vat_input"]),
    ("Currency", ["payable", "receivable", "advance_purchase", "advance_sales",
                  "sales_discount", "realized_gain_or_loss", "unrealized_gain_or_loss"]),
    ("Fixed Assets", ["fixed_assets", "accumulated_depreciation", "depreciation_expense"]),
    ("Project - Cost & Profit Center", ["labour_cost_expense", "project_in_process",
                                        "project_advanced_revenue", "project_revenue",
                                        "cost_of_project_sold"]),
    ("Item Default Account", ["item_inventory", "item_sales", "sales_return",
                              "item_discount", "goods_in_transit", "item_cogs",
                              "purchase_return", "item_expense", "unbilled_goods",
                              "item_administrative"]),
]

# keys that belong to the JOURNAL (setup_journal.acc_debit/acc_credit) — the
# editor card groups them under the same title; the rest of GROUPS is the
# global page only.
JOURNAL_KEYS = ["receivable", "payable", "item_sales", "item_inventory"]

# Keys whose posting engine is NOT built yet (sinkron dengan penanda
# [BELUM ADA KONSUMEN] di FIELDS — kalau sebuah key di-wire, HAPUS dari sini).
# Diekspos lewat GET /setup/accounts: FE merolling field-field ini di balik
# tombol "＋ tampilkan field yang belum dipakai" per section. TETAP ke-save &
# TETAP tampil kalau sudah ada nilainya — JANGAN DIHAPUS dari FIELDS/kolom,
# fondasi development berikutnya.
UNWIRED_KEYS = [
    "incoming_current_year", "incoming_last_year",
    "asset_interoffice", "liability_interoffice",
    "taxation_income", "tax_advance", "tax_estimate",
    "advance_purchase", "advance_sales",
    "fixed_assets",
    "labour_cost_expense", "project_in_process", "project_advanced_revenue",
    "project_revenue", "cost_of_project_sold",
    "sales_return", "goods_in_transit", "purchase_return",
    "item_expense", "unbilled_goods", "item_administrative",
]


class AccountCtx:
    """One batch fetch (references row + COA + optional journal pair) per
    posting; resolve() is then pure dict math + leaf validation."""

    def __init__(self, refs: dict[str, str], leaves: set[str],
                 journal_debit: str = "", journal_credit: str = ""):
        self.refs = refs
        self.leaves = leaves
        self.journal_debit = journal_debit
        self.journal_credit = journal_credit

    @classmethod
    async def load(cls, session, kantor: str, journal_code: str | None = None) -> "AccountCtx":
        ref_tbl = await get_table("setup_references")
        row = (await session.execute(
            select(ref_tbl).where(ref_tbl.c.id_kantor == kantor).limit(1)
        )).first()
        refs: dict[str, str] = {}
        if row is not None:
            m = row._mapping
            for key, (column, _fallback, _label) in FIELDS.items():
                refs[key] = str(getattr(m, column, None) or "").strip()
        sg = await get_table("setup_gl_master")
        res = await session.execute(
            select(sg.c.account_no).where(
                sg.c.id_kantor == kantor, sg.c.status_data == 1,
                or_(sg.c.header_status.is_(None), sg.c.header_status != 1))
        )
        leaves = {str(r._mapping.account_no).strip() for r in res}
        jdebit = jcredit = ""
        code = str(journal_code or "").strip().upper()
        if code:
            sj = await get_table("setup_journal")
            jrow = (await session.execute(
                select(sj.c.acc_debit, sj.c.acc_credit).where(
                    sj.c.id_kantor == kantor, sj.c.journal_code == code,
                    sj.c.status_data == 1).limit(1)
            )).first()
            if jrow is not None:
                jdebit = str(jrow._mapping.acc_debit or "").strip()
                jcredit = str(jrow._mapping.acc_credit or "").strip()
        return cls(refs, leaves, jdebit, jcredit)

    def resolve_optional(self, key: str) -> str:
        """Akun OPSIONAL: '' kalau belum diatur (caller memperlakukan '' sebagai
        'fitur mati' — kaki tidak di-post), bukan melempar. Kalau diisi harus
        akun rincian aktif dari akun default global (sama ketatnya dgn resolve()).
        Dipakai untuk kaki diskon invoice: opt-in supaya DB lama yang tak punya
        akun diskon tetap memposting net seperti sebelumnya."""
        _column, _fallback, label = FIELDS[key]
        code = self.refs.get(key, "")
        if not code:
            return ""
        if code not in self.leaves:
            raise ApiLogicError(
                f"akun '{label}' dari akun default global ({code}) bukan akun "
                "rincian aktif di COA kantor ini — perbaiki di Setup")
        return code

    def resolve(self, key: str, *, explicit: str | None = None,
                journal_side: str | None = None) -> str:
        """explicit > jurnal(side) > global references > demo fallback; result
        must be a live COA leaf. '' configured values skip to the next tier."""
        column, fallback, label = FIELDS[key]
        code = str(explicit or "").strip()
        if not code and journal_side == "debit":
            code = self.journal_debit
        elif not code and journal_side == "credit":
            code = self.journal_credit
        source = "jurnal" if code and not str(explicit or "").strip() else "dokumen"
        if not code:
            code = self.refs.get(key, "")
            source = "akun default global"
        if not code:
            code, source = fallback, "default demo"
        if not code:
            raise ApiLogicError(
                f"akun '{label}' belum diatur — isi di Setup > Akun Default "
                "atau Setup > Journals (akun default jurnal)")
        if code not in self.leaves:
            raise ApiLogicError(
                f"akun '{label}' dari {source} ({code}) bukan akun rincian "
                "aktif di COA kantor ini — perbaiki di Setup")
        return code

    def resolve_optional(self, key: str) -> str:
        """Seperti resolve() TAPI tanpa fallback: '' kalau tidak dikonfigurasi
        (= kaki opsional dilipat, posting tetap jalan). Kalau diisi tapi
        tidak valid tetap 400 — user bermaksud memakainya. Dipakai untuk
        kaki diskon invoice (sales_discount/item_discount)."""
        column, _fallback, label = FIELDS[key]
        code = self.refs.get(key, "")
        if not code:
            return ""
        if code not in self.leaves:
            raise ApiLogicError(
                f"akun '{label}' dari akun default global ({code}) bukan "
                "akun rincian aktif di COA kantor ini — perbaiki di Setup")
        return code


async def read_all(session, kantor: str) -> dict:
    """GET /setup/references payload: generic section render data for the FE
    page (groups, labels, configured values, account names, demo fallbacks)."""
    ref_tbl = await get_table("setup_references")
    row = (await session.execute(
        select(ref_tbl).where(ref_tbl.c.id_kantor == kantor).limit(1)
    )).first()
    values: dict[str, str] = {}
    if row is not None:
        m = row._mapping
        for key, (column, _fb, _label) in FIELDS.items():
            values[key] = str(getattr(m, column, None) or "").strip()
    sg = await get_table("setup_gl_master")
    names = {
        str(r._mapping.account_no).strip(): r._mapping.account_name
        for r in (await session.execute(
            select(sg.c.account_no, sg.c.account_name).where(sg.c.id_kantor == kantor)
        ))
    }
    fields = {
        key: {"column": column, "label": label, "fallback": fallback,
              "fallback_name": names.get(fallback) if fallback else None}
        for key, (column, fallback, label) in FIELDS.items()
    }
    # names for the currently configured codes (None when unset/unknown)
    display = {key: names.get(values.get(key, "")) or None for key in FIELDS}
    return {
        "groups": [{"title": t, "keys": ks} for t, ks in GROUPS],
        "fields": fields,
        "values": values,
        "names": display,
        "journal_keys": JOURNAL_KEYS,
        "unwired_keys": [k for k in UNWIRED_KEYS if k in FIELDS],
    }


async def save_all(session, kantor: str, values: dict) -> int:
    """PUT /setup/references: upsert the kantor's setup_references row.
    Unknown keys are ignored (tolerant like map_payload elsewhere); an empty
    string CLEARS the account (falls back to the demo default at posting).
    *_name columns are kept in sync (legacy denormalization). Returns #set."""
    body = values or {}
    ref_tbl = await get_table("setup_references")
    sg = await get_table("setup_gl_master")
    row = (await session.execute(
        select(ref_tbl.c.id_kantor).where(ref_tbl.c.id_kantor == kantor).limit(1)
    )).first()

    updates: dict[str, str | None] = {}
    for key, raw in body.items():
        spec = FIELDS.get(str(key))
        if spec is None:
            continue
        column, _fb, label = spec
        if column not in ref_tbl.c:
            continue  # volume lama yang belum kena ALTER catch-up (seed)
        code = str(raw or "").strip()
        if code:
            info = (await session.execute(
                select(sg.c.account_no, sg.c.header_status).where(
                    sg.c.id_kantor == kantor, sg.c.account_no == code,
                    sg.c.status_data == 1).limit(1)
            )).first()
            if info is None:
                raise ApiLogicError(f"akun '{label}': {code!r} tidak dikenal untuk kantor ini")
            if int(info._mapping.header_status or 0) == 1:
                raise ApiLogicError(
                    f"akun '{label}': {code} adalah akun induk (header), bukan akun posting")
            name = await session.scalar(
                select(sg.c.account_name).where(
                    sg.c.id_kantor == kantor, sg.c.account_no == code))
        else:
            name = None
        updates[column] = code or None
        name_col = f"{column}_name"
        if name_col in ref_tbl.c:
            updates[name_col] = name

    if row is None:
        await session.execute(insert(ref_tbl).values(
            id_kantor=kantor, **updates,
            valuta_kode="IDR",  # NOT NULL legacy column, single-currency remake
        ))
    else:
        await session.execute(update(ref_tbl).where(
            ref_tbl.c.id_kantor == kantor).values(**updates))
    return len(body)
