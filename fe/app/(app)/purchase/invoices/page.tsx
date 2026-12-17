"use client";

import { DocPage } from "@/components/doc";
import { purchaseInvoiceSpec } from "@/components/invoice_specs";

// Klik baris -> route slug /purchase/invoices/{id} (halaman detail ala referensi,
// panel ringkasan/pembayaran/jurnal ikut masuk halaman, bukan komponen inline).
export default function PurchaseInvoicesPage() {
  return (
    <DocPage
      {...purchaseInvoiceSpec}
      detailHref={(id) => `/purchase/invoices/${encodeURIComponent(id)}`}
    />
  );
}
