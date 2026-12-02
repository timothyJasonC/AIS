"use client";

// setup_journal CRUD + editor mapping kode_transaksi -> jurnal default
// (Odoo-style journal, addition 2026-12-02; BE: register_setup /setup/journals
// + GET/PUT /setup/journal-defaults di routers/setup.py).
// Mapping menentukan jurnal yang dipakai posting otomatis kalau dokumen TIDAK
// memilih jurnal sendiri di form-nya; mapping kosong = GENERAL.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { Button } from "@/components/ui";
import { EntityCrudPage } from "@/components/crud";
import { JournalSelect } from "@/components/journal";

interface DefaultRow {
  kode_transaksi: string;
  label: string;
  journal_code: string;
}

function JournalDefaultsCard() {
  const { ready, level } = useModuleLevel("/setup/journals");
  const [rows, setRows] = useState<DefaultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api<{ rows: DefaultRow[] }>("/setup/journal-defaults");
      setRows(d.rows);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (kode: string, journal: string) =>
    setRows((p) => p.map((r) => (r.kode_transaksi === kode ? { ...r, journal_code: journal } : r)));

  async function save() {
    setSaving(true);
    setMsg("");
    try {
      await api("/setup/journal-defaults", {
        method: "PUT",
        body: { rows: rows.map((r) => ({ kode_transaksi: r.kode_transaksi, journal_code: r.journal_code })) },
      });
      setMsg("Tersimpan.");
    } catch (e: any) {
      setMsg(e.message ?? "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  }

  const writable = ready && level >= 2;

  return (
    <div className="mt-8 bg-white border border-slate-200 rounded-lg shadow-sm">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="text-sm font-bold text-slate-800">Jurnal Default per Kode Transaksi</h2>
        <p className="text-xs text-slate-500 mt-1">
          Jurnal yang dipakai posting otomatis bila dokumen tidak memilih jurnal sendiri
          (JU/OB/JCL = manual, saldo awal &amp; penutupan; JINV/PINV = invoice;
          JPAY = pembayaran; FAS/DEPR/DSP = aset tetap).
        </p>
      </div>
      {loading ? (
        <div className="px-5 py-6 text-sm text-slate-400">
          <Loader2 size={14} className="mr-2 inline animate-spin" /> Memuat mapping…
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400 border-b border-slate-100">
              <th className="px-5 py-2 font-medium w-32">Kode</th>
              <th className="px-5 py-2 font-medium">Transaksi</th>
              <th className="px-5 py-2 font-medium w-80">Jurnal Default</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.kode_transaksi} className="border-b border-slate-50">
                <td className="px-5 py-2 font-mono text-slate-700">{r.kode_transaksi}</td>
                <td className="px-5 py-2 text-slate-700">{r.label || <span className="text-slate-400">— dipakai di jurnal lama —</span>}</td>
                <td className="px-5 py-2">
                  <JournalSelect
                    value={r.journal_code}
                    onChange={(v) => set(r.kode_transaksi, v)}
                    emptyLabel="Jurnal Umum (GENERAL)"
                    className="min-w-56"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {writable && (
        <div className="flex items-center gap-3 px-5 py-3 border-t border-slate-100">
          <Button onClick={save} disabled={saving}>
            {saving ? "Menyimpan…" : "Simpan Mapping"}
          </Button>
          {msg && <span className="text-sm text-slate-500">{msg}</span>}
        </div>
      )}
    </div>
  );
}

export default function JournalsSetupPage() {
  return (
    <div>
      <EntityCrudPage
        title="Journals"
        description="Jurnal akuntansi ala Odoo — tag setiap transaksi & bahan filter laporan"
        apiPath="/setup/journals"
        idParam="JournalCode"
        columns={[
          { key: "journal_code", label: "Kode", className: "font-mono" },
          { key: "journal_name", label: "Nama Jurnal" },
          { key: "journal_type", label: "Tipe" },
          { key: "deskripsi", label: "Deskripsi" },
        ]}
        formFields={[
          { key: "JournalCode", label: "Kode Jurnal", required: true, half: true },
          { key: "JournalName", label: "Nama Jurnal", required: true, half: true },
          { key: "JournalType", label: "Tipe (sale/purchase/cash/general)", half: true },
          { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
        ]}
      />
      <JournalDefaultsCard />
    </div>
  );
}
