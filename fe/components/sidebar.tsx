"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard, Package, Users, Truck, ShoppingCart, FileText, FilePlus2,
  Car, Undo2, Boxes, ClipboardList, SlidersHorizontal, Building2, Warehouse,
  Network, BookOpen, Percent, LogOut, ScrollText, UserCog, Ruler,
  Scale, TrendingUp, ChevronDown, PanelLeftClose, PanelLeftOpen, X,
  NotebookPen, Hammer, HandCoins, ClipboardCheck, Landmark, Wrench, Layers,
  ListChecks, CalendarClock, Tags, MapPin, IdCard, UserRoundCog, PackageSearch,
} from "lucide-react";
import { clearSession, getUser } from "@/lib/api";
import { useEffect, useRef, useState } from "react";

const NAV = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  {
    label: "Master Data",
    items: [
      { label: "Item", href: "/items", icon: Package },
      { label: "Customer", href: "/customers", icon: Users },
      { label: "Vendor", href: "/vendors", icon: Truck },
      { label: "Aset Tetap", href: "/assets", icon: Hammer },
    ],
  },
  {
    label: "Penjualan",
    items: [
      { label: "Sales Quotation", href: "/sales/quotations", icon: FileText },
      { label: "Sales Order", href: "/sales/orders", icon: FilePlus2 },
      { label: "Delivery Order", href: "/sales/delivery-orders", icon: Car },
      { label: "Sales Invoice", href: "/sales/invoices", icon: ShoppingCart },
      { label: "Sales Return", href: "/sales/returns", icon: Undo2 },
    ],
  },
  {
    label: "Pembelian",
    items: [
      { label: "Purchase Quotation", href: "/purchase/quotations", icon: FileText },
      { label: "Purchase Order", href: "/purchase/orders", icon: FilePlus2 },
      { label: "Receive Item", href: "/purchase/receive-items", icon: Boxes },
      { label: "Purchase Invoice", href: "/purchase/invoices", icon: ShoppingCart },
      { label: "Purchase Return", href: "/purchase/returns", icon: Undo2 },
    ],
  },
  {
    label: "Inventory",
    items: [
      { label: "Item Order", href: "/inventory/orders", icon: PackageSearch },
      { label: "Item Transfer", href: "/inventory/transfers", icon: Network },
      { label: "Item Adjustment", href: "/inventory/adjustments", icon: ClipboardList },
    ],
  },
  {
    label: "Transaksi",
    items: [
      { label: "Riwayat Transaksi", href: "/transactions", icon: ScrollText },
      { label: "Jurnal Umum", href: "/journal", icon: NotebookPen },
      { label: "Pembayaran", href: "/payments", icon: HandCoins },
      { label: "Recon Piutang/Utang", href: "/recon", icon: ClipboardCheck },
      { label: "Buku Kas & Bank", href: "/cashbook", icon: Landmark },
    ],
  },
  {
    label: "Laporan",
    items: [
      { label: "Laporan Neraca", href: "/reports/balance-sheet", icon: Scale },
      { label: "Laba Rugi", href: "/reports/profit-loss", icon: TrendingUp },
      { label: "Neraca Saldo", href: "/reports/trial-balance", icon: ListChecks },
    ],
  },
  {
    label: "Setup",
    items: [
      { label: "Branch / Kantor", href: "/setup/branches", icon: Building2 },
      { label: "Warehouse", href: "/setup/warehouses", icon: Warehouse },
      { label: "Department", href: "/setup/departments", icon: Network },
      { label: "GL Account", href: "/setup/gl-accounts", icon: BookOpen },
      { label: "Bank Account", href: "/setup/bank-accounts", icon: Landmark },
      { label: "Asset Type", href: "/setup/asset-types", icon: Wrench },
      { label: "Fiscal Type", href: "/setup/fiscal-types", icon: Layers },
      { label: "Tax", href: "/setup/taxes", icon: Percent },
      { label: "Payment Terms", href: "/setup/terms", icon: CalendarClock },
      { label: "Item Unit", href: "/setup/item-units", icon: Ruler },
      { label: "Item Category", href: "/setup/item-categories", icon: Tags },
      { label: "Working Area", href: "/setup/working-areas", icon: MapPin },
      { label: "Employee", href: "/setup/employees", icon: IdCard },
      { label: "Employee Type", href: "/setup/employee-types", icon: UserRoundCog },
      { label: "Users", href: "/setup/users", icon: UserCog },
    ],
  },
];

const STORAGE_KEY = "median_sidebar";

type StoredPrefs = { collapsed?: boolean; closedGroups?: string[] };

function loadPrefs(): StoredPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredPrefs) : {};
  } catch {
    return {};
  }
}

function isActive(href: string | undefined, pathname: string) {
  return href === pathname || (href !== undefined && href !== "/" && pathname.startsWith(href + "/"));
}

function sectionIsActive(section: (typeof NAV)[number], pathname: string) {
  if (!section.items) return isActive(section.href, pathname);
  return section.items.some((it) => isActive(it.href, pathname));
}

