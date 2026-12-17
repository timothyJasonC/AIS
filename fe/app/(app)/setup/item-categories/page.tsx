"use client";

// setup_item_category CRUD (register_setup in be/app/routers/setup.py).
// No status_aktif column -> AllAktif degrades to authorized-only; grid uses field2=All.

import { EntityCrudPage } from "@/components/crud";

export default function ItemCategoriesPage() {
  return (
    <EntityCrudPage
      title="Item Category"
      description="Kategori pengelompokan barang"
      apiPath="/setup/item-categories"
      idParam="Kode"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "kode", label: "Kode", className: "font-mono" },
        { key: "keterangan", label: "Nama Kategori" },
        { key: "kode_sub_category", label: "Sub Kategori", className: "font-mono" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "Kode", label: "Kode Kategori (3 digit)", half: true },
        { key: "Keterangan", label: "Nama Kategori", required: true, half: true },
        { key: "KodeSubCategory", label: "Kode Sub Kategori", half: true },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
      ]}
      canDelete
    />
  );
}
