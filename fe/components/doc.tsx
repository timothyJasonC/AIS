"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Plus, Pencil, RefreshCw, Search, Trash2, BadgeCheck, ShieldOff, ShieldX, ArrowLeft } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { Button, Dialog, Field, Input, Select, StatusBadges, formatCell } from "@/components/ui";
import { ColumnDef, FieldDef, FormRenderer, ListPagination, spKeyToCol } from "@/components/crud";
import { IoButtons } from "@/components/io";
import { SearchSelect } from "@/components/search_select";

const noHeaderAcct = (r: any) => !Number(r.header_status ?? 0);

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
const money = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const num = (v?: string) => {
  const n = parseFloat(v ?? "");
  return Number.isFinite(n) ? n : 0;
};

function applyLineMath(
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
// differ between legacy detail tables).
function srcValue(src: any, f: FieldDef, extraCols: string[] = []): string | null {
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

function mapSourceLine(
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
  chainSource,
  otherFees = false,
  feeAnalytic,
  detailExtra,
  detailPickFill,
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
  // Single-row edit mode (sesi 2026-11-13): id_item of the row being edited;
  // null = "tambah baris baru" mode. The BE keys detail rows on id_item.
  const [editItem, setEditItem] = useState<string | null>(null);

  // other-fees (biaya lain: kirim/instansi/dsb. — akun GL + nominal), only for
  // pages whose DocSpec has other_fees_table (opt-in via the otherFees prop)
  const [fees, setFees] = useState<any[]>([]);
  const [feeValues, setFeeValues] = useState<{ GlAccount: string; Price: string; IDAnalyticAccount?: string }>({ GlAccount: "", Price: "" });
  const emptyFeeVals = () => ({ GlAccount: "", Price: "", ...(feeAnalytic ? { IDAnalyticAccount: "" } : {}) });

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
    setEditItem(null);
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
    if (otherFees) await reloadFees(docId(row));
    else setFees([]);
    setFeeValues(emptyFeeVals());
  };

  const reloadFees = async (id?: any) => {
    const rid = id ?? (selected ? docId(selected) : null);
    if (!otherFees || !rid) return;
    try {
      const d = await api(`${apiPath}/${rid}/other-fees`);
      setFees(d.rows || []);
    } catch {
      setFees([]);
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

  // Refetch the header and patch ONLY the auto-computed (money) fields back
  // into the open form, so after a detail/other-fee mutation the server-side
  // totals show without clobbering whatever else the user is mid-edit on.
  const reloadAutoHeader = async () => {
    if (!selected) return;
    const full = await fetchHeader(docId(selected));
    if (!full) return;
    setSelected(full);
    setValues((prev) => {
      const next = { ...prev };
      for (const f of headerFields) {
        if (!f.auto) continue;
        const v = full[f.key] ?? full[f.dataKey ?? spKeyToCol(f.key)];
        next[f.key] = v === undefined || v === null ? "" : String(v);
      }
      return next;
    });
  };

  // detail-row editor setter that recomputes derived line math on every change,
  // then fires the page's pick-autofill if a master-data picker just changed
  const setDetailAuto = (next: Record<string, string>) => {
    const computed = applyLineMath(next, detailFields);
    setDetailValues(computed);
    if (!detailPickFill) return;
    for (const f of detailFields) {
      if (!f.optionsFrom) continue;
      const v = (computed[f.key] ?? "").trim();
      if (v && v !== (detailValues[f.key] ?? "").trim()) void runPickFill(f.key, v, computed);
    }
  };

  const runPickFill = async (fieldKey: string, picked: string,
                             at: Record<string, string>) => {
    try {
      const patch = await detailPickFill!(fieldKey, picked, {
        detailValues: at,
        headerValues: values,
      });
      if (patch && Object.keys(patch).length)
        setDetailValues((prev) => applyLineMath({ ...prev, ...patch }, detailFields));
    } catch {
      /* autofill gagal = diam saja, user tetap bisa isi manual */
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

  // Where is the upstream document for the current form values? Resolved from
  // chainSource (fixed apiPath, or a discriminator typeMap like SO/DO -> path).
  function chainSourcePath(v: Record<string, string>): string | null {
    if (!chainSource) return null;
    if (chainSource.typeField && chainSource.typeMap) {
      return chainSource.typeMap[(v[chainSource.typeField] ?? "").trim()] ?? null;
    }
    return chainSource.apiPath ?? null;
  }

  // Fetch the source document's detail rows and re-POST them into dstId.
  // Returns {copied, failed}; the source fetch failing surfaces as an error
  // string via the thrown path in the caller. Never throws here per row.
  async function copyDetailsFrom(srcPath: string, srcId: string, dstId: string) {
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
        const srcPath = chainSourcePath(values);
        if (srcId && srcPath) {
          try {
            const { copied, failed, total, reason } = await copyDetailsFrom(srcPath, srcId, res.id_register);
            notice += ` — ${copied}/${total} baris disalin dari ${srcId}`;
            if (failed) notice += ` (${failed} gagal${reason ? `: ${reason}` : ""})`;
          } catch (e: any) {
            notice += ` — tapi salin baris dari ${srcId} gagal: ${e.message}`;
          }
        }
      }
      setNotice(`${notice}.`);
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
      await reloadAutoHeader();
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
      await reloadAutoHeader();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // ---- single detail-row edit / delete (mirror of BE PUT/DELETE .../details/{id_item}) ----
  function startEditDetail(d: any) {
    const init: Record<string, string> = {};
    for (const f of detailFields) {
      const v = d[f.key] ?? d[f.dataKey ?? spKeyToCol(f.key)];
      if (v !== undefined && v !== null) init[f.key] = String(v);
    }
    setDetailValues(init);
    setEditItem(String(d.id_item ?? ""));
    setError("");
  }

  function cancelEditDetail() {
    setEditItem(null);
    setDetailValues({});
  }

  async function saveDetailEdit() {
    if (!editItem) return;
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = {};
      for (const f of detailFields) {
        if (f.key === "IDItem") continue; // key stays in the URL, not the body
        if ((detailValues[f.key] ?? "") === "") continue;
        body[f.key] = detailValues[f.key];
      }
      await api(`${apiPath}/${docId(selected)}/details/${encodeURIComponent(editItem)}`,
        { method: "PUT", body });
      cancelEditDetail();
      setNotice("Baris detail diperbarui.");
      await reloadDetails();
      await reloadAutoHeader();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteDetailRow(d: any) {
    const key = String(d.id_item ?? "");
    if (!key) return;
    if (!(await confirmAction({
      title: "Hapus Baris Detail",
      message: `Hapus baris item ${key}${d.nama_item ? ` (${d.nama_item})` : ""} dari dokumen ini?\nTotal header dihitung ulang otomatis.`,
      confirmLabel: "Hapus Baris",
      danger: true,
    }))) return;
    try {
      await api(`${apiPath}/${docId(selected)}/details/${encodeURIComponent(key)}`, { method: "DELETE" });
      if (editItem === key) cancelEditDetail();
      setNotice("Baris detail dihapus.");
      await reloadDetails();
      await reloadAutoHeader();
    } catch (e: any) {
      setError(e.message);
    }
  }

  // Manual chain copy for an already-open document (e.g. the user picked the
  // upstream reference in the header form after creation, or the automatic copy
  // at create time failed). Uses the CURRENT header-form reference value.
  async function manualCopyChain() {
    if (!chainSource || !selected) return;
    const srcId = (values[chainSource.refField] ?? "").trim();
    const srcPath = chainSourcePath(values);
    if (!srcId || !srcPath) {
      setError("Isi referensi sumber terlebih dahulu di form Header.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { copied, failed, total, reason } = await copyDetailsFrom(srcPath, srcId, docId(selected));
      let notice = `${copied}/${total} baris disalin dari ${srcId}`;
      if (failed) notice += ` (${failed} gagal${reason ? `: ${reason}` : ""})`;
      setNotice(notice + ".");
      await reloadDetails();
      await reloadAutoHeader();
    } catch (e: any) {
      setError(`Gagal menyalin baris dari ${srcId}: ${e.message}`);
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
      await reloadAutoHeader();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function addFee() {
    if (!feeValues.GlAccount || !(parseFloat(feeValues.Price) > 0)) {
      setError("Pilih akun GL dan isi nominal (> 0) untuk biaya lain.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      // BE auto-fills GlAccountName from the picked account
      await api(`${apiPath}/${docId(selected)}/other-fees`, {
        method: "POST",
        body: {
          GlAccount: feeValues.GlAccount,
          Price: parseFloat(feeValues.Price),
          ...(feeAnalytic && (feeValues.IDAnalyticAccount ?? "") !== ""
            ? { IDAnalyticAccount: feeValues.IDAnalyticAccount }
            : {}),
        },
      });
      setFeeValues(emptyFeeVals());
      setNotice("Biaya lain ditambahkan.");
      await reloadFees();
      await reloadAutoHeader();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function clearFees() {
    if (!(await confirmAction({ title: "Hapus Other Fees", message: "Hapus SEMUA biaya lain-lain dokumen ini?", confirmLabel: "Hapus Semua", danger: true }))) return;
    try {
      await api(`${apiPath}/${docId(selected)}/other-fees`, { method: "DELETE" });
      setNotice("Other fees dihapus.");
      await reloadFees();
      await reloadAutoHeader();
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
              <div className="flex gap-2">
                {chainSource && (values[chainSource.refField] ?? "") !== "" && chainSourcePath(values) && (
                  <Button variant="secondary" size="sm" onClick={manualCopyChain} disabled={busy}>
                    <RefreshCw size={14} className="inline -mt-0.5 mr-1" /> Salin baris dari sumber
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={clearDetails}>
                  Kosongkan Detail
                </Button>
              </div>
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
                    {effWrite && detailFields.length > 0 && <th className="px-3 py-2 w-20" />}
                  </tr>
                </thead>
                <tbody>
                  {details.length === 0 && (
                    <tr>
                      <td colSpan={detailColumns.length + (effWrite && detailFields.length > 0 ? 1 : 0)}
                          className="px-3 py-6 text-center text-slate-400">
                        Belum ada detail.
                      </td>
                    </tr>
                  )}
                  {details.map((d, i) => (
                    <tr key={d.id_item ?? i} className={`border-b border-slate-100 ${editItem !== null && String(d.id_item ?? "") === editItem ? "bg-amber-50" : ""}`}>
                      {detailColumns.map((c) => (
                        <td key={c.key} className="px-3 py-2">
                          {c.render ? c.render(d) : formatCell(d[c.key], c.key)}
                        </td>
                      ))}
                      {effWrite && detailFields.length > 0 && (
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-2">
                            <button
                              type="button"
                              title="Edit baris ini"
                              onClick={() => startEditDetail(d)}
                              className={`hover:text-brand-700 ${editItem !== null && String(d.id_item ?? "") === editItem ? "text-amber-600" : "text-slate-400"}`}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              title="Hapus baris ini"
                              onClick={() => deleteDetailRow(d)}
                              className="text-slate-400 hover:text-red-600"
                            >
                              <Trash2 size={14} />
                            </button>
                          </span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {effWrite && detailFields.length > 0 && (
            <>
              <h3 className="text-sm font-semibold text-slate-600 mb-2">
                {editItem ? `Edit baris detail — item ${editItem}` : "Tambah baris detail"}
              </h3>
              <DocForm
                fields={editItem ? detailFields.map((f) => (f.key === "IDItem" ? { ...f, auto: true } : f)) : detailFields}
                values={detailValues}
                setValues={setDetailAuto}
              />
              <div className="mt-3 flex justify-end gap-2">
                {editItem ? (
                  <>
                    <Button variant="secondary" onClick={cancelEditDetail}>Batal Edit Baris</Button>
                    <Button onClick={saveDetailEdit} disabled={busy}>Simpan Perubahan Baris</Button>
                  </>
                ) : (
                  <Button onClick={addDetail} disabled={busy}>
                    <Plus size={15} className="inline -mt-0.5 mr-1" /> Tambah Detail
                  </Button>
                )}
              </div>
            </>
          )}
          {detailExtra?.(detailValues, values)}
        </div>

        {otherFees && (
          <div className="bg-white rounded-lg border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold">Other Fees / Biaya Lain ({fees.length} baris)</h2>
              {effWrite && fees.length > 0 && (
                <Button variant="secondary" size="sm" onClick={clearFees}>Hapus Semua Other Fees</Button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                    <th className="px-3 py-2 font-medium">Akun GL</th>
                    <th className="px-3 py-2 font-medium">Nama Akun</th>
                    {feeAnalytic && <th className="px-3 py-2 font-medium">Analytic</th>}
                    <th className="px-3 py-2 font-medium text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody>
                  {fees.length === 0 && (
                    <tr><td colSpan={feeAnalytic ? 4 : 3} className="px-3 py-5 text-center text-slate-400">Tidak ada biaya lain.</td></tr>
                  )}
                  {fees.map((f, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      <td className="px-3 py-2 font-mono">{formatCell(f.gl_account)}</td>
                      <td className="px-3 py-2">{formatCell(f.gl_account_name)}</td>
                      {feeAnalytic && (
                        <td className="px-3 py-2">{formatCell(f.nama_analytic_account || f.id_analytic_account)}</td>
                      )}
                      <td className="px-3 py-2 text-right font-medium">{formatCell(f.price, "price")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {effWrite && (
              <div className="flex flex-wrap items-end gap-3 mt-4">
                <Field label="Akun GL">
                  <SearchSelect
                    fetchPath="/setup/gl-accounts"
                    valueKey="account_no"
                    labelKey="account_name"
                    filter={noHeaderAcct}
                    placeholder="— pilih akun —"
                    value={feeValues.GlAccount}
                    onChange={(v) => setFeeValues((p) => ({ ...p, GlAccount: v }))}
                    className="min-w-64"
                  />
                </Field>
                <Field label="Nominal">
                  <Input
                    type="number" min="0" value={feeValues.Price}
                    onChange={(e) => setFeeValues((p) => ({ ...p, Price: e.target.value }))}
                    className="w-44 text-right"
                  />
                </Field>
                {feeAnalytic && (
                  <Field label="Analytic Account">
                    <SearchSelect
                      fetchPath={feeAnalytic.path}
                      valueKey={feeAnalytic.valueKey}
                      labelKey={feeAnalytic.labelKey}
                      placeholder="— analytic (opsional) —"
                      value={feeValues.IDAnalyticAccount ?? ""}
                      onChange={(v) => setFeeValues((p) => ({ ...p, IDAnalyticAccount: v }))}
                      className="min-w-56"
                    />
                  </Field>
                )}
                <Button onClick={addFee} disabled={busy}>
                  <Plus size={15} className="inline -mt-0.5 mr-1" /> Tambah Biaya
                </Button>
              </div>
            )}
          </div>
        )}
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
