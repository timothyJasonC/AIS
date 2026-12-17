"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Filter,
  Pencil, Plus, Search,
} from "lucide-react";
import { api } from "@/lib/api";
import { levelOf, loadAccess, type AccessInfo } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { IoButtons } from "@/components/io";
import { Button, Dialog, Field, Input, Select, formatIDR } from "@/components/ui";

// Chart of Accounts ala referensi AIS Web (4.1.3): filter bar (cari + tipe +
// kategori + status + Filter + Export + Tambah Akun), daftar akun sortable
// dengan badge tipe & pill status + paging, dan panel Detail Akun (saldo
// sisi normal per hari ini + riwayat create/update). Data satu fetch dari
// GET /setup/coa (saldo = rollup GL seperti Neraca); filter/sort/paging di FE.

interface CoaRow {
  account_no: string;
  reg_no: number;
  account_name: string;
  account_class: string;
  parent: string;
  parent_name: string;
  header_status: number;
  normal_balance: string;
  account_flag: string;
  gl_value: string;
  deskripsi: string;
  status_aktif: number;
  level: number;
  saldo: number;
  create_date: string | null;
  create_user: string;
  update_date: string | null;
  update_user: string;
}

const CLASS_META: Record<string, { label: string; badge: string; tint: string }> = {
  1: { label: "Aset", badge: "bg-blue-50 text-blue-700", tint: "bg-blue-50 text-blue-600" },
  2: { label: "Liabilitas", badge: "bg-red-50 text-red-600", tint: "bg-red-50 text-red-500" },
  3: { label: "Ekuitas", badge: "bg-purple-50 text-purple-700", tint: "bg-purple-50 text-purple-600" },
  4: { label: "Pendapatan", badge: "bg-emerald-50 text-emerald-700", tint: "bg-emerald-50 text-emerald-600" },
  5: { label: "HPP", badge: "bg-amber-50 text-amber-700", tint: "bg-amber-50 text-amber-600" },
  6: { label: "Beban", badge: "bg-orange-50 text-orange-700", tint: "bg-orange-50 text-orange-600" },
};

const CARD = "bg-white rounded-lg border border-slate-200 shadow-sm";

type SortKey = "account_no" | "account_name" | "account_class" | "parent_name" | "normal_balance" | "status_aktif";
type Filters = { q: string; cls: string; cat: string; status: string };
const EMPTY_FILTERS: Filters = { q: "", cls: "", cat: "", status: "" };

function fmtDate(iso: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function ClassBadge({ cls }: { cls: string }) {
  const meta = CLASS_META[cls] ?? { label: cls || "?", badge: "bg-slate-100 text-slate-600", tint: "" };
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.badge}`}>
      {meta.label}
    </span>
  );
}

function StatusPill({ active }: { active: number }) {
  return active === 1 ? (
    <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Aktif</span>
  ) : (
    <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">Non-Aktif</span>
  );
}

function SortTh({
  label, k, sort, onSort, className = "",
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; dir: 1 | -1 };
  onSort: (k: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === k;
  return (
    <th className={`whitespace-nowrap px-3 py-2.5 font-medium ${className}`}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 hover:text-slate-700 ${active ? "text-slate-700" : ""}`}
      >
        {label}
        {active ? (
          sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />
        ) : (
          <ChevronsUpDown size={12} className="text-slate-300" />
        )}
      </button>
    </th>
  );
}

// ---- form tambah / edit akun ----------------------------------------------
type FormState = {
  AccountNumber: string;
  AccountName: string;
  AccountClass: string;
  AccountNoParent: string;
  NormalBalance: string;
  AccountFlag: string;
  GLValue: string;
  GLDeskripsi: string;
  StatusAktif: boolean;
};

