"use client";

// Halaman detail Sales / Purchase Invoice ala referensi AIS Web — route slug
// /sales/invoices/[id] & /purchase/invoices/[id] (id = id_transaction_invoice).
// Kolom kiri: Informasi Invoice (form) + Daftar Item + Other Fees + Catatan.
// Kolom kanan (masuk halaman, bukan komponen tempelan): Ringkasan Invoice,
// Status Pembayaran (progress + riwayat alokasi + Catat Pembayaran), Jurnal
// Terkait (JINV/PINV yang diposting saat otorisasi, link ke /journal/{pkg}).
// Semua mutasi memakai endpoint dokumen yang sudah ada (doc_crud) — komponen
// ini hanya tampilan baru; angka ringkasan mengikuti rumus BE _recalc_totals.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeCheck, ChevronDown, ChevronRight, FileText, Info, Lock, Pencil, Plus,
  RefreshCw, ShieldOff, ShieldX, Trash2, Wallet,
} from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { DocForm, applyLineMath, mapSourceLine, money, srcValue } from "@/components/doc";
import { JournalSelect } from "@/components/journal";
import { SearchSelect } from "@/components/search_select";
import { salesInvoiceSpec, purchaseInvoiceSpec, type InvoiceDocSpec } from "@/components/invoice_specs";
import { spKeyToCol } from "@/components/crud";
import { Badge, Button, DatePicker, Dialog, Field, Input, Select, formatCell } from "@/components/ui";

const rp = (n: number) => new Intl.NumberFormat("id-ID").format(Math.round((n + Number.EPSILON) * 100) / 100);
const num = (v: any) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

