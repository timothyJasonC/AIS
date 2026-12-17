"use client";

import type { DocConfig } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_receive_item", label: "No. Terima", className: "font-mono" },
  { key: "receive_item_date", label: "Tanggal Terima", className: "whitespace-nowrap" },
  { key: "receipt_no", label: "No. Retur/Resi" },
  { key: "shipment_date", label: "Tanggal Kirim", className: "whitespace-nowrap" },
  { key: "id_purchase_order", label: "No. PO", className: "font-mono" },
  { key: "vendor_name", label: "Vendor" },
];

const headerFields: FieldDef[] = [
  { key: "ReceiveItemDate", label: "Tanggal Penerimaan", type: "date", required: true, half: true },
  {
    key: "IDPurchaseOrder",
    label: "Purchase Order",
    type: "select",
    half: true,
    // legacy picker used All — a PO can be received several times (partial
    // receipt); the BE consumed-mark only labels the PO 5 (partial) / 4 (full)
    optionsFrom: {
      path: "/purchase/orders",
      value: "id_purchase_order",
      label: "id_purchase_order",
      query: { field2: "All" },
    },
  },
  { key: "ReceiptNo", label: "No. Terima / Resi", half: true },
  { key: "ShipmentDate", label: "Tanggal Pengiriman", type: "date", half: true },
  { key: "ShipmentVia", label: "Jalur Pengiriman", half: true },
  { key: "Fob", label: "FOB", type: "select", refCode: "00024", half: true },
  {
    key: "IDVendor",
    label: "Vendor",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/vendors", value: "id_vendor", label: "nama_vendor" },
  },
  { key: "ShippingAddress", label: "Alamat Pengiriman", half: true },
  { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];

const detailColumns: ColumnDef[] = [
  { key: "id_item", label: "Kode Item", className: "font-mono" },
  { key: "nama_item", label: "Nama Item" },
  { key: "quantity", label: "Qty", className: "text-right" },
  { key: "unit", label: "Unit" },
  { key: "nama_warehouse", label: "Warehouse" },
  { key: "base_price", label: "Harga Dasar", className: "text-right" },
  { key: "id_purchase_order", label: "No. PO", className: "font-mono" },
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
  { key: "Quantity", label: "Qty", type: "number", required: true, half: true },
  {
    key: "IDWarehouse",
    label: "Warehouse",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
  },
  { key: "BasePrice", label: "Harga Dasar", type: "number", half: true },
  {
    key: "IDPurchaseOrder",
    label: "Reference PO",
    type: "select",
    half: true,
    // legacy picker used All — a PO can be received several times (partial
    // receipt); the BE consumed-mark only labels the PO 5 (partial) / 4 (full)
    optionsFrom: {
      path: "/purchase/orders",
      value: "id_purchase_order",
      label: "id_purchase_order",
      query: { field2: "All" },
    },
  },
  {
    key: "IDDepartment",
    label: "Department",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
  },
  { key: "Information", label: "Keterangan", half: true },
  { key: "IsSnBatch", label: "Serial/Batch", type: "select", half: true, options: [{ value: "0", label: "Tidak" }, { value: "1", label: "Ya" }] },
  { key: "IsExpiredDate", label: "Expired Date", type: "select", half: true, options: [{ value: "0", label: "Tidak" }, { value: "1", label: "Ya" }] },
];

// Konfigurasi dokumen dipakai bersama: list (DocPage) + halaman slug
// /purchase/receive-items/[id] (DocDetailView) — sesi 35.
export const spec: DocConfig = {
  title: "Receive Item",
  apiPath: "/purchase/receive-items",
  idParam: "IDReceiveItem",
  listQuery: { field1: "IDReceiveItem", field2: "All" },
  chainSource: { refField: "IDPurchaseOrder", apiPath: "/purchase/orders", linkCol: "id_purchase_order" },
  headerColumns,
  headerFields,
  detailColumns,
  detailFields,
};

