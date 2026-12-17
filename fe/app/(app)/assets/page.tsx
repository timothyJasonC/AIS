"use client";

// Aset Tetap (be/app/routers/assets.py). Alur: Tambah Aset (id manual, akun
// GL per aset — hint demo 1201/1202/6103) -> Otorisasi (posting jurnal FAS
// akuisisi; sumber akun ditanya lewat GL picker, default 1101 Kas) -> bulanan
// Jalankan Depresiasi (satu jurnal DEPR per aset, garis lurus) -> Disposisi
// (jurnal DSP; laba ke 4102 / rugi ke 6102). Edit & Hapus hanya selama aset
// belum berautorisasi. Klik baris = detail + riwayat penyusutan.
// Batch: Export (xlsx daftar, filter = search halaman), Import massal
// (.xlsx/.csv via /assets/import — baris valid masuk BELUM berautorisasi),
// dan Otorisasi Massal via centang baris (POST /assets/bulk/authorize —
// TANPA depresiasi otomatis; jalankan Depresiasi sendiri bila perlu).
// Gate tombol: Export/Import butuh level write, bulk authorize level
// authorize (BE middleware ikut menagih di /api/assets/*).

import { BadgeCheck, BadgeX, Banknote, Download, Pencil, Play, Plus, Search, ShieldCheck, Trash2, TrendingDown, Upload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, apiBlob, apiUpload, saveBlob } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { ListPagination } from "@/components/crud";
import { SearchSelect } from "@/components/search_select";
import { JournalSelect } from "@/components/journal";
import { Badge, Button, DatePicker, Dialog, Field, Input, StatusBadges, formatCell } from "@/components/ui";

const rp = (n: number) => new Intl.NumberFormat("id-ID").format(Math.round(n * 100) / 100);

