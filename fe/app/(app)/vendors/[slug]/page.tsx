"use client";

// Odoo-style record page: /vendors/00001-pt-sumber-rezeki
import { useParams } from "next/navigation";
import { RecordDetail } from "@/components/record_detail";
import { idFromSlug } from "@/lib/slug";
import { VENDOR_FORM_FIELDS } from "../fields";

export default function VendorDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const id = idFromSlug(slug);
  return (
    <RecordDetail
      apiPath="/vendors"
      id={id}
      backHref="/vendors"
      backLabel="Vendor"
      documentsPath={`/vendors/${encodeURIComponent(id)}/documents`}
      titleKey="nama_vendor"
      codeKey="id_vendor"
      table="vendor"
      formFields={VENDOR_FORM_FIELDS}
      sections={[
        {
          title: "Alamat",
          fields: [
            { key: "alamat", label: "Alamat", wide: true },
            { key: "dati2", label: "Dati II (Kode)", mono: true },
            { key: "kodepos", label: "Kodepos", mono: true },
            { key: "id_negara", label: "Negara (Kode)", mono: true },
          ],
        },
        {
          title: "Kontak",
          fields: [
            { key: "no_telp", label: "No. Telepon" },
            { key: "no_hp", label: "No. HP" },
            { key: "no_fax", label: "No. Fax" },
            { key: "email", label: "Email" },
            { key: "contact_person", label: "Contact Person" },
            { key: "webpage", label: "Website" },
            { key: "valuta", label: "Mata Uang Default", mono: true },
            { key: "deskripsi", label: "Deskripsi", wide: true },
          ],
        },
      ]}
    />
  );
}
