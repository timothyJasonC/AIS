"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function ItemAdjustmentsPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/inventory/adjustments/${encodeURIComponent(id)}`}
    />
  );

}
