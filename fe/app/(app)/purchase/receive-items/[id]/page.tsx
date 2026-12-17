"use client";

import { useParams } from "next/navigation";
import { DocDetailView } from "@/components/doc_detail";
import { spec } from "../spec";

// Slug = id dokumen (pola /journal/[pkg] & /sales/invoices/[id]) — URL bisa
// di-share dan di-refresh; view record hidup di components/doc_detail.tsx.
export default function PurchaseReceiveItemsDetailPage() {
  const params = useParams<{ id: string }>();
  return <DocDetailView {...spec} id={decodeURIComponent(params.id)} />;
}
