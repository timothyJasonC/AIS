"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function ItemOrdersPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/inventory/orders/${encodeURIComponent(id)}`}
    />
  );

}
