"use client";

// GET /api/balance-sheet (be/app/routers/reports.py) — Neraca 2 kolom
// (update 2026-12-02): BENTUKAN mengikuti mock laporan lama — AKTIVA (aset)
// kiri, PASIVA (kewajiban + modal/ekuitas) kanan, total per kolom di bawah,
// lalu badge keseimbangan. Warna & text style TIDAK ikut mock: tetap pakai
// design system report yang sudah ada (FilterBar + ReportSheet + ReportTitle,
// slate netral, money() gaya GL, pill emerald/red seperti versi sebelumnya).
// Data/konvensi saldo tetap dari build_balance_sheet (akumulasi 1 Jan s.d.
// tanggal cut-off; laba tahun berjalan = baris penyeimbang di MODAL).

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { api } from "@/lib/api";
import { Button, DatePicker, Field } from "@/components/ui";
import { JournalSelect } from "@/components/journal";
import {
  FilterBar,
  type GLRow,
  money,
  ReportSheet,
  ReportTitle,
} from "@/components/report";

interface Section {
  label: string;
  rows: GLRow[];
  total: number;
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

// band judul tiap seksi — gaya netral seperti baris grup GLTable (slate),
// bukan pastel warna mock
const SECTION_LABEL: Record<string, string> = {
  ASET: "Aset",
  KEWAJIBAN: "Kewajiban",
  MODAL: "Modal (Ekuitas)",
};

// Satu kolom neraca: beberapa seksi (kiri = ASET saja; kanan = KEWAJIBAN + MODAL)
function ColumnSection({ section }: { section: Section }) {
  return (
    <div>
      <div className="mx-3 mt-3 rounded-sm bg-slate-100 px-3 py-2 text-xs font-bold uppercase tracking-wider text-slate-600">
        {SECTION_LABEL[section.label] ?? section.label}
      </div>
      <div className="mt-1.5">
        {section.rows.map((r) => {
          // tipografi mengikuti GLTable: grup = font-semibold slate-800 +
          // latar slate-50/60, daun = slate-700 normal; angka mono tabular,
          // negatif merah (konvensi saldo yang sudah ada)
          const strong = r.level === 0 || r.is_group;
          return (
            <div
              key={r.account_no}
              className={`flex items-baseline justify-between gap-4 border-b border-slate-100 px-3 py-1.5 text-sm last:border-b-0 ${
                r.is_group ? "bg-slate-50/60" : ""
              }`}
            >
              <span
                className="flex min-w-0 items-baseline gap-2"
                style={{ paddingLeft: `${r.level * 1.1}rem` }}
              >
                <span className="shrink-0 font-mono text-[11px] text-slate-400">
                  {r.account_no}
                </span>
                <span
                  className={`truncate ${strong ? "font-semibold text-slate-800" : "text-slate-700"}`}
                >
                  {r.account_name}
                </span>
              </span>
              <span
                className={`whitespace-nowrap font-mono tabular-nums ${
                  r.balance < 0
                    ? "font-semibold text-red-600"
                    : strong
                      ? "font-semibold text-slate-800"
                      : "text-slate-700"
                }`}
              >
                {money(r.balance)}
              </span>
            </div>
          );
        })}
        {section.rows.length === 0 && (
          <div className="px-3 py-3 text-sm text-slate-400">Tidak ada saldo.</div>
        )}
      </div>
    </div>
  );
}

export default function BalanceSheetPage() {
  // inquiry tunggal: satu tanggal cut-off — data akumulasi 1 Jan s.d. tanggal ini
  const [asOf, setAsOf] = useState(iso(new Date()));
  // filter jurnal (addition 2026-12-02) — kosong = semua jurnal
  const [journal, setJournal] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Data>("/balance-sheet", { query: { as_of: asOf, journal } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [asOf, journal]);

  useEffect(() => {
    load();
  }, [load]);

  const aset = data?.sections.find((s) => s.label === "ASET");
  const pasiva = (data?.sections ?? []).filter((s) => s.label !== "ASET");

  return (
    <div>
      <FilterBar>
        <Field label="Per Tanggal (Cut-off)">
          <DatePicker value={asOf} onChange={setAsOf} className="min-w-40" />
        </Field>
        <Field label="Journal">
          <JournalSelect value={journal} onChange={setJournal} className="min-w-48" />
        </Field>
        <Button onClick={load} disabled={loading} className="mt-6">
          {loading ? "Memuat…" : "Tampilkan"}
        </Button>
      </FilterBar>

      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
          {error}
        </div>
      )}

      {data && (
        <ReportSheet
          exportPath="/balance-sheet"
          exportQuery={{ as_of: asOf, journal }}
          fileNameBase={`neraca-${asOf}`}
          className="max-w-none"
        >
          <ReportTitle
            title="NERACA"
            subtitle={`Per ${tglID(data.meta.as_of)} · Akumulasi ${tglID(data.meta.window_from)} s.d. ${tglID(data.meta.as_of)}${journal ? ` · Jurnal ${journal}` : ""}`}
          />

          {/* dua kolom ala mock: header kolom, body kiri-kanan, total per kolom */}
          <div className="overflow-hidden rounded-sm border border-slate-200">
            <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
              <div className="py-2 text-center text-sm font-bold uppercase tracking-wide text-slate-700">
                Aktiva
              </div>
              <div className="border-l border-slate-200 py-2 text-center text-sm font-bold uppercase tracking-wide text-slate-700">
                Pasiva
              </div>
            </div>

            <div className="grid grid-cols-2 pb-2">
              <div>{aset && <ColumnSection section={aset} />}</div>
              <div className="border-l border-slate-200">
                {pasiva.map((s) => (
                  <ColumnSection key={s.label} section={s} />
                ))}
              </div>
            </div>

            {/* total per kolom — garis ganda seperti SummaryLine yang sudah ada */}
            <div className="grid grid-cols-2 border-t-2 border-slate-300">
              <div className="flex items-baseline justify-between gap-4 px-3 py-2">
                <span className="text-sm font-bold text-slate-900">Total Aktiva</span>
                <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                  {money(data.totals.total_aset)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-l border-slate-200 px-3 py-2">
                <span className="text-sm font-bold text-slate-900">Total Pasiva</span>
                <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                  {money(data.totals.total_kewajiban_modal)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 flex justify-center">
            <span
              className={`flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-sm border ${
                data.totals.balanced
                  ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                  : "text-red-700 bg-red-50 border-red-200"
              }`}
            >
              {data.totals.balanced ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
              {data.totals.balanced ? "Neraca seimbang" : "Neraca TIDAK seimbang"}
            </span>
          </div>
        </ReportSheet>
      )}
    </div>
  );
}