function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function monthNow(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Leaf accounts only — header accounts (header_status=1) can't be posted to.
const noHeader = (r: any) => !Number(r.header_status ?? 0);

const GlSelect = (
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

type PickerProps = Omit<
  React.ComponentProps<typeof SearchSelect>,
  "fetchPath" | "valueKey" | "labelKey" | "extraQuery"
>;

const DeptSelect = (props: PickerProps) => (
  <SearchSelect
    fetchPath="/setup/departments"
    valueKey="id_department"
    labelKey="nama_department"
    extraQuery={{ field2: "All" }}
    placeholder="— departemen —"
    {...props}
  />
);

const AssetTypeSelect = (props: PickerProps) => (
  <SearchSelect
    fetchPath="/setup/asset-types"
    valueKey="id_asset_type"
    labelKey="asset_type_name"
    extraQuery={{ field2: "All" }}
    placeholder="— tipe —"
    {...props}
  />
);

// ------------------------------------------------------------------ asset form

type AssetFormState = {
  id_fixed_assets: string;
  inventory_name: string;
  acquisition_date: string;
  start_date_amortization: string;
  acquisition_value: string;
  residual_value: string;
  useful_life: string;
  master_acc: string;
  accumulated_depreciation_acc: string;
  depreciation_expense_acc: string;
  id_department: string;
  asset_type: string;
  deskripsi: string;
  // jurnal akuisisi/disposisi (2026-12-02): kosong = mapping FAS/DEPR/DSP
  journal: string;
};

const emptyForm = (): AssetFormState => ({
  id_fixed_assets: "",
  inventory_name: "",
  acquisition_date: "",
  start_date_amortization: "",
  acquisition_value: "",
  residual_value: "",
  useful_life: "",
  master_acc: "",
  accumulated_depreciation_acc: "",
  depreciation_expense_acc: "",
  id_department: "",
  asset_type: "",
  deskripsi: "",
  journal: "",
});

const d10 = (v: any) => (v ? String(v).slice(0, 10) : "");

const formFromRow = (r: any): AssetFormState => ({
  id_fixed_assets: String(r.id_fixed_assets ?? ""),
  inventory_name: String(r.inventory_name ?? ""),
  acquisition_date: d10(r.acquisition_date),
  start_date_amortization: d10(r.start_date_amortization),
  acquisition_value: r.acquisition_value != null ? String(r.acquisition_value) : "",
  residual_value: r.residual_value != null ? String(r.residual_value) : "",
  useful_life: r.useful_life != null ? String(r.useful_life) : "",
  master_acc: String(r.master_acc ?? ""),
  accumulated_depreciation_acc: String(r.accumulated_depreciation_acc ?? ""),
  depreciation_expense_acc: String(r.depreciation_expense_acc ?? ""),
  id_department: String(r.id_department ?? ""),
  asset_type: String(r.asset_type ?? ""),
  deskripsi: String(r.deskripsi ?? ""),
  journal: String(r.journal_code ?? ""),
});

function AssetForm({
  open,
  onClose,
  onSaved,
  editing,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  editing: any | null;
}) {
  const [f, setF] = useState<AssetFormState>(emptyForm());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setF(editing ? formFromRow(editing) : emptyForm());
    setError("");
  }, [open, editing]);

  const set = (k: keyof AssetFormState) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    setError("");
    if (!f.id_fixed_assets.trim()) return setError("Kode aset wajib diisi manual (maks 10 karakter).");
    if (f.id_fixed_assets.trim().length > 10) return setError("Kode aset maksimal 10 karakter.");
    if (!f.inventory_name.trim()) return setError("Nama aset wajib diisi.");
    if (!f.acquisition_date) return setError("Tanggal perolehan wajib diisi.");
    const acq = parseFloat(f.acquisition_value);
    if (!(acq > 0)) return setError("Nilai perolehan harus angka > 0.");
    const res = f.residual_value === "" ? 0 : parseFloat(f.residual_value);
    if (Number.isNaN(res) || res < 0) return setError("Nilai residu harus angka >= 0.");
    if (res >= acq) return setError("Nilai residu harus lebih kecil dari nilai perolehan.");
    const life = parseInt(f.useful_life, 10);
    if (!(life >= 1)) return setError("Masa manfaat wajib berupa bulan (>= 1).");
    if (!f.master_acc) return setError("Akun aset tetap (mis. 1201 Peralatan) wajib diisi.");
    setBusy(true);
    try {
      const body: Record<string, string> = { ...f };
      if (!editing) {
        await api("/assets", { method: "POST", body });
      } else {
        await api("/assets", { method: "PUT", body });
      }
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={editing ? `Edit Aset ${editing.id_fixed_assets}` : "Tambah Aset"} wide>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kode Aset (ID) — WAJIB diisi manual, maks 10 karakter" required>
          <Input
            value={f.id_fixed_assets}
            onChange={(e) => set("id_fixed_assets")(e.target.value)}
            readOnly={!!editing}
            placeholder="mis. FA-0001"
            className="w-full"
          />
        </Field>
        <Field label="Nama Aset" required>
          <Input value={f.inventory_name} onChange={(e) => set("inventory_name")(e.target.value)} placeholder="mis. Laptop ThinkPad X1" className="w-full" />
        </Field>
        <Field label="Tanggal Perolehan" required>
          <DatePicker value={f.acquisition_date} onChange={set("acquisition_date")} className="w-full" />
        </Field>
        <Field label="Mulai Amortisasi (kosong = tanggal perolehan)">
          <DatePicker value={f.start_date_amortization} onChange={set("start_date_amortization")} className="w-full" />
        </Field>
        <Field label="Nilai Perolehan (Rp)" required>
          <Input type="number" min="0" value={f.acquisition_value} onChange={(e) => set("acquisition_value")(e.target.value)} className="w-full text-right" />
        </Field>
        <Field label="Nilai Residu (Rp, default 0)">
          <Input type="number" min="0" value={f.residual_value} onChange={(e) => set("residual_value")(e.target.value)} className="w-full text-right" />
        </Field>
        <Field label="Masa Manfaat (bulan)" required>
          <Input type="number" min="1" value={f.useful_life} onChange={(e) => set("useful_life")(e.target.value)} placeholder="mis. 48" className="w-full" />
        </Field>
        <Field label="Departemen">
          <DeptSelect value={f.id_department} onChange={set("id_department")} className="w-full" />
        </Field>
        <Field label="Akun Aset Tetap — aset, mis. 1201 Peralatan" required>
          <GlSelect value={f.master_acc} onChange={set("master_acc")} className="w-full" />
        </Field>
        <Field label="Akun Akumulasi Penyusutan — default 1202">
          <GlSelect value={f.accumulated_depreciation_acc} onChange={set("accumulated_depreciation_acc")} className="w-full" />
        </Field>
        <Field label="Akun Beban Penyusutan — default 6103">
          <GlSelect value={f.depreciation_expense_acc} onChange={set("depreciation_expense_acc")} className="w-full" />
        </Field>
        <Field label="Tipe Aset">
          <AssetTypeSelect value={f.asset_type} onChange={set("asset_type")} className="w-full" />
        </Field>
        <Field label="Journal">
          <JournalSelect value={f.journal} onChange={set("journal")} emptyLabel="Default (mapping)" className="w-full" />
        </Field>
        <div className="col-span-2">
          <Field label="Deskripsi">
            <textarea
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              rows={2}
              value={f.deskripsi}
              onChange={(e) => set("deskripsi")(e.target.value)}
            />
          </Field>
        </div>
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Batal</Button>
        <Button onClick={submit} disabled={busy}>{busy ? "Menyimpan..." : "Simpan"}</Button>
      </div>
    </Dialog>
  );
}
// ------------------------------------------------------- authorize (jurnal FAS)

