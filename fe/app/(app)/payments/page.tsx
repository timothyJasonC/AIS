"use client";

// Pembayaran (be/app/routers/payments.py). Satu halaman untuk dua alur:
// tab Penjualan = penerimaan kas dari pelanggan (transaction_type=1),
// tab Pembelian = pembayaran ke pemasok (transaction_type=2).
// Baris editor = alokasi ke faktur ber-otorisasi yang masih punya sisa
// (picker /payments/open-invoices — label BE sudah "INV... · sisa <rp>").
// Otorisasi memposting jurnal JPAY (kas/bank vs 1103 Piutang / 2101 Hutang)
// dan menaikkan total_paid faktur; pembatalan otorisasi membatalkan kaki GL
// dan mengurangi kembali total_paid.

import { BadgeCheck, Pencil, Plus, RefreshCw, Search, ShieldOff, Trash2, X } from "lucide-react";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { ListPagination } from "@/components/crud";
import { SearchSelect } from "@/components/search_select";
import { JournalSelect } from "@/components/journal";
import { Button, DatePicker, Dialog, Field, Input, Select, StatusBadges, formatCell } from "@/components/ui";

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
    placeholder="— akun kas —"
    {...props}
  />
);

const partnerSource = (tt: number) =>
  tt === 1
    ? { path: "/customers", value: "id_customer", label: "nama_customer" }
    : { path: "/vendors", value: "id_vendor", label: "nama_vendor" };

// ------------------------------------------------------------------ editor

type PayLine = { id_transaction_invoice: string; amount: string };
const emptyPayLine = (): PayLine => ({ id_transaction_invoice: "", amount: "" });

// prefill dari tombol "Catat Pembayaran" di halaman detail invoice
// (/payments?new=1&type=&partner=&invoice=&amount=) — hanya untuk create.
type PaymentPrefill = { partner?: string; invoice?: string; amount?: string };

