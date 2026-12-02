"use client";

// GET /api/profit-loss (be/app/routers/reports.py) — Laba Rugi AKUMULASI
// tahun berjalan, gaya buku besar (adjustment 2026-11-21): inquiry tunggal
// satu tanggal — window selalu 1 Januari s.d. tanggal itu. Baris akun punya
// kolom Debit/Kredit (mutasi window) + Saldo (net) dan bisa di-expand ke
// baris jurnal (GET /profit-loss/lines) seperti buku besar Odoo.

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button, DatePicker, Field } from "@/components/ui";
import { JournalSelect } from "@/components/journal";
import {
  FilterBar,
  GLTable,
  type GLRow,
  ReportSheet,
  ReportTitle,
  SummaryLine,
} from "@/components/report";

interface Section {
  label: string;
  rows: GLRow[];
  total: number;
  total_debit: number;
  total_credit: number;
}

interface Data {
  meta: { from: string; to: string; window_from: string };
  sections: Section[];
  summary: {
    revenue: number;
    hpp: number;
    gross_profit: number;
    opex: number;
    net_profit: number;
  };
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function tglID(s: string | null): string {
  if (!s) return "";
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(`${s}T00:00:00`)
  );
}

const SECTION_LABEL: Record<string, string> = {
  PENDAPATAN: "Pendapatan",
  "HARGA POKOK PENJUALAN": "Harga Pokok Penjualan",
  BEBAN: "Beban Operasional",
};

const TOTAL_LABEL: Record<string, string> = {
  PENDAPATAN: "Total Pendapatan",
  "HARGA POKOK PENJUALAN": "Total HPP",
  BEBAN: "Total Beban Operasional",
};

export default function ProfitLossPage() {
  // inquiry tunggal — awal periode otomatis 1 Januari tahun tanggal tsb
  const [to, setTo] = useState(iso(new Date()));
  // filter jurnal (addition 2026-12-02) — kosong = semua jurnal
  const [journal, setJournal] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Data>("/profit-loss", { query: { to, journal } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [to, journal]);

  useEffect(() => {
    load();
  }, [load]);

  const s = data?.summary;

  return (
    <div>
      <FilterBar>
        <Field label="Sampai Tanggal (akumulasi 1 Januari)">
          <DatePicker value={to} onChange={setTo} className="min-w-40" />
        </Field>
        <Field label="Journal">
          <JournalSelect value={journal} onChange={setJournal} className="min-w-48" />
        </Field>
        <Button onClick={load} disabled={loading} className="mt-6">
          {loading ? "Memuat…" : "Terapkan"}
        </Button>
      </FilterBar>

      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
          {error}
        </div>
      )}

      {data && s && (
        <ReportSheet
          exportPath="/profit-loss"
          exportQuery={{ to, journal }}
          fileNameBase={`laba-rugi-${data.meta.from}_${to}`}
        >
          <ReportTitle
            title="LAPORAN LABA RUGI"
            subtitle={`Akumulasi ${tglID(data.meta.from)} s.d. ${tglID(data.meta.to)}${journal ? ` · Jurnal ${journal}` : ""}`}
          />

          {data.sections.map((sec) => (
            <section key={sec.label} className="mb-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700 mb-1.5">
                {SECTION_LABEL[sec.label] ?? sec.label}
              </h2>
              <GLTable
                key={`${sec.label}-${to}-${journal}`}
                rows={sec.rows}
                linesPath="/profit-loss/lines"
                lineQuery={{ to, journal }}
              />
              <SummaryLine label={TOTAL_LABEL[sec.label] ?? `Total ${sec.label}`} value={sec.total} />
            </section>
          ))}

          <SummaryLine label="Laba Kotor" value={s.gross_profit} />
          <SummaryLine label="Laba Bersih" value={s.net_profit} strong />
        </ReportSheet>
      )}
    </div>
  );
}
