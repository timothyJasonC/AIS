"use client";

import { EntityCrudPage } from "@/components/crud";
import { VENDOR_FORM_FIELDS } from "./fields";

export default function VendorsPage() {
  return (
    <EntityCrudPage
      title="Vendor"
      description="Master pemasok"
      apiPath="/vendors"
      idParam="IDVendor"
      table="vendor"
      detailBase="/vendors"
      detailNameKey="nama_vendor"
      listQuery={{ field1: "IDVendor", field2: "All" }}
      columns={[
        { key: "id_vendor", label: "Kode", className: "font-mono" },
        { key: "nama_vendor", label: "Nama Vendor" },
        { key: "alamat", label: "Alamat" },
        { key: "nama_dati2", label: "Dati II" },
        { key: "no_telp", label: "Telepon" },
        { key: "email", label: "Email" },
        { key: "contact_person", label: "Contact Person" },
        { key: "valuta", label: "Mata Uang" },
      ]}
      formFields={VENDOR_FORM_FIELDS}
    />
  );
}
