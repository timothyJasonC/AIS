"use client";

// Tampilan record dokumen (header + detail + other fees) sebagai HALAMAN —
// di-mount route slug /[id] per keluarga dokumen (sesi 35). Sebelumnya view
// ini hidup inline di DocPage (state `selected`); dipindah ke sini supaya URL
// dokumen bisa di-share/di-refresh, pola sama dengan /journal/[pkg] dan
// /sales/invoices/[id]. Semua endpoint tetap kontrak doc_crud yang lama.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, RefreshCw, Trash2, BadgeCheck, ShieldOff, ShieldX, ArrowLeft } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { Button, Field, Input, StatusBadges, formatCell } from "@/components/ui";
import { spKeyToCol } from "@/components/crud";
import { SearchSelect } from "@/components/search_select";
import {
  DocForm, applyLineMath, chainSourcePath, copyChainDetails, money, srcValue, type DocConfig,
} from "@/components/doc";

const noHeaderAcct = (r: any) => !Number(r.header_status ?? 0);

export function DocDetailView({
  id,
  title,
  apiPath,
  idParam,
  headerFields,
  detailFields = [],
  detailColumns = [],
  detailTotals,
  canAuthorize = true,
  chainSource,
  otherFees = false,
  feeAnalytic,
  detailExtra,
  detailPickFill,
}: DocConfig & { id: string }) {
  const router = useRouter();
  const [header, setHeader] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [values, setValues] = useState<Record<string, string>>({});
  const [details, setDetails] = useState<any[]>([]);
  const [detailValues, setDetailValues] = useState<Record<string, string>>({});
  // Single-row edit mode (sesi 2026-11-13): id_item of the row being edited;
  // null = "tambah baris baru" mode. The BE keys detail rows on id_item.
  const [editItem, setEditItem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
  // legacy lock: dokumen terotorisasi menolak edit/detail/delete dari BE —
  // kunci formnya di FE juga supaya tidak ada tombol yang ujungnya error.
  const editable = effWrite && Number(header?.status_otorisasi ?? 0) === 0;

  const fetchHeader = useCallback(async (): Promise<any | null> => {
    try {
      const data = await api(`${apiPath}/${encodeURIComponent(id)}`);
      return (data.rows || [])[0] ?? null;
    } catch {
      return null;
    }
  }, [apiPath, id]);

  const reloadFees = useCallback(async () => {
    if (!otherFees) { setFees([]); return; }
    try {
      const d = await api(`${apiPath}/${encodeURIComponent(id)}/other-fees`);
      setFees(d.rows || []);
    } catch {
      setFees([]);
    }
  }, [apiPath, id, otherFees]);

  const reloadDetails = useCallback(async () => {
    try {
      const d = await api(`${apiPath}/${encodeURIComponent(id)}/details`);
      setDetails(d.rows || []);
    } catch {
      setDetails([]);
    }
  }, [apiPath, id]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotice("");
    setEditItem(null);
    const full = await fetchHeader();
    if (!full) {
      setHeader(null);
      setLoading(false);
      return;
    }
    setHeader(full);
    const init: Record<string, string> = {};
    for (const f of headerFields) {
      // srcValue = lookup longgar: kolom gudang legacy beda-beda namanya
      // (item_transfer.warehouse_from vs IDWarehouseFrom -> id_warehouse_from)
      const v = srcValue(full, f);
      if (v !== null) init[f.key] = v;
      if (f.type === "checkbox") init[f.key] = String(Number(v ?? 1));
    }
    setValues(init);
    await reloadDetails();
    await reloadFees();
    setFeeValues(emptyFeeVals());
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchHeader, reloadDetails, reloadFees, JSON.stringify(headerFields)]);

  useEffect(() => {
    if (!blocked) load();
  }, [load, blocked]);

  // Refetch the header and patch ONLY the auto-computed (money) fields back
  // into the open form, so after a detail/other-fee mutation the server-side
  // totals show without clobbering whatever else the user is mid-edit on.
  const reloadAutoHeader = async () => {
    const full = await fetchHeader();
    if (!full) return;
    setHeader(full);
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

  async function saveHeader() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = { [idParam]: id };
      for (const f of headerFields) {
        if ((values[f.key] ?? "") === "") continue;
        body[f.key] = values[f.key];
      }
      await api(apiPath, { method: "PUT", body });
      setNotice("Header tersimpan.");
      await reloadAutoHeader();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addDetail() {
    // field wajib (tanda * di form) harus terisi sebelum POST — tanpa ini,
    // klik "Tambah Detail" dengan Item kosong tapi Warehouse sudah terisi
    // mengirim baris tanpa id_item -> NotNullViolation di BE (sesi 2026-12-18)
    const missing = detailFields.filter(
      (f) => f.required && (detailValues[f.key] ?? "").trim() === "",
    );
    if (missing.length) {
      setError(`Isi dulu field wajib detail: ${missing.map((f) => f.label).join(", ")}.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = {};
      for (const f of detailFields) {
        if ((detailValues[f.key] ?? "") === "") continue;
        body[f.key] = detailValues[f.key];
      }
      await api(`${apiPath}/${encodeURIComponent(id)}/details`, { method: "POST", body });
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
      // srcValue: field IDWarehouse ternyata tersimpan di kolom `warehouse`
      // (legacy naming) — tanpa lookup longgar ini form edit selalu terbuka
      // dengan gudang kosong walau DB-nya sudah terisi (bug 2026-12-18).
      const v = srcValue(d, f);
      if (v !== null) init[f.key] = v;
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
      await api(`${apiPath}/${encodeURIComponent(id)}/details/${encodeURIComponent(editItem)}`,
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
      await api(`${apiPath}/${encodeURIComponent(id)}/details/${encodeURIComponent(key)}`, { method: "DELETE" });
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
    if (!chainSource) return;
    const srcId = (values[chainSource.refField] ?? "").trim();
    const srcPath = chainSourcePath(chainSource, values);
    if (!srcId || !srcPath) {
      setError("Isi referensi sumber terlebih dahulu di form Header.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { copied, failed, total, reason } = await copyChainDetails(apiPath, detailFields, chainSource, srcPath, srcId, id);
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
      await api(`${apiPath}/${encodeURIComponent(id)}/details`, { method: "DELETE" });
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
      await api(`${apiPath}/${encodeURIComponent(id)}/other-fees`, {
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
      await api(`${apiPath}/${encodeURIComponent(id)}/other-fees`, { method: "DELETE" });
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
          message: `Batalkan otorisasi ${title} ${id}?\nDokumen terbuka lagi untuk diedit` +
            (/invoices?$/.test(apiPath) ? " dan jurnal GL otomatisnya ikut dibatalkan." : "."),
          confirmLabel: "Batal Otorisasi",
          danger: true,
        }))) {
      return;
    }
    try {
      const res = await api(`${apiPath}/${encodeURIComponent(id)}/authorize`, { method: "POST", body: { status } });
      // stay on the record page (URL tetap) — form terkunci/terbuka sesuai status.
      // load() dulu baru setNotice: load() meng-clear notice (setNotice("")),
      // jadi kalau notice di-set sebelum reload pesannya langsung terhapus.
      await load();
      setNotice(res?.message || (status === 1 ? "Dokumen diautorisasi." : "Otorisasi dibatalkan."));
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function remove() {
    if (!(await confirmAction({ title: "Hapus Dokumen", message: `Hapus dokumen ${title} ${id}?`, confirmLabel: "Hapus Dokumen", danger: true }))) return;
    try {
      await api(`${apiPath}/${encodeURIComponent(id)}`, { method: "DELETE" });
      router.push(apiPath);
    } catch (e: any) {
      setError(e.message);
    }
  }

  if (blocked) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-10 text-center text-slate-500">
        <ShieldX size={28} className="mx-auto mb-3 text-slate-300" />
        Anda tidak punya akses ke modul ini. Hubungi administrator untuk
        mendapatkan hak akses (menu Setup &gt; Users).
      </div>
    );
  }
  if (loading && !header) {
    return <div className="py-16 text-center text-slate-400">Memuat dokumen...</div>;
  }
  if (!header) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" onClick={() => router.push(apiPath)}>
            <ArrowLeft size={15} className="inline -mt-0.5" /> Kembali
          </Button>
          <h1 className="text-xl font-bold">{title} {id}</h1>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Dokumen {id} tidak ditemukan.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" onClick={() => router.push(apiPath)}>
            <ArrowLeft size={15} className="inline -mt-0.5" /> Kembali
          </Button>
          <h1 className="text-xl font-bold">
            {title} {id}
          </h1>
          <StatusBadges row={header} />
        </div>
        <div className="flex flex-wrap gap-2">
          {effAuth && Number(header.status_otorisasi ?? 0) === 0 && (
            <Button onClick={() => authorize(1)}>
              <BadgeCheck size={15} className="inline -mt-0.5 mr-1" /> Otorisasi
            </Button>
          )}
          {effAuth && Number(header.status_otorisasi ?? 0) === 1 && (
            // legacy lock: authorized docs reject edit/detail/delete — the way
            // in is un-authorizing first (invoices also void their auto GL)
            <Button variant="secondary" onClick={() => authorize(0)}>
              <ShieldOff size={15} className="inline -mt-0.5 mr-1" /> Batal Otorisasi
            </Button>
          )}
          {editable && (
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
        <DocForm
          fields={editable ? headerFields : headerFields.map((f) => ({ ...f, readOnly: true }))}
          values={values}
          setValues={setValues}
          row={header}
        />
        {editable && (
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
          {editable && (
            <div className="flex gap-2">
              {chainSource && (values[chainSource.refField] ?? "") !== "" && chainSourcePath(chainSource, values) && (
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
                  {editable && detailFields.length > 0 && <th className="px-3 py-2 w-20" />}
                </tr>
              </thead>
              <tbody>
                {details.length === 0 && (
                  <tr>
                    <td colSpan={detailColumns.length + (editable && detailFields.length > 0 ? 1 : 0)}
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
                    {editable && detailFields.length > 0 && (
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
              {detailTotals && details.length > 0 && (
                <tfoot>
                  <tr className="border-t border-slate-300 bg-slate-50 font-semibold">
                    {detailColumns.map((c, ci) => {
                      if (ci === 0) {
                        return <td key={c.key} className="px-3 py-2">Total</td>;
                      }
                      if (!(c.key in detailTotals)) {
                        return <td key={c.key} className="px-3 py-2" />;
                      }
                      const sum = details.reduce(
                        (s, d) => s + (Number(d[c.key]) || 0), 0);
                      return (
                        <td key={c.key} title={detailTotals[c.key]}
                            className={`px-3 py-2 ${c.className ?? ""}`}>
                          {formatCell(money(sum), c.key)}
                        </td>
                      );
                    })}
                    {editable && detailFields.length > 0 && <td className="px-3 py-2" />}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
        {editable && detailFields.length > 0 && (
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
            {editable && fees.length > 0 && (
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
          {editable && (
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
