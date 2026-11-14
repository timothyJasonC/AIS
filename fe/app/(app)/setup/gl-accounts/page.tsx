"use client";

import { EntityCrudPage } from "@/components/crud";

export default function GlAccountsPage() {
  return (
    <EntityCrudPage
      title="Akun GL"
      description="Setup bagan akun (chart of accounts)"
      apiPath="/setup/gl-accounts"
      idParam="AccountNo"
      listQuery={{ field1: "AccountNo", field2: "All" }}
      columns={[
        { key: "account_no", label: "No. Akun", className: "font-mono" },
        { key: "account_name", label: "Nama Akun" },
        { key: "keterangan_account_class", label: "Kelas" },
        { key: "account_no_parent", label: "Akun Induk", className: "font-mono" },
        { key: "normal_balance", label: "Saldo Normal" },
        { key: "keterangan_account_flag", label: "Flag" },
        { key: "gl_value", label: "GL Value", className: "font-mono" },
      ]}
      formFields={[
        // list rows key this as account_no; setup_gl_master_update also keys the
        // row by RegNumber (list column reg_no) — prefill both via dataKey.
        // BE (sejak fix edit GL): RegNumber = identitas baris (PK reg_no), No.
        // Akun boleh diganti asal tidak bentrok dengan akun lain.
        { key: "AccountNumber", dataKey: "account_no", label: "No. Akun", required: true, half: true },
        { key: "RegNumber", dataKey: "reg_no", label: "No. Register (identitas baris)", type: "number", readOnly: true, half: true },
        {
          key: "AccountNoParent",
          label: "Akun Induk",
          type: "select",
          optionsFrom: { path: "/setup/gl-accounts", value: "account_no", label: "account_name" },
          half: true,
        },
        { key: "AccountClass", label: "Kelas Akun", type: "select", refCode: "00003", half: true },
        { key: "AccountName", label: "Nama Akun", required: true, half: true },
        // Kolom normal_balance menyimpan "D"/"C" (bukan kode ref 00006 yang
        // 1/2 — bug lama: prefill select selalu kosong, lihat PROGRESS §5).
        {
          key: "NormalBalance", label: "Saldo Normal", type: "select", half: true,
          options: [
            { value: "D", label: "D — Debit" },
            { value: "C", label: "C — Kredit" },
          ],
        },
        { key: "GLValue", label: "GL Value", type: "select", refCode: "00005", half: true },
        { key: "AccountFlag", label: "Flag Akun", type: "select", refCode: "00004", half: true },
        { key: "GLDeskripsi", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
