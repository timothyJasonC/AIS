"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw, Search, Pencil, Trash2, BadgeCheck, ShieldOff, ShieldX, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { fieldCol } from "@/lib/keymap";
import { recordHref } from "@/lib/slug";
import { Button, DatePicker, Dialog, Field, Input, Select, StatusBadges, formatCell } from "@/components/ui";
import { SearchSelect } from "@/components/search_select";
import { IoButtons } from "@/components/io";

export interface Option {
  value: string;
  label: string;
}

export interface FieldDef {
  key: string; // SP parameter name (PascalCase)
  dataKey?: string; // list-row key override for edit prefill (when spKeyToCol(key) doesn't match the display row)
  label: string;
  type?: "text" | "number" | "date" | "select" | "textarea" | "checkbox";
  required?: boolean;
  half?: boolean;
  options?: Option[];
  refCode?: string; // load options from /setup/refs?code=XXXX (kept eager: tiny lists)
  // Loaded lazily by SearchSelect (debounced q1 fetch) — never preloaded whole.
  // query is forwarded as extraQuery (e.g. { field2: "All" } to include inactive).
  optionsFrom?: { path: string; value: string; label: string; query?: Record<string, string> };
  // Picker whose source list depends on another field's value — documents like
  // transaction_invoice reference either SO or DO (ReferenceFormType decides).
  // While the discriminator is empty the picker renders disabled with a hint.
  dynamicFrom?: {
    field: string; // discriminator FieldDef key (read from current form values)
    map: Record<string, { path: string; value: string; label: string }>;
  };
  hideInForm?: boolean;
  // Render only while ANOTHER field holds one of these values (e.g. the stock
  // fields of the item form only make sense for ItemType = Inventory Part).
  showIf?: { field: string; in: string[] };
  readOnly?: boolean;
  // Field hanya relevan saat merekam yang SUDAH ada (mis. "Stok Saat Ini" —
  // ubahnya memicu Item Adjustment otomatis di BE, mustahil waktu create).
  editOnly?: boolean;
  // Field is derived automatically (line-item / grand totals). The form shows
  // it read-only with an "otomatis" hint — the BE recomputes it server-side as
  // the single source of truth, so manual entry is not honored.
  auto?: boolean;
}

export interface ColumnDef {
  key: string; // snake_case column from display SP result
  label: string;
  className?: string;
  render?: (row: any) => React.ReactNode;
}

export function spKeyToCol(key: string): string {
  return key
    .replace(/^(ID)(?=[A-Z][a-z])/, "id_")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();
}

// Prefill map for edit forms (list dialog AND RecordDetail inline edit):
// candidates = explicit dataKey, the backend params.py mirror map (fe/lib/keymap
// — e.g. ItemName -> nama_item), the naive camel guess, then the raw key.
export function buildEditValues(
  formFields: FieldDef[],
  row: any,
  table?: string,
): Record<string, string> {
  const init: Record<string, string> = {};
  for (const f of formFields) {
    const candidates = [f.dataKey, fieldCol(f.key, table), spKeyToCol(f.key), f.key];
    let v: any;
    for (const col of candidates) {
      if (col && row[col] !== undefined && row[col] !== null) { v = row[col]; break; }
    }
    if (v !== undefined) init[f.key] = String(v);
    if (f.type === "checkbox") init[f.key] = String(Number(v ?? 1));
  }
  return init;
}

