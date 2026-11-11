"use client";

// Item Order (legacy Pages/Inventory/ItemOrder.aspx) — permintaan internal
// barang ke gudang; Item Transfer bisa merujuk nomor item order ini.
// tipe_permintaan combos = ref dictionary 00021 (1 Purchase Item / 2 Sent Item).

import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_item_order", label: "No. Item Order", className: "font-mono" },
  { key: "item_order_date", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "nama_warehouse", label: "Gudang" },
  { key: "tipe_permintaan", label: "Tipe Permintaan", className: "font-mono" },
];

const headerFields: FieldDef[] = [
  { key: "ItemOrderDate", label: "Tanggal Order", type: "date", required: true, half: true },
  {
    key: "IDWarehouse",
    dataKey: "id_warehouse",
    label: "Gudang",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
  },
  { key: "TipePermintaan", label: "Tipe Permintaan", type: "select", refCode: "00021", required: true, half: true },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];

const detailColumns: ColumnDef[] = [
  { key: "id_item", label: "Kode Item", className: "font-mono" },
  { key: "nama_item", label: "Nama Item" },
  { key: "requested_date", label: "Tanggal Dibutuhkan", className: "whitespace-nowrap" },
  { key: "quantity", label: "Qty", className: "text-right" },
  { key: "unit", label: "Unit" },
  { key: "nama_department", label: "Departemen" },
];

const detailFields: FieldDef[] = [
  {
    key: "IDItem",
    label: "Item",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/items", value: "id_item", label: "nama_item" },
  },
  { key: "RequestedDate", label: "Tanggal Dibutuhkan", type: "date", required: true, half: true },
  { key: "Quantity", label: "Qty", type: "number", required: true, half: true },
  {
    key: "Unit",
    label: "Unit",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/item-units", value: "kode", label: "keterangan", query: { field2: "All" } },
  },
  {
    key: "IDDepartment",
    label: "Departemen",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
  },
  { key: "Notes", label: "Catatan" },
];

export default function ItemOrdersPage() {
  return (
    <DocPage
      title="Item Order"
      apiPath="/inventory/orders"
      idParam="IDItemOrder"
      listQuery={{ field1: "IDItemOrder", field2: "All" }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
    />
  );
}
