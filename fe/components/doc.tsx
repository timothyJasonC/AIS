"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Plus, RefreshCw, Search, ShieldX } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { Button, Dialog, Input, StatusBadges, formatCell } from "@/components/ui";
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

// ---- line-item auto-math (mirror of the legacy ASP.NET grid calculators) ----
// While the user fills the "add detail row" form, we derive the money columns
// so nobody has to hand-compute them (the user complaint). The BE independently
// recomputes the HEADER totals off the persisted rows (doc_crud._recalc_totals),
// so this is a live preview — TotalPrice/TotalVat/DiscountDecimal land in the
// POST body, then header subtotal/grand/vat come back from the server.
//   gross            = qty × price
//   discount_decimal = discount_percent × gross / 100   (only when % is filled)
//   total_price      = gross − discount_decimal
//   total_vat        = tax_rate × total_price / 100     (0 when no rate)
export const money = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const num = (v?: string) => {
  const n = parseFloat(v ?? "");
  return Number.isFinite(n) ? n : 0;
};

export function applyLineMath(
  v: Record<string, string>,
  fields: FieldDef[],
): Record<string, string> {
  const has = (k: string) => fields.some((f) => f.key === k);
  const out = { ...v };
  // don't fabricate zeros before the user has touched any number column
  const touched = ["Quantity", "Price", "DiscountPercent", "DiscountDecimal"].some(
    (k) => has(k) && (v[k] ?? "") !== "",
  );
  if (!touched) return out;
  const gross = money(num(v.Quantity) * num(v.Price));
  if (has("DiscountDecimal") && (v.DiscountPercent ?? "") !== "") {
    out.DiscountDecimal = String(money((gross * num(v.DiscountPercent)) / 100));
  }
  const dd = num(out.DiscountDecimal ?? v.DiscountDecimal);
  if (has("TotalPrice")) out.TotalPrice = String(money(gross - dd));
  if (has("TotalVat")) {
    const tp = money(gross - dd);
    const tr = num(v.TaxRate);
    out.TotalVat = String(tr > 0 ? money((tp * tr) / 100) : 0);
  }
  return out;
}

// Document-chain copy (the legacy ASP.NET pages fetched the upstream document's
// item rows once you picked its reference — quotation → SO, SO → DO, invoice →
// return, PO → receive item...). Pages opt in via chainSource: after the new
// header is created we fetch the source document's /details and re-POST the
// rows into the new document, carrying every detailField the source row has a
// value for. linkCol injects the upstream relation column when the detail
// table has one (sales_order_item_details.id_sales_quotation etc.). Best-effort:
// a copy failure never voids the created document, it only shows a notice.
export interface ChainSource {
  refField: string; // header FieldDef key holding the source document id
  typeField?: string; // optional discriminator field (ReferenceFormType)
  typeMap?: Record<string, string>; // discriminator value -> source apiPath
  apiPath?: string; // fixed source path (used when no typeField)
  linkCol?: string; // raw snake_case column to inject into every copied line
  // FieldDef key -> extra source columns tried BEFORE the name-derived ones.
  // A delivery_order / receive_item line stores quantity but no money, so the
  // backend decorates those rows with the upstream SO/PO line's values under a
  // prefixed name (so_price / so_tax_rate / po_discount_percent, plus
  // so_default_price / po_default_price from the item's own default). An invoice
  // copied from a DO/RI has nothing else to take a price from.
  lineAlias?: Record<string, string[]>;
}

// Resolve the source row's column for a destination FieldDef — try the declared
// dataKey, the keymap column, then relaxed variants (id_warehouse <-> warehouse
// differ between legacy detail tables). Dipakai juga untuk prefill form edit
// baris/header (doc_detail, invoice_detail) dengan masalah key yang sama.
export function srcValue(src: any, f: FieldDef, extraCols: string[] = []): string | null {
  const guessed = [
    ...extraCols,
    f.dataKey,
    spKeyToCol(f.key),
    f.key.toLowerCase(),
  ].filter(Boolean) as string[];
  const relaxed: string[] = [];
  for (const c of guessed) {
    if (c.startsWith("id_")) relaxed.push(c.slice(3));
    else relaxed.push("id_" + c);
  }
  for (const c of [...guessed, ...relaxed]) {
    const v = src[c];
    if (v !== undefined && v !== null && v !== "") return String(v);
  }
  return null;
}

