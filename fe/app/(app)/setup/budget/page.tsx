'use client';

// Budget Department — port layar legacy Pages/Registration/Department/SetupBudget.aspx.
// BE: be/app/routers/budget.py (GET + POST/PUT/DELETE /setup/budget/rows +
// rows/delete-all + authorize; identitas baris = department+gl_account+
// budget_type+year+month, tabel tanpa surrogate id). Legacy menyimpan per
// bulan (month picker + repeater Income/Cost/Expanse yang dipisah lewat
// account_class akun GL); remake tampil sbg daftar baris per bulan dgn filter
// department/tahun/bulan — fungsional sama, daftar lebih jujur thd PK.
// budget_type kolom warisan: tidak pernah diisi legacy (selalu 0) -> tidak
// ditampilkan di form, ikut dikirim 0 karena bagian PK.
// Baris terotorisasi TERKUNCI (edit/hapus/delete-all ditolak BE); tombol
// otorisasi menscope department+tahun(+bulan terpilih) lalu daftar dimuat ulang.

import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldOff,
  ShieldX,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useModuleLevel } from '@/lib/access';
import { confirmAction } from '@/components/confirm';
import { Badge, Button, Dialog, Field, Input, Select, formatCell } from '@/components/ui';
import { ListPagination } from '@/components/crud';
import { SearchSelect } from '@/components/search_select';

const API_PATH = '/setup/budget';

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const YEARS = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - 5 + i);

// akun GL header (header_status=1) tidak boleh dipakai posting — sama seperti
// picker akun di panel other-fees doc.tsx
const noHeaderAcct = (r: any) => !Number(r.header_status ?? 0);

interface BudgetRow {
  id_department: string;
  gl_account: string;
  account_name: string | null;
  budget_type: number;
  year: number;
  month: number;
  budget: number;
  status_otorisasi: number | null;
}

const rowKey = (r: BudgetRow) => `${r.id_department}|${r.gl_account}|${r.budget_type}|${r.year}-${r.month}`;

