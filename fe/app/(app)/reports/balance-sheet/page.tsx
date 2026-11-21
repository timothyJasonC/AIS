"use client";

// GET /api/balance-sheet (be/app/routers/reports.py) — Neraca gaya BUKU BESAR
// (adjustment 2026-11-21): satu tanggal inquiry — data diambil akumulasi
// sejak 1 Januari tahun tsb s.d. tanggal (kolom Debit/Kredit = mutasi window,
// Saldo = saldo kumulatif s/d tanggal). Baris akun bisa di-expand ke baris
// jurnal (GET /balance-sheet/lines) persis seperti buku besar Odoo. Laba
// tahun berjalan yang belum ditutup tetap jadi baris penyeimbang di MODAL.

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { api } from "@/lib/api";
import { Button, DatePicker, Field } from "@/components/ui";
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
  meta: { as_of: string; window_from: string };
  sections: Section[];
  totals: {
    total_aset: number;
    total_kewajiban_modal: number;
    balanced: boolean;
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
  ASET: "Aset",
  KEWAJIBAN: "Kewajiban",
  MODAL: "Modal",
};

export default function BalanceSheetPage() {
  // inquiry tunggal: satu tanggal akhir — window selalu 1 Jan s.d. tanggal ini
  const [asOf, setAsOf] = useState(iso(new Date()));
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Data>("/balance-sheet", { query: { as_of: asOf } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [asOf]);

  useEffect(() => {
    load();
  }, [load]);

  const aset = data?.sections.find((s) => s.label === "ASET");
  const others = (data?.sections ?? []).filter((s) => s.label !== "ASET");

  return (
    <div>
      <FilterBar>
        <Field label="Sampai Tanggal (akumulasi 1 Januari)">
          <DatePicker value={asOf} onChange={setAsOf} className="min-w-40" />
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
          exportQuery={{ as_of: asOf }}
          fileNameBase={`neraca-${asOf}`}
        >
          <ReportTitle
            title="NERACA"
            subtitle={`Per ${tglID(data.meta.as_of)} · Akumulasi ${tglID(data.meta.window_from)} s.d. ${tglID(data.meta.as_of)}`}
          />

          {aset && (
            <section className="mb-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700 mb-1.5">Aset</h2>
              {/* key = as_of: ganti tanggal -> pasang ulang tabel, cache baris
                  jurnal lama (yang keburang fetch) ikut terbuang */}
              <GLTable
                key={`aset-${asOf}`}
                rows={aset.rows}
                linesPath="/balance-sheet/lines"
                lineQuery={{ as_of: asOf }}
              />
              <SummaryLine label="Total Aset" value={aset.total} strong />
            </section>
          )}

          {others.map((s) => (
            <section key={s.label} className="mb-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700 mb-1.5">
                {SECTION_LABEL[s.label] ?? s.label}
              </h2>
              <GLTable
                key={`${s.label}-${asOf}`}
                rows={s.rows}
                linesPath="/balance-sheet/lines"
                lineQuery={{ as_of: asOf }}
              />
              <SummaryLine label={`Total ${SECTION_LABEL[s.label] ?? s.label}`} value={s.total} />
            </section>
          ))}

          <SummaryLine
            label="Total Kewajiban dan Modal"
            value={data.totals.total_kewajiban_modal}
            strong
          />
        </ReportSheet>
      )}
    </div>
  );
}
