'use client';

// OB Department (Department Opening Balance) — port layar legacy
// Pages/Registration/Department/DepartmentOpeningBalance.aspx.
// BE: be/app/routers/budget.py (GET + POST/PUT/DELETE /setup/dept-openings/rows
// + rows/delete-all + authorize; identitas baris = department+gl_account+
// opening_balance_date — tanpa surrogate id). Legacy menyimpan grid per
// department via delete_all+create per simpan; remake per baris + tombol
// Hapus Semua (soft-delete, bukan hard DELETE legacy) dan otorisasi per
// department TANPA window FOM..EOM magic legacy (lihat header BE).
// Baris terotorisasi TERKUNCI (edit/hapus/delete-all ditolak BE).
// PUT remake hanya mengubah saldo — tanggal & akun adalah PK (ganti = hapus
// lalu tambah baru).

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
import { Badge, Button, DatePicker, Dialog, Field, Input, formatCell } from '@/components/ui';
import { ListPagination } from '@/components/crud';
import { SearchSelect } from '@/components/search_select';

const API_PATH = '/setup/dept-openings';

// akun GL header (header_status=1) tidak boleh dipakai posting — sama seperti
// picker akun di panel other-fees doc.tsx
const noHeaderAcct = (r: any) => !Number(r.header_status ?? 0);

interface ObRow {
  id_department: string;
  gl_account: string;
  account_name: string | null;
  opening_balance_date: string | null;
  balance: number;
  status_otorisasi: number | null;
}

const rowKey = (r: ObRow) => `${r.id_department}|${r.gl_account}|${String(r.opening_balance_date ?? '').slice(0, 10)}`;

