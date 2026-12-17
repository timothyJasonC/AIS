"use client";

import { DocPage } from "@/components/doc";
import { salesInvoiceSpec } from "@/components/invoice_specs";

// SP family: transaction_invoice_* (shared with purchasing). The backend
// /sales/invoices router forces TransactionType=1, so the form does not send it.
// Klik baris -> route slug /sales/invoices/{id} (halaman detail ala referensi,
// panel ringkasan/pembayaran/jurnal ikut masuk halaman, bukan komponen inline).
export default function SalesInvoicePage() {
  return (
    <DocPage
      {...salesInvoiceSpec}
      detailHref={(id) => `/sales/invoices/${encodeURIComponent(id)}`}
    />
  );
}
