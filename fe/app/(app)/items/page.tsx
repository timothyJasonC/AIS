"use client";

import { EntityCrudPage } from "@/components/crud";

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
        { key: "warehouse_name", label: "Warehouse" },
        { key: "default_standard_cost", label: "HPP Standar", className: "text-right" },
      ]}
      formFields={[
        { key: "IDItem", label: "Kode Item (kosong = otomatis)", half: true },
        { key: "ItemName", label: "Nama Item", required: true, half: true },
        { key: "ItemType", label: "Tipe Item", type: "select", refCode: "00015", half: true },
        { key: "InventoryPartType", label: "Part Type", type: "select", refCode: "00016", half: true },
        {
          key: "ItemUnit",
          label: "Unit",
          type: "select",
          optionsFrom: { path: "/setup/item-units", value: "kode", label: "keterangan" },
          half: true,
        },
        {
          key: "WarehouseID",
          label: "Warehouse",
          type: "select",
          optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
          half: true,
        },
        {
          key: "DefaultDepartment",
          label: "Department",
          type: "select",
          optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
          half: true,
        },
        { key: "DefaultStandardCost", label: "HPP Standar", type: "number", half: true },
        { key: "DeliveryLeadTime", label: "Lead Time (hari)", type: "number", half: true },
        { key: "BarcodeNo", label: "Barcode", half: true },
        { key: "ItemDesc", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
