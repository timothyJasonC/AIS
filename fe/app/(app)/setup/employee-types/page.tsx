"use client";

// setup_employee_type CRUD (register_setup in be/app/routers/setup.py).
// NB: this table has no status_aktif column — AllAktif degrades to
// "authorized only", so the grid lists with field2=All and shows badges.

import { EntityCrudPage } from "@/components/crud";

export default function EmployeeTypesPage() {
  return (
    <EntityCrudPage
      title="Employee Type"
      description="Kategori karyawan (teknisi, administrasi, ...)"
      apiPath="/setup/employee-types"
      idParam="IDType"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "id_type", label: "Kode", className: "font-mono" },
        { key: "keterangan", label: "Nama Tipe" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "IDType", label: "Kode Tipe (kosong = isi manual)", half: true },
        { key: "Keterangan", label: "Nama Tipe", required: true, half: true },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
      ]}
      canDelete
    />
  );
}