export function Sidebar({
  mobileOpen,
  onCloseMobile,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<{ fullname: string; username: string; id_kantor: string; id_cabang: string } | null>(null);
  const [collapsed, setCollapsed] = useState(false); // desktop icon rail (lg+)
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set()); // accordion state
  const [mounted, setMounted] = useState(false);
  const firstPathname = useRef(pathname);

  useEffect(() => {
    setUser(getUser());
    const prefs = loadPrefs();
    if (prefs.collapsed) setCollapsed(true);
    if (Array.isArray(prefs.closedGroups)) setClosedGroups(new Set(prefs.closedGroups));
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ collapsed, closedGroups: [...closedGroups] } satisfies StoredPrefs)
      );
    } catch {
      /* storage unavailable (private mode, dsb.) */
    }
  }, [collapsed, closedGroups, mounted]);

  // Close drawer on route change (skip the initial render)
  useEffect(() => {
    if (firstPathname.current !== pathname) onCloseMobile();
  }, [pathname, onCloseMobile]);

  // Escape closes drawer + lock body scroll while open
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMobile();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [mobileOpen, onCloseMobile]);

  function logout() {
    clearSession();
    router.replace("/login");
  }

  function toggleGroup(label: string) {
    setClosedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  return (
    <>
      {/* Backdrop (mobile only) */}
      <div
        aria-hidden="true"
        onClick={onCloseMobile}
        className={`fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm transition-opacity duration-300 lg:hidden ${
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 shrink-0 flex-col bg-slate-900 text-slate-300 transition-[transform,width] duration-300 ease-in-out lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:translate-x-0 lg:shadow-none ${
          mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        } ${collapsed ? "lg:w-14" : "lg:w-60"}`}
      >
        <div
          className={`flex items-center justify-between gap-2 border-b border-slate-800 px-5 py-4 ${
            collapsed ? "lg:gap-0 lg:px-2" : ""
          }`}
        >
          <div className={`transition-opacity duration-300 ${collapsed ? "lg:opacity-0 lg:w-0" : ""}`}>
            <div className="text-white font-bold text-lg tracking-wide">BeMediOn</div>
            <div className="text-xs text-slate-400 mt-0.5">Beyond Accounting. Always On.</div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup menu"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X size={18} />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "Lebarkan menu" : "Persempit menu"}
            aria-label={collapsed ? "Lebarkan menu" : "Persempit menu"}
            aria-pressed={collapsed}
            className={`hidden rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:block ${
              collapsed ? "lg:w-full lg:text-center" : ""
            }`}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>

        <nav className={`flex-1 overflow-y-auto py-3 ${collapsed ? "lg:py-1" : ""}`}>
          {NAV.map((section) => {
            if (!section.items) {
              const active = isActive(section.href, pathname);
              return (
                <Link
                  key={section.href}
                  href={section.href!}
                  title={section.label}
                  className={`flex items-center gap-2.5 px-5 py-2 text-sm transition-colors ${
                    active ? "bg-brand-600 text-white" : "hover:bg-slate-800"
                  } ${collapsed ? "lg:justify-center lg:gap-0 lg:px-0" : ""}`}
                >
                  <section.icon size={16} className="shrink-0" />
                  <span className={`transition-opacity duration-300 ${collapsed ? "lg:opacity-0 lg:w-0" : ""}`}>
                    {section.label}
                  </span>
                </Link>
              );
            }

            // Force-open a group that contains the active route; otherwise honor
            // the persisted accordion state. In rail (collapsed) mode groups are
            // always treated as expanded so the icon rail stays usable.
            const hasActive = sectionIsActive(section, pathname);
            const groupOpen = collapsed || hasActive || !closedGroups.has(section.label);
            return (
              <div key={section.label} className={`mb-2 ${collapsed ? "lg:mb-1" : ""}`}>
                <button
                  type="button"
                  onClick={() => toggleGroup(section.label)}
                  aria-expanded={groupOpen}
                  className={`flex w-full items-center justify-between gap-2 px-5 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300 ${
                    collapsed ? "lg:hidden" : ""
                  }`}
                >
                  <span className={`transition-opacity duration-300 ${hasActive ? "text-slate-300" : ""}`}>
                    {section.label}
                  </span>
                  <ChevronDown
                    size={14}
                    className={`shrink-0 transition-transform duration-300 ${groupOpen ? "" : "-rotate-90"}`}
                  />
                </button>
                {/* Grid 0fr -> 1fr trick: animates height without JS measurement.
                    NB: do NOT add lg:hidden here when collapsed — that kills the
                    whole icon column; rail mode keeps this visible (groupOpen
                    is forced true above, so rows are already 1fr). */}
                <div
                  className="grid transition-[grid-template-rows] duration-300 ease-in-out"
                  style={{ gridTemplateRows: groupOpen ? "1fr" : "0fr" }}
                >
                  <div className="min-h-0 overflow-hidden">
                    {section.items.map((it) => {
                      const active = isActive(it.href, pathname);
                      return (
                        <Link
                          key={it.href}
                          href={it.href}
                          title={it.label}
                          className={`flex items-center gap-2.5 px-5 py-1.5 text-sm transition-colors ${
                            active ? "bg-brand-600 text-white" : "hover:bg-slate-800"
                          } ${collapsed ? "lg:justify-center lg:gap-0 lg:px-0" : ""}`}
                        >
                          <it.icon size={15} className="shrink-0" />
                          <span
                            className={`transition-opacity duration-300 ${collapsed ? "lg:opacity-0 lg:w-0" : ""}`}
                          >
                            {it.label}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-slate-800 p-4 text-xs">
          {user && (
            <div
              className={`overflow-hidden transition-opacity duration-300 ${
                collapsed ? "lg:h-0 lg:opacity-0" : ""
              }`}
            >
              <div className="truncate text-white">{user.fullname}</div>
              <div className="truncate text-slate-400">
                Kantor {user.id_kantor} · Cabang {user.id_cabang}
              </div>
            </div>
          )}
          <button
            onClick={logout}
            title="Keluar"
            className={`flex items-center gap-2 hover:text-white ${
              collapsed ? "lg:justify-center lg:gap-0" : ""
            }`}
          >
            <LogOut size={14} className="shrink-0" />
            <span className={`transition-opacity duration-300 ${collapsed ? "lg:opacity-0 lg:w-0" : ""}`}>
              Keluar
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
