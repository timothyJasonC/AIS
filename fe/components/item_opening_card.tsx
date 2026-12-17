"use client";

// Kartu "Jurnal Saldo Awal" di halaman record item (/items/[slug]): baris
// Stok Awal item + status posting-nya ke GL. Alur lama (diverifikasi thd dump
// MariaDB 2026-12-04): otorisasi item memanggil transaksi_item_opening_balance
// _create yang mem-post jurnal kode 007002000 — DEBIT akun persediaan item
// (item_gl_account.acc_item_inventory, fallback setup_references) KREDIT akun
// saldo awal kantor (setup_kantor_gl.gl_opening_balance). Remake: trigger yang
// sama (tombol Otorisasi di grid Item) mem-post jurnal kode "OB" lewat
// be/app/core/opening.py; batal otorisasi mem-void kakinya.
// BE: GET/PUT /items/{id}/gl-account (routers/masters.py).

import { useCallback, useEffect, useState } from "react";
import { BookOpen, Loader2, Wallet } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { Button, Field, formatCell } from "@/components/ui";
import { SearchSelect } from "@/components/search_select";

interface OpeningRow {
  reg_no: number;
  tanggal: string;
  qty: number | string | null;
  unit_price: number | string | null;
  total: number | string | null;
  status_otorisasi: number | null;
}

interface GlInfo {
  acc_item_inventory: string | null;
  acc_item_inventory_name: string | null;
  effective: { debit: string; credit: string };
  openings: OpeningRow[];
  packages: string[];
}

export function ItemOpeningCard({ idItem }: { idItem: string }) {
  const { ready, level } = useModuleLevel("/items");
  const [data, setData] = useState<GlInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [acc, setAcc] = useState("");
  const [accLabel, setAccLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const d = await api<GlInfo>(`/items/${encodeURIComponent(idItem)}/gl-account`);
      setData(d);
      setAcc(d.acc_item_inventory || "");
      setAccLabel(d.acc_item_inventory_name || "");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [idItem]);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const r = await api(`/items/${encodeURIComponent(idItem)}/gl-account`, {
        method: "PUT",
        body: { acc_item_inventory: acc },
      });
      setMsg(r.message || "Tersimpan.");
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  const writable = ready && level >= 2;

  return (
    <div className="bg-white rounded-lg border border-slate-200">
      <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-700">
          <BookOpen size={14} className="inline -mt-0.5 mr-1.5 text-brand-600" />
          Jurnal Saldo Awal
        </div>
        <span className="text-xs text-slate-400">diposting saat item diotorisasi</span>
      </div>

      {loading ? (
        <div className="px-5 py-6 text-sm text-slate-400">
          <Loader2 size={14} className="mr-2 inline animate-spin" /> Memuat…
        </div>
      ) : (
        <div className="px-5 py-4 space-y-4">
          {(err || msg) && (
            <p
              className={`text-sm rounded border p-2 ${
                err ? "text-red-600 bg-red-50 border-red-200" : "text-green-700 bg-green-50 border-green-200"
              }`}
            >
              {err || msg}
            </p>
          )}

          {data && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-64 max-w-md">
                <Field label="Akun Persediaan (debet jurnal saldo awal)">
                  <SearchSelect
                    fetchPath="/setup/gl-accounts"
                    valueKey="account_no"
                    labelKey="account_name"
                    filter={(r: any) => Number(r.header_status ?? 0) !== 1}
                    value={acc}
                    onChange={(v) => {
                      setAcc(v);
                      setAccLabel(""); // biarkan SearchSelect resolve label dari opsi
                    }}
                    initialLabel={accLabel}
                    placeholder="— default kantor —"
                    className="w-full"
                    disabled={!writable}
                  />
                </Field>
              </div>
              {writable && (
                <Button onClick={save} disabled={busy}>
                  {busy ? "Menyimpan…" : "Simpan Akun"}
                </Button>
              )}
            </div>
          )}
          {data && (
            <p className="text-xs text-slate-500 -mt-2">
              Debit efektif: <span className="font-mono">{data.effective.debit}</span> · Kredit (akun saldo
              awal kantor): <span className="font-mono">{data.effective.credit}</span>
              {!data.acc_item_inventory && " — kosong = ikut default kantor"}
            </p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                  <th className="px-3 py-2 font-medium w-14">Reg</th>
                  <th className="px-3 py-2 font-medium">Tanggal</th>
                  <th className="px-3 py-2 font-medium text-right">Qty</th>
                  <th className="px-3 py-2 font-medium text-right">Harga</th>
                  <th className="px-3 py-2 font-medium text-right">Nilai</th>
                  <th className="px-3 py-2 font-medium">GL</th>
                </tr>
              </thead>
              <tbody>
                {!data?.openings.length && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                      Item ini tidak punya saldo awal — otorisasi tidak akan membuat jurnal.
                    </td>
                  </tr>
                )}
                {(data?.openings || []).map((o) => (
                  <tr key={`${o.reg_no}-${o.tanggal}`} className="border-b border-slate-100">
                    <td className="px-3 py-2 font-mono text-slate-500">{o.reg_no}</td>
                    <td className="px-3 py-2 font-mono">{String(o.tanggal).slice(0, 10)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(o.qty)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(o.unit_price)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(o.total)}</td>
                    <td className="px-3 py-2">
                      {Number(o.status_otorisasi ?? 0) === 1 ? (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">
                          diposting
                        </span>
                      ) : (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-slate-50 text-slate-500 border border-slate-200">
                          belum
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data && data.packages.length > 0 && (
            <p className="text-xs text-slate-500">
              <Wallet size={12} className="inline -mt-0.5 mr-1 text-brand-600" />
              Paket jurnal aktif:{" "}
              {data.packages.map((p, i) => (
                <span key={p}>
                  {i > 0 && ", "}
                  <span className="font-mono">{p}</span>
                </span>
              ))}{" "}
              — lihat di halaman Jurnal Umum (kode OB).
            </p>
          )}
        </div>
      )}
    </div>
  );
}
