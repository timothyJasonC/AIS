"use client";

import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_purchase_return", label: "No. Retur", className: "font-mono" },
  { key: "purchase_return_date", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "id_transaction_invoice", label: "No. Invoice", className: "font-mono" },
  { key: "vendor_name", label: "Vendor" },
  { key: "subtotal", label: "Subtotal", className: "text-right" },
  { key: "grand_total", label: "Grand Total", className: "text-right" },
];

const headerFields: FieldDef[] = [
  { key: "PurchaseReturnDate", label: "Tanggal Retur", type: "date", required: true, half: true },
  {
    key: "IDTransactionInvoice",
    label: "Purchase Invoice",
    type: "select",
    half: true,
    optionsFrom: {
      path: "/purchase/invoices",
      value: "id_transaction_invoice",
      label: "id_transaction_invoice",
    },
  },
  {
    key: "IDVendor",
    label: "Vendor",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/vendors", value: "id_vendor", label: "nama_vendor" },
  },
  { key: "Address", label: "Alamat", half: true },
  { key: "DiscountPercent", label: "Diskon %", type: "number", half: true },
  { key: "DiscountDecimal", label: "Diskon Nominal", type: "number", half: true },
  { key: "Vat", label: "Tarif PPN %", type: "number", half: true },
  {
    key: "IncludePPN",
    label: "Termasuk PPN",
    type: "select",
    half: true,
    options: [
      { value: "1", label: "Ya" },
      { value: "0", label: "Tidak" },
    ],
  },
  { key: "TaxDocumentNo", label: "No. Dokumen Pajak", half: true },
  { key: "TaxInvoiceDate", label: "Tanggal Faktur Pajak", type: "date", half: true },
  { key: "TaxInvoiceNo", label: "No. Faktur Pajak", half: true },
  { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];

const detailColumns: ColumnDef[] = [
  { key: "id_item", label: "Kode Item", className: "font-mono" },
  { key: "nama_item", label: "Nama Item" },
  { key: "quantity", label: "Qty", className: "text-right" },
  { key: "unit", label: "Unit" },
  { key: "price", label: "Harga", className: "text-right" },
  { key: "base_price", label: "Harga Dasar", className: "text-right" },
  { key: "id_warehouse", label: "Warehouse", className: "font-mono" },
  { key: "total_price", label: "Total Harga", className: "text-right" },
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
  { key: "Price", label: "Harga Satuan", type: "number", required: true, half: true },
  { key: "BasePrice", label: "Harga Dasar", type: "number", half: true },
  { key: "DiscountPercent", label: "Diskon %", type: "number", half: true },
  { key: "DiscountDecimal", label: "Diskon Nominal", type: "number", half: true },
  { key: "TotalPrice", label: "Total Harga", type: "number", auto: true, half: true },
  { key: "TotalVat", label: "Total PPN", type: "number", auto: true, half: true },
  {
    key: "IDWarehouse",
    label: "Warehouse",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
  },
  {
    key: "Taxable",
    // kolom aslinya `vat` (flag 0/1) — key legacy SP beda, prefill butuh dataKey
    dataKey: "vat",
    label: "Kena PPN",
    type: "select",
    half: true,
    options: [
      { value: "1", label: "Ya" },
      { value: "0", label: "Tidak" },
    ],
  },
  { key: "TaxRate", label: "Tarif PPN %", type: "number", half: true },
  {
    key: "TaxCode",
    label: "Kode Pajak",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/taxes", value: "tax_code", label: "tax_name" },
  },
  { key: "Information", label: "Keterangan", half: true },
];

export default function PurchaseReturnsPage() {
  return (
    <DocPage
      title="Purchase Return"
      apiPath="/purchase/returns"
      idParam="IDPurchaseReturn"
      listQuery={{ field1: "IDPurchaseReturn", field2: "All" }}
      chainSource={{ refField: "IDTransactionInvoice", apiPath: "/purchase/invoices" }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
    />
  );
}