function AccountDialog({
  open, onClose, editing, rows, flags, glValues, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: CoaRow | null;
  rows: CoaRow[];
  flags: { value: string; label: string }[];
  glValues: { value: string; label: string }[];
  onSaved: () => void;
}) {
  const [form, setForm] = useState<FormState>({
    AccountNumber: "", AccountName: "", AccountClass: "1", AccountNoParent: "",
    NormalBalance: "D", AccountFlag: "01", GLValue: "1", GLDeskripsi: "", StatusAktif: true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(editing ? {
      AccountNumber: editing.account_no,
      AccountName: editing.account_name,
      AccountClass: editing.account_class || "1",
      AccountNoParent: editing.parent,
      NormalBalance: editing.normal_balance || "D",
      AccountFlag: editing.account_flag || "01",
      GLValue: editing.gl_value || "1",
      GLDeskripsi: editing.deskripsi,
      StatusAktif: editing.status_aktif === 1,
    } : {
      AccountNumber: "", AccountName: "", AccountClass: "1", AccountNoParent: "",
      NormalBalance: "D", AccountFlag: "01", GLValue: "1", GLDeskripsi: "", StatusAktif: true,
    });
  }, [open, editing]);

  const set = (k: keyof FormState, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const parents = rows.filter((r) => r.header_status === 1 && r.account_no !== editing?.account_no);

  async function submit() {
    if (!form.AccountNumber.trim() || !form.AccountName.trim()) {
      setError("No. Akun dan Nama Akun wajib diisi.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = { ...form, StatusAktif: form.StatusAktif ? 1 : 0 };
      if (editing) body.RegNumber = editing.reg_no;
      await api("/setup/gl-accounts", { method: editing ? "PUT" : "POST", body });
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={editing ? `Edit Akun ${editing.account_no}` : "Tambah Akun"} wide>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="No. Akun" required>
          <Input value={form.AccountNumber} onChange={(e) => set("AccountNumber", e.target.value)} className="w-full font-mono" />
        </Field>
        <Field label="Nama Akun" required>
          <Input value={form.AccountName} onChange={(e) => set("AccountName", e.target.value)} className="w-full" />
        </Field>
        <Field label="Kelas Akun" required>
          <Select value={form.AccountClass} onChange={(e) => set("AccountClass", e.target.value)} className="w-full">
            {Object.entries(CLASS_META).map(([v, m]) => (
              <option key={v} value={v}>{v} — {m.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Akun Induk">
          <Select value={form.AccountNoParent} onChange={(e) => set("AccountNoParent", e.target.value)} className="w-full">
            <option value="">(tanpa induk)</option>
            {parents.map((p) => (
              <option key={p.account_no} value={p.account_no}>{p.account_no} — {p.account_name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Saldo Normal">
          <Select value={form.NormalBalance} onChange={(e) => set("NormalBalance", e.target.value)} className="w-full">
            <option value="D">D — Debit</option>
            <option value="C">C — Kredit</option>
          </Select>
        </Field>
        <Field label="Flag Akun">
          <Select value={form.AccountFlag} onChange={(e) => set("AccountFlag", e.target.value)} className="w-full">
            {flags.map((o) => (
              <option key={o.value} value={o.value}>{o.value} — {o.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="GL Value">
          <Select value={form.GLValue} onChange={(e) => set("GLValue", e.target.value)} className="w-full">
            {glValues.map((o) => (
              <option key={o.value} value={o.value}>{o.value} — {o.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <label className="flex h-9 items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.StatusAktif}
              onChange={(e) => set("StatusAktif", e.target.checked)}
              className="h-4 w-4 accent-brand-600"
            />
            Aktif
          </label>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Deskripsi">
            <textarea
              value={form.GLDeskripsi}
              onChange={(e) => set("GLDeskripsi", e.target.value)}
              rows={3}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </Field>
        </div>
      </div>
      {error && <p className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>Batal</Button>
        <Button onClick={submit} disabled={busy}>{busy ? "Menyimpan..." : "Simpan"}</Button>
      </div>
    </Dialog>
  );
}

// ---- panel Detail Akun -----------------------------------------------------
function DetailPanel({
  row, asOf, canWrite, onEdit,
}: {
  row: CoaRow | null;
  asOf: string;
  canWrite: boolean;
  onEdit: (r: CoaRow) => void;
}) {
  if (!row) {
    return (
      <div className={`${CARD} p-6 text-center text-sm text-slate-500`}>
        Pilih akun di daftar untuk melihat detail.
      </div>
    );
  }
  const meta = CLASS_META[row.account_class];
  const history = [
    row.create_date && {
      date: row.create_date,
      text: `Akun dibuat oleh ${row.create_user || "-"}`,
      dot: "bg-emerald-500",
    },
    row.update_date && {
      date: row.update_date,
      text: `Akun diperbarui oleh ${row.update_user || "-"}`,
      dot: "bg-slate-400",
    },
  ].filter(Boolean) as { date: string; text: string; dot: string }[];

  const rows: [string, ReactNode][] = [
    ["Kode Akun", <span className="font-mono">{row.account_no}</span>],
    ["Nama Akun", row.account_name],
    ["Tipe Akun", <ClassBadge cls={row.account_class} />],
    ["Kategori", row.parent_name || "-"],
    ["Saldo Normal", row.normal_balance === "C" ? "Kredit" : "Debit"],
    ["Induk Akun", row.parent || "-"],
    ["Level", String(row.level)],
    ["Mata Uang", "IDR"],
    ["Deskripsi", row.deskripsi || "-"],
  ];

  return (
    <div className={`${CARD} lg:sticky lg:top-20`}>
      <div className="flex items-center gap-2 px-5 py-4">
        <h2 className="font-semibold text-slate-800">Detail Akun</h2>
        {canWrite && (
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => onEdit(row)}>
            <Pencil size={13} className="inline -mt-0.5 mr-1" /> Edit
          </Button>
        )}
      </div>
      <div className="space-y-4 px-5 pb-5">
        <div className="flex items-center gap-3">
          <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-lg text-lg font-bold ${meta?.tint ?? "bg-slate-100 text-slate-600"}`}>
            {(meta?.label ?? "?")[0]}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-mono text-sm font-bold text-slate-800">{row.account_no}</span>
            <span className="block truncate text-sm text-slate-600">{row.account_name}</span>
          </span>
          <StatusPill active={row.status_aktif} />
        </div>
        <div className="space-y-1.5 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[100px_1fr] items-start gap-3">
              <span className="text-slate-500">{label}</span>
              <span className="font-medium text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="rounded-md bg-brand-50 p-3">
          <div className="text-sm font-semibold text-slate-800">Saldo Akun</div>
          <div className="mt-1 flex items-end justify-between gap-2">
            <span className="text-xs text-slate-500">Per {fmtDate(asOf)}</span>
            <span className="text-lg font-bold tabular-nums text-brand-600">{formatIDR(row.saldo)}</span>
          </div>
        </div>
        <div>
          <div className="mb-2 text-sm font-semibold text-slate-800">Riwayat Perubahan</div>
          {history.length === 0 && <p className="text-xs text-slate-500">Tidak tercatat.</p>}
          <div className="space-y-3">
            {history.map((h, i) => (
              <div key={i} className="relative flex gap-3 pl-1">
                <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${h.dot}`} />
                <span className="min-w-0">
                  <span className="block text-xs text-slate-500">{fmtDateTime(h.date)}</span>
                  <span className="block text-xs text-slate-700">{h.text}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function GlAccountsPage() {
  const [rows, setRows] = useState<CoaRow[]>([]);
  const [asOf, setAsOf] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [access, setAccess] = useState<AccessInfo | null>(null);

  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "account_no", dir: 1 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detailNo, setDetailNo] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; editing: CoaRow | null }>({ open: false, editing: null });
  const [flags, setFlags] = useState<{ value: string; label: string }[]>([]);
  const [glValues, setGlValues] = useState<{ value: string; label: string }[]>([]);

  const canWrite = levelOf(access, "setup") >= 2;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api<{ as_of: string; rows: CoaRow[] }>("/setup/coa");
      setRows(d.rows);
      setAsOf(d.as_of);
      setDetailNo((cur) => cur && d.rows.some((r) => r.account_no === cur)
        ? cur
        : (d.rows.find((r) => r.header_status === 0) ?? d.rows[0])?.account_no ?? null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadAccess().then(setAccess).catch(() => setAccess(null));
    const refs = (code: string) =>
      api<{ rows: { kode?: string; keterangan?: string; Kode?: string; Keterangan?: string }[] }>(`/setup/refs?code=${code}`)
        .then((d) => (d.rows ?? []).map((r) => ({
          value: r.Kode ?? r.kode ?? "",
          label: r.Keterangan ?? r.keterangan ?? "",
        })))
        .catch(() => []);
    refs("00004").then(setFlags);
    refs("00005").then(setGlValues);
  }, [load]);

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) if (r.parent) seen.set(r.parent, r.parent_name || r.parent);
    return [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([value, label]) => ({ value, label }));
  }, [rows]);

  const filtered = useMemo(() => {
    const q = applied.q.trim().toLowerCase();
    const out = rows.filter((r) =>
      (!q || r.account_no.toLowerCase().includes(q) || r.account_name.toLowerCase().includes(q))
      && (!applied.cls || r.account_class === applied.cls)
      && (!applied.cat || r.parent === applied.cat)
      && (!applied.status || String(r.status_aktif) === applied.status));
    const dir = sort.dir;
    out.sort((a, b) => {
      const k = sort.key;
      if (k === "account_class" || k === "status_aktif") {
        return (Number(a[k]) - Number(b[k])) * dir || a.account_no.localeCompare(b.account_no);
      }
      return String(a[k]).localeCompare(String(b[k]), "id") * dir;
    });
    return out;
  }, [rows, applied, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const detail = rows.find((r) => r.account_no === detailNo) ?? null;

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  function onSort(k: SortKey) {
    setSort((s) => (s.key === k ? { key: k, dir: s.dir === 1 ? -1 : 1 } : { key: k, dir: 1 }));
  }

  function apply() {
    setApplied(draft);
    setPage(1);
  }

  function toggleAll(checked: boolean) {
    setSelected((s) => {
      const next = new Set(s);
      for (const r of paged) checked ? next.add(r.account_no) : next.delete(r.account_no);
      return next;
    });
  }

  async function bulkDelete() {
    const nos = [...selected];
    const ok = await confirmAction({
      title: "Hapus akun",
      message: `Hapus ${nos.length} akun terpilih (${nos.join(", ")})? Akun yang sudah dipakai jurnal tidak boleh dihapus.`,
      confirmLabel: "Hapus",
      danger: true,
    });
    if (!ok) return;
    const failed: string[] = [];
    for (const no of nos) {
      try {
        await api(`/setup/gl-accounts/${encodeURIComponent(no)}`, { method: "DELETE" });
      } catch (e: any) {
        failed.push(`${no}: ${e.message}`);
      }
    }
    setSelected(new Set());
    await load();
    if (failed.length) {
      await confirmAction({ title: "Sebagian gagal dihapus", message: failed.join("\n"), confirmLabel: "Tutup" });
    }
  }

  const pager: (number | "…")[] = [];
  if (pageCount <= 7) {
    for (let i = 1; i <= pageCount; i++) pager.push(i);
  } else {
    pager.push(1);
    if (safePage > 3) pager.push("…");
    for (let i = Math.max(2, safePage - 1); i <= Math.min(pageCount - 1, safePage + 1); i++) pager.push(i);
    if (safePage < pageCount - 2) pager.push("…");
    pager.push(pageCount);
  }

  const start = filtered.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(filtered.length, safePage * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Chart of Accounts</h1>
          <p className="text-sm text-slate-500">Daftar akun dan struktur perkiraan perusahaan</p>
        </div>
        <div className="flex items-center gap-1.5 pt-1 text-xs text-slate-400">
          <span>Setup</span>
          <ChevronRight size={12} />
          <span className="text-slate-500">Chart of Accounts</span>
        </div>
      </div>

      {/* filter bar */}
      <div className={`${CARD} flex flex-wrap items-end gap-3 p-4`}>
        <div className="relative min-w-56 flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={draft.q}
            onChange={(e) => setDraft((f) => ({ ...f, q: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && apply()}
            placeholder="Cari kode atau nama akun..."
            className="w-full pl-9"
          />
        </div>
        <Field label="Tipe Akun">
          <Select value={draft.cls} onChange={(e) => setDraft((f) => ({ ...f, cls: e.target.value }))} className="min-w-32">
            <option value="">Semua</option>
            {Object.entries(CLASS_META).map(([v, m]) => (
              <option key={v} value={v}>{m.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Kategori">
          <Select value={draft.cat} onChange={(e) => setDraft((f) => ({ ...f, cat: e.target.value }))} className="min-w-36">
            <option value="">Semua</option>
            {categories.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={draft.status} onChange={(e) => setDraft((f) => ({ ...f, status: e.target.value }))} className="min-w-28">
            <option value="">Semua</option>
            <option value="1">Aktif</option>
            <option value="0">Non-Aktif</option>
          </Select>
        </Field>
        <Button variant="secondary" onClick={apply}>
          <Filter size={14} className="inline -mt-0.5 mr-1" /> Filter
        </Button>
        <IoButtons apiPath="/setup/gl-accounts" label="Akun GL" allowImport={false} query={{ field2: "All" }} onImported={load} />
        {canWrite && (
          <Button onClick={() => setDialog({ open: true, editing: null })}>
            <Plus size={15} className="inline -mt-0.5 mr-1" /> Tambah Akun
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Gagal memuat daftar akun: {error}
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
        {/* daftar akun */}
        <div className={CARD}>
          <div className="px-5 py-4">
            <h2 className="font-semibold text-slate-800">Daftar Akun</h2>
            <p className="text-xs text-slate-500">
              {loading ? "Memuat..." : `Menampilkan ${start} - ${end} dari ${filtered.length} akun`}
            </p>
          </div>
          {selected.size > 0 && canWrite && (
            <div className="flex items-center gap-3 border-t border-slate-100 bg-brand-50 px-5 py-2.5 text-sm">
              <span className="font-medium text-slate-700">{selected.size} akun dipilih</span>
              <Button variant="danger" size="sm" onClick={bulkDelete}>Hapus</Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Bersihkan</Button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                  {canWrite && (
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua di halaman ini"
                        className="h-4 w-4 accent-brand-600"
                        checked={paged.length > 0 && paged.every((r) => selected.has(r.account_no))}
                        onChange={(e) => toggleAll(e.target.checked)}
                      />
                    </th>
                  )}
                  <SortTh label="Kode Akun" k="account_no" sort={sort} onSort={onSort} />
                  <SortTh label="Nama Akun" k="account_name" sort={sort} onSort={onSort} />
                  <SortTh label="Tipe" k="account_class" sort={sort} onSort={onSort} />
                  <SortTh label="Kategori" k="parent_name" sort={sort} onSort={onSort} />
                  <SortTh label="Saldo Normal" k="normal_balance" sort={sort} onSort={onSort} />
                  <SortTh label="Status" k="status_aktif" sort={sort} onSort={onSort} />
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {!loading && paged.length === 0 && (
                  <tr>
                    <td colSpan={canWrite ? 8 : 7} className="px-5 py-10 text-center text-sm text-slate-500">
                      Tidak ada akun yang cocok dengan filter.
                    </td>
                  </tr>
                )}
                {paged.map((r) => (
                  <tr
                    key={r.account_no}
                    onClick={() => setDetailNo(r.account_no)}
                    className={`cursor-pointer border-b border-slate-100 last:border-0 ${
                      detailNo === r.account_no ? "bg-brand-50" : "hover:bg-slate-50"
                    }`}
                  >
                    {canWrite && (
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${r.account_no}`}
                          className="h-4 w-4 accent-brand-600"
                          checked={selected.has(r.account_no)}
                          onChange={(e) => setSelected((s) => {
                            const next = new Set(s);
                            e.target.checked ? next.add(r.account_no) : next.delete(r.account_no);
                            return next;
                          })}
                        />
                      </td>
                    )}
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-brand-600">{r.account_no}</td>
                    <td className="max-w-52 truncate px-3 py-2.5 text-slate-700">
                      {r.account_name}
                      {r.header_status === 1 && (
                        <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">induk</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5"><ClassBadge cls={r.account_class} /></td>
                    <td className="max-w-40 truncate px-3 py-2.5 text-slate-600">{r.parent_name || "-"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                      {r.normal_balance === "C" ? "Kredit" : "Debit"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5"><StatusPill active={r.status_aktif} /></td>
                    <td className="px-2 py-2.5 text-slate-400"><ChevronRight size={15} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
            <div className="flex items-center gap-2">
              <span>Tampilkan</span>
              <Select
                value={String(pageSize)}
                onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                className="w-20"
              >
                {[10, 15, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
              <span>akun per halaman</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Halaman sebelumnya"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft size={15} />
              </button>
              {pager.map((p, i) => p === "…" ? (
                <span key={`e${i}`} className="px-1 text-slate-400">…</span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPage(p)}
                  className={`h-8 w-8 rounded-md border text-sm ${
                    p === safePage
                      ? "border-brand-600 bg-brand-600 font-semibold text-white"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                aria-label="Halaman berikutnya"
                disabled={safePage >= pageCount}
                onClick={() => setPage(safePage + 1)}
                className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </div>

        <DetailPanel
          row={detail}
          asOf={asOf}
          canWrite={canWrite}
          onEdit={(r) => setDialog({ open: true, editing: r })}
        />
      </div>

      <AccountDialog
        open={dialog.open}
        onClose={() => setDialog({ open: false, editing: null })}
        editing={dialog.editing}
        rows={rows}
        flags={flags}
        glValues={glValues}
        onSaved={load}
      />
    </div>
  );
}