export function mapSourceLine(
  src: any,
  detailFields: FieldDef[],
  linkCol?: string,
  linkVal?: string,
  lineAlias?: Record<string, string[]>,
): Record<string, string> {
  const body: Record<string, string> = {};
  for (const f of detailFields) {
    const v = srcValue(src, f, lineAlias?.[f.key] ?? []);
    if (v !== null) body[f.key] = v;
  }
  if (linkCol && linkVal) body[linkCol] = linkVal;
  return body;
}

// Where is the upstream document for the current form values? Resolved from
// chainSource (fixed apiPath, or a discriminator typeMap like SO/DO -> path).
export function chainSourcePath(chainSource: ChainSource | undefined, v: Record<string, string>): string | null {
  if (!chainSource) return null;
  if (chainSource.typeField && chainSource.typeMap) {
    return chainSource.typeMap[(v[chainSource.typeField] ?? "").trim()] ?? null;
  }
  return chainSource.apiPath ?? null;
}

// Fetch the source document's detail rows and re-POST them into dstId.
// Returns {copied, failed, total, reason}; never throws per row. Dipakai bersama
// oleh DocPage (salin otomatis saat create) dan DocDetailView (salin manual).
export async function copyChainDetails(
  apiPath: string,
  detailFields: FieldDef[],
  chainSource: ChainSource | undefined,
  srcPath: string,
  srcId: string,
  dstId: string,
) {
  const sd = await api(`${srcPath}/${srcId}/details`);
  const srcRows = (sd.rows || []) as any[];
  let copied = 0;
  let failed = 0;
  let reason = "";
  const wantsPrice = detailFields.some((f) => f.key === "Price");
  for (const s of srcRows) {
    const body = mapSourceLine(s, detailFields, chainSource?.linkCol, srcId,
                               chainSource?.lineAlias);
    if (!body["IDItem"]) {
      // row without an item is not a line item we can recreate (defensive —
      // every chained detail table keys its rows on IDItem)
      failed++;
      continue;
    }
    if (wantsPrice && (body.Price ?? "") === "") {
      // price NOT NULL on the invoice detail table — without a nudge here the
      // row just vanishes behind a raw database error
      failed++;
      reason = `item ${body.IDItem}: harga kosong di ${srcId} dan di master item (isi harga satuan manual di tab Detail)`;
      continue;
    }
    if ((body.TotalPrice ?? "") === "") {
      // the money columns came from the destination's own math, not from the
      // document being copied (a delivery/receipt line has no total either)
      Object.assign(body, applyLineMath(body, detailFields));
    }
    try {
      await api(`${apiPath}/${dstId}/details`, { method: "POST", body });
      copied++;
    } catch (e: any) {
      failed++;
      reason = e.message;
    }
  }
  return { copied, failed, total: srcRows.length, reason };
}

