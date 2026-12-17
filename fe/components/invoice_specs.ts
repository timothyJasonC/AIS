// Konfigurasi dokumen Sales / Purchase Invoice — dipakai bersama oleh halaman
// list (DocPage) dan halaman detail slug /[id] (InvoiceDetailView) supaya form
// field, kolom grid, dan chain-copy tidak diduplikasi dua tempat.
// SP family: transaction_invoice_* (shared sales+purchase; BE memaksa
// TransactionType lewat router masing-masing).

import type { ChainSource } from "@/components/doc";
import type { ColumnDef, FieldDef } from "@/components/crud";

export interface InvoiceDocSpec {
  title: string;
  apiPath: string;
  idParam: string;
  listQuery: Record<string, string>;
  chainSource: ChainSource;
  headerColumns: ColumnDef[];
  headerFields: FieldDef[];
  detailColumns: ColumnDef[];
  detailFields: FieldDef[];
  detailTotals?: Record<string, string>;
  otherFees: boolean;
  feeAnalytic?: { path: string; valueKey: string; labelKey: string };
  // kode jurnal GL otomatis saat otorisasi (core/doc_crud.authorize_row)
  journalKode: "JINV" | "PINV";
  transactionType: 1 | 2;
}

export const salesInvoiceSpec: InvoiceDocSpec = {
  title: "Sales Invoice",
  apiPath: "/sales/invoices",
  idParam: "IDTransactionInvoice",
  listQuery: { field1: "IDTransactionInvoice", field2: "All" },
  journalKode: "JINV",
  transactionType: 1,
  otherFees: true,
  chainSource: {
    refField: "IDReferenceForm",
    typeField: "ReferenceFormType",
    typeMap: { SO: "/sales/orders", DO: "/sales/delivery-orders" },
    // A DO line has no money columns at all — the backend decorates them
    // with the SO line's values (so_*) and the item's default selling price,
    // exactly like the legacy delivery_order_item_details_display join.
    lineAlias: {
      Price: ["so_price", "so_default_price"],
      DiscountPercent: ["so_discount_percent"],
      DiscountDecimal: ["so_discount_decimal"],
      TaxRate: ["so_tax_rate"],
      TaxCode: ["so_tax_code"],
      Unit: ["so_unit"],
      // flag per-baris: DO gak nyimpen vat -> ambil dari baris SO (so_vat)
      Taxable: ["vat", "so_vat"],
    },
  },
  headerColumns: [
    { key: "id_transaction_invoice", label: "Invoice No.", className: "font-mono" },
    { key: "transaction_invoice_date", label: "Invoice Date" },
    { key: "po_and_invoice_number", label: "PO/Invoice No." },
    { key: "customer_name", label: "Customer" },
    { key: "payment_type_name", label: "Payment Type" },
    { key: "subtotal", label: "Subtotal", className: "text-right" },
    { key: "total_vat", label: "Vat Total", className: "text-right" },
    { key: "grand_total", label: "Grand Total", className: "text-right font-semibold" },
    { key: "total_paid", label: "Total Paid", className: "text-right" },
  ],
  headerFields: [
    { key: "IDTransactionInvoice", label: "Sales Invoice No. (kosong = otomatis)", readOnly: true, half: true },
    {
      key: "IDReferenceForm",
      label: "Reference Form No.",
      type: "select",
      half: true,
      dynamicFrom: {
        field: "ReferenceFormType",
        map: {
          SO: { path: "/sales/orders", value: "id_sales_order", label: "id_sales_order" },
          DO: { path: "/sales/delivery-orders", value: "id_delivery_order", label: "id_delivery_order" },
        },
      },
    },
    {
      key: "ReferenceFormType",
      label: "Reference Form Type",
      type: "select",
      half: true,
      options: [
        { value: "SO", label: "SO" },
        { value: "DO", label: "DO" },
      ],
    },
    { key: "TransactionInvoiceDate", label: "Invoice Date", type: "date", required: true, half: true },
    { key: "DueDate", label: "Jatuh Tempo", type: "date", half: true },
    { key: "POInvoiceNumber", dataKey: "po_and_invoice_number", label: "PO Number", half: true },
    { key: "ShipmentDate", label: "Shipment Date", type: "date", half: true },
    { key: "ShipmentVia", label: "Shipment Via", half: true },
    { key: "Fob", label: "FOB", type: "select", refCode: "00024", half: true },
    {
      key: "IDCustomerAndVendor",
      label: "Customer",
      type: "select",
      required: true,
      half: true,
      optionsFrom: { path: "/customers", value: "id_customer", label: "nama_customer" },
    },
    {
      key: "PaymentType",
      label: "Payment Terms",
      type: "select",
      half: true,
      optionsFrom: { path: "/setup/terms", value: "id_terms", label: "terms_name" },
    },
    // jurnal Odoo-style (2026-12-02) — kosong = mapping default kode JINV
    {
      key: "JournalCode",
      label: "Journal",
      type: "select",
      half: true,
      optionsFrom: { path: "/setup/journals", value: "journal_code", label: "journal_name" },
    },
    { key: "Address", label: "Address", type: "textarea" },
    { key: "AddressQuote", label: "Quote To", type: "textarea" },
    { key: "DiscountPercent", label: "Discount (%)", type: "number", half: true },
    { key: "DiscountDecimal", label: "Discount", type: "number", half: true },
    { key: "Vat", label: "Vat (%)", type: "number", half: true },
    { key: "IncludePPN", label: "Include PPN", type: "checkbox", half: true },
    { key: "TaxDocument", label: "Tax Document", half: true },
    { key: "TaxTransactionType", label: "Tax Transaction Type", half: true },
    { key: "TaxInvoiceDate", label: "Tax Invoice Date", type: "date", half: true },
    { key: "TaxInvoiceNo", label: "Tax Invoice No", half: true },
    { key: "TotalItem", label: "Total Item", type: "number", auto: true, half: true },
    { key: "TotalCost", label: "Total Cost", type: "number", auto: true, half: true },
    { key: "SubTotal", dataKey: "subtotal", label: "Subtotal", type: "number", auto: true, half: true },
    { key: "TotalVat", label: "Vat Total", type: "number", auto: true, half: true },
    { key: "GrandTotal", label: "Grand Total", type: "number", auto: true, half: true },
    { key: "Deskripsi", label: "Description", type: "textarea" },
    { key: "StatusAktif", label: "Status", type: "checkbox" },
  ],
  detailColumns: [
    { key: "id_item", label: "Kode Item", className: "font-mono" },
    { key: "nama_item", label: "Item" },
    { key: "quantity", label: "Qty", className: "text-right" },
    { key: "nama_unit", label: "Unit" },
    { key: "price", label: "Price", className: "text-right" },
    { key: "discount_percent", label: "Discount", className: "text-right" },
    { key: "total_vat", label: "Vat", className: "text-right" },
    { key: "total_price", label: "Total", className: "text-right" },
    { key: "item_cost", label: "Item Cost", className: "text-right" },
  ],
  detailTotals: {
    total_price: "Subtotal (Σ total_price)",
    total_vat: "PPN (Σ total_vat)",
    item_cost: "HPP (Σ item_cost)",
  },
  detailFields: [
    {
      key: "IDItem",
      label: "Item",
      type: "select",
      required: true,
      half: true,
      optionsFrom: { path: "/items", value: "id_item", label: "nama_item" },
    },
    { key: "Quantity", label: "Quantity", type: "number", required: true, half: true },
    {
      key: "Unit",
      label: "Unit",
      type: "select",
      half: true,
      optionsFrom: { path: "/setup/item-units", value: "kode", label: "keterangan" },
    },
    { key: "Price", label: "Price", type: "number", half: true },
    { key: "DiscountPercent", label: "Discount (%)", type: "number", half: true },
    { key: "DiscountDecimal", label: "Discount", type: "number", half: true },
    { key: "TotalVat", label: "Vat Total", type: "number", auto: true, half: true },
    { key: "TotalPrice", label: "Total Price", type: "number", auto: true, half: true },
    {
      key: "IDDepartment",
      label: "Department",
      type: "select",
      half: true,
      optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
    },
    {
      key: "IDWarehouse",
      label: "Warehouse",
      type: "select",
      half: true,
      optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
    },
    { key: "Taxable", dataKey: "vat", label: "Taxable", type: "checkbox", half: true },
    { key: "TaxRate", label: "Tax Rate (%)", type: "number", half: true },
    { key: "ItemCost", label: "Item Cost", type: "number", half: true },
    {
      key: "TaxCode",
      label: "Tax Code",
      type: "select",
      half: true,
      optionsFrom: { path: "/setup/taxes", value: "tax_code", label: "tax_name" },
    },
    { key: "Information", label: "Notes", half: true },
  ],
};

