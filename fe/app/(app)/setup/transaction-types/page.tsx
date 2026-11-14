"use client";

// Setup Tipe Transaksi — port layar legacy Pages/Setup/Transactions.aspx.
// BE: be/app/routers/trx_type.py (setup_transaksi; KANTOR-scoped, tanpa cabang).
// Kode tidak pernah diketik manual: auto = ModulDebit+ModulCredit+NNN
// (NNN dari max(reg_no) per pasangan modul +1). Ganti pasangan modul = kode
// lama dilepas & kode baru di-generate; menyimpan edit apa pun me-reset
// otorisasi (persis SP legacy setup_transaksi_update).
// Catatan: ini MURNI referensi legacy — posting GL remake tidak membacanya.

import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldOff,
  ShieldX,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { Button, Dialog, Field, Input, Select, StatusBadges, formatCell } from "@/components/ui";
import { ListPagination } from "@/components/crud";
import { SearchSelect } from "@/components/search_select";
import { IoButtons } from "@/components/io";

const API_PATH = "/setup/transaction-types";

// Leaf accounts only (header_status=1 tidak bisa dipakai posting) — sama
// seperti AccountSelect di halaman Jurnal.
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

interface RefOption {
  value: string;
  label: string; // "kode — nama" (permintaan FE)
}

interface TrxRow {
  kode: string;
  keterangan: string | null;
  jenis_trx: number | null;
  jenis_transaksi?: string | null;
  modul_debit: string | null;
  modul_credit: string | null;
  keterangan_modul_debit?: string | null;
  keterangan_modul_credit?: string | null;
  acc_debit: string | null;
  acc_credit: string | null;
  account_name_debit_acc?: string | null;
  account_name_credit_acc?: string | null;
  limit_debit: number | null;
  limit_credit: number | null;
  cetak_validasi?: number | null;
  cetak_slip?: number | null;
  narasi_trx?: string | null;
  deskripsi?: string | null;
  status_aktif: number | null;
  status_otorisasi: number | null;
}

const emptyForm = () => ({
  KodeTrx: "", // read-only: kode lama saat edit; kosong saat tambah (auto)
  KeteranganTrx: "",
  JenisTrx: "",
  ModulDebit: "",
  ModulCredit: "",
  AccDebit: "",
  AccCredit: "",
  LimitDebit: "",
  LimitCredit: "",
  CetakValidasi: "1",
  CetakSlip: "0",
  NarasiTrx: "",
  DeskripsiTrx: "",
  StatusAktif: "1",
});

