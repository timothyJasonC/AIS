"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function PurchaseQuotationsPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/purchase/quotations/${encodeURIComponent(id)}`}
    />
  );

}
