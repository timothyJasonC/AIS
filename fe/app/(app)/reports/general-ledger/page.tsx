"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowUp, ChevronDown, CirclePlay, Download, Equal, Landmark,
  RotateCcw, Search,
} from "lucide-react";
import { api, apiBlob, saveBlob } from "@/lib/api";
import { JournalSelect } from "@/components/journal";
import { SearchSelect } from "@/components/search_select";
import { Button, DatePicker, Field, Select } from "@/components/ui";

// General Ledger per akun ala referensi AIS Web (sesi 33): filter Periode /
// Rentang Tanggal / Akun / Jurnal + Reset + Tampilkan, kartu ringkasan akun
// (Saldo Awal / Total Debit / Total Kredit / Saldo Akhir), lalu Detail General
// Ledger dengan saldo berjalan + Export (xlsx/pdf). Angka dari
// GET /reports/general-ledger — sumber GL yang sama dengan Neraca/cashbook.
// Slot "Status" referensi diganti "Jurnal": GL kita hanya berisi jurnal
// posted, sedangkan filter journal adalah konvensi laporan sesi 27.

interface GlRow {
  tanggal: string | null;
  ref: string;
  paket: string;
  kode: string;
  keterangan: string;
  debit: number;
  kredit: number;
  saldo: number;
  journal_code: string;
}
interface GlData {
  meta: {
    account_no: string;
    account_name: string;
    deskripsi: string;
    normal: string;
    from: string;
    to: string;
    company_name: string;
  };
  saldo_awal: number;
  rows: GlRow[];
  totals: { debit: number; kredit: number; saldo_akhir: number; count: number };
}