// Konfigurasi satu keluarga dokumen — dipakai bersama oleh DocPage (list +
// create) dan DocDetailView (halaman slug /[id]), supaya field/kolom/chain
// tidak diduplikasi dua tempat.
export interface DocConfig {
  title: string;
  apiPath: string;
  idParam: string;
  listQuery?: Record<string, string>;
  headerColumns: ColumnDef[];
  headerFields: FieldDef[];
  detailFields?: FieldDef[];
  detailColumns?: ColumnDef[];
  // kolom snake_case yang dijumlahkan di footer tabel detail (key -> label utk
  // tooltip). Dipakai halaman sales invoice: Σ total_price/total_vat/item_cost
  // = angka penyusun jurnal JINV (subtotal / PPN / HPP).
  detailTotals?: Record<string, string>;
  canAuthorize?: boolean;
  chainSource?: ChainSource;
  // opt into the BE /{id}/other-fees endpoints (DocSpec.other_fees_table) —
  // SO/PO/invoice pages. The legacy ASP.NET grid had this; the remake FE
  // expose-nya baru sesi 2026-11-13 (BE-nya sudah ada sejak awal).
  otherFees?: boolean;
  // adds an Analytic-account picker to the other-fees form + a name column to
  // the fee grid (sesi 2026-11-18). Only meaningful when the fee table has an
  // id_analytic_account column (PO + invoice); body key IDAnalyticAccount.
  feeAnalytic?: { path: string; valueKey: string; labelKey: string };
  // opt-in info panel rendered at the bottom of the Detail card on the record
  // view, fed the live detail-row form values + header form values (sesi 18:
  // Item Order shows the picked department's month budget — legacy
  // ItemOrder.aspx DisplayDepartmentItem). Return null to render nothing.
  detailExtra?: (detailValues: Record<string, string>,
                 headerValues: Record<string, string>) => ReactNode;
  // Pick-autofill for the detail-row form (sesi 21): fires when the user picks a
  // master-data picker (optionsFrom) inside the add/edit line form; the page
  // returns a patch merged into the live line form (item_transfer: Item ->
  // Unit + Qty Saat Ini from the asal warehouse's stock). Errors are swallowed:
  // autofill is convenience, the manual flow stays fully usable.
  detailPickFill?: (fieldKey: string, pickedValue: string,
                    ctx: { detailValues: Record<string, string>;
                          headerValues: Record<string, string> })
                    => Promise<Record<string, string> | null>;
}

// ---- list + create (detail dokumen hidup di route slug /[id], sesi 35) ------
export function DocPage({
  detailHref,
  ...cfg
}: DocConfig & {
  // Route slug dokumen (mis. /sales/orders/{id}). Klik baris & selesainya
  // create NAVIGATE ke halaman itu (URL bisa di-share/di-refresh).
  detailHref: (id: string) => string;
}) {
  const {
    title, apiPath, idParam, listQuery = {}, headerColumns, headerFields,
    detailFields = [], chainSource,
  } = cfg;
  const router = useRouter();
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

  // module ACL (lib/access mirrors core/access.py) — cosmetic gate; the BE
  // middleware answers 403 for anything beyond the user's level anyway.
  const { ready, level, module } = useModuleLevel(apiPath);
  const blocked = ready && module !== undefined && level === 0;
  const effWrite = level >= 2;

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
      let notice = `Dokumen ${res.id_register} dibuat`;
      // chain copy: if this doc references an upstream doc (quotation/SO/invoice)
      // and the page opted in, pull its item rows across automatically.
      if (res.id_register && chainSource) {
        const srcId = (values[chainSource.refField] ?? "").trim();
        const srcPath = chainSourcePath(chainSource, values);
        if (srcId && srcPath) {
          try {
            const { copied, failed, total, reason } = await copyChainDetails(apiPath, detailFields, chainSource, srcPath, srcId, res.id_register);
            notice += ` — ${copied}/${total} baris disalin dari ${srcId}`;
            if (failed) notice += ` (${failed} gagal${reason ? `: ${reason}` : ""})`;
          } catch (e: any) {
            notice += ` — tapi salin baris dari ${srcId} gagal: ${e.message}`;
          }
        }
      }
      setNotice(`${notice}.`);
      if (res.id_register) router.push(detailHref(res.id_register));
      else await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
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
                onClick={() => router.push(detailHref(docId(row)))}
              >
                {headerColumns.map((c) => (
                  <td key={c.key} className="px-3 py-2">
                    {c.render ? c.render(row) : formatCell(row[c.key], c.key)}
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
          Setelah disimpan, halaman detail dokumen terbuka otomatis untuk menambah baris item.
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
