"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function ItemTransfersPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/inventory/transfers/${encodeURIComponent(id)}`}
    />
  );

}
