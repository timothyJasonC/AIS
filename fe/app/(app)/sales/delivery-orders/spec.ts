"use client";

import type { DocConfig } from "@/components/doc";

// Konfigurasi dokumen dipakai bersama: list (DocPage) + halaman slug
// /sales/delivery-orders/[id] (DocDetailView) — sesi 35.
export const spec: DocConfig = {
  title: "Delivery Order",
  apiPath: "/sales/delivery-orders",
  idParam: "IDDeliveryOrder",
  listQuery: { field1: "IDDeliveryOrder", field2: "All" },
  chainSource: { refField: "IDSalesOrder", apiPath: "/sales/orders", linkCol: "id_sales_order" },
  headerColumns: [
        { key: "id_delivery_order", label: "Delivery Order No.", className: "font-mono" },
        { key: "delivery_order_date", label: "Date" },
        { key: "id_sales_order", label: "Sales Order No.", className: "font-mono" },
        { key: "customer_name", label: "Customer" },
        { key: "fob_name", label: "FOB" },
        { key: "shipment_date", label: "Shipment Date" },
      ],
  headerFields: [
        { key: "IDDeliveryOrder", label: "Delivery Order No. (kosong = otomatis)", readOnly: true, half: true },
        {
          key: "IDSalesOrder",
          label: "Sales Order No.",
          type: "select",
          half: true,
          // legacy picker (SalesOrder search) used All, not AllAktif — an SO
          // can spawn several DOs (partial delivery), so don't hide consumed
          // rows; the BE consumed-mark only labels them 5 (partial) / 4 (full)
          optionsFrom: {
            path: "/sales/orders",
            value: "id_sales_order",
            label: "id_sales_order",
            query: { field2: "All" },
          },
        },
        { key: "DeliveryOrderDate", label: "Date", type: "date", required: true, half: true },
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
        { key: "Address", label: "Address", type: "textarea" },
        { key: "AddressQuote", label: "Quote To", type: "textarea" },
        { key: "Deskripsi", label: "Description", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ],
  detailColumns: [
        { key: "id_item", label: "Kode Item", className: "font-mono" },
        { key: "nama_item", label: "Item" },
        { key: "quantity", label: "Qty", className: "text-right" },
        { key: "nama_unit", label: "Unit" },
        { key: "nama_warehouse", label: "Warehouse" },
        { key: "so_total_price", label: "SO Total Price", className: "text-right" },
      ],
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
        { key: "Information", label: "Notes", half: true },
      ],
};

