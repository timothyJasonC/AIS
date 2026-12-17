"use client";

import { DocPage } from "@/components/doc";
import { spec } from "./spec";

export default function DeliveryOrderPage() {
  return (
    <DocPage
      {...spec}
      detailHref={(id) => `/sales/delivery-orders/${encodeURIComponent(id)}`}
    />
  );

}
