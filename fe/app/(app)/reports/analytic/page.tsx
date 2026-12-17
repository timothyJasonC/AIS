"use client";

// GET /api/reports/analytic (be/app/routers/reports.py) — biaya procurement
// per analytic account. Commitment = baris Purchase Order (item + biaya lain)
// terotorisasi dgn tanggal PO dalam rentang; Aktual = baris Purchase Invoice
// terotorisasi dgn tanggal invoice dalam rentang. Nominal bersih PPN. Baris
// tanpa tag masuk bucket "(belum di-tag)". Purchase return belum mengurangi
// aktual di v1.

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button, DatePicker, Field } from "@/components/ui";
import { FilterBar, ReportSheet, ReportTitle, money } from "@/components/report";

interface Row {
  id_analytic_account: string;
  nama_analytic_account: string;
  commitment: number;
  actual: number;
  variance: number;
}

interface Data {
  meta: { from: string; to: string };
  rows: Row[];
  totals: { commitment: number; actual: number; variance: number };
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function firstOfYear(): string {
  return iso(new Date(new Date().getFullYear(), 0, 1));
}

function tglID(s: string): string {
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(`${s}T00:00:00`)
  );
}

export default function AnalyticReportPage() {
  const [from, setFrom] = useState(firstOfYear());
  const [to, setTo] = useState(iso(new Date()));
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Data>("/reports/analytic", { query: { from, to } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const moneyCls = "text-right font-mono tabular-nums py-1.5";

  return (
    <div>
      <FilterBar>
        <Field label="Dari Tanggal">
          <DatePicker value={from} onChange={setFrom} className="min-w-40" />
        </Field>
        <Field label="Sampai Tanggal">
          <DatePicker value={to} onChange={setTo} className="min-w-40" />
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

      {data && (
        <ReportSheet
          exportPath="/reports/analytic"
          exportQuery={{ from, to }}
          fileNameBase={`analitik-${from}_${to}`}
        >
          <ReportTitle
            title="LAPORAN ANALITIK PEMBELIAN"
            subtitle={`${tglID(data.meta.from)} – ${tglID(data.meta.to)} · Commitment dari Purchase Order, Aktual dari Purchase Invoice (terotorisasi, bersih PPN)`}
          />

          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-200">
                <th className="text-left py-1.5 font-medium">Analitik</th>
                <th className="text-right py-1.5 font-medium">Commitment</th>
                <th className="text-right py-1.5 font-medium">Aktual</th>
                <th className="text-right py-1.5 font-medium">Selisih</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    Belum ada dokumen pembelian ber-analytic pada periode ini.
                  </td>
                </tr>
              )}
              {data.rows.map((r) => (
                <tr key={r.id_analytic_account || "(none)"} className="border-b border-slate-100">
                  <td className="py-1.5 text-slate-700">
                    {r.nama_analytic_account}
                    {r.id_analytic_account && (
                      <span className="text-[11px] text-slate-400 font-mono ml-1">{r.id_analytic_account}</span>
                    )}
                  </td>
                  <td className={`${moneyCls} text-slate-700`}>{money(r.commitment)}</td>
                  <td className={`${moneyCls} text-slate-700`}>{money(r.actual)}</td>
                  <td className={`${moneyCls} ${r.variance < 0 ? "text-red-600" : "text-slate-500"}`}>
                    {money(r.variance)}
                  </td>
                </tr>
              ))}
            </tbody>
            {data.rows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-300 text-sm font-semibold text-slate-900">
                  <td className="py-2">TOTAL</td>
                  <td className={`${moneyCls} font-mono tabular-nums`}>{money(data.totals.commitment)}</td>
                  <td className={`${moneyCls} font-mono tabular-nums`}>{money(data.totals.actual)}</td>
                  <td className={`${moneyCls} font-mono tabular-nums`}>{money(data.totals.variance)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </ReportSheet>
      )}
    </div>
  );
}
