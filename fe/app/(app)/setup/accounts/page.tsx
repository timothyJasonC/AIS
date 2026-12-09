"use client";

// Halaman "Akun Default" global — port dari halaman Accounting Settings
// (Preferences) app lama + struktur Odoo (screenshot user 2026-12-09):
// section Company / Taxation / Currency / Fixed Assets /
// Project - Cost & Profit Center / Item Default Account, disimpan per
// kantor di setup_references. BE: GET/PUT /setup/accounts →
// app/core/accounts.py (read_all/save_all; daftar field & label ada di
// sana, jadi tambah field baru cukup di BE).
//
// PEMILAHAN ala user: akun "wajah jurnal" (Piutang/Penjualan, Persediaan/
// Hutang, kas pembayaran) TIDAK di halaman ini — itu Akun Default per
// JURNAL di form Setup > Journals (setup_journal.acc_debit/acc_credit).
// Rantai posting (core/accounts.AccountCtx): dokumen > jurnal > halaman ini
// > fallback demo COA. Field di sini yang juga bisa di-override jurnal
// ditandai chip "bisa per jurnal".

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useModuleLevel } from "@/lib/access";
import { Button } from "@/components/ui";
import { SearchSelect } from "@/components/search_select";

interface FieldMeta {
  column: string;
  label: string;
  fallback: string;
  fallback_name: string | null;
}
interface RefData {
  groups: { title: string; keys: string[] }[];
  fields: Record<string, FieldMeta>;
  values: Record<string, string>;
  names: Record<string, string | null>;
  journal_keys: string[];
  // BE core/accounts.UNWIRED_KEYS — field yang belum dibaca mesin posting.
  // UI meroll-nya per section (tidak dihapus: nilai tetap ke-save & field
  // yang sudah terisi tetap tampil dengan chip "belum aktif").
  unwired_keys?: string[];
}

