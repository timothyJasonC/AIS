"use client";

// setup_journal CRUD + editor mapping kode_transaksi -> jurnal default
// (Odoo-style journal, addition 2026-12-02; BE: register_setup /setup/journals
// + GET/PUT /setup/journal-defaults di routers/setup.py).
// Mapping menentukan jurnal yang dipakai posting otomatis kalau dokumen TIDAK
// memilih jurnal sendiri di form-nya; mapping kosong = GENERAL.
// Sejak 2026-12-09 form Journal juga punya "Akun Default Debit/Kredit" per
// jurnal (setup_journal.acc_debit/acc_credit) — bagian PERTAMA dari pemilahan
// ala Odoo; akun default GLOBAL (Company/Taxation/Currency/FixedAssets/
// Project/Item) ada di halaman terpisah Setup > Akun Default (/setup/accounts,
// BE GET/PUT /setup/accounts → core/accounts.py).

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { Button } from "@/components/ui";
import { EntityCrudPage } from "@/components/crud";
import { JournalSelect } from "@/components/journal";
import { SearchSelect } from "@/components/search_select";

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

interface CompanyGlInfo {
  gl_opening_balance: string | null;
  acc_opening_balance_ref: string | null;
  effective: string;
  effective_name: string | null;
  default: string;
}

// Akun awal item = sisi KREDIT jurnal Saldo Awal item yang dibuat otomatis
// saat item diotorisasi (debit = akun persediaan item). Rantai resolusi BE:
// setup_kantor_gl.gl_opening_balance >
// setup_references.acc_opening_balance > default demo (3101 Modal Pemilik).
// Dipasang PALING ATAS halaman (sempanan user 2026-12-06: di bawah dropdown-nya
// mentok viewport) — karena itu margin bawah, bukan atas.
function CompanyGlCard() {
  const { ready, level } = useModuleLevel("/setup/journals");
  const [info, setInfo] = useState<CompanyGlInfo | null>(null);
  const [acc, setAcc] = useState("");
  const [accLabel, setAccLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api<CompanyGlInfo>("/setup/company-gl");
      setInfo(d);
      setAcc(d.gl_opening_balance || "");
      setAccLabel("");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setSaving(true);
    setMsg("");
    try {
      const r = await api("/setup/company-gl", { method: "PUT", body: { gl_opening_balance: acc } });
      setMsg(r.message || "Tersimpan.");
      await load();
    } catch (e: any) {
      setMsg(e.message ?? "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  }

  const writable = ready && level >= 2;

  return (
    <div className="mb-8 bg-white border border-slate-200 rounded-lg shadow-sm">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="text-sm font-bold text-slate-800">Akun Awal Item</h2>
        <p className="text-xs text-slate-500 mt-1">
          Sisi KREDIT jurnal Saldo Awal item (saldo awal persediaan vs modal) — hanya dipakai
          oleh otorisasi item. Bila kosong, dipakai default demo{" "}
          <span className="font-mono">{info?.default ?? "3101"}</span> Modal Pemilik.
        </p>
      </div>
      {loading ? (
        <div className="px-5 py-6 text-sm text-slate-400">
          <Loader2 size={14} className="mr-2 inline animate-spin" /> Memuat…
        </div>
      ) : (
        <div className="px-5 py-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-64 max-w-md">
            <label className="block text-xs font-medium text-slate-600 mb-1">Akun Awal Item (gl_opening_balance)</label>
            <SearchSelect
              fetchPath="/setup/gl-accounts"
              valueKey="account_no"
              labelKey="account_name"
              filter={(r: any) => Number(r.header_status ?? 0) !== 1}
              value={acc}
              onChange={(v) => {
                setAcc(v);
                setAccLabel("");
              }}
              initialLabel={accLabel || info?.effective_name || ""}
              placeholder="— ikut default —"
              className="w-full"
              disabled={!writable}
            />
          </div>
          {writable && (
            <Button onClick={save} disabled={saving}>
              {saving ? "Menyimpan…" : "Simpan"}
            </Button>
          )}
          {msg && <span className="text-sm text-slate-500">{msg}</span>}
          {info && (
            <p className="text-xs text-slate-400 basis-full">
              Efektif: <span className="font-mono">{info.effective}</span>
              {info.effective_name ? ` — ${info.effective_name}` : ""}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function JournalsSetupPage() {
  return (
    <div>
      <CompanyGlCard />
      <EntityCrudPage
        title="Journals"
        description="Jurnal akuntansi ala Odoo — tag setiap transaksi & bahan filter laporan"
        apiPath="/setup/journals"
        idParam="JournalCode"
        columns={[
          { key: "journal_code", label: "Kode", className: "font-mono" },
          { key: "journal_name", label: "Nama Jurnal" },
          { key: "journal_type", label: "Tipe" },
          { key: "acc_debit", label: "Akun D", className: "font-mono" },
          { key: "acc_credit", label: "Akun K", className: "font-mono" },
          { key: "deskripsi", label: "Deskripsi" },
        ]}
        formFields={[
          { key: "JournalCode", label: "Kode Jurnal", required: true, half: true },
          { key: "JournalName", label: "Nama Jurnal", required: true, half: true },
          { key: "JournalType", label: "Tipe (sale/purchase/cash/general)", half: true },
          // Akun default per JURNAL (ala Odoo: jurnal = "wajah" posting-nya).
          // Rantai posting: dokumen > jurnal ini > Setup>Akun Default > demo.
          // Kosong = jatuh ke akun default global / fallback demo.
          {
            key: "AccDebit", label: "Akun Default Debit", type: "select", half: true,
            optionsFrom: { path: "/setup/gl-accounts", value: "account_no", label: "account_name", query: { field2: "All" } },
          },
          {
            key: "AccCredit", label: "Akun Default Kredit", type: "select", half: true,
            optionsFrom: { path: "/setup/gl-accounts", value: "account_no", label: "account_name", query: { field2: "All" } },
          },
          { key: "Deskripsi", label: "Deskripsi", type: "textarea" },
        ]}
      />
      <JournalDefaultsCard />
    </div>
  );
}
