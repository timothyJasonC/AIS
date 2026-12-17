"use client";

// Hub Setup: kelompok data reference ditata jadi kartu per grup (Company, GL,
// Item, Employee, Transaksi, Sistem) pakai flex-wrap 1/2/3 kolom responsive.
// Klik sebuah item bawa ke halaman per-page-nya (/setup/<slug>) — bukan tab
// notebook — jadi query API tiap halaman tetap lazy: cuma jalan pas halamannya
// dibuka.

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2, Warehouse, Network, Briefcase, BookOpen, Landmark, Wrench,
  Layers, Percent, CalendarClock, Ruler, Tags, MapPin, IdCard, UserRoundCog,
  PiggyBank, Wallet, CalendarOff, ListTree, Gauge, UserCog, SlidersHorizontal,
  Package, ChevronRight, Coins,
} from "lucide-react";
import { isAdmin, loadAccess, levelOf, type AccessInfo } from "@/lib/access";

type SetupItem = {
  href: string;
  label: string;
  icon: any;
  mod?: string;
  onlyAdmin?: boolean;
};
type SetupGroup = { title: string; icon: any; items: SetupItem[] };

const GROUPS: SetupGroup[] = [
  {
    title: "Company",
    icon: Building2,
    items: [
      { href: "/setup/companies", label: "Company", icon: Building2, mod: "setup" },
      { href: "/setup/warehouses", label: "Warehouse", icon: Warehouse, mod: "setup" },
      { href: "/setup/departments", label: "Department", icon: Network, mod: "setup" },
      { href: "/setup/working-areas", label: "Working Area", icon: MapPin, mod: "setup" },
    ],
  },
  {
    title: "GL",
    icon: BookOpen,
    items: [
      { href: "/setup/gl-accounts", label: "GL Account", icon: BookOpen, mod: "setup" },
      { href: "/setup/bank-accounts", label: "Bank Account", icon: Landmark, mod: "masters" },
      { href: "/setup/analytic", label: "Analytic Account", icon: Briefcase, mod: "setup" },
      { href: "/setup/journals", label: "Journals", icon: Landmark, mod: "setup" },
      { href: "/setup/accounts", label: "Akun Default", icon: Coins, mod: "setup" },
      { href: "/setup/fiscal-types", label: "Fiscal Type", icon: Layers, mod: "setup" },
      { href: "/setup/taxes", label: "Tax", icon: Percent, mod: "setup" },
      { href: "/setup/budget", label: "Budget Department", icon: PiggyBank, mod: "setup" },
      { href: "/setup/dept-openings", label: "OB Department", icon: Wallet, mod: "setup" },
    ],
  },
  {
    title: "Item",
    icon: Package,
    items: [
      { href: "/setup/item-units", label: "Item Unit", icon: Ruler, mod: "setup" },
      { href: "/setup/item-categories", label: "Item Category", icon: Tags, mod: "setup" },
      { href: "/setup/asset-types", label: "Asset Type", icon: Wrench, mod: "setup" },
    ],
  },
  {
    title: "Employee",
    icon: IdCard,
    items: [
      { href: "/setup/employees", label: "Employee", icon: IdCard, mod: "setup" },
      { href: "/setup/employee-types", label: "Employee Type", icon: UserRoundCog, mod: "setup" },
    ],
  },
  {
    title: "Task",
    icon: ListTree,
    items: [
      { href: "/setup/transaction-types", label: "Tipe Transaksi", icon: ListTree, mod: "setup" },
      { href: "/setup/terms", label: "Payment Terms", icon: CalendarClock, mod: "setup" },
      { href: "/setup/day-offs", label: "Hari Libur (Day-Off)", icon: CalendarOff, mod: "setup" },
    ],
  },
  {
    title: "Sistem",
    icon: Gauge,
    items: [
      { href: "/setup/config", label: "Parameter Sistem", icon: Gauge, mod: "setup" },
      { href: "/setup/users", label: "Users", icon: UserCog, onlyAdmin: true },
    ],
  },
];

export default function SetupPage() {
  // undefined = masih loading; null = gagal load (jangan filter, BE tetap gerbang)
  const [access, setAccess] = useState<AccessInfo | null | undefined>(undefined);

  useEffect(() => {
    let on = true;
    loadAccess()
      .then((a) => on && setAccess(a))
      .catch(() => on && setAccess(null));
    return () => {
      on = false;
    };
  }, []);

  // RBAC sama seperti sidebar: item tak boleh dibaca disembunyiin; grup yang
  // isinya kosong ikut ilang.
  const visible = (access ? GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) =>
      it.onlyAdmin ? access.role === "admin" || isAdmin() : levelOf(access, it.mod) >= 1
    ),
  })) : GROUPS
  ).filter((g) => g.items.length > 0);

  if (access === undefined) {
    return (
      <div className="flex items-center gap-2 py-10 text-slate-400">
        <SlidersHorizontal className="animate-spin" size={16} /> Memuat...
      </div>
    );
  }
  if (visible.length === 0) {
    return (
      <div className="py-10 text-sm text-slate-400">
        Kamu tidak punya akses ke area Setup. Hubungi administrator.
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5 flex items-center gap-2">
        <SlidersHorizontal size={18} className="text-brand-600" />
        <h1 className="text-lg font-semibold text-slate-800">Setup</h1>
        <span className="text-sm text-slate-400">Data reference &amp; parameter sistem</span>
      </div>

      {/* Flexbox: 1 kolom di mobile, 2 di tablet, 3 di desktop */}
      <div className="flex flex-wrap gap-4">
        {visible.map((g) => (
          <section
            key={g.title}
            className="flex min-w-0 flex-1 basis-full flex-col rounded-xl border border-slate-200 bg-white shadow-sm sm:basis-[calc(50%-0.5rem)] xl:basis-[calc((100%-2rem)/3)]"
          >
            <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <g.icon size={16} />
              </span>
              <h2 className="text-sm font-semibold text-slate-700">{g.title}</h2>
              <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
                {g.items.length}
              </span>
            </header>
            <ul className="flex flex-col py-1">
              {g.items.map((it) => (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    className="group flex items-center gap-2.5 px-4 py-2 text-sm text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                  >
                    <it.icon size={15} className="shrink-0 text-slate-400 group-hover:text-brand-600" />
                    <span className="min-w-0 truncate">{it.label}</span>
                    <ChevronRight
                      size={14}
                      className="ml-auto shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
