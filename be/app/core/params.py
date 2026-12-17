"""Translate FE/legacy request keys (PascalCase, the old SP parameter names)
to real table column names.

The heuristic mirrors the legacy naming (IDItem -> id_item, ItemName -> item_name);
the exception tables below were lifted from each *_create SP's INSERT statement,
where the SP parameter name differed from the column name.
"""
from __future__ import annotations

import re

# per-table exceptions: {request_key: column}
EXCEPTIONS: dict[str, dict[str, str]] = {
    "item": {
        "ItemName": "nama_item",
        "ItemDesc": "deskripsi",
        "DefaultDepartment": "id_department",
        "WarehouseID": "id_warehouse",
        "DefaultProject": "id_project",
        "LokasiLongitude": "longitude",
        "LokasiLatitude": "latitude",
    },
    "customer": {
        "BillingPostallCode": "billing_postall_code",
        "BillingPostalCode": "billing_postall_code",
        "DeliveryPostallCode": "delivery_postall_code",
        "DeliveryPostalCode": "delivery_postall_code",
        "DefaultSalesDescription": "default_sales_desc",
    },
    "vendor": {
        "NamaVendor": "nama_vendor",
        "AlamatVendor": "alamat",
        "Dati2Vendor": "dati2",
        "KodeposVendor": "kodepos",
        "EmailVendor": "email",
        "WebpageVendor": "webpage",
        "DefaultCurrency": "valuta",
        "DeskripsiVendor": "deskripsi",
        "LokasiLongitude": "longitude",
        "LokasiLatitude": "latitude",
    },
    "setup_kantor": {
        "NamaKantor": "nama_kantor", "AlamatKantor": "alamat", "Dati2Kantor": "dati2",
        "KodeposKantor": "kodepos", "NPWPKantor": "npwp", "EmailKantor": "email",
        "TglAktif": "tanggal_aktif", "TglNonAktif": "tanggal_non_aktif",
    },
    "setup_warehouse": {
        "WarehouseAddress": "address", "Dati2Warehouse": "dati2", "KodeposWarehouse": "kodepos",
        "DeskripsiWarehouse": "deskripsi",
    },
    "setup_department": {"DeskripsiDepartment": "deskripsi"},
    "setup_taxes": {"DeskripsiTaxes": "deskripsi"},
    # RegNumber = the PK (reg_no): the legacy setup_gl_master_update SP keys the
    # row by it, and the FE edit form always sends it. Without this exception
    # the camel heuristic turns it into "reg_number" and it silently vanishes.
    "setup_gl_master": {"AccountNumber": "account_no", "RegNumber": "reg_no",
                        "GLValue": "gl_value", "GLDeskripsi": "deskripsi"},
    "setup_transaksi": {
        "KeteranganTrx": "keterangan", "DeskripsiTrx": "deskripsi",
        "ModulDebit": "modul_debit", "ModulCredit": "modul_credit",
        "AccDebit": "acc_debit", "AccCredit": "acc_credit",
        "LimitDebit": "limit_debit", "LimitCredit": "limit_credit",
        "CetakValidasi": "cetak_validasi", "CetakSlip": "cetak_slip",
        "NarasiTrx": "narasi_trx", "JenisTrx": "jenis_trx",
    },
    "system_config": {
        "NumVal_1": "numval_1", "NumVal_2": "numval_2",
        "TextVal_1": "textval_1", "TextVal_2": "textval_2",
        "DecimalVal_1": "decimalval_1", "DecimalVal_2": "decimalval_2",
        "Description": "description",
    },
    "bank_account": {
        "AccountNo": "account_no",
        "NamaPemilik": "nama_pemilik",
        "SandiBank": "sandi_bank",
        "JenisPenempatan": "jenis_penempatan",
        "IDValuta": "id_valuta",
        "LokasiBank": "lokasi_bank",
        "IDNegara": "id_negara",
        "TanggalBuka": "tanggal_buka",
        "TanggalEfektif": "tanggal_efektif",
        "JangkaWaktu": "jangka_waktu",
        "TanggalJatuhTempo": "tanggal_jatuh_tempo",
        "SukuBunga": "suku_bunga",
        "SaldoAwal": "saldo_awal",
        "SaldoBunga": "saldo_bunga",
        "SaldoAccrue": "saldo_accrue",
        "SaldoBlokir": "saldo_blokir",
        "SaldoAkhir": "saldo_akhir",
        "GLInduk": "gl_induk",
        "GLAccrue": "gl_accrue",
        "GLPendapatanBunga": "gl_pendapatan_bunga",
        "LokasiLongitude": "longitude",
        "LokasiLatitude": "latitude",
    },
}

