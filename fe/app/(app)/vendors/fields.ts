// Form field definitions shared by the /vendors list dialog and the inline
// edit on /vendors/[slug] — one source of truth.
import type { FieldDef } from "@/components/crud";

export const VENDOR_FORM_FIELDS: FieldDef[] = [
  { key: "IDVendor", label: "Kode Vendor (kosong = otomatis)", half: true },
  { key: "NamaVendor", label: "Nama Vendor", required: true, half: true },
  { key: "AlamatVendor", label: "Alamat" },
  { key: "Dati2Vendor", label: "Dati II", type: "select", half: true,
    optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "dati2" } } },
  { key: "KodeposVendor", label: "Kodepos", half: true },
  { key: "IDNegara", label: "Negara", type: "select", half: true,
    optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "negara" } } },
  { key: "NoTelp", label: "No. Telepon", half: true },
  { key: "NoHP", label: "No. HP", half: true },
  { key: "NoFax", label: "No. Fax", half: true },
  { key: "EmailVendor", label: "Email", half: true },
  { key: "ContactPerson", label: "Contact Person", half: true },
  { key: "WebpageVendor", label: "Website", half: true },
  { key: "DefaultCurrency", label: "Mata Uang Default", type: "select", half: true,
    optionsFrom: { path: "/setup/lookups", value: "kode", label: "keterangan", query: { name: "valuta" } } },
  { key: "DeskripsiVendor", label: "Deskripsi", type: "textarea" },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];
