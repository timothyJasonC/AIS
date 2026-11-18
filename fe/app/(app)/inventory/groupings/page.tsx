"use client";

// Item Grouping — port layar legacy Pages/Inventory/ItemGrouping.aspx ke pola
// remake (grid master + dialog form + dialog detail item).
// BE: be/app/routers/item_grouping.py (item_grouping + item_grouping_details).
// Aturan BE yang ikut ditampilkan di FE:
//   * kode hybrid — IDItemGrouping kosong saat create = counter otomatis ITMGR;
//     saat edit kode tidak bisa berubah (PK).
//   * grouping terotorisasi menolak update master & mutasi detail —
//     batalkan otorisasi dulu (tombol ShieldOff).
//   * Acc*_name selalu di-resolve ulang BE dari akun GL terpilih; FE cuma
//     kirim kode akunnya.

import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  FolderTree,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldOff,
  ShieldX,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { Badge, Button, Dialog, Field, Input, StatusBadges, formatCell } from "@/components/ui";
import { ListPagination } from "@/components/crud";
import { SearchSelect } from "@/components/search_select";

const API_PATH = "/inventory/item-groupings";

interface MasterRow {
  id_item_grouping: string;
  unit: string | null;
  nama_unit: string | null;
  selling_price: number | string | null;
  tax_code: string | null;
  auto_calculate: number | null;
  print_on_invoice: number | null;
  acc_sales: string | null;
  acc_sales_name: string | null;
  acc_sales_ret: string | null;
  acc_sales_ret_name: string | null;
  acc_sales_disc: string | null;
  acc_sales_disc_name: string | null;
  deskripsi: string | null;
  status_aktif: number | null;
  status_otorisasi: number | null;
}

interface DetailRow {
  id_item: string;
  nama_item: string | null;
  unit: string | null;
  nama_unit: string | null;
  quantity: number | string | null;
}

// Leaf accounts only — sama seperti halaman Jurnal: akun header (header_status=1)
// tidak bisa dipasang sebagai akun grouping.
const noHeader = (r: any) => !Number(r.header_status ?? 0);

const emptyForm = (): Record<string, string> => ({
  IDItemGrouping: "",
  Unit: "",
  SellingPrice: "",
  TaxCode: "",
  AutoCalculate: "0",
  PrintOnInvoice: "0",
  AccSales: "",
  AccSalesRet: "",
  AccSalesDisc: "",
  Deskripsi: "",
  StatusAktif: "1",
});

