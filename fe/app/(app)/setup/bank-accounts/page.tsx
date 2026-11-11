"use client";

// bank_account CRUD via register_master("/bank-accounts") (be/app/routers/
// masters.py). WARNING — wiring BE tidak cocok dengan schema nyata: wiring
// memakai id_col "account_no", padahal \d bank_account PK-nya
// (id_kantor, id_cabang, nomor_rekening) dan kolom account_no TIDAK ada.
// Akibatnya GET row/POST/PUT/DELETE/authorize saat ini gagal di BE. FE ini
// memakai kunci "NomorRekening" (kolom PK yang sebenarnya) supaya halaman
// langsung berfungsi begitu BE memperbaiki id_col -> "nomor_rekening".
// io="export": import BE menuntut header id_col yang tidak ada di tabel.

import { EntityCrudPage } from "@/components/crud";
import { money } from "@/components/report";

// Values MUST be the legacy 2-char codes from ref_jenis_penempatan (seeded by
// be/app/core/seed.py::_seed_ref_penempatan) — bank_account.jenis_penempatan
// is varchar(2), so free-text labels like "Tabungan" are rejected by the BE.
const PENEMPATAN = [
  { value: "10", label: "Giro" },
  { value: "20", label: "Savings / Tabungan" },
  { value: "30", label: "Time Deposit" },
  { value: "40", label: "Deposit Certificate" },
];

export default function BankAccountsPage() {
  return (
    <EntityCrudPage
      title="Rekening Bank"
      description="Daftar rekening bank perusahaan (giro/tabungan/deposito)"
      apiPath="/bank-accounts"
      idParam="NomorRekening"
      table="bank_account"
      io="export"
      columns={[
        { key: "nomor_rekening", label: "No. Rekening", className: "font-mono" },
        { key: "nama_pemilik", label: "Nama Pemilik" },
        { key: "jenis_penempatan", label: "Penempatan" },
        { key: "valuta", label: "Valuta" },
        {
          key: "saldo_awal",
          label: "Saldo Awal",
          render: (row) => (row.saldo_awal == null ? "" : money(Number(row.saldo_awal))),
        },
      ]}
      formFields={[
        { key: "NomorRekening", label: "No. Rekening", required: true, half: true },
        { key: "NamaPemilik", label: "Nama Pemilik", required: true, half: true },
        { key: "JenisPenempatan", label: "Jenis Penempatan", type: "select", options: PENEMPATAN, half: true },
        { key: "Valuta", label: "Valuta", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "valuta" } } },
        { key: "SaldoAwal", label: "Saldo Awal", type: "number", half: true },
      ]}
    />
  );
}
