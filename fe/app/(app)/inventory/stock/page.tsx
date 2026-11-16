"use client";

// Stok sekarang + kartu mutasi per item+gudang.
// Sumber data: GET /inventory/stock (ledger-first, fallback opening balance)
// dan GET /inventory/stock/ledger (baris harian qty_item_by_warehouse).
// Ledger ditulis oleh posting otorisasi dokumen (core/stock.py) — hanya hari
// dengan mutasi yang punya baris.

import { Boxes } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge, Button, Dialog, formatCell, Input } from "@/components/ui";
import { api } from "@/lib/api";

const rp = (n: number) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });

function qtyClass(n: number) {
  if (n < 0) return "text-red-600 font-semibold";
  if (n === 0) return "text-slate-400";
  return "text-slate-800 font-semibold";
}

export default function StockPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [card, setCard] = useState<any | null>(null); // row clicked
  const [ledger, setLedger] = useState<{ rows: any[]; meta: any } | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api("/inventory/stock");
      setRows(d.rows || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) =>
      [r.id_item, r.nama_item, r.warehouse_name, r.id_warehouse]
        .some((v) => String(v || "").toLowerCase().includes(s))
    );
  }, [rows, q]);

  const openCard = async (row: any) => {
    setCard(row);
    setLedger(null);
    setLedgerLoading(true);
    try {
      const d = await api("/inventory/stock/ledger", {
        query: { id_item: row.id_item, id_warehouse: row.id_warehouse || "" },
      });
      setLedger(d);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLedgerLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Stok Sekarang</h1>
          <p className="text-sm text-slate-500">
            Saldo per item per gudang dari ledger mutasi. Klik baris untuk{" "}
            <b>kartu mutasi</b> (saldo awal / masuk / keluar per hari).
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="cari item / gudang"
            className="min-w-56"
          />
          <Button variant="secondary" onClick={load} disabled={loading}>
            <Boxes size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Memuat..." : "Muat ulang"}
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}

      <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Kode Item</th>
              <th className="px-3 py-2.5 font-medium">Nama Item</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Gudang</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Unit</th>
              <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Stok</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Mutasi Terakhir</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                  Tidak ada stok. Pastikan dokumen Receive Item sudah diotorisasi —
                  otorisasi dokumen inventory otomatis membukukan mutasi stok.
                </td>
              </tr>
            )}
            {filtered.map((r) => (
              <tr
                key={`${r.id_item}-${r.id_warehouse}`}
                onClick={() => openCard(r)}
                className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer"
                title="Klik untuk kartu mutasi"
              >
                <td className="px-3 py-2.5 font-mono whitespace-nowrap">{r.id_item}</td>
                <td className="px-3 py-2.5">{r.nama_item || "-"}</td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <Badge tone={r.id_warehouse ? "slate" : "amber"}>{r.warehouse_name || "CENTRE"}</Badge>
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">{r.item_unit || "-"}</td>
                <td className={`px-3 py-2.5 text-right whitespace-nowrap ${qtyClass(Number(r.qty) || 0)}`}>
                  {rp(Number(r.qty) || 0)}
                  {Number(r.qty) < 0 && (
                    <span className="ml-1 text-xs text-red-500">(minus)</span>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">
                  {formatCell(r.tanggal_transaksi) || "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-400">
        Catatan: saldo bisa negatif bila dokumen lama (sebelum fitur stok aktif) dikeluarkan
        tanpa penerimaan — jalankan <code>recalc_stock</code> lalu perbaiki dokumen tersebut.
      </p>

      <Dialog
        open={!!card}
        onClose={() => setCard(null)}
        title={`Kartu Mutasi — ${card?.nama_item || card?.id_item} @ ${card?.warehouse_name || "CENTRE"}`}
        wide
      >
        {ledgerLoading && <p className="text-sm text-slate-500">Memuat ledger…</p>}
        {ledger && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm">
                <div className="text-xs text-slate-500">Stok sekarang</div>
                <div className={`mt-0.5 font-semibold ${qtyClass(Number(ledger.meta.current_qty) || 0)}`}>
                  {rp(ledger.meta.current_qty)} {ledger.meta.item_unit || ""}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm">
                <div className="text-xs text-slate-500">HPP rata-rata</div>
                <div className="mt-0.5 font-semibold text-slate-700">{rp(ledger.meta.current_price)}</div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm">
                <div className="text-xs text-slate-500">Nilai persediaan (item ini, semua gudang)</div>
                <div className="mt-0.5 font-semibold text-slate-700">{rp(ledger.meta.current_total)}</div>
              </div>
            </div>
            {ledger.rows.length === 0 ? (
              <p className="text-sm text-slate-400 py-4 text-center">
                Belum ada mutasi ledger untuk kombinasi ini.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                      <th className="px-3 py-2 font-medium whitespace-nowrap">Tanggal</th>
                      <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Saldo Awal</th>
                      <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Masuk</th>
                      <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Keluar</th>
                      <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Saldo Akhir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.rows.map((r) => (
                      <tr key={r.tanggal_transaksi} className="border-t border-slate-100">
                        <td className="px-3 py-2 whitespace-nowrap">{formatCell(r.tanggal_transaksi)}</td>
                        <td className="px-3 py-2 text-right">{rp(r.start_balance)}</td>
                        <td className="px-3 py-2 text-right text-emerald-700">
                          {Number(r.dr_mutasi) ? `+${rp(r.dr_mutasi)}` : "-"}
                        </td>
                        <td className="px-3 py-2 text-right text-amber-700">
                          {Number(r.cr_mutasi) ? `-${rp(r.cr_mutasi)}` : "-"}
                        </td>
                        <td className={`px-3 py-2 text-right ${qtyClass(Number(r.end_balance) || 0)}`}>
                          {rp(r.end_balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-slate-400">
              Hanya hari dengan mutasi yang muncul. Mutasi dibukukan otomatis saat otorisasi
              (Receive Item, Delivery Order, Return, Transfer, Adjustment) dan dibalik saat
              batal otorisasi.
            </p>
          </div>
        )}
      </Dialog>
    </div>
  );
}
