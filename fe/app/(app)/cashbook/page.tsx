"use client";

// GET /api/cashbook (be/app/routers/cashbook.py): buku kas untuk SATU akun
// COA rincian (default 1101 Kas) — saldo awal = net jurnal aktif sebelum
// tanggal mulai, lalu satu baris per leg aktif dalam rentang [from..to]
// (acc_debit=akun -> masuk kolom Debit, acc_credit=akun -> Kredit), berurut
// tanggal dengan saldo berjalan. Akun normal-kredit (mis. Bank/Kewajiban)
// menampilkan saldonya di sisi kredit (field `normal` dari BE, aturan tukar
// sama dengan Neraca Saldo). Tanpa Export BE — grid buku kas cukup di layar.

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { api } from "@/lib/api";
import { SearchSelect } from "@/components/search_select";
import { Badge, Button, DatePicker, Field } from "@/components/ui";
import { money } from "@/components/report";

interface CashRow {
  tanggal: string | null;
  ref: string;
  paket: string;
  kode: string;
  keterangan: string;
  debit: number;
  kredit: number;
  saldo: number;
  debit_normal: number;
}

interface CashData {
  meta: {
    account_no: string;
    account_name: string;
    normal: string;
    from: string;
    to: string;
  };
  saldo_awal: number;
  rows: CashRow[];
  totals: { debit: number; kredit: number; saldo_akhir: number; saldo_akhir_normal: number; count: number };
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Leaf accounts only — header accounts (header_status=1) can't be posted to.
const noHeader = (r: any) => !Number(r.header_status ?? 0);

const moneyCell = (v: number) => (v ? money(v) : "");
const amountCls = (v: number) => `px-3 py-2 text-right font-mono tabular-nums ${v < 0 ? "text-red-600" : ""}`;

export default function CashbookPage() {
  const today = new Date();
  // deep-link dari KPI dashboard / pencarian akun: ?account=1102
  const sp = useSearchParams();
  const [account, setAccount] = useState(sp.get("account") || "1101");
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(today));
  const [data, setData] = useState<CashData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!account) {
      setError("Pilih akun dulu.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      setData(await api<CashData>("/cashbook", { query: { account, from, to } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [account, from, to]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const t = data?.totals;
  const saldoAkhir = t ? t.saldo_akhir_normal : 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Buku Kas</h1>
        <p className="text-sm text-slate-500">
          Mutasi harian satu akun kas/bank beserta saldo berjalannya — hanya jurnal GL aktif.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <Field label="Akun Kas / Bank">
          <SearchSelect
            fetchPath="/setup/gl-accounts"
            valueKey="account_no"
            labelKey="account_name"
            filter={noHeader}
            value={account}
            onChange={setAccount}
            initialLabel="Kas"
            className="min-w-64"
          />
        </Field>
        <Field label="Dari Tanggal">
          <DatePicker value={from} onChange={setFrom} className="min-w-36" />
        </Field>
        <Field label="Sampai Tanggal">
          <DatePicker value={to} onChange={setTo} className="min-w-36" />
        </Field>
        <Button onClick={load} disabled={loading || !account}>
          <Search size={15} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Memuat…" : "Muat"}
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}

      {data && (
        <div className={`transition-opacity ${loading ? "opacity-50" : ""}`}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 bg-white border border-slate-200 rounded-lg px-4 py-3 text-sm">
            <span className="text-slate-500">
              {data.meta.account_no} · {data.meta.account_name} · saldo sisi{" "}
              {data.meta.normal === "C" ? "Kredit" : "Debit"}
            </span>
            <span className="ml-auto">
              <span className="text-slate-500 mr-2">Saldo Awal per {from}:</span>
              <b className={`font-mono tabular-nums ${data.saldo_awal < 0 ? "text-red-600" : "text-slate-900"}`}>
                {money(data.saldo_awal)}
              </b>
            </span>
          </div>

          <div className="mt-3 bg-white rounded-lg border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Tanggal</th>
                  <th className="px-3 py-2.5 font-medium">Ref / Paket</th>
                  <th className="px-3 py-2.5 font-medium">Kode</th>
                  <th className="px-3 py-2.5 font-medium">Keterangan</th>
                  <th className="px-3 py-2.5 font-medium text-right w-32">Debit</th>
                  <th className="px-3 py-2.5 font-medium text-right w-32">Kredit</th>
                  <th className="px-3 py-2.5 font-medium text-right w-36">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                      Tidak ada mutasi pada rentang ini.
                    </td>
                  </tr>
                )}
                {data.rows.map((r, i) => (
                  <tr key={`${r.tanggal}-${r.paket}-${i}`} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 whitespace-nowrap">{r.tanggal ?? ""}</td>
                    <td className="px-3 py-2 font-mono whitespace-nowrap">
                      {r.ref || r.paket}
                      {r.ref && r.paket && <div className="text-xs text-slate-400">{r.paket}</div>}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone="slate">{r.kode || "—"}</Badge>
                    </td>
                    <td className="px-3 py-2">{r.keterangan}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{moneyCell(r.debit)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{moneyCell(r.kredit)}</td>
                    <td className={amountCls(r.debit_normal)}>{money(r.debit_normal)}</td>
                  </tr>
                ))}
              </tbody>
              {t && (
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-300 font-semibold text-slate-800">
                    <td colSpan={4} className="px-3 py-2.5">
                      Total {t.count} mutasi · Saldo Awal {money(data.saldo_awal)} + Debit − Kredit
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{money(t.debit)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{money(t.kredit)}</td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${saldoAkhir < 0 ? "text-red-600" : ""}`}>
                      {money(saldoAkhir)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
