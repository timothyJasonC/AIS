"use client";

import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";

const headerColumns: ColumnDef[] = [
  { key: "id_transaction_invoice", label: "No. Invoice", className: "font-mono" },
  { key: "po_and_invoice_number", label: "No. Invoice Vendor" },
  { key: "transaction_invoice_date", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "vendor_name", label: "Vendor" },
  { key: "payment_type_name", label: "Payment Type" },
  { key: "total_paid", label: "Dibayar", className: "text-right" },
  { key: "grand_total", label: "Grand Total", className: "text-right" },
];

const headerFields: FieldDef[] = [
  { key: "TransactionInvoiceDate", label: "Tanggal Invoice", type: "date", required: true, half: true },
  {
    key: "IDReferenceForm",
    label: "No. Referensi (PO/RI)",
    type: "select",
    half: true,
    dynamicFrom: {
      field: "ReferenceFormType",
      map: {
        PO: { path: "/purchase/orders", value: "id_purchase_order", label: "id_purchase_order" },
        RI: { path: "/purchase/receive-items", value: "id_receive_item", label: "id_receive_item" },
      },
    },
  },
  {
    key: "ReferenceFormType",
    label: "Tipe Referensi",
    type: "select",
    half: true,
    options: [
      { value: "PO", label: "Purchase Order" },
      { value: "RI", label: "Receive Item" },
    ],
  },
  { key: "POInvoiceNumber", dataKey: "po_and_invoice_number", label: "No. Invoice Vendor", half: true },
  {
    key: "IDCustomerAndVendor",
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
  // jurnal Odoo-style (2026-12-02) — kosong = mapping default kode PINV
  {
    key: "JournalCode",
    label: "Journal",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/journals", value: "journal_code", label: "journal_name" },
  },
  { key: "ShipmentDate", label: "Tanggal Pengiriman", type: "date", half: true },
  { key: "ShipmentVia", label: "Jalur Pengiriman", half: true },
  { key: "Fob", label: "FOB", type: "select", refCode: "00024", half: true },
  { key: "Address", label: "Alamat", half: true },
  { key: "AddressQuote", label: "Alamat (Kutipan)", half: true },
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
  { key: "TaxDocument", label: "No. Dokumen Pajak", half: true },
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
  { key: "warehouse", label: "Warehouse" },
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
    key: "ReferenceFormType",
    label: "Tipe Referensi",
    type: "select",
    half: true,
    options: [
      { value: "PO", label: "Purchase Order" },
      { value: "RI", label: "Receive Item" },
    ],
  },
  { key: "IDReferenceForm", label: "No. Referensi", half: true },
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
    key: "IDWarehouse",
    label: "Warehouse",
    type: "select",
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

export default function PurchaseInvoicesPage() {
  return (
    <DocPage
      otherFees
      feeAnalytic={{ path: "/setup/analytic-accounts", valueKey: "id_analytic_account", labelKey: "nama_analytic_account" }}
      title="Purchase Invoice"
      apiPath="/purchase/invoices"
      idParam="IDTransactionInvoice"
      listQuery={{ field1: "IDTransactionInvoice", field2: "All" }}
      chainSource={{
        refField: "IDReferenceForm",
        typeField: "ReferenceFormType",
        typeMap: { PO: "/purchase/orders", RI: "/purchase/receive-items" },
        // Receive Item line hanya menyimpan base_price; harga & pajak diambil dari
        //baris PO (po_*) atau harga vendor di master item — persis join
        //receive_item_item_details_display versi legacy.
        lineAlias: {
          Price: ["po_price", "po_default_price"],
          DiscountPercent: ["po_discount_percent"],
          DiscountDecimal: ["po_discount_decimal"],
          TaxRate: ["po_tax_rate"],
          TaxCode: ["po_tax_code"],
          Unit: ["po_unit"],
          // flag per-baris: RI gak nyimpen vat -> ambil dari baris PO (po_vat)
          Taxable: ["vat", "po_vat"],
          // tag analytic ikut "dibawa" dari baris PO (po_id_analytic_account
          // hasil PRICE_JOIN_COLS di doc_crud) kalau baris RI-nya kosong
          IDAnalyticAccount: ["po_id_analytic_account"],
        },
      }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
    />
  );
}
