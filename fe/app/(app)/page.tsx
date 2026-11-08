"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4">
      <div className="text-2xl font-bold">{typeof value === "number" ? value.toLocaleString("id-ID") : value}</div>
      <div className="text-xs text-slate-500 mt-1">{label}</div>
    </div>
  );
}

function humanize(k: string) {
  return k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function DashboardPage() {
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/dashboard").then(setData).catch((e) => setError(e.message));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Dashboard</h1>
        <p className="text-sm text-slate-500">Ringkasan kantor &amp; cabang aktif</p>
      </div>
      {error && <p className="text-sm text-red-600">{error} — backend dashboard endpoint belum siap.</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {Object.entries(data)
              .filter(([, v]) => typeof v === "number")
              .map(([k, v]) => (
                <StatCard key={k} label={humanize(k)} value={v as number} />
              ))}
          </div>
          {Object.entries(data).map(([k, v]) =>
            Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "object") ? (
              <div key={k} className="bg-white rounded-lg border border-slate-200 overflow-x-auto">
                <div className="px-4 py-3 border-b border-slate-100 font-semibold text-sm">{humanize(k)}</div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
                      {Object.keys(v[0]).map((c) => (
                        <th key={c} className="px-3 py-2">{humanize(c)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {v.slice(0, 20).map((row: any, i: number) => (
                      <tr key={i} className="border-t border-slate-100">
                        {Object.keys(v[0]).map((c) => (
                          <td key={c} className="px-3 py-2">{String(row[c] ?? "")}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null
          )}
        </>
      )}
    </div>
  );
}
