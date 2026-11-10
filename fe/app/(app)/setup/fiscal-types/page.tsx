"use client";

// setup_fixed_asset_fiscal_type CRUD (register_setup di be/app/routers/setup.py).
// CATATAN schema: kolom depreciation_method INTEGER (bukan teks) — metode
// garis lurus "STL" disimpan sebagai 0. Remake ini hanya mendukung straight
// line, jadi select sengaja punya satu opsi (0 = STL Garis Lurus).
// useful_life fixed_assets memakai BULAN sementara estimated_life fiskal
// hanya master-reference (tidak dipakai hitung penyusutan remake).

import { EntityCrudPage } from "@/components/crud";

const METHOD_LABELS: Record<string, string> = {
  "0": "STL — Garis Lurus",
};

export default function FiscalTypesPage() {
  return (
    <EntityCrudPage
      title="Tipe Fiskal Aset"
      description="Metode penyusutan fiskal aset tetap (saat ini hanya garis lurus / STL)"
      apiPath="/setup/fiscal-types"
      idParam="IdFiscalType"
      table="setup_fixed_asset_fiscal_type"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "id_fiscal_type", label: "Kode", className: "font-mono" },
        { key: "fiscal_type_name", label: "Nama" },
        {
          key: "depreciation_method",
          label: "Metode",
          render: (r) => METHOD_LABELS[String(r.depreciation_method ?? 0)] ?? String(r.depreciation_method ?? ""),
        },
        { key: "estimated_life", label: "Masa Manfaat (thn)", className: "text-right" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "IdFiscalType", label: "Kode Tipe Fiskal", half: true },
        { key: "FiscalTypeName", label: "Nama Tipe Fiskal", required: true, half: true },
        {
          key: "DepreciationMethod",
          label: "Metode Penyusutan",
          type: "select",
          half: true,
          options: [{ value: "0", label: "STL — Garis Lurus" }],
        },
        { key: "EstimatedLife", label: "Masa Manfaat (tahun)", type: "number", half: true },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
      ]}
    />
  );
}
