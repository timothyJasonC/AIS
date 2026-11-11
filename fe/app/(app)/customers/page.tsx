"use client";

import { EntityCrudPage } from "@/components/crud";

export default function CustomersPage() {
  return (
    <EntityCrudPage
      title="Customer"
      description="Master pelanggan"
      apiPath="/customers"
      idParam="IDCustomer"
      table="customer"
      detailBase="/customers"
      detailNameKey="nama_customer"
      listQuery={{ field1: "IDCustomer", field2: "All" }}
      columns={[
        { key: "id_customer", label: "Kode", className: "font-mono" },
        { key: "nama_customer", label: "Nama Customer" },
        { key: "phone_customer", label: "Telepon" },
        { key: "hp_customer", label: "HP" },
        { key: "email_customer", label: "Email" },
        { key: "default_currency", label: "Mata Uang" },
        { key: "nama_billing_area", label: "Area Penagihan" },
        { key: "nama_delivery_country", label: "Negara Pengiriman" },
      ]}
      formFields={[
        { key: "IDCustomer", label: "Kode Customer (kosong = otomatis)", half: true },
        { key: "NamaCustomer", label: "Nama Customer", required: true, half: true },
        { key: "PhoneCustomer", label: "No. Telepon", half: true },
        { key: "HpCustomer", label: "No. HP", half: true },
        { key: "FaxCustomer", label: "No. Fax", half: true },
        { key: "EmailCustomer", label: "Email", half: true },
        { key: "WebCustomer", label: "Website", half: true },
        { key: "DefaultCurrency", label: "Mata Uang Default", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "valuta" } } },
        { key: "BillingAddress", label: "Alamat Penagihan" },
        { key: "BillingArea", label: "Area Penagihan (Dati II)", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "dati2" } } },
        { key: "BillingPostallCode", label: "Kodepos Penagihan", half: true },
        { key: "BillingCountry", label: "Negara Penagihan", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "negara" } } },
        { key: "DeliveryAddress", label: "Alamat Pengiriman" },
        { key: "DeliveryArea", label: "Area Pengiriman (Dati II)", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "dati2" } } },
        { key: "DeliveryPostallCode", label: "Kodepos Pengiriman", half: true },
        { key: "DeliveryCountry", label: "Negara Pengiriman", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "negara" } } },
        { key: "DefaultSalesDiscount", label: "Diskon Default", type: "number", half: true },
        { key: "DefaultSalesDescription", label: "Deskripsi Penjualan Default", half: true },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