export const purchaseInvoiceSpec: InvoiceDocSpec = {
  title: "Purchase Invoice",
  apiPath: "/purchase/invoices",
  idParam: "IDTransactionInvoice",
  listQuery: { field1: "IDTransactionInvoice", field2: "All" },
  journalKode: "PINV",
  transactionType: 2,
  otherFees: true,
  feeAnalytic: { path: "/setup/analytic-accounts", valueKey: "id_analytic_account", labelKey: "nama_analytic_account" },
  chainSource: {
    refField: "IDReferenceForm",
    typeField: "ReferenceFormType",
    typeMap: { PO: "/purchase/orders", RI: "/purchase/receive-items" },
    // Receive Item line hanya menyimpan base_price; harga & pajak diambil dari
    // baris PO (po_*) atau harga vendor di master item — persis join
    // receive_item_item_details_display versi legacy.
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
  },
  headerColumns: [
    { key: "id_transaction_invoice", label: "No. Invoice", className: "font-mono" },
    { key: "po_and_invoice_number", label: "No. Invoice Vendor" },
    { key: "transaction_invoice_date", label: "Tanggal", className: "whitespace-nowrap" },
    { key: "vendor_name", label: "Vendor" },
    { key: "payment_type_name", label: "Payment Type" },
    { key: "total_paid", label: "Dibayar", className: "text-right" },
    { key: "grand_total", label: "Grand Total", className: "text-right" },
  ],
  headerFields: [
    { key: "TransactionInvoiceDate", label: "Tanggal Invoice", type: "date", required: true, half: true },
    { key: "DueDate", label: "Jatuh Tempo", type: "date", half: true },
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
  ],
  detailColumns: [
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
  ],
  detailFields: [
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
  ],
};