export default function BudgetPage() {
  const { ready, level, module } = useModuleLevel(API_PATH);
  const blocked = ready && module !== undefined && level === 0;

  const [department, setDepartment] = useState('');
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(0); // 0 = semua bulan
  const [search, setSearch] = useState('');

  const [rows, setRows] = useState<BudgetRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // dialog Tambah (null) / Edit baris existing
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BudgetRow | null>(null);
  const [glAccount, setGlAccount] = useState('');
  const [glName, setGlName] = useState('');
  const [formMonth, setFormMonth] = useState(new Date().getMonth() + 1);
  const [nominal, setNominal] = useState('');

  const load = useCallback(async () => {
    if (blocked) {
      setRows([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await api(API_PATH, {
        query: { id_department: department, year, month, q1: search, page, page_size: pageSize },
      });
      setRows(data.rows || []);
      setTotal(Number(data.total ?? (data.rows || []).length));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, department, year, month, search, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  // scope otorisasi/delete-all = filter yang sedang tampil (dept+wajib, tahun,
  // bulan terpilih/semua). Badge & tombol Otorisasi mencerminkan baris TERPAMANG.
  const scopeLabel = `${department || '(semua dept)'} ${year}${month ? ' ' + MONTHS_ID[month - 1] : ' (semua bulan)'}`;
  const someAuthorized = rows.length > 0 && rows.some((r) => Number(r.status_otorisasi ?? 0) === 1);
  const allAuthorized = rows.length > 0 && rows.every((r) => Number(r.status_otorisasi ?? 0) === 1);

  const openCreate = () => {
    setEditing(null);
    setGlAccount('');
    setGlName('');
    setFormMonth(month || new Date().getMonth() + 1);
    setNominal('');
    setFormOpen(true);
  };

  const openEdit = (row: BudgetRow) => {
    setEditing(row);
    setGlAccount(row.gl_account);
    setGlName(row.account_name || '');
    setFormMonth(row.month);
    setNominal(String(row.budget ?? ''));
    setFormOpen(true);
  };

  async function saveForm() {
    if (!department) {
      setError('Pilih Department dulu sebelum menambah/mengubah baris budget.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (editing) {
        // PUT hanya mengubah nominal; kolom identitas = locator baris
        await api(`${API_PATH}/rows`, {
          method: 'PUT',
          body: {
            id_department: editing.id_department,
            gl_account: editing.gl_account,
            budget_type: editing.budget_type,
            year: editing.year,
            month: editing.month,
            budget: Number(nominal),
          },
        });
        setNotice('Nominal budget tersimpan.');
      } else {
        const res = await api(`${API_PATH}/rows`, {
          method: 'POST',
          body: {
            id_department: department,
            gl_account: glAccount,
            budget_type: 0, // kolom warisan legacy — selalu 0 (lihat header BE)
            year,
            month: formMonth,
            budget: Number(nominal),
          },
        });
        setNotice(`Baris budget tersimpan (${res.id_register ?? ''}).`);
      }
      setFormOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeRow(row: BudgetRow) {
    if (
      !(await confirmAction({
        title: 'Hapus Baris Budget',
        message: `Hapus budget ${row.gl_account} untuk ${MONTHS_ID[row.month - 1]} ${row.year}?`,
        confirmLabel: 'Hapus',
        danger: true,
      }))
    )
      return;
    setError('');
    setNotice('');
    try {
      await api(`${API_PATH}/rows`, {
        method: 'DELETE',
        query: {
          id_department: row.id_department,
          gl_account: row.gl_account,
          year: row.year,
          month: row.month,
          budget_type: row.budget_type,
        },
      });
      setNotice('Baris budget terhapus.');
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function deleteAllYear() {
    if (
      !(await confirmAction({
        title: 'Hapus Semua Budget Setahun',
        message:
          `Hapus SEMUA baris budget untuk ${scopeLabel}?\n` +
          'Baris yang sudah diautorisasi membuat operasi ini ditolak — batalkan otorisasi dulu.',
        confirmLabel: 'Hapus Semua',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api(`${API_PATH}/rows/delete-all`, {
        method: 'POST',
        // '' = semua bulan setahun (BE: month kosong -> scope setahun penuh)
        body: { id_department: department, year, month: month || '' },
      });
      setNotice(res?.message || 'Baris budget terhapus.');
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function authorize(status: 0 | 1) {
    if (
      status === 0 &&
      !(await confirmAction({
        title: 'Batal Otorisasi Budget',
        message: `Batalkan otorisasi budget ${scopeLabel}?\nBaris kembali bisa diedit dan dihapus.`,
        confirmLabel: 'Batal Otorisasi',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api(`${API_PATH}/authorize`, {
        method: 'POST',
        body: { id_department: department, year, month: month || '', status },
      });
      setNotice(res?.message || (status === 1 ? 'Terautorisasi.' : 'Otorisasi dibatalkan.'));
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
          <h1 className="text-xl font-bold">Budget Department</h1>
          <p className="text-sm text-slate-500">
            Anggaran per department per bulan — satu baris per akun GL per bulan
            (tabel warisan tanpa nomor id; identitas = dept + akun + tahun + bulan)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {level >= 3 && department && (
            <>
              {!allAuthorized && (
                <Button variant="secondary" onClick={() => authorize(1)} disabled={busy}>
                  <BadgeCheck size={16} className="inline -mt-0.5 mr-1" />
                  Otorisasi {scopeLabel}
                </Button>
              )}
              {someAuthorized && (
                <Button variant="ghost" onClick={() => authorize(0)} disabled={busy}>
                  <ShieldOff size={16} className="inline -mt-0.5 mr-1 text-amber-600" />
                  Batal Otorisasi
                </Button>
              )}
            </>
          )}
          {level >= 2 && department && (
            <>
              <Button variant="secondary" onClick={deleteAllYear} disabled={busy}>
                <Trash2 size={15} className="inline -mt-0.5 mr-1 text-red-500" />
                Hapus Semua Setahun
              </Button>
              <Button onClick={openCreate}>
                <Plus size={16} className="inline -mt-0.5 mr-1" />
                Tambah Baris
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
            <div className="min-w-64">
              <SearchSelect
                fetchPath="/setup/departments"
                valueKey="id_department"
                labelKey="nama_department"
                value={department}
                onChange={(v) => {
                  setDepartment(v);
                  setPage(1);
                }}
                placeholder="— pilih department —"
                className="w-full"
              />
            </div>
            <Select value={String(year)} onChange={(e) => setYear(Number(e.target.value))} className="w-28">
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
            <Select value={String(month)} onChange={(e) => setMonth(Number(e.target.value))} className="w-40">
              <option value="0">Semua bulan</option>
              {MONTHS_ID.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
            <div className="relative flex-1 min-w-48 max-w-xs">
              <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
              <Input
                className="pl-9 w-full"
                placeholder="Cari no. akun GL..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (page !== 1 ? setPage(1) : load())}
              />
            </div>
            <Button variant="secondary" onClick={load}>
              <RefreshCw size={14} className={`inline -mt-0.5 mr-1 ${loading ? 'animate-spin' : ''}`} /> Muat
            </Button>
          </div>

          {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
          {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

          <div className={`bg-white rounded-lg border border-slate-200 overflow-x-auto transition-opacity ${loading ? 'opacity-50' : ''}`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
                  <th className="px-3 py-2.5 font-medium">Bulan</th>
                  <th className="px-3 py-2.5 font-medium">Akun GL</th>
                  <th className="px-3 py-2.5 font-medium">Nama Akun</th>
                  <th className="px-3 py-2.5 font-medium">Tipe</th>
                  <th className="px-3 py-2.5 font-medium text-right">Budget</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                      {department ? 'Tidak ada baris budget pada filter ini.' : 'Pilih department / tahun di atas, atau tambah baris.'}
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={rowKey(row)} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 whitespace-nowrap">
                      {MONTHS_ID[row.month - 1]} {row.year}
                    </td>
                    <td className="px-3 py-2 font-mono">{row.gl_account}</td>
                    <td className="px-3 py-2">{formatCell(row.account_name)}</td>
                    <td className="px-3 py-2 font-mono text-slate-400">{row.budget_type}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{formatCell(row.budget)}</td>
                    <td className="px-3 py-2">
                      {Number(row.status_otorisasi ?? 0) === 1 ? (
                        <Badge tone="green">Otorisasi</Badge>
                      ) : (
                        <Badge tone="amber">Belum Otorisasi</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                      {level >= 2 && Number(row.status_otorisasi ?? 0) === 0 && (
                        <Button size="sm" variant="ghost" onClick={() => openEdit(row)}>
                          <Pencil size={13} className="inline -mt-0.5" />
                        </Button>
                      )}
                      {level >= 2 && Number(row.status_otorisasi ?? 0) === 0 && (
                        <Button size="sm" variant="ghost" onClick={() => removeRow(row)}>
                          <Trash2 size={13} className="inline -mt-0.5 text-red-500" />
                        </Button>
                      )}
                      {Number(row.status_otorisasi ?? 0) === 1 && (
                        <span className="text-xs text-slate-400">terkunci</span>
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
        title={editing ? `Edit Budget ${editing.gl_account} (${MONTHS_ID[editing.month - 1]} ${editing.year})` : 'Tambah Baris Budget'}
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Scope: <b>{department || '(pilih department dulu)'}</b> — tahun <b>{editing ? editing.year : year}</b>
          </p>
          {editing ? (
            <>
              <Field label="Akun GL">
                <Input value={`${editing.gl_account} — ${editing.account_name || ''}`} readOnly className="w-full bg-slate-50" />
              </Field>
              <Field label="Bulan">
                <Input value={`${MONTHS_ID[editing.month - 1]} ${editing.year}`} readOnly className="w-full bg-slate-50" />
              </Field>
              <p className="text-xs text-slate-500">
                Akun & bulan adalah identitas baris (tidak bisa diganti; mau ganti akun/bulan = hapus lalu tambah baru).
                Yang berubah hanya nominalnya.
              </p>
            </>
          ) : (
            <>
              <Field label="Akun GL" required>
                <SearchSelect
                  fetchPath="/setup/gl-accounts"
                  valueKey="account_no"
                  labelKey="account_name"
                  filter={noHeaderAcct}
                  value={glAccount}
                  onChange={(v) => {
                    setGlAccount(v);
                    setGlName('');
                  }}
                  initialLabel={glName}
                  placeholder="— pilih akun GL (leaf) —"
                  className="w-full"
                />
              </Field>
              <Field label="Bulan" required>
                <Select value={String(formMonth)} onChange={(e) => setFormMonth(Number(e.target.value))} className="w-full">
                  {MONTHS_ID.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="text-xs text-slate-500">
                Satu akun GL hanya boleh punya satu baris per bulan (guard legacy create; budget_type warisan = 0).
              </p>
            </>
          )}
          <Field label="Nominal Budget" required>
            <Input type="number" min="0" value={nominal} onChange={(e) => setNominal(e.target.value)} className="w-full" />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button
            onClick={saveForm}
            disabled={busy || !nominal || (!editing && !glAccount)}
          >
            {busy ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