export default function SetupAccountsPage() {
  const { ready, level } = useModuleLevel("/setup/accounts");
  const [data, setData] = useState<RefData | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [showUnwired, setShowUnwired] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api<RefData>("/setup/accounts");
      setData(d);
      setValues(d.values);
      setMsg("");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(
    () => data && Object.keys(values).some((k) => (values[k] ?? "") !== (data.values[k] ?? "")),
    [data, values],
  );

  async function save() {
    if (!data) return;
    setSaving(true);
    setMsg("");
    try {
      const changed: Record<string, string> = {};
      for (const k of Object.keys(data.values)) {
        if ((values[k] ?? "") !== (data.values[k] ?? "")) changed[k] = values[k] ?? "";
      }
      if (Object.keys(changed).length) {
        await api("/setup/accounts", { method: "PUT", body: { values: changed } });
      }
      setMsg("Tersimpan.");
      await load();
    } catch (e: any) {
      setMsg(e.message ?? "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  }

  const writable = ready && level >= 2;

  if (loading && !data) {
    return (
      <div className="text-sm text-slate-400">
        <Loader2 size={14} className="mr-2 inline animate-spin" /> Memuat akun default…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg shadow-sm px-5 py-4">
        <h2 className="text-sm font-bold text-slate-800">Akun Default — Akun Biasa (Global per Kantor)</h2>
        <p className="text-xs text-slate-500 mt-1">
          Account yang dipakai posting otomatis per tipe transaksi bila tidak ada override lebih
          spesifik. Rantai resolusi:{" "}
          <span className="font-mono">dokumen</span> →{" "}
          <span className="font-mono">akun default jurnal</span> (
          <Link href="/setup/journals" className="text-blue-600 hover:underline">
            Setup › Journals
          </Link>
          , kolom Akun Default Debit/Kredit) → halaman ini → akun fallback demo COA. Kosong = ikut
          fallback; field bertanda &quot;bisa per jurnal&quot; bisa digeser per jurnal di Journals.
        </p>
        {/*<p className="text-xs text-slate-500 mt-1">
          Field yang <span className="font-medium text-amber-600">belum dibaca mesin posting</span>{" "}
          (fitur berikutnya) digulung per section — nilainya tetap tersimpan, dan field yang sudah
          terisi tetap ditampilkan.
        </p>*/}
      </div>

      {data?.groups.map((g) => {
        const unwired = new Set(data.unwired_keys ?? []);
        const keys = g.keys.filter((k) => data.fields[k]);
        // yang BELUM di-wire mesin posting & masih kosong => digulung; yang
        // sudah terisi tetap tampil biar setting user tidak tersembunyi.
        const main = keys.filter((k) => !unwired.has(k) || (values[k] ?? ""));
        const folded = keys.filter((k) => unwired.has(k) && !(values[k] ?? ""));
        const open = !!showUnwired[g.title];
        const renderRow = (key: string) => {
          const f = data.fields[key];
          const val = values[key] ?? "";
          const canPerJournal = data.journal_keys.includes(key);
          const isUnwired = unwired.has(key);
          return (
            <tr key={key} className="border-b border-slate-50">
              <td className="px-5 py-3 w-64 align-top">
                <div className="text-xs font-medium text-slate-600">{f.label}</div>
                {canPerJournal && (
                  <span className="inline-block mt-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-600">
                    bisa per jurnal
                  </span>
                )}
                {isUnwired && (
                  <span className="inline-block mt-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-600">
                    belum aktif
                  </span>
                )}
              </td>
              <td className="px-2 py-3 w-80">
                <SearchSelect
                  fetchPath="/setup/gl-accounts"
                  valueKey="account_no"
                  labelKey="account_name"
                  filter={(r: any) => Number(r.header_status ?? 0) !== 1}
                  value={val}
                  onChange={(v) => setValues((p) => ({ ...p, [key]: v }))}
                  initialLabel={data.names[key] ?? ""}
                  placeholder={f.fallback ? "— ikut fallback —" : "— belum diatur —"}
                  className="w-full"
                  disabled={!writable}
                />
              </td>
              <td className="px-5 py-3 text-xs text-slate-500">
                {isUnwired ? (
                  <span className="text-amber-600">tersimpan — belum dibaca mesin posting (fitur berikutnya)</span>
                ) : val ? (
                  data.names[key] ?? <span className="text-slate-400">(nama ikut tersimpan)</span>
                ) : f.fallback ? (
                  <>
                    fallback: <span className="font-mono">{f.fallback}</span>
                    {f.fallback_name ? ` ${f.fallback_name}` : ""}
                  </>
                ) : null}
              </td>
            </tr>
          );
        };
        return (
          <div key={g.title} className="bg-white border border-slate-200 rounded-lg shadow-sm">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800">{g.title}</h3>
            </div>
            <table className="w-full text-sm">
              <tbody>
                {main.map(renderRow)}
                {folded.length > 0 && (
                  <tr>
                    <td colSpan={3} className="px-5 py-2">
                      <button
                        type="button"
                        onClick={() => setShowUnwired((p) => ({ ...p, [g.title]: !open }))}
                        className="text-xs text-slate-500 hover:text-slate-700 underline decoration-dotted"
                      >
                        {open
                          ? `− sembunyikan ${folded.length} field yang belum dipakai mesin posting`
                          : `＋ tampilkan ${folded.length} field yang belum dipakai mesin posting`}
                      </button>
                    </td>
                  </tr>
                )}
                {open && folded.map(renderRow)}
              </tbody>
            </table>
          </div>
        );
      })}

      {writable && (
        <div className="flex items-center gap-3">
          <Button onClick={save} disabled={saving || !dirty}>
            {saving ? "Menyimpan…" : "Simpan Akun Default"}
          </Button>
          {msg && <span className="text-sm text-slate-500">{msg}</span>}
        </div>
      )}
    </div>
  );
}
