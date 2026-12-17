"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function SalesQuotationPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/sales/quotations/${encodeURIComponent(id)}`}
    />
  );

}
