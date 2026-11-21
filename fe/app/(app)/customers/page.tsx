"use client";

import { EntityCrudPage } from "@/components/crud";
import { CUSTOMER_FORM_FIELDS } from "./fields";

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
      formFields={CUSTOMER_FORM_FIELDS}
    />
  );
}
