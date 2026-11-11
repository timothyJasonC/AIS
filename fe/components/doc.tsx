"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Search, Trash2, BadgeCheck, ShieldOff, ShieldX, ArrowLeft } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { Button, Dialog, Field, Input, Select, StatusBadges, formatCell } from "@/components/ui";
import { ColumnDef, FieldDef, FormRenderer, ListPagination, spKeyToCol } from "@/components/crud";
import { IoButtons } from "@/components/io";

// FormRenderer is defined inside crud.tsx but not exported; re-declare a minimal
// version here to avoid circular churn. It renders FieldDef[] to inputs.
// All header/line-item pickers (master-data optionsFrom -> SearchSelect,
// date -> DatePicker) are swapped centrally inside crud.tsx's FormRenderer;
// `row` is the opened document so SearchSelect prefills can read its
// decorated name columns (nama_customer, warehouse_name, ...).
export function DocForm({
  fields,
  values,
  setValues,
  row,
}: {
  fields: FieldDef[];
  values: Record<string, string>;
  setValues: (v: Record<string, string>) => void;
  row?: any | null;
}) {
  return <FormRenderer fields={fields} values={values} setValues={setValues} row={row} />;
}

export function DocPage({
  title,
  apiPath,
  idParam,
  listQuery = {},
  headerColumns,
  headerFields,
  detailFields = [],
  detailColumns = [],
  canAuthorize = true,
}: {
  title: string;
  apiPath: string;
  idParam: string;
  listQuery?: Record<string, string>;
  headerColumns: ColumnDef[];
  headerFields: FieldDef[];
  detailFields?: FieldDef[];
  detailColumns?: ColumnDef[];
  canAuthorize?: boolean;
}) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const [selected, setSelected] = useState<any | null>(null); // opened document
  const [details, setDetails] = useState<any[]>([]);
  const [detailValues, setDetailValues] = useState<Record<string, string>>({});

  // module ACL (lib/access mirrors core/access.py) — cosmetic gate; the BE
  // middleware answers 403 for anything beyond the user's level anyway.
  const { ready, level, module } = useModuleLevel(apiPath);
  const blocked = ready && module !== undefined && level === 0;
  const effWrite = level >= 2;
  const effAuth = canAuthorize && level >= 3;

  const load = useCallback(async () => {
    if (blocked) {
      setRows([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await api(apiPath, { query: { ...listQuery, q1: search, page, page_size: pageSize } });
      setRows(data.rows || []);
      setTotal(Number(data.total ?? (data.rows || []).length));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiPath, JSON.stringify(listQuery), search, page, pageSize, blocked]);

  useEffect(() => {
    load();
  }, [load]);

  // search always restarts at page 1
  const runSearch = () => {
    if (page !== 1) setPage(1);
    else load();
  };

  const docId = (row: any) => row[idParam.toLowerCase()] ?? row[spKeyToCol(idParam)] ?? row[idParam];

  // The list endpoint only SELECTs the grid's slim projection, so the header
  // edit form is prefilled from the full row via GET {apiPath}/{id}.
  const fetchHeader = async (id: any): Promise<any | null> => {
    try {
      const data = await api(`${apiPath}/${id}`);
      return (data.rows || [])[0] ?? null;
    } catch {
      return null;
    }
  };

  const openDetails = async (row: any) => {
    setNotice("");
    const full = (await fetchHeader(docId(row))) ?? row;
    setSelected(full);
    const init: Record<string, string> = {};
    for (const f of headerFields) {
      const v = full[f.key] ?? full[f.dataKey ?? spKeyToCol(f.key)];
      if (v !== undefined && v !== null) init[f.key] = String(v);
      if (f.type === "checkbox") init[f.key] = String(Number(v ?? 1));
    }
    setValues(init);
    try {
      const d = await api(`${apiPath}/${docId(row)}/details`);
      setDetails(d.rows || []);
    } catch (e: any) {
      setDetails([]);
      setError(e.message);
    }
  };

  const reloadDetails = async () => {
    if (!selected) return;
    try {
      const d = await api(`${apiPath}/${docId(selected)}/details`);
      setDetails(d.rows || []);
    } catch {
      setDetails([]);
    }
  };

  function openCreate() {
    const init: Record<string, string> = {};
    for (const f of headerFields) {
      if (f.type === "checkbox") init[f.key] = "1";
    }
    setValues(init);
    setFormOpen(true);
  }

  async function createHeader() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = {};
      for (const f of headerFields) {
        if ((values[f.key] ?? "") === "") continue;
        body[f.key] = values[f.key];
      }
      const res = await api(apiPath, { method: "POST", body });
      setFormOpen(false);
      setNotice(`Dokumen ${res.id_register} dibuat — sekarang tambah detail item.`);
      await load();
      if (res.id_register) {
        const full = await fetchHeader(res.id_register);
        openDetails(full ?? { [idParam.toLowerCase()]: res.id_register });
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveHeader() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = { [idParam]: docId(selected) };
      for (const f of headerFields) {
        if ((values[f.key] ?? "") === "") continue;
        body[f.key] = values[f.key];
      }
      await api(apiPath, { method: "PUT", body });
      setNotice("Header tersimpan.");
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addDetail() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = {};
      for (const f of detailFields) {
        if ((detailValues[f.key] ?? "") === "") continue;
        body[f.key] = detailValues[f.key];
      }
      await api(`${apiPath}/${docId(selected)}/details`, { method: "POST", body });
      setDetailValues({});
      setNotice("Detail ditambahkan.");
      await reloadDetails();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function clearDetails() {
    if (!(await confirmAction({ title: "Kosongkan Detail", message: "Hapus SEMUA baris detail dokumen ini?", confirmLabel: "Kosongkan Detail", danger: true }))) return;
    try {
      await api(`${apiPath}/${docId(selected)}/details`, { method: "DELETE" });
      setNotice("Detail dikosongkan.");
      await reloadDetails();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function authorize(status: 0 | 1 = 1) {
    if (status === 0 &&
        !(await confirmAction({
          title: "Batal Otorisasi",
          message: `Batalkan otorisasi ${title} ${docId(selected)}?\nDokumen terbuka lagi untuk diedit` +
            (/invoices?$/.test(apiPath) ? " dan jurnal GL otomatisnya ikut dibatalkan." : "."),
          confirmLabel: "Batal Otorisasi",
          danger: true,
        }))) {
      return;
    }
    try {
      const res = await api(`${apiPath}/${docId(selected)}/authorize`, { method: "POST", body: { status } });
      if (status === 1) {
        setNotice(res?.message || "Dokumen diautorisasi.");
        setSelected(null);
      } else {
        // stay on the record so the (now editable) form is immediately usable
        setNotice(res?.message || "Otorisasi dibatalkan.");
        const full = await fetchHeader(docId(selected));
        setSelected(full ?? selected);
      }
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function remove() {
    if (!(await confirmAction({ title: "Hapus Dokumen", message: `Hapus dokumen ${title} ${docId(selected)}?`, confirmLabel: "Hapus Dokumen", danger: true }))) return;
    try {
      await api(`${apiPath}/${docId(selected)}`, { method: "DELETE" });
      setNotice("Dokumen dihapus.");
      setSelected(null);
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  // ---- document detail view ----
  if (selected) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" onClick={() => setSelected(null)}>
              <ArrowLeft size={15} className="inline -mt-0.5" /> Kembali
            </Button>
            <h1 className="text-xl font-bold">
              {title} {docId(selected)}
            </h1>
            <StatusBadges row={selected} />
          </div>
          <div className="space-x-2">
            {effAuth && Number(selected.status_otorisasi ?? 0) === 0 && (
              <Button onClick={() => authorize(1)}>
                <BadgeCheck size={15} className="inline -mt-0.5 mr-1" /> Otorisasi
              </Button>
            )}
            {effAuth && Number(selected.status_otorisasi ?? 0) === 1 && (
              // legacy lock: authorized docs reject edit/detail/delete — the way
              // in is un-authorizing first (invoices also void their auto GL)
              <Button variant="secondary" onClick={() => authorize(0)}>
                <ShieldOff size={15} className="inline -mt-0.5 mr-1" /> Batal Otorisasi
              </Button>
            )}
            {effWrite && (
              <Button variant="danger" onClick={remove}>
                <Trash2 size={15} className="inline -mt-0.5 mr-1" /> Hapus Dokumen
              </Button>
            )}
          </div>
        </div>

        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
        {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

        <div className="bg-white rounded-lg border border-slate-200 p-5">
          <h2 className="font-semibold mb-3">Header</h2>
          <DocForm fields={headerFields} values={values} setValues={setValues} row={selected} />
          {effWrite && (
            <div className="mt-4 flex justify-end">
              <Button onClick={saveHeader} disabled={busy}>
                Simpan Header
              </Button>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">Detail ({details.length} baris)</h2>
            {effWrite && (
              <Button variant="secondary" size="sm" onClick={clearDetails}>
                Kosongkan Detail
              </Button>
            )}
          </div>
          {detailColumns.length > 0 && (
            <div className="overflow-x-auto mb-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                    {detailColumns.map((c) => (
                      <th key={c.key} className="px-3 py-2 font-medium">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {details.length === 0 && (
                    <tr>
                      <td colSpan={detailColumns.length} className="px-3 py-6 text-center text-slate-400">
                        Belum ada detail.
                      </td>
                    </tr>
                  )}
                  {details.map((d, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      {detailColumns.map((c) => (
                        <td key={c.key} className="px-3 py-2">
                          {c.render ? c.render(d) : formatCell(d[c.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {effWrite && detailFields.length > 0 && (
            <>
              <h3 className="text-sm font-semibold text-slate-600 mb-2">Tambah baris detail</h3>
              <DocForm fields={detailFields} values={detailValues} setValues={setDetailValues} />
              <div className="mt-3 flex justify-end">
                <Button onClick={addDetail} disabled={busy}>
                  <Plus size={15} className="inline -mt-0.5 mr-1" /> Tambah Detail
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ---- list view ----
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold">{title}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* documents are export-only: a flat sheet can't carry header+detail
              lines + posting side effects (BE registry marks them allow_import=false) */}
          {level >= 1 && (
            <IoButtons apiPath={apiPath} label={title} query={{ q1: search, ...listQuery }} allowImport={false} onImported={load} />
          )}
          <Button variant="secondary" onClick={load}>
            <RefreshCw size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Muat
          </Button>
          {effWrite && (
            <Button onClick={openCreate}>
              <Plus size={16} className="inline -mt-0.5 mr-1" /> Buat Dokumen
            </Button>
          )}
        </div>
      </div>

      {blocked ? (
        <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-slate-500">
          <ShieldX size={28} className="mx-auto mb-3 text-slate-300" />
          Anda tidak punya akses ke modul ini. Hubungi administrator untuk
          mendapatkan hak akses (menu Setup &gt; Users).
        </div>
      ) : (
      <>
      <div className="relative max-w-md">
        <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
        <Input
          className="pl-9 w-full"
          placeholder="Cari nomor / customer..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && runSearch()}
        />
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

      <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              {headerColumns.map((c) => (
                <th key={c.key} className="px-3 py-2.5 font-medium">
                  {c.label}
                </th>
              ))}
              <th className="px-3 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={headerColumns.length + 1} className="px-3 py-8 text-center text-slate-400">
                  Tidak ada dokumen.
                </td>
              </tr>
            )}
            {rows.map((row, i) => (
              <tr
                key={i}
                className="border-b border-slate-100 hover:bg-brand-50 cursor-pointer"
                onClick={() => openDetails(row)}
              >
                {headerColumns.map((c) => (
                  <td key={c.key} className="px-3 py-2">
                    {c.render ? c.render(row) : formatCell(row[c.key])}
                  </td>
                ))}
                <td className="px-3 py-2">
                  <StatusBadges row={row} />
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

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} title={`Buat ${title}`} wide>
        <DocForm fields={headerFields} values={values} setValues={setValues} />
        <p className="text-xs text-slate-500 mt-3">
          Setelah dokumen dibuat, buka barisnya untuk menambah detail item.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button onClick={createHeader} disabled={busy}>
            {busy ? "Menyimpan..." : "Simpan & Buka Detail"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
