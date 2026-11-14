"use client";

// Setup Day-Off — port layar legacy Pages/Setup/DayOff/Manual.aspx + Automatic.aspx.
// BE: be/app/routers/dayoff.py (setup_day_off; kode auto YYYYMMDD, DELETE fisik,
// tabel tidak punya status_data/status_aktif -> tidak ada badge Nonaktif).
// Manual per tanggal = dialog Tambah; Automatic = dialog "Generate Otomatis"
// (satu endpoint generate utk dua mode — TanggalAkhir terisi = SEMUA hari di
// rentang; kosong = hanya hari dgn flag Senin..Minggu s/d 31 Des TahunLibur).

import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  CalendarPlus,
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
import { Badge, Button, DatePicker, Dialog, Field, Input, formatCell } from "@/components/ui";
import { ListPagination } from "@/components/crud";
import { IoButtons } from "@/components/io";

const API_PATH = "/setup/day-offs";

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

// format id-ID manual (tanpa Intl) supaya render server & client tidak pernah beda
function fmtTanggalID(value: any): string {
  const s = String(value ?? "").slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return formatCell(value);
  return `${Number(m[3])} ${MONTHS_ID[Number(m[2]) - 1]} ${m[1]}`;
}

interface DayOffRow {
  kode: string;
  tanggal_libur: string | null;
  keterangan_libur: string | null;
  status_otorisasi: number | null;
}

const WEEKDAYS = [
  { key: "HariSenin", label: "Senin" },
  { key: "HariSelasa", label: "Selasa" },
  { key: "HariRabu", label: "Rabu" },
  { key: "HariKamis", label: "Kamis" },
  { key: "HariJumat", label: "Jumat" },
  { key: "HariSabtu", label: "Sabtu" },
  { key: "HariMinggu", label: "Minggu" },
];

