"use client";

// Odoo-style record page shared by /items/[slug], /customers/[slug],
// /vendors/[slug]. Fetches the FULL row via GET {apiPath}/{id} (masters
// factory in be/app/routers/masters.py) and renders a form-like view —
// read-only for now; editing still happens from the list page.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import { api } from "@/lib/api";
import { Button, StatusBadges, formatCell } from "@/components/ui";

export interface DetailField {
  key: string;
  label: string;
  mono?: boolean;
  align?: "right";
  wide?: boolean; // full-width block (addresses, descriptions)
}

export interface DetailSection {
  title: string;
  fields: DetailField[];
}

export function RecordDetail({
  apiPath,
  id,
  backHref,
  backLabel,
  titleKey,
  codeKey,
  sections,
}: {
  apiPath: string;
  id: string;
  backHref: string;
  backLabel: string;
  titleKey: string;
  codeKey: string;
  sections: DetailSection[];
}) {
  const [row, setRow] = useState<any | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = (await api(`${apiPath}/${encodeURIComponent(id)}`)).rows || [];
      setRow(rows[0] ?? null);
      if (!rows[0]) setError(`Record ${id} tidak ditemukan.`);
    } catch (e: any) {
      setError(e.message);
      setRow(null);
    } finally {
      setLoading(false);
    }
  }, [apiPath, id]);

  useEffect(() => {
    if (id) load();
    else setError("ID tidak valid di URL.");
  }, [id, load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link href={backHref} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft size={15} /> {backLabel}
        </Link>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs font-mono text-slate-400">{row ? formatCell(row[codeKey]) : id}</div>
            <h1 className="text-xl font-bold text-slate-900">
              {row ? formatCell(row[titleKey]) : loading ? "Memuat…" : "—"}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            {row && <StatusBadges row={row} />}
            {row && (
              <Link href={backHref}>
                <Button variant="secondary" size="sm">
                  <Pencil size={13} className="inline -mt-0.5 mr-1" /> Edit dari daftar
                </Button>
              </Link>
            )}
          </div>
        </div>
      </div>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>
      )}

      {row &&
        sections.map((sec) => (
          <div key={sec.title} className="bg-white rounded-lg border border-slate-200">
            <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-700">
              {sec.title}
            </div>
            <div className="grid grid-cols-2 gap-x-8 gap-y-3 px-5 py-4">
              {sec.fields.map((f) => (
                <div key={f.key} className={f.wide ? "col-span-2" : ""}>
                  <div className="text-xs text-slate-500 mb-0.5">{f.label}</div>
                  <div
                    className={`text-sm text-slate-800 whitespace-pre-wrap ${f.mono ? "font-mono" : ""} ${
                      f.align === "right" ? "text-right font-mono" : ""
                    }`}
                  >
                    {formatCell(row[f.key]) || <span className="text-slate-300">—</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

      {row && (
        <div className="bg-white rounded-lg border border-slate-200">
          <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-700">
            Riwayat
          </div>
          <div className="grid grid-cols-2 gap-x-8 gap-y-3 px-5 py-4 text-sm text-slate-600">
            <div>
              <div className="text-xs text-slate-500 mb-0.5">Dibuat oleh</div>
              {formatCell(row.create_user) || "—"} · {formatCell(row.create_date)}
            </div>
            <div>
              <div className="text-xs text-slate-500 mb-0.5">Diubah oleh</div>
              {formatCell(row.update_user) || "—"} · {formatCell(row.update_date)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
