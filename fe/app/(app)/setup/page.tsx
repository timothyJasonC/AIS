"use client";

// Setup terpusat: semua data reference jadi satu menu dengan tab notebook.
// Komponen tab hanya di-mount saat tab-nya aktif -> query API tiap sub-menu
// baru jalan pas tab tersebut dibuka (lazy load), dan jalan lagi tiap kali
// pindah ke tab itu (komponen unmount/mount ulang, jadi datanya selalu fresh).
// Tab aktif disimpan di query param (?tab=...) supaya deep-link & refresh aman.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2, Warehouse, Network, Briefcase, BookOpen, Landmark, Wrench,
  Layers, Percent, CalendarClock, Ruler, Tags, MapPin, IdCard, UserRoundCog,
  PiggyBank, Wallet, CalendarOff, ListTree, Gauge, UserCog, SlidersHorizontal,
} from "lucide-react";
import { isAdmin, loadAccess, levelOf, type AccessInfo } from "@/lib/access";

import CompaniesPage from "./companies/page";
import WarehousesPage from "./warehouses/page";
import DepartmentsPage from "./departments/page";
import AnalyticPage from "./analytic/page";
import GlAccountsPage from "./gl-accounts/page";
import BankAccountsPage from "./bank-accounts/page";
import AssetTypesPage from "./asset-types/page";
import FiscalTypesPage from "./fiscal-types/page";
import TaxesPage from "./taxes/page";
import TermsPage from "./terms/page";
import ItemUnitsPage from "./item-units/page";
import ItemCategoriesPage from "./item-categories/page";
import WorkingAreasPage from "./working-areas/page";
import EmployeesPage from "./employees/page";
import EmployeeTypesPage from "./employee-types/page";
import BudgetPage from "./budget/page";
import DeptOpeningsPage from "./dept-openings/page";
import DayOffsPage from "./day-offs/page";
import TransactionTypesPage from "./transaction-types/page";
import SysConfigPage from "./config/page";
import UsersPage from "./users/page";

type SetupTab = {
  key: string;
  label: string;
  icon: any;
  mod?: string;
  onlyAdmin?: boolean;
  comp: React.ComponentType;
};

const TABS: SetupTab[] = [
  { key: "company", label: "Company", icon: Building2, mod: "setup", comp: CompaniesPage },
  { key: "warehouse", label: "Warehouse", icon: Warehouse, mod: "setup", comp: WarehousesPage },
  { key: "department", label: "Department", icon: Network, mod: "setup", comp: DepartmentsPage },
  { key: "analytic", label: "Analytic Account", icon: Briefcase, mod: "setup", comp: AnalyticPage },
  { key: "gl-accounts", label: "GL Account", icon: BookOpen, mod: "setup", comp: GlAccountsPage },
  { key: "bank-accounts", label: "Bank Account", icon: Landmark, mod: "masters", comp: BankAccountsPage },
  { key: "asset-types", label: "Asset Type", icon: Wrench, mod: "setup", comp: AssetTypesPage },
  { key: "fiscal-types", label: "Fiscal Type", icon: Layers, mod: "setup", comp: FiscalTypesPage },
  { key: "taxes", label: "Tax", icon: Percent, mod: "setup", comp: TaxesPage },
  { key: "terms", label: "Payment Terms", icon: CalendarClock, mod: "setup", comp: TermsPage },
  { key: "item-units", label: "Item Unit", icon: Ruler, mod: "setup", comp: ItemUnitsPage },
  { key: "item-categories", label: "Item Category", icon: Tags, mod: "setup", comp: ItemCategoriesPage },
  { key: "working-areas", label: "Working Area", icon: MapPin, mod: "setup", comp: WorkingAreasPage },
  { key: "employees", label: "Employee", icon: IdCard, mod: "setup", comp: EmployeesPage },
  { key: "employee-types", label: "Employee Type", icon: UserRoundCog, mod: "setup", comp: EmployeeTypesPage },
  { key: "budget", label: "Budget Department", icon: PiggyBank, mod: "setup", comp: BudgetPage },
  { key: "dept-openings", label: "OB Department", icon: Wallet, mod: "setup", comp: DeptOpeningsPage },
  { key: "day-offs", label: "Hari Libur (Day-Off)", icon: CalendarOff, mod: "setup", comp: DayOffsPage },
  { key: "transaction-types", label: "Tipe Transaksi", icon: ListTree, mod: "setup", comp: TransactionTypesPage },
  { key: "config", label: "Parameter Sistem", icon: Gauge, mod: "setup", comp: SysConfigPage },
  { key: "users", label: "Users", icon: UserCog, onlyAdmin: true, comp: UsersPage },
];

export default function SetupPage() {
  const router = useRouter();
  const [access, setAccess] = useState<AccessInfo | null | undefined>(undefined); // undefined = masih loading
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    const wanted = new URLSearchParams(window.location.search).get("tab");
    loadAccess()
      .then((a) => on && setAccess(a))
      .catch(() => on && setAccess(null)); // gagal load -> tampilkan semua tab; gerbang asli tetap di BE
    setActive(wanted);
    return () => {
      on = false;
    };
  }, []);

  // RBAC sama seperti sidebar: tab yang tak boleh dibaca disembunyikan.
  const visible = TABS.filter((t) => {
    if (!access) return true; // masih loading ATAU gagal load -> jangan filter; BE tetap gerbang asli
    if (t.onlyAdmin) return access.role === "admin" || isAdmin();
    return levelOf(access, t.mod) >= 1;
  });

  const current = visible.find((t) => t.key === active) ?? visible[0];

  function openTab(key: string) {
    setActive(key);
    router.replace(`/setup?tab=${key}`, { scroll: false });
  }

  if (access === undefined) {
    return (
      <div className="flex items-center gap-2 py-10 text-slate-400">
        <SlidersHorizontal className="animate-spin" size={16} /> Memuat...
      </div>
    );
  }
  if (!current) {
    return (
      <div className="py-10 text-sm text-slate-400">
        Kamu tidak punya akses ke area Setup. Hubungi administrator.
      </div>
    );
  }

  const Active = current.comp;

  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <SlidersHorizontal size={18} className="text-brand-600" />
        <h1 className="text-lg font-semibold text-slate-800">Setup</h1>
        <span className="text-sm text-slate-400">Data reference &amp; parameter sistem</span>
      </div>

      {/* Tab bar notebook — bisa di-scroll horizontal kalau penuh */}
      <div
        role="tablist"
        aria-label="Sub-menu Setup"
        className="thin-scroll flex gap-1 overflow-x-auto border-b border-slate-200 pb-px"
      >
        {visible.map((t) => {
          const on = t.key === current.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="setup-tabpanel"
              onClick={() => openTab(t.key)}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors ${
                on
                  ? "border-brand-600 font-semibold text-brand-700"
                  : "border-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              }`}
            >
              <t.icon size={15} className="shrink-0" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Hanya tab aktif yang ter-mount -> query API-nya lazy & ke-repeat tiap pindah tab */}
      <div id="setup-tabpanel" role="tabpanel" aria-label={current.label}>
        <Active key={current.key} />
      </div>
    </div>
  );
}
