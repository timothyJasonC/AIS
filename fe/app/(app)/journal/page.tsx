"use client";

// Jurnal Manual (be/app/routers/journal.py). Setiap baris master_transaksi adalah
// pasangan balance (acc_debit + acc_credit + nominal), jadi editor memakai baris
// "Debit <-> Kredit" — total selalu balance by construction, tidak perlu tombol
// "balance" ala Odoo. Wizard Saldo Awal menyusun baris OB terhadap satu akun
// penyeimbang (mis. Modal Pemilik) — sama seperti "opening journal" Odoo,
// tanggal boleh di luar jendela periode berjalan.

import { Download, FileUp, NotebookPen, Plus, RotateCcw, Search, Undo2, Wand2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, apiBlob, saveBlob } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { ListPagination } from "@/components/crud";
import { ImportDialog } from "@/components/io";
import { SearchSelect } from "@/components/search_select";
import { JournalSelect } from "@/components/journal";
import { Badge, Button, DatePicker, Dialog, Field, Input, Select, formatCell } from "@/components/ui";

const rp = (n: number) => new Intl.NumberFormat("id-ID").format(Math.round(n * 100) / 100);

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

type Line = { acc_debit: string; acc_credit: string; nominal: string; keterangan: string };
const emptyLine = (): Line => ({ acc_debit: "", acc_credit: "", nominal: "", keterangan: "" });

// ---------------------------------------------------------------- manual journal

function JournalEditor({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tanggal, setTanggal] = useState(iso(new Date()));
  const [kode, setKode] = useState("JU");
  // jurnal Odoo-style (2026-12-02): kosong = mapping default per kode
  const [journal, setJournal] = useState("");
  const [noDok, setNoDok] = useState("");
  const [ket, setKet] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const total = lines.reduce((s, l) => s + (parseFloat(l.nominal) || 0), 0);

  const submit = async () => {
    setError("");
    const clean = lines.filter((l) => l.acc_debit || l.acc_credit || l.nominal);
    if (!clean.length) return setError("Isi minimal satu baris jurnal.");
    for (let i = 0; i < clean.length; i++) {
      const l = clean[i];
      if (!l.acc_debit || !l.acc_credit) return setError(`Baris ${i + 1}: akun debit & kredit wajib diisi.`);
      if (l.acc_debit === l.acc_credit) return setError(`Baris ${i + 1}: akun debit dan kredit tidak boleh sama.`);
      if (!(parseFloat(l.nominal) > 0)) return setError(`Baris ${i + 1}: nominal harus > 0.`);
    }
    setBusy(true);
    try {
      await api("/journal", {
        method: "POST",
        body: {
          tanggal_transaksi: tanggal,
          kode_transaksi: kode,
          journal,
          no_dokumen: noDok,
          keterangan: ket,
          lines: clean.map((l) => ({
            acc_debit: l.acc_debit,
            acc_credit: l.acc_credit,
            nominal: parseFloat(l.nominal),
            keterangan: l.keterangan,
          })),
        },
      });
      setLines([emptyLine()]);
      setNoDok("");
      setKet("");
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Buat Jurnal Manual" wide>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Tanggal" required>
          <DatePicker value={tanggal} onChange={setTanggal} className="min-w-40" />
        </Field>
        <Field label="Kode" required>
          <Select value={kode} onChange={(e) => setKode(e.target.value)} className="min-w-32">
            <option value="JU">JU — Jurnal Umum</option>
            <option value="OB">OB — Saldo Awal</option>
          </Select>
        </Field>
        <Field label="Journal">
          <JournalSelect value={journal} onChange={setJournal} emptyLabel="Default (mapping)" className="min-w-48" />
        </Field>
        <Field label="No. Dokumen">
          <Input value={noDok} onChange={(e) => setNoDok(e.target.value)} placeholder="kosong = otomatis" className="min-w-40" />
        </Field>
        <Field label="Keterangan" required>
          <Input value={ket} onChange={(e) => setKet(e.target.value)} placeholder="mis. Penyesuaian kas kecil" className="min-w-64 flex-1" />
        </Field>
      </div>

      <table className="w-full text-sm mt-4">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-2">Akun Debit</th>
            <th className="py-2 pr-2">Akun Kredit</th>
            <th className="py-2 pr-2 w-32">Nominal</th>
            <th className="py-2 pr-2">Keterangan Baris</th>
            <th className="py-2 w-8" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-1.5 pr-2">
                <AccountSelect value={l.acc_debit} onChange={(v) => setLines((p) => p.map((x, j) => (j === i ? { ...x, acc_debit: v } : x)))} />
              </td>
              <td className="py-1.5 pr-2">
                <AccountSelect value={l.acc_credit} onChange={(v) => setLines((p) => p.map((x, j) => (j === i ? { ...x, acc_credit: v } : x)))} />
              </td>
              <td className="py-1.5 pr-2">
                <Input
                  type="number" min="0" value={l.nominal}
                  onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, nominal: e.target.value } : x)))}
                  className="text-right"
                />
              </td>
              <td className="py-1.5 pr-2">
                <Input
                  value={l.keterangan} placeholder={ket}
                  onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, keterangan: e.target.value } : x)))}
                />
              </td>
              <td className="py-1.5">
                <button
                  type="button"
                  title="Hapus baris"
                  onClick={() => setLines((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : p))}
                  className="text-slate-400 hover:text-red-600"
                >
                  <X size={15} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-center justify-between mt-3">
        <Button variant="secondary" size="sm" onClick={() => setLines((p) => [...p, emptyLine()])}>
          <Plus size={14} className="inline -mt-0.5 mr-1" /> Tambah Baris
        </Button>
        <div className="text-sm text-slate-600">
          Total: <b className="text-slate-800">Rp {rp(total)}</b> debit = <b className="text-slate-800">Rp {rp(total)}</b> kredit
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}

      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Batal</Button>
        <Button onClick={submit} disabled={busy}>{busy ? "Menyimpan..." : "Posting Jurnal"}</Button>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------- opening balance

