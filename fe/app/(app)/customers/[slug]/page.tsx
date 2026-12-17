"use client";

// Odoo-style record page: /customers/00001-pt-maju-jaya
import { useParams } from "next/navigation";
import { RecordDetail } from "@/components/record_detail";
import { idFromSlug } from "@/lib/slug";
import { CUSTOMER_FORM_FIELDS } from "../fields";

export default function CustomerDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const id = idFromSlug(slug);
  return (
    <RecordDetail
      apiPath="/customers"
      id={id}
      backHref="/customers"
      backLabel="Customer"
      documentsPath={`/customers/${encodeURIComponent(id)}/documents`}
      titleKey="nama_customer"
      codeKey="id_customer"
      table="customer"
      formFields={CUSTOMER_FORM_FIELDS}
      sections={[
        {
          title: "Kontak",
          fields: [
            { key: "phone_customer", label: "Telepon" },
            { key: "hp_customer", label: "No. HP" },
            { key: "fax_customer", label: "No. Fax" },
            { key: "email_customer", label: "Email" },
            { key: "web_customer", label: "Website" },
            { key: "default_currency", label: "Mata Uang Default", mono: true },
          ],
        },
        {
          title: "Alamat Penagihan",
          fields: [
            { key: "billing_address", label: "Alamat", wide: true },
            { key: "billing_area", label: "Area (Kode)", mono: true },
            { key: "billing_postall_code", label: "Kodepos", mono: true },
            { key: "billing_country", label: "Negara (Kode)", mono: true },
          ],
        },
        {
          title: "Alamat Pengiriman & Penjualan",
          fields: [
            { key: "delivery_address", label: "Alamat", wide: true },
            { key: "delivery_area", label: "Area (Kode)", mono: true },
            { key: "delivery_postall_code", label: "Kodepos", mono: true },
            { key: "delivery_country", label: "Negara (Kode)", mono: true },
            { key: "default_sales_discount", label: "Diskon Default", align: "right" },
            { key: "default_sales_desc", label: "Deskripsi Penjualan Default" },
            { key: "deskripsi", label: "Deskripsi", wide: true },
          ],
        },
      ]}
    />
  );
}
