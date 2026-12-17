"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function PurchaseOrdersPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/purchase/orders/${encodeURIComponent(id)}`}
    />
  );

}
