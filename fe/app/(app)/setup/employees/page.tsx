"use client";

// setup_employee CRUD (register_setup in be/app/routers/setup.py).
// Negara & Dati II use the /setup/lookups pickers (ref_negara / ref_dati2).

import { EntityCrudPage } from "@/components/crud";

export default function EmployeesPage() {
  return (
    <EntityCrudPage
      title="Employee"
      description="Data induk karyawan"
      apiPath="/setup/employees"
      idParam="IDEmployee"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "id_employee", label: "Kode", className: "font-mono" },
        { key: "employee_name", label: "Nama" },
        { key: "employee_type", label: "Tipe", className: "font-mono" },
        { key: "no_telp", label: "Telepon" },
        { key: "no_hp", label: "HP" },
        { key: "email", label: "Email" },
      ]}
      formFields={[
        { key: "IDEmployee", label: "Kode Karyawan", half: true },
        { key: "EmployeeName", label: "Nama", required: true, half: true },
        {
          key: "EmployeeType",
          label: "Tipe Karyawan",
          type: "select",
          half: true,
          optionsFrom: { path: "/setup/employee-types", value: "id_type", label: "keterangan", query: { field2: "All" } },
        },
        { key: "Address", label: "Alamat" },
        {
          key: "Dati2",
          label: "Dati II (Wilayah)",
          type: "select",
          half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "dati2" } },
        },
        { key: "Kodepos", label: "Kodepos", half: true },
        {
          key: "IDNegara",
          label: "Negara",
          type: "select",
          half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "negara" } },
        },
        { key: "NoTelp", label: "No. Telepon", half: true },
        { key: "NoHP", label: "No. HP", half: true },
        { key: "Email", label: "Email", half: true },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
      canDelete
    />
  );
}
