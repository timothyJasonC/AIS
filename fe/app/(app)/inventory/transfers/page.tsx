"use client";

import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_item_transfer", label: "No. Transfer", className: "font-mono" },
  { key: "item_transfer_date", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "warehouse_from_name", label: "Warehouse Asal" },
  { key: "warehouse_to_name", label: "Warehouse Tujuan" },
  { key: "id_item_order", label: "No. Item Order", className: "font-mono" },
  { key: "deskripsi", label: "Deskripsi" },
];

const headerFields: FieldDef[] = [
  { key: "ItemTransferDate", label: "Tanggal Transfer", type: "date", required: true, half: true },
  {
    key: "IDItemOrder",
    label: "Item Order",
    type: "select",
    half: true,
    optionsFrom: { path: "/inventory/orders", value: "id_item_order", label: "id_item_order" },
  },
  {
    key: "IDWarehouseFrom",
    dataKey: "warehouse_from",
    label: "Warehouse Asal",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
  },
  {
    key: "IDWarehouseTo",
    dataKey: "warehouse_to",
    label: "Warehouse Tujuan",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
  },
  { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];

const detailColumns: ColumnDef[] = [
  { key: "id_item", label: "Kode Item", className: "font-mono" },
  { key: "nama_item", label: "Nama Item" },
  { key: "current_quantity", label: "Qty Saat Ini", className: "text-right" },
  { key: "quantity", label: "Qty Transfer", className: "text-right" },
  { key: "unit", label: "Unit" },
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
  {
    key: "Unit",
    label: "Unit",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/item-units", value: "kode", label: "keterangan" },
  },
  { key: "CurrentQuantity", label: "Qty Saat Ini", type: "number", half: true },
  { key: "Quantity", label: "Qty Transfer", type: "number", required: true, half: true },
];

export default function ItemTransfersPage() {
  return (
    <DocPage
      title="Item Transfer"
      apiPath="/inventory/transfers"
      idParam="IDItemTransfer"
      listQuery={{ field1: "IDItemTransfer", field2: "All" }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
    />
  );
}
