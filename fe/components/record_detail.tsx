"use client";

// Odoo-style record page shared by /items/[slug], /customers/[slug],
// /vendors/[slug]. Fetches the FULL row via GET {apiPath}/{id} (masters
// factory in be/app/routers/masters.py) and renders a form-like view —
// read-only for now; editing still happens from the list page.

import Link from "next/link";
import { ReactNode, useCallback, useEffect, useState } from "react";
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
  documentsPath,
  footer,
}: {
  apiPath: string;
  id: string;
  backHref: string;
  backLabel: string;
  titleKey: string;
  codeKey: string;
  sections: DetailSection[];
  // chatter Odoo-style: endpoint GET {documentsPath} -> rows dokumen terkait.
  // Dipakai customer/vendor (masters.py _PARTNER_DOCS); item tidak.
  documentsPath?: string;
  // kartu interaktif tambahan (punya fetch/state sendiri) di antara sections
  // dan Riwayat — dipakai item utk kartu Item Grouping.
  footer?: ReactNode;
}) {
  const [row, setRow] = useState<any | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = (await api(`${apiPath}/${encodeURIComponent(id)}`)).rows || [];
      setRow(rows[0] ?? null);
      if (!rows[0]) setError(`Record ${id} tidak ditemukan.`);
      if (documentsPath) {
        // chatter best-effort — gagal fetch dokumen tidak boleh merusak halaman record
        try {
          setDocs((await api(documentsPath)).rows || []);
        } catch {
          setDocs([]);
        }
      }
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
              // deep link: halaman list auto-buka dialog edit utk record ini
              <Link href={`${backHref}?edit=${encodeURIComponent(String(row[codeKey] ?? id))}`}>
                <Button variant="secondary" size="sm">
                  <Pencil size={13} className="inline -mt-0.5 mr-1" /> Edit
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

      {row && footer}

      {row && documentsPath && (
        <div className="bg-white rounded-lg border border-slate-200">
          <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-700">
            Dokumen Terkait {docs.length > 0 && <span className="text-slate-400 font-normal">({docs.length})</span>}
          </div>
          {docs.length === 0 ? (
            <div className="px-5 py-4 text-sm text-slate-400">Belum ada dokumen untuk record ini.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                    <th className="px-5 py-2 font-medium">Tipe</th>
                    <th className="px-3 py-2 font-medium">No. Dokumen</th>
                    <th className="px-3 py-2 font-medium">Tanggal</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-5 py-2 font-medium text-right">Nilai</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      <td className="px-5 py-2 text-slate-600">{formatCell(d.tipe)}</td>
                      <td className="px-3 py-2 font-mono">{formatCell(d.no_dok)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatCell(d.tanggal)}</td>
                      <td className="px-3 py-2"><StatusBadges row={d} /></td>
                      <td className="px-5 py-2 text-right font-medium">
                        {d.grand_total != null ? new Intl.NumberFormat("id-ID").format(Number(d.grand_total)) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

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
