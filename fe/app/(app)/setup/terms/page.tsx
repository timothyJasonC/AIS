"use client";

// setup_terms CRUD (register_setup in be/app/routers/setup.py).
// Legacy quirk: setup_terms_delete SP never existed -> BE exposes no DELETE,
// so canDelete=false here too (rows stay; PROGRESS §5). No status_aktif column.

import { EntityCrudPage } from "@/components/crud";

export default function TermsPage() {
  return (
    <EntityCrudPage
      title="Payment Terms"
      description="Syarat pembayaran (term of payment) untuk sales/purchase"
      apiPath="/setup/terms"
      idParam="IDTerms"
      listQuery={{ field2: "All" }}
      columns={[
        { key: "id_terms", label: "Kode", className: "font-mono" },
        { key: "terms_name", label: "Nama Terms" },
        { key: "if_paid_within", label: "Bayar Dalam (hari)", className: "text-right" },
        { key: "discount", label: "Diskon %", className: "text-right" },
        { key: "net_due_in", label: "Jatuh Tempo (hari)", className: "text-right" },
        { key: "cash_on_delivery", label: "COD", className: "text-center" },
      ]}
      formFields={[
        { key: "IDTerms", label: "Kode Terms", half: true },
        { key: "TermsName", label: "Nama Terms", required: true, half: true },
        { key: "IfPaidWithin", label: "Potongan Jika Bayar Dalam (hari)", type: "number", half: true },
        { key: "Discount", label: "Besaran Diskon %", type: "number", half: true },
        { key: "NetDueIn", label: "Jatuh Tempo (hari)", type: "number", half: true },
        { key: "CashOnDelivery", label: "Cash on Delivery (1/0)", type: "number", half: true },
        { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
      ]}
      canDelete={false}
    />
  );
}
