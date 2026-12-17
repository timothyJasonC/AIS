"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RefreshCw, Search } from "lucide-react";
import { api } from "@/lib/api";
import { Button, DatePicker, Field, Input, Select, formatCell } from "@/components/ui";

// GET /api/transactions?from=&to=&type= (reports.py) reads view_all_transaksi:
// one posted GL journal line per debit/credit leg. Only authorized/posted
// documents appear (status_transaksi = 1). Server cap: 500 rows.

const COLUMNS: { key: string; label: string; className?: string }[] = [
  { key: "tanggal_transaksi", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "kode_transaksi", label: "Kode Transaksi", className: "font-mono" },
  { key: "no_dokumen", label: "No. Dokumen", className: "font-mono" },
  { key: "keterangan", label: "Keterangan" },
  { key: "acc_debit", label: "Akun Debit", className: "font-mono" },
  { key: "acc_credit", label: "Akun Kredit", className: "font-mono" },
  { key: "account_name", label: "Nama Akun (baris)" },
  { key: "nominal", label: "Nominal", className: "text-right" },
  { key: "nominal_transaksi", label: "Mutasi", className: "text-right font-medium" },
];

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
}

export default function TransactionsPage() {
  // deep-link dari dashboard / topbar search: ?q= membuka pencarian tanpa
  // batas tanggal default supaya dokumen lama tetap ketemu
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [from, setFrom] = useState(sp.get("q") ? "" : daysAgo(30));
  const [to, setTo] = useState(iso(new Date()));
  const [type, setType] = useState("");
  const [typeOptions, setTypeOptions] = useState<string[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api("/transactions", { query: { from, to, type, q } });
      const r = data.rows || [];
      setRows(r);
      setCount(data.count ?? r.length);
      if (!type) {
        const kodes = Array.from(new Set(r.map((x: any) => x.kode_transaksi).filter(Boolean))) as string[];
        setTypeOptions((prev) => Array.from(new Set([...prev, ...kodes])));
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [from, to, type, q]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Riwayat Transaksi</h1>
        <p className="text-sm text-slate-500">
          Jurnal GL yang sudah diposting (maks. 500 baris). Dokumen harus diautorisasi dulu agar muncul di sini.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <Field label="Cari">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="No. dokumen / keterangan / akun"
            className="min-w-56"
          />
        </Field>
        <Field label="Dari Tanggal">
          <DatePicker value={from} onChange={setFrom} className="min-w-40" />
        </Field>
        <Field label="Sampai Tanggal">
          <DatePicker value={to} onChange={setTo} className="min-w-40" />
        </Field>
        <Field label="Tipe Transaksi">
          <Select value={type} onChange={(e) => setType(e.target.value)} className="min-w-44">
            <option value="">— semua —</option>
            {typeOptions.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </Select>
        </Field>
        <Button onClick={load} disabled={loading}>
          <Search size={15} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Memuat..." : "Cari"}
        </Button>
        <Button variant="secondary" onClick={() => { setFrom(daysAgo(30)); setTo(iso(new Date())); setType(""); setQ(""); }}>
          <RefreshCw size={14} className="inline -mt-0.5 mr-1" /> Reset 30 hari
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}

      <div className="bg-white rounded-lg border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              {COLUMNS.map((c) => (
                <th key={c.key} className={`px-3 py-2.5 font-medium ${c.className ?? ""}`}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-slate-400">
                  Tidak ada transaksi posted pada rentang ini.
                </td>
              </tr>
            )}
            {rows.map((row, i) => (
              <tr key={i} className="border-b border-slate-100 hover:bg-slate-50">
                {COLUMNS.map((c) => (
                  <td key={c.key} className={`px-3 py-2 ${c.className ?? ""}`}>
                    {c.key === "nominal_transaksi" ? (
                      <span className={Number(row[c.key]) < 0 ? "text-red-600" : ""}>{formatCell(row[c.key], c.key)}</span>
                    ) : (
                      formatCell(row[c.key], c.key)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-500">
        {rows.length} baris ditampilkan{count > rows.length ? ` (server membatasi ${count})` : ""}.
      </p>
    </div>
  );
}
