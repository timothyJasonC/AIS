"use client";

// Master analytic account (tabel remake "analytic_account", bukan legacy) —
// penanda biaya per baris Purchase Order / Purchase Invoice. Mirrors
// /setup/departments: kantor-scoped, rows need Otorisasi before they show up
// in the document pickers (SearchSelect default field2=AllAktif).

import { EntityCrudPage } from "@/components/crud";

export default function AnalyticAccountsPage() {
  return (
    <EntityCrudPage
      title="Analytic Account"
      description="Penanda biaya untuk dokumen pembelian (PO / Purchase Invoice)"
      apiPath="/setup/analytic-accounts"
      idParam="IDAnalyticAccount"
      listQuery={{ field1: "IDAnalyticAccount", field2: "All" }}
      columns={[
        { key: "id_analytic_account", label: "Kode", className: "font-mono" },
        { key: "nama_analytic_account", label: "Nama" },
        { key: "deskripsi", label: "Deskripsi" },
      ]}
      formFields={[
        { key: "IDAnalyticAccount", label: "Kode", half: true },
        { key: "NamaAnalyticAccount", label: "Nama", required: true, half: true },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
        { key: "StatusAktif", label: "Status", type: "checkbox" },
      ]}
    />
  );
}
