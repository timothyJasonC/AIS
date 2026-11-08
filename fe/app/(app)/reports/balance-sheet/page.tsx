"use client";

// GET /api/balance-sheet (be/app/routers/reports.py) — Odoo-style neraca:
// saldo per akun dihitung kumulatif dari jurnal master_transaksi (status=1)
// terhadap tree COA. Kolom "Saldo Awal" = saldo per 31 Des tahun sebelumnya
// (compare=year). Laba tahun berjalan yang belum ditutup tampil sebagai baris
// penyeimbang di MODAL, persis seperti "Unallocated Earnings" di Odoo.

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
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
  total_prev: number | null;
}

interface Data {
  meta: { as_of: string; opening_as_of: string | null; compare: string };
  sections: Section[];
  totals: {
    total_aset: number;
    total_kewajiban_modal: number;
    balanced: boolean;
    total_aset_prev: number | null;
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

export default function BalanceSheetPage() {
  const [asOf, setAsOf] = useState(iso(new Date()));
  const [compare, setCompare] = useState("year");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Data>("/balance-sheet", { query: { as_of: asOf, compare } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [asOf, compare]);

  useEffect(() => {
    load();
  }, [load]);

  const showPrev = compare !== "none";
  const aset = data?.sections.find((s) => s.label === "ASET");
  const others = (data?.sections ?? []).filter((s) => s.label !== "ASET");

  return (
    <div>
      <FilterBar>
        <Field label="Per Tanggal">
          <DatePicker value={asOf} onChange={setAsOf} className="min-w-40" />
        </Field>
        <Field label="Perbandingan">
          <Select value={compare} onChange={(e) => setCompare(e.target.value)}>
            <option value="year">Saldo Awal (31 Des thn sebelumnya)</option>
            <option value="none">Tanpa perbandingan</option>
          </Select>
        </Field>
        <Button onClick={load} disabled={loading} className="mt-6">
          {loading ? "Memuat…" : "Terapkan"}
        </Button>
        {data && (
          <span
            className={`mt-6 ml-auto flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-sm border ${
              data.totals.balanced
                ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                : "text-red-700 bg-red-50 border-red-200"
            }`}
          >
            {data.totals.balanced ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            {data.totals.balanced ? "Neraca seimbang" : "Neraca TIDAK seimbang"}
          </span>
        )}
      </FilterBar>

      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
          {error}
        </div>
      )}

      {data && (
        <ReportSheet
          exportPath="/balance-sheet"
          exportQuery={{ as_of: asOf, compare }}
          fileNameBase={`neraca-${asOf}`}
        >
          <ReportTitle
            title="NERACA"
            subtitle={`Per ${tglID(data.meta.as_of)}${
              showPrev && data.meta.opening_as_of ? ` · Saldo awal per ${tglID(data.meta.opening_as_of)}` : ""
            }`}
          />

          {aset && (
            <section className="mb-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700 mb-1.5">Aset</h2>
              <AccountTable rows={aset.rows} showPrev={showPrev} />
              <SummaryLine
                label="Total Aset"
                value={aset.total}
                prev={aset.total_prev ?? undefined}
                showPrev={showPrev}
                strong
              />
            </section>
          )}

          {others.map((s) => (
            <section key={s.label} className="mb-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700 mb-1.5">
                {s.label === "KEWAJIBAN" ? "Kewajiban" : "Modal"}
              </h2>
              <AccountTable rows={s.rows} showPrev={showPrev} />
            </section>
          ))}

          <SummaryLine
            label="Total Kewajiban dan Modal"
            value={data.totals.total_kewajiban_modal}
            prev={
              showPrev
                ? (others.reduce((a, s) => a + (s.total_prev ?? 0), 0) ?? undefined)
                : undefined
            }
            showPrev={showPrev}
            strong
          />
        </ReportSheet>
      )}
    </div>
  );
}
