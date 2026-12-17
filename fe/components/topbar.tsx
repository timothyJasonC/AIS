"use client";

// Topbar ala referensi AIS Web: pencarian global (halaman/laporan, akun COA,
// transaksi), lonceng persetujuan (badge = jenis dokumen yang menunggu),
// dan chip user (nama + role) dengan menu keluar. CompanySwitcher tetap di
// topbar karena app ini multi-company (referensi single-company).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell, ChevronDown, ChevronRight, Clock, FileCheck2, FileText, LogOut,
  NotebookPen, Search,
} from "lucide-react";
import { api, clearSession, getUser } from "@/lib/api";
import { clearAccess } from "@/lib/access";

const PAGES: { label: string; href: string }[] = [
  { label: "Dashboard", href: "/" },
  { label: "Item", href: "/items" },
  { label: "Customer", href: "/customers" },
  { label: "Vendor", href: "/vendors" },
  { label: "Sales Invoice", href: "/sales/invoices" },
  { label: "Purchase Invoice", href: "/purchase/invoices" },
  { label: "Jurnal Umum", href: "/journal" },
  { label: "Pembayaran", href: "/payments" },
  { label: "Riwayat Transaksi", href: "/transactions" },
  { label: "Buku Kas & Bank", href: "/cashbook" },
  { label: "Recon Piutang/Utang", href: "/recon" },
  { label: "Laporan Neraca", href: "/reports/balance-sheet" },
  { label: "Laba Rugi", href: "/reports/profit-loss" },
  { label: "Neraca Saldo", href: "/reports/trial-balance" },
  { label: "Setup", href: "/setup" },
];

type Hit = { label: string; sub?: string; href: string };

export function TopSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<{ pages: Hit[]; accounts: Hit[]; trx: Hit[] }>({
    pages: [], accounts: [], trx: [],
  });
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // debounce: cari akun + transaksi di server, halaman difilter lokal
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) {
      setHits({ pages: [], accounts: [], trx: [] });
      return;
    }
    const t = setTimeout(async () => {
      const lower = s.toLowerCase();
      const pages = PAGES.filter((p) => p.label.toLowerCase().includes(lower))
        .map((p) => ({ label: p.label, href: p.href }));
      const [acc, trx] = await Promise.all([
        api("/setup/gl-accounts", { query: { q1: s, page: 1, page_size: 5 } })
          .then((d) => (d.rows ?? []).map((r: any) => ({
            label: `${r.account_no} · ${r.account_name}`,
            sub: "Buku kas & bank",
            href: `/cashbook?account=${encodeURIComponent(r.account_no)}`,
          })))
          .catch(() => []),
        api("/transactions", { query: { q: s, limit: 10 } })
          .then((d) => {
            // view = satu baris per leg jurnal: dedupe per dokumen
            const seen = new Set<string>();
            const out: Hit[] = [];
            for (const r of d.rows ?? []) {
              const label = r.no_dokumen || r.kode_transaksi;
              if (seen.has(label)) continue;
              seen.add(label);
              out.push({
                label,
                sub: r.keterangan || r.account_name,
                href: `/transactions?q=${encodeURIComponent(label)}`,
              });
              if (out.length >= 5) break;
            }
            return out;
          })
          .catch(() => []),
      ]);
      setHits({ pages, accounts: acc, trx });
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  function go(href: string) {
    setOpen(false);
    setQ("");
    router.push(href);
  }

  const sections: { title: string; items: Hit[] }[] = [
    { title: "Halaman & Laporan", items: hits.pages },
    { title: "Akun", items: hits.accounts },
    { title: "Transaksi", items: hits.trx },
  ].filter((s) => s.items.length > 0);

  return (
    <div ref={boxRef} className="relative w-full max-w-md">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && q.trim()) go(`/transactions?q=${encodeURIComponent(q.trim())}`);
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Cari transaksi, akun, atau laporan..."
        className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none"
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 top-11 z-50 max-h-96 w-full overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          {sections.length === 0 && (
            <div className="px-4 py-3 text-sm text-slate-500">Tidak ada hasil untuk “{q}”.</div>
          )}
          {sections.map((s) => (
            <div key={s.title}>
              <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {s.title}
              </div>
              {s.items.map((h, i) => (
                <button
                  key={`${s.title}-${i}`}
                  type="button"
                  onClick={() => go(h.href)}
                  className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1 truncate text-slate-700">{h.label}</span>
                  {h.sub && <span className="truncate text-xs text-slate-400">{h.sub}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const TONE: Record<string, string> = {
  amber: "bg-amber-50 text-amber-600",
  blue: "bg-blue-50 text-blue-600",
  green: "bg-emerald-50 text-emerald-600",
  slate: "bg-slate-100 text-slate-500",
};

function approvalIcon(key: string) {
  if (key === "payments") return NotebookPen;
  if (key === "sales_invoice") return FileCheck2;
  if (key === "recon") return Clock;
  return FileText;
}

type Approval = {
  key: string; label: string; sub: string; count: number | null;
  href: string; tone: string; primary: boolean;
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Approval[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ approvals: Approval[] }>("/dashboard/overview")
      .then((d) => setRows(d.approvals.filter((a) => a.primary)))
      .catch(() => setRows([]));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const badge = rows.filter((r) => (r.count ?? 0) > 0).length;

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Persetujuan menunggu"
        className="relative rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
      >
        <Bell size={18} />
        {badge > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {badge}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-50 w-96 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          <div className="px-4 py-2 text-sm font-semibold text-slate-700">Persetujuan & Tugas</div>
          {rows.length === 0 && (
            <div className="px-4 py-3 text-sm text-slate-500">Tidak ada tugas menunggu.</div>
          )}
          {rows.map((r) => {
            const Icon = approvalIcon(r.key);
            return (
              <Link
                key={r.key}
                href={r.href}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50"
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${TONE[r.tone] ?? TONE.slate}`}>
                  <Icon size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-slate-700">{r.label}</span>
                  <span className="block text-xs text-slate-500">{r.sub}</span>
                </span>
                <ChevronRight size={15} className="shrink-0 text-slate-400" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function UserMenu() {
  const router = useRouter();
  const user = getUser();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const name = user?.fullname || user?.username || "User";
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const role = user?.role === "admin" ? "Admin" : (user?.role || "User");

  function logout() {
    clearSession();
    clearAccess();
    router.replace("/login");
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-slate-100"
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">
          {initials}
        </span>
        <span className="hidden text-left xl:block">
          <span className="block text-sm font-semibold leading-tight text-slate-800">{name}</span>
          <span className="block text-xs leading-tight text-slate-500">{role}</span>
        </span>
        <ChevronDown size={15} className="text-slate-400" />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-56 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <div className="truncate text-sm font-semibold text-slate-800">{name}</div>
            <div className="truncate text-xs text-slate-500">{user?.nama_kantor || user?.id_kantor}</div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50"
          >
            <LogOut size={15} className="text-slate-400" /> Keluar
          </button>
        </div>
      )}
    </div>
  );
}