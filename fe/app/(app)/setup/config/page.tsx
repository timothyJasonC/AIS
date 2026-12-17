"use client";

// Parameter Sistem — port layar legacy Pages/Setup/GlobalParam.aspx (menu 00019).
// BE: be/app/routers/sysconfig.py (tabel system_config; PK id_kantor+kode,
// kantor-scoped murni tanpa cabang). Tabel ini TIDAK punya status_data/
// status_aktif/status_otorisasi -> tanpa badge status & tanpa otorisasi, dan
// hapus bersifat PERMANEN (hard delete, keputusan sama seperti day-off).
// Deviasi yang disetujui: legacy cuma bisa EDIT baris existing (tabelnya di
// lapangan kosong selamanya) — remake CRUD penuh; kode tetap identifier dan
// tidak bisa diganti nama (persis legacy).

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, RefreshCw, Search, ShieldX, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { Button, Dialog, Field, Input, formatCell } from "@/components/ui";
import { ListPagination } from "@/components/crud";

const API = "/setup/config";

interface ConfigRow {
  kode: string;
  description: string | null;
  numval_1: number | null;
  numval_2: number | null;
  textval_1: string | null;
  textval_2: string | null;
  decimalval_1: number | null;
  decimalval_2: number | null;
}

// semua field form disimpan sebagai string (input terkendali); kosong berarti 0
const EMPTY_FORM = {
  kode: "",
  description: "",
  numval_1: "",
  numval_2: "",
  textval_1: "",
  textval_2: "",
  decimalval_1: "",
  decimalval_2: "",
};

function toInt(v: string): number {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : 0; // persis legacy: int.TryParse gagal -> 0
}

function toNum(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0; // decimal.TryParse gagal -> 0
}

