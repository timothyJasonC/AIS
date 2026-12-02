"use client";

// GET /api/reports/trial-balance (be/app/routers/trial_balance.py): Neraca
// Saldo klasik per akun COA rincian — Saldo Awal (net semua jurnal aktif
// sebelum `from`), mutasi Periode [from..to], Saldo Akhir; tiap pasangan D/K
// menaruh saldo net negatif di kolom lawan. Badge seimbang: D = K by
// construction (satu leg master_transaksi memuat debit DAN kredit senilai
// sama) — tampilannya sama seperti check "Neraca seimbang" di halaman Neraca.
// Wizard "Tutup Buku Tahunan": GET /reports/closing/preview -> POST post —
// seluruh P&L (class 4/5/6) setahun dipindah ke akun Laba Ditahan sebagai
// satu paket JCL-{tahun} (post_pairs core/posting.py); POST unpost
// membatalkannya (void_legs). Guard BE: tahun yang sudah ditutup ditolak.

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BookX, CheckCircle2, Download, Lock, Search } from "lucide-react";
import { api, apiBlob, saveBlob } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { SearchSelect } from "@/components/search_select";
import { Button, DatePicker, Dialog, Field, Input } from "@/components/ui";
import { JournalSelect } from "@/components/journal";
import { money } from "@/components/report";

interface TbRow {
  account_no: string;
  account_name: string;
  awal_debit: number;
  awal_kredit: number;
  debet: number;
  kredit: number;
  akhir_debit: number;
  akhir_kredit: number;
}