type ObRow = { acc: string; arah: "debit" | "kredit"; nominal: string };
const emptyObRow = (): ObRow => ({ acc: "", arah: "debit", nominal: "" });

function OpeningBalance({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const lastYearEnd = iso(new Date(new Date().getFullYear() - 1, 11, 31));
  const [tanggal, setTanggal] = useState(lastYearEnd);
  const [offset, setOffset] = useState("");
  const [offsetName, setOffsetName] = useState("");
  const [ket, setKet] = useState("Saldo Awal");
  const [rows, setRows] = useState<ObRow[]>([emptyObRow()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Preselect the "Modal"-named leaf account as the counter account (Odoo does
  // exactly this for its opening journal). Best-effort; user can override.
  useEffect(() => {
    if (!open || offset) return;
    (async () => {
      try {
        const data = await api("/setup/gl-accounts", {
          query: { q1: "MODAL", field2: "AllAktif", page: 1, page_size: 10 },
        });
        const hit = (data.rows || []).find((r: any) => noHeader(r) && /modal/i.test(r.account_name ?? ""));
        if (hit) {
          setOffset(String(hit.account_no));
          setOffsetName(String(hit.account_name ?? ""));
        }
      } catch {
        /* picker still works without a preselect */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const totalDebit = rows.reduce((s, r) => s + (r.arah === "debit" ? parseFloat(r.nominal) || 0 : 0), 0);
  const totalKredit = rows.reduce((s, r) => s + (r.arah === "kredit" ? parseFloat(r.nominal) || 0 : 0), 0);

  const submit = async () => {
    setError("");
    const clean = rows.filter((r) => r.acc || r.nominal);
    if (!clean.length) return setError("Isi minimal satu baris saldo awal.");
    if (!offset) return setError("Pilih akun penyeimbang (mis. Modal Pemilik) dulu.");
    for (let i = 0; i < clean.length; i++) {
      const r = clean[i];
      if (!r.acc) return setError(`Baris ${i + 1}: akun wajib diisi.`);
      if (r.acc === offset) return setError(`Baris ${i + 1}: akun tidak boleh sama dengan akun penyeimbang.`);
      if (!(parseFloat(r.nominal) > 0)) return setError(`Baris ${i + 1}: nominal harus > 0.`);
    }
    setBusy(true);
    try {
      await api("/journal", {
        method: "POST",
        body: {
          tanggal_transaksi: tanggal,
          kode_transaksi: "OB",
          keterangan: ket,
          lines: clean.map((r) => ({
            acc_debit: r.arah === "debit" ? r.acc : offset,
            acc_credit: r.arah === "debit" ? offset : r.acc,
            nominal: parseFloat(r.nominal),
            keterangan: ket,
          })),
        },
      });
      setRows([emptyObRow()]);
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Saldo Awal (Opening Balance)" wide>
      <p className="text-sm text-slate-500 -mt-2 mb-3">
        Saldo awal akun-akun neraca per tanggal pilihan. Selisih tiap baris otomatis dilawankan ke akun
        penyeimbang (kode jurnal OB, boleh bertanggal sebelum periode berjalan).
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Per Tanggal" required>
          <DatePicker value={tanggal} onChange={setTanggal} className="min-w-40" />
        </Field>
        <Field label="Akun Penyeimbang" required>
          <AccountSelect value={offset} onChange={setOffset} initialLabel={offsetName} className="min-w-56" />
        </Field>
        <Field label="Keterangan">
          <Input value={ket} onChange={(e) => setKet(e.target.value)} className="min-w-48 flex-1" />
        </Field>
      </div>

      <table className="w-full text-sm mt-4">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-2">Akun</th>
            <th className="py-2 pr-2 w-28">Posisi</th>
            <th className="py-2 pr-2 w-40">Nominal</th>
            <th className="py-2 w-8" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-1.5 pr-2">
                <AccountSelect value={r.acc} onChange={(v) => setRows((p) => p.map((x, j) => (j === i ? { ...x, acc: v } : x)))} />
              </td>
              <td className="py-1.5 pr-2">
                <Select
                  value={r.arah}
                  onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, arah: e.target.value as "debit" | "kredit" } : x)))}
                >
                  <option value="debit">Debit</option>
                  <option value="kredit">Kredit</option>
                </Select>
              </td>
              <td className="py-1.5 pr-2">
                <Input
                  type="number" min="0" value={r.nominal}
                  onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, nominal: e.target.value } : x)))}
                  className="text-right"
                />
              </td>
              <td className="py-1.5">
                <button
                  type="button" title="Hapus baris"
                  onClick={() => setRows((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : p))}
                  className="text-slate-400 hover:text-red-600"
                >
                  <X size={15} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-center justify-between mt-3">
        <Button variant="secondary" size="sm" onClick={() => setRows((p) => [...p, emptyObRow()])}>
          <Plus size={14} className="inline -mt-0.5 mr-1" /> Tambah Baris
        </Button>
        <div className="text-sm text-slate-600">
          Lawan ke <b className="text-slate-800">{offset || "penyeimbang"}</b>:
          {" "}debit Rp {rp(totalKredit)}, kredit Rp {rp(totalDebit)}
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}

      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Batal</Button>
        <Button onClick={submit} disabled={busy}>{busy ? "Menyimpan..." : "Simpan Saldo Awal"}</Button>
      </div>
    </Dialog>
  );
}

