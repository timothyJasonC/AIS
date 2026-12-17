"use client";

// Journal Entry ala referensi AIS Web (4.1.4), disesuaikan dengan logic remake:
// - BE tidak punya draft/approval: simpan = posting (status_transaksi=1),
//   pembatalan = reverse (entri cermin), bukan hapus. Stepper kanan karena itu
//   Draft (sedang disusun) -> Diposting -> Dibalik/Reversal, bukan alur
//   persetujuan referensi.
// - Editor memakai baris SATU SISI (akun + debit ATAU kredit) seperti
//   referensi; saat posting dikonversi ke pasangan balance (acc_debit +
//   acc_credit + nominal) yang jadi kontrak POST /journal — FIFO per sisa
//   nominal, pecah kalau perlu, jadi total selalu balance by construction.
// - Tampilan entri tersimpan tetap NET PER AKUN (konvensi buku besar sesi 23).
// - Lampiran referensi tidak dibuat: belum ada storage/attachment di BE.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle, CheckCircle2, ChevronRight, Plus, RotateCcw, Send, Trash2, Undo2,
} from "lucide-react";
import { api, getUser } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { JournalSelect } from "@/components/journal";
import { SearchSelect } from "@/components/search_select";
import { Badge, Button, DatePicker, Field, Input, Select } from "@/components/ui";

