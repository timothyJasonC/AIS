"use client";

import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_item_adjustment", label: "No. Adjustment", className: "font-mono" },
  { key: "item_adjustment_date", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "warehouse", label: "Warehouse" },
  { key: "nama_gl", label: "GL Account" },
  { key: "deskripsi", label: "Deskripsi" },
];

const headerFields: FieldDef[] = [
  { key: "ItemAdjustmentDate", label: "Tanggal Adjustment", type: "date", required: true, half: true },
  {
    key: "IDWarehouse",
    label: "Warehouse",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
  },
  {
    key: "GLAccount",
    label: "GL Account",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/gl-accounts", value: "account_no", label: "account_name" },
  },
  { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];

const detailColumns: ColumnDef[] = [
  { key: "id_item", label: "Kode Item", className: "font-mono" },
  { key: "nama_item", label: "Nama Item" },
  {
    key: "adjustment_type",
    label: "Tipe",
    render: (row: any) => (Number(row.adjustment_type) === 2 ? "Pengurangan" : "Penambahan"),
  },
  { key: "current_quantity", label: "Qty Saat Ini", className: "text-right" },
  { key: "adjustment_quantity", label: "Qty Adjustment", className: "text-right" },
  { key: "nama_department", label: "Department" },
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
    key: "AdjustmentType",
    label: "Tipe Adjustment",
    type: "select",
    required: true,
    half: true,
    options: [
      { value: "1", label: "Penambahan (Addition)" },
      { value: "2", label: "Pengurangan (Reduction)" },
    ],
  },
  { key: "CurrentQuantity", label: "Qty Saat Ini", type: "number", half: true },
  { key: "AdjustmentQuantity", label: "Qty Adjustment", type: "number", required: true, half: true },
  {
    key: "IDDepartment",
    label: "Department",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
  },
];

export default function ItemAdjustmentsPage() {
  return (
    <DocPage
      title="Item Adjustment"
      apiPath="/inventory/adjustments"
      idParam="IDItemAdjustment"
      listQuery={{ field1: "IDItemAdjustment", field2: "All" }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
    />
  );
}