const CARD = "bg-white rounded-lg border border-slate-200 shadow-sm";
const rp = (n: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(n);
const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function monthEnd(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return iso(new Date(y, m, 0));
}
function fmtDate(v: string | null) {
  if (!v) return "-";
  return new Date(`${v.slice(0, 10)}T00:00:00`).toLocaleDateString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

const noHeader = (r: any) => !Number(r.header_status ?? 0);

type Filters = { periode: string; from: string; to: string; account: string; journal: string };

function currentMonthFilters(account: string): Filters {
  const now = new Date();
  const ym = iso(now).slice(0, 7);
  return { periode: ym, from: `${ym}-01`, to: monthEnd(ym), account, journal: "" };
}

function Tile({
  icon: Icon, tint, label, value, sub,
}: {
  icon: any; tint: string; label: string; value: number; sub: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-slate-100 bg-white p-4">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${tint}`}>
        <Icon size={18} />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-slate-600">{label}</span>
        <span className="block truncate text-lg font-bold tabular-nums text-slate-900">Rp {rp(value)}</span>
        <span className="block text-xs text-slate-400">{sub}</span>
      </span>
    </div>
  );
}

export default function GeneralLedgerPage() {
  const [draft, setDraft] = useState<Filters>(() => currentMonthFilters("1101"));
  const [applied, setApplied] = useState<Filters>(draft);
  const [data, setData] = useState<GlData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    return { value: iso(d).slice(0, 7), label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` };
  });

  const load = useCallback(async (f: Filters) => {
    if (!f.account) return;
    setLoading(true);
    setError("");
    try {
      setData(await api<GlData>("/reports/general-ledger", {
        query: { account: f.account, from: f.from, to: f.to, journal: f.journal },
      }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(applied);
  }, [applied, load]);

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) setExportOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [exportOpen]);

  function setPeriode(ym: string) {
    setDraft((f) => ym
      ? { ...f, periode: ym, from: `${ym}-01`, to: monthEnd(ym) }
      : { ...f, periode: "" });
  }

  function setRange(key: "from" | "to", v: string) {
    setDraft((f) => {
      const next = { ...f, [key]: v };
      const ym = next.from.slice(0, 7);
      next.periode = next.from === `${ym}-01` && next.to === monthEnd(ym) ? ym : "";
      return next;
    });
  }

  function apply() {
    setApplied({ ...draft });
  }

  function reset() {
    const f = currentMonthFilters(draft.account);
    setDraft(f);
    setApplied(f);
  }

  async function doExport(fmt: "xlsx" | "pdf") {
    setExportOpen(false);
    setError("");
    try {
      const blob = await apiBlob("/reports/general-ledger/export", {
        query: { fmt, account: applied.account, from: applied.from, to: applied.to, journal: applied.journal },
      });
      saveBlob(blob, `general_ledger_${applied.account}_${applied.to}.${fmt}`);
    } catch (e: any) {
      setError(e.message);
    }
  }

  const m = data?.meta;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">General Ledger</h1>
        <p className="text-sm text-slate-500">Laporan buku besar per akun</p>
      </div>

      {/* filter bar */}
      <div className={`${CARD} flex flex-wrap items-end gap-3 p-4`}>
        <Field label="Periode">
          <Select value={draft.periode} onChange={(e) => setPeriode(e.target.value)} className="min-w-36">
            <option value="">Custom</option>
            {monthOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Rentang Tanggal">
          <div className="flex items-center gap-2">
            <DatePicker value={draft.from} onChange={(v) => setRange("from", v)} className="min-w-32" />
            <span className="text-slate-400">–</span>
            <DatePicker value={draft.to} onChange={(v) => setRange("to", v)} className="min-w-32" />
          </div>
        </Field>
        <Field label="Akun">
          <SearchSelect
            fetchPath="/setup/gl-accounts"
            valueKey="account_no"
            labelKey="account_name"
            filter={noHeader}
            placeholder="— pilih akun —"
            value={draft.account}
            onChange={(v) => setDraft((f) => ({ ...f, account: v }))}
            className="min-w-48"
          />
        </Field>
        <Field label="Jurnal">
          <JournalSelect
            value={draft.journal}
            onChange={(v) => setDraft((f) => ({ ...f, journal: v }))}
            emptyLabel="Semua Jurnal"
            className="min-w-36"
          />
        </Field>
        <Button variant="secondary" onClick={reset}>
          <RotateCcw size={14} className="inline -mt-0.5 mr-1" /> Reset
        </Button>
        <Button onClick={apply} disabled={loading || !draft.account}>
          <Search size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Tampilkan
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      )}

      {data && m && (
        <>
          {/* ringkasan akun */}
          <div className={`${CARD} p-5`}>
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600">
                <Landmark size={20} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-lg font-bold text-slate-900">
                  {m.account_no} - {m.account_name}
                </span>
                <span className="block truncate text-sm text-slate-500">
                  {m.deskripsi || `Akun rincian — saldo sisi ${m.normal === "C" ? "kredit" : "debit"}`}
                </span>
              </span>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Tile icon={CirclePlay} tint="bg-emerald-50 text-emerald-600" label="Saldo Awal"
                value={data.saldo_awal} sub={`per ${fmtDate(m.from)}`} />
              <Tile icon={ArrowDown} tint="bg-blue-50 text-blue-600" label="Total Debit"
                value={data.totals.debit} sub="selama periode" />
              <Tile icon={ArrowUp} tint="bg-red-50 text-red-500" label="Total Kredit"
                value={data.totals.kredit} sub="selama periode" />
              <Tile icon={Equal} tint="bg-purple-50 text-purple-600" label="Saldo Akhir"
                value={data.totals.saldo_akhir} sub={`per ${fmtDate(m.to)}`} />
            </div>
          </div>

          {/* detail */}
          <div className={CARD}>
            <div className="flex items-center gap-2 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Detail General Ledger</h2>
              <div ref={exportRef} className="relative ml-auto">
                <Button variant="secondary" size="sm" onClick={() => setExportOpen((v) => !v)}>
                  <Download size={14} className="inline -mt-0.5 mr-1" /> Export
                  <ChevronDown size={13} className="inline -mt-0.5 ml-1" />
                </Button>
                {exportOpen && (
                  <div className="absolute right-0 top-9 z-50 w-40 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
                    <button type="button" onClick={() => doExport("xlsx")}
                      className="block w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
                      Excel (.xlsx)
                    </button>
                    <button type="button" onClick={() => doExport("pdf")}
                      className="block w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
                      PDF
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="overflow-x-auto px-5 pb-5">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                    <th className="whitespace-nowrap px-3 py-2.5 font-medium">Tanggal</th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-medium">No. Transaksi</th>
                    <th className="px-3 py-2.5 font-medium">Deskripsi</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Debit (Rp)</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Kredit (Rp)</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Saldo Berjalan (Rp)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-slate-100 bg-brand-50 font-semibold text-slate-800">
                    <td className="whitespace-nowrap px-3 py-2.5">{fmtDate(m.from)}</td>
                    <td className="px-3 py-2.5">-</td>
                    <td className="px-3 py-2.5">Saldo Awal</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">0</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">0</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{rp(data.saldo_awal)}</td>
                  </tr>
                  {data.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-500">
                        Tidak ada mutasi pada rentang ini.
                      </td>
                    </tr>
                  )}
                  {data.rows.map((r, i) => (
                    <tr key={`${r.paket}-${i}`} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{fmtDate(r.tanggal)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {r.paket ? (
                          <Link href={`/journal/${encodeURIComponent(r.paket)}`} className="font-medium text-brand-600 hover:underline">
                            {r.ref || r.paket}
                          </Link>
                        ) : (
                          <span className="text-slate-600">{r.ref || "-"}</span>
                        )}
                      </td>
                      <td className="max-w-72 truncate px-3 py-2.5 text-slate-600">{r.keterangan}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-700">{rp(r.debit)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-700">{rp(r.kredit)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-slate-800">{rp(r.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {!data && !error && (
        <div className="py-16 text-center text-slate-400">
          {loading ? "Memuat buku besar..." : "Pilih akun lalu klik Tampilkan."}
        </div>
      )}
    </div>
  );
}