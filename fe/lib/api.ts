"use client";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const TOKEN_KEY = "median_token";
export const USER_KEY = "median_user";

// ngrok free shows an interstitial warning page on browser-like GETs unless
// this header is sent BY THE CLIENT (agent-side header injection runs after
// that check, so it can't help). Harmless to always send: the extra custom
// header costs no CORS preflight because Authorization already forces one.
const NGROK_SKIP_WARN: Record<string, string> = { "ngrok-skip-browser-warning": "true" };

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser(): { username: string; fullname: string; role: string; id_kantor: string; id_cabang: string; nama_kantor?: string } | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function setSession(token: string, user: unknown) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> } = {}
): Promise<T> {
  const { method = "GET", body, query } = opts;
  let url = `${API_BASE}/api${path}`;
  if (query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    }
    const s = qs.toString();
    if (s) url += `?${s}`;
  }
  const headers: Record<string, string> = { ...NGROK_SKIP_WARN };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }

  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login")) {
      clearSession();
      window.location.href = "/login";
    }
    const detail = data?.detail ?? data?.message ?? `HTTP ${res.status}`;
    throw new ApiError(res.status, typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return data as T;
}

// Binary GET (file downloads like /reports/*/export): same auth header and
// 401 handling as api(); success body is the raw Blob, error body is JSON.
export async function apiBlob(
  path: string,
  opts: { query?: Record<string, string | number | undefined> } = {}
): Promise<Blob> {
  const { query } = opts;
  let url = `${API_BASE}/api${path}`;
  if (query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    }
    const s = qs.toString();
    if (s) url += `?${s}`;
  }
  const headers: Record<string, string> = { ...NGROK_SKIP_WARN };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { method: "GET", headers, cache: "no-store" });

  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login")) {
      clearSession();
      window.location.href = "/login";
    }
    let detail: unknown = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data?.detail ?? data?.message ?? detail;
    } catch {
      /* error body wasn't JSON */
    }
    throw new ApiError(res.status, typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return await res.blob();
}

// Multipart POST (xlsx uploads for the /api/io import flow). Same auth/401
// handling as api(); FormData body — the browser sets the multipart boundary.
export async function apiUpload(path: string, form: FormData): Promise<any> {
  const token = getToken();
  const headers: Record<string, string> = { ...NGROK_SKIP_WARN };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}/api${path}`, {
    method: "POST", headers, body: form, cache: "no-store",
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login")) {
      clearSession();
      window.location.href = "/login";
    }
    const detail = data?.detail ?? data?.message ?? `HTTP ${res.status}`;
    throw new ApiError(res.status, typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return data as any;
}

// Trigger a browser download from an apiBlob() result.
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
