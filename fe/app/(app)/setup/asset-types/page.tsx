"use client";

// setup_fixed_asset_type CRUD (register_setup di be/app/routers/setup.py).
// Tipe aset dipakai fixed_assets.asset_type (varchar 5). Pemilih fiscal
// memakai SearchSelect lazy ke /setup/fiscal-types — field2 "All" supaya
// tipe fiskal yang belum diotorisasi bisa tetap dipilih saat input master.

import { EntityCrudPage } from "@/components/crud";

export default function AssetTypesPage() {
  return (
    <EntityCrudPage
      title="Tipe Aset Tetap"
      description="Klasifikasi master aset tetap (dipakai kolom tipe pada form aset)"
      apiPath="/setup/asset-types"
      idParam="IdAssetType"
      table="setup_fixed_asset_type"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "id_asset_type", label: "Kode", className: "font-mono" },
        { key: "asset_type_name", label: "Nama Tipe" },
        { key: "id_fiscal_type", label: "Fiscal", className: "font-mono" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "IdAssetType", label: "Kode Tipe (maks 3 karakter)", half: true },
        { key: "AssetTypeName", label: "Nama Tipe", required: true, half: true },
        {
          key: "IdFiscalType",
          label: "Tipe Fiskal",
          type: "select",
          half: true,
          optionsFrom: {
            path: "/setup/fiscal-types",
            value: "id_fiscal_type",
            label: "fiscal_type_name",
            query: { field2: "All" },
          },
        },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
      ]}
    />
  );
}
