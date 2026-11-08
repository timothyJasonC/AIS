"use client";

// Shared building blocks for the Odoo-style accounting reports.
// Look & feel follows Odoo's web client financial reports: a white "paper"
// sheet on a grey backdrop, company header block, compact tables where group
// rows toggle their children, right-aligned tabular figures, thin separators
// and bold subtotal rules — no zebra stripes.

import { ChevronDown, ChevronRight, FileDown, FileSpreadsheet, Loader2 } from "lucide-react";
import { useState } from "react";
import { apiBlob, getUser } from "@/lib/api";

export function money(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

// Export = backend-generated file download now (GET {exportPath}/export?…&format=…
// -> apiBlob -> object-URL anchor click), not window.print(). Print styles stay.
export function ReportSheet({
  children,
  exportPath,
  exportQuery,
  fileNameBase,
}: {
  children: React.ReactNode;
  /** API path without /export, e.g. "/balance-sheet" */
  exportPath?: string;
  /** current filters, forwarded to the export endpoint */
  exportQuery?: Record<string, string | undefined>;
  /** download file name without extension, e.g. "neraca-2026-11-08" */
  fileNameBase?: string;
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
    <div className="max-w-4xl mx-auto print:max-w-none">
      <div className="bg-white border border-slate-200 shadow-sm rounded-sm px-10 py-8 print:border-0 print:shadow-none print:px-4">
        <div className="flex items-start justify-between border-b-2 border-brand-600 pb-4 mb-6">
          <div>
            <div className="text-xs uppercase tracking-widest text-slate-400">MEDIAN ERP</div>
            <div className="text-lg font-semibold text-slate-800">
              PT Median Sejahtera
            </div>
            {user && (
              <div className="text-xs text-slate-500 mt-0.5">
                Kantor {user.id_kantor} · Cabang {user.id_cabang}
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

export interface ReportRow {
  account_no: string;
  account_name: string;
  level: number;
  is_group: boolean;
  balance: number;
  prev_balance?: number;
}

export function AccountTable({
  rows,
  showPrev,
  showAccountNo = true,
}: {
  rows: ReportRow[];
  showPrev: boolean;
  showAccountNo?: boolean;
}) {
  // collapsed set keyed by account_no; groups are expanded by default (Odoo behaviour)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const hiddenBelow: (r: ReportRow, i: number) => boolean = () => false;

  const visible: ReportRow[] = [];
  let hideFromLevel = Infinity;
  for (const r of rows) {
    if (r.level > hideFromLevel) continue;
    if (r.level < hideFromLevel) hideFromLevel = Infinity;
    visible.push(r);
    if (r.is_group && collapsed.has(r.account_no)) hideFromLevel = r.level;
  }
  void hiddenBelow;

  function toggle(no: string) {
    setCollapsed((s) => {
      const n = new Set(s);
      n.has(no) ? n.delete(no) : n.add(no);
      return n;
    });
  }

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-200">
          <th className="text-left py-1.5 font-medium">
            {showAccountNo ? "Perkiraan" : ""}
          </th>
          <th className="text-right py-1.5 font-medium">Saldo</th>
          {showPrev && <th className="text-right py-1.5 font-medium">Saldo Awal</th>}
        </tr>
      </thead>
      <tbody>
        {visible.map((r) => {
          const bold = r.is_group;
          return (
            <tr
              key={r.account_no}
              className={`border-b border-slate-100 ${bold ? "bg-slate-50/60" : ""}`}
            >
              <td className="py-1.5" style={{ paddingLeft: `${r.level * 1.25}rem` }}>
                <span className="flex items-center gap-1">
                  {r.is_group ? (
                    <button
                      onClick={() => toggle(r.account_no)}
                      className="text-slate-400 hover:text-slate-700 -ml-4"
                      aria-label="expand"
                    >
                      {collapsed.has(r.account_no) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                  ) : (
                    <span className="w-3.5 -ml-4" />
                  )}
                  <span className={bold ? "font-semibold text-slate-800" : "text-slate-700"}>
                    {r.account_name}
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono ml-1">{r.account_no}</span>
                </span>
              </td>
              <td className={`text-right font-mono tabular-nums py-1.5 ${bold ? "font-semibold text-slate-800" : "text-slate-700"}`}>
                {money(r.balance)}
              </td>
              {showPrev && (
                <td className="text-right font-mono tabular-nums py-1.5 text-slate-500">
                  {money(r.prev_balance ?? 0)}
                </td>
              )}
            </tr>
          );
        })}
        {visible.length === 0 && (
          <tr>
            <td colSpan={showPrev ? 3 : 2} className="py-6 text-center text-slate-400">
              Tidak ada saldo pada periode ini.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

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
  showPrev: boolean;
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
