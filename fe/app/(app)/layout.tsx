"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { getToken } from "@/lib/api";
import { loadAccess } from "@/lib/access";
import { GlobalConfirm } from "@/components/confirm";
import { Sidebar } from "@/components/sidebar";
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
      </header>

      <Sidebar mobileOpen={mobileOpen} onCloseMobile={closeMobile} />

      <main className="max-w-7xl min-w-0 flex-1 p-6 pt-20 lg:pt-6">{children}</main>

      {/* one app-wide confirm modal for every confirmAction() call */}
      <GlobalConfirm />
    </div>
  );
}