interface TbData {
  meta: { from: string | null; to: string | null };
  rows: TbRow[];
  totals: {
    awal_debit: number;
    awal_kredit: number;
    debet: number;
    kredit: number;
    akhir_debit: number;
    akhir_kredit: number;
    balanced: boolean;
  };
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Leaf accounts only — header accounts (header_status=1) can't be posted to.
const noHeader = (r: any) => !Number(r.header_status ?? 0);

const AccountSelect = (
  props: Omit<React.ComponentProps<typeof SearchSelect>, "fetchPath" | "valueKey" | "labelKey" | "filter">
) => (
  <SearchSelect
    fetchPath="/setup/gl-accounts"
    valueKey="account_no"
    labelKey="account_name"
    filter={noHeader}
    placeholder="— akun —"
    {...props}
  />
);

const cell = (v: number) => (v ? money(v) : "");

const thCls = "px-3 py-2 text-right font-medium";
const tdCls = "px-3 py-2 text-right font-mono tabular-nums";

function TblHead() {
  return (
    <thead>
      <tr className="text-[11px] uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
        <th rowSpan={2} className="px-3 py-2 text-left font-medium align-bottom whitespace-nowrap">Akun</th>
        <th colSpan={2} className={thCls}>Saldo Awal</th>
        <th colSpan={2} className={thCls}>Periode</th>
        <th colSpan={2} className={`${thCls} border-l border-slate-200`}>Saldo Akhir</th>
      </tr>
      <tr className="text-[11px] uppercase text-slate-400 border-b border-slate-200 bg-slate-50">
        <th className={thCls}>Debit</th>
        <th className={thCls}>Kredit</th>
        <th className={thCls}>Debit</th>
        <th className={thCls}>Kredit</th>
        <th className={`${thCls} border-l border-slate-200`}>Debit</th>
        <th className={thCls}>Kredit</th>
      </tr>
    </thead>
  );
}

// ------------------------------------------------------------- closing wizard

interface ClosingRow {
  account_no: string;
  name: string;
  kelas: string;
  saldo_kena: string;
  amount: number;
}

interface ClosingPreview {
  rows: ClosingRow[];
  laba_rugi: number;
  guard: {
    already_closed: boolean;
    package: string | null;
    no_dokumen: string;
    // port gerbang closing_verification legacy: {label: jumlah baris belum
    // diotorisasi}; {} = aman. Post akan ditolak BE selama masih ada isinya.
    closing_gate?: Record<string, number>;
  };
}

function ClosingWizard({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: () => void; // reload the TB table after post/unpost
}) {
  // tutup buku = wewenang otorisasi (BE: path memuat "/closing/" butuh level
  // authorize di modul reports) — tombol post/unpost digate, preview tetap utk read
  const { level } = useModuleLevel("/reports/trial-balance");
  const canClose = level >= 3;
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [retained, setRetained] = useState("3102"); // Laba Ditahan
  const [preview, setPreview] = useState<ClosingPreview | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "preview" | "post" | "unpost">("");

  const loadPreview = useCallback(async () => {
    setBusy("preview");
    setError("");
    setNotice("");
    try {
      setPreview(await api<ClosingPreview>("/reports/closing/preview", { query: { year } }));
    } catch (e: any) {
      setError(e.message);
      setPreview(null);
    } finally {
      setBusy("");
    }
  }, [year]);

  const unpost = async () => {
    if (!preview?.guard.already_closed) return;
    if (
      !(await confirmAction({
        title: "Batal Jurnal Penutup",
        message: `Batalkan jurnal penutup tahun ${year} (${preview.guard.package})?\nSemua barisnya dibatalkan (status_transaksi=0).`,
        confirmLabel: "Batalkan Jurnal Penutup",
        danger: true,
      }))
    )
      return;
    setBusy("unpost");
    setError("");
    try {
      const res = await api("/reports/closing/unpost", { method: "POST", body: { year: Number(year) } });
      setNotice(res?.message || "Jurnal penutup dibatalkan.");
      await loadPreview();
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const gate = preview?.guard.closing_gate ?? {};
  const gateLabels = Object.entries(gate);
  const postBlocked = gateLabels.length > 0;

  const post = async () => {
    if (!preview || preview.guard.already_closed || !preview.rows.length || postBlocked) return;
    if (
      !(await confirmAction({
        title: `Tutup Buku ${year}`,
        message: `Tutup buku tahun ${year}?\nLaba/Rugi ${money(preview.laba_rugi)} akan dipindah ke ${retained} melalui jurnal JCL-${year}.`,
        confirmLabel: "Tutup Buku",
        danger: true,
      }))
    )
      return;
    setBusy("post");
    setError("");
    try {
      const res = await api("/reports/closing/post", {
        method: "POST",
        body: { year: Number(year), retained_acc: retained },
      });
      setNotice(res?.message || "Tahun ditutup.");
      await loadPreview();
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const closed = !!preview?.guard.already_closed;

  return (
    <Dialog open={open} onClose={onClose} title="Tutup Buku Tahunan" wide>
      <p className="text-sm text-slate-500 -mt-2 mb-3">
        Menutup Laba Rugi satu tahun buku: setiap akun pendapatan/beban dinolkan dan selisihnya
        (Laba/Rugi bersih) dipindah ke akun Laba Ditahan lewat satu jurnal JCL-{year}. Tutup buku
        bisa dibatalkan (Unpost) lalu diulang.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Tahun Buku" required>
          <Input
            type="number" min="1970" max="9999" value={year}
            onChange={(e) => { setYear(e.target.value); setPreview(null); }}
            className="min-w-28"
          />
        </Field>
        <Field label="Akun Laba Ditahan">
          <AccountSelect value={retained} onChange={setRetained} initialLabel="Laba Ditahan" className="min-w-64" />
        </Field>
        <Button variant="secondary" onClick={loadPreview} disabled={busy === "preview"}>
          {busy === "preview" ? "Memuat…" : "Muat Preview"}
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}
      {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2 mt-3">{notice}</p>}

      {closed && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
          <AlertTriangle size={16} />
          <span className="flex-1">
            Tahun {year} <b>sudah ditutup</b> (jurnal <b className="font-mono">{preview?.guard.package}</b>).
            Unpost dulu untuk menutup ulang.
          </span>
          {canClose && (
            <Button variant="secondary" size="sm" onClick={unpost} disabled={busy === "unpost"}>
              <BookX size={14} className="inline -mt-0.5 mr-1" />
              {busy === "unpost" ? "Membatalkan…" : "Unpost"}
            </Button>
          )}
        </div>
      )}

      {preview && !closed && gateLabels.length > 0 && (
        <div className="mt-3 flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            Tutup buku <b>ditolak</b> selama masih ada data setup belum diotorisasi:{" "}
            {gateLabels.map(([label, n]) => (
              <b key={label}>
                {label} {n} baris
              </b>
            )).reduce((a, b) => (
              <>
                {a}, {b}
              </>
            ))}
            . Otorisasi dulu lewat menu <b>Setup &gt; Budget Department</b> /{" "}
            <b>Setup &gt; OB Department</b> (atau hapus barisnya), lalu muat ulang preview.
          </span>
        </div>
      )}

      {preview && (
        <>
          <table className="w-full text-sm mt-4">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-2">Akun</th>
                <th className="py-2 pr-2">Nama</th>
                <th className="py-2 pr-2 w-16">Kelas</th>
                <th className="py-2 pr-2 w-20">Posisi</th>
                <th className="py-2 text-right w-36">Nominal</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    Tidak ada mutasi Laba Rugi pada tahun {year}.
                  </td>
                </tr>
              )}
              {preview.rows.map((r) => (
                <tr key={r.account_no} className="border-b border-slate-100">
                  <td className="py-1.5 pr-2 font-mono">{r.account_no}</td>
                  <td className="py-1.5 pr-2">{r.name}</td>
                  <td className="py-1.5 pr-2 font-mono">{r.kelas}</td>
                  <td className="py-1.5 pr-2 text-xs text-slate-500">{r.saldo_kena}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums">{money(r.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-semibold text-slate-800">
                <td colSpan={4} className="py-2.5">
                  {preview.laba_rugi >= 0 ? "Laba Bersih" : "Rugi Bersih"} Tahun {year}
                </td>
                <td className={`py-2.5 text-right font-mono tabular-nums ${preview.laba_rugi < 0 ? "text-red-700" : ""}`}>
                  {money(Math.abs(preview.laba_rugi))}
                </td>
              </tr>
            </tfoot>
          </table>

          {!closed && preview.rows.length > 0 && (
            <div className="text-sm text-slate-600 mt-3">
              Ditutup ke <b className="font-mono">{retained}</b> · tanggal jurnal{" "}
              {year === String(new Date().getFullYear()) ? "hari ini" : `31 Des ${year}`}.
            </div>
          )}
        </>
      )}

      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Tutup</Button>
        {canClose ? (
          <Button
            onClick={post}
            disabled={!preview || closed || postBlocked || !preview.rows.length || busy === "post"}
            title={postBlocked ? "Ada Budget/OB Department belum diotorisasi" : undefined}
          >
            <Lock size={14} className="inline -mt-0.5 mr-1" />
            {busy === "post" ? "Menutup…" : "Tutup Buku"}
          </Button>
        ) : (
          <span className="text-xs text-slate-400 self-center">Perlu level akses <b>authorize</b> modul Laporan utk tutup buku — hubungi admin.</span>
        )}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------- main page

export default function TrialBalancePage() {
  const today = new Date();
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), 0, 1)));
  const [to, setTo] = useState(iso(today));
  // filter jurnal (addition 2026-12-02) — kosong = semua jurnal
  const [journal, setJournal] = useState("");
  const [data, setData] = useState<TbData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [closingOpen, setClosingOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<TbData>("/reports/trial-balance", { query: { from, to, journal } }));
    } catch (e: any) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [from, to, journal]);

  useEffect(() => {
    load();
  }, [load]);

  const doExport = async () => {
    setError("");
    try {
      const blob = await apiBlob("/reports/trial-balance/export", { query: { from, to, journal } });
      saveBlob(blob, `trial_balance_${from}_${to}${journal ? `_${journal}` : ""}.xlsx`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const t = data?.totals;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Neraca Saldo</h1>
          <p className="text-sm text-slate-500">
            Semua akun COA rincian dengan mutasi di rentang terpilih — saldo per akun dihitung
            kumulatif dari jurnal GL (master_transaksi, hanya status aktif).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={doExport}>
            <Download size={14} className="inline -mt-0.5 mr-1" /> Export
          </Button>
          <Button variant="secondary" onClick={() => setClosingOpen(true)}>
            <Lock size={15} className="inline -mt-0.5 mr-1" /> Tutup Buku Tahunan
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <Field label="Dari Tanggal">
          <DatePicker value={from} onChange={setFrom} className="min-w-36" />
        </Field>
        <Field label="Sampai Tanggal">
          <DatePicker value={to} onChange={setTo} className="min-w-36" />
        </Field>
        <Field label="Journal">
          <JournalSelect value={journal} onChange={setJournal} className="min-w-48" />
        </Field>
        <Button onClick={load} disabled={loading}>
          <Search size={15} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Memuat…" : "Neraca Saldo"}
        </Button>
        {t && (
          <span
            className={`ml-auto flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-sm border ${
              t.balanced
                ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                : "text-red-700 bg-red-50 border-red-200"
            }`}
          >
            {t.balanced ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            {t.balanced ? "SEIMBANG" : "TIDAK SEIMBANG"}
          </span>
        )}
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}

      <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
        <table className="w-full text-sm">
          <TblHead />
          <tbody>
            {!data && !loading && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                  Tekan "Neraca Saldo" untuk memuat.
                </td>
              </tr>
            )}
            {data && data.rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                  Tidak ada mutasi pada rentang ini.
                </td>
              </tr>
            )}
            {data?.rows.map((r) => (
              <tr key={r.account_no} className="border-b border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="font-mono">{r.account_no}</span>{" "}
                  <span className="text-slate-600">{r.account_name}</span>
                </td>
                <td className={tdCls}>{cell(r.awal_debit)}</td>
                <td className={tdCls}>{cell(r.awal_kredit)}</td>
                <td className={tdCls}>{cell(r.debet)}</td>
                <td className={tdCls}>{cell(r.kredit)}</td>
                <td className={`${tdCls} border-l border-slate-100`}>{cell(r.akhir_debit)}</td>
                <td className={tdCls}>{cell(r.akhir_kredit)}</td>
              </tr>
            ))}
          </tbody>
          {t && (
            <tfoot>
              <tr className="bg-slate-50 border-t-2 border-slate-300 font-semibold text-slate-800">
                <td className="px-3 py-2.5">TOTAL</td>
                <td className={tdCls}>{money(t.awal_debit)}</td>
                <td className={tdCls}>{money(t.awal_kredit)}</td>
                <td className={tdCls}>{money(t.debet)}</td>
                <td className={tdCls}>{money(t.kredit)}</td>
                <td className={`${tdCls} border-l border-slate-200`}>{money(t.akhir_debit)}</td>
                <td className={tdCls}>{money(t.akhir_kredit)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <ClosingWizard open={closingOpen} onClose={() => setClosingOpen(false)} onChanged={load} />
    </div>
  );
}
