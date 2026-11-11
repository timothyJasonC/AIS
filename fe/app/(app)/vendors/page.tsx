"use client";

import { EntityCrudPage } from "@/components/crud";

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
      formFields={[
        { key: "IDVendor", label: "Kode Vendor (kosong = otomatis)", half: true },
        { key: "NamaVendor", label: "Nama Vendor", required: true, half: true },
        { key: "AlamatVendor", label: "Alamat" },
        { key: "Dati2Vendor", label: "Dati II", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "dati2" } } },
        { key: "KodeposVendor", label: "Kodepos", half: true },
        { key: "IDNegara", label: "Negara", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "negara" } } },
        { key: "NoTelp", label: "No. Telepon", half: true },
        { key: "NoHP", label: "No. HP", half: true },
        { key: "NoFax", label: "No. Fax", half: true },
        { key: "EmailVendor", label: "Email", half: true },
        { key: "ContactPerson", label: "Contact Person", half: true },
        { key: "WebpageVendor", label: "Website", half: true },
        { key: "DefaultCurrency", label: "Mata Uang Default", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "valuta" } } },
        { key: "DeskripsiVendor", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
