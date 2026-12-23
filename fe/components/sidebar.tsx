"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard, Package, Users, Truck, ShoppingCart, FileText, FilePlus2,
  Car, Undo2, Boxes, ClipboardList, SlidersHorizontal, Network, LogOut,
  ScrollText, Scale, TrendingUp, ChevronDown, X,
  NotebookPen, Hammer, HandCoins, ClipboardCheck, Landmark,
  ListChecks, PackageSearch, FolderTree, PieChart, Database, Settings, BookOpen,
} from "lucide-react";
import { clearSession, getUser } from "@/lib/api";
import { clearAccess, loadAccess, levelOf, type AccessInfo } from "@/lib/access";
import { useEffect, useRef, useState } from "react";

// mod: satu modul wajib read; mods: cukup read di SALAH SATU modul (mis. Stock
// juga terlihat oleh user sales/purchase — BE memberi read /inventory/stock*).
type NavItem = { label: string; href: string; icon: any; mod?: string; mods?: string[]; onlyAdmin?: boolean };
type NavSection = { label: string; href?: string; icon?: any; mod?: string; items?: NavItem[] };

const NAV: NavSection[] = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  {
    label: "Master Data",
    icon: Database,
    items: [
      { label: "Item", href: "/items", icon: Package, mod: "masters" },
      { label: "Customer", href: "/customers", icon: Users, mod: "masters" },
      { label: "Vendor", href: "/vendors", icon: Truck, mod: "masters" },
      { label: "Aset Tetap", href: "/assets", icon: Hammer, mod: "assets" },
    ],
  },
  {
    label: "Penjualan",
    icon: ShoppingCart,
    items: [
      { label: "Sales Quotation", href: "/sales/quotations", icon: FileText, mod: "sales" },
      { label: "Sales Order", href: "/sales/orders", icon: FilePlus2, mod: "sales" },
      { label: "Delivery Order", href: "/sales/delivery-orders", icon: Car, mod: "sales" },
      { label: "Sales Invoice", href: "/sales/invoices", icon: ShoppingCart, mod: "sales" },
      { label: "Sales Return", href: "/sales/returns", icon: Undo2, mod: "sales" },
    ],
  },
  {
    label: "Pembelian",
    icon: Truck,
    items: [
      { label: "Purchase Quotation", href: "/purchase/quotations", icon: FileText, mod: "purchase" },
      { label: "Purchase Order", href: "/purchase/orders", icon: FilePlus2, mod: "purchase" },
      { label: "Receive Item", href: "/purchase/receive-items", icon: Boxes, mod: "purchase" },
      { label: "Purchase Invoice", href: "/purchase/invoices", icon: ShoppingCart, mod: "purchase" },
      { label: "Purchase Return", href: "/purchase/returns", icon: Undo2, mod: "purchase" },
    ],
  },
  {
    label: "Inventory",
    icon: Boxes,
    items: [
      { label: "Stock", href: "/inventory/stock", icon: Boxes, mods: ["inventory", "sales", "purchase"] },
      { label: "Item Order", href: "/inventory/orders", icon: PackageSearch, mod: "inventory" },
      { label: "Item Transfer", href: "/inventory/transfers", icon: Network, mod: "inventory" },
      { label: "Item Adjustment", href: "/inventory/adjustments", icon: ClipboardList, mod: "inventory" },
      { label: "Item Grouping", href: "/inventory/groupings", icon: FolderTree, mod: "inventory" },
    ],
  },
  {
    label: "Transaksi",
    icon: ScrollText,
    items: [
      { label: "Riwayat Transaksi", href: "/transactions", icon: ScrollText, mod: "journal" },
      { label: "Jurnal Umum", href: "/journal", icon: NotebookPen, mod: "journal" },
      { label: "Pembayaran", href: "/payments", icon: HandCoins, mod: "journal" },
      { label: "Recon Piutang/Utang", href: "/recon", icon: ClipboardCheck, mod: "journal" },
      { label: "Buku Kas & Bank", href: "/cashbook", icon: Landmark, mod: "journal" },
    ],
  },
  {
    label: "Laporan",
    icon: PieChart,
    items: [
      { label: "Laporan Neraca", href: "/reports/balance-sheet", icon: Scale, mod: "reports" },
      { label: "Laba Rugi", href: "/reports/profit-loss", icon: TrendingUp, mod: "reports" },
      { label: "Neraca Saldo", href: "/reports/trial-balance", icon: ListChecks, mod: "reports" },
      { label: "General Ledger", href: "/reports/general-ledger", icon: BookOpen, mod: "reports" },
      { label: "Analitik Pembelian", href: "/reports/analytic", icon: PieChart, mod: "reports" },
    ],
  },
  // Setup jadi SATU menu; isi sub-menumya pindah ke tab notebook di /setup.
  { label: "Setup", href: "/setup", icon: Settings, mod: "setup" },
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
  const [user, setUser] = useState<{ fullname: string; username: string; role: string; id_kantor: string; id_cabang: string } | null>(null);
  const [access, setAccess] = useState<AccessInfo | null>(null);
  const [collapsed, setCollapsed] = useState(false); // desktop icon rail (lg+)
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set()); // accordion state
  const [mounted, setMounted] = useState(false);
  const firstPathname = useRef(pathname);

  useEffect(() => {
    setUser(getUser());
    loadAccess().then(setAccess).catch(() => setAccess(null));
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

  // Hamburger di topbar (components/topbar via layout) me-collapse rail desktop
  useEffect(() => {
    const onToggle = () => setCollapsed((v) => !v);
    window.addEventListener("median:toggle-sidebar", onToggle);
    return () => window.removeEventListener("median:toggle-sidebar", onToggle);
  }, []);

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
    clearAccess();
    router.replace("/login");
  }

  // RBAC menu filtering: hide items whose module the user cannot even read;
  // a whole group disappears when nothing inside it survives.
  const allowed = (it: NavItem) => {
    if (it.onlyAdmin) return user?.role === "admin" || access?.role === "admin";
    if (it.mods) return it.mods.some((m) => levelOf(access, m) >= 1);
    if (it.mod === undefined) return true;
    return levelOf(access, it.mod) >= 1;
  };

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
        className={`fixed inset-y-0 left-0 z-50 flex w-60 shrink-0 flex-col bg-[#102a43] text-slate-300 transition-[transform,width] duration-300 ease-in-out lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:translate-x-0 lg:shadow-none ${
          mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        } ${collapsed ? "lg:w-14" : "lg:w-60"}`}
      >
        <div
          className={`flex items-center justify-between gap-2 border-b border-white/10 px-5 py-4 ${
            collapsed ? "lg:gap-0 lg:px-2" : ""
          }`}
        >
          <div className={`flex items-center gap-3 transition-opacity duration-300 ${collapsed ? "lg:opacity-0 lg:w-0" : ""}`}>
            <img src="/logo.svg" alt="Logo AIS Web" className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <div className="text-white font-bold text-lg leading-tight tracking-wide">AIS Web</div>
              <div className="mt-0.5 whitespace-nowrap text-[10px] leading-tight text-slate-400">
                Accounting Information System
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup menu"
            className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X size={18} />
          </button>
        </div>

        <nav className={`thin-scroll flex-1 overflow-y-auto py-3 ${collapsed ? "lg:py-1" : ""}`}>
          {NAV.map((section) => {
            const items = section.items?.filter(allowed) ?? [];
            if (section.items && items.length === 0) return null;
            if (!section.items) {
              // menu tunggal (mis. Setup) juga ikut filter RBAC by mod
              if (section.mod && levelOf(access, section.mod) < 1) return null;
              const active = isActive(section.href, pathname);
              return (
                <Link
                  key={section.href}
                  href={section.href!}
                  title={section.label}
                  className={`mx-2 flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${
                    active ? "bg-brand-600 text-white" : "hover:bg-white/5"
                  } ${collapsed ? "lg:mx-1 lg:justify-center lg:gap-0 lg:px-2" : ""}`}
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
                  className={`mx-2 flex w-[calc(100%-1rem)] items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-slate-300 hover:bg-white/5 ${
                    collapsed ? "lg:hidden" : ""
                  }`}
                >
                  {section.icon && <section.icon size={16} className="shrink-0" />}
                  <span className={`flex-1 truncate transition-opacity duration-300 ${hasActive ? "text-white" : ""}`}>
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
                    {items.map((it) => {
                      const active = isActive(it.href, pathname);
                      return (
                        <Link
                          key={it.href}
                          href={it.href}
                          title={it.label}
                          className={`mx-2 flex items-center gap-2.5 rounded-md px-3 py-1.5 pl-9 text-sm transition-colors ${
                            active ? "bg-brand-600 text-white" : "hover:bg-white/5"
                          } ${collapsed ? "lg:mx-1 lg:justify-center lg:gap-0 lg:px-2" : ""}`}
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

        <div className="space-y-2 border-t border-white/10 p-4 text-xs">
          {user && (
            <div
              className={`overflow-hidden transition-opacity duration-300 ${
                collapsed ? "lg:h-0 lg:opacity-0" : ""
              }`}
            >
              <div className="truncate text-white">{user.fullname}</div>
              <div className="truncate text-slate-400">
                {(user as any).nama_kantor || user.id_kantor}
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
