"use client";

// Odoo-style record page: /items/00001-beras-pandan-wangi-5kg
// (id = everything before the first dash in the slug)
import { useParams } from "next/navigation";
import { RecordDetail } from "@/components/record_detail";
import { ItemGroupingCard } from "@/components/item_grouping_card";
import { ItemOpeningCard } from "@/components/item_opening_card";
import { ItemStockCard } from "@/components/item_stock_card";
import { idFromSlug } from "@/lib/slug";
import { ITEM_FORM_FIELDS } from "../fields";

export default function ItemDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const id = idFromSlug(slug);
  return (
    <RecordDetail
      apiPath="/items"
      id={id}
      backHref="/items"
      backLabel="Item"
      titleKey="nama_item"
      codeKey="id_item"
      table="item"
      formFields={ITEM_FORM_FIELDS}
      sections={[
        {
          title: "Stok (Service / Non-Inventory memang selalu 0)",
          fields: [
            { key: "current_qty", label: "Stok Sekarang", align: "right" },
            { key: "current_price", label: "HPP Rata-rata", align: "right" },
            { key: "current_total", label: "Nilai Stok", align: "right" },
          ],
        },
        {
          title: "Informasi Item",
          fields: [
            { key: "keterangan_item_type", label: "Tipe Item" },
            { key: "keterangan_inventory_part_type", label: "Part Type" },
            { key: "keterangan_item_unit", label: "Unit" },
            { key: "keterangan_time_unit", label: "Satuan Waktu" },
            { key: "warehouse_name", label: "Gudang Default" },
            { key: "nama_department", label: "Department" },
            { key: "default_standard_cost", label: "HPP Standar", align: "right" },
            { key: "delivery_lead_time", label: "Lead Time (hari)" },
            { key: "barcode_no", label: "Barcode", mono: true },
            { key: "sub_item_no", label: "Sub Item No", mono: true },
            { key: "deskripsi", label: "Deskripsi", wide: true },
          ],
        },
      ]}
      footer={
        <>
          <ItemStockCard idItem={id} />
          <ItemOpeningCard idItem={id} />
          <ItemGroupingCard idItem={id} />
        </>
      }
    />
  );
}
