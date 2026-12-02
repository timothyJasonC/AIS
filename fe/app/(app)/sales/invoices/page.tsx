"use client";

import { DocPage } from "@/components/doc";

// SP family: transaction_invoice_* (shared with purchasing). The backend
// /sales/invoices router forces TransactionType=1, so the form does not send it.
export default function SalesInvoicePage() {
  return (
    <DocPage
      otherFees
      title="Sales Invoice"
      apiPath="/sales/invoices"
      idParam="IDTransactionInvoice"
      listQuery={{ field1: "IDTransactionInvoice", field2: "All" }}
      chainSource={{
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
      }}
      headerColumns={[
        { key: "id_transaction_invoice", label: "Invoice No.", className: "font-mono" },
        { key: "transaction_invoice_date", label: "Invoice Date" },
        { key: "po_and_invoice_number", label: "PO/Invoice No." },
        { key: "customer_name", label: "Customer" },
        { key: "payment_type_name", label: "Payment Type" },
        { key: "subtotal", label: "Subtotal", className: "text-right" },
        { key: "total_vat", label: "Vat Total", className: "text-right" },
        { key: "grand_total", label: "Grand Total", className: "text-right font-semibold" },
        { key: "total_paid", label: "Total Paid", className: "text-right" },
      ]}
      headerFields={[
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
      ]}
      detailColumns={[
        { key: "id_item", label: "Kode Item", className: "font-mono" },
        { key: "nama_item", label: "Item" },
        { key: "quantity", label: "Qty", className: "text-right" },
        { key: "nama_unit", label: "Unit" },
        { key: "price", label: "Price", className: "text-right" },
        { key: "discount_percent", label: "Discount", className: "text-right" },
        { key: "total_price", label: "Total", className: "text-right" },
      ]}
      detailFields={[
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
      ]}
    />
  );
}