function AuthorizeDialog({
  asset,
  onClose,
  onSaved,
}: {
  asset: any | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [source, setSource] = useState("1101");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (asset) {
      setSource("1101");
      setError("");
    }
  }, [asset]);

  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await api(`/assets/${encodeURIComponent(asset.id_fixed_assets)}/authorize`, {
        method: "POST",
        body: { status: 1, source_account: source },
      });
      onSaved();
      onClose();
      window.alert(res.message || "Otorisasi tersimpan.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={asset !== null} onClose={onClose} title={`Otorisasi Aset ${asset?.id_fixed_assets ?? ""}`}>
      <p className="text-sm text-slate-600 -mt-1">
        Otorisasi memposting jurnal akuisisi (kode FAS): <b>debit {formatCell(asset?.master_acc)}</b> sebesar{" "}
        <b>Rp {rp(Number(asset?.acquisition_value) || 0)}</b> per{" "}
        {formatCell(asset?.acquisition_date)}, lawan kredit di akun sumber di bawah.
      </p>
      <div className="mt-3">
        <Field label="Sumber Akun Akuisisi (default 1101 Kas)" required>
          <GlSelect value={source} onChange={setSource} initialLabel="Kas" className="w-full" />
        </Field>
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Batal</Button>
        <Button onClick={submit} disabled={busy}>{busy ? "Memposting..." : "Otorisasi & Posting"}</Button>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------- disposisi

function DisposeDialog({
  asset,
  onClose,
  onSaved,
}: {
  asset: any | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tanggal, setTanggal] = useState(isoToday());
  const [price, setPrice] = useState("");
  const [cash, setCash] = useState("1101");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (asset) {
      setTanggal(isoToday());
      setPrice("");
      setCash("1101");
      setError("");
    }
  }, [asset]);

  const book = Number(asset?.nbv ?? asset?.book_value ?? 0);
  const priceNum = price === "" ? 0 : parseFloat(price) || 0;
  const gain = Math.round((priceNum - book) * 100) / 100;

  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await api(`/assets/${encodeURIComponent(asset.id_fixed_assets)}/dispose`, {
        method: "POST",
        body: { tanggal, price: priceNum, cash_account: cash },
      });
      onSaved();
      onClose();
      window.alert(res.message || "Disposisi posted.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={asset !== null} onClose={onClose} title={`Disposisi Aset ${asset?.id_fixed_assets ?? ""}`}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tanggal Disposisi" required>
          <DatePicker value={tanggal} onChange={setTanggal} className="w-full" />
        </Field>
        <Field label="Harga Jual (Rp, 0 = dibuang)">
          <Input type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full text-right" />
        </Field>
        <div className="col-span-2">
          <Field label="Akun Penerima (kas/bank, default 1101)" required>
            <GlSelect value={cash} onChange={setCash} initialLabel="Kas" className="w-full" />
          </Field>
        </div>
      </div>
      <div className="mt-3 text-sm bg-slate-50 border border-slate-200 rounded p-3 space-y-1">
        <div className="flex justify-between"><span className="text-slate-500">Nilai buku (NBV)</span><b>Rp {rp(book)}</b></div>
        <div className="flex justify-between"><span className="text-slate-500">Harga jual</span><b>Rp {rp(priceNum)}</b></div>
        <div className="flex justify-between">
          <span className="text-slate-500">{gain >= 0 ? "Laba disposisi (kredit 4102)" : "Rugi disposisi (debit 6102)"}</span>
          <b className={gain >= 0 ? "text-green-700" : "text-red-600"}>Rp {rp(Math.abs(gain))}</b>
        </div>
        <p className="text-xs text-slate-500">
          Jurnal DSP melepas akun aset ({formatCell(asset?.master_acc)}) dan akumulasi ({formatCell(asset?.accumulated_depreciation_acc)})
          dari pembukuan. Setelah ini aset jadi DISPOSED (tidak muncul di run depresiasi).
        </p>
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Batal</Button>
        <Button variant="danger" onClick={submit} disabled={busy}>{busy ? "Memposting..." : "Disposisi & Posting"}</Button>
      </div>
    </Dialog>
  );
}
// ---------------------------------------------------------------- depreciation

