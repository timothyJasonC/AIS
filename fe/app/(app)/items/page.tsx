"use client";

import { EntityCrudPage } from "@/components/crud";
import { ITEM_FORM_FIELDS } from "./fields";

export default function ItemsPage() {
  return (
    <EntityCrudPage
      title="Item"
      description="Master barang & jasa"
      apiPath="/items"
      idParam="IDItem"
      table="item"
      detailBase="/items"
      detailNameKey="nama_item"
      listQuery={{ field1: "IDItem", field2: "AllAktif" }}
      columns={[
        { key: "id_item", label: "Kode", className: "font-mono" },
        { key: "nama_item", label: "Nama Item" },
        { key: "keterangan_item_type", label: "Tipe" },
        { key: "item_unit", label: "Unit" },
        { key: "nama_department", label: "Department" },
        { key: "warehouse_name", label: "Gudang Default" },
        {
          key: "current_qty", label: "Stok", className: "text-right",
          render: (r: any) => (String(r.item_type ?? "") === "2" || String(r.item_type ?? "") === "3" ? "—" : new Intl.NumberFormat("id-ID").format(Number(r.current_qty ?? 0))),
        },
        { key: "default_standard_cost", label: "HPP Standar", className: "text-right" },
      ]}
      formFields={ITEM_FORM_FIELDS}
    />
  );
}
