"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function ReceiveItemsPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/purchase/receive-items/${encodeURIComponent(id)}`}
    />
  );

}
