"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { api, getToken, setSession } from "@/lib/api";
import { loadAccess } from "@/lib/access";
import { GlobalConfirm } from "@/components/confirm";
import { Sidebar } from "@/components/sidebar";
import { CompanySwitcher } from "@/components/company_switcher";
import { Menu, SlidersHorizontal, X } from "lucide-react";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
    } else {
      setReady(true);
      loadAccess().catch(() => {}); // one shared /auth/permissions fetch for sidebar + pages
      // refresh the localStorage user from the JWT (adds nama_kantor for old
      // sessions, picks up a company switch made in another tab)
      api("/auth/me")
        .then((u) => setSession(getToken()!, u))
        .catch(() => {});
    }
  }, [router]);

  // Extra safety net: close the drawer whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-400">
        <SlidersHorizontal className="animate-spin mr-2" /> Memuat...
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      {/* Mobile top bar with hamburger (hidden on lg+) */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 bg-slate-900 px-4 text-white shadow-md lg:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Tutup menu" : "Buka menu"}
          aria-expanded={mobileOpen}
          className="rounded-md p-2 text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <span className="font-bold tracking-wide">BeMediOn</span>
        <div className="ml-auto">
          <CompanySwitcher dark />
        </div>
      </header>

      <Sidebar mobileOpen={mobileOpen} onCloseMobile={closeMobile} />

      {/* Desktop: Odoo-style top header carrying the active-company switcher */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="hidden lg:flex h-14 shrink-0 items-center justify-end gap-3 border-b border-slate-200 bg-white px-6">
          <span className="mr-auto text-sm text-slate-400">
            Semua data & dokumen baru mengikuti company aktif ini
          </span>
          <CompanySwitcher />
        </header>

        {/* Neraca = laporan 2 kolom lebar: lepas plafon max-w khusus route ini
            (tetap di dalam kolom konten, jadi tidak menabrak sidebar) */}
        <main
          className={`${
            pathname === "/reports/balance-sheet" ? "max-w-none" : "max-w-7xl"
          } min-w-0 flex-1 p-6 pt-20 lg:pt-6`}
        >
          {children}
        </main>
      </div>

      {/* one app-wide confirm modal for every confirmAction() call */}
      <GlobalConfirm />
    </div>
  );
}
