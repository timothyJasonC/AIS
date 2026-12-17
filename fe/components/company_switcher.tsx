"use client";

// Odoo-style company switcher (header dropdown). Shows the ACTIVE company;
// picking another re-issues the JWT for it (lib/company.switchCompany) and
// reloads the app — from then on every list, form default (id_kantor) and
// report is scoped to the new company.

import { Building2, Check, ChevronDown, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getUser } from "@/lib/api";
import { fetchCompanies, switchCompany, type CompanyRow } from "@/lib/company";

export function CompanySwitcher({ dark = false }: { dark?: boolean }) {
  const user = getUser();
  const [companies, setCompanies] = useState<CompanyRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchCompanies()
      .then(setCompanies)
      .catch(() => setCompanies([]));
  }, []);

  // click anywhere outside closes the dropdown
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const current = user?.id_kantor ?? "";
  const label =
    user?.nama_kantor ||
    companies?.find((c) => c.id_kantor === current)?.nama_kantor ||
    current ||
    "Perusahaan";

  async function pick(id_kantor: string) {
    if (id_kantor === current || busy) return;
    setBusy(id_kantor);
    setError("");
    try {
      await switchCompany(id_kantor); // reloads the page on success
    } catch (e: any) {
      setError(e?.message ?? "Gagal pindah company.");
      setBusy("");
      setOpen(false);
    }
  }

  const list = (companies ?? []).filter((c) => c.status_aktif === 1);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex items-center gap-2 max-w-[240px] rounded-md px-3 py-1.5 text-sm border ${
          dark
            ? "text-slate-100 border-slate-700 hover:bg-slate-800"
            : "text-slate-700 border-slate-300 bg-white hover:bg-slate-50"
        }`}
        title="Company aktif — klik untuk pindah company"
      >
        <Building2 size={15} className={dark ? "text-slate-300" : "text-brand-600"} />
        <span className="truncate font-semibold">{label}</span>
        <ChevronDown size={14} className="opacity-60" />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-1 w-72 rounded-md border border-slate-200 bg-white shadow-lg">
          <div className="px-3 pt-2 pb-1 text-[11px] uppercase tracking-wide text-slate-400">
            Company
          </div>
          {list.length === 0 && companies === null && (
            <div className="px-3 py-2 text-sm text-slate-400 flex items-center gap-2">
              <Loader2 size={14} className="animate-spin" /> Memuat company…
            </div>
          )}
          {companies !== null && list.length === 0 && (
            <div className="px-3 py-2 text-sm text-slate-400">
              Tidak ada company aktif.
            </div>
          )}
          <ul role="listbox" className="pb-1">
            {list.map((c) => {
              const active = c.id_kantor === current;
              return (
                <li key={c.id_kantor}>
                  <button
                    type="button"
                    onClick={() => pick(c.id_kantor)}
                    disabled={!!busy}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-60 ${
                      active ? "text-brand-700" : "text-slate-700"
                    }`}
                  >
                    {busy === c.id_kantor ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Check size={14} className={active ? "" : "opacity-0"} />
                    )}
                    <span className="flex-1 min-w-0">
                      <span className="block truncate font-medium">{c.nama_kantor || c.id_kantor}</span>
                      <span className="block text-[11px] text-slate-400">
                        Kode {c.id_kantor}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {error && (
            <div className="px-3 pb-2 text-xs text-red-700">{error}</div>
          )}
        </div>
      )}
    </div>
  );
}