export default function DeptOpeningsPage() {
  const { ready, level, module } = useModuleLevel(API_PATH);
  const blocked = ready && module !== undefined && level === 0;

  const [department, setDepartment] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [rows, setRows] = useState<ObRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ObRow | null>(null);
  const [tanggal, setTanggal] = useState('');
  const [glAccount, setGlAccount] = useState('');
  const [glName, setGlName] = useState('');
  const [saldo, setSaldo] = useState('');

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
        query: { id_department: department, q1: search, from: dateFrom, to: dateTo, page, page_size: pageSize },
      });
      setRows(data.rows || []);
      setTotal(Number(data.total ?? (data.rows || []).length));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, department, search, dateFrom, dateTo, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  // badge & tombol otorisasi mencerminkan baris TERPAMANG pada scope
  // department terpilih (otorisasi BE per department)
  const someAuthorized = rows.length > 0 && rows.some((r) => Number(r.status_otorisasi ?? 0) === 1);
  const allAuthorized = rows.length > 0 && rows.every((r) => Number(r.status_otorisasi ?? 0) === 1);

  const openCreate = () => {
    setEditing(null);
    setTanggal(new Date().toISOString().slice(0, 10));
    setGlAccount('');
    setGlName('');
    setSaldo('');
    setFormOpen(true);
  };

  const openEdit = (row: ObRow) => {
    setEditing(row);
    setTanggal(String(row.opening_balance_date ?? '').slice(0, 10));
    setGlAccount(row.gl_account);
    setGlName(row.account_name || '');
    setSaldo(String(row.balance ?? ''));
    setFormOpen(true);
  };

  async function saveForm() {
    if (!department) {
      setError('Pilih Department dulu sebelum menambah/mengubah saldo awal.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (editing) {
        // PUT hanya mengubah saldo; tanggal & akun = locator baris
        await api(`${API_PATH}/rows`, {
          method: 'PUT',
          body: {
            id_department: editing.id_department,
            gl_account: editing.gl_account,
            opening_balance_date: String(editing.opening_balance_date ?? '').slice(0, 10),
            balance: Number(saldo),
          },
        });
        setNotice('Saldo awal tersimpan.');
      } else {
        const res = await api(`${API_PATH}/rows`, {
          method: 'POST',
          body: {
            id_department: department,
            gl_account: glAccount,
            opening_balance_date: tanggal,
            balance: Number(saldo),
          },
        });
        setNotice(`Saldo awal tersimpan (${res.id_register ?? ''}).`);
      }
      setFormOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeRow(row: ObRow) {
    if (
      !(await confirmAction({
        title: 'Hapus Saldo Awal',
        message: `Hapus saldo awal ${row.gl_account} per ${String(row.opening_balance_date ?? '').slice(0, 10)}?`,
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
          opening_balance_date: String(row.opening_balance_date ?? '').slice(0, 10),
        },
      });
      setNotice('Baris saldo awal terhapus.');
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function deleteAll() {
    if (
      !(await confirmAction({
        title: 'Hapus Semua Saldo Awal',
        message:
          `Hapus SEMUA baris saldo awal department ${department} (semua tanggal)?\n` +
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
        body: { id_department: department },
      });
      setNotice(res?.message || 'Baris saldo awal terhapus.');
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
        title: 'Batal Otorisasi Saldo Awal',
        message: `Batalkan otorisasi saldo awal department ${department}?\nBaris kembali bisa diedit dan dihapus.`,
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
        body: { id_department: department, status },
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
          <h1 className="text-xl font-bold">Saldo Awal Department (OB)</h1>
          <p className="text-sm text-slate-500">
            Saldo awal per department per akun GL per tanggal — identitas baris =
            dept + akun + tanggal (tabel warisan tanpa nomor id)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {level >= 3 && department && (
            <>
              {!allAuthorized && (
                <Button variant="secondary" onClick={() => authorize(1)} disabled={busy}>
                  <BadgeCheck size={16} className="inline -mt-0.5 mr-1" />
                  Otorisasi Department Ini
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
              <Button variant="secondary" onClick={deleteAll} disabled={busy}>
                <Trash2 size={15} className="inline -mt-0.5 mr-1 text-red-500" />
                Hapus Semua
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
            <div className="flex items-center gap-1.5 text-sm text-slate-500">
              <span>tgl</span>
              <DatePicker value={dateFrom} onChange={setDateFrom} className="min-w-36" placeholder="—" />
              <span>s/d</span>
              <DatePicker value={dateTo} onChange={setDateTo} className="min-w-36" placeholder="—" />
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
                  <th className="px-3 py-2.5 font-medium">Tanggal</th>
                  <th className="px-3 py-2.5 font-medium">Akun GL</th>
                  <th className="px-3 py-2.5 font-medium">Nama Akun</th>
                  <th className="px-3 py-2.5 font-medium text-right">Saldo</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && !loading && (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                      {department ? 'Tidak ada saldo awal pada filter ini.' : 'Pilih department di atas, atau tambah baris.'}
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={rowKey(row)} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 whitespace-nowrap">{formatCell(String(row.opening_balance_date ?? '').slice(0, 10))}</td>
                    <td className="px-3 py-2 font-mono">{row.gl_account}</td>
                    <td className="px-3 py-2">{formatCell(row.account_name)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{formatCell(row.balance)}</td>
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
        title={editing ? `Edit Saldo Awal ${editing.gl_account}` : 'Tambah Saldo Awal'}
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Department: <b>{department || '(pilih department dulu)'}</b>
          </p>
          {editing ? (
            <>
              <Field label="Tanggal">
                <Input value={String(editing.opening_balance_date ?? '').slice(0, 10)} readOnly className="w-full bg-slate-50" />
              </Field>
              <Field label="Akun GL">
                <Input value={`${editing.gl_account} — ${editing.account_name || ''}`} readOnly className="w-full bg-slate-50" />
              </Field>
              <p className="text-xs text-slate-500">
                Tanggal & akun adalah identitas baris (tidak bisa diganti; mau ganti = hapus lalu tambah baru).
                Yang berubah hanya saldonya.
              </p>
            </>
          ) : (
            <>
              <Field label="Tanggal Saldo Awal" required>
                <DatePicker value={tanggal} onChange={setTanggal} className="w-full" />
              </Field>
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
            </>
          )}
          <Field label="Saldo" required>
            <Input type="number" value={saldo} onChange={(e) => setSaldo(e.target.value)} className="w-full" />
          </Field>
          {!editing && (
            <p className="text-xs text-slate-500">
              Satu akun GL hanya boleh punya satu saldo awal per tanggal per department (guard legacy create).
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(false)}>
            Batal
          </Button>
          <Button
            onClick={saveForm}
            disabled={busy || !saldo || (!editing && (!glAccount || !tanggal))}
          >
            {busy ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