export default function DayOffsPage() {
  const { ready, level, module } = useModuleLevel(API_PATH);
  const blocked = ready && module !== undefined && level === 0;

  const [rows, setRows] = useState<DayOffRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // dialog Tambah/Edit manual satu tanggal (edit = row with kode-nya)
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DayOffRow | null>(null);
  const [tanggal, setTanggal] = useState("");
  const [keterangan, setKeterangan] = useState("");

  // dialog Generate Otomatis (Automatic.aspx)
  const [genOpen, setGenOpen] = useState(false);
  const [gen, setGen] = useState({
    TanggalMulai: "",
    TanggalAkhir: "",
    TahunLibur: String(new Date().getFullYear()),
    KeteranganLibur: "Hari libur",
  });
  const [flags, setFlags] = useState<Record<string, boolean>>({
    HariSenin: false, HariSelasa: false, HariRabu: false, HariKamis: false,
    HariJumat: false, HariSabtu: true, HariMinggu: true,
  });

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
        query: { q1: search, from: dateFrom, to: dateTo, page, page_size: pageSize },
      });
      setRows(data.rows || []);
      setTotal(Number(data.total ?? (data.rows || []).length));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, search, dateFrom, dateTo, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setTanggal("");
    setKeterangan("");
    setFormOpen(true);
  };

  const openEdit = (row: DayOffRow) => {
    setEditing(row);
    setTanggal(String(row.tanggal_libur ?? "").slice(0, 10));
    setKeterangan(String(row.keterangan_libur ?? ""));
    setFormOpen(true);
  };

  async function saveForm() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (editing) {
        const res = await api(API_PATH, {
          method: "PUT",
          body: { Kode: editing.kode, TanggalLibur: tanggal, KeteranganLibur: keterangan },
        });
        setNotice(
          `Perubahan tersimpan (kode ${res.id_register ?? editing.kode}). ` +
            "Edit me-reset otorisasi — hari libur ini harus diotorisasi ulang."
        );
      } else {
        const res = await api(API_PATH, {
          method: "POST",
          body: { TanggalLibur: tanggal, KeteranganLibur: keterangan },
        });
        setNotice(`Hari libur tersimpan dengan kode ${res.id_register ?? "(otomatis)"}.`);
      }
      setFormOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: DayOffRow) {
    if (
      !(await confirmAction({
        title: "Hapus Hari Libur",
        message: `Hapus hari libur ${fmtTanggalID(row.tanggal_libur)} (${row.kode})?\nCatatan: hari libur dihapus PERMANEN (tabel warisan tanpa soft delete).`,
        confirmLabel: "Hapus",
        danger: true,
      }))
    )
      return;
    setError("");
    setNotice("");
    try {
      await api(`${API_PATH}/${encodeURIComponent(row.kode)}`, { method: "DELETE" });
      setNotice("Hari libur terhapus.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function authorize(row: DayOffRow, status: 0 | 1) {
    if (
      status === 0 &&
      !(await confirmAction({
        title: "Batal Otorisasi",
        message: `Batalkan otorisasi hari libur ${row.kode}?\nData kembali bisa diedit dan dihapus.`,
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

  // kemudahan remake (bukan legacy): otorisasi massal satu tahun ke depan
  async function authorizeAllThisYear() {
    const year = new Date().getFullYear();
    if (
      !(await confirmAction({
        title: "Otorisasi Semua Hari Libur",
        message: `Otorisasi SEMUA hari libur tahun ${year} sekaligus?`,
        confirmLabel: "Otorisasi Semua",
      }))
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api(`${API_PATH}/all/authorize`, { method: "POST", query: { year, status: 1 } });
      setNotice(res?.message || `Hari libur tahun ${year} diautorisasi.`);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body: Record<string, string | number> = {
        TanggalMulai: gen.TanggalMulai,
        TanggalAkhir: gen.TanggalAkhir,
        TahunLibur: Number(gen.TahunLibur) || 0,
        KeteranganLibur: gen.KeteranganLibur,
      };
      for (const w of WEEKDAYS) body[w.key] = flags[w.key] ? 1 : 0;
      const res = await api(`${API_PATH}/generate`, { method: "POST", body });
      setNotice(res?.message || "Generate selesai.");
      setGenOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Hari Libur (Day-Off)</h1>
          <p className="text-sm text-slate-500">
            Kalender hari libur per kantor/cabang — kode tanggal otomatis (YYYYMMDD)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!blocked && level >= 1 && (
            <IoButtons apiPath={API_PATH} label="Hari Libur" allowImport={false} onImported={load} />
          )}
          {level >= 3 && (
            <Button variant="secondary" onClick={authorizeAllThisYear} disabled={busy}>
              <ShieldOff size={16} className="inline -mt-0.5 mr-1 rotate-180" />
              Otorisasi Semua Tahun Ini
            </Button>
          )}
          {level >= 2 && (
            <>
              <Button variant="secondary" onClick={() => setGenOpen(true)}>
                <CalendarPlus size={16} className="inline -mt-0.5 mr-1" />
                Generate Otomatis
              </Button>
              <Button onClick={openCreate}>
                <Plus size={16} className="inline -mt-0.5 mr-1" />
                Tambah
              </Button>
            </>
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
            <div className="flex items-center gap-1.5 text-sm text-slate-500">
              <span>dari</span>
              <DatePicker value={dateFrom} onChange={setDateFrom} className="min-w-36" placeholder="—" />
              <span>s/d</span>
              <DatePicker value={dateTo} onChange={setDateTo} className="min-w-36" placeholder="—" />
            </div>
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
                  <th className="px-3 py-2.5 font-medium">Tanggal</th>
                  <th className="px-3 py-2.5 font-medium">Kode</th>
                  <th className="px-3 py-2.5 font-medium">Keterangan</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                      Tidak ada data.
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.kode} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 whitespace-nowrap">{fmtTanggalID(row.tanggal_libur)}</td>
                    <td className="px-3 py-2 font-mono">{row.kode}</td>
                    <td className="px-3 py-2">{formatCell(row.keterangan_libur)}</td>
                    <td className="px-3 py-2">
                      {Number(row.status_otorisasi ?? 0) === 1 ? (
                        <Badge tone="green">Otorisasi</Badge>
                      ) : (
                        <Badge tone="amber">Belum Otorisasi</Badge>
                      )}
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

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} title={editing ? `Edit Hari Libur ${editing.kode}` : "Tambah Hari Libur"}>
        <div className="space-y-3">
          <Field label="Tanggal Libur" required>
            <DatePicker value={tanggal} onChange={setTanggal} className="w-full" />
          </Field>
          <Field label="Keterangan">
            <Input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} className="w-full" maxLength={300} />
          </Field>
          {editing && (
            <p className="text-xs text-slate-500">
              Kode ikut menyesuaikan tanggal (YYYYMMDD). Menyimpan edit akan{" "}
              <b>membatalkan otorisasi</b> baris ini — otorisasi ulang setelahnya.
            </p>
          )}
          {!editing && (
            <p className="text-xs text-slate-500">
              Kode dibuat otomatis dari tanggal (YYYYMMDD) dan tidak bisa diubah manual.
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button onClick={saveForm} disabled={busy || !tanggal}>
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </Dialog>

      <Dialog open={genOpen} onClose={() => setGenOpen(false)} title="Generate Hari Libur Otomatis">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tanggal Mulai" required>
            <DatePicker value={gen.TanggalMulai} onChange={(v) => setGen({ ...gen, TanggalMulai: v })} className="w-full" />
          </Field>
          <Field label="Tanggal Akhir (opsional)">
            <DatePicker value={gen.TanggalAkhir} onChange={(v) => setGen({ ...gen, TanggalAkhir: v })} className="w-full" />
          </Field>
          <Field label="Tahun (s/d 31 Des)">
            <Input
              type="number"
              value={gen.TahunLibur}
              onChange={(e) => setGen({ ...gen, TahunLibur: e.target.value })}
              className="w-full"
            />
          </Field>
          <Field label="Keterangan Libur">
            <Input value={gen.KeteranganLibur} onChange={(e) => setGen({ ...gen, KeteranganLibur: e.target.value })} className="w-full" maxLength={300} />
          </Field>
        </div>

        <p className="text-xs text-slate-500 mt-3">
          Tanggal Akhir terisi → <b>semua</b> tanggal di rentang jadi hari libur (flag hari diabaikan).
          Tanggal Akhir kosong → hanya hari terpilih di bawah, sejak Tanggal Mulai s/d 31 Des tahun di atas.
        </p>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
          {WEEKDAYS.map((w) => (
            <label key={w.key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!!flags[w.key]}
                onChange={(e) => setFlags({ ...flags, [w.key]: e.target.checked })}
              />
              {w.label}
            </label>
          ))}
        </div>

        <p className="text-xs text-slate-400 mt-3">
          Tanggal yang sudah terdaftar dilewati (tidak dobel). Setiap hari libur hasil generate
          masih harus diotorisasi.
        </p>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setGenOpen(false)}>
            Batal
          </Button>
          <Button onClick={generate} disabled={busy || !gen.TanggalMulai}>
            {busy ? "Memproses..." : "Generate"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
