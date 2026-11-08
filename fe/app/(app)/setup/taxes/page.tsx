"use client";

import { EntityCrudPage } from "@/components/crud";

export default function TaxesPage() {
  return (
    <EntityCrudPage
      title="Pajak"
      description="Setup kode pajak"
      apiPath="/setup/taxes"
      idParam="TaxCode"
      listQuery={{ field1: "TaxCode", field2: "All" }}
      columns={[
        { key: "tax_code", label: "Kode Pajak", className: "font-mono" },
        { key: "tax_name", label: "Nama Pajak" },
        { key: "tax_rate", label: "Tarif (%)", className: "text-right" },
        { key: "deskripsi", label: "Deskripsi" },
        { key: "account_name_sales_tax", label: "Akun Pajak Penjualan" },
        { key: "account_name_purchase_tax", label: "Akun Pajak Pembelian" },
      ]}
      formFields={[
        { key: "TaxCode", label: "Kode Pajak", required: true, half: true },
        { key: "TaxName", label: "Nama Pajak", required: true, half: true },
        { key: "TaxRate", label: "Tarif (%)", type: "number", half: true },
        {
          key: "SalesTaxAccount",
          label: "Akun Pajak Penjualan",
          type: "select",
          optionsFrom: { path: "/setup/gl-accounts", value: "account_no", label: "account_name" },
          half: true,
        },
        {
          key: "PurchaseTaxAccount",
          label: "Akun Pajak Pembelian",
          type: "select",
          optionsFrom: { path: "/setup/gl-accounts", value: "account_no", label: "account_name" },
          half: true,
        },
        { key: "DeskripsiTaxes", label: "Deskripsi", type: "textarea" },
      ]}
    />
  );
}
