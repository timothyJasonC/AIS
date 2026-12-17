"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { api, getToken, setSession } from "@/lib/api";
import { loadAccess } from "@/lib/access";
import { GlobalConfirm } from "@/components/confirm";
import { Sidebar } from "@/components/sidebar";
import { CompanySwitcher } from "@/components/company_switcher";
import { NotificationBell, TopSearch, UserMenu } from "@/components/topbar";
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
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 bg-[#102a43] px-4 text-white shadow-md lg:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Tutup menu" : "Buka menu"}
          aria-expanded={mobileOpen}
          className="rounded-md p-2 text-slate-300 hover:bg-white/10 hover:text-white"
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <img src="/logo.svg" alt="" className="h-7 w-7" />
        <span className="font-bold tracking-wide">AIS Web</span>
        <div className="ml-auto">
          <CompanySwitcher dark />
        </div>
      </header>

      <Sidebar mobileOpen={mobileOpen} onCloseMobile={closeMobile} />

      {/* Topbar ala referensi AIS Web: hamburger (collapse sidebar), pencarian
          global, company switcher, lonceng persetujuan, chip user. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="hidden lg:flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("median:toggle-sidebar"))}
            aria-label="Persempit atau lebarkan menu"
            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <Menu size={18} />
          </button>
          <TopSearch />
          <div className="ml-auto flex items-center gap-2">
            <CompanySwitcher />
            <NotificationBell />
            <UserMenu />
          </div>
        </header>

        {/* Konten penuh mengikuti lebar layar (permintaan user 2026-12-15):
            dulu dikunci max-w-7xl sehingga list di layar lebar tidak menyesuaikan.
            Laporan yang memang butuh plafon (mis. Neraca 2 kolom) mengatur
            lebarnya sendiri lewat komponen report.tsx (max-w-4xl + mx-auto). */}
        <main className="min-w-0 flex-1 p-6 pt-20 lg:pt-6">
          {children}
        </main>
      </div>

      {/* one app-wide confirm modal for every confirmAction() call */}
      <GlobalConfirm />
    </div>
  );
}
