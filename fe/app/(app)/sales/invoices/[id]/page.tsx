"use client";

import { useParams } from "next/navigation";
import { InvoiceDetailView } from "@/components/invoice_detail";

// Slug = id_transaction_invoice (kode dokumen, mis. SI001) — URL bisa di-share
// dan di-refresh, mengikuti pola /journal/[pkg].
export default function SalesInvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  return <InvoiceDetailView kind="sales" id={decodeURIComponent(params.id)} />;
}
