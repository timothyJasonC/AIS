"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, getUser } from "@/lib/api";
import { LEVEL_LABELS, type Level } from "@/lib/access";

// Role-aware dashboard. The BE returns one `sections` entry per RBAC module
// the caller can read — the FE only renders what arrives, so an inventory
// clerk literally sees an inventory dashboard. Tiles link to the module page
// that can act on the number (the "belum diotorisasi" counts, for example,
// go to the document list an authorizer works in).

interface Stat {
  label: string;
  value: number;
  href?: string;
  money?: boolean;
}

interface SectionTable {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}

interface Section {
  module: string;
  title: string;
  level: number;
  stats: Stat[];
  table?: SectionTable;
}

interface Dash {
  id_kantor: string;
  id_cabang: string;
  role: string;
  today?: string;
  sections: Section[];
}

function humanize(k: string) {
  return k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function rupiah(v: number) {
  const abs = Math.abs(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });
  return `${v < 0 ? "-" : ""}Rp ${abs}`;
}

function fmtValue(v: number, money?: boolean) {
  return money ? rupiah(v) : v.toLocaleString("id-ID");
}

function fmtCell(col: string, v: string | number) {
  if (typeof v === "number") return col === "nominal" ? rupiah(v) : v.toLocaleString("id-ID");
  if (col === "tanggal" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    return new Date(`${v}T00:00:00`).toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  return v;
}

function StatCard({ s }: { s: Stat }) {
  const valueCls = `text-xl font-semibold tabular-nums ${
    s.money && s.value < 0 ? "text-red-600" : ""
  }`;
  const inner = (
    <>
      <div className={valueCls}>{fmtValue(s.value, s.money)}</div>
      <div className="text-xs text-slate-500 mt-1 leading-snug">{s.label}</div>
    </>
  );
  if (s.href) {
    return (
      <Link
        href={s.href}
        className="block bg-white rounded-lg border border-slate-200 p-4 hover:border-slate-400 hover:shadow-sm transition"
      >
        {inner}
      </Link>
    );
  }
  return <div className="bg-white rounded-lg border border-slate-200 p-4">{inner}</div>;
}

const LEVEL_TONE: Record<number, string> = {
  1: "bg-slate-100 text-slate-600",
  2: "bg-blue-50 text-blue-700",
  3: "bg-emerald-50 text-emerald-700",
};

function SectionCard({ sec }: { sec: Section }) {
  return (
    <div className="bg-white rounded-lg border border-slate-200">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
        <span className="font-semibold text-sm">{sec.title}</span>
        {sec.level >= 1 && sec.level <= 3 && (
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${LEVEL_TONE[sec.level]}`}
            title="Level aksesmu pada modul ini"
          >
            {LEVEL_LABELS[sec.level as Exclude<Level, 0>]}
          </span>
        )}
      </div>
      <div className="p-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {sec.stats.map((s, i) => (
          <StatCard key={i} s={s} />
        ))}
      </div>
      {sec.table && sec.table.rows.length > 0 && (
        <div className="px-4 pb-4">
          <div className="text-xs font-semibold text-slate-500 uppercase mb-2">{sec.table.title}</div>
          <div className="overflow-x-auto rounded-md border border-slate-100">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
                  {sec.table.columns.map((c) => (
                    <th key={c} className="px-3 py-2 whitespace-nowrap">
                      {humanize(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sec.table.rows.map((row, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    {sec.table!.columns.map((c, j) => (
                      <td
                        key={c}
                        className={`px-3 py-2 ${c === "nominal" ? "text-right tabular-nums whitespace-nowrap" : "whitespace-nowrap"}`}
                      >
                        {fmtCell(c, row[j] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const user = getUser();
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Dash>("/dashboard").then(setData).catch((e) => setError(e.message));
  }, []);

  const today = data?.today
    ? new Date(`${data.today}T00:00:00`).toLocaleDateString("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">Dashboard</h1>
        <p className="text-sm text-slate-500">
          Company {user?.nama_kantor || data?.id_kantor || "-"}
          {today ? ` · ${today}` : ""}
        </p>
      </div>
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg p-4">
          Gagal memuat dashboard: {error}
        </div>
      )}
      {data && data.sections.length === 0 && (
        <div className="bg-white rounded-lg border border-slate-200 p-8 text-center">
          <div className="text-lg font-semibold mb-1">Belum ada modul yang bisa diakses</div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Dashboard menampilkan ringkasan modul yang hak aksesnya diberikan kepadamu.
            Hubungi administrator untuk meminta akses modul.
          </p>
        </div>
      )}
      {data?.sections.map((sec) => <SectionCard key={sec.module} sec={sec} />)}
    </div>
  );
}
