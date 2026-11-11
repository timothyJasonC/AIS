"use client";

// Module access (RBAC) client-side mirror of be/app/core/access.py.
// BE: GET /api/auth/permissions -> {role, access:{module: level}}; role=admin
// implies every level. UI filtering is cosmetic — the real gate is the BE
// middleware (403 with an Indonesian message that api() surfaces as-is).

import { useEffect, useState } from "react";
import { api, getUser } from "./api";

export type Level = 0 | 1 | 2 | 3; // none / read / write / authorize

export const LEVEL_LABELS: Record<Exclude<Level, 0>, string> = {
  1: "Lihat saja",
  2: "Simpan & hapus",
  3: "Bisa otorisasi",
};

export const MODULES: { key: string; label: string }[] = [
  { key: "masters", label: "Master Data (Item, Customer, Vendor, Rekening)" },
  { key: "sales", label: "Penjualan" },
  { key: "purchase", label: "Pembelian" },
  { key: "inventory", label: "Inventory" },
  { key: "assets", label: "Aset Tetap" },
  { key: "journal", label: "Jurnal, Pembayaran, Recon & Buku Kas" },
  { key: "reports", label: "Laporan Keuangan & Tutup Buku" },
  { key: "setup", label: "Setup / Data Reference" },
];

// first /api segment -> module (MUST stay in sync with core/access.py)
const FIRST_SEGMENT: Record<string, string> = {
  items: "masters", customers: "masters", vendors: "masters", "bank-accounts": "masters",
  sales: "sales", purchase: "purchase", inventory: "inventory", assets: "assets",
  journal: "journal", payments: "journal", recon: "journal", cashbook: "journal",
  transactions: "journal",
  "balance-sheet": "reports", "profit-loss": "reports", reports: "reports",
  setup: "setup",
};

export function moduleOf(apiPath: string): string | undefined {
  return FIRST_SEGMENT[apiPath.replace(/^\/api/, "").split("/").filter(Boolean)[0] ?? ""];
}

export interface AccessInfo {
  role: string;
  access: Record<string, string>; // module -> read|write|authorize (absent = none)
}

const RANK: Record<string, Level> = { read: 1, write: 2, authorize: 3 };

let cached: Promise<AccessInfo> | null = null;

export function loadAccess(force = false): Promise<AccessInfo> {
  if (!cached || force) {
    cached = api<AccessInfo>("/auth/permissions").catch((e) => {
      cached = null; // never cache a failure
      throw e;
    });
  }
  return cached;
}

export function clearAccess(): void {
  cached = null;
}

export function isAdmin(): boolean {
  return getUser()?.role === "admin";
}

export function levelOf(info: AccessInfo | null, module?: string): Level {
  if (!module) return 3; // unguarded area
  if (!info) return isAdmin() ? 3 : 0;
  if (info.role === "admin") return 3;
  return RANK[info.access[module] ?? ""] ?? 0;
}

// Per-page hook: resolves the caller's level for the module behind an API
// path; while unresolved we assume the strictest level (0) so buttons don't
// flicker into view before hiding.
export function useModuleLevel(apiPath: string): { ready: boolean; level: Level; module?: string } {
  const module = moduleOf(apiPath);
  const [state, setState] = useState<{ ready: boolean; level: Level }>({ ready: false, level: 0 });
  useEffect(() => {
    let on = true;
    if (!module) {
      setState({ ready: true, level: 3 });
      return;
    }
    loadAccess()
      .then((info) => on && setState({ ready: true, level: levelOf(info, module) }))
      .catch(() => on && setState({ ready: true, level: isAdmin() ? 3 : 0 }));
    return () => {
      on = false;
    };
  }, [module]);
  return { ...state, module };
}
