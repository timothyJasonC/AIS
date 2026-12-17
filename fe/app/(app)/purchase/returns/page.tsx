"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function PurchaseReturnsPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/purchase/returns/${encodeURIComponent(id)}`}
    />
  );

}
