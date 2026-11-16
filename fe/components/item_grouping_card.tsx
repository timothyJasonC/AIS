"use client";

// Kartu "Item Grouping" di halaman record item (/items/[slug], footer slot
// RecordDetail): daftar grouping yang memuat item ini + tambah/keluar langsung
// dari item, tanpa muter lewat halaman Item Grouping.
// Mutasi lewat jalur master yang sama (POST/DELETE {grouping}/details di
// be/app/routers/item_grouping.py) supaya semua guard BE ikut berlaku:
// master terotorisasi menolak mutasi, item harus ada, quantity non-negatif.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FolderTree, Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { confirmAction } from "@/components/confirm";
import { Button, Field, Input, StatusBadges, formatCell } from "@/components/ui";
import { SearchSelect } from "@/components/search_select";

const GROUP_PATH = "/inventory/item-groupings";

interface GroupRow {
  id_item_grouping: string;
  quantity: number | string | null;
  unit: string | null;
  nama_unit: string | null;
  master_unit: string | null;
  deskripsi: string | null;
  status_aktif: number | null;
  status_otorisasi: number | null;
}

export function ItemGroupingCard({ idItem }: { idItem: string }) {
  const { ready, level, module } = useModuleLevel(GROUP_PATH);
  const blocked = ready && module !== undefined && level === 0;

  const [rows, setRows] = useState<GroupRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ grouping: "", quantity: "1", unit: "" });
  // status master grouping terpilih (best-effort dr GET /{kode}) — utk hint
  // "sudah diotorisasi" sebelum user kena 400 dr BE
  const [pickedAuth, setPickedAuth] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api(`${GROUP_PATH}/by-item/${encodeURIComponent(idItem)}`);
      setRows(data.rows || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [idItem]);

  useEffect(() => {
    if (!blocked) load();
  }, [blocked, load]);

  const pickGrouping = async (kode: string) => {
    setForm((f) => ({ ...f, grouping: kode }));
    setPickedAuth(null);
    if (!kode) return;
    // bawaan unit detail = unit master (sama dgn dialog detail halaman grouping);
    // best-effort — gagal fetch cuma menghilangkan bawaan/hint
    try {
      const r = (await api(`${GROUP_PATH}/${encodeURIComponent(kode)}`)).rows?.[0];
      if (r) {
        setForm((f) => ({ ...f, unit: String(r.unit ?? "") }));
        setPickedAuth(Number(r.status_otorisasi ?? 0));
      }
    } catch {
      /* hint doang */
    }
  };

  async function add() {
    if (!form.grouping || form.quantity === "") {
      setError("Grouping dan Quantity wajib diisi.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`${GROUP_PATH}/${encodeURIComponent(form.grouping)}/details`, {
        method: "POST",
        body: {
          IDItem: idItem,
          Quantity: form.quantity,
          ...(form.unit ? { Unit: form.unit } : {}),
        },
      });
      setForm({ grouping: "", quantity: "1", unit: "" });
      setPickedAuth(null);
      setNotice(`Masuk grouping ${form.grouping}.`);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: GroupRow) {
    if (
      !(await confirmAction({
        title: "Keluarkan Item dari Grouping",
        message: `Keluarkan item ini dari grouping ${row.id_item_grouping}?`,
        confirmLabel: "Keluarkan",
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(
        `${GROUP_PATH}/${encodeURIComponent(row.id_item_grouping)}/details/${encodeURIComponent(idItem)}`,
        { method: "DELETE" }
      );
      setNotice("Item dikeluarkan dari grouping.");
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (blocked) return null;
  const canEdit = level >= 2;

  return (
    <div className="bg-white rounded-lg border border-slate-200">
      <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-700">
          <FolderTree size={14} className="inline -mt-0.5 mr-1.5 text-brand-600" />
          Item Grouping {rows.length > 0 && <span className="text-slate-400 font-normal">({rows.length})</span>}
        </div>
        <Link href="/inventory/groupings" className="text-xs text-brand-600 hover:underline">
          Kelola grouping →
        </Link>
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-end gap-2 px-5 pt-4">
          <div className="flex-1 min-w-56">
            <Field label="Grouping">
              <SearchSelect
                fetchPath={GROUP_PATH}
                valueKey="id_item_grouping"
                labelKey="nama_grouping"
                // grouping yang udah memuat item ini disingkirin dari opsi —
                // doang item yang sama dua kali itu error PK di BE
                filter={(r: any) =>
                  !rows.some((x) => String(x.id_item_grouping) === String(r.id_item_grouping))}
                value={form.grouping}
                onChange={pickGrouping}
                placeholder="— pilih grouping —"
                className="w-full"
              />
            </Field>
          </div>
          <div className="w-28">
            <Field label="Quantity">
              <Input
                type="number"
                min={0}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="w-full"
              />
            </Field>
          </div>
          <div className="w-36">
            <Field label="Unit">
              <SearchSelect
                fetchPath="/setup/item-units"
                valueKey="kode"
                labelKey="keterangan"
                value={form.unit}
                onChange={(v) => setForm({ ...form, unit: v })}
                placeholder="— unit —"
                className="w-full"
              />
            </Field>
          </div>
          <Button onClick={add} disabled={busy || !form.grouping || form.quantity === ""}>
            <Plus size={16} className="inline -mt-0.5 mr-1" />
            Tambah ke Grouping
          </Button>
        </div>
      )}
      {canEdit && pickedAuth === 1 && (
        <p className="text-xs text-amber-700 px-5 pt-2">
          Grouping ini sudah diotorisasi — batalkan otorisasinya dulu di halaman Item Grouping
          sebelum menambah item.
        </p>
      )}

      {error && <p className="mx-5 mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {notice && <p className="mx-5 mt-3 text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

      <div className={`px-5 py-4 transition-opacity ${loading ? "opacity-50" : ""}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                <th className="px-3 py-2 font-medium">Grouping</th>
                <th className="px-3 py-2 font-medium">Deskripsi</th>
                <th className="px-3 py-2 font-medium text-right">Quantity</th>
                <th className="px-3 py-2 font-medium">Unit</th>
                <th className="px-3 py-2 font-medium">Status</th>
                {canEdit && <th className="px-3 py-2 font-medium text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && !loading && (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="px-3 py-6 text-center text-slate-400">
                    Item ini belum masuk grouping apa pun.
                  </td>
                </tr>
              )}
              {rows.map((row) => {
                const editable = canEdit && Number(row.status_otorisasi ?? 0) === 0;
                return (
                  <tr key={row.id_item_grouping} className="border-b border-slate-100">
                    <td className="px-3 py-2 font-mono">
                      <Link href="/inventory/groupings" className="hover:underline">
                        {row.id_item_grouping}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{formatCell(row.deskripsi)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCell(row.quantity)}</td>
                    <td className="px-3 py-2">{formatCell(row.nama_unit ?? row.unit)}</td>
                    <td className="px-3 py-2">
                      <StatusBadges row={row} />
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right">
                        {editable && (
                          <Button size="sm" variant="ghost" title="Keluarkan dari grouping" onClick={() => remove(row)} disabled={busy}>
                            <X size={13} className="inline -mt-0.5 text-red-500" />
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
