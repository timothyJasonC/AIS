"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function SalesReturnPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/sales/returns/${encodeURIComponent(id)}`}
    />
  );

}
