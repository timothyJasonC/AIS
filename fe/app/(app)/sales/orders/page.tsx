"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function SalesOrderPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/sales/orders/${encodeURIComponent(id)}`}
    />
  );

}
