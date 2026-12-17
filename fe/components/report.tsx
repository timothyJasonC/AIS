"use client";

// Shared building blocks for the Odoo-style accounting reports.
// Look & feel follows Odoo's web client financial reports: a white "paper"
// sheet on a grey backdrop, company header block, compact tables where group
// rows toggle their children, right-aligned tabular figures, thin separators
// and bold subtotal rules — no zebra stripes.

import { ChevronDown, ChevronRight, FileDown, FileSpreadsheet, Loader2 } from "lucide-react";
import { Fragment, useState } from "react";
import { api, apiBlob, getUser } from "@/lib/api";

export function money(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

const moneyCell = (v: number | null | undefined) => (v === null ? "-" : money(v));

const tglPendek = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

// Export = backend-generated file download now (GET {exportPath}/export?…&format=…
// -> apiBlob -> object-URL anchor click), not window.print(). Print styles stay.
export function ReportSheet({
  children,
  exportPath,
  exportQuery,
  fileNameBase,
  className = "max-w-4xl",
}: {
  children: React.ReactNode;
  /** API path without /export, e.g. "/balance-sheet" */
  exportPath?: string;
  /** current filters, forwarded to the export endpoint */
  exportQuery?: Record<string, string | undefined>;
  /** download file name without extension, e.g. "neraca-2026-11-08" */
  fileNameBase?: string;
  /** width cap for the sheet, default max-w-4xl; pass "max-w-none" for wide 2-col reports */
  className?: string;
}) {
  const user = getUser();
  const [busy, setBusy] = useState<"" | "pdf" | "xlsx">("");
  const [exportError, setExportError] = useState("");

  async function download(fmt: "pdf" | "xlsx") {
    if (!exportPath || busy) return;
    setBusy(fmt);
    setExportError("");
    try {
      const blob = await apiBlob(`${exportPath}/export`, {
        query: { ...exportQuery, format: fmt },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileNameBase ?? "laporan"}.${fmt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setExportError(e?.message ?? "Gagal mengunduh file.");
    } finally {
      setBusy("");
    }
  }

  const btn = "flex items-center gap-1.5 text-sm text-slate-600 border border-slate-300 rounded px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50";
  return (
    <div className={`${className} mx-auto print:max-w-none`}>
      <div className="bg-white border border-slate-200 shadow-sm rounded-sm px-10 py-8 print:border-0 print:shadow-none print:px-4">
        <div className="flex items-start justify-between border-b-2 border-brand-600 pb-4 mb-6">
          <div>
            <div className="text-xs uppercase tracking-widest text-slate-400">BeMediOn</div>
            {/* Active company (setup_kantor.nama_kantor, carried in the session
                via /auth/me — never a hardcoded constant again). */}
            <div className="text-lg font-semibold text-slate-800">
              {user?.nama_kantor || user?.id_kantor || "Perusahaan"}
            </div>
            {user && (
              <div className="text-xs text-slate-500 mt-0.5">
                Kode company {user.id_kantor}
              </div>
            )}
          </div>
          {exportPath && (
            <div className="flex items-center gap-2 print:hidden">
              <button onClick={() => download("pdf")} disabled={!!busy} className={btn}>
                {busy === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />}
                PDF
              </button>
              <button onClick={() => download("xlsx")} disabled={!!busy} className={btn}>
                {busy === "xlsx" ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />}
                Excel
              </button>
            </div>
          )}
        </div>
        {exportError && (
          <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2 print:hidden">
            {exportError}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function ReportTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="text-center mb-6">
      <h1 className="text-xl font-bold text-slate-900">{title}</h1>
      {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
    </div>
  );
}

// (the old single-column AccountTable + its ReportRow type were replaced by
// GLTable below — adjustment 2026-11-21, Neraca/Laba Rugi now read like the
// general ledger with expandable journal lines)

export function SummaryLine({
  label,
  value,
  prev,
  showPrev,
  strong,
}: {
  label: string;
  value: number;
  prev?: number;
  showPrev?: boolean;
  strong?: boolean;
}) {
  return (
    <div className={`flex justify-between items-baseline py-1.5 border-t-2 border-slate-300 mt-2 ${strong ? "text-base" : "text-sm"}`}>
      <span className={strong ? "font-bold text-slate-900" : "font-semibold text-slate-700"}>{label}</span>
      <span className="flex gap-6">
        <span className={`font-mono tabular-nums ${strong ? "font-bold" : "font-semibold"}`}>{money(value)}</span>
        {showPrev && <span className="font-mono tabular-nums text-slate-500 w-28 text-right">{money(prev ?? 0)}</span>}
      </span>
    </div>
  );
}

export function FilterBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 mb-5 print:hidden">{children}</div>
  );
}

// ---------------------------------------------------------------------------
// GLTable — buku besar style (adjustment 2026-11-21). One row per account
// with the screenshot's columns: Date | Partner | Currency stay blank on the
// account row and hold its journal lines once expanded; Debit / Kredit is the
// mutasi inside the inquiry window (1 Jan s/d tanggal), Saldo the cumulative
// balance. Group accounts toggle children (as before); LEAF accounts toggle
// lazily-fetched lines from /balance-sheet/lines or /profit-loss/lines.
// ---------------------------------------------------------------------------

export interface GLRow {
  account_no: string;
  account_name: string;
  level: number;
  is_group: boolean;
  debit: number | null;
  credit: number | null;
  balance: number;
}

interface GLLines {
  opening: number;
  window_from: string;
  rows: {
    tanggal_transaksi: string;
    kode_transaksi: string;
    no_dokumen: string;
    keterangan: string;
    partner: string;
    currency: string;
    debit: number;
    credit: number;
    balance: number;
  }[];
  error?: string;
}

export function GLTable({
  rows,
  linesPath,
  lineQuery,
}: {
  rows: GLRow[];
  /** "/balance-sheet/lines" | "/profit-loss/lines" */
  linesPath: string;
  /** { as_of: "..." } (neraca) or { to: "..." } (laba rugi) */
  lineQuery: Record<string, string>;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set()); // group rows
  const [openLeaf, setOpenLeaf] = useState<Set<string>>(new Set());   // leaf -> journal lines
  const [lines, setLines] = useState<Record<string, GLLines | "loading">>({});

  const toggleGroup = (no: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(no)) n.delete(no); else n.add(no);
      return n;
    });

  const toggleLeaf = (no: string) => {
    const opening = !openLeaf.has(no);
    setOpenLeaf((s) => {
      const n = new Set(s);
      if (opening) n.add(no); else n.delete(no);
      return n;
    });
    if (opening && !lines[no]) {
      setLines((p) => ({ ...p, [no]: "loading" }));
      api(linesPath, { query: { account_no: no, ...lineQuery } })
        .then((d) => setLines((p) => ({ ...p, [no]: d as GLLines })))
        .catch((e: any) =>
          setLines((p) => ({
            ...p,
            [no]: { opening: 0, window_from: "", rows: [], error: e?.message || "Gagal memuat baris jurnal" },
          })),
        );
    }
  };

  const visible: GLRow[] = [];
  let hideFromLevel = Infinity;
  for (const r of rows) {
    if (r.level > hideFromLevel) continue;
    if (r.level < hideFromLevel) hideFromLevel = Infinity;
    visible.push(r);
    if (r.is_group && collapsed.has(r.account_no)) hideFromLevel = r.level;
  }

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-200">
          <th className="text-left py-1.5 font-medium">Perkiraan</th>
          <th className="text-left py-1.5 font-medium w-24">Tanggal</th>
          <th className="text-left py-1.5 font-medium">Partner</th>
          <th className="text-left py-1.5 font-medium w-16">Mata Uang</th>
          <th className="text-right py-1.5 font-medium w-32">Debit</th>
          <th className="text-right py-1.5 font-medium w-32">Kredit</th>
          <th className="text-right py-1.5 font-medium w-32">Saldo</th>
        </tr>
      </thead>
      <tbody>
        {visible.map((r) => {
          const bold = r.is_group;
          return (
            <Fragment key={r.account_no}>
              <tr className={`border-b border-slate-100 ${bold ? "bg-slate-50/60" : ""}`}>
                <td className="py-1.5" style={{ paddingLeft: `${0.35 + r.level * 1.25}rem` }}>
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => (bold ? toggleGroup(r.account_no) : toggleLeaf(r.account_no))}
                      className="text-slate-400 hover:text-slate-700"
                      aria-label={bold ? "buka akun induk" : "lihat baris jurnal"}
                    >
                      {bold
                        ? collapsed.has(r.account_no)
                          ? <ChevronRight size={14} />
                          : <ChevronDown size={14} />
                        : openLeaf.has(r.account_no)
                          ? <ChevronDown size={14} />
                          : <ChevronRight size={14} />}
                    </button>
                    <span className={bold ? "font-semibold text-slate-800" : "text-slate-700"}>
                      {r.account_name}
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono ml-1">{r.account_no}</span>
                  </span>
                </td>
                <td /><td /><td />
                <td className="text-right font-mono tabular-nums py-1.5 text-slate-500">{moneyCell(r.debit)}</td>
                <td className="text-right font-mono tabular-nums py-1.5 text-slate-500">{moneyCell(r.credit)}</td>
                <td className={`text-right font-mono tabular-nums py-1.5 font-semibold ${r.balance < 0 ? "text-red-600" : bold ? "text-slate-800" : "text-slate-700"}`}>
                  {money(r.balance)}
                </td>
              </tr>
              {!bold && openLeaf.has(r.account_no) && (
                <GLLines parentLevel={r.level} data={lines[r.account_no]} />
              )}
            </Fragment>
          );
        })}
        {visible.length === 0 && (
          <tr>
            <td colSpan={7} className="py-6 text-center text-slate-400">
              Tidak ada saldo atau mutasi pada rentang ini.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

// Journal lines of one leaf account: an implicit "Saldo awal" row (the
// cumulative balance BEFORE the window) followed by the lines themselves —
// running Saldo already includes the opening, so the last line's Saldo always
// equals the account row's Saldo.
function GLLines({ parentLevel, data }: { parentLevel: number; data?: GLLines | "loading" }) {
  const pad = { paddingLeft: `${1.6 + (parentLevel + 1) * 1.25}rem` };
  if (!data || data === "loading") {
    return (
      <tr className="bg-slate-50/40">
        <td colSpan={7} className="py-2 text-xs text-slate-400" style={pad}>
          <Loader2 size={13} className="inline animate-spin mr-1" /> Memuat baris jurnal…
        </td>
      </tr>
    );
  }
  if (data.error) {
    return (
      <tr className="bg-red-50">
        <td colSpan={7} className="py-2 text-xs text-red-700" style={pad}>{data.error}</td>
      </tr>
    );
  }
  return (
    <>
      {data.opening !== 0 && (
        <tr className="border-b border-slate-100 bg-slate-50/40 text-xs text-slate-500">
          <td className="py-1" style={pad}>Saldo awal sebelum {data.window_from}</td>
          <td /><td /><td />
          <td className="text-right font-mono tabular-nums py-1" />
          <td className="text-right font-mono tabular-nums py-1" />
          <td className={`text-right font-mono tabular-nums py-1 ${data.opening < 0 ? "text-red-600" : ""}`}>
            {money(data.opening)}
          </td>
        </tr>
      )}
      {data.rows.length === 0 && (
        <tr className="bg-slate-50/40">
          <td colSpan={7} className="py-2 text-xs text-slate-400" style={pad}>
            Tidak ada mutasi pada rentang ini.
          </td>
        </tr>
      )}
      {data.rows.map((l, i) => (
        <tr key={i} className="border-b border-slate-50 text-xs text-slate-600">
          <td className="py-1" style={pad}>
            {l.partner || l.keterangan || l.no_dokumen}
            {l.no_dokumen && (
              <span className="font-mono text-[10px] text-slate-400 ml-1.5">{l.no_dokumen}</span>
            )}
          </td>
          <td className="py-1 whitespace-nowrap">{tglPendek(l.tanggal_transaksi)}</td>
          <td className="py-1">{l.partner || <span className="text-slate-300">—</span>}</td>
          <td className="py-1">{l.currency}</td>
          <td className="text-right font-mono tabular-nums py-1">{l.debit ? money(l.debit) : "0.00"}</td>
          <td className="text-right font-mono tabular-nums py-1">{l.credit ? money(l.credit) : "0.00"}</td>
          <td className={`text-right font-mono tabular-nums py-1 ${l.balance < 0 ? "text-red-600" : "text-slate-700"}`}>
            {money(l.balance)}
          </td>
        </tr>
      ))}
    </>
  );
}
