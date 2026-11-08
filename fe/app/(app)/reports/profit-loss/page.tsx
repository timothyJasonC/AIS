"use client";

// GET /api/profit-loss (be/app/routers/reports.py) — Odoo-style laba rugi:
// mutasi kelas 4 (pendapatan), 5 (HPP), 6 (beban) dalam rentang tanggal,
// dihitung dari selisih saldo jurnal master_transaksi. Kolom pembanding =
// periode sebelumnya dengan panjang rentang yang sama (compare=previous).

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button, DatePicker, Field, Select } from "@/components/ui";
import {
  AccountTable,
  FilterBar,
  ReportSheet,
  ReportTitle,
  SummaryLine,
  type ReportRow,
} from "@/components/report";

interface Section {
  label: string;
  rows: ReportRow[];
  total: number;
}

interface Summary {
  revenue: number;
  hpp: number;
  opex: number;
  gross: number;
  net: number;
}

interface Data {
  meta: { from: string; to: string; compare: string; prev_from: string | null; prev_to: string | null };
  sections: Section[];
  summary: {
    revenue: number;
    hpp: number;
    gross_profit: number;
    opex: number;
    net_profit: number;
  };
  prev_summary: Summary | null;
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function firstOfMonth(): string {
  const d = new Date();
  return iso(new Date(d.getFullYear(), d.getMonth(), 1));
}

function tglID(s: string | null): string {
  if (!s) return "";
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(`${s}T00:00:00`)
  );
}

export default function ProfitLossPage() {
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(iso(new Date()));
  const [compare, setCompare] = useState("previous");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Data>("/profit-loss", { query: { from, to, compare } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [from, to, compare]);

  useEffect(() => {
    load();
  }, [load]);

  const showPrev = compare !== "none";
  const s = data?.summary;
  const p = data?.prev_summary;

  return (
    <div>
      <FilterBar>
        <Field label="Dari Tanggal">
          <DatePicker value={from} onChange={setFrom} className="min-w-40" />
        </Field>
        <Field label="Sampai Tanggal">
          <DatePicker value={to} onChange={setTo} className="min-w-40" />
        </Field>
        <Field label="Perbandingan">
          <Select value={compare} onChange={(e) => setCompare(e.target.value)}>
            <option value="previous">Periode sebelumnya</option>
            <option value="none">Tanpa perbandingan</option>
          </Select>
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
          exportQuery={{ from, to, compare }}
          fileNameBase={`laba-rugi-${from}_${to}`}
        >
          <ReportTitle
            title={`LAPORAN LABA RUGI`}
            subtitle={`${tglID(data.meta.from)} – ${tglID(data.meta.to)}${
              showPrev && data.meta.prev_from
                ? ` · Pembanding ${tglID(data.meta.prev_from)} – ${tglID(data.meta.prev_to)}`
                : ""
            }`}
          />

          {data.sections.map((sec) => (
            <section key={sec.label} className="mb-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700 mb-1.5">
                {sec.label === "HARGA POKOK PENJUALAN"
                  ? "Harga Pokok Penjualan"
                  : sec.label === "PENDAPATAN"
                    ? "Pendapatan"
                    : "Beban Operasional"}
              </h2>
              <AccountTable rows={sec.rows} showPrev={showPrev} />
              <SummaryLine
                label={`Total ${sec.label === "HARGA POKOK PENJUALAN" ? "HPP" : sec.label.charAt(0) + sec.label.slice(1).toLowerCase()}`}
                value={sec.total}
                prev={
                  showPrev
                    ? sec.label === "PENDAPATAN"
                      ? p?.revenue
                      : sec.label === "HARGA POKOK PENJUALAN"
                        ? p?.hpp
                        : p?.opex
                    : undefined
                }
                showPrev={showPrev}
              />
            </section>
          ))}

          <SummaryLine
            label="Laba Kotor"
            value={s.gross_profit}
            prev={showPrev ? p?.gross : undefined}
            showPrev={showPrev}
          />
          <SummaryLine
            label="Laba Bersih"
            value={s.net_profit}
            prev={showPrev ? p?.net : undefined}
            showPrev={showPrev}
            strong
          />
        </ReportSheet>
      )}
    </div>
  );
}
