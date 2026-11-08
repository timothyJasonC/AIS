"use client";

import { EntityCrudPage } from "@/components/crud";

export default function DepartmentsPage() {
  return (
    <EntityCrudPage
      title="Department"
      description="Setup department"
      apiPath="/setup/departments"
      idParam="IDDepartment"
      listQuery={{ field1: "IDDepartment", field2: "All" }}
      columns={[
        { key: "id_department", label: "Kode", className: "font-mono" },
        { key: "nama_department", label: "Nama Department" },
        { key: "nama_department_parent", label: "Parent" },
        { key: "department_head", label: "Kepala" },
        { key: "department_sector", label: "Sektor" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "IDDepartment", label: "Kode Department", half: true },
        { key: "NamaDepartment", label: "Nama Department", required: true, half: true },
        {
          key: "IDDepartmentParent",
          label: "Parent Department",
          type: "select",
          optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
          half: true,
        },
        { key: "DepartmentHead", label: "Kepala Department", half: true },
        { key: "DepartmentSector", label: "Sektor", half: true },
        { key: "DeskripsiDepartment", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
