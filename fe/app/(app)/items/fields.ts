// Form field definitions shared by the /items list dialog ("Tambah") and the
// inline edit on the slug page /items/[slug] — one source of truth.
import type { FieldDef } from "@/components/crud";

export const ITEM_FORM_FIELDS: FieldDef[] = [
  { key: "IDItem", label: "Kode Item (kosong = otomatis)", half: true },
  { key: "ItemName", label: "Nama Item", required: true, half: true },
  { key: "ItemType", label: "Tipe Item", type: "select", refCode: "00015", half: true },
  // Field stock cuma relevan utk item stok-able (Tipe = Inventory Part,
  // kode ref 00015-1) — Service/Non-Inventory tidak menyentuh gudang.
  {
    // Editable saat edit record: kalau angkanya beda dgn ledger, BE mengubah
    // delta jadi dokumen Item Adjustment auto-terotorisasi (core/stock path)
    // — current_qty TIDAK pernah ditulis langsung, ledger tetap konsisten.
    key: "StokSaatIni", label: "Stok Saat Ini (ubah = otomatis bikin Item Adjustment)",
    dataKey: "current_qty", type: "number",
    editOnly: true, half: true, showIf: { field: "ItemType", in: ["1", ""] },
  },
  {
    key: "StokAwal", label: "Stok Awal (hanya saat membuat item)", type: "number",
    half: true, showIf: { field: "ItemType", in: ["1", ""] },
  },
  { key: "InventoryPartType", label: "Part Type", type: "select", refCode: "00016", half: true },
  {
    key: "ItemUnit",
    label: "Unit",
    type: "select",
    optionsFrom: { path: "/setup/item-units", value: "kode", label: "keterangan" },
    half: true,
  },
  {
    key: "WarehouseID",
    label: "Gudang Default",
    type: "select",
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
    half: true,
  },
  {
    key: "DefaultDepartment",
    label: "Department",
    type: "select",
    optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
    half: true,
  },
  { key: "DefaultStandardCost", label: "HPP Standar", type: "number", half: true },
  { key: "DeliveryLeadTime", label: "Lead Time (hari)", type: "number", half: true },
  { key: "BarcodeNo", label: "Barcode", half: true },
  { key: "ItemDesc", label: "Deskripsi", type: "textarea" },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];