# per-document-table exceptions (FE legacy SP param names -> columns)
DOC_EXCEPTIONS: dict[str, dict[str, str]] = {
    "sales_order": {"PONumber": "po_number", "SubTotal": "subtotal"},
    "delivery_order": {"PONumber": "po_number"},
    "transaction_invoice": {"POInvoiceNumber": "po_and_invoice_number", "SubTotal": "subtotal"},
    "sales_quotation": {"SubTotal": "subtotal"},
    "sales_return": {"SubTotal": "subtotal"},
    "purchase_quotation": {"SubTotal": "subtotal"},
    "purchase_order": {"SubTotal": "subtotal"},
    "purchase_return": {"SubTotal": "subtotal"},
    # item_transfer header warehouse pair (FE keys IDWarehouseFrom/IDWarehouseTo;
    # the camel heuristic would guess id_warehouse_from — the SP used plain
    # warehouse_from/warehouse_to columns)
    "item_transfer": {"IDWarehouseFrom": "warehouse_from", "IDWarehouseTo": "warehouse_to"},
    # these detail tables store the warehouse in a plain `warehouse` column
    "delivery_order_item_details": {"IDWarehouse": "warehouse"},
    "transaction_invoice_item_details": {"IDWarehouse": "warehouse"},
    "receive_item_item_details": {"IDWarehouse": "warehouse"},
    # other-fees tables (FE keys GlAccount/GlAccountName/Price)
    "sales_order_other_fees": {"GlAccount": "gl_account", "GlAccountName": "gl_account_name", "Price": "price"},
    "purchase_order_other_fees": {"GlAccount": "gl_account", "GlAccountName": "gl_account_name", "Price": "price"},
    "transaction_invoice_other_fees": {"GlAccount": "gl_account", "GlAccountName": "gl_account_name", "Price": "price"},
}

# checkbox per-baris "Taxable" (8 layar dokumen) -> flag kolom `vat` (integer
# 0/1; legacy: checked ? "1" : "0", SalesOrder.aspx.cs:1027). Heuristik
# camel->snake nebak "taxable" yang bukan kolom, jadi tanpa entri ini key
# dibuang DIAM-DIAM dan flag per-baris gak pernah masuk DB (GAP sesi 17 —
# pola identik dgn bug GLAccount adjustment). delivery/receive detail gak
# ikut: tabelnya emang gak punya kolom vat.
for _t in ("sales_quotation_item_details", "sales_order_item_details",
           "transaction_invoice_item_details", "sales_return_item_details",
           "purchase_quotation_item_details", "purchase_order_item_details",
           "purchase_return_item_details"):
    DOC_EXCEPTIONS.setdefault(_t, {})["Taxable"] = "vat"

# shared audit/status keys accepted on every table
COMMON_EXCEPTIONS = {
    "StatusAktif": "status_aktif",
    "StatusOtorisasi": "status_otorisasi",
    "IDKantor": "id_kantor",
    "IDCabang": "id_cabang",
}


def _camel_to_snake(key: str) -> str:
    k = re.sub(r"^(ID)(?=[A-Z][a-z])", r"\1_", key)
    k = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", k)
    return k.lower()


async def map_payload(payload: dict, table: str, valid_columns: set[str]) -> dict:
    """Map request keys -> column names. Unknown keys are dropped (the legacy
    app tolerated extra parameters the same way through SP defaults)."""
    from .metadata import get_table  # local import avoids circular at module load

    tbl = await get_table(table)
    cols = set(tbl.c.keys()) if valid_columns is None else valid_columns
    exc = {**COMMON_EXCEPTIONS, **EXCEPTIONS.get(table, {}), **DOC_EXCEPTIONS.get(table, {})}
    out: dict = {}
    for key, value in (payload or {}).items():
        col = exc.get(key) or key if (exc.get(key) or key) in cols else None
        if col is None:
            guess = _camel_to_snake(key)
            if guess in cols:
                col = guess
        if col:
            out[col] = value
    # Legacy columns carry tight varchar limits (jenis_penempatan varchar(2),
    # dsb.); without this guard an oversized value crashes deep inside asyncpg
    # as a 500 StringDataRightTruncation. Reject with a readable 400 instead.
    from .service import ApiLogicError  # local import avoids a cycle

    for col, value in out.items():
        if isinstance(value, str):
            maxlen = getattr(tbl.c[col].type, "length", None)
            if maxlen and len(value) > maxlen:
                raise ApiLogicError(
                    f"field '{col}' maksimal {maxlen} karakter (dikirim {len(value)})"
                )
    return out