function PaymentEditor({
  tt,
  editing,
  prefill,
  onClose,
  onSaved,
}: {
  tt: number;
  editing: any; // GET /payments/{id} result {header, lines} — null for create
  prefill?: PaymentPrefill | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const isEdit = !!editing;
  const src = partnerSource(tt);
  const initMetode =
    String(editing?.header?.payment_type ?? "").toUpperCase().includes("BANK") ||
    String(editing?.header?.cash_account ?? "") === "1102"
      ? "BANK"
      : "TUNAI";
  const [partner, setPartner] = useState(String(editing?.header?.id_customer_and_vendor ?? prefill?.partner ?? ""));
  const [tanggal, setTanggal] = useState(String(editing?.header?.advance_payment_date ?? iso(new Date())).slice(0, 10));
  const [due, setDue] = useState(String(editing?.header?.due_date ?? "").slice(0, 10));
  const [po, setPo] = useState(String(editing?.header?.po_number ?? ""));
  const [desc, setDesc] = useState(String(editing?.header?.deskripsi ?? (prefill?.invoice ? `Pembayaran invoice ${prefill.invoice}` : "")));
  const [metode, setMetode] = useState(initMetode);
  const [cash, setCash] = useState(String(editing?.header?.cash_account ?? (initMetode === "BANK" ? "1102" : "1101")));
  // jurnal Odoo-style (2026-12-02): kosong = mapping default kode JPAY
  const [journal, setJournal] = useState(String(editing?.header?.journal_code ?? ""));
  const [lines, setLines] = useState<PayLine[]>(
    editing?.lines?.length
      ? editing.lines.map((l: any) => ({
          id_transaction_invoice: String(l.id_transaction_invoice ?? ""),
          amount: l.amount == null ? "" : String(l.amount),
        }))
      : prefill?.invoice
        ? [{ id_transaction_invoice: prefill.invoice, amount: prefill.amount ?? "" }]
        : [emptyPayLine()]
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const total = lines.reduce((s, l) => s + (parseFloat(l.amount) || 0), 0);

  const setMetodeBoth = (m: string) => {
    setMetode(m);
    setCash(m === "BANK" ? "1102" : "1101"); // metode menentukan GL kas default
  };

  const submit = async () => {
    setError("");
    if (!partner) return setError("Pilih partner dulu.");
    if (!tanggal) return setError("Tanggal pembayaran wajib diisi.");
    const clean = lines.filter((l) => l.id_transaction_invoice || l.amount);
    if (!clean.length) return setError("Isi minimal satu baris alokasi faktur.");
    for (let i = 0; i < clean.length; i++) {
      const l = clean[i];
      if (!l.id_transaction_invoice) return setError(`Baris ${i + 1}: faktur wajib dipilih.`);
      if (!(parseFloat(l.amount) > 0)) return setError(`Baris ${i + 1}: jumlah harus > 0.`);
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        transaction_type: tt,
        advance_payment_date: tanggal,
        due_date: due,
        po_number: po,
        id_customer_and_vendor: partner,
        payment_type: metode,
        cash_account: cash,
        journal,
        deskripsi: desc,
        lines: clean.map((l) => ({ id_transaction_invoice: l.id_transaction_invoice, amount: parseFloat(l.amount) })),
      };
      let msg: string;
      if (isEdit) {
        body.id_advance_payment = editing.header.id_advance_payment;
        await api("/payments", { method: "PUT", body });
        msg = `Perubahan pembayaran ${editing.header.id_advance_payment} tersimpan.`;
      } else {
        const res = await api("/payments", { method: "POST", body });
        msg = `Tersimpan dengan kode ${res.id_register ?? "(otomatis)"}.`;
      }
      onSaved(msg);
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={isEdit ? `Edit Pembayaran ${editing.header.id_advance_payment}` : "Tambah Pembayaran"} wide>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={tt === 1 ? "Pelanggan" : "Pemasok"} required>
          <SearchSelect
            fetchPath={src.path}
            valueKey={src.value}
            labelKey={src.label}
            value={partner}
            onChange={setPartner}
            initialLabel={editing?.header?.partner_name}
            placeholder={tt === 1 ? "— cari pelanggan —" : "— cari pemasok —"}
            className="min-w-56 flex-1"
          />
        </Field>
        <Field label="Tanggal" required>
          <DatePicker value={tanggal} onChange={setTanggal} className="min-w-36" />
        </Field>
        <Field label="Jatuh Tempo">
          <DatePicker value={due} onChange={setDue} className="min-w-36" />
        </Field>
      </div>

      <div className="flex flex-wrap items-end gap-3 mt-3">
        <Field label="Metode">
          <Select value={metode} onChange={(e) => setMetodeBoth(e.target.value)} className="min-w-32">
            <option value="TUNAI">TUNAI</option>
            <option value="BANK">TRANSFER / BANK</option>
          </Select>
        </Field>
        <Field label="Akun Kas / Bank" required>
          <AccountSelect value={cash} onChange={setCash} className="min-w-48" />
        </Field>
        <Field label="Journal">
          <JournalSelect value={journal} onChange={setJournal} emptyLabel="Default (mapping)" className="min-w-48" />
        </Field>
        <Field label="No. PO / Referensi">
          <Input value={po} onChange={(e) => setPo(e.target.value)} placeholder="opsional" className="min-w-40" />
        </Field>
        <Field label="Deskripsi">
          <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="opsional" className="min-w-48 flex-1" />
        </Field>
      </div>

      <table className="w-full text-sm mt-4">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-2">Faktur (sisa terlihat di pilihan)</th>
            <th className="py-2 pr-2 w-40">Jumlah Bayar</th>
            <th className="py-2 w-8" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-1.5 pr-2">
                <SearchSelect
                  fetchPath="/payments/open-invoices"
                  valueKey="id_transaction_invoice"
                  labelKey="label"
                  extraQuery={{ type: String(tt) }}
                  value={l.id_transaction_invoice}
                  onChange={(v) => setLines((p) => p.map((x, j) => (j === i ? { ...x, id_transaction_invoice: v } : x)))}
                  placeholder="— pilih faktur —"
                  className="w-full"
                />
              </td>
              <td className="py-1.5 pr-2">
                <Input
                  type="number" min="0" value={l.amount}
                  onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                  className="text-right"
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
        <Button variant="secondary" size="sm" onClick={() => setLines((p) => [...p, emptyPayLine()])}>
          <Plus size={14} className="inline -mt-0.5 mr-1" /> Tambah Baris
        </Button>
        <div className="text-sm text-slate-600">
          Total pembayaran: <b className="text-slate-800">Rp {rp(total)}</b> · metode {metode} via{" "}
          <span className="font-mono">{cash}</span>
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}

      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Batal</Button>
        <Button onClick={submit} disabled={busy}>{busy ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Simpan Pembayaran"}</Button>
      </div>
    </Dialog>
  );
}
// ------------------------------------------------------------- detail modal

function PaymentDetail({
  pid,
  tt,
  onClose,
}: {
  pid: string | null;
  tt: number;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!pid) {
      setDetail(null);
      setError("");
      return;
    }
    let cancelled = false;
    setDetail(null);
    setError("");
    (async () => {
      try {
        const d = await api(`/payments/${encodeURIComponent(pid)}`, { query: { type: tt } });
        if (!cancelled) setDetail(d);
      } catch (e: any) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pid, tt]);

  const h = detail?.header;
  return (
    <Dialog open={pid !== null} onClose={onClose} title="Detail Pembayaran" wide>
      {!detail && !error && <p className="text-sm text-slate-400">Memuat...</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {h && (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm mb-4">
            <div className="flex gap-2"><span className="text-slate-500 w-32">No. Pembayaran</span><b className="font-mono">{formatCell(h.id_advance_payment)}</b></div>
            <div className="flex gap-2 items-center"><span className="text-slate-500 w-32">Status</span><StatusBadges row={h} /></div>
            <div className="flex gap-2"><span className="text-slate-500 w-32">Tanggal</span><span>{formatCell(h.advance_payment_date)}</span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-32">Jatuh Tempo</span><span>{formatCell(h.due_date)}</span></div>
            <div className="flex gap-2 col-span-2"><span className="text-slate-500 w-32">Partner</span>
              <span>{formatCell(h.partner_name)} <span className="font-mono text-slate-400">({formatCell(h.id_customer_and_vendor)})</span></span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-32">Metode</span><span>{formatCell(h.payment_type) || "-"}</span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-32">Akun Kas</span><span className="font-mono">{formatCell(h.cash_account) || "-"}</span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-32">No. PO</span><span>{formatCell(h.po_number) || "-"}</span></div>
            <div className="flex gap-2"><span className="text-slate-500 w-32">Total</span><b>Rp {rp(Number(h.grand_total) || 0)}</b></div>
            <div className="flex gap-2 col-span-2"><span className="text-slate-500 w-32">Deskripsi</span><span>{formatCell(h.deskripsi) || "-"}</span></div>
          </div>

          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-2">Faktur</th>
                <th className="py-2 pr-2">Tgl Faktur</th>
                <th className="py-2 pr-2 text-right">Nilai Faktur</th>
                <th className="py-2 text-right">Dibayar Dokumen Ini</th>
              </tr>
            </thead>
            <tbody>
              {(detail.lines || []).map((l: any, i: number) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-2 pr-2 font-mono">{formatCell(l.id_transaction_invoice)}</td>
                  <td className="py-2 pr-2">{formatCell(l.invoice_date)}</td>
                  <td className="py-2 pr-2 text-right">{rp(Number(l.invoice_grand_total) || 0)}</td>
                  <td className="py-2 text-right font-medium">{rp(Number(l.amount) || 0)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 font-semibold text-slate-700">
                <td colSpan={3} className="py-2.5">Total alokasi</td>
                <td className="py-2.5 text-right">{rp(Number(detail.header.allocated_total) || 0)}</td>
              </tr>
            </tfoot>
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

function PaymentsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { level } = useModuleLevel("/payments"); // modul "journal"
  const effWrite = level >= 2;
  const effAuth = level >= 3;
  const [tab, setTab] = useState(1); // 1 penjualan (customer) / 2 pembelian (vendor)
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<any>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null); // {header, lines} saat edit; null saat tambah
  const [prefill, setPrefill] = useState<PaymentPrefill | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  // Deep-link "Catat Pembayaran" dari halaman detail invoice:
  // /payments?new=1&type=1&partner=CUS01&invoice=SI001&amount=12345 —
  // buka editor create dengan partner + baris alokasi terisi, lalu bersihkan
  // query supaya refresh tidak membuka dialog lagi.
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    const t = Number(searchParams.get("type") ?? 1) === 2 ? 2 : 1;
    setTab(t);
    setPage(1);
    setEditing(null);
    setPrefill({
      partner: searchParams.get("partner") ?? "",
      invoice: searchParams.get("invoice") ?? "",
      amount: searchParams.get("amount") ?? "",
    });
    setEditorOpen(true);
    router.replace("/payments");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api("/payments", {
        query: { field2: "All", type: tab, q1: q, page, page_size: pageSize },
      });
      setData(d);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [tab, q, page, pageSize]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setPrefill(null);
    setEditorOpen(true);
  };

  const openEdit = async (row: any) => {
    try {
      const d = await api(`/payments/${encodeURIComponent(row.id_advance_payment)}`, { query: { type: tab } });
      if (Number(d.header?.status_otorisasi ?? 0) === 1) {
        setError("Pembayaran sudah diotorisasi — batalkan otorisasi dulu sebelum edit.");
        return;
      }
      setEditing(d);
      setPrefill(null);
      setEditorOpen(true);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const authorize = async (row: any, status: number) => {
    const yes = await confirmAction(
      status === 1
        ? {
            title: "Otorisasi Pembayaran",
            message: `Otorisasi pembayaran ${row.id_advance_payment}?\nJurnal kas (JPAY) akan diposting dan total_paid faktur terkait dinaikkan.`,
            confirmLabel: "Otorisasi",
          }
        : {
            title: "Batal Otorisasi",
            message: `Batalkan otorisasi pembayaran ${row.id_advance_payment}?\nKaki jurnal JPAY dibatalkan dan total_paid faktur dikurangi kembali.`,
            confirmLabel: "Batal Otorisasi",
            danger: true,
          }
    );
    if (!yes) return;
    try {
      await api(`/payments/${encodeURIComponent(row.id_advance_payment)}/authorize`, {
        method: "POST",
        body: { status, transaction_type: tab },
      });
      setNotice(status === 1 ? "Terautorisasi — jurnal pembayaran diposting." : "Otorisasi dibatalkan — jurnal pembayaran divoid.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const remove = async (row: any) => {
    if (!(await confirmAction({ title: "Hapus Pembayaran", message: `Hapus pembayaran ${row.id_advance_payment}?`, confirmLabel: "Hapus", danger: true }))) return;
    try {
      await api(`/payments/${encodeURIComponent(row.id_advance_payment)}`, {
        method: "DELETE",
        query: { type: tab },
      });
      setNotice("Terhapus.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const colSpan = 7;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Pembayaran</h1>
          <p className="text-sm text-slate-500">
            Penerimaan pelanggan & pembayaran pemasok dialokasikan ke faktur. Otorisasi memposting
            jurnal kas (JPAY) dan melunasi faktur terkait; batalkan otorisasi untuk mengoreksi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={tab === 1 ? "primary" : "secondary"} onClick={() => { setTab(1); setPage(1); }}>
            Penjualan (Penerimaan)
          </Button>
          <Button variant={tab === 2 ? "primary" : "secondary"} onClick={() => { setTab(2); setPage(1); }}>
            Pembelian (Pembayaran)
          </Button>
          {effWrite && (
            <Button onClick={openCreate}>
              <Plus size={15} className="inline -mt-0.5 mr-1" /> Tambah
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <Field label="Cari">
          <Input
            value={q}
            onChange={(e) => { setPage(1); setQ(e.target.value); }}
            onKeyDown={(e) => e.key === "Enter" && load()}
            placeholder="no. pembayaran / PO / deskripsi"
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
      {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

      <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">No. Pembayaran</th>
              <th className="px-3 py-2.5 font-medium whitespace-nowrap">Tanggal</th>
              <th className="px-3 py-2.5 font-medium">Partner</th>
              <th className="px-3 py-2.5 font-medium">Metode</th>
              <th className="px-3 py-2.5 font-medium text-right">Total</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 && !loading && (
              <tr>
                <td colSpan={colSpan} className="px-3 py-8 text-center text-slate-400">
                  Belum ada pembayaran. Klik "Tambah" untuk membuat.
                </td>
              </tr>
            )}
            {data.rows.map((r: any, i: number) => {
              const unauth = Number(r.status_otorisasi ?? 0) === 0;
              return (
                <tr
                  key={`${r.id_advance_payment}-${i}`}
                  onClick={() => setDetailId(r.id_advance_payment)}
                  className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                  title="Lihat detail pembayaran"
                >
                  <td className="px-3 py-2 font-mono whitespace-nowrap">
                    {formatCell(r.id_advance_payment)}
                    <div className="text-xs text-slate-400">{r.line_count} faktur</div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatCell(r.advance_payment_date)}</td>
                  <td className="px-3 py-2">
                    {formatCell(r.partner_name)}
                    <div className="text-xs text-slate-400 font-mono">{formatCell(r.id_customer_and_vendor)}</div>
                  </td>
                  <td className="px-3 py-2">
                    {formatCell(r.payment_type) || "-"}
                    {r.id_reference_form && <div className="text-xs text-slate-400 font-mono">GL {formatCell(r.id_reference_form)}</div>}
                  </td>
                  <td className="px-3 py-2 text-right font-medium">{rp(Number(r.grand_total) || 0)}</td>
                  <td className="px-3 py-2"><StatusBadges row={r} /></td>
                  <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                    {effAuth && unauth && (
                      <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); authorize(r, 1); }}>
                        <BadgeCheck size={13} className="inline -mt-0.5 mr-1" /> Otorisasi
                      </Button>
                    )}
                    {effAuth && !unauth && (
                      <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); authorize(r, 0); }}>
                        <ShieldOff size={13} className="inline -mt-0.5 mr-1" /> Unauthorize
                      </Button>
                    )}
                    {effWrite && unauth && (
                      <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); openEdit(r); }}>
                        <Pencil size={13} className="inline -mt-0.5" />
                      </Button>
                    )}
                    {effWrite && unauth && (
                      <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); remove(r); }}>
                        <Trash2 size={13} className="inline -mt-0.5 text-red-500" />
                      </Button>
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

      {editorOpen && (
        <PaymentEditor
          key={`${tab}-${editing?.header?.id_advance_payment ?? "new"}-${prefill?.invoice ?? ""}`}
          tt={tab}
          editing={editing}
          prefill={prefill}
          onClose={() => setEditorOpen(false)}
          onSaved={(m) => { setNotice(m); load(); }}
        />
      )}
      <PaymentDetail pid={detailId} tt={tab} onClose={() => setDetailId(null)} />
    </div>
  );
}

// useSearchParams wajib dibungkus Suspense (prerender Next app router).
export default function PaymentsPage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-slate-400">Memuat pembayaran...</div>}>
      <PaymentsInner />
    </Suspense>
  );
}