export default function SysConfigPage() {
  const { ready, level, module } = useModuleLevel(API);
  const blocked = ready && module !== undefined && level === 0;

  const [rows, setRows] = useState<ConfigRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ConfigRow | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  const load = useCallback(async () => {
    if (blocked) {
      setRows([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await api(`${API}/rows`, { query: { q1: search, page, page_size: pageSize } });
      setRows(data.rows || []);
      setTotal(Number(data.total ?? (data.rows || []).length));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, search, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key: keyof typeof EMPTY_FORM) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM });
    setFormOpen(true);
  };

  const openEdit = (row: ConfigRow) => {
    setEditing(row);
    setForm({
      kode: row.kode,
      description: String(row.description ?? ""),
      numval_1: row.numval_1 == null ? "" : String(row.numval_1),
      numval_2: row.numval_2 == null ? "" : String(row.numval_2),
      textval_1: String(row.textval_1 ?? ""),
      textval_2: String(row.textval_2 ?? ""),
      decimalval_1: row.decimalval_1 == null ? "" : String(row.decimalval_1),
      decimalval_2: row.decimalval_2 == null ? "" : String(row.decimalval_2),
    });
    setFormOpen(true);
  };

  async function saveForm() {
    setBusy(true);
    setError("");
    setNotice("");
    // key DB-name persis (snake_case) supaya heuristik map_payload BE lolos
    const body = {
      kode: editing ? editing.kode : form.kode.trim(),
      description: form.description,
      numval_1: toInt(form.numval_1),
      numval_2: toInt(form.numval_2),
      textval_1: form.textval_1,
      textval_2: form.textval_2,
      decimalval_1: toNum(form.decimalval_1),
      decimalval_2: toNum(form.decimalval_2),
    };
    try {
      if (editing) {
        await api(API, { method: "PUT", body });
        setNotice(`Perubahan parameter ${editing.kode} tersimpan.`);
      } else {
        const res = await api(API, { method: "POST", body });
        setNotice(`Parameter ${res.id_register ?? body.kode} dibuat.`);
      }
      setFormOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: ConfigRow) {
    if (
      !(await confirmAction({
        title: "Hapus Parameter",
        message: `Hapus parameter "${row.kode}"?\nCatatan: baris dihapus PERMANEN (tabel warisan tanpa soft delete).`,
        confirmLabel: "Hapus",
        danger: true,
      }))
    )
      return;
    setError("");
    setNotice("");
    try {
      await api(`${API}/${encodeURIComponent(row.kode)}`, { method: "DELETE" });
      setNotice("Parameter terhapus.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Parameter Sistem</h1>
          <p className="text-sm text-slate-500">
            Parameter global per kantor (system_config) — nilai angka/teks/desimal dipakai modul lain
          </p>
        </div>
        {level >= 2 && !blocked && (
          <Button onClick={openCreate}>
            <Plus size={16} className="inline -mt-0.5 mr-1" />
            Tambah
          </Button>
        )}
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
                placeholder="Cari kode / deskripsi..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (page !== 1 ? setPage(1) : load())}
              />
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
                  <th className="px-3 py-2.5 font-medium">Kode</th>
                  <th className="px-3 py-2.5 font-medium">Deskripsi</th>
                  <th className="px-3 py-2.5 font-medium text-right">Angka 1</th>
                  <th className="px-3 py-2.5 font-medium text-right">Angka 2</th>
                  <th className="px-3 py-2.5 font-medium">Teks 1</th>
                  <th className="px-3 py-2.5 font-medium">Teks 2</th>
                  <th className="px-3 py-2.5 font-medium text-right">Desimal 1</th>
                  <th className="px-3 py-2.5 font-medium text-right">Desimal 2</th>
                  <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={9} className="px-3 py-8 text-center text-slate-400">
                      Tidak ada data. {level >= 2 && "Klik Tambah untuk membuat parameter pertama."}
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.kode} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono whitespace-nowrap">{row.kode}</td>
                    <td className="px-3 py-2">{formatCell(row.description)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(row.numval_1)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(row.numval_2)}</td>
                    <td className="px-3 py-2">{formatCell(row.textval_1)}</td>
                    <td className="px-3 py-2">{formatCell(row.textval_2)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(row.decimalval_1)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(row.decimalval_2)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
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

      <Dialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Parameter ${editing.kode}` : "Tambah Parameter"}
        wide
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kode" required>
            <Input
              value={form.kode}
              onChange={set("kode")}
              className="w-full font-mono"
              maxLength={30}
              disabled={!!editing}
              placeholder="mis. SALES_AUTO_CLOSE"
            />
          </Field>
          <Field label="Deskripsi">
            <Input value={form.description} onChange={set("description")} className="w-full" maxLength={300} />
          </Field>
          <Field label="Angka 1 (numval_1)">
            <Input type="number" step="1" value={form.numval_1} onChange={set("numval_1")} className="w-full" />
          </Field>
          <Field label="Angka 2 (numval_2)">
            <Input type="number" step="1" value={form.numval_2} onChange={set("numval_2")} className="w-full" />
          </Field>
          <Field label="Teks 1 (textval_1)">
            <Input value={form.textval_1} onChange={set("textval_1")} className="w-full" maxLength={300} />
          </Field>
          <Field label="Teks 2 (textval_2)">
            <Input value={form.textval_2} onChange={set("textval_2")} className="w-full" maxLength={300} />
          </Field>
          <Field label="Desimal 1 (decimalval_1)">
            <Input type="number" step="0.01" value={form.decimalval_1} onChange={set("decimalval_1")} className="w-full" />
          </Field>
          <Field label="Desimal 2 (decimalval_2)">
            <Input type="number" step="0.01" value={form.decimalval_2} onChange={set("decimalval_2")} className="w-full" />
          </Field>
        </div>
        <p className="text-xs text-slate-500 mt-3">
          Kolong angka kosong dihitung 0 (persis perilaku legacy).
          {editing
            ? " Kode adalah identifier baris — tidak bisa diganti; simpan untuk mengubah nilainya saja."
            : " Kode unik per kantor dan tidak bisa diubah setelah dibuat."}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button onClick={saveForm} disabled={busy || (!editing && !form.kode.trim())}>
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