// refCode option lists stay eager (refs are tiny). optionsFrom sources are NOT
// preloaded anymore — SearchSelect fetches them lazily (top rows on open,
// debounced q1 search while typing), so big masters never dump 200 rows.
function useOptions(fields: FieldDef[]) {
  const codes = Array.from(new Set(fields.filter((f) => f.refCode).map((f) => f.refCode!)));
  const [opts, setOpts] = useState<Record<string, Option[]>>({});
  useEffect(() => {
    if (!codes.length) return;
    Promise.all(codes.map((c) => api(`/setup/refs?code=${c}`).then((r) => [c, r.rows] as const)))
      .then((pairs) => {
        const m: Record<string, Option[]> = {};
        for (const [key, rows] of pairs) {
          m[key] = (rows || []).map((r: any) => ({ value: r.Kode ?? r.kode, label: r.Keterangan ?? r.keterangan }));
        }
        setOpts(m);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codes.join(",")]);
  return opts;
}

export function FormRenderer({
  fields,
  values,
  setValues,
  row,
  editing,
}: {
  fields: FieldDef[];
  values: Record<string, string>;
  setValues: (v: Record<string, string>) => void;
  row?: any | null; // row being edited, best-effort prefill label source for SearchSelect
  editing?: boolean; // true saat edit record (bukan create) — unlock field editOnly
}) {
  const refOpts = useOptions(fields);
  return (
    // mobile: satu kolom penuh (input tidak sempit); sm+ kembali dua kolom
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        if (f.hideInForm) return null;
        if (f.editOnly && !editing) return null;
        if (f.showIf && !f.showIf.in.includes((values[f.showIf.field] ?? "").trim())) return null;
        const span = f.half ? "" : "sm:col-span-2";
        const val = values[f.key] ?? "";
        const set = (v: string) => setValues({ ...values, [f.key]: v });
        let input: React.ReactNode;
        if (f.type === "checkbox") {
          input = (
            <label className="flex items-center gap-2 pt-1">
              <input type="checkbox" checked={val === "1"} disabled={f.readOnly || f.auto} onChange={(e) => set(e.target.checked ? "1" : "0")} />
              <span className="text-sm">Aktif</span>
            </label>
          );
        } else if (f.dynamicFrom) {
          const sel = f.dynamicFrom.map[(values[f.dynamicFrom.field] ?? "").trim()];
          input = sel ? (
            <SearchSelect
              key={sel.path}
              fetchPath={sel.path}
              valueKey={sel.value}
              labelKey={sel.label}
              value={val}
              onChange={set}
              className="w-full"
            />
          ) : (
            <Select value="" onChange={() => {}} disabled className="w-full">
              <option value="">— pilih tipe referensi dulu —</option>
            </Select>
          );
        } else if (f.type === "select" && f.optionsFrom) {
          // Big master-data list: lazy debounced search picker, never preloaded
          const of = f.optionsFrom;
          // best-effort prefill: grid/detail rows often carry the decorated
          // display-name column right next to the FK value (e.g. nama_customer)
          const rawHint = row ? row[of.label] : undefined;
          const hint =
            rawHint !== undefined && rawHint !== null && String(rawHint) !== "" ? String(rawHint) : undefined;
          input = (
            <SearchSelect
              fetchPath={of.path}
              valueKey={of.value}
              labelKey={of.label}
              extraQuery={of.query}
              value={val}
              onChange={set}
              initialLabel={hint}
              disabled={f.readOnly}
              className="w-full"
            />
          );
        } else if (f.type === "select") {
          // static option lists + preloaded refCode lists stay plain Select
          const options = f.options ?? refOpts[f.refCode ?? ""] ?? [];
          input = (
            <Select value={val} onChange={(e) => set(e.target.value)} disabled={f.readOnly}>
              <option value="">— pilih —</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} ({o.value})
                </option>
              ))}
            </Select>
          );
        } else if (f.type === "textarea") {
          input = (
            <textarea
              className={`w-full border border-slate-300 rounded-md px-3 py-2 text-sm ${f.readOnly ? "bg-slate-50 text-slate-600" : ""}`}
              rows={3} value={val} readOnly={f.readOnly}
              onChange={(e) => set(e.target.value)}
            />
          );
        } else if (f.type === "date") {
          input = <DatePicker value={val} onChange={set} disabled={f.readOnly} className="w-full" />;
        } else {
          input = (
            <Input
              type={f.type === "number" ? "number" : "text"}
              value={val}
              onChange={(e) => set(e.target.value)}
              readOnly={f.readOnly || f.auto}
              className={`w-full ${f.auto || f.readOnly ? "bg-slate-50 text-slate-600" : ""}`}
              placeholder={f.auto && val === "" ? "terisi otomatis" : undefined}
            />
          );
        }
        return (
          <div key={f.key} className={span}>
            <Field label={f.auto ? `${f.label} (otomatis)` : f.label} required={f.required && !f.auto}>
              {input}
            </Field>
          </div>
        );
      })}
    </div>
  );
}

const PAGE_SIZES = [10, 25, 50, 100];

