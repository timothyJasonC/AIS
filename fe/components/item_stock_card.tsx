"use client";

// Kartu "Stok per Gudang" di halaman record item (/items/[slug]).
// Menjawab kebingungan "1 item = 1 gudang?": field Warehouse di form item
// hanyalah gudang DEFAULT (baris dokumen yang tidak memilih gudang ikut ini);
// saldo sesungguhnya hidup per item+gudang di ledger qty_item_by_warehouse.
// Sumber: GET /inventory/stock?id_item=... (ledger-first, fallback saldo awal)
// — data yang sama dengan halaman Inventory > Stok Sekarang.

import { useCallback, useEffect, useState } from "react";
import { Boxes, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { formatCell } from "@/components/ui";

const rp = (n: number) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });

export function ItemStockCard({ idItem }: { idItem: string }) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const d = await api("/inventory/stock", { query: { id_item: idItem } });
      setRows(d.rows || []);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [idItem]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="bg-white rounded-lg border border-slate-200">
      <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-700">
          <Boxes size={14} className="inline -mt-0.5 mr-1.5 text-brand-600" />
          Stok per Gudang
        </div>
        <span className="text-xs text-slate-400">satu item bisa tersebar di beberapa gudang</span>
      </div>

      {loading ? (
        <div className="px-5 py-6 text-sm text-slate-400">
          <Loader2 size={14} className="mr-2 inline animate-spin" /> Memuat…
        </div>
      ) : (
        <div className="px-5 py-4 space-y-3">
          {err && (
            <p className="text-sm rounded border p-2 text-red-600 bg-red-50 border-red-200">{err}</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                  <th className="px-3 py-2 font-medium">Gudang</th>
                  <th className="px-3 py-2 font-medium text-right">Stok</th>
                  <th className="px-3 py-2 font-medium">Mutasi Terakhir</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-3 py-6 text-center text-slate-400">
                      Belum ada saldo ledger / saldo awal untuk item ini.
                    </td>
                  </tr>
                )}
                {rows.map((r) => (
                  <tr key={`${r.id_item}-${r.id_warehouse}`} className="border-b border-slate-100">
                    <td className="px-3 py-2">{r.warehouse_name || "CENTRE"}</td>
                    <td className={`px-3 py-2 text-right font-mono ${Number(r.qty) < 0 ? "text-red-600 font-semibold" : ""}`}>
                      {rp(Number(r.qty))}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{formatCell(r.tanggal_transaksi) || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Field <b>Gudang Default</b> di form item bukan lokasi eksklusif — saldo per
            gudang dibukukan oleh otorisasi dokumen inventory (Receive Item, Delivery
            Order, Transfer, Adjustment, Return). Kartu mutasi per hari ada di{" "}
            <b>Inventory &gt; Stok Sekarang</b> (klik baris item+gudang).
          </p>
        </div>
      )}
    </div>
  );
}
