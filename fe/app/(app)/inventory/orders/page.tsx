"use client";

// Item Order (legacy Pages/Inventory/ItemOrder.aspx) — permintaan internal
// barang ke gudang; Item Transfer bisa merujuk nomor item order ini.
// tipe_permintaan combos = ref dictionary 00021 (1 Purchase Item / 2 Sent Item).
// Port sesi 18: panel info budget department per baris — legacy menampilkan
// budget department terpilih (DisplayDepartmentItem -> department_budget_display,
// info saja tanpa validasi over-budget). Remake: panel di bawah form detail,
// muncul begitu Departemen baris dipilih; tahun/bulan diambil dari tanggal
// order (fallback bulan berjalan). GET /setup/budget bisa 403 utk user tanpa
// akses modul setup -> panel diam (bukan error).

import { useEffect, useState } from "react";
import { DocPage } from "@/components/doc";
import { ColumnDef, FieldDef } from "@/components/crud";
import { api } from "@/lib/api";
import { Badge, formatCell } from "@/components/ui";
import { money } from "@/components/report";

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

interface BudgetLine {
  gl_account: string;
  account_name: string | null;
  budget: number;
  status_otorisasi: number | null;
}

function DepartmentBudgetPanel({
  detailValues,
  headerValues,
}: {
  detailValues: Record<string, string>;
  headerValues: Record<string, string>;
}) {
  const dept = (detailValues.IDDepartment ?? "").trim();
  // ItemOrderDate = ISO yyyy-mm-dd (trigger DatePicker custom); gagal parse ->
  // bulan berjalan, sama seperti default panel legacy
  const ym = /^(\d{4})-(\d{2})/.exec(headerValues.ItemOrderDate ?? "");
  const today = new Date();
  const year = ym ? Number(ym[1]) : today.getFullYear();
  const month = ym ? Number(ym[2]) : today.getMonth() + 1;

  const [rows, setRows] = useState<BudgetLine[] | null>(null);

  useEffect(() => {
    if (!dept) {
      setRows(null);
      return;
    }
    let dead = false;
    (async () => {
      try {
        const d = await api("/setup/budget", {
          query: { id_department: dept, year, month, page_size: 100 },
        });
        if (!dead) setRows(d.rows || []);
      } catch {
        // 403 (user inventory tanpa read setup) / jaringan -> panel hilang
        if (!dead) setRows(null);
      }
    })();
    return () => {
      dead = true;
    };
  }, [dept, year, month]);

  if (!dept || rows === null) return null;

  const total = rows.reduce((s, r) => s + Number(r.budget ?? 0), 0);

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <h3 className="text-sm font-semibold text-slate-600 mb-2">
        Budget {dept} — {MONTHS_ID[month - 1]} {year}{" "}
        <span className="font-normal text-slate-400">(info; tidak memblokir pesanan)</span>
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-400">
          Tidak ada baris budget department ini pada bulan tsb — atur di Setup &gt; Budget Department.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                <th className="px-3 py-2 font-medium">Akun GL</th>
                <th className="px-3 py-2 font-medium">Nama Akun</th>
                <th className="px-3 py-2 font-medium text-right">Budget</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.gl_account}-${i}`} className="border-b border-slate-100">
                  <td className="px-3 py-1.5 font-mono">{r.gl_account}</td>
                  <td className="px-3 py-1.5">{formatCell(r.account_name)}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">{money(r.budget)}</td>
                  <td className="px-3 py-1.5">
                    {Number(r.status_otorisasi ?? 0) === 1 ? (
                      <Badge tone="green">Otorisasi</Badge>
                    ) : (
                      <Badge tone="amber">Belum Otorisasi</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 font-semibold text-slate-700">
                <td colSpan={2} className="px-3 py-2">Total</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{money(total)}</td>
                <td className="px-3 py-2" />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

const headerColumns: ColumnDef[] = [
  { key: "id_item_order", label: "No. Item Order", className: "font-mono" },
  { key: "item_order_date", label: "Tanggal", className: "whitespace-nowrap" },
  { key: "nama_warehouse", label: "Gudang" },
  { key: "tipe_permintaan", label: "Tipe Permintaan", className: "font-mono" },
];

const headerFields: FieldDef[] = [
  { key: "ItemOrderDate", label: "Tanggal Order", type: "date", required: true, half: true },
  {
    key: "IDWarehouse",
    dataKey: "id_warehouse",
    label: "Gudang",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/setup/warehouses", value: "id_warehouse", label: "warehouse_name" },
  },
  { key: "TipePermintaan", label: "Tipe Permintaan", type: "select", refCode: "00021", required: true, half: true },
  { key: "StatusAktif", label: "Status", type: "checkbox" },
];

const detailColumns: ColumnDef[] = [
  { key: "id_item", label: "Kode Item", className: "font-mono" },
  { key: "nama_item", label: "Nama Item" },
  { key: "requested_date", label: "Tanggal Dibutuhkan", className: "whitespace-nowrap" },
  { key: "quantity", label: "Qty", className: "text-right" },
  { key: "unit", label: "Unit" },
  { key: "nama_department", label: "Departemen" },
];

const detailFields: FieldDef[] = [
  {
    key: "IDItem",
    label: "Item",
    type: "select",
    required: true,
    half: true,
    optionsFrom: { path: "/items", value: "id_item", label: "nama_item" },
  },
  { key: "RequestedDate", label: "Tanggal Dibutuhkan", type: "date", required: true, half: true },
  { key: "Quantity", label: "Qty", type: "number", required: true, half: true },
  {
    key: "Unit",
    label: "Unit",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/item-units", value: "kode", label: "keterangan", query: { field2: "All" } },
  },
  {
    key: "IDDepartment",
    label: "Departemen",
    type: "select",
    half: true,
    optionsFrom: { path: "/setup/departments", value: "id_department", label: "nama_department" },
  },
  { key: "Notes", label: "Catatan" },
];

export default function ItemOrdersPage() {
  return (
    <DocPage
      title="Item Order"
      apiPath="/inventory/orders"
      idParam="IDItemOrder"
      listQuery={{ field1: "IDItemOrder", field2: "All" }}
      headerColumns={headerColumns}
      headerFields={headerFields}
      detailColumns={detailColumns}
      detailFields={detailFields}
      detailExtra={(dv, hv) => <DepartmentBudgetPanel detailValues={dv} headerValues={hv} />}
    />
  );
}
