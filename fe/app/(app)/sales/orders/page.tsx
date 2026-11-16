"use client";

import { DocPage } from "@/components/doc";

export default function SalesOrderPage() {
  return (
    <DocPage
      otherFees
      title="Sales Order"
      apiPath="/sales/orders"
      idParam="IDSalesOrder"
      listQuery={{ field1: "IDSalesOrder", field2: "All" }}
      chainSource={{ refField: "IDSalesQuotation", apiPath: "/sales/quotations", linkCol: "id_sales_quotation" }}
      headerColumns={[
        { key: "id_sales_order", label: "Order No.", className: "font-mono" },
        { key: "sales_order_date", label: "Order Date" },
        { key: "id_sales_quotation", label: "Quote No.", className: "font-mono" },
        { key: "customer_name", label: "Customer" },
        { key: "payment_type_name", label: "Payment Type" },
        { key: "subtotal", label: "Subtotal", className: "text-right" },
        { key: "total_vat", label: "Vat Total", className: "text-right" },
        { key: "grand_total", label: "Grand Total", className: "text-right font-semibold" },
      ]}
      headerFields={[
        { key: "IDSalesOrder", label: "Sales Order No. (kosong = otomatis)", readOnly: true, half: true },
        {
          key: "IDSalesQuotation",
          label: "Sales Quotation No.",
          type: "select",
          half: true,
          optionsFrom: {
            path: "/sales/quotations",
            value: "id_sales_quotation",
            label: "id_sales_quotation",
          },
        },
        { key: "SalesOrderDate", label: "Order Date", type: "date", required: true, half: true },
        { key: "PONumber", label: "PO Number", half: true },
        { key: "ShipmentDate", label: "Shipment Date", type: "date", half: true },
        { key: "ShipmentVia", label: "Shipment Via", half: true },
        { key: "Fob", label: "FOB", type: "select", refCode: "00024", half: true },
        {
          key: "IDCustomer",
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
        { key: "Address", label: "Address", type: "textarea" },
        { key: "AddressQuote", label: "Quote To", type: "textarea" },
        { key: "DiscountPercent", label: "Discount (%)", type: "number", half: true },
        { key: "DiscountDecimal", label: "Discount", type: "number", half: true },
        { key: "Vat", label: "Vat (%)", type: "number", half: true },
        { key: "IncludePPN", label: "Include PPN", type: "checkbox", half: true },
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
        { key: "warehouse", label: "Warehouse", className: "font-mono" },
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