const rp = (n: number) => new Intl.NumberFormat("id-ID").format(Math.round(n * 100) / 100);

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtDate(v: any) {
  if (!v) return "-";
  const s = String(v).slice(0, 10);
  return new Date(`${s}T00:00:00`).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateTime(v: any) {
  if (!v) return "-";
  return new Date(String(v)).toLocaleString("id-ID", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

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

const CARD = "bg-white rounded-lg border border-slate-200 shadow-sm";

// ---- konversi baris satu sisi <-> pasangan balance -------------------------
type Side = { id: number; acc: string; ket: string; debit: string; kredit: string };
type Pair = { acc_debit: string; acc_credit: string; nominal: number; keterangan: string };

const cents = (v: string) => Math.round((parseFloat(v) || 0) * 100);

function sidesToPairs(sides: Side[]): Pair[] {
  const dr = sides.filter((s) => s.acc && cents(s.debit) > 0)
    .map((s) => ({ acc: s.acc, ket: s.ket, rem: cents(s.debit) }));
  const cr = sides.filter((s) => s.acc && cents(s.kredit) > 0)
    .map((s) => ({ acc: s.acc, ket: s.ket, rem: cents(s.kredit) }));
  const out: Pair[] = [];
  let i = 0, j = 0;
  while (i < dr.length && j < cr.length) {
    const amt = Math.min(dr[i].rem, cr[j].rem);
    out.push({
      acc_debit: dr[i].acc,
      acc_credit: cr[j].acc,
      nominal: amt / 100,
      keterangan: dr[i].ket || cr[j].ket,
    });
    dr[i].rem -= amt;
    cr[j].rem -= amt;
    if (dr[i].rem === 0) i++;
    if (cr[j].rem === 0) j++;
  }
  return out;
}

// ---- stepper status (adaptasi alur referensi ke state machine kita) --------
function Stepper({ active, steps }: {
  active: number;
  steps: { label: string; sub: string }[];
}) {
  return (
    <div className="space-y-0">
      {steps.map((s, i) => (
        <div key={s.label} className="relative flex gap-3 pb-5 last:pb-0">
          {i < steps.length - 1 && (
            <span className="absolute left-[5px] top-4 h-full w-0.5 bg-slate-200" />
          )}
          <span
            className={`relative z-10 mt-1 h-3 w-3 shrink-0 rounded-full ${
              i < active ? "bg-emerald-500"
                : i === active ? "bg-brand-600 ring-4 ring-brand-100"
                  : "border-2 border-slate-300 bg-white"
            }`}
          />
          <span className="min-w-0">
            <span className={`block text-sm font-medium ${i === active ? "text-slate-800" : "text-slate-500"}`}>
              {s.label}
            </span>
            <span className="block whitespace-pre-line text-xs text-slate-500">{s.sub}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function StatusCard({ children, steps, active }: {
  children: React.ReactNode;
  steps: { label: string; sub: string }[];
  active: number;
}) {
  return (
    <div className={`${CARD} lg:sticky lg:top-20`}>
      <div className="px-5 py-4">
        <h2 className="font-semibold text-slate-800">Status & Persetujuan</h2>
      </div>
      <div className="space-y-4 px-5 pb-5">
        <div className="space-y-1.5 text-sm">{children}</div>
        <div>
          <div className="mb-3 text-sm font-semibold text-slate-800">Riwayat Persetujuan</div>
          <Stepper active={active} steps={steps} />
        </div>
      </div>
    </div>
  );
}

function StatusRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-start gap-3">
      <span className="text-slate-500">{label}</span>
      <span className="font-medium text-slate-700">{children}</span>
    </div>
  );
}

function PageHead({ current, sub }: { current: string; sub: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Journal Entry</h1>
        <p className="text-sm text-slate-500">{sub}</p>
      </div>
      <div className="flex items-center gap-1.5 pt-1 text-xs text-slate-400">
        <Link href="/journal" className="text-brand-600 hover:underline">Jurnal Umum</Link>
        <ChevronRight size={12} />
        <span className="text-slate-500">{current}</span>
      </div>
    </div>
  );
}

// ---- buat jurnal (baris satu sisi -> pasangan saat posting) ----------------
export function JournalEntryCreate() {
  const router = useRouter();
  const user = getUser();
  const nextId = useRef(3);
  const [tanggal, setTanggal] = useState(iso(new Date()));
  const [kode, setKode] = useState("JU");
  const [journal, setJournal] = useState("");
  const [noDok, setNoDok] = useState("");
  const [ket, setKet] = useState("");
  const [sides, setSides] = useState<Side[]>([
    { id: 1, acc: "", ket: "", debit: "", kredit: "" },
    { id: 2, acc: "", ket: "", debit: "", kredit: "" },
  ]);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sumD = sides.reduce((s, l) => s + cents(l.debit), 0) / 100;
  const sumK = sides.reduce((s, l) => s + cents(l.kredit), 0) / 100;
  const balanced = Math.abs(sumD - sumK) < 0.005 && sumD > 0;

  const patch = (id: number, p: Partial<Side>) =>
    setSides((prev) => prev.map((s) => (s.id === id ? { ...s, ...p } : s)));

  function addRow() {
    setSides((p) => [...p, { id: nextId.current++, acc: "", ket: "", debit: "", kredit: "" }]);
  }

  function removeRows(ids: number[]) {
    setSides((p) => {
      const next = p.filter((s) => !ids.includes(s.id));
      return next.length ? next : [{ id: nextId.current++, acc: "", ket: "", debit: "", kredit: "" }];
    });
    setChecked((c) => {
      const next = new Set(c);
      ids.forEach((i) => next.delete(i));
      return next;
    });
  }

  const submit = async () => {
    setError("");
    const filled = sides.filter((s) => s.acc || cents(s.debit) > 0 || cents(s.kredit) > 0);
    if (!filled.length) return setError("Isi minimal satu baris jurnal.");
    for (let i = 0; i < filled.length; i++) {
      const s = filled[i];
      if (!s.acc) return setError(`Baris ${i + 1}: akun wajib diisi.`);
      if (cents(s.debit) > 0 && cents(s.kredit) > 0) {
        return setError(`Baris ${i + 1}: isi salah satu sisi saja (debit atau kredit).`);
      }
      if (cents(s.debit) <= 0 && cents(s.kredit) <= 0) {
        return setError(`Baris ${i + 1}: nominal debit atau kredit harus > 0.`);
      }
    }
    if (!balanced) return setError("Total debit dan kredit harus sama sebelum posting.");
    const pairs = sidesToPairs(filled);
    if (!pairs.length) return setError("Baris jurnal tidak membentuk pasangan debit/kredit.");
    setBusy(true);
    try {
      const d = await api<{ id_register: string }>("/journal", {
        method: "POST",
        body: {
          tanggal_transaksi: tanggal,
          kode_transaksi: kode,
          journal,
          no_dokumen: noDok,
          keterangan: ket,
          lines: pairs,
        },
      });
      router.push(`/journal/${encodeURIComponent(d.id_register)}`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHead current="Buat Journal Entry" sub="Buat jurnal untuk mencatat transaksi keuangan perusahaan" />
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {/* informasi jurnal */}
          <div className={CARD}>
            <div className="flex items-center gap-2 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Informasi Jurnal</h2>
              <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">Draft</span>
            </div>
            <div className="grid grid-cols-1 gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field label="Nomor Jurnal" required>
                <Input readOnly value="" placeholder="Otomatis (MJE-…) saat posting" className="w-full bg-slate-50 font-mono" />
              </Field>
              <Field label="Tanggal" required>
                <DatePicker value={tanggal} onChange={setTanggal} className="w-full" />
              </Field>
              <Field label="Referensi">
                <Input value={noDok} onChange={(e) => setNoDok(e.target.value)} placeholder="mis. INV-2025-003" className="w-full" />
              </Field>
              <Field label="Kode">
                <Select value={kode} onChange={(e) => setKode(e.target.value)} className="w-full">
                  <option value="JU">JU — Jurnal Umum</option>
                  <option value="OB">OB — Saldo Awal</option>
                </Select>
              </Field>
              <Field label="Journal">
                <JournalSelect value={journal} onChange={setJournal} emptyLabel="Default (mapping)" className="w-full" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Keterangan" required>
                  <div className="relative">
                    <textarea
                      value={ket}
                      onChange={(e) => setKet(e.target.value.slice(0, 300))}
                      rows={3}
                      maxLength={300}
                      placeholder="mis. Pembayaran biaya operasional kantor bulan Maret 2025"
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                    <span className="pointer-events-none absolute bottom-2 right-3 text-xs text-slate-400">
                      {ket.length}/300
                    </span>
                  </div>
                </Field>
              </div>
            </div>
          </div>

          {/* detail jurnal */}
          <div className={CARD}>
            <div className="flex flex-wrap items-center gap-2 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Detail Jurnal</h2>
              <div className="ml-auto flex gap-2">
                <Button variant="secondary" size="sm" onClick={addRow}>
                  <Plus size={14} className="inline -mt-0.5 mr-1" /> Tambah Baris
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={checked.size === 0}
                  onClick={() => removeRows([...checked])}
                >
                  <Trash2 size={14} className="inline -mt-0.5 mr-1 text-red-500" /> Hapus Baris
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto px-5 pb-4">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="w-8 py-2 pr-2">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua baris"
                        className="h-4 w-4 accent-brand-600"
                        checked={sides.length > 0 && sides.every((s) => checked.has(s.id))}
                        onChange={(e) => setChecked(e.target.checked ? new Set(sides.map((s) => s.id)) : new Set())}
                      />
                    </th>
                    <th className="w-10 py-2 pr-2 font-medium">No.</th>
                    <th className="py-2 pr-2 font-medium">Akun *</th>
                    <th className="py-2 pr-2 font-medium">Deskripsi</th>
                    <th className="w-36 py-2 pr-2 text-right font-medium">Debit (Rp)</th>
                    <th className="w-36 py-2 pr-2 text-right font-medium">Kredit (Rp)</th>
                    <th className="w-10 py-2 font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {sides.map((s, i) => (
                    <tr key={s.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-1.5 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Pilih baris ${i + 1}`}
                          className="h-4 w-4 accent-brand-600"
                          checked={checked.has(s.id)}
                          onChange={(e) => setChecked((c) => {
                            const next = new Set(c);
                            e.target.checked ? next.add(s.id) : next.delete(s.id);
                            return next;
                          })}
                        />
                      </td>
                      <td className="py-1.5 pr-2 text-slate-400">{i + 1}</td>
                      <td className="min-w-48 py-1.5 pr-2">
                        <AccountSelect value={s.acc} onChange={(v) => patch(s.id, { acc: v })} />
                      </td>
                      <td className="min-w-40 py-1.5 pr-2">
                        <Input value={s.ket} onChange={(e) => patch(s.id, { ket: e.target.value })} placeholder={ket || "keterangan baris"} className="w-full" />
                      </td>
                      <td className="py-1.5 pr-2">
                        <Input
                          type="number" min="0" value={s.debit}
                          onChange={(e) => patch(s.id, { debit: e.target.value, kredit: "" })}
                          className="w-full text-right"
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <Input
                          type="number" min="0" value={s.kredit}
                          onChange={(e) => patch(s.id, { kredit: e.target.value, debit: "" })}
                          className="w-full text-right"
                        />
                      </td>
                      <td className="py-1.5">
                        <button
                          type="button"
                          title="Hapus baris"
                          onClick={() => removeRows([s.id])}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-brand-50 font-semibold text-slate-800">
                    <td colSpan={4} className="py-2.5 pl-2">Total</td>
                    <td className="py-2.5 pr-2 text-right tabular-nums">{rp(sumD)}</td>
                    <td className="py-2.5 pr-2 text-right tabular-nums">{rp(sumK)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
              <div
                className={`mt-3 flex items-start gap-2 rounded-md border p-3 text-sm ${
                  balanced
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : sumD + sumK > 0
                      ? "border-red-200 bg-red-50 text-red-700"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                {balanced ? (
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle size={16} className={`mt-0.5 shrink-0 ${sumD + sumK > 0 ? "text-red-500" : "text-slate-400"}`} />
                )}
                <span>
                  <b>{balanced ? "Jurnal seimbang" : sumD + sumK > 0 ? "Jurnal belum seimbang" : "Belum ada nominal"}</b>
                  <span className="block text-xs opacity-80">
                    {balanced
                      ? "Total debit dan kredit sudah sesuai"
                      : sumD + sumK > 0
                        ? `Selisih Rp ${rp(Math.abs(sumD - sumK))} — total debit dan kredit harus sama`
                        : "Isi minimal satu baris debit dan satu baris kredit"}
                  </span>
                </span>
              </div>
              {error && <p className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-600">{error}</p>}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => router.push("/journal")}>Batal</Button>
            <Button onClick={submit} disabled={busy || !balanced}>
              <Send size={14} className="inline -mt-0.5 mr-1" /> {busy ? "Memposting..." : "Posting Jurnal"}
            </Button>
          </div>
        </div>

        <StatusCard
          active={0}
          steps={[
            { label: "Draft", sub: "Sedang disusun" },
            { label: "Diposting", sub: "-" },
            { label: "Dibalik / Reversal", sub: "-" },
          ]}
        >
          <StatusRow label="Status">
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Draft</span>
          </StatusRow>
          <StatusRow label="Dibuat Oleh">{user?.fullname || user?.username || "-"}</StatusRow>
          <StatusRow label="Tanggal Dibuat">Belum diposting</StatusRow>
          <StatusRow label="Terakhir Diubah">-</StatusRow>
        </StatusCard>
      </div>
    </div>
  );
}

// ---- lihat entri tersimpan (net per akun, reverse / batalkan reversal) ------
export function JournalEntryView({ pkg }: { pkg: string }) {
  const router = useRouter();
  const { level } = useModuleLevel("/journal");
  const canW = level >= 2;
  const [entry, setEntry] = useState<any>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setEntry(null);
    setError("");
    api(`/journal/entry/${encodeURIComponent(pkg)}`)
      .then((d) => { if (!cancelled) setEntry(d); })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [pkg, reload]);

  const net = useMemo(() => {
    if (!entry) return { rows: [] as any[], totDr: 0 };
    const byAcc = new Map<string, { code: string; name: string; net: number; ket: string[] }>();
    for (const l of entry.lines) {
      const amt = Number(l.nominal) || 0;
      for (const [codeRaw, name, delta] of [
        [l.acc_debit, l.acc_debit_name, amt],
        [l.acc_credit, l.acc_credit_name, -amt],
      ] as [any, any, number][]) {
        const code = String(codeRaw ?? "").trim();
        if (!code) continue;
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
    return { rows: ordered, totDr };
  }, [entry]);

  const doReverse = async () => {
    const h = entry?.header;
    if (!h || busy) return;
    if (!(await confirmAction({
      title: "Reverse Jurnal",
      message: `Balikan jurnal ${h.no_package} (${h.kode_transaksi})?\n`
        + "Dibuat entri reversal dengan posisi debit/kredit tertukar; jurnal asli ditandai sudah dibalik.\n"
        + "Ini BUKAN Batal Otorisasi — untuk jurnal dokumen gunakan tombol Batal Otorisasi di dokumennya.",
      confirmLabel: "Reverse",
      danger: true,
    }))) return;
    setBusy(true);
    try {
      await api(`/journal/${encodeURIComponent(h.no_package)}/reverse`, { method: "POST" });
      setReload((x) => x + 1);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const undoReverse = async () => {
    const h = entry?.header;
    if (!h || busy) return;
    if (!(await confirmAction({
      title: "Batalkan Reversal",
      message: `Batalkan reversal ${h.no_package}?\nJurnal asli ${h.reversed_of} akan aktif kembali.`,
      confirmLabel: "Batalkan Reversal",
    }))) return;
    setBusy(true);
    try {
      await api(`/journal/${encodeURIComponent(h.no_package)}`, { method: "DELETE" });
      router.push(`/journal/${encodeURIComponent(h.reversed_of)}`);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  if (!entry && !error) {
    return <div className="py-16 text-center text-slate-400">Memuat entri jurnal...</div>;
  }
  if (error && !entry) {
    return (
      <div className="space-y-4">
        <PageHead current={pkg} sub="Rincian entri jurnal" />
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
        <Button variant="secondary" onClick={() => router.push("/journal")}>Kembali ke Jurnal Umum</Button>
      </div>
    );
  }

  const h = entry.header;
  const first = entry.lines[0] ?? {};
  const reversed = Boolean(h.reversed_of || h.reversed_by);
  const pill = h.reversed_of
    ? <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-700">Reversal</span>
    : h.reversed_by
      ? <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-700">Dibalik</span>
      : <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">Posted</span>;

  return (
    <div className="space-y-5">
      <PageHead current={h.no_package} sub="Rincian entri jurnal — tampilan net per akun (konvensi buku besar)" />
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <div className={CARD}>
            <div className="flex items-center gap-2 px-5 py-4">
              <h2 className="font-semibold text-slate-800">Informasi Jurnal</h2>
              <span className="ml-auto">{pill}</span>
            </div>
            <div className="grid grid-cols-1 gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field label="Nomor Jurnal">
                <div className="rounded-md bg-slate-50 px-3 py-2 font-mono text-sm font-semibold text-slate-800">{h.no_package}</div>
              </Field>
              <Field label="Tanggal">
                <div className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">{fmtDate(h.tanggal_transaksi)}</div>
              </Field>
              <Field label="Referensi">
                <div className="rounded-md bg-slate-50 px-3 py-2 font-mono text-sm text-slate-700">{h.no_dokumen || "-"}</div>
              </Field>
              <Field label="Kode">
                <div className="flex items-center gap-2 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  <span className="font-mono">{h.kode_transaksi}</span>
                  {h.manual && <Badge tone="amber">manual</Badge>}
                </div>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Keterangan">
                  <div className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">{h.keterangan || "-"}</div>
                </Field>
              </div>
            </div>
          </div>

          <div className={CARD}>
            <div className="px-5 py-4">
              <h2 className="font-semibold text-slate-800">Detail Jurnal</h2>
            </div>
            <div className="overflow-x-auto px-5 pb-4">
              {h.reversed_of && (
                <p className="mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">
                  Entri ini adalah <b>reversal</b> dari jurnal <span className="font-mono">{h.reversed_of}</span>.
                </p>
              )}
              {h.reversed_by && (
                <p className="mb-3 rounded border border-slate-200 bg-slate-100 p-2 text-sm text-slate-600">
                  Jurnal ini sudah di-<b>reverse</b> — entri pembaliknya:{" "}
                  <Link href={`/journal/${encodeURIComponent(h.reversed_by)}`} className="font-mono text-brand-600 hover:underline">
                    {h.reversed_by}
                  </Link>.
                </p>
              )}
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="w-10 py-2 pr-2 font-medium">No.</th>
                    <th className="py-2 pr-2 font-medium">Akun</th>
                    <th className="py-2 pr-2 font-medium">Deskripsi</th>
                    <th className="w-36 py-2 pr-2 text-right font-medium">Debit (Rp)</th>
                    <th className="w-36 py-2 text-right font-medium">Kredit (Rp)</th>
                  </tr>
                </thead>
                <tbody>
                  {net.rows.map((r, i) => (
                    <tr key={r.code} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-2 text-slate-400">{i + 1}</td>
                      <td className="py-2.5 pr-2">
                        <span className="font-mono text-slate-700">{r.code}</span>
                        <span className="block text-xs text-slate-500">{r.name || "—"}</span>
                      </td>
                      <td className="py-2.5 pr-2 text-slate-600">{r.ket.join(", ") || "—"}</td>
                      <td className="py-2.5 pr-2 text-right font-medium tabular-nums text-slate-700">{r.net > 0 ? rp(r.net) : ""}</td>
                      <td className="py-2.5 text-right font-medium tabular-nums text-slate-700">{r.net < 0 ? rp(-r.net) : ""}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-brand-50 font-semibold text-slate-800">
                    <td colSpan={3} className="py-2.5 pl-2">Total</td>
                    <td className="py-2.5 pr-2 text-right tabular-nums">{rp(net.totDr)}</td>
                    <td className="py-2.5 text-right tabular-nums">{rp(net.totDr)}</td>
                  </tr>
                </tfoot>
              </table>
              <div className="mt-3 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                <span>
                  <b>Jurnal seimbang</b>
                  <span className="block text-xs opacity-80">Total debit dan kredit sudah sesuai</span>
                </span>
              </div>
              {error && <p className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-600">{error}</p>}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => router.push("/journal")}>Kembali</Button>
            {canW && h.can_reverse && (
              <Button variant="secondary" onClick={doReverse} disabled={busy}>
                <RotateCcw size={14} className="inline -mt-0.5 mr-1" /> Reverse Jurnal
              </Button>
            )}
            {canW && h.reversed_of && String(h.no_package).startsWith("RVL-") && (
              <Button variant="secondary" onClick={undoReverse} disabled={busy}>
                <Undo2 size={14} className="inline -mt-0.5 mr-1" /> Batalkan Reversal
              </Button>
            )}
          </div>
        </div>

        <StatusCard
          active={reversed ? 2 : 1}
          steps={[
            { label: "Draft", sub: "Disusun" },
            {
              label: "Diposting",
              sub: `${fmtDateTime(first.create_date)}\nOleh ${first.create_user || "-"}`,
            },
            {
              label: "Dibalik / Reversal",
              sub: h.reversed_by
                ? `Oleh reversal ${h.reversed_by}`
                : h.reversed_of
                  ? `Reversal dari ${h.reversed_of}`
                  : "-",
            },
          ]}
        >
          <StatusRow label="Status">{pill}</StatusRow>
          <StatusRow label="Dibuat Oleh">{first.create_user || "-"}</StatusRow>
          <StatusRow label="Tanggal Dibuat">{fmtDateTime(first.create_date)}</StatusRow>
          <StatusRow label="Terakhir Diubah">{first.update_date ? fmtDateTime(first.update_date) : "-"}</StatusRow>
        </StatusCard>
      </div>
    </div>
  );
}