type PreviewRow = {
  id: string;
  name: string;
  monthly: number;
  amount: number;
  accumulated: number;
  nbv: number;
  nbv_after: number;
  fully_this_month: boolean;
};

function DepreciationDialog({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [month, setMonth] = useState(monthNow());
  const [preview, setPreview] = useState<{ rows: PreviewRow[]; total: number } | null>(null);
  const [result, setResult] = useState<{ message: string; skipped: any[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setMonth(monthNow());
      setPreview(null);
      setResult(null);
      setError("");
    }
  }, [open]);

  const validate = async () => {
    setError("");
    setBusy(true);
    try {
      const d = await api("/assets/depreciation/preview", { query: { month } });
      setPreview({ rows: d.rows || [], total: Number(d.total ?? 0) });
      setResult(null);
    } catch (e: any) {
      setError(e.message);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!preview?.rows.length) return;
    if (!(await confirmAction({ title: "Jalankan Penyusutan", message: `Jalankan penyusutan untuk ${month}?\n${preview.rows.length} aset akan memosting jurnal DEPR.`, confirmLabel: "Jalankan Penyusutan" }))) return;
    setError("");
    setBusy(true);
    try {
      const res = await api("/assets/depreciation/run", { method: "POST", body: { month } });
      setResult({ message: res.message || "Selesai.", skipped: res.skipped || [] });
      setPreview(null);
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Depresiasi Bulanan (Garis Lurus)" wide>
      <p className="text-sm text-slate-500 -mt-1">
        Nominal per aset = (nilai perolehan - residu) / masa manfaat (bulan), dibatasi sampai nilai susut
        tersisa. Satu posting per aset per bulan; aset DISPOSED/FULL otomatis terlewat.
      </p>
      <div className="flex flex-wrap items-end gap-3 mt-3">
        <Field label="Bulan (YYYY-MM)" required>
          <Input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setPreview(null); }} className="min-w-40" />
        </Field>
        <Button variant="secondary" onClick={validate} disabled={busy}>
          <Search size={15} className={`inline -mt-0.5 mr-1 ${busy && !preview ? "" : ""}`} /> Validasi
        </Button>
        <Button onClick={run} disabled={busy || !preview || preview.rows.length === 0}>
          <Play size={14} className="inline -mt-0.5 mr-1" /> Jalankan
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}

      {result && (
        <div className="mt-3 text-sm bg-green-50 border border-green-200 rounded p-3 space-y-2">
          <p className="text-green-800">{result.message}</p>
          {result.skipped.length > 0 && (
            <div className="text-red-700">
              <p className="font-medium">Dilewati:</p>
              <ul className="list-disc ml-5">
                {result.skipped.map((s: any, i: number) => (
                  <li key={i}>{s.id} {s.name ? `(${s.name})` : ""}: {s.pesan}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {preview && (
        <div className="mt-4">
          <div className="bg-white rounded-lg border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                  <th className="px-3 py-2 font-medium">Kode</th>
                  <th className="px-3 py-2 font-medium">Nama</th>
                  <th className="px-3 py-2 font-medium text-right">Per Bulan</th>
                  <th className="px-3 py-2 font-medium text-right">Akan Diposting</th>
                  <th className="px-3 py-2 font-medium text-right">Terkumpul</th>
                  <th className="px-3 py-2 font-medium text-right">NBV Sesudah</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {preview.rows.length === 0 && (
                  <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400">Tidak ada aset yang memenuhi syarat untuk bulan ini.</td></tr>
                )}
                {preview.rows.map((r, i) => (
                  <tr key={`${r.id}-${i}`} className="border-b border-slate-100">
                    <td className="px-3 py-2 font-mono">{r.id}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 text-right">{rp(r.monthly)}</td>
                    <td className="px-3 py-2 text-right font-medium">{rp(r.amount)}</td>
                    <td className="px-3 py-2 text-right">{rp(r.accumulated)}</td>
                    <td className="px-3 py-2 text-right">{rp(r.nbv_after)}</td>
                    <td className="px-3 py-2">{r.fully_this_month && <Badge tone="amber">FULL bulan ini</Badge>}</td>
                  </tr>
                ))}
              </tbody>
              {preview.rows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-700">
                    <td colSpan={3} className="px-3 py-2.5">Total</td>
                    <td className="px-3 py-2.5 text-right">{rp(preview.total)}</td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Tutup</Button>
      </div>
    </Dialog>
  );
}
// ------------------------------------------------------- import (batch, file)

function ImportDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<any | null>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setResult(null);
      setError("");
    }
  }, [open]);

  const submit = async () => {
    if (!file) return setError("Pilih file .xlsx atau .csv dulu.");
    setError("");
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await apiUpload("/assets/import", form);
      setResult(res);
      if (res.ok) setFile(null);
      onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Import Aset Massal (.xlsx / .csv)" wide>
      <p className="text-sm text-slate-500 -mt-1">
        Pakai header hasil tombol Export (bisa diolah balik lalu diimpor lagi), atau nama kolom Indonesia:
        <b> kode aset, nama aset, tanggal perolehan, harga perolehan, masa manfaat, master_acc</b> (+ opsional:
        residual, akun akumulasi/beban, tipe aset, departemen, deskripsi). Baris valid langsung masuk sebagai aset
        BELUM berautorisasi — jurnal akuisisi (FAS) tetap lewat tombol Otorisasi, dan baris gagal tidak membatalkan
        baris lain.
      </p>
      <div className="mt-3">
        <Field label="File" required>
          <input
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="w-full text-sm border border-slate-300 rounded-md px-2 py-2"
          />
        </Field>
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}
      {result && (
        <div className={`mt-3 text-sm border rounded p-3 ${result.ok ? "bg-green-50 border-green-200" : "bg-amber-50 border-amber-200"}`}>
          <p className={result.ok ? "text-green-800" : "text-amber-800"}>{result.message}</p>
          {!!result.unknown_columns?.length && (
            <p className="text-xs text-slate-500 mt-1">Kolom tak dikenal (diabaikan): {result.unknown_columns.join(", ")}</p>
          )}
          {!!result.errors?.length && (
            <div className="mt-2 text-red-700">
              <p className="font-medium">Baris ditolak:</p>
              <ul className="list-disc ml-5">
                {result.errors.map((er: any, i: number) => (
                  <li key={i}>
                    baris {er.row}: {er.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Tutup</Button>
        <Button onClick={submit} disabled={busy || !file}>{busy ? "Mengimpor..." : "Import"}</Button>
      </div>
    </Dialog>
  );
}

// -------------------------------------------------------- authorize (bulk)

function BulkAuthorizeDialog({
  open,
  ids,
  onClose,
  onDone,
}: {
  open: boolean;
  ids: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [source, setSource] = useState("1101");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<any | null>(null);

  useEffect(() => {
    if (open) {
      setSource("1101");
      setResult(null);
      setError("");
    }
  }, [open]);

  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await api("/assets/bulk/authorize", {
        method: "POST",
        body: { ids, source_account: source },
      });
      setResult(res);
      onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Otorisasi Massal (${ids.length} aset)`} wide>
      <p className="text-sm text-slate-600 -mt-1">
        Tiap aset memposting jurnal akuisisi (FAS): debit akun aset tetap masing-masing, kredit sumber akun di
        bawah. Satu aset gagal tidak membatalkan sisanya — error dilaporkan per aset.
        <b> Depresiasi TIDAK otomatis dijalankan</b> (deviasi safety dari SP legacy); jalankan tombol Depresiasi
        terpisah bila perlu.
      </p>
      <div className="mt-3">
        <Field label="Sumber Akun Akuisisi (dipakai semua aset, default 1101 Kas)" required>
          <GlSelect value={source} onChange={setSource} initialLabel="Kas" className="w-full" />
        </Field>
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}
      {result && (
        <div className={`mt-3 text-sm border rounded p-3 ${result.ok ? "bg-green-50 border-green-200" : "bg-amber-50 border-amber-200"}`}>
          <p className={result.ok ? "text-green-800" : "text-amber-800"}>{result.message}</p>
          {!!result.errors?.length && (
            <div className="mt-2 text-red-700">
              <p className="font-medium">Gagal:</p>
              <ul className="list-disc ml-5">
                {result.errors.map((er: any, i: number) => (
                  <li key={i}>
                    {er.id}: {er.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Tutup</Button>
        <Button onClick={submit} disabled={busy || ids.length === 0}>{busy ? "Memposting..." : "Otorisasi & Posting"}</Button>
      </div>
    </Dialog>
  );
}

// --------------------------------------------------------------- asset detail

function DetailDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) {
      setData(null);
      setError("");
      return;
    }
    let cancelled = false;
    setData(null);
    setError("");
    (async () => {
      try {
        const d = await api(`/assets/${encodeURIComponent(id)}`);
        if (!cancelled) setData(d);
      } catch (e: any) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const a = data?.asset;
  const hist: any[] = data?.depreciation_history || [];
  const histTotal = hist.reduce((s: number, l: any) => s + (Number(l.nominal) || 0), 0);

  const info = (label: string, value: React.ReactNode) => (
    <div className="flex gap-2">
      <span className="text-slate-500 w-40 shrink-0">{label}</span>
      <span>{value}</span>
    </div>
  );

  return (
    <Dialog open={id !== null} onClose={onClose} title="Detail Aset Tetap" wide>
      {!data && !error && <p className="text-sm text-slate-400">Memuat...</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {a && (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm mb-4">
            {info("Kode Aset", <b className="font-mono">{formatCell(a.id_fixed_assets)}</b>)}
            {info("Nama", formatCell(a.inventory_name))}
            {info("Status", (
              <span className="flex gap-1 items-center">
                <StatusBadges row={a} />
                {(String(a.asset_status ?? "").toUpperCase() === "DISPOSED" || String(a.asset_status ?? "").toUpperCase() === "JUAL") && <Badge tone="red">DISPOSED</Badge>}
                {!!a.fully_depreciated && <Badge tone="amber">FULL</Badge>}
              </span>
            ))}
            {info("Tipe / Departemen", `${formatCell(a.asset_type)} / ${formatCell(a.id_department)}`)}
            {info("Tanggal Perolehan", formatCell(a.acquisition_date))}
            {info("Mulai Amortisasi", formatCell(a.start_date_amortization))}
            {info("Nilai Perolehan", `Rp ${rp(Number(a.acquisition_value) || 0)}`)}
            {info("Nilai Residu", `Rp ${rp(Number(a.residual_value) || 0)}`)}
            {info("Masa Manfaat", `${formatCell(a.useful_life)} bulan`)}
            {info("Penyusutan / Bulan", `Rp ${rp(Number(a.monthly_depreciation) || 0)}`)}
            {info("Akumulasi", `Rp ${rp(Number(a.accumulated_depreciation) || 0)} (${a.depreciated_months ?? 0} bulan)`)}
            {info("Nilai Buku (NBV)", <b>Rp {rp(Number(a.nbv) || 0)}</b>)}
            {info("Akun Aset / Akum / Beban", `${formatCell(a.master_acc)} / ${formatCell(a.accumulated_depreciation_acc)} / ${formatCell(a.depreciation_expense_acc)}`)}
            {info("Deskripsi", formatCell(a.deskripsi))}
          </div>

          <h3 className="text-sm font-semibold text-slate-700 mb-1">Riwayat Penyusutan (DEPR)</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-2">Tanggal</th>
                <th className="py-2 pr-2">No. Jurnal</th>
                <th className="py-2 pr-2">Keterangan</th>
                <th className="py-2 text-right w-36">Nominal</th>
              </tr>
            </thead>
            <tbody>
              {hist.length === 0 && (
                <tr><td colSpan={4} className="py-4 text-center text-slate-400">Belum ada penyusutan diposting.</td></tr>
              )}
              {hist.map((l: any, i: number) => (
                <tr key={`${l.no_package}-${i}`} className="border-b border-slate-100">
                  <td className="py-2 pr-2 whitespace-nowrap">{formatCell(l.tanggal_transaksi)}</td>
                  <td className="py-2 pr-2 font-mono">{formatCell(l.no_package)}</td>
                  <td className="py-2 pr-2">{formatCell(l.keterangan)}</td>
                  <td className="py-2 text-right font-medium">{rp(Number(l.nominal) || 0)}</td>
                </tr>
              ))}
            </tbody>
            {hist.length > 0 && (
              <tfoot>
                <tr className="border-t border-slate-200 font-semibold text-slate-700">
                  <td colSpan={3} className="py-2">Total Akumulasi</td>
                  <td className="py-2 text-right">{rp(histTotal)}</td>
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
// ------------------------------------------------------------------- list page

export default function AssetsPage() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<any>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [authRow, setAuthRow] = useState<any | null>(null);
  const [disposeRow, setDisposeRow] = useState<any | null>(null);
  const [deprOpen, setDeprOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkIds, setBulkIds] = useState<string[]>([]);
  const [sel, setSel] = useState<Record<string, boolean>>({});

  // Gate kosmetik (penjaga sejati = middleware BE /api/assets/*): Export/Import
  // butuh write (level 2); Otorisasi Massal butuh authorize (level 3) karena
  // path '/assets/bulk/authorize' ditagih level authorize oleh core/access.py.
  const { level } = useModuleLevel("/assets");
  const canW = level >= 2;
  const canAuth = level >= 3;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api("/assets", { query: { field2: "All", q1: q, page, page_size: pageSize } });
      setData(d);
      // bersihkan centang yang di halaman ini ternyata sudah berautorisasi
      // (habis di-otorisasi manual/bulk) — centang halaman lain tetap tersimpan
      setSel((prev) => {
        const onPage = new Set((d.rows || []).map((r: any) => r.id_fixed_assets));
        const stillOpen = new Set(
          (d.rows || [])
            .filter((r: any) => Number(r.status_otorisasi ?? 0) !== 1)
            .map((r: any) => r.id_fixed_assets)
        );
        const next: Record<string, boolean> = {};
        for (const k of Object.keys(prev)) if (!onPage.has(k) || stillOpen.has(k)) next[k] = prev[k];
        return next;
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [q, page, pageSize]);

  const doExport = async () => {
    setError("");
    try {
      const blob = await apiBlob("/assets/export", { query: { field2: "All", q1: q } });
      saveBlob(blob, `aset_tetap_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [load]);

  const refresh = () => {
    setNotice("");
    load();
  };

  const remove = async (r: any) => {
    if (!(await confirmAction({ title: "Hapus Aset", message: `Hapus aset ${r.id_fixed_assets} (${r.inventory_name})?`, confirmLabel: "Hapus", danger: true }))) return;
    try {
      await api(`/assets/${encodeURIComponent(r.id_fixed_assets)}`, { method: "DELETE" });
      setNotice("Aset dihapus (soft delete).");
      load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const unauthorize = async (r: any) => {
    if (!(await confirmAction({ title: "Batal Otorisasi", message: `Batalkan otorisasi aset ${r.id_fixed_assets}?\nJurnal akuisisi (FAS) akan di-void.`, confirmLabel: "Batal Otorisasi", danger: true }))) return;
    try {
      await api(`/assets/${encodeURIComponent(r.id_fixed_assets)}/authorize`, {
        method: "POST",
        body: { status: 0 },
      });
      setNotice("Otorisasi dibatalkan.");
      load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const selIds = Object.keys(sel).filter((k) => sel[k]);
  const unauthorized = (data.rows || []).filter((r: any) => Number(r.status_otorisasi ?? 0) !== 1);
  const allSel = unauthorized.length > 0 && unauthorized.every((r: any) => sel[r.id_fixed_assets]);
  const toggleAll = () => {
    setSel((prev) => {
      const next = { ...prev };
      if (allSel) for (const r of unauthorized) delete next[r.id_fixed_assets];
      else for (const r of unauthorized) next[r.id_fixed_assets] = true;
      return next;
    });
  };

  const colSpan = 10;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Aset Tetap</h1>
          <p className="text-sm text-slate-500">
            Penyusutan garis lurus per bulan (nilai perolehan - residu) / masa manfaat.
            Otorisasi memposting jurnal akuisisi; klik baris untuk detail & riwayat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setDeprOpen(true)}>
            <TrendingDown size={15} className="inline -mt-0.5 mr-1" /> Depresiasi
          </Button>
          {canW && (
            <Button variant="secondary" onClick={doExport} title="Unduh daftar aset hasil filter halaman ini sebagai xlsx">
              <Download size={15} className="inline -mt-0.5 mr-1" /> Export
            </Button>
          )}
          {canW && (
            <Button variant="secondary" onClick={() => setImportOpen(true)} title="Tambah aset massal dari file .xlsx/.csv">
              <Upload size={15} className="inline -mt-0.5 mr-1" /> Import
            </Button>
          )}
          {canAuth && selIds.length > 0 && (
            <Button onClick={() => { setBulkIds(selIds); setBulkOpen(true); }} title="Otorisasi semua aset yang dicentang (posting jurnal FAS per aset)">
              <ShieldCheck size={15} className="inline -mt-0.5 mr-1" /> Otorisasi Massal ({selIds.length})
            </Button>
          )}
          <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus size={15} className="inline -mt-0.5 mr-1" /> Tambah Aset
          </Button>
        </div>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1 max-w-md">
          <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
          <Input
            className="pl-9 w-full"
            placeholder="Cari kode / nama aset..."
            value={q}
            onChange={(e) => { setPage(1); setQ(e.target.value); }}
            onKeyDown={(e) => e.key === "Enter" && load()}
          />
        </div>
        <Button variant="secondary" onClick={load} disabled={loading}>
          <Search size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Cari
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

      <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              <th className="px-3 py-2.5 w-8">
                <input
                  type="checkbox"
                  checked={allSel}
                  onChange={toggleAll}
                  title="Pilih semua aset belum berautorisasi di halaman ini"
                />
              </th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Kode</th>
              <th className="px-3 py-2.5 font-medium">Nama Aset</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Tgl Perolehan</th>
              <th className="px-3 py-2.5 font-medium text-right">Nilai Perolehan</th>
              <th className="px-3 py-2.5 font-medium text-right">Per Bulan</th>
              <th className="px-3 py-2.5 font-medium text-right">Terkumpul</th>
              <th className="px-3 py-2.5 font-medium text-right">NBV</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 && !loading && (
              <tr>
                <td colSpan={colSpan} className="px-3 py-8 text-center text-slate-400">
                  Belum ada aset. Klik "Tambah Aset" untuk menambah (ID diisi manual, mis. FA-0001).
                </td>
              </tr>
            )}
            {data.rows.map((r: any, i: number) => {
              const otor = Number(r.status_otorisasi ?? 0);
              const disposed = (String(r.asset_status ?? "").toUpperCase() === "DISPOSED" || String(r.asset_status ?? "").toUpperCase() === "JUAL");
              return (
                <tr
                  key={`${r.id_fixed_assets}-${i}`}
                  onClick={() => setDetailId(r.id_fixed_assets)}
                  className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                  title="Lihat detail & riwayat penyusutan"
                >
                  <td className="px-3 py-2 align-middle" onClick={(e) => e.stopPropagation()}>
                    {otor !== 1 && (
                      <input
                        type="checkbox"
                        checked={!!sel[r.id_fixed_assets]}
                        onChange={() =>
                          setSel((prev) => {
                            const next = { ...prev };
                            if (next[r.id_fixed_assets]) delete next[r.id_fixed_assets];
                            else next[r.id_fixed_assets] = true;
                            return next;
                          })
                        }
                        title="Pilih untuk otorisasi massal"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">{formatCell(r.id_fixed_assets)}</td>
                  <td className="px-3 py-2">{formatCell(r.inventory_name)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatCell(r.acquisition_date)}</td>
                  <td className="px-3 py-2 text-right">{rp(Number(r.acquisition_value) || 0)}</td>
                  <td className="px-3 py-2 text-right text-slate-500">{rp(Number(r.monthly_depreciation) || 0)}</td>
                  <td className="px-3 py-2 text-right">{rp(Number(r.accumulated_depreciation) || 0)}</td>
                  <td className="px-3 py-2 text-right font-medium">{rp(Number(r.nbv) || 0)}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1 flex-wrap">
                      <StatusBadges row={r} />
                      {!!r.fully_depreciated && <Badge tone="amber">FULL</Badge>}
                      {disposed && <Badge tone="red">DISPOSED</Badge>}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {otor !== 1 ? (
                      <>
                        <Button size="sm" onClick={() => setAuthRow(r)}>
                          <BadgeCheck size={13} className="inline -mt-0.5 mr-1" /> Otorisasi
                        </Button>
                        <Button size="sm" variant="ghost" title="Edit" onClick={() => { setEditing(r); setFormOpen(true); }}>
                          <Pencil size={13} className="inline -mt-0.5" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Hapus" onClick={() => remove(r)}>
                          <Trash2 size={13} className="inline -mt-0.5 text-red-500" />
                        </Button>
                      </>
                    ) : (
                      !disposed && (
                        <>
                          <Button size="sm" variant="secondary" title="Batalkan otorisasi (void jurnal FAS)" onClick={() => unauthorize(r)}>
                            <BadgeX size={13} className="inline -mt-0.5 mr-1" /> Unauthorize
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => setDisposeRow(r)}>
                            <Banknote size={13} className="inline -mt-0.5 mr-1" /> Disposisi
                          </Button>
                        </>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ListPagination
        page={data.page ?? page}
        pageSize={pageSize}
        total={data.total ?? 0}
        onPage={setPage}
        onPageSize={(n) => { setPage(1); setPageSize(n); }}
      />

      <AssetForm open={formOpen} onClose={() => setFormOpen(false)} onSaved={refresh} editing={editing} />
      <AuthorizeDialog asset={authRow} onClose={() => setAuthRow(null)} onSaved={refresh} />
      <DisposeDialog asset={disposeRow} onClose={() => setDisposeRow(null)} onSaved={refresh} />
      <DepreciationDialog open={deprOpen} onClose={() => setDeprOpen(false)} onChanged={refresh} />
      <DetailDialog id={detailId} onClose={() => setDetailId(null)} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onDone={refresh} />
      <BulkAuthorizeDialog
        open={bulkOpen}
        ids={bulkIds}
        onClose={() => { setBulkOpen(false); setBulkIds([]); }}
        onDone={refresh}
      />
    </div>
  );
}