export default function ItemGroupingsPage() {
  const { ready, level, module } = useModuleLevel(API_PATH);
  const blocked = ready && module !== undefined && level === 0;

  const [rows, setRows] = useState<MasterRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // dialog master (create/edit)
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MasterRow | null>(null);
  const [form, setForm] = useState<Record<string, string>>(emptyForm());

  // dialog detail item satu grouping
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailMaster, setDetailMaster] = useState<MasterRow | null>(null);
  const [drows, setDrows] = useState<DetailRow[]>([]);
  const [dLoading, setDLoading] = useState(false);
  const [dError, setDError] = useState("");
  const [dNotice, setDNotice] = useState("");
  const [dBusy, setDBusy] = useState(false);
  const [newItem, setNewItem] = useState({ id_item: "", quantity: "", unit: "" });
  // edits per baris detail (quantity/unit) — key id_item
  const [rowEdits, setRowEdits] = useState<Record<string, { quantity: string; unit: string }>>({});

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
        query: { q1: search, field2: showInactive ? "All" : "AllAktif", page, page_size: pageSize },
      });
      setRows(data.rows || []);
      setTotal(Number(data.total ?? (data.rows || []).length));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, search, showInactive, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  // ---------- master ----------

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFormOpen(true);
  };

  const openEdit = (row: MasterRow) => {
    setEditing(row);
    setForm({
      IDItemGrouping: row.id_item_grouping,
      Unit: String(row.unit ?? ""),
      SellingPrice: row.selling_price == null ? "" : String(row.selling_price),
      TaxCode: String(row.tax_code ?? ""),
      AutoCalculate: String(Number(row.auto_calculate ?? 0)),
      PrintOnInvoice: String(Number(row.print_on_invoice ?? 0)),
      AccSales: String(row.acc_sales ?? ""),
      AccSalesRet: String(row.acc_sales_ret ?? ""),
      AccSalesDisc: String(row.acc_sales_disc ?? ""),
      Deskripsi: String(row.deskripsi ?? ""),
      StatusAktif: String(Number(row.status_aktif ?? 1)),
    });
    setFormOpen(true);
  };

  async function saveForm() {
    if (!form.Unit) {
      setError("Unit wajib diisi.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api(API_PATH, {
        method: editing ? "PUT" : "POST",
        body: form,
      });
      if (editing) {
        setNotice("Perubahan tersimpan.");
        setFormOpen(false);
      } else {
        const code = res.id_register ?? "(otomatis)";
        setFormOpen(false);
        setNotice(`Grouping ${code} tersimpan. Belum ada itemnya — klik tombol Detail di baris ini untuk menambah item.`);
      }
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: MasterRow) {
    if (
      !(await confirmAction({
        title: "Hapus Item Grouping",
        message: `Hapus grouping ${row.id_item_grouping}? Soft delete — item di dalamnya ikut hilang dari daftar.`,
        confirmLabel: "Hapus",
        danger: true,
      }))
    )
      return;
    setError("");
    setNotice("");
    try {
      await api(`${API_PATH}/${encodeURIComponent(row.id_item_grouping)}`, { method: "DELETE" });
      setNotice("Grouping terhapus.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function authorize(row: MasterRow, status: 0 | 1) {
    if (
      status === 0 &&
      !(await confirmAction({
        title: "Batal Otorisasi",
        message: `Batalkan otorisasi grouping ${row.id_item_grouping}?\nMaster & detail kembali bisa diubah.`,
        confirmLabel: "Batal Otorisasi",
        danger: true,
      }))
    )
      return;
    setError("");
    setNotice("");
    try {
      await api(`${API_PATH}/${encodeURIComponent(row.id_item_grouping)}/authorize`, {
        method: "POST",
        body: { status },
      });
      setNotice(status === 1 ? "Terautorisasi." : "Otorisasi dibatalkan.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  // ---------- details ----------

  const loadDetails = useCallback(async (master: MasterRow) => {
    setDLoading(true);
    setDError("");
    try {
      const data = await api(`${API_PATH}/${encodeURIComponent(master.id_item_grouping)}/details`);
      setDrows(data.rows || []);
    } catch (e: any) {
      setDError(e.message);
    } finally {
      setDLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openDetail = (row: MasterRow) => {
    setDetailMaster(row);
    setDrows([]);
    setDError("");
    setDNotice("");
    setNewItem({ id_item: "", quantity: "", unit: String(row.unit ?? "") });
    setRowEdits({});
    setDetailOpen(true);
    loadDetails(row);
  };

  // detail hanya boleh dimutasi selama master belum diotorisasi (guard BE
  // _require_mutable_master) — level>=2 (write) tetap syarat RBAC.
  const detailEditable =
    level >= 2 && detailMaster != null && Number(detailMaster.status_otorisasi ?? 0) === 0;

  async function addDetail() {
    if (!detailMaster) return;
    if (!newItem.id_item || newItem.quantity === "") {
      setDError("Item dan Quantity wajib diisi.");
      return;
    }
    setDBusy(true);
    setDError("");
    setDNotice("");
    try {
      await api(`${API_PATH}/${encodeURIComponent(detailMaster.id_item_grouping)}/details`, {
        method: "POST",
        body: {
          IDItem: newItem.id_item,
          Quantity: newItem.quantity,
          ...(newItem.unit ? { Unit: newItem.unit } : {}),
        },
      });
      setNewItem({ id_item: "", quantity: "", unit: String(detailMaster.unit ?? "") });
      setDNotice("Item ditambahkan.");
      await loadDetails(detailMaster);
    } catch (e: any) {
      setDError(e.message);
    } finally {
      setDBusy(false);
    }
  }

  async function saveDetailRow(row: DetailRow) {
    if (!detailMaster) return;
    const ed = rowEdits[row.id_item] ?? { quantity: String(row.quantity ?? ""), unit: String(row.unit ?? "") };
    setDBusy(true);
    setDError("");
    setDNotice("");
    try {
      await api(
        `${API_PATH}/${encodeURIComponent(detailMaster.id_item_grouping)}/details/${encodeURIComponent(row.id_item)}`,
        { method: "PUT", body: { Quantity: ed.quantity, Unit: ed.unit } }
      );
      setDNotice("Perubahan detail tersimpan.");
      await loadDetails(detailMaster);
    } catch (e: any) {
      setDError(e.message);
    } finally {
      setDBusy(false);
    }
  }

  async function deleteDetailRow(row: DetailRow) {
    if (!detailMaster) return;
    if (
      !(await confirmAction({
        title: "Hapus Item dari Grouping",
        message: `Keluarkan ${row.nama_item ?? row.id_item} (${row.id_item}) dari grouping ${detailMaster.id_item_grouping}?`,
        confirmLabel: "Hapus",
        danger: true,
      }))
    )
      return;
    setDBusy(true);
    setDError("");
    setDNotice("");
    try {
      await api(
        `${API_PATH}/${encodeURIComponent(detailMaster.id_item_grouping)}/details/${encodeURIComponent(row.id_item)}`,
        { method: "DELETE" }
      );
      setDNotice("Item dikeluarkan dari grouping.");
      await loadDetails(detailMaster);
    } catch (e: any) {
      setDError(e.message);
    } finally {
      setDBusy(false);
    }
  }

  // edit per baris: seed dari nilai row hanya kalau baris belum pernah disentuh,
  // supaya keystroke user tidak tertimpa ulang oleh nilai row tiap render
  const setEdit = (idItem: string, patch: Partial<{ quantity: string; unit: string }>, row: DetailRow) =>
    setRowEdits((m) => {
      const base = m[idItem] ?? { quantity: String(row.quantity ?? ""), unit: String(row.unit ?? "") };
      return { ...m, [idItem]: { ...base, ...patch } };
    });

  // ---------- render ----------

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">Item Grouping</h1>
          <p className="text-sm text-slate-500">
            Kelompok item (penjualan) — kode otomatis ITMGR bila tidak diisi manual
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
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
                placeholder="Cari kode / unit / deskripsi..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (page !== 1 ? setPage(1) : load())}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Tampilkan nonaktif
            </label>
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
                  <th className="px-3 py-2.5 font-medium">Unit</th>
                  <th className="px-3 py-2.5 font-medium text-right">Selling Price</th>
                  <th className="px-3 py-2.5 font-medium">Deskripsi</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                      Tidak ada data.
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.id_item_grouping} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">{row.id_item_grouping}</td>
                    <td className="px-3 py-2">{formatCell(row.nama_unit ?? row.unit)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{formatCell(row.selling_price, "selling_price")}</td>
                    <td className="px-3 py-2">{formatCell(row.deskripsi)}</td>
                    <td className="px-3 py-2">
                      <StatusBadges row={row} />
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                      <Button size="sm" variant="ghost" title="Detail Item" onClick={() => openDetail(row)}>
                        <FolderTree size={13} className="inline -mt-0.5 text-brand-600" />
                      </Button>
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

      <Dialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Item Grouping ${editing.id_item_grouping}` : "Tambah Item Grouping"}
        wide
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kode Grouping" required={false}>
            <Input
              value={form.IDItemGrouping}
              onChange={(e) => setForm({ ...form, IDItemGrouping: e.target.value })}
              readOnly={!!editing}
              maxLength={5}
              className={`w-full ${editing ? "bg-slate-50 text-slate-500" : ""}`}
              placeholder={editing ? "" : "kosong = otomatis (ITMGR00001)"}
            />
          </Field>
          <Field label="Unit" required>
            <SearchSelect
              fetchPath="/setup/item-units"
              valueKey="kode"
              labelKey="keterangan"
              value={form.Unit}
              onChange={(v) => setForm({ ...form, Unit: v })}
              initialLabel={editing?.nama_unit ?? undefined}
              placeholder="— unit —"
              className="w-full"
            />
          </Field>
          <Field label="Selling Price">
            <Input
              type="number"
              min={0}
              value={form.SellingPrice}
              onChange={(e) => setForm({ ...form, SellingPrice: e.target.value })}
              className="w-full"
              placeholder="0"
            />
          </Field>
          <Field label="Tax Code">
            <SearchSelect
              fetchPath="/setup/taxes"
              valueKey="tax_code"
              labelKey="tax_name"
              value={form.TaxCode}
              onChange={(v) => setForm({ ...form, TaxCode: v })}
              placeholder="— pajak —"
              className="w-full"
            />
          </Field>
          <Field label="Akun Penjualan (GL)">
            <SearchSelect
              fetchPath="/setup/gl-accounts"
              valueKey="account_no"
              labelKey="account_name"
              filter={noHeader}
              value={form.AccSales}
              onChange={(v) => setForm({ ...form, AccSales: v })}
              initialLabel={editing?.acc_sales_name ?? undefined}
              placeholder="— akun —"
              className="w-full"
            />
          </Field>
          <Field label="Akun Retur Penjualan (GL)">
            <SearchSelect
              fetchPath="/setup/gl-accounts"
              valueKey="account_no"
              labelKey="account_name"
              filter={noHeader}
              value={form.AccSalesRet}
              onChange={(v) => setForm({ ...form, AccSalesRet: v })}
              initialLabel={editing?.acc_sales_ret_name ?? undefined}
              placeholder="— akun —"
              className="w-full"
            />
          </Field>
          <Field label="Akun Diskon Penjualan (GL)">
            <SearchSelect
              fetchPath="/setup/gl-accounts"
              valueKey="account_no"
              labelKey="account_name"
              filter={noHeader}
              value={form.AccSalesDisc}
              onChange={(v) => setForm({ ...form, AccSalesDisc: v })}
              initialLabel={editing?.acc_sales_disc_name ?? undefined}
              placeholder="— akun —"
              className="w-full"
            />
          </Field>
          <Field label="Status Aktif">
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={form.StatusAktif === "1"}
                onChange={(e) => setForm({ ...form, StatusAktif: e.target.checked ? "1" : "0" })}
              />
              <span className="text-sm">Aktif</span>
            </label>
          </Field>
          <Field label="Auto Calculate">
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={form.AutoCalculate === "1"}
                onChange={(e) => setForm({ ...form, AutoCalculate: e.target.checked ? "1" : "0" })}
              />
              <span className="text-sm">Hitung otomatis</span>
            </label>
          </Field>
          <Field label="Print on Invoice">
            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={form.PrintOnInvoice === "1"}
                onChange={(e) => setForm({ ...form, PrintOnInvoice: e.target.checked ? "1" : "0" })}
              />
              <span className="text-sm">Cetak di invoice</span>
            </label>
          </Field>
          <div className="col-span-2">
            <Field label="Deskripsi">
              <textarea
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                rows={2}
                maxLength={300}
                value={form.Deskripsi}
                onChange={(e) => setForm({ ...form, Deskripsi: e.target.value })}
              />
            </Field>
          </div>
        </div>
        <p className="text-xs text-slate-500 mt-3">
          {editing
            ? "Kode tidak bisa diubah. Grouping yang sudah diotorisasi harus dibatalkan otorisasinya dulu sebelum diedit."
            : "Kode boleh dikosongkan — backend membuat otomatis dari counter ITMGR. Item ditambahkan lewat tombol Detail setelah grouping tersimpan."}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button onClick={saveForm} disabled={busy || !form.Unit}>
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={detailMaster ? `Detail Item — Grouping ${detailMaster.id_item_grouping}` : "Detail Item"}
        wide
      >
        {dError && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mb-3">{dError}</p>}
        {dNotice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2 mb-3">{dNotice}</p>}

        {detailEditable && (
          <div className="flex flex-wrap items-end gap-2 mb-4 p-3 bg-slate-50 rounded-lg">
            <div className="flex-1 min-w-52">
              <Field label="Item">
                <SearchSelect
                  fetchPath="/items"
                  valueKey="id_item"
                  labelKey="nama_item"
                  value={newItem.id_item}
                  onChange={(v) => setNewItem({ ...newItem, id_item: v })}
                  placeholder="— cari item —"
                  className="w-full"
                />
              </Field>
            </div>
            <div className="w-32">
              <Field label="Quantity">
                <Input
                  type="number"
                  min={0}
                  value={newItem.quantity}
                  onChange={(e) => setNewItem({ ...newItem, quantity: e.target.value })}
                  className="w-full"
                />
              </Field>
            </div>
            <div className="w-40">
              <Field label="Unit">
                <SearchSelect
                  fetchPath="/setup/item-units"
                  valueKey="kode"
                  labelKey="keterangan"
                  value={newItem.unit}
                  onChange={(v) => setNewItem({ ...newItem, unit: v })}
                  placeholder="— unit —"
                  className="w-full"
                />
              </Field>
            </div>
            <Button onClick={addDetail} disabled={dBusy || !newItem.id_item || newItem.quantity === ""}>
              <Plus size={16} className="inline -mt-0.5 mr-1" />
              Tambah Item
            </Button>
          </div>
        )}

        {!detailEditable && (
          <p className="text-sm text-slate-500 mb-3">
            {detailMaster && Number(detailMaster.status_otorisasi ?? 0) === 1
              ? "Grouping sudah diotorisasi — detail read-only. Batalkan otorisasi dulu untuk mengubah item."
              : "Butuh level akses tulis untuk mengubah detail item."}
          </p>
        )}

        <div className={`overflow-x-auto transition-opacity ${dLoading ? "opacity-50" : ""}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Unit</th>
                <th className="px-3 py-2 font-medium text-right">Quantity</th>
                {detailEditable && <th className="px-3 py-2 font-medium text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {drows.length === 0 && !dLoading && (
                <tr>
                  <td colSpan={detailEditable ? 4 : 3} className="px-3 py-6 text-center text-slate-400">
                    Belum ada item di grouping ini.
                  </td>
                </tr>
              )}
              {drows.map((row) => {
                const ed = rowEdits[row.id_item] ?? {
                  quantity: String(row.quantity ?? ""),
                  unit: String(row.unit ?? ""),
                };
                return (
                  <tr key={row.id_item} className="border-b border-slate-100">
                    <td className="px-3 py-2">
                      {formatCell(row.nama_item)}{" "}
                      <span className="text-slate-400 font-mono text-xs">({row.id_item})</span>
                    </td>
                    <td className="px-3 py-2">
                      {detailEditable ? (
                        <SearchSelect
                          fetchPath="/setup/item-units"
                          valueKey="kode"
                          labelKey="keterangan"
                          value={ed.unit}
                          onChange={(v) => setEdit(row.id_item, { unit: v }, row)}
                          initialLabel={row.nama_unit ?? undefined}
                          placeholder="—"
                          className="w-36"
                        />
                      ) : (
                        formatCell(row.nama_unit ?? row.unit)
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {detailEditable ? (
                        <Input
                          type="number"
                          min={0}
                          value={ed.quantity}
                          onChange={(e) => setEdit(row.id_item, { quantity: e.target.value }, row)}
                          className="w-28 text-right"
                        />
                      ) : (
                        formatCell(row.quantity)
                      )}
                    </td>
                    {detailEditable && (
                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                        <Button size="sm" variant="secondary" onClick={() => saveDetailRow(row)} disabled={dBusy}>
                          Simpan
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => deleteDetailRow(row)} disabled={dBusy}>
                          <X size={13} className="inline -mt-0.5 text-red-500" />
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex justify-end">
          <Button variant="secondary" onClick={() => setDetailOpen(false)}>
            Tutup
          </Button>
        </div>
      </Dialog>
    </div>
  );
}


