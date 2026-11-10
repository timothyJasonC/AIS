"use client";

// Rekonsiliasi piutang/hutang (be/app/routers/recon.py).
// Tab Penjualan = piutang ke pelanggan (side=1), tab Pembelian = hutang ke
// pemasok (side=2). Satu baris per faktur ber-otorisasi, diurutkan dari
// jatuh tempo paling lama, lengkap dengan umur (aging) per bucket.
// Klik baris -> rekening koran partner tersebut (faktur + pembayaran
// ber-otorisasi kronologis dengan saldo berjalan).

import { RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Badge, Button, Dialog, Field, Input, formatCell } from "@/components/ui";

const rp = (n: number) => new Intl.NumberFormat("id-ID").format(Math.round(n * 100) / 100);

const BUCKET_LABEL: Record<string, string> = {
  current: "Lancar",
  "1-30": "1-30 hari",
  "31-60": "31-60 hari",
  "61-90": "61-90 hari",
  "90+": "> 90 hari",
};

const bucketTone = (b: string): "green" | "amber" | "red" | "slate" =>
  b === "current" ? "slate" : b === "1-30" ? "amber" : "red";

// -------------------------------------------------------- statement dialog

function StatementDialog({
  side,
  target,
  onClose,
}: {
  side: number;
  target: { partner: string; name?: string } | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!target) {
      setData(null);
      setError("");
      return;
    }
    let cancelled = false;
    setData(null);
    setError("");
    (async () => {
      try {
        const d = await api(`/recon/statement/${side}/${encodeURIComponent(target.partner)}`);
        if (!cancelled) setData(d);
      } catch (e: any) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [side, target]);

  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      title={`Rekening Koran — ${target?.name || target?.partner || ""}`}
      wide
    >
      {!data && !error && <p className="text-sm text-slate-400">Memuat...</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {data && (
        <>
          <p className="text-sm text-slate-500 -mt-2 mb-3">
            Faktur (debit) dan pembayaran ber-otorisasi (kredit) kronologis. Saldo akhir = kurang
            pada daftar aging partner ini.
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-2 whitespace-nowrap">Tanggal</th>
                <th className="py-2 pr-2">Ref</th>
                <th className="py-2 pr-2">Keterangan</th>
                <th className="py-2 pr-2 text-right w-28">Debit</th>
                <th className="py-2 pr-2 text-right w-28">Kredit</th>
                <th className="py-2 text-right w-32">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-1 py-6 text-center text-slate-400">
                    Tidak ada transaksi untuk partner ini.
                  </td>
                </tr>
              )}
              {data.rows.map((r: any, i: number) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-2 pr-2 whitespace-nowrap">{formatCell(r.date)}</td>
                  <td className="py-2 pr-2">
                    <span className="font-mono">{formatCell(r.ref)}</span>{" "}
                    <Badge tone={r.kind === "invoice" ? "slate" : "green"}>
                      {r.kind === "invoice" ? "Faktur" : "Pembayaran"}
                    </Badge>
                  </td>
                  <td className="py-2 pr-2">{formatCell(r.keterangan)}</td>
                  <td className="py-2 pr-2 text-right">{r.debit ? rp(r.debit) : "-"}</td>
                  <td className="py-2 pr-2 text-right">{r.credit ? rp(r.credit) : "-"}</td>
                  <td className="py-2 text-right font-medium">{rp(r.balance)}</td>
                </tr>
              ))}
            </tbody>
            {data.rows.length > 0 && (
              <tfoot>
                <tr className="border-t border-slate-200 font-semibold text-slate-700">
                  <td colSpan={3} className="py-2.5">Total</td>
                  <td className="py-2.5 pr-2 text-right">{rp(data.totals.debit)}</td>
                  <td className="py-2.5 pr-2 text-right">{rp(data.totals.credit)}</td>
                  <td className="py-2.5 text-right">{rp(data.totals.balance)}</td>
                </tr>
              </tfoot>
            )}
          </table>
          <div className="flex justify-end gap-2 mt-4">
            <Button onClick={onClose}>Tutup</Button>
          </div>
        </>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ list page

export default function ReconPage() {
  const [side, setSide] = useState(1); // 1 penjualan (piutang) / 2 pembelian (hutang)
  const [q, setQ] = useState("");
  const [data, setData] = useState<any>({ rows: [], totals: {}, buckets: {} });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [stmt, setStmt] = useState<{ partner: string; name?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api("/recon", { query: { side, q1: q } });
      setData(d);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [side, q]);

  useEffect(() => {
    load();
  }, [load]);

  const buckets = data.buckets || {};
  const colSpan = 8;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Rekonsiliasi Piutang / Hutang</h1>
          <p className="text-sm text-slate-500">
            Umur faktur ber-otorisasi dihitung dari tanggal jatuh tempo. Klik baris untuk melihat
            rekening koran partner tersebut.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={side === 1 ? "primary" : "secondary"} onClick={() => setSide(1)}>
            Penjualan (Piutang)
          </Button>
          <Button variant={side === 2 ? "primary" : "secondary"} onClick={() => setSide(2)}>
            Pembelian (Hutang)
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <Field label="Cari">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
            placeholder="no. faktur / nama partner"
            className="min-w-64"
          />
        </Field>
        <Button onClick={load} disabled={loading}>
          <Search size={15} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Memuat..." : "Cari"}
        </Button>
        <Button variant="secondary" onClick={load} disabled={loading}>
          <RefreshCw size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Muat
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}

      <div className="flex flex-wrap gap-2">
        {Object.keys(BUCKET_LABEL).map((b) => (
          <div key={b} className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm">
            <Badge tone={bucketTone(b)}>{BUCKET_LABEL[b]}</Badge>
            <div className="mt-1 text-xs text-slate-500">
              {buckets[b]?.count ?? 0} faktur · kurang <b className="text-slate-700">{rp(Number(buckets[b]?.outstanding) || 0)}</b>
            </div>
          </div>
        ))}
      </div>

      <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Faktur</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Tgl Faktur</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Jatuh Tempo</th>
              <th className="px-3 py-2.5 font-medium">Partner</th>
              <th className="px-3 py-2.5 font-medium text-right">Tagihan</th>
              <th className="px-3 py-2.5 font-medium text-right">Dibayar</th>
              <th className="px-3 py-2.5 font-medium text-right">Kurang</th>
              <th className="px-3 py-2.5 font-medium">Aging</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 && !loading && (
              <tr>
                <td colSpan={colSpan} className="px-3 py-8 text-center text-slate-400">
                  Tidak ada faktur outstanding.
                </td>
              </tr>
            )}
            {data.rows.map((r: any, i: number) => {
              const late = Number(r.days_late) > 0 ? Number(r.days_late) : 0;
              return (
                <tr
                  key={`${r.id_transaction_invoice}-${i}`}
                  onClick={() => setStmt({ partner: r.id_customer_and_vendor, name: r.partner_name })}
                  className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                  title="Lihat rekening koran partner"
                >
                  <td className="px-3 py-2 font-mono whitespace-nowrap">{formatCell(r.id_transaction_invoice)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatCell(r.transaction_invoice_date)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatCell(r.due_date)}
                    {late > 0 && <div className="text-xs text-red-600">{late} hari terlambat</div>}
                  </td>
                  <td className="px-3 py-2">
                    {formatCell(r.partner_name)}
                    <div className="text-xs text-slate-400 font-mono">{formatCell(r.id_customer_and_vendor)}</div>
                  </td>
                  <td className="px-3 py-2 text-right">{rp(Number(r.grand_total) || 0)}</td>
                  <td className="px-3 py-2 text-right">{rp(Number(r.paid) || 0)}</td>
                  <td className="px-3 py-2 text-right font-medium text-red-700">{rp(Number(r.outstanding) || 0)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={bucketTone(String(r.bucket))}>{BUCKET_LABEL[String(r.bucket)] ?? r.bucket}</Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {data.rows.length > 0 && (
            <tfoot>
              <tr className="bg-slate-50 border-t border-slate-200 text-sm font-semibold text-slate-700">
                <td colSpan={4} className="px-3 py-2.5">Total {data.rows.length} faktur</td>
                <td className="px-3 py-2.5 text-right">{rp(Number(data.totals?.grand_total) || 0)}</td>
                <td className="px-3 py-2.5 text-right">{rp(Number(data.totals?.paid) || 0)}</td>
                <td className="px-3 py-2.5 text-right">{rp(Number(data.totals?.outstanding) || 0)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <StatementDialog side={side} target={stmt} onClose={() => setStmt(null)} />
    </div>
  );
}
