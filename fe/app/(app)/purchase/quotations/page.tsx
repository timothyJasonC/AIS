"use client";

import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_purchase_quotation", label: "No. Quotation", className: "font-mono" },
  { key: "purchase_quotation_date", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "vendor_name", label: "Vendor" },
  { key: "payment_type_name", label: "Payment Type" },
  { key: "subtotal", label: "Subtotal", className: "text-right" },
  { key: "grand_total", label: "Grand Total", className: "text-right" },
];

const headerFields: FieldDef[] = [
  { key: "PurchaseQuotationDate", label: "Tanggal Quotation", type: "date", required: true, half: true },
  {
    key: "IDVendor",
    label: "Vendor",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/vendors", value: "id_vendor", label: "nama_vendor" },
  },
  {
    key: "PaymentType",
    label: "Payment Type",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/terms", value: "id_terms", label: "terms_name" },
  },
  { key: "ShippingAddress", label: "Alamat Pengiriman", half: true },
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
  { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];

const detailColumns: ColumnDef[] = [
  { key: "id_item", label: "Kode Item", className: "font-mono" },
  { key: "nama_item", label: "Nama Item" },
  { key: "quantity", label: "Qty", className: "text-right" },
  { key: "unit", label: "Unit" },
  { key: "price", label: "Harga", className: "text-right" },
  { key: "discount_percent", label: "Diskon %", className: "text-right" },
  { key: "total_price", label: "Total Harga", className: "text-right" },
  { key: "total_vat", label: "PPN", className: "text-right" },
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
  { key: "DiscountPercent", label: "Diskon %", type: "number", half: true },
  { key: "DiscountDecimal", label: "Diskon Nominal", type: "number", half: true },
  { key: "TotalPrice", label: "Total Harga", type: "number", auto: true, half: true },
  { key: "TotalVat", label: "Total PPN", type: "number", auto: true, half: true },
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

export default function PurchaseQuotationsPage() {
  return (
    <DocPage
      title="Purchase Quotation"
      apiPath="/purchase/quotations"
      idParam="IDPurchaseQuotation"
      listQuery={{ field1: "IDPurchaseQuotation", field2: "All" }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
    />
  );
}
