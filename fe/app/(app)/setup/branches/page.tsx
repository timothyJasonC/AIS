"use client";

import { EntityCrudPage } from "@/components/crud";

export default function BranchesPage() {
  return (
    <EntityCrudPage
      title="Kantor Cabang"
      description="Setup kantor & cabang"
      apiPath="/setup/branches"
      idParam="IDCabang"
      listQuery={{ field1: "IDCabang", field2: "All" }}
      columns={[
        { key: "id_cabang", label: "Kode Cabang", className: "font-mono" },
        { key: "id_cabang_induk", label: "Induk", className: "font-mono" },
        { key: "nama_kantor", label: "Nama Kantor" },
        { key: "alamat", label: "Alamat" },
        { key: "kodepos", label: "Kodepos" },
        { key: "no_telp", label: "Telepon" },
        { key: "npwp", label: "NPWP" },
        { key: "nama_kepala_cabang", label: "Kepala Cabang" },
      ]}
      formFields={[
        // Kode cabang dialokasikan BE dari counter ref_sys 'CBG' (pola SP lama
        // setup_kantor_create, yang memang tidak punya param IDCabang).
        { key: "IDCabang", label: "Kode Cabang", auto: true, half: true },
        { key: "IDCabangInduk", label: "Kode Kantor Induk", half: true },
        { key: "NamaKantor", label: "Nama Kantor", required: true, half: true },
        { key: "AlamatKantor", label: "Alamat" },
        { key: "Dati2Kantor", label: "Dati II", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "dati2" } } },
        { key: "KodeposKantor", label: "Kodepos", half: true },
        { key: "IDNegara", label: "Negara", type: "select", half: true,
          optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "negara" } } },
        { key: "NPWPKantor", label: "NPWP", half: true },
        { key: "NoTelp", label: "No. Telepon", half: true },
        { key: "NoHp", label: "No. HP", half: true },
        { key: "NoFax", label: "No. Fax", half: true },
        { key: "EmailKantor", label: "Email", half: true },
        { key: "NamaKepalaCabang", label: "Nama Kepala Cabang", half: true },
        { key: "TglAktif", label: "Tanggal Aktif", type: "date", half: true },
        { key: "TglNonAktif", label: "Tanggal Non-Aktif", type: "date", half: true },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
