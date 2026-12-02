"use client";

// Jurnal (Odoo-style, addition 2026-12-02): pemilih master /setup/journals
// yang dipakai bersama oleh form dokumen (kosong = pakai mapping default per
// kode transaksi) dan filter laporan (kosong = semua jurnal). Baca master
// setup lintas modul sudah pola yang ada (gl-accounts dipakai form jurnal/
// pembayaran), jadi tidak perlu endpoint baru.

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Select } from "@/components/ui";

export interface JournalOption {
  journal_code: string;
  journal_name: string;
}

// master kecil + jarang berubah: satu fetch per sesi dipakai bersama
let cached: JournalOption[] | null = null;

export function useJournals(): JournalOption[] {
  const [opts, setOpts] = useState<JournalOption[]>(cached ?? []);
  useEffect(() => {
    if (cached) return;
    api<{ rows: JournalOption[] }>("/setup/journals", {
      query: { field2: "AllAktif", page_size: 100 },
    })
      .then((d) => {
        cached = d.rows;
        setOpts(d.rows);
      })
      .catch(() => {}); // tanpa akses setup: daftar kosong, halaman tetap jalan
  }, []);
  return opts;
}

export function JournalSelect({
  value,
  onChange,
  emptyLabel = "Semua Jurnal",
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  emptyLabel?: string;
  className?: string;
}) {
  const opts = useJournals();
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      <option value="">{emptyLabel}</option>
      {opts.map((o) => (
        <option key={o.journal_code} value={o.journal_code}>
          {o.journal_code} — {o.journal_name}
        </option>
      ))}
    </Select>
  );
}