export default function TransactionTypesPage() {
  const { ready, level, module } = useModuleLevel(API_PATH);
  const blocked = ready && module !== undefined && level === 0;

  const [rows, setRows] = useState<TrxRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [view, setView] = useState("All"); // field2: All / AllAktif / StatusOtorisasi
  const [otorFilter, setOtorFilter] = useState("0"); // q2 utk field2=StatusOtorisasi
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TrxRow | null>(null);
  const [form, setForm] = useState<Record<string, string>>(emptyForm());

  // ref 00012 (jenis trx) & 00013 (modul) — daftar kecil, dimuat sekali (eager
  // ala refCode di EntityCrudPage)
  const [jenisOpts, setJenisOpts] = useState<RefOption[]>([]);
  const [modulOpts, setModulOpts] = useState<RefOption[]>([]);
  useEffect(() => {
    const map = (rows: any[]): RefOption[] =>
      (rows || []).map((r) => {
        const kode = String(r.Kode ?? r.kode ?? "");
        const nama = String(r.Keterangan ?? r.keterangan ?? "");
        return { value: kode, label: nama ? `${kode} — ${nama}` : kode };
      });
    Promise.all([api("/setup/refs?code=00012"), api("/setup/refs?code=00013")])
      .then(([a, b]) => {
        setJenisOpts(map(a.rows));
        setModulOpts(map(b.rows));
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    if (blocked) {
      setRows([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await api(API_PATH, {
        query: {
          field2: view,
          q2: view === "StatusOtorisasi" ? otorFilter : "",
          q1: search,
          page,
          page_size: pageSize,
        },
      });
      setRows(data.rows || []);
      setTotal(Number(data.total ?? (data.rows || []).length));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, view, otorFilter, search, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFormOpen(true);
  };

  const openEdit = (row: TrxRow) => {
    setEditing(row);
    setForm({
      KodeTrx: row.kode,
      KeteranganTrx: String(row.keterangan ?? ""),
      JenisTrx: row.jenis_trx === null || row.jenis_trx === undefined ? "" : String(row.jenis_trx),
      ModulDebit: String(row.modul_debit ?? ""),
      ModulCredit: String(row.modul_credit ?? ""),
      AccDebit: String(row.acc_debit ?? ""),
      AccCredit: String(row.acc_credit ?? ""),
      LimitDebit: row.limit_debit === null || row.limit_debit === undefined ? "" : String(row.limit_debit),
      LimitCredit: row.limit_credit === null || row.limit_credit === undefined ? "" : String(row.limit_credit),
      CetakValidasi: String(Number(row.cetak_validasi ?? 0) || 0),
      CetakSlip: String(Number(row.cetak_slip ?? 0) || 0),
      NarasiTrx: String((row as any).narasi_trx ?? ""),
      DeskripsiTrx: String((row as any).deskripsi ?? ""),
      StatusAktif: String(Number(row.status_aktif ?? 1)),
    });
    setFormOpen(true);
  };

  async function saveForm() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body: Record<string, string> = {};
      for (const [k, v] of Object.entries(form)) if (k !== "KodeTrx") body[k] = v;
      if (editing) {
        body.KodeTrx = editing.kode;
        const res = await api(API_PATH, { method: "PUT", body });
        const kodeBaru = res.id_register && res.id_register !== editing.kode ? res.id_register : null;
        setNotice(
          kodeBaru
            ? `Perubahan tersimpan. Pasangan modul berubah — kode ${editing.kode} menjadi ${kodeBaru} ` +
                "dan otorisasi di-reset (harus diotorisasi ulang)."
            : "Perubahan tersimpan. Otorisasi di-reset — tipe transaksi ini harus diotorisasi ulang."
        );
      } else {
        const res = await api(API_PATH, { method: "POST", body });
        setNotice(`Tersimpan dengan kode ${res.id_register ?? "(otomatis)"}.`);
      }
      setFormOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: TrxRow) {
    if (
      !(await confirmAction({
        title: "Hapus Tipe Transaksi",
        message: `Hapus tipe transaksi ${row.kode} (${row.keterangan ?? ""})?`,
        confirmLabel: "Hapus",
        danger: true,
      }))
    )
      return;
    setError("");
    setNotice("");
    try {
      await api(`${API_PATH}/${encodeURIComponent(row.kode)}`, { method: "DELETE" });
      setNotice("Terhapus.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function authorize(row: TrxRow, status: 0 | 1) {
    if (
      status === 0 &&
      !(await confirmAction({
        title: "Batal Otorisasi",
        message: `Batalkan otorisasi ${row.kode}?\nData kembali bisa diedit dan dihapus.`,
        confirmLabel: "Batal Otorisasi",
        danger: true,
      }))
    )
      return;
    setError("");
    setNotice("");
    try {
      await api(`${API_PATH}/${encodeURIComponent(row.kode)}/authorize`, { method: "POST", body: { status } });
      setNotice(status === 1 ? "Terautorisasi." : "Otorisasi dibatalkan.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Tipe Transaksi</h1>
          <p className="text-sm text-slate-500">
            Referensi kode transaksi per kantor — kode otomatis dari pasangan modul D/C + nomor urut
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!blocked && level >= 1 && (
            <IoButtons apiPath={API_PATH} label="Tipe Transaksi" query={{ field2: view }} allowImport={false} onImported={load} />
          )}
          {level >= 2 && (
            <Button onClick={openCreate}>
              <Plus size={16} className="inline -mt-0.5 mr-1" />
              Tambah
            </Button>
          )}
        </div>
      </div>

      {blocked ? (
        <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-slate-500">
          <ShieldX size={28} className="mx-auto mb-3 text-slate-300" />
          Anda tidak punya akses ke modul ini. Hubungi administrator untuk mendapatkan
          hak akses (menu Setup &gt; Users).
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-56 max-w-md">
              <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
              <Input
                className="pl-9 w-full"
                placeholder="Cari kode / keterangan..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (page !== 1 ? setPage(1) : load())}
              />
            </div>
            <Select value={view} onChange={(e) => setView(e.target.value)} className="py-2">
              <option value="All">Semua (aktif &amp; nonaktif)</option>
              <option value="AllAktif">Aktif &amp; terotorisasi</option>
              <option value="StatusOtorisasi">Filter status otorisasi…</option>
            </Select>
            {view === "StatusOtorisasi" && (
              <Select value={otorFilter} onChange={(e) => setOtorFilter(e.target.value)} className="py-2">
                <option value="0">Belum terotorisasi</option>
                <option value="1">Sudah terotorisasi</option>
              </Select>
            )}
            <Button variant="secondary" onClick={load}>
              <RefreshCw size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Muat
            </Button>
          </div>

          {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
          {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

          <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                  <th className="px-3 py-2.5 font-medium">Kode</th>
                  <th className="px-3 py-2.5 font-medium">Keterangan</th>
                  <th className="px-3 py-2.5 font-medium">Jenis</th>
                  <th className="px-3 py-2.5 font-medium">Modul D/C</th>
                  <th className="px-3 py-2.5 font-medium">Akun D/C</th>
                  <th className="px-3 py-2.5 font-medium text-right">Limit D/C</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                      Tidak ada data.
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.kode} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono whitespace-nowrap">{row.kode}</td>
                    <td className="px-3 py-2">{formatCell(row.keterangan)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {formatCell(row.jenis_transaksi) || (row.jenis_trx === null ? "" : String(row.jenis_trx))}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span title={`${row.modul_debit} / ${row.modul_credit}`}>
                        {formatCell(row.keterangan_modul_debit) || row.modul_debit} /{" "}
                        {formatCell(row.keterangan_modul_credit) || row.modul_credit}
                      </span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span title={`${row.acc_debit ?? ""} / ${row.acc_credit ?? ""}`}>
                        {formatCell(row.account_name_debit_acc) || formatCell(row.acc_debit)} /{" "}
                        {formatCell(row.account_name_credit_acc) || formatCell(row.acc_credit)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap font-mono">
                      {formatCell(row.limit_debit)} / {formatCell(row.limit_credit)}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadges row={row} />
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                      {level >= 3 && Number(row.status_otorisasi ?? 0) === 0 && (
                        <Button size="sm" variant="secondary" onClick={() => authorize(row, 1)}>
                          <BadgeCheck size={13} className="inline -mt-0.5 mr-1" /> Otorisasi
                        </Button>
                      )}
                      {level >= 3 && Number(row.status_otorisasi ?? 0) === 1 && (
                        <Button size="sm" variant="ghost" title="Batal Otorisasi" onClick={() => authorize(row, 0)}>
                          <ShieldOff size={13} className="inline -mt-0.5 text-amber-600" />
                        </Button>
                      )}
                      {level >= 2 && (
                        <Button size="sm" variant="ghost" onClick={() => openEdit(row)}>
                          <Pencil size={13} className="inline -mt-0.5" />
                        </Button>
                      )}
                      {level >= 2 && (
                        <Button size="sm" variant="ghost" onClick={() => remove(row)}>
                          <Trash2 size={13} className="inline -mt-0.5 text-red-500" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ListPagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPage={(p) => setPage(p)}
            onPageSize={(n) => {
              setPageSize(n);
              setPage(1);
            }}
          />
        </>
      )}

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} title={editing ? `Edit Tipe Transaksi ${editing.kode}` : "Tambah Tipe Transaksi"} wide>
        <div className="grid grid-cols-2 gap-3">
          <Field label={editing ? "Kode Transaksi" : "Kode Transaksi (otomatis dari pasangan modul)"}>
            <Input
              value={editing ? editing.kode : ""}
              readOnly
              placeholder="otomatis dari pasangan modul"
              className="w-full bg-slate-50 text-slate-600 font-mono"
            />
          </Field>
          <Field label="Jenis Transaksi" required>
            <Select value={form.JenisTrx} onChange={(e) => setForm({ ...form, JenisTrx: e.target.value })} className="w-full">
              <option value="">— pilih —</option>
              {jenisOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Modul Debit" required>
            <Select value={form.ModulDebit} onChange={(e) => setForm({ ...form, ModulDebit: e.target.value })} className="w-full">
              <option value="">— pilih —</option>
              {modulOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Modul Kredit" required>
            <Select value={form.ModulCredit} onChange={(e) => setForm({ ...form, ModulCredit: e.target.value })} className="w-full">
              <option value="">— pilih —</option>
              {modulOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Akun Debit (GL, boleh kosong)">
            <AccountSelect value={form.AccDebit} onChange={(v) => setForm({ ...form, AccDebit: v })} initialLabel={editing?.account_name_debit_acc ?? undefined} className="w-full" />
          </Field>
          <Field label="Akun Kredit (GL, boleh kosong)">
            <AccountSelect value={form.AccCredit} onChange={(v) => setForm({ ...form, AccCredit: v })} initialLabel={editing?.account_name_credit_acc ?? undefined} className="w-full" />
          </Field>
          <Field label="Limit Debit">
            <Input type="number" value={form.LimitDebit} onChange={(e) => setForm({ ...form, LimitDebit: e.target.value })} className="w-full" />
          </Field>
          <Field label="Limit Kredit">
            <Input type="number" value={form.LimitCredit} onChange={(e) => setForm({ ...form, LimitCredit: e.target.value })} className="w-full" />
          </Field>
          <Field label="Cetak Validasi">
            <Select value={form.CetakValidasi} onChange={(e) => setForm({ ...form, CetakValidasi: e.target.value })} className="w-full">
              <option value="1">Ya (1)</option>
              <option value="0">Tidak (0)</option>
            </Select>
          </Field>
          <Field label="Cetak Slip">
            <Select value={form.CetakSlip} onChange={(e) => setForm({ ...form, CetakSlip: e.target.value })} className="w-full">
              <option value="1">Ya (1)</option>
              <option value="0">Tidak (0)</option>
            </Select>
          </Field>
          <Field label="Narasi Transaksi">
            <Input value={form.NarasiTrx} onChange={(e) => setForm({ ...form, NarasiTrx: e.target.value })} className="w-full" maxLength={150} />
          </Field>
          <Field label="Keterangan" required>
            <Input value={form.KeteranganTrx} onChange={(e) => setForm({ ...form, KeteranganTrx: e.target.value })} className="w-full" maxLength={150} />
          </Field>
          <Field label="Deskripsi">
            <Input value={form.DeskripsiTrx} onChange={(e) => setForm({ ...form, DeskripsiTrx: e.target.value })} className="w-full" maxLength={300} />
          </Field>
          <Field label="Status">
            <Select value={form.StatusAktif} onChange={(e) => setForm({ ...form, StatusAktif: e.target.value })} className="w-full">
              <option value="1">Aktif</option>
              <option value="0">Nonaktif</option>
            </Select>
          </Field>
        </div>

        <p className="text-xs text-slate-500 mt-3">
          Kode = ModulDebit + ModulCredit + nomor urut 3 digit (auto). Mengganti pasangan modul pada
          saat edit melepas kode lama dan men-generate kode baru. Menyimpan edit apa pun{" "}
          <b>membatalkan otorisasi</b> (harus diotorisasi ulang), dan tipe transaksi yang{" "}
          <b>sudah dipakai jurnal tidak bisa diubah/dihapus</b>.
        </p>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button
            onClick={saveForm}
            disabled={busy || !form.ModulDebit || !form.ModulCredit || !form.KeteranganTrx}
          >
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