export function ListPagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between bg-white rounded-lg border border-slate-200 px-4 py-2.5">
      <div className="flex items-center gap-2 text-sm text-slate-600">
        <span>
          Halaman <b className="text-slate-800">{page}</b> dari <b className="text-slate-800">{totalPages}</b>
          <span className="text-slate-400"> ({total} data)</span>
        </span>
      </div>
      <div className="flex items-center gap-2">
        <label className="text-xs text-slate-500">Baris/hal</label>
        <Select value={String(pageSize)} onChange={(e) => onPageSize(Number(e.target.value))} className="py-1.5">
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </Select>
        <Button
          size="sm"
          variant="secondary"
          disabled={page <= 1}
          onClick={() => onPage(Math.max(1, page - 1))}
        >
          <ChevronLeft size={14} className="inline -mt-0.5" /> Prev
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={page >= totalPages}
          onClick={() => onPage(Math.min(totalPages, page + 1))}
        >
          Next <ChevronRight size={14} className="inline -mt-0.5" />
        </Button>
      </div>
    </div>
  );
}

export function EntityCrudPage({
  title,
  description,
  apiPath,
  idParam,
  listQuery = {},
  columns,
  formFields,
  canCreate = true,
  canUpdate = true,
  canDelete = true,
  canAuthorize = true,
  io = "both",
  table,
  detailBase,
  detailNameKey,
}: {
  title: string;
  description?: string;
  apiPath: string;
  idParam: string;
  listQuery?: Record<string, string>;
  columns: ColumnDef[];
  formFields: FieldDef[];
  canCreate?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
  canAuthorize?: boolean;
  table?: string; // snake_case entity name — unlocks keymap EXCEPTIONS for prefill
  detailBase?: string; // e.g. "/items" — first column becomes an Odoo-style slug link
  detailNameKey?: string; // row column carrying the display name for the slug
  io?: "both" | "export" | "none"; // Import/Export buttons (BE registry /io/*); default both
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
  const [editing, setEditing] = useState<any | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // module ACL (lib/access mirrors core/access.py): read shows the grid,
  // write unlocks create/edit/delete/import, authorize unlocks the approval
  // buttons. Purely cosmetic — the BE middleware answers 403 anyway.
  const { ready, level, module } = useModuleLevel(apiPath);
  const blocked = ready && module !== undefined && level === 0;
  const effCreate = canCreate && level >= 2;
  const effUpdate = canUpdate && level >= 2;
  const effDelete = canDelete && level >= 2;
  const effAuthorize = canAuthorize && level >= 3;
  const effIo: "both" | "export" | "none" =
    io === "none" || level < 1 ? "none" : io === "both" && level >= 2 ? "both" : "export";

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

  const openCreate = () => {
    const init: Record<string, string> = {};
    for (const f of formFields) {
      if (f.type === "checkbox") init[f.key] = "1";
    }
    setValues(init);
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (row: any) => {
    setValues(buildEditValues(formFields, row, table));
    setEditing(row);
    setFormOpen(true);
  };

  async function save() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = {};
      for (const f of formFields) {
        if (f.hideInForm) continue;
        if ((values[f.key] ?? "") === "" && !editing) continue;
        body[f.key] = values[f.key] ?? "";
      }
      if (editing) {
        await api(apiPath, { method: "PUT", body });
        setNotice("Perubahan tersimpan.");
      } else {
        const res = await api(apiPath, { method: "POST", body });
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

  async function remove(row: any) {
    const id = row[idParam.toLowerCase()] ?? row[spKeyToCol(idParam)] ?? row[idParam];
    if (!(await confirmAction({ title: "Hapus Data", message: `Hapus ${id}?`, confirmLabel: "Hapus", danger: true }))) return;
    try {
      await api(`${apiPath}/${id}`, { method: "DELETE" });
      setNotice("Terhapus.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function authorize(row: any, status: 0 | 1 = 1) {
    const id = row[idParam.toLowerCase()] ?? row[spKeyToCol(idParam)] ?? row[idParam];
    if (status === 0 && !(await confirmAction({ title: "Batal Otorisasi", message: `Batalkan otorisasi ${id}?\nData kembali bisa diedit dan dihapus.`, confirmLabel: "Batal Otorisasi", danger: true }))) return;
    try {
      const res = await api(`${apiPath}/${id}/authorize`, { method: "POST", body: { status } });
      setNotice(res?.message || (status === 1 ? "Terautorisasi." : "Otorisasi dibatalkan."));
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  const showNotice = useMemo(() => notice, [notice]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{title}</h1>
          {description && <p className="text-sm text-slate-500">{description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {effIo !== "none" && (
            <IoButtons
              apiPath={apiPath}
              label={title}
              query={{ q1: search, ...listQuery }}
              allowImport={effIo === "both"}
              onImported={load}
            />
          )}
          {effCreate && (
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
          Anda tidak punya akses ke modul ini. Hubungi administrator untuk
          mendapatkan hak akses (menu Setup &gt; Users).
        </div>
      ) : (
      <>
      <div className="flex gap-2">
        <div className="relative flex-1 max-w-md">
          <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
          <Input
            className="pl-9 w-full"
            placeholder="Cari..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runSearch()}
          />
        </div>
        <Button variant="secondary" onClick={load}>
          <RefreshCw size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Muat
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {showNotice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{showNotice}</p>}

      <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              {columns.map((c) => (
                <th key={c.key} className={`px-3 py-2.5 font-medium ${c.className ?? ""}`}>
                  {c.label}
                </th>
              ))}
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={columns.length + 2} className="px-3 py-8 text-center text-slate-400">
                  Tidak ada data.
                </td>
              </tr>
            )}
            {rows.map((row, i) => {
              const rowId = row[idParam.toLowerCase()] ?? row[spKeyToCol(idParam)] ?? row[idParam];
              return (
              <tr key={i} className="border-b border-slate-100 hover:bg-slate-50">
                {columns.map((c, ci) => (
                  <td key={c.key} className={`px-3 py-2 ${c.className ?? ""}`}>
                    {ci === 0 && detailBase && rowId ? (
                      <Link
                        href={recordHref(detailBase, rowId, detailNameKey ? row[detailNameKey] : undefined)}
                        className="text-brand-700 hover:underline font-medium"
                      >
                        {formatCell(row[c.key], c.key)}
                      </Link>
                    ) : c.render ? (
                      c.render(row)
                    ) : (
                      formatCell(row[c.key], c.key)
                    )}
                  </td>
                ))}
                <td className="px-3 py-2">
                  <StatusBadges row={row} />
                </td>
                <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                  {effAuthorize && Number(row.status_otorisasi ?? 0) === 0 && (
                    <Button size="sm" variant="secondary" onClick={() => authorize(row, 1)}>
                      <BadgeCheck size={13} className="inline -mt-0.5 mr-1" /> Otorisasi
                    </Button>
                  )}
                  {effAuthorize && Number(row.status_otorisasi ?? 0) === 1 && (
                    <Button size="sm" variant="ghost" title="Batal Otorisasi" onClick={() => authorize(row, 0)}>
                      <ShieldOff size={13} className="inline -mt-0.5 text-amber-600" />
                    </Button>
                  )}
                  {effUpdate && (
                    // Entity dengan halaman record (detailBase): edit terjadi di
                    // slug page (inline), bukan dialog list — pencil hanya
                    // membawa ke sana dengan ?edit=1 supaya mode edit aktif.
                    detailBase && rowId ? (
                      <Link
                        href={`${recordHref(detailBase, rowId, detailNameKey ? row[detailNameKey] : undefined)}?edit=1`}
                      >
                        <Button size="sm" variant="ghost" title="Edit di halaman item">
                          <Pencil size={13} className="inline -mt-0.5" />
                        </Button>
                      </Link>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => openEdit(row)}>
                        <Pencil size={13} className="inline -mt-0.5" />
                      </Button>
                    )
                  )}
                  {effDelete && (
                    <Button size="sm" variant="ghost" onClick={() => remove(row)}>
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

      <Dialog open={formOpen} onClose={() => setFormOpen(false)} title={editing ? `Edit ${title}` : `Tambah ${title}`} wide>
        {/* row=editing lets SearchSelect prefills show decorated names from the list row */}
        <FormRenderer fields={formFields} values={values} setValues={setValues} row={editing} editing={Boolean(editing)} />
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
