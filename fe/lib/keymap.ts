// FE mirror of be/app/core/params.py — maps legacy PascalCase form-field keys
// to real column names so edit-form prefills find their values on the row.
// Keep in sync with the backend EXCEPTIONS tables (the backend uses the same
// maps when SAVING, so prefill and save must agree).

const EXCEPTIONS: Record<string, Record<string, string>> = {
  item: {
    ItemName: "nama_item",
    ItemDesc: "deskripsi",
    DefaultDepartment: "id_department",
    WarehouseID: "id_warehouse",
    DefaultProject: "id_project",
    LokasiLongitude: "longitude",
    LokasiLatitude: "latitude",
  },
  customer: {
    BillingPostallCode: "billing_postall_code",
    BillingPostalCode: "billing_postall_code",
    DeliveryPostallCode: "delivery_postall_code",
    DeliveryPostalCode: "delivery_postall_code",
    DefaultSalesDescription: "default_sales_desc",
  },
  vendor: {
    NamaVendor: "nama_vendor",
    AlamatVendor: "alamat",
    Dati2Vendor: "dati2",
    KodeposVendor: "kodepos",
    EmailVendor: "email",
    WebpageVendor: "webpage",
    DefaultCurrency: "valuta",
    DeskripsiVendor: "deskripsi",
    LokasiLongitude: "longitude",
    LokasiLatitude: "latitude",
  },
  setup_kantor: {
    NamaKantor: "nama_kantor", AlamatKantor: "alamat", Dati2Kantor: "dati2",
    KodeposKantor: "kodepos", NPWPKantor: "npwp", EmailKantor: "email",
    TglAktif: "tanggal_aktif", TglNonAktif: "tanggal_non_aktif",
  },
  setup_warehouse: {
    WarehouseAddress: "address", Dati2Warehouse: "dati2", KodeposWarehouse: "kodepos",
    DeskripsiWarehouse: "deskripsi",
  },
  setup_department: { DeskripsiDepartment: "deskripsi" },
  setup_taxes: { DeskripsiTaxes: "deskripsi" },
  setup_gl_master: { AccountNumber: "account_no", GLValue: "gl_value", GLDeskripsi: "deskripsi" },
  // sama persis dgn EXCEPTIONS["setup_transaksi"] di be/app/core/params.py
  setup_transaksi: {
    KeteranganTrx: "keterangan", DeskripsiTrx: "deskripsi",
    ModulDebit: "modul_debit", ModulCredit: "modul_credit",
    AccDebit: "acc_debit", AccCredit: "acc_credit",
    LimitDebit: "limit_debit", LimitCredit: "limit_credit",
    CetakValidasi: "cetak_validasi", CetakSlip: "cetak_slip",
    NarasiTrx: "narasi_trx", JenisTrx: "jenis_trx",
  },
  bank_account: {
    AccountNo: "account_no", NamaPemilik: "nama_pemilik", SandiBank: "sandi_bank",
    JenisPenempatan: "jenis_penempatan", IDValuta: "id_valuta", LokasiBank: "lokasi_bank",
    IDNegara: "id_negara", TanggalBuka: "tanggal_buka", TanggalEfektif: "tanggal_efektif",
    JangkaWaktu: "jangka_waktu", TanggalJatuhTempo: "tanggal_jatuh_tempo",
    SukuBunga: "suku_bunga", SaldoAwal: "saldo_awal", GLInduk: "gl_induk",
  },
};

const COMMON_EXCEPTIONS: Record<string, string> = {
  StatusAktif: "status_aktif",
  StatusOtorisasi: "status_otorisasi",
  IDKantor: "id_kantor",
  IDCabang: "id_cabang",
};

// Same heuristic as the backend _camel_to_snake.
export function camelToSnake(key: string): string {
  let k = key.replace(/^(ID)(?=[A-Z][a-z])/, "id_");
  k = k.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return k.toLowerCase();
}

/** Resolve a form-field key to the column name it reads/writes on the row.
 *  `table` (snake_case entity) unlocks the per-table exception tables; without
 *  it we fall back to common exceptions + the camel heuristic. */
export function fieldCol(key: string, table?: string): string {
  const perTable = table ? EXCEPTIONS[table]?.[key] : undefined;
  if (perTable) return perTable;
  if (COMMON_EXCEPTIONS[key]) return COMMON_EXCEPTIONS[key];
  const guess = camelToSnake(key);
  return guess || key;
}
