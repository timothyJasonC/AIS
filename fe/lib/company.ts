"use client";

// Multi-company (Odoo-style active company). A company = id_kantor; the
// active one is baked into the JWT (every API call is scoped by it), so a
// switch = POST /auth/company re-issues the token and we reload — pages and
// new rows then automatically follow the new company.

import { api, getToken, setSession } from "@/lib/api";

export interface CompanyRow {
  id_kantor: string;
  nama_kantor: string;
  status_aktif: number;
}

export async function fetchCompanies(): Promise<CompanyRow[]> {
  const d = await api("/auth/companies");
  return (d.rows ?? []) as CompanyRow[];
}

// Re-issue the token for another company, store it, full reload (the safe
// way to flush every cached page — sidebar counts, lists, open forms).
export async function switchCompany(id_kantor: string): Promise<void> {
  const d = await api("/auth/company", { method: "POST", body: { id_kantor } });
  setSession(d.token, d.user);
  window.location.reload();
}
