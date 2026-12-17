"use client";

// setup_item_unit CRUD (register_setup in be/app/routers/setup.py).
// NOTE: setup_item_unit has no status_aktif column — status here is just the
// otorisasi flag (AllAktif combo degrades to "authorized only" for this table).

import { EntityCrudPage } from "@/components/crud";

export default function ItemUnitsPage() {
  return (
    <EntityCrudPage
      title="Item Unit"
      description="Satuan barang (pcs, kg, liter, ...)"
      apiPath="/setup/item-units"
      idParam="Kode"
      table="setup_item_unit"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "kode", label: "Kode", className: "font-mono" },
        { key: "keterangan", label: "Nama Satuan" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "Kode", label: "Kode Satuan (kosong = isi manual)", half: true },
        { key: "Keterangan", label: "Nama Satuan", required: true, half: true },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
      ]}
      canDelete
    />
  );
}