// --------------------------------------------------------------------- list page

const isManual = (r: any) =>
  ["JU", "OB"].includes(String(r.kode_transaksi)) || String(r.no_package ?? "").startsWith("MJE-");

export default function JournalPage() {
  // RBAC pass-2 (2026-11-13): gate tulis pada halaman kustom — kosmetik,
  // middleware BE tetap penjaga sejati (403). Jurnal = modul "journal".
  const { level } = useModuleLevel("/journal");
  const canW = level >= 2; // create/hapus/reverse/import butuh write
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kode, setKode] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<any>({ rows: [], total: 0, page_total_debit: 0, page_total_kredit: 0 });
  const [kodeOptions, setKodeOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [obOpen, setObOpen] = useState(false);
  const [entryPkg, setEntryPkg] = useState<string | null>(null);
  const [ioOpen, setIoOpen] = useState(false);

  const doExport = async () => {
    setError("");
    try {
      const blob = await apiBlob("/journal/export", { query: { from, to, kode, q } });
      saveBlob(blob, `jurnal_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api("/journal", {
        query: { from, to, kode, q, page, page_size: pageSize },
      });
      setData(d);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [from, to, kode, q, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api("/journal/codes")
      .then((d) => setKodeOptions((d.rows || []).map((r: any) => r.kode)))
      .catch(() => {});
  }, []);

  // Jurnal tidak bisa dihapus (adjustment 2026-11-21) — satu-satunya cara
  // membatalkan jurnal adalah reverse, sesuai permintaan user.

  // Reverse ala app lama (Pages/Transaction/Reverse.aspx): jurnal TIDAK dihapus,
  // tapi dibuat entri cermin (debit/kredit tertukar) — jejak audit tetap ada.
  const reverse = async (r: any) => {
    if (!(await confirmAction({
      title: "Reverse Jurnal",
      message: `Balikan jurnal ${r.no_package} (${r.kode_transaksi})?\n` +
        "Dibuat entri reversal dengan posisi debit/kredit tertukar; jurnal asli ditandai sudah dibalik.\n" +
        "Ini BUKAN Batal Otorisasi — untuk jurnal dokumen gunakan tombol Batal Otorisasi di dokumennya.",
      confirmLabel: "Reverse",
      danger: true,
    }))) return;
    try {
      const d = await api(`/journal/${encodeURIComponent(r.no_package)}/reverse`, { method: "POST" });
      setError("");
      setNotice(`Jurnal ${r.no_package} dibalik — reversal ${d.id_register}`);
      load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const colSpan = 9;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Jurnal Umum</h1>
          <p className="text-sm text-slate-500">
            Semua jurnal GL — otomatis dari dokumen (JINV/PINV/...) maupun input manual (JU/OB) — jadi satu.
            Klik baris untuk melihat rincian debit/kredit satu entri jurnal.
            <b>Jurnal tidak bisa dihapus</b> — pembatalan lewat <b>Reverse</b> (jurnal manual) atau
            Batal Otorisasi di dokumennya (jurnal dokumen).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={doExport}>
            <Download size={14} className="inline -mt-0.5 mr-1" /> Export
          </Button>
          {canW && (
            <>
              <Button variant="secondary" onClick={() => setIoOpen(true)}>
                <FileUp size={14} className="inline -mt-0.5 mr-1" /> Import
              </Button>
              <Button variant="secondary" onClick={() => setObOpen(true)}>
                <Wand2 size={15} className="inline -mt-0.5 mr-1" /> Saldo Awal
              </Button>
              <Button onClick={() => setEditorOpen(true)}>
                <NotebookPen size={15} className="inline -mt-0.5 mr-1" /> Buat Jurnal
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <Field label="Dari Tanggal">
          <DatePicker value={from} onChange={(v) => { setPage(1); setFrom(v); }} className="min-w-36" />
        </Field>
        <Field label="Sampai Tanggal">
          <DatePicker value={to} onChange={(v) => { setPage(1); setTo(v); }} className="min-w-36" />
        </Field>
        <Field label="Kode Jurnal">
          <Select value={kode} onChange={(e) => { setPage(1); setKode(e.target.value); }} className="min-w-32">
            <option value="">— semua —</option>
            {kodeOptions.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </Select>
        </Field>
        <Field label="Cari">
          <Input
            value={q}
            onChange={(e) => { setPage(1); setQ(e.target.value); }}
            placeholder="keterangan / no. dokumen / paket"
            className="min-w-56"
          />
        </Field>
        <Button onClick={load} disabled={loading}>
          <Search size={15} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Memuat..." : "Cari"}
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {notice && (
        <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded p-2 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} className="text-emerald-500 hover:text-emerald-700"><X size={14} /></button>
        </p>
      )}

      <div className="bg-white rounded-lg border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Tanggal</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">No. Jurnal</th>
              <th className="px-3 py-2.5 font-medium">Kode</th>
              <th className="px-3 py-2.5 font-medium">No. Dokumen</th>
              <th className="px-3 py-2.5 font-medium">Akun Debit</th>
              <th className="px-3 py-2.5 font-medium">Akun Kredit</th>
              <th className="px-3 py-2.5 font-medium">Keterangan</th>
              <th className="px-3 py-2.5 font-medium text-right">Nominal</th>
              <th className="px-3 py-2.5 font-medium w-10" />
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 && !loading && (
              <tr>
                <td colSpan={colSpan} className="px-3 py-8 text-center text-slate-400">
                  Belum ada jurnal. Klik "Buat Jurnal" atau "Saldo Awal" untuk menambah.
                </td>
              </tr>
            )}
            {data.rows.map((r: any, i: number) => (
              <tr
                key={`${r.no_package}-${r.reg_no}-${i}`}
                onClick={() => setEntryPkg(r.no_package)}
                className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                title="Lihat rincian entri jurnal"
              >
                <td className="px-3 py-2 whitespace-nowrap">{formatCell(r.tanggal_transaksi)}</td>
                <td className="px-3 py-2 font-mono whitespace-nowrap">{formatCell(r.no_package)}</td>
                <td className="px-3 py-2 font-mono">{formatCell(r.kode_transaksi)}</td>
                <td className="px-3 py-2 font-mono">{formatCell(r.no_dokumen)}</td>
                <td className="px-3 py-2">
                  <span className="font-mono">{formatCell(r.acc_debit)}</span>
                  <div className="text-xs text-slate-500">{formatCell(r.acc_debit_name)}</div>
                </td>
                <td className="px-3 py-2">
                  <span className="font-mono">{formatCell(r.acc_credit)}</span>
                  <div className="text-xs text-slate-500">{formatCell(r.acc_credit_name)}</div>
                </td>
                <td className="px-3 py-2">{formatCell(r.keterangan)}</td>
                <td className="px-3 py-2 text-right font-medium">{rp(Number(r.nominal) || 0)}</td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-1.5">
                    {canW && isManual(r) && !String(r.no_package_reverse ?? "").trim() && (
                      <button
                        type="button"
                        title="Reverse jurnal (buat entri cermin debit/kredit tertukar) — jurnal tidak bisa dihapus"
                        onClick={(e) => { e.stopPropagation(); reverse(r); }}
                        className="text-slate-400 hover:text-amber-600"
                      >
                        <RotateCcw size={15} />
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          {data.rows.length > 0 && (
            <tfoot>
              <tr className="bg-slate-50 border-t border-slate-200 text-sm font-semibold text-slate-700">
                <td colSpan={7} className="px-3 py-2.5">
                  Total halaman ini — Debit: {rp(data.page_total_debit)} · Kredit: {rp(data.page_total_kredit)}
                </td>
                <td className="px-3 py-2.5 text-right">{rp(data.page_total_debit)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <ListPagination
        page={data.page ?? page}
        pageSize={pageSize}
        total={data.total ?? 0}
        onPage={setPage}
        onPageSize={(n) => { setPage(1); setPageSize(n); }}
      />

      <JournalEditor open={editorOpen} onClose={() => setEditorOpen(false)} onSaved={load} />
      <OpeningBalance open={obOpen} onClose={() => setObOpen(false)} onSaved={load} />
      <EntryDetail pkg={entryPkg} onClose={() => setEntryPkg(null)} onChanged={load} canW={canW} />
      <ImportDialog
        open={ioOpen}
        onClose={() => setIoOpen(false)}
        apiPath="/journal"
        label="Jurnal"
        onImported={load}
        previewPath="/journal/import/preview"
        commitPath="/journal/import/commit"
        modesEnabled={false}
        templatePath="/journal/import/template"
      />
    </div>
  );
}

// ------------------------------------------------------------------ entry detail

function EntryDetail({
  pkg,
  onClose,
  onChanged,
  canW = true,
}: {
  pkg: string | null;
  onClose: () => void;
  onChanged: () => void;
  canW?: boolean;
}) {
  const [entry, setEntry] = useState<any>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!pkg) {
      setEntry(null);
      setError("");
      return;
    }
    let cancelled = false;
    setEntry(null);
    setError("");
    (async () => {
      try {
        const d = await api(`/journal/entry/${encodeURIComponent(pkg)}`);
        if (!cancelled) setEntry(d);
      } catch (e: any) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pkg, reload]);

  const doReverse = async () => {
    const h = entry?.header;
    if (!h) return;
    if (!(await confirmAction({
      title: "Reverse Jurnal",
      message: `Balikan jurnal ${h.no_package} (${h.kode_transaksi})?\n` +
        "Dibuat entri reversal dengan posisi debit/kredit tertukar; jurnal asli ditandai sudah dibalik.\n" +
        "Ini BUKAN Batal Otorisasi — untuk jurnal dokumen gunakan tombol Batal Otorisasi di dokumennya.",
      confirmLabel: "Reverse",
      danger: true,
    }))) return;
    try {
      await api(`/journal/${encodeURIComponent(h.no_package)}/reverse`, { method: "POST" });
      setReload((x) => x + 1);
      onChanged();
    } catch (e: any) {
      setError(e.message);
    }
  };

  // Undo reverse: paket RVL-* yang sedang dibuka di sini adalah entri cermin;
  // menghapusnya (satu-satunya DELETE yang masih diizinkan BE) mengaktifkan
  // kembali jurnal aslinya — seperti reverse yang tidak pernah terjadi.
  const undoReverse = async () => {
    const h = entry?.header;
    if (!h) return;
    if (!(await confirmAction({
      title: "Batalkan Reversal",
      message: `Batalkan reversal ${h.no_package}?\nJurnal asli ${h.reversed_of} akan aktif kembali.`,
      confirmLabel: "Batalkan Reversal",
    }))) return;
    try {
      await api(`/journal/${encodeURIComponent(h.no_package)}`, { method: "DELETE" });
      onClose();
      onChanged();
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <Dialog open={pkg !== null} onClose={onClose} title="Detail Entri Jurnal" wide>
      {!entry && !error && <p className="text-sm text-slate-400">Memuat...</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {entry && (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm mb-4">
            <div className="flex gap-2"><span className="text-slate-500 w-28">No. Jurnal</span><b className="font-mono">{entry.header.no_package}</b></div>
            <div className="flex gap-2"><span className="text-slate-500 w-28">Kode</span><b className="font-mono">{entry.header.kode_transaksi}</b>
              {entry.header.manual && <Badge tone="amber">manual</Badge>}</div>
            <div className="flex gap-2"><span className="text-slate-500 w-28">Tanggal</span><span>{formatCell(entry.header.tanggal_transaksi)}</span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-28">No. Dokumen</span><span className="font-mono">{formatCell(entry.header.no_dokumen)}</span></div>
            <div className="flex gap-2 col-span-2"><span className="text-slate-500 w-28">Keterangan</span><span>{formatCell(entry.header.keterangan)}</span></div>
          </div>

          {entry.header.reversed_of && (
            <p className="text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded p-2 mb-4">
              Entri ini adalah <b>reversal</b> dari jurnal <span className="font-mono">{entry.header.reversed_of}</span>.
            </p>
          )}
          {entry.header.reversed_by && (
            <p className="text-sm bg-slate-100 border border-slate-200 text-slate-600 rounded p-2 mb-4">
              Jurnal ini sudah di-<b>reverse</b> — entri pembaliknya: <span className="font-mono">{entry.header.reversed_by}</span>.
            </p>
          )}

          {/* Tampilan jurnal = NET PER AKUN (konvensi buku besar / Odoo): baris
              pasangan master_transaksi (acc_debit + acc_credit + nominal)
              diagregasi — satu akun satu baris, debit duluan baru kredit.
              Simpenan tetap per pasangan (fondasi void/reverse); hanya
              tampilannya yang digabung, biar Piutang yang muncul di 4 kaki
              nggak dibaca sebagai 4 baris terpisah. */}
          {(() => {
            const byAcc = new Map<string, { code: string; name: string; net: number; ket: string[] }>();
            for (const l of entry.lines) {
              const amt = Number(l.nominal) || 0;
              for (const [codeRaw, name, delta] of [
                [l.acc_debit, l.acc_debit_name, amt],
                [l.acc_credit, l.acc_credit_name, -amt],
              ] as [any, any, number][]) {
                const code = String(formatCell(codeRaw)).trim();
                if (!code || code === "-") continue;
                const cur = byAcc.get(code) ?? { code, name: String(name || ""), net: 0, ket: [] };
                cur.net = Math.round((cur.net + delta) * 100) / 100;
                const k = String(l.keterangan || "").trim();
                if (k && !cur.ket.includes(k)) cur.ket.push(k);
                byAcc.set(code, cur);
              }
            }
            const rows = [...byAcc.values()].filter((r) => Math.abs(r.net) >= 0.005);
            const ordered = [...rows.filter((r) => r.net > 0), ...rows.filter((r) => r.net < 0)];
            const totDr = Math.round(ordered.reduce((s, r) => s + (r.net > 0 ? r.net : 0), 0) * 100) / 100;
            return (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">Akun</th>
                    <th className="py-2 pr-2">Keterangan</th>
                    <th className="py-2 pr-2 text-right w-36">Debit</th>
                    <th className="py-2 text-right w-36">Kredit</th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((r, i) => (
                    <tr key={r.code} className="border-b border-slate-100">
                      <td className="py-2 pr-2 text-slate-400">{i + 1}</td>
                      <td className="py-2 pr-2">
                        <span className="font-mono">{r.code}</span>
                        <div className="text-xs text-slate-500">{r.name || "—"}</div>
                      </td>
                      <td className="py-2 pr-2">{r.ket.join(", ") || "—"}</td>
                      <td className="py-2 pr-2 text-right font-medium">{r.net > 0 ? rp(r.net) : ""}</td>
                      <td className="py-2 text-right font-medium">{r.net < 0 ? rp(-r.net) : ""}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 font-semibold text-slate-700">
                    <td colSpan={3} className="py-2.5">Total</td>
                    <td className="py-2.5 text-right">{rp(totDr)}</td>
                    <td className="py-2.5 text-right">{rp(totDr)}</td>
                  </tr>
                </tfoot>
              </table>
            );
          })()}

          <div className="flex justify-end gap-2 mt-4">
            {canW && entry.header.can_reverse && (
              <Button variant="secondary" onClick={doReverse}>
                <RotateCcw size={14} className="inline -mt-0.5 mr-1" /> Reverse Jurnal
              </Button>
            )}
            {canW && entry.header.reversed_of && String(entry.header.no_package).startsWith("RVL-") && (
              <Button variant="secondary" onClick={undoReverse}>
                <Undo2 size={14} className="inline -mt-0.5 mr-1" /> Batalkan Reversal
              </Button>
            )}
            <Button onClick={onClose}>Tutup</Button>
          </div>
        </>
      )}
    </Dialog>
  );
}
