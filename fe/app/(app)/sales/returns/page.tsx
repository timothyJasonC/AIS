"use client";

import { DocPage } from "@/components/doc";

export default function SalesReturnPage() {
  return (
    <DocPage
      title="Sales Return"
      apiPath="/sales/returns"
      idParam="IDSalesReturn"
      listQuery={{ field1: "IDSalesReturn", field2: "All" }}
      chainSource={{ refField: "IDTransactionInvoice", apiPath: "/sales/invoices" }}
      headerColumns={[
        { key: "id_sales_return", label: "Return No.", className: "font-mono" },
        { key: "sales_return_date", label: "Date" },
        { key: "id_transaction_invoice", label: "Invoice No.", className: "font-mono" },
        { key: "customer_name", label: "Customer" },
        { key: "subtotal", label: "Subtotal", className: "text-right" },
        { key: "total_vat", label: "Vat Total", className: "text-right" },
        { key: "grand_total", label: "Grand Total", className: "text-right font-semibold" },
      ]}
      headerFields={[
        { key: "IDSalesReturn", label: "Sales Return No. (kosong = otomatis)", readOnly: true, half: true },
        {
          key: "IDTransactionInvoice",
          label: "Sales Invoice No.",
          type: "select",
          half: true,
          optionsFrom: {
            path: "/sales/invoices",
            value: "id_transaction_invoice",
            label: "id_transaction_invoice",
          },
        },
        { key: "SalesReturnDate", label: "Date", type: "date", required: true, half: true },
        {
          key: "IDCustomer",
          label: "Customer",
          type: "select",
          required: true,
          half: true,
          optionsFrom: { path: "/customers", value: "id_customer", label: "nama_customer" },
        },
        { key: "Address", label: "Address", type: "textarea" },
        { key: "AddressQuote", label: "Quote To", type: "textarea" },
        { key: "DiscountPercent", label: "Discount (%)", type: "number", half: true },
        { key: "DiscountDecimal", label: "Discount", type: "number", half: true },
        { key: "Vat", label: "Vat (%)", type: "number", half: true },
        { key: "IncludePPN", label: "Include PPN", type: "checkbox", half: true },
        { key: "TaxDocumentNo", label: "Tax Document No", half: true },
        { key: "TaxInvoiceDate", label: "Tax Invoice Date", type: "date", half: true },
        { key: "TaxInvoiceNo", label: "Tax Invoice No", half: true },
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
        { key: "TotalPrice", label: "Total Price", type: "number", auto: true, half: true },
        { key: "TotalVat", label: "Vat Total", type: "number", auto: true, half: true },
        { key: "ItemCost", label: "Item Cost", type: "number", half: true },
        {
          key: "IDWarehouse",
          label: "Warehouse",
          type: "select",
          half: true,
          optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
        },
        {
          key: "IDDepartment",
          label: "Department",
          type: "select",
          half: true,
          optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
        },
        { key: "Taxable", dataKey: "vat", label: "Taxable", type: "checkbox", half: true },
        { key: "TaxRate", label: "Tax Rate (%)", type: "number", half: true },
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
