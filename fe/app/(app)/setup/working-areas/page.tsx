"use client";

// setup_working_area CRUD (register_setup in be/app/routers/setup.py).
// Cabang-scoped (PK kantor+cabang+area), has status_aktif.

import { EntityCrudPage } from "@/components/crud";

export default function WorkingAreasPage() {
  return (
    <EntityCrudPage
      title="Working Area"
      description="Area kerja / wilayah penempatan"
      apiPath="/setup/working-areas"
      idParam="IDArea"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "id_area", label: "Kode", className: "font-mono" },
        { key: "nama_area", label: "Nama Area" },
        { key: "id_area_parent", label: "Area Induk", className: "font-mono" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "IDArea", label: "Kode Area", half: true },
        { key: "NamaArea", label: "Nama Area", required: true, half: true },
        {
          key: "IDAreaParent",
          label: "Area Induk",
          type: "select",
          half: true,
          optionsFrom: { path: "/setup/working-areas", value: "id_area", label: "nama_area", query: { field2: "All" } },
        },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
      canDelete
    />
  );
}
