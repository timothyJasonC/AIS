"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { MODULES } from "@/lib/access";
import { Badge, Button, Dialog, Field, Input, Select, formatCell } from "@/components/ui";

interface UserRow {
  id: number;
  username: string;
  fullname: string;
  role: string;
  id_kantor: string;
  id_cabang: string;
  created_at: string | null;
}

export default function UsersPage() {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [create, setCreate] = useState({ username: "", password: "", fullname: "", role: "user" });
  const [busy, setBusy] = useState(false);

  const [resetFor, setResetFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");

  // module access editor (Odoo-style ACL; BE gate = middleware + remake_access)
  const [accessFor, setAccessFor] = useState<UserRow | null>(null);
  const [accessMap, setAccessMap] = useState<Record<string, string>>({});
  const [accessLoading, setAccessLoading] = useState(false);

  const openAccess = async (u: UserRow) => {
    setAccessFor(u);
    setAccessLoading(true);
    try {
      const d = await api(`/auth/access?username=${encodeURIComponent(u.username)}`);
      setAccessMap(d.access || {});
    } catch (e: any) {
      setError(e.message);
      setAccessMap({});
    } finally {
      setAccessLoading(false);
    }
  };

  async function saveAccess() {
    if (!accessFor) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/auth/access", {
        method: "PUT",
        body: { username: accessFor.username, access: accessMap },
      });
      setNotice(`Hak akses user '${accessFor.username}' disimpan.`);
      setAccessFor(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api("/auth/users");
      setRows(data.rows || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = rows.filter(
    (r) =>
      !search ||
      r.username.toLowerCase().includes(search.toLowerCase()) ||
      (r.fullname ?? "").toLowerCase().includes(search.toLowerCase())
  );

  async function createUser() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/auth/users", { method: "POST", body: create });
      setNotice(`User '${create.username}' berhasil dibuat.`);
      setCreateOpen(false);
      setCreate({ username: "", password: "", fullname: "", role: "user" });
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    if (!resetFor) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/auth/users/${encodeURIComponent(resetFor)}/password`, {
        method: "POST",
        body: { password: newPassword },
      });
      setNotice(`Password user '${resetFor}' berhasil direset.`);
      setResetFor(null);
      setNewPassword("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold">User</h1>
          <p className="text-sm text-slate-500">Manajemen user aplikasi (khusus admin)</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus size={16} className="inline -mt-0.5 mr-1" />
          Tambah User
        </Button>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1 max-w-md">
          <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
          <Input
            className="pl-9 w-full"
            placeholder="Cari username / nama..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button variant="secondary" onClick={load}>
          <RefreshCw size={14} className={`inline -mt-0.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Muat
        </Button>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">{error}</p>}
      {notice && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2">{notice}</p>}

      <div className="bg-white rounded-lg border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200 bg-slate-50">
              <th className="px-3 py-2.5 font-medium">Username</th>
              <th className="px-3 py-2.5 font-medium">Nama Lengkap</th>
              <th className="px-3 py-2.5 font-medium">Role</th>
              <th className="px-3 py-2.5 font-medium">Kantor</th>
              <th className="px-3 py-2.5 font-medium">Cabang</th>
              <th className="px-3 py-2.5 font-medium">Dibuat</th>
              <th className="px-3 py-2.5 font-medium text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && !loading && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                  Tidak ada data.
                </td>
              </tr>
            )}
            {filtered.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2 font-mono">{r.username}</td>
                <td className="px-3 py-2">{r.fullname}</td>
                <td className="px-3 py-2">
                  <Badge tone={r.role === "admin" ? "green" : "slate"}>{r.role}</Badge>
                </td>
                <td className="px-3 py-2 font-mono">{r.id_kantor}</td>
                <td className="px-3 py-2 font-mono">{r.id_cabang}</td>
                <td className="px-3 py-2">{formatCell(r.created_at)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                  <Button size="sm" variant="secondary" onClick={() => openAccess(r)} title="Hak akses modul">
                    <ShieldCheck size={13} className="inline -mt-0.5 mr-1" /> Akses
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setResetFor(r.username)}>
                    <KeyRound size={13} className="inline -mt-0.5 mr-1" /> Reset Password
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Tambah User">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Field label="Username" required>
              <Input value={create.username} onChange={(e) => setCreate({ ...create, username: e.target.value })} className="w-full" />
            </Field>
          </div>
          <div>
            <Field label="Password (min. 6 karakter)" required>
              <Input
                type="password"
                value={create.password}
                onChange={(e) => setCreate({ ...create, password: e.target.value })}
                className="w-full"
              />
            </Field>
          </div>
          <div>
            <Field label="Nama Lengkap">
              <Input value={create.fullname} onChange={(e) => setCreate({ ...create, fullname: e.target.value })} className="w-full" />
            </Field>
          </div>
          <div>
            <Field label="Role">
              <Select value={create.role} onChange={(e) => setCreate({ ...create, role: e.target.value })} className="w-full">
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </Select>
            </Field>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setCreateOpen(false)}>
            Batal
          </Button>
          <Button onClick={createUser} disabled={busy}>
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </Dialog>

      <Dialog open={accessFor !== null} onClose={() => setAccessFor(null)} title={`Hak Akses Modul: ${accessFor?.username ?? ""}`} wide>
        {accessFor?.role === "admin" ? (
          <p className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
            User ini ber-role <b>admin</b> — akses penuh ke semua modul tanpa bisa dibatasi
            (sekaligus jaminan anti-terkunci: admin tidak pernah kehilangan menu Users).
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-500 mb-3">
              Tanpa baris = <b>tanpa akses</b>. Tangga hak akses: <b>Lihat saja</b> &lt;{" "}
              <b>Simpan &amp; hapus</b> &lt; <b>Bisa otorisasi</b> (naik tangga otomatis mencakup
              tangga di bawahnya). Tutup buku dihitung setingkat otorisasi.
            </p>
            {accessLoading && <p className="text-sm text-slate-400 mb-3">Memuat hak akses…</p>}
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                  <th className="px-2 py-2 font-medium">Modul</th>
                  <th className="px-2 py-2 font-medium w-48">Hak akses</th>
                </tr>
              </thead>
              <tbody>
                {MODULES.map((m) => (
                  <tr key={m.key} className="border-b border-slate-100">
                    <td className="px-2 py-2">{m.label}</td>
                    <td className="px-2 py-2">
                      <Select
                        value={accessMap[m.key] ?? ""}
                        onChange={(e) => {
                          const next = { ...accessMap };
                          if (e.target.value) next[m.key] = e.target.value;
                          else delete next[m.key];
                          setAccessMap(next);
                        }}
                        className="py-1.5"
                      >
                        <option value="">— tanpa akses —</option>
                        <option value="read">Lihat saja</option>
                        <option value="write">Simpan &amp; hapus</option>
                        <option value="authorize">Bisa otorisasi</option>
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAccessFor(null)}>
                Batal
              </Button>
              <Button onClick={saveAccess} disabled={busy || accessLoading}>
                {busy ? "Menyimpan..." : "Simpan Hak Akses"}
              </Button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog open={resetFor !== null} onClose={() => setResetFor(null)} title={`Reset Password: ${resetFor ?? ""}`}>
        <Field label="Password Baru (min. 6 karakter)" required>
          <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full" />
        </Field>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setResetFor(null)}>
            Batal
          </Button>
          <Button onClick={resetPassword} disabled={busy || newPassword.length < 6}>
            {busy ? "Menyimpan..." : "Simpan Password"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