function fmtDate(v: any) {
  if (!v) return "-";
  const s = String(v).slice(0, 10);
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const CARD = "bg-white rounded-lg border border-slate-200 shadow-sm";
const noHeaderAcct = (r: any) => !Number(r.header_status ?? 0);

// kotak nilai read-only (dokumen terotorisasi terkunci — pola JournalEntryView)
function RO({ children, mono = false }: { children?: React.ReactNode; mono?: boolean }) {
  return (
    <div className={`rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700 ${mono ? "font-mono" : ""}`}>
      {children ?? "-"}
    </div>
  );
}

function Span2({ children }: { children: React.ReactNode }) {
  return <div className="sm:col-span-2">{children}</div>;
}

// field utama yang dirender custom di kartu Informasi Invoice; sisanya masuk
// collapse "Informasi Lainnya" (DocForm generik) supaya tidak ada field hilang.
const MAIN_KEYS = new Set([
  "IDTransactionInvoice", "TransactionInvoiceDate", "DueDate", "IDCustomerAndVendor",
  "PaymentType", "JournalCode", "POInvoiceNumber", "ReferenceFormType",
  "IDReferenceForm", "Address", "Deskripsi",
]);

export function InvoiceDetailView({ kind, id }: { kind: "sales" | "purchase"; id: string }) {
  const spec: InvoiceDocSpec = kind === "sales" ? salesInvoiceSpec : purchaseInvoiceSpec;
  const router = useRouter();
  const { ready, level, module } = useModuleLevel(spec.apiPath);
  const blocked = ready && module !== undefined && level === 0;
  const effWrite = level >= 2;
  const effAuth = level >= 3;

  const [header, setHeader] = useState<any>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [details, setDetails] = useState<any[]>([]);
  const [fees, setFees] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [journalRows, setJournalRows] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showMore, setShowMore] = useState(false);

  // editor baris item (dialog) — null = tertutup; "" = tambah baru; selain itu id_item yang diedit
  const [lineOpen, setLineOpen] = useState(false);
  const [editItem, setEditItem] = useState<string | null>(null);
  const [lineValues, setLineValues] = useState<Record<string, string>>({});

  const [feeValues, setFeeValues] = useState<{ GlAccount: string; Price: string; IDAnalyticAccount?: string }>({ GlAccount: "", Price: "" });

  const authorized = Number(header?.status_otorisasi ?? 0) === 1;
  const editable = effWrite && !authorized;
  const partnerName = kind === "sales" ? header?.customer_name : header?.vendor_name;

  const initValues = useCallback((full: any) => {
    const init: Record<string, string> = {};
    for (const f of spec.headerFields) {
      const v = full[f.key] ?? full[f.dataKey ?? spKeyToCol(f.key)];
      if (v !== undefined && v !== null) init[f.key] = String(v);
      if (f.type === "checkbox") init[f.key] = String(Number(v ?? 1));
    }
    return init;
  }, [spec]);

  const reloadMoney = useCallback(async () => {
    // header + angka turunannya saja (total_paid bisa berubah dari pembayaran)
    try {
      const d = await api(`${spec.apiPath}/${encodeURIComponent(id)}`);
      const full = (d.rows || [])[0];
      if (full) {
        setHeader(full);
        setValues((prev) => {
          const next = { ...prev };
          for (const f of spec.headerFields) {
            if (!f.auto) continue;
            const v = full[f.key] ?? full[f.dataKey ?? spKeyToCol(f.key)];
            next[f.key] = v === undefined || v === null ? "" : String(v);
          }
          return next;
        });
      }
    } catch { /* biarkan angka lama tampil */ }
  }, [spec, id]);

  const reloadSide = useCallback(async () => {
    const [pay, jrn] = await Promise.allSettled([
      api("/payments/by-invoice/" + encodeURIComponent(id), { query: { type: spec.transactionType } }),
      api("/journal", { query: { kode: spec.journalKode, no_dokumen: id, page_size: 200 } }),
    ]);
    setPayments(pay.status === "fulfilled" ? pay.value.rows || [] : []);
    setJournalRows(jrn.status === "fulfilled" ? jrn.value.rows || [] : []);
  }, [id, spec]);

  const reloadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api(`${spec.apiPath}/${encodeURIComponent(id)}`);
      const full = (d.rows || [])[0];
      if (!full) {
        setError(`Invoice ${id} tidak ditemukan.`);
        setHeader(null);
        return;
      }
      setHeader(full);
      setValues(initValues(full));
      const [det, fee] = await Promise.allSettled([
        api(`${spec.apiPath}/${encodeURIComponent(id)}/details`),
        spec.otherFees ? api(`${spec.apiPath}/${encodeURIComponent(id)}/other-fees`) : Promise.resolve({ rows: [] }),
      ]);
      setDetails(det.status === "fulfilled" ? det.value.rows || [] : []);
      setFees(fee.status === "fulfilled" ? fee.value.rows || [] : []);
      await reloadSide();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [spec, id, initValues, reloadSide]);

  useEffect(() => {
    if (!blocked) reloadAll();
  }, [reloadAll, blocked]);

  // master terms kecil — untuk hint "Pembayaran dalam N hari" + auto jatuh tempo
  useEffect(() => {
    api("/setup/terms", { query: { field2: "AllAktif", page_size: 200 } })
      .then((d) => setTerms(d.rows || []))
      .catch(() => {});
  }, []);

  const pickedTerm = terms.find((t) => String(t.id_terms) === (values.PaymentType ?? ""));
  const netDays = Number(pickedTerm?.net_due_in ?? 0);

  // ---- ringkasan (rumus sama dengan BE doc_crud._recalc_totals) ----
  const summary = useMemo(() => {
    const lines = money(details.reduce((s, d) => s + num(d.total_price), 0));
    const feeSum = money(fees.reduce((s, f) => s + num(f.price), 0));
    const subtotal = money(lines + feeSum);
    const dp = num(values.DiscountPercent);
    const disc = dp > 0 ? money((subtotal * dp) / 100) : num(values.DiscountDecimal);
    const vat = money(details.reduce((s, d) => s + num(d.total_vat), 0));
    // include_ppn = PPN ditagihkan ke customer (semantik 2026-12-19, sama
    // dengan BE _recalc_totals): dicentang → PPN naik ke grand total.
    const inclusive = Number(values.IncludePPN ?? 0) === 1;
    const grand = Math.max(money(subtotal - disc + (inclusive ? vat : 0)), 0);
    const paid = num(header?.total_paid);
    const remaining = Math.max(money(grand - paid), 0);
    const pct = grand > 0 ? Math.min(Math.round((paid / grand) * 100), 100) : 0;
    const hpp = money(details.reduce((s, d) => s + num(d.item_cost), 0));
    return { lines, feeSum, subtotal, disc, vat, inclusive, grand, paid, remaining, pct, hpp };
  }, [details, fees, values.DiscountPercent, values.DiscountDecimal, values.IncludePPN, header?.total_paid]);

  // ---- jurnal terkait: group kaki per no_package ----
  const journals = useMemo(() => {
    const byPkg = new Map<string, { pkg: string; tanggal: string; ket: string; debit: number }>();
    for (const r of journalRows) {
      const pkg = String(r.no_package || "");
      if (!pkg) continue;
      const cur = byPkg.get(pkg) ?? { pkg, tanggal: String(r.tanggal_transaksi || "").slice(0, 10), ket: "", debit: 0 };
      if (!cur.ket && r.keterangan) cur.ket = String(r.keterangan);
      if (r.acc_debit) cur.debit = money(cur.debit + num(r.nominal));
      byPkg.set(pkg, cur);
    }
    return [...byPkg.values()];
  }, [journalRows]);

  const setV = (key: string, v: string) => setValues((p) => ({ ...p, [key]: v }));

  // terms / tanggal berubah -> jatuh tempo ikut (referensi: Net 14 = tgl + 14)
  const pickTerms = (v: string) => {
    setV("PaymentType", v);
    const t = terms.find((x) => String(x.id_terms) === v);
    const days = Number(t?.net_due_in ?? 0);
    if (days > 0 && values.TransactionInvoiceDate) setV("DueDate", addDays(values.TransactionInvoiceDate, days));
  };
  const pickDate = (v: string) => {
    setV("TransactionInvoiceDate", v);
    if (netDays > 0 && v) setV("DueDate", addDays(v, netDays));
  };

  // ---- mutasi header ----
  async function saveHeader() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = { [spec.idParam]: id };
      for (const f of spec.headerFields) {
        if ((values[f.key] ?? "") === "") continue;
        body[f.key] = values[f.key];
      }
      await api(spec.apiPath, { method: "PUT", body });
      setNotice("Invoice tersimpan.");
      await reloadAll();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function authorize(status: 0 | 1) {
    if (status === 0 && !(await confirmAction({
      title: "Batal Otorisasi",
      message: `Batalkan otorisasi ${spec.title} ${id}?\nDokumen terbuka lagi untuk diedit dan jurnal GL otomatisnya ikut dibatalkan.`,
      confirmLabel: "Batal Otorisasi",
      danger: true,
    }))) return;
    if (status === 1 && !(await confirmAction({
      title: "Otorisasi Invoice",
      message: `Otorisasi ${spec.title} ${id}?\nJurnal GL ${spec.journalKode} otomatis diposting dan dokumen terkunci dari edit.`,
      confirmLabel: "Otorisasi",
    }))) return;
    setBusy(true);
    setError("");
    try {
      const res = await api(`${spec.apiPath}/${encodeURIComponent(id)}/authorize`, { method: "POST", body: { status } });
      setNotice(res?.message || (status === 1 ? "Invoice diotorisasi." : "Otorisasi dibatalkan."));
      await reloadAll();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmAction({
      title: "Hapus Dokumen",
      message: `Hapus ${spec.title} ${id}?`,
      confirmLabel: "Hapus Dokumen",
      danger: true,
    }))) return;
    try {
      await api(`${spec.apiPath}/${encodeURIComponent(id)}`, { method: "DELETE" });
      router.push(spec.apiPath);
    } catch (e: any) {
      setError(e.message);
    }
  }

  // ---- baris item ----
  const setLineAuto = (next: Record<string, string>) => setLineValues(applyLineMath(next, spec.detailFields));

  function openAddLine() {
    setEditItem(null);
    setLineValues({});
    setLineOpen(true);
    setError("");
  }

  function openEditLine(d: any) {
    const init: Record<string, string> = {};
    for (const f of spec.detailFields) {
      // lookup longgar (warehouse <-> id_warehouse), sama seperti doc_detail
      const v = srcValue(d, f);
      if (v !== null) init[f.key] = v;
    }
    setEditItem(String(d.id_item ?? ""));
    setLineValues(init);
    setLineOpen(true);
    setError("");
  }

  async function saveLine() {
    // sama seperti doc_detail.addDetail (sesi 2026-12-18): field wajib harus
    // terisi sebelum POST baris baru, supaya BE tidak kena NotNullViolation
    if (!editItem) {
      const missing = spec.detailFields.filter(
        (f) => f.required && (lineValues[f.key] ?? "").trim() === "",
      );
      if (missing.length) {
        setError(`Isi dulu field wajib: ${missing.map((f) => f.label).join(", ")}.`);
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = {};
      for (const f of spec.detailFields) {
        if (editItem && f.key === "IDItem") continue; // key stays in the URL
        if ((lineValues[f.key] ?? "") === "") continue;
        body[f.key] = lineValues[f.key];
      }
      if (editItem) {
        await api(`${spec.apiPath}/${encodeURIComponent(id)}/details/${encodeURIComponent(editItem)}`, { method: "PUT", body });
        setNotice("Baris item diperbarui.");
      } else {
        await api(`${spec.apiPath}/${encodeURIComponent(id)}/details`, { method: "POST", body });
        setNotice("Item ditambahkan.");
      }
      setLineOpen(false);
      const d = await api(`${spec.apiPath}/${encodeURIComponent(id)}/details`);
      setDetails(d.rows || []);
      await reloadMoney();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteLine(d: any) {
    const key = String(d.id_item ?? "");
    if (!key) return;
    if (!(await confirmAction({
      title: "Hapus Baris Item",
      message: `Hapus item ${key}${d.nama_item ? ` (${d.nama_item})` : ""} dari invoice ini?\nTotal invoice dihitung ulang otomatis.`,
      confirmLabel: "Hapus Baris",
      danger: true,
    }))) return;
    try {
      await api(`${spec.apiPath}/${encodeURIComponent(id)}/details/${encodeURIComponent(key)}`, { method: "DELETE" });
      setNotice("Baris item dihapus.");
      const dd = await api(`${spec.apiPath}/${encodeURIComponent(id)}/details`);
      setDetails(dd.rows || []);
      await reloadMoney();
    } catch (e: any) {
      setError(e.message);
    }
  }

  // salin baris dari dokumen sumber (SO/DO atau PO/RI) — mirror DocPage.copyDetailsFrom
  async function copyFromSource() {
    const srcId = (values[spec.chainSource.refField] ?? "").trim();
    const srcPath = spec.chainSource.typeMap?.[(values[spec.chainSource.typeField ?? ""] ?? "").trim()];
    if (!srcId || !srcPath) {
      setError("Isi tipe & no. referensi sumber dulu di Informasi Invoice.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const sd = await api(`${srcPath}/${encodeURIComponent(srcId)}/details`);
      const srcRows = (sd.rows || []) as any[];
      let copied = 0, failed = 0;
      let reason = "";
      for (const s of srcRows) {
        const body = mapSourceLine(s, spec.detailFields, spec.chainSource.linkCol, srcId, spec.chainSource.lineAlias);
        if (!body.IDItem) { failed++; continue; }
        if ((body.Price ?? "") === "") {
          failed++;
          reason = `item ${body.IDItem}: harga kosong di ${srcId} dan di master item`;
          continue;
        }
        if ((body.TotalPrice ?? "") === "") Object.assign(body, applyLineMath(body, spec.detailFields));
        try {
          await api(`${spec.apiPath}/${encodeURIComponent(id)}/details`, { method: "POST", body });
          copied++;
        } catch (e: any) {
          failed++;
          reason = e.message;
        }
      }
      setNotice(`${copied}/${srcRows.length} baris disalin dari ${srcId}${failed ? ` (${failed} gagal${reason ? `: ${reason}` : ""})` : ""}.`);
      const d = await api(`${spec.apiPath}/${encodeURIComponent(id)}/details`);
      setDetails(d.rows || []);
      await reloadMoney();
    } catch (e: any) {
      setError(`Gagal menyalin baris dari ${srcId}: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  // ---- other fees ----
  async function addFee() {
    if (!feeValues.GlAccount || !(parseFloat(feeValues.Price) > 0)) {
      setError("Pilih akun GL dan isi nominal (> 0) untuk biaya lain.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`${spec.apiPath}/${encodeURIComponent(id)}/other-fees`, {
        method: "POST",
        body: {
          GlAccount: feeValues.GlAccount,
          Price: parseFloat(feeValues.Price),
          ...(spec.feeAnalytic && (feeValues.IDAnalyticAccount ?? "") !== ""
            ? { IDAnalyticAccount: feeValues.IDAnalyticAccount } : {}),
        },
      });
      setFeeValues({ GlAccount: "", Price: "", ...(spec.feeAnalytic ? { IDAnalyticAccount: "" } : {}) });
      setNotice("Biaya lain ditambahkan.");
      const f = await api(`${spec.apiPath}/${encodeURIComponent(id)}/other-fees`);
      setFees(f.rows || []);
      await reloadMoney();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function clearFees() {
    if (!(await confirmAction({ title: "Hapus Other Fees", message: "Hapus SEMUA biaya lain-lain invoice ini?", confirmLabel: "Hapus Semua", danger: true }))) return;
    try {
      await api(`${spec.apiPath}/${encodeURIComponent(id)}/other-fees`, { method: "DELETE" });
      setNotice("Other fees dihapus.");
      setFees([]);
      await reloadMoney();
    } catch (e: any) {
      setError(e.message);
    }
  }

  // ---- render ----
  if (blocked) {
    return (
      <div className={`${CARD} p-10 text-center text-slate-500`}>
        <ShieldX size={28} className="mx-auto mb-3 text-slate-300" />
        Anda tidak punya akses ke modul ini. Hubungi administrator untuk mendapatkan hak akses.
      </div>
    );
  }

  const listHref = spec.apiPath;
  const breadcrumb = (
    <div className="flex items-center gap-1.5 pt-1 text-xs text-slate-400">
      <Link href={listHref} className="text-brand-600 hover:underline">{spec.title}</Link>
      <ChevronRight size={12} />
      <span className="text-slate-500">Detail Invoice</span>
    </div>
  );

  if (loading && !header) {
    return <div className="py-16 text-center text-slate-400">Memuat invoice...</div>;
  }
  if (!header) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{spec.title}</h1>
            <p className="text-sm text-slate-500">Detail invoice tidak ditemukan</p>
          </div>
          {breadcrumb}
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error || `Invoice ${id} tidak ditemukan.`}</div>
        <Button variant="secondary" onClick={() => router.push(listHref)}>Kembali ke daftar</Button>
      </div>
    );
  }

  const statusPill = authorized
    ? <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">Posted</span>
    : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">Draft</span>;

  const payStatus = summary.pct >= 100 && summary.grand > 0
    ? { label: "Lunas", cls: "bg-emerald-100 text-emerald-700" }
    : summary.paid > 0
      ? { label: "Sebagian", cls: "bg-amber-100 text-amber-700" }
      : { label: "Belum Lunas", cls: "bg-amber-100 text-amber-700" };

  const refType = (values.ReferenceFormType ?? "").trim();
  // typeMap = discriminator -> apiPath sumber; kunci value/label picker diambil
  // dari dynamicFrom field referensi di spec (satu sumber kebenaran dgn form).
  const refPath = spec.chainSource.typeMap?.[refType];
  const refPicker = spec.headerFields.find((f) => f.key === spec.chainSource.refField)?.dynamicFrom?.map?.[refType];
  const moreFields = spec.headerFields.filter((f) => !MAIN_KEYS.has(f.key));
  const canChainCopy = editable && refType && refPath && (values[spec.chainSource.refField] ?? "") !== "";

  const payHref = `/payments?new=1&type=${spec.transactionType}`
    + `&partner=${encodeURIComponent(values.IDCustomerAndVendor ?? "")}`
    + `&invoice=${encodeURIComponent(id)}&amount=${summary.remaining}`;

  return (
    <div className="space-y-5">
      {/* kepala halaman */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{spec.title}</h1>
          <p className="text-sm text-slate-500">
            {kind === "sales" ? "Buat dan kelola faktur penjualan" : "Buat dan kelola faktur pembelian"}
          </p>
        </div>
        {breadcrumb}
      </div>

      {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-600">{error}</p>}
      {notice && <p className="rounded border border-green-200 bg-green-50 p-2 text-sm text-green-700">{notice}</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        {/* ================= kolom kiri ================= */}
        <div className="min-w-0 space-y-5">
          {/* informasi invoice */}
          <div className={CARD}>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Informasi Invoice</h2>
              {statusPill}
              {Number(header.status_aktif ?? 1) === 0 && <Badge tone="red">Nonaktif</Badge>}
              <div className="ml-auto flex flex-wrap gap-2">
                {editable && (
                  <Button size="sm" onClick={saveHeader} disabled={busy}>
                    {busy ? "Menyimpan..." : "Simpan"}
                  </Button>
                )}
                {effAuth && !authorized && (
                  <Button size="sm" variant="secondary" onClick={() => authorize(1)} disabled={busy}>
                    <BadgeCheck size={14} className="inline -mt-0.5 mr-1" /> Otorisasi
                  </Button>
                )}
                {effAuth && authorized && (
                  <Button size="sm" variant="secondary" onClick={() => authorize(0)} disabled={busy}>
                    <ShieldOff size={14} className="inline -mt-0.5 mr-1" /> Batal Otorisasi
                  </Button>
                )}
                {effWrite && !authorized && (
                  <Button size="sm" variant="danger" onClick={remove} disabled={busy}>
                    <Trash2 size={14} className="inline -mt-0.5 mr-1" /> Hapus
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 px-5 py-5 sm:grid-cols-2">
              <Field label="No. Invoice" required>
                <div className="relative">
                  <Input readOnly value={id} className="w-full bg-slate-50 pr-9 font-mono" />
                  <Lock size={14} className="absolute right-3 top-2.5 text-slate-400" />
                </div>
              </Field>
              <Field label="Tanggal Invoice" required>
                {editable
                  ? <DatePicker value={(values.TransactionInvoiceDate ?? "").slice(0, 10)} onChange={pickDate} className="w-full" />
                  : <RO>{fmtDate(values.TransactionInvoiceDate)}</RO>}
              </Field>

              <Field label={kind === "sales" ? "Customer" : "Vendor"} required>
                {editable ? (
                  <SearchSelect
                    fetchPath={kind === "sales" ? "/customers" : "/vendors"}
                    valueKey={kind === "sales" ? "id_customer" : "id_vendor"}
                    labelKey={kind === "sales" ? "nama_customer" : "nama_vendor"}
                    value={values.IDCustomerAndVendor ?? ""}
                    onChange={(v) => setV("IDCustomerAndVendor", v)}
                    initialLabel={partnerName}
                    placeholder={kind === "sales" ? "— cari customer —" : "— cari vendor —"}
                    className="w-full"
                  />
                ) : <RO>{partnerName || values.IDCustomerAndVendor || "-"}</RO>}
                {(values.IDCustomerAndVendor ?? "") !== "" && (
                  <p className="mt-1 font-mono text-xs text-slate-400">{values.IDCustomerAndVendor}</p>
                )}
              </Field>
              <Field label="Jatuh Tempo">
                {editable
                  ? <DatePicker value={(values.DueDate ?? "").slice(0, 10)} onChange={(v) => setV("DueDate", v)} className="w-full" />
                  : <RO>{fmtDate(values.DueDate)}</RO>}
              </Field>

              <Field label="Terms">
                {editable ? (
                  <SearchSelect
                    fetchPath="/setup/terms"
                    valueKey="id_terms"
                    labelKey="terms_name"
                    value={values.PaymentType ?? ""}
                    onChange={pickTerms}
                    initialLabel={header.payment_type_name}
                    placeholder="— pilih terms —"
                    className="w-full"
                  />
                ) : <RO>{header.payment_type_name || values.PaymentType || "-"}</RO>}
                {netDays > 0 && (
                  <p className="mt-1 text-xs text-slate-400">Pembayaran dalam {netDays} hari</p>
                )}
              </Field>
              <Field label={kind === "sales" ? "No. PO Pelanggan" : "No. Invoice Vendor"}>
                {editable
                  ? <Input value={values.POInvoiceNumber ?? ""} onChange={(e) => setV("POInvoiceNumber", e.target.value)} className="w-full" />
                  : <RO>{values.POInvoiceNumber || "-"}</RO>}
              </Field>

              <Field label="Tipe Referensi">
                {editable ? (
                  <Select value={refType} onChange={(e) => setV("ReferenceFormType", e.target.value)} className="w-full">
                    <option value="">— tanpa referensi —</option>
                    {Object.keys(spec.chainSource.typeMap ?? {}).map((k) => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </Select>
                ) : <RO>{refType || "-"}</RO>}
              </Field>
              <Field label="No. Referensi">
                {editable ? (
                  refPath && refPicker ? (
                    <SearchSelect
                      fetchPath={refPath}
                      valueKey={refPicker.value}
                      labelKey={refPicker.label}
                      value={values.IDReferenceForm ?? ""}
                      onChange={(v) => setV("IDReferenceForm", v)}
                      placeholder={`— pilih ${refType} —`}
                      className="w-full"
                    />
                  ) : (
                    <Input readOnly value="" placeholder="Pilih tipe referensi dulu" className="w-full bg-slate-50" />
                  )
                ) : <RO mono>{values.IDReferenceForm || "-"}</RO>}
              </Field>

              <Field label="Journal">
                {editable
                  ? <JournalSelect value={values.JournalCode ?? ""} onChange={(v) => setV("JournalCode", v)} emptyLabel="Default (mapping)" className="w-full" />
                  : <RO>{values.JournalCode || "Default (mapping)"}</RO>}
              </Field>
              <div className="hidden sm:block" />

              <Span2>
                <Field label="Alamat">
                  {editable ? (
                    <textarea
                      value={values.Address ?? ""}
                      onChange={(e) => setV("Address", e.target.value)}
                      rows={3}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                  ) : <RO><span className="whitespace-pre-line">{values.Address || "-"}</span></RO>}
                </Field>
              </Span2>
            </div>

            {/* field lanjutan (pengiriman, pajak, diskon, total otomatis, dll.) */}
            <div className="border-t border-slate-100 px-5 py-3">
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-brand-700"
              >
                <ChevronDown size={15} className={`transition-transform ${showMore ? "" : "-rotate-90"}`} />
                Informasi Lainnya ({moreFields.length} field)
              </button>
              {showMore && (
                <div className="mt-4">
                  {editable ? (
                    <DocForm fields={moreFields} values={values} setValues={setValues} row={header} />
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {moreFields.map((f) => {
                        const v = values[f.key];
                        return (
                          <Field key={f.key} label={f.label}>
                            <RO>{f.type === "checkbox" ? (Number(v ?? 0) === 1 ? "Ya" : "Tidak") : (v || "-")}</RO>
                          </Field>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* daftar item */}
          <div className={CARD}>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Daftar Item</h2>
              <span className="text-xs text-slate-400">({details.length} baris)</span>
              <div className="ml-auto flex flex-wrap gap-2">
                {canChainCopy && (
                  <Button size="sm" variant="secondary" onClick={copyFromSource} disabled={busy}>
                    <RefreshCw size={14} className="inline -mt-0.5 mr-1" /> Salin dari {refType}
                  </Button>
                )}
                {editable && (
                  <Button size="sm" variant="secondary" onClick={openAddLine}>
                    <Plus size={14} className="inline -mt-0.5 mr-1" /> Tambah Item
                  </Button>
                )}
              </div>
            </div>

            {/* tabel — desktop / tablet */}
            <div className="hidden overflow-x-auto px-5 pb-2 pt-2 md:block">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="w-8 py-2 pr-2 font-medium">#</th>
                    <th className="py-2 pr-2 font-medium">Item</th>
                    <th className="w-16 py-2 pr-2 text-right font-medium">Qty</th>
                    <th className="w-20 py-2 pr-2 font-medium">Satuan</th>
                    <th className="w-28 py-2 pr-2 text-right font-medium">Harga (Rp)</th>
                    <th className="w-20 py-2 pr-2 text-right font-medium">Diskon</th>
                    <th className="w-24 py-2 pr-2 text-right font-medium">PPN (Rp)</th>
                    <th className="w-28 py-2 pr-2 text-right font-medium">Subtotal (Rp)</th>
                    <th className="w-28 py-2 pr-2 text-right font-medium">Cost / HPP (Rp)</th>
                    {editable && <th className="w-16 py-2 font-medium">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {details.length === 0 && (
                    <tr><td colSpan={editable ? 10 : 9} className="py-8 text-center text-slate-400">Belum ada item. Klik "Tambah Item" untuk menambahkan.</td></tr>
                  )}
                  {details.map((d, i) => (
                    <tr key={d.id_item ?? i} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-2 text-slate-400">{i + 1}</td>
                      <td className="py-2.5 pr-2">
                        <span className="font-medium text-slate-700">{d.nama_item || d.id_item}</span>
                        <span className="block font-mono text-xs text-slate-400">{d.id_item}</span>
                        {kind === "purchase" && (d.nama_analytic_account || d.id_analytic_account) && (
                          <span className="block text-xs text-slate-400">Analytic: {d.nama_analytic_account || d.id_analytic_account}</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-2 text-right tabular-nums">{formatCell(d.quantity, "quantity")}</td>
                      <td className="py-2.5 pr-2 text-slate-600">{d.nama_unit || d.unit || "-"}</td>
                      <td className="py-2.5 pr-2 text-right tabular-nums">{rp(num(d.price))}</td>
                      <td className="py-2.5 pr-2 text-right tabular-nums text-slate-500">
                        {num(d.discount_percent) > 0 ? `${rp(num(d.discount_percent))}%` : num(d.discount_decimal) > 0 ? rp(num(d.discount_decimal)) : "-"}
                      </td>
                      <td className="py-2.5 pr-2 text-right tabular-nums text-slate-500">{num(d.total_vat) > 0 ? rp(num(d.total_vat)) : "-"}</td>
                      <td className="py-2.5 pr-2 text-right font-medium tabular-nums">{rp(num(d.total_price))}</td>
                      <td className="py-2.5 pr-2 text-right tabular-nums text-slate-500">{num(d.item_cost) > 0 ? rp(num(d.item_cost)) : "-"}</td>
                      {editable && (
                        <td className="py-2.5">
                          <span className="flex items-center gap-2">
                            <button type="button" title="Edit baris" onClick={() => openEditLine(d)} className="text-slate-400 hover:text-brand-700"><Pencil size={14} /></button>
                            <button type="button" title="Hapus baris" onClick={() => deleteLine(d)} className="text-slate-400 hover:text-red-600"><Trash2 size={14} /></button>
                          </span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                {details.length > 0 && (
                  <tfoot>
                    <tr className="bg-brand-50 font-semibold text-slate-800">
                      <td colSpan={6} className="py-2.5 pl-2">Total</td>
                      <td className="py-2.5 pr-2 text-right tabular-nums">{rp(summary.vat)}</td>
                      <td className="py-2.5 pr-2 text-right tabular-nums">{rp(summary.lines)}</td>
                      <td className="py-2.5 pr-2 text-right tabular-nums">{rp(summary.hpp)}</td>
                      {editable && <td />}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {/* kartu baris — mobile */}
            <div className="space-y-3 px-5 pb-2 pt-3 md:hidden">
              {details.length === 0 && (
                <p className="py-6 text-center text-sm text-slate-400">Belum ada item. Tap "Tambah Item" untuk menambahkan.</p>
              )}
              {details.map((d, i) => (
                <div key={d.id_item ?? i} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-700">{i + 1}. {d.nama_item || d.id_item}</p>
                      <p className="font-mono text-xs text-slate-400">{d.id_item}</p>
                    </div>
                    {editable && (
                      <span className="flex shrink-0 items-center gap-2.5">
                        <button type="button" title="Edit baris" onClick={() => openEditLine(d)} className="text-slate-400 hover:text-brand-700"><Pencil size={16} /></button>
                        <button type="button" title="Hapus baris" onClick={() => deleteLine(d)} className="text-slate-400 hover:text-red-600"><Trash2 size={16} /></button>
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex items-end justify-between gap-2 text-sm">
                    <span className="text-slate-500">
                      {formatCell(d.quantity, "quantity")} {d.nama_unit || d.unit || ""} × Rp {rp(num(d.price))}
                      {num(d.discount_percent) > 0 && <span className="block text-xs">Diskon {rp(num(d.discount_percent))}%</span>}
                      {num(d.total_vat) > 0 && <span className="block text-xs">PPN Rp {rp(num(d.total_vat))}</span>}
                      {num(d.item_cost) > 0 && <span className="block text-xs">HPP Rp {rp(num(d.item_cost))}</span>}
                    </span>
                    <span className="font-semibold tabular-nums text-slate-800">Rp {rp(num(d.total_price))}</span>
                  </div>
                </div>
              ))}
              {details.length > 0 && (
                <div className="flex items-center justify-between rounded-lg bg-brand-50 px-3 py-2.5 text-sm font-semibold text-slate-800">
                  <span>Total ({details.length} item)</span>
                  <span className="tabular-nums">Rp {rp(summary.lines)}</span>
                </div>
              )}
            </div>

            {/* catatan */}
            <div className="border-t border-slate-100 px-5 py-4">
              <Field label="Catatan">
                {editable ? (
                  <textarea
                    value={values.Deskripsi ?? ""}
                    onChange={(e) => setV("Deskripsi", e.target.value.slice(0, 300))}
                    rows={2}
                    maxLength={300}
                    placeholder="mis. Terima kasih atas kepercayaan Anda."
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                  />
                ) : <RO><span className="whitespace-pre-line">{values.Deskripsi || "-"}</span></RO>}
              </Field>
              {editable && <p className="mt-1 text-xs text-slate-400">Catatan tersimpan bersama header lewat tombol Simpan di atas.</p>}
            </div>
          </div>

          {/* other fees */}
          {spec.otherFees && (
            <div className={CARD}>
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-4">
                <h2 className="font-semibold text-slate-800">Biaya Lain / Other Fees</h2>
                <span className="text-xs text-slate-400">({fees.length} baris)</span>
                {editable && fees.length > 0 && (
                  <Button size="sm" variant="secondary" className="ml-auto" onClick={clearFees}>Hapus Semua</Button>
                )}
              </div>
              <div className="overflow-x-auto px-5 py-3">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                      <th className="py-2 pr-2 font-medium">Akun GL</th>
                      <th className="py-2 pr-2 font-medium">Nama Akun</th>
                      {spec.feeAnalytic && <th className="py-2 pr-2 font-medium">Analytic</th>}
                      <th className="py-2 text-right font-medium">Nominal (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fees.length === 0 && (
                      <tr><td colSpan={spec.feeAnalytic ? 4 : 3} className="py-5 text-center text-slate-400">Tidak ada biaya lain.</td></tr>
                    )}
                    {fees.map((f, i) => (
                      <tr key={i} className="border-b border-slate-100 last:border-0">
                        <td className="py-2 pr-2 font-mono">{formatCell(f.gl_account)}</td>
                        <td className="py-2 pr-2">{formatCell(f.gl_account_name)}</td>
                        {spec.feeAnalytic && <td className="py-2 pr-2">{formatCell(f.nama_analytic_account || f.id_analytic_account)}</td>}
                        <td className="py-2 text-right font-medium tabular-nums">{rp(num(f.price))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {editable && (
                <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 px-5 py-4">
                  <Field label="Akun GL">
                    <SearchSelect
                      fetchPath="/setup/gl-accounts"
                      valueKey="account_no"
                      labelKey="account_name"
                      filter={noHeaderAcct}
                      placeholder="— pilih akun —"
                      value={feeValues.GlAccount}
                      onChange={(v) => setFeeValues((p) => ({ ...p, GlAccount: v }))}
                      className="min-w-56"
                    />
                  </Field>
                  <Field label="Nominal">
                    <Input
                      type="number" min="0" value={feeValues.Price}
                      onChange={(e) => setFeeValues((p) => ({ ...p, Price: e.target.value }))}
                      className="w-36 text-right"
                    />
                  </Field>
                  {spec.feeAnalytic && (
                    <Field label="Analytic Account">
                      <SearchSelect
                        fetchPath={spec.feeAnalytic.path}
                        valueKey={spec.feeAnalytic.valueKey}
                        labelKey={spec.feeAnalytic.labelKey}
                        placeholder="— analytic (opsional) —"
                        value={feeValues.IDAnalyticAccount ?? ""}
                        onChange={(v) => setFeeValues((p) => ({ ...p, IDAnalyticAccount: v }))}
                        className="min-w-48"
                      />
                    </Field>
                  )}
                  <Button onClick={addFee} disabled={busy}>
                    <Plus size={14} className="inline -mt-0.5 mr-1" /> Tambah Biaya
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ================= kolom kanan ================= */}
        <div className="min-w-0 space-y-5 lg:sticky lg:top-20">
          {/* ringkasan invoice */}
          <div className={CARD}>
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Ringkasan Invoice</h2>
            </div>
            <div className="space-y-2.5 px-5 py-4 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Subtotal</span>
                <span className="tabular-nums text-slate-700">Rp {rp(summary.lines)}</span>
              </div>
              {summary.feeSum > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Biaya Lain</span>
                  <span className="tabular-nums text-slate-700">Rp {rp(summary.feeSum)}</span>
                </div>
              )}
              {summary.disc > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Diskon{num(values.DiscountPercent) > 0 ? ` (${rp(num(values.DiscountPercent))}%)` : ""}</span>
                  <span className="tabular-nums text-red-600">− Rp {rp(summary.disc)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">PPN{num(values.Vat) > 0 ? ` ${rp(num(values.Vat))}%` : ""}{summary.inclusive ? " (ditagihkan)" : summary.vat > 0 ? " (tidak ditagihkan)" : ""}</span>
                <span className="tabular-nums text-slate-700">Rp {rp(summary.vat)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md bg-brand-50 px-3 py-2.5">
                <span className="font-semibold text-slate-800">Total Invoice</span>
                <span className="text-base font-bold tabular-nums text-slate-900">Rp {rp(summary.grand)}</span>
              </div>
              {kind === "sales" && summary.hpp > 0 && (
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-slate-400">HPP (Σ item cost)</span>
                  <span className="tabular-nums text-slate-500">Rp {rp(summary.hpp)}</span>
                </div>
              )}
              <div className="border-t border-slate-100 pt-3">
                <div className="flex justify-between gap-3">
                  <span className="font-medium text-slate-700">{kind === "sales" ? "Piutang Terbentuk" : "Hutang Terbentuk"}</span>
                  <span className="font-semibold tabular-nums text-slate-800">Rp {rp(summary.grand)}</span>
                </div>
                <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-400">
                  <Info size={13} className="mt-0.5 shrink-0" />
                  {authorized
                    ? (kind === "sales" ? "Sudah menambah piutang usaha (jurnal posted)." : "Sudah menambah hutang usaha (jurnal posted).")
                    : (kind === "sales" ? "Akan menambah piutang usaha saat diotorisasi." : "Akan menambah hutang usaha saat diotorisasi.")}
                </p>
              </div>
            </div>
          </div>

          {/* status pembayaran */}
          <div className={CARD}>
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Status Pembayaran</h2>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${payStatus.cls}`}>{payStatus.label}</span>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm">
              <div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${summary.pct >= 100 ? "bg-emerald-500" : "bg-brand-500"}`}
                    style={{ width: `${summary.pct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between gap-2 text-xs text-slate-500">
                  <span className="tabular-nums">Rp {rp(summary.paid)} / Rp {rp(summary.grand)}</span>
                  <span className="tabular-nums">{summary.pct}%</span>
                </div>
              </div>

              {payments.length === 0 ? (
                <p className="flex items-start gap-2 rounded-md border border-brand-100 bg-brand-50 p-3 text-xs text-slate-600">
                  <Info size={14} className="mt-0.5 shrink-0 text-brand-500" />
                  Belum ada pembayaran untuk invoice ini.
                </p>
              ) : (
                <div className="space-y-2">
                  {payments.map((p) => (
                    <Link
                      key={p.id_advance_payment}
                      href="/payments"
                      className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 hover:border-brand-300 hover:bg-brand-50"
                      title="Buka halaman Pembayaran"
                    >
                      <span className="min-w-0">
                        <span className="block font-mono text-xs font-medium text-slate-700">{p.id_advance_payment}</span>
                        <span className="block text-xs text-slate-400">
                          {fmtDate(p.advance_payment_date)} · {p.payment_type || "-"}
                          {Number(p.status_otorisasi) !== 1 && " · draft"}
                        </span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums text-slate-700">Rp {rp(num(p.amount))}</span>
                    </Link>
                  ))}
                </div>
              )}

              {authorized && summary.remaining > 0 ? (
                <Link
                  href={payHref}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-brand-300 bg-white px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50"
                >
                  <Plus size={15} /> Catat Pembayaran
                </Link>
              ) : !authorized ? (
                <p className="text-xs text-slate-400">Otorisasi invoice dulu untuk mencatat pembayaran.</p>
              ) : (
                <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                  <BadgeCheck size={14} /> Invoice lunas — tidak ada sisa tagihan.
                </p>
              )}
            </div>
          </div>

          {/* jurnal terkait */}
          <div className={CARD}>
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Jurnal Terkait</h2>
              {journals.length > 0 && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">Posted</span>
              )}
            </div>
            <div className="space-y-3 px-5 py-4 text-sm">
              {journals.length === 0 ? (
                <p className="flex items-start gap-2 text-xs text-slate-400">
                  <Info size={14} className="mt-0.5 shrink-0" />
                  Jurnal GL ({spec.journalKode}) otomatis diposting saat invoice diotorisasi.
                </p>
              ) : (
                journals.map((j) => (
                  <div key={j.pkg} className="space-y-2">
                    <div className="grid grid-cols-[80px_1fr] gap-x-3 gap-y-1.5">
                      <span className="text-slate-500">No. Jurnal</span>
                      <Link href={`/journal/${encodeURIComponent(j.pkg)}`} className="font-mono font-medium text-brand-600 hover:underline">{j.pkg}</Link>
                      <span className="text-slate-500">Tanggal</span>
                      <span className="text-slate-700">{fmtDate(j.tanggal)}</span>
                      <span className="text-slate-500">Nilai</span>
                      <span className="tabular-nums text-slate-700">Rp {rp(j.debit)}</span>
                      {j.ket && (
                        <>
                          <span className="text-slate-500">Deskripsi</span>
                          <span className="text-slate-700">{j.ket}</span>
                        </>
                      )}
                    </div>
                    <Link
                      href={`/journal/${encodeURIComponent(j.pkg)}`}
                      className="flex w-full items-center justify-center gap-1.5 rounded-md border border-brand-300 bg-white px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50"
                    >
                      <FileText size={15} /> Lihat Jurnal
                    </Link>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* info audit ringkas */}
          <div className={`${CARD} px-5 py-4 text-xs text-slate-500`}>
            <div className="flex items-center gap-1.5 font-medium text-slate-600"><Wallet size={13} /> Riwayat Dokumen</div>
            <div className="mt-2 space-y-1">
              <p>Dibuat: {formatCell(header.create_date)} oleh {header.create_user || "-"}</p>
              {header.update_date && <p>Diubah: {formatCell(header.update_date)} oleh {header.update_user || "-"}</p>}
              {authorized && <p>Otorisasi: {formatCell(header.otorisasi_date)} oleh {header.otorisasi_user || "-"}</p>}
            </div>
          </div>
        </div>
      </div>

      {/* dialog editor baris item */}
      <Dialog
        open={lineOpen}
        onClose={() => setLineOpen(false)}
        title={editItem ? `Edit Item — ${editItem}` : "Tambah Item"}
        wide
      >
        <DocForm
          fields={editItem ? spec.detailFields.map((f) => (f.key === "IDItem" ? { ...f, auto: true } : f)) : spec.detailFields}
          values={lineValues}
          setValues={setLineAuto}
        />
        {error && <p className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-600">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setLineOpen(false)}>Batal</Button>
          <Button onClick={saveLine} disabled={busy}>{busy ? "Menyimpan..." : editItem ? "Simpan Perubahan" : "Tambah Item"}</Button>
        </div>
      </Dialog>
    </div>
  );
}
