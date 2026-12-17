"use client";

import { useParams } from "next/navigation";
import { InvoiceDetailView } from "@/components/invoice_detail";

// Slug = id_transaction_invoice (kode dokumen) — pola sama dengan /journal/[pkg].
export default function PurchaseInvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  return <InvoiceDetailView kind="purchase" id={decodeURIComponent(params.id)} />;
}
