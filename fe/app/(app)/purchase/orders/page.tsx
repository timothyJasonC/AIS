"use client";

import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_purchase_order", label: "No. PO", className: "font-mono" },
  { key: "purchase_order_date", label: "Tanggal PO", className: "whitespace-nowrap" },
  { key: "shipment_date", label: "Tanggal Kirim", className: "whitespace-nowrap" },
  { key: "vendor_name", label: "Vendor" },
  { key: "payment_type_name", label: "Payment Type" },
  { key: "fob_name", label: "FOB" },
  { key: "grand_total", label: "Grand Total", className: "text-right" },
];

const headerFields: FieldDef[] = [
  { key: "PurchaseOrderDate", label: "Tanggal PO", type: "date", required: true, half: true },
  {
    key: "IDPurchaseQuotation",
    label: "No. Quotation",
    type: "select",
    half: true,
    optionsFrom: {
      path: "/purchase/quotations",
      value: "id_purchase_quotation",
      label: "id_purchase_quotation",
    },
  },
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
  { key: "quantity_received", label: "Diterima", className: "text-right" },
  { key: "unit", label: "Unit" },
  { key: "price", label: "Harga", className: "text-right" },
  { key: "discount_percent", label: "Diskon %", className: "text-right" },
  { key: "total_price", label: "Total Harga", className: "text-right" },
  { key: "total_vat", label: "PPN", className: "text-right" },
  {
    key: "nama_analytic_account",
    label: "Analytic",
    render: (d: any) => d.nama_analytic_account || d.id_analytic_account || "",
  },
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
  {
    key: "IDAnalyticAccount",
    label: "Analytic Account",
    type: "select",
    half: true,
    optionsFrom: {
      path: "/setup/analytic-accounts",
      value: "id_analytic_account",
      label: "nama_analytic_account",
    },
  },
];

export default function PurchaseOrdersPage() {
  return (
    <DocPage
      otherFees
      feeAnalytic={{ path: "/setup/analytic-accounts", valueKey: "id_analytic_account", labelKey: "nama_analytic_account" }}
      title="Purchase Order"
      apiPath="/purchase/orders"
      idParam="IDPurchaseOrder"
      listQuery={{ field1: "IDPurchaseOrder", field2: "All" }}
      chainSource={{ refField: "IDPurchaseQuotation", apiPath: "/purchase/quotations" }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
    />
  );
}
