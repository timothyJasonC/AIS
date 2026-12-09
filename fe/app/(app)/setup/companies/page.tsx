"use client";

// Multi-company management (Odoo "Companies"). One row per company
// (id_kantor); "Pindah" = same switch as the header dropdown. Creating a
// company also bootstraps it server-side (period windows, default COA,
// employee types) so it's usable right after switching into it.
// Branch management is GONE (sesi 25): company is the ONLY scoping level;
// id_cabang survives as a legacy creating-branch tag on old rows.

import { useCallback, useEffect, useState } from "react";
import { Building2, CalendarDays, Plus, Repeat } from "lucide-react";
import { api, getUser } from "@/lib/api";
import { switchCompany, type CompanyRow } from "@/lib/company";
import { Badge, Button, DatePicker, Dialog, Field, Input } from "@/components/ui";

export default function CompaniesPage() {
  const user = getUser();
  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState("");
  // open accounting period (system_date EOM) — card di bawah header. BE clamp
  // otomatis ke bulan penuh (tanggal 1 s/d akhir bulan).
  const [period, setPeriod] = useState<{ date_01: string; date_02: string; days: number } | null>(null);
  const [pform, setPform] = useState({ date_01: "", date_02: "" });
  const [pBusy, setPBusy] = useState(false);

  const loadPeriod = useCallback(async () => {
    try {
      const p = await api<{ date_01: string; date_02: string; days: number }>("/setup/period");
      setPeriod(p);
      setPform({ date_01: p.date_01, date_02: p.date_02 });
    } catch (e: any) {
      setError(e?.message ?? "Gagal memuat periode.");
    }
  }, []);
  const [form, setForm] = useState({
    nama_kantor: "", alamat: "", npwp: "", no_telp: "", email: "", kodepos: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api("/setup/companies");
      setRows(d.rows ?? []);
    } catch (e: any) {
      setError(e?.message ?? "Gagal memuat company.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); loadPeriod(); }, [load, loadPeriod]);

  const pDirty = !!period && (pform.date_01 !== period.date_01 || pform.date_02 !== period.date_02);

  async function savePeriod() {
    if (!pDirty || pBusy) return;
    setPBusy(true);
    setError("");
    try {
      const d = await api("/setup/period", { method: "PUT", body: pform });
      setNotice(d.message ?? "Periode disimpan.");
      await loadPeriod();
    } catch (e: any) {
      setError(e?.message ?? "Gagal menyimpan periode.");
    } finally {
      setPBusy(false);
    }
  }

  async function create() {
    if (!form.nama_kantor.trim() || busy) return;
    setBusy("create");
    setError("");
    try {
      const d = await api("/setup/companies", { method: "POST", body: form });
      setNotice(`Company ${d.id_register} dibuat. Gunakan "Pindah" untuk masuk ke company baru.`);
      setCreateOpen(false);
      setForm({ nama_kantor: "", alamat: "", npwp: "", no_telp: "", email: "", kodepos: "" });
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Gagal membuat company.");
    } finally {
      setBusy("");
    }
  }

  async function pindah(id_kantor: string) {
    if (busy) return;
    setBusy(id_kantor);
    setError("");
    try {
      await switchCompany(id_kantor); // reloads on success
    } catch (e: any) {
      setError(e?.message ?? "Gagal pindah company.");
      setBusy("");
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <Building2 size={20} className="text-brand-600" /> Company
        </h1>
        <span className="text-sm text-slate-500">
          Company aktif: <b>{user?.nama_kantor || user?.id_kantor}</b>
        </span>
        {user?.role === "admin" && (
          <Button className="ml-auto" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> Company Baru
          </Button>
        )}
      </div>

      {notice && (
        <div className="mb-4 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
          {error}
        </div>
      )}

      {period && (
        <div className="mb-5 bg-white border border-slate-200 rounded shadow-sm px-5 py-4">
          <div className="flex items-center gap-2 mb-1">
            <CalendarDays size={16} className="text-brand-600" />
            <h2 className="text-sm font-bold text-slate-800">Periode Akuntansi Terbuka</h2>
          </div>
          <p className="text-xs text-slate-500 mb-3">
            Hanya dokumen bertanggal dalam rentang ini yang boleh dibuat / diubah /
            diotorisasi. Tanggal otomatis diluruskan ke bulan penuh
            (tanggal 1 s/d akhir bulan) saat disimpan.
            {period.days ? ` Saat ini ${period.days} hari terbuka.` : ""}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Dari">
              <DatePicker value={pform.date_01} allowClear={false} placeholder="Awal periode"
                onChange={(v) => setPform((p) => ({ ...p, date_01: v }))} className="min-w-40" />
            </Field>
            <Field label="Sampai">
              <DatePicker value={pform.date_02} allowClear={false} placeholder="Akhir periode"
                onChange={(v) => setPform((p) => ({ ...p, date_02: v }))} className="min-w-40" />
            </Field>
            <Button onClick={savePeriod} disabled={!pDirty || pBusy}>
              {pBusy ? "Menyimpan…" : "Simpan Periode"}
            </Button>
            {pDirty && (
              <button type="button" onClick={() => setPform({ date_01: period.date_01, date_02: period.date_02 })}
                className="text-xs text-slate-500 hover:text-slate-700 underline decoration-dotted">
                batalkan
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-200">
              <th className="text-left px-3 py-2 font-medium">Kode</th>
              <th className="text-left px-3 py-2 font-medium">Nama Company</th>
              <th className="text-left px-3 py-2 font-medium">Status</th>
              <th className="text-right px-3 py-2 font-medium">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">Memuat…</td></tr>
            )}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">Belum ada company.</td></tr>
            )}
            {rows.map((c) => {
              const aktif = c.id_kantor === user?.id_kantor;
              return (
                <tr key={c.id_kantor} className={`border-b border-slate-100 ${aktif ? "bg-brand-50/60" : ""}`}>
                  <td className="px-3 py-2 font-mono">{c.id_kantor}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{c.nama_kantor || "—"}</td>
                  <td className="px-3 py-2">
                    <Badge tone={c.status_aktif === 1 ? "green" : "slate"}>
                      {c.status_aktif === 1 ? "Aktif" : "Non-Aktif"}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {aktif ? (
                      <span className="text-xs text-slate-400">company aktif</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => pindah(c.id_kantor)}
                        disabled={!!busy || c.status_aktif !== 1}
                        className="inline-flex items-center gap-1.5 text-sm text-brand-700 hover:text-brand-800 border border-slate-300 rounded px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Repeat size={14} /> Pindah
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        Dokumen, master, jurnal, dan laporan otomatis mengikuti company aktif
        (header di kanan atas). Setiap company punya buku besarnya sendiri —
        data antar-company tidak pernah tercampur.
      </p>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Company Baru">
        <div className="space-y-3">
          <Field label="Nama Company" required>
            <Input value={form.nama_kantor} className="w-full"
              onChange={(e) => setForm({ ...form, nama_kantor: e.target.value })}
              placeholder="PT Contoh Perusahaan" />
          </Field>
          <Field label="Alamat">
            <Input value={form.alamat} className="w-full"
              onChange={(e) => setForm({ ...form, alamat: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="NPWP">
              <Input value={form.npwp} className="w-full"
                onChange={(e) => setForm({ ...form, npwp: e.target.value })} />
            </Field>
            <Field label="Kode Pos">
              <Input value={form.kodepos} className="w-full"
                onChange={(e) => setForm({ ...form, kodepos: e.target.value })} />
            </Field>
            <Field label="Telepon">
              <Input value={form.no_telp} className="w-full"
                onChange={(e) => setForm({ ...form, no_telp: e.target.value })} />
            </Field>
            <Field label="Email">
              <Input value={form.email} className="w-full"
                onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
          </div>
          <p className="text-xs text-slate-500">
            Kode company dibuat otomatis (nomor kantor berikutnya). Company baru langsung
            punya periode akuntansi terbuka + COA default — tinggal pindah ke sana.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Batal</Button>
            <Button onClick={create} disabled={!form.nama_kantor.trim() || !!busy}>
              {busy === "create" ? "Menyimpan…" : "Buat Company"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
