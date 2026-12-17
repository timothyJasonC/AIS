"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3, CalendarDays, ChevronRight, Clock, CreditCard, FileCheck2,
  FileText, Lock, NotebookPen, Table2, TrendingDown, TrendingUp, Users, Wallet,
} from "lucide-react";
import { api } from "@/lib/api";
import { confirmAction } from "@/components/confirm";
import { Select, formatIDR } from "@/components/ui";

// Dashboard visual mengikuti referensi "AIS Web" (4.1.2 Main Dashboard):
// baris KPI, kartu Arus Kas + Status Periode, lalu Transaksi Terbaru +
// Persetujuan & Tugas. Angka dikirim BE /dashboard/overview (GL-driven, sama
// dengan Neraca/Laba Rugi); FE hanya merender widget yang boleh dilihat
// caller (show_gl / show_period / approvals sudah difilter RBAC di server).

interface Kpi {
  key: string;
  label: string;
  href: string;
  value: number;
  prev: number;
}
interface FlowMonth {
  bulan: string;
  label: string;
  masuk: number;
  keluar: number;
  saldo: number;
}
interface RecentRow {
  tanggal: string;
  no_dokumen: string;
  no_package: string;
  keterangan: string;
  akun: string;
  debit: number;
  kredit: number;
  status: string;
}
interface Approval {
  key: string;
  label: string;
  sub: string;
  count: number | null;
  href: string;
  tone: string;
  primary: boolean;
}
interface Period {
  date_01: string;
  date_02: string;
  label: string;
  open: boolean;
}
interface Overview {
  today: string;
  anchor: string;
  bulan: string;
  company: string;
  show_gl: boolean;
  show_period: boolean;
  can_close: boolean;
  kpis: Kpi[];
  cashflow: FlowMonth[];
  recent: RecentRow[];
  approvals: Approval[];
  period: Period | null;
}

const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function fmtDate(iso: string) {
  if (!iso) return "-";
  return new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

function monthLabel(d: Date) {
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const CARD = "bg-white rounded-lg border border-slate-200 shadow-sm";

const KPI_STYLE: Record<string, { icon: any; tint: string }> = {
  kas_bank: { icon: Wallet, tint: "bg-blue-50 text-blue-600" },
  piutang: { icon: Users, tint: "bg-emerald-50 text-emerald-600" },
  hutang: { icon: CreditCard, tint: "bg-red-50 text-red-500" },
  pendapatan: { icon: BarChart3, tint: "bg-purple-50 text-purple-600" },
};

function KpiCard({ k }: { k: Kpi }) {
  const { icon: Icon, tint } = KPI_STYLE[k.key] ?? KPI_STYLE.kas_bank;
  const pct = k.prev !== 0 ? ((k.value - k.prev) / Math.abs(k.prev)) * 100 : null;
  const up = (pct ?? 0) >= 0;
  return (
    <Link href={k.href} className={`${CARD} block p-5 transition hover:border-slate-300`}>
      <div className="flex items-center gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${tint}`}>
          <Icon size={20} />
        </span>
        <span className="text-sm font-medium text-slate-600">{k.label}</span>
      </div>
      <div className="mt-3 text-2xl font-bold tabular-nums text-slate-900">{formatIDR(k.value)}</div>
      <div className="mt-2 flex items-center gap-1.5 text-xs">
        {pct === null ? (
          <span className="text-slate-400">— dari bulan lalu</span>
        ) : (
          <>
            {up ? (
              <TrendingUp size={14} className="text-emerald-600" />
            ) : (
              <TrendingDown size={14} className="text-red-500" />
            )}
            <span className={`font-semibold ${up ? "text-emerald-600" : "text-red-500"}`}>
              {Math.abs(pct).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%
            </span>
            <span className="text-slate-400">dari bulan lalu</span>
          </>
        )}
      </div>
    </Link>
  );
}

// ---- Arus Kas: bar grup (masuk/keluar) + garis saldo akhir, satu sumbu Rp --
const CH = { W: 760, H: 290, padL: 96, padR: 14, padT: 10, padB: 30 };
const BLUE = "#3b82f6";
const GREEN = "#22c55e";
const NAVY = "#1f3a5f";

function niceStep(max: number) {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

function CashFlowCard({
  flow, months, onMonths,
}: {
  flow: FlowMonth[];
  months: number;
  onMonths: (n: number) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const { W, H, padL, padR, padT, padB } = CH;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = Math.max(flow.length, 1);
  const max = Math.max(1_000_000, ...flow.map((f) => Math.max(f.masuk, f.keluar, f.saldo)));
  const step = niceStep(max);
  const ticks = Math.ceil(max / step);
  const top = step * ticks;
  const y = (v: number) => padT + plotH * (1 - v / top);
  const groupW = plotW / n;
  const barW = Math.min(24, groupW * 0.3);
  const cx = (i: number) => padL + (i + 0.5) * groupW;

  function bar(x: number, v: number, fill: string) {
    const h = plotH * (v / top);
    if (h <= 0) return null;
    const r = Math.min(3, barW / 2, h);
    const y0 = padT + plotH - h;
    return (
      <path
        d={`M ${x} ${padT + plotH} L ${x} ${y0 + r} Q ${x} ${y0} ${x + r} ${y0}
            L ${x + barW - r} ${y0} Q ${x + barW} ${y0} ${x + barW} ${y0 + r}
            L ${x + barW} ${padT + plotH} Z`}
        fill={fill}
      />
    );
  }

  return (
    <div className={`${CARD} lg:col-span-2`}>
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <h2 className="font-semibold text-slate-800">Arus Kas</h2>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTable((v) => !v)}
            title={table ? "Lihat grafik" : "Lihat tabel"}
            aria-pressed={table}
            className={`rounded-md border p-1.5 ${table ? "border-brand-600 text-brand-600" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
          >
            <Table2 size={15} />
          </button>
          <Select
            value={String(months)}
            onChange={(e) => onMonths(Number(e.target.value))}
            className="w-44"
          >
            <option value={3}>3 Bulan Terakhir</option>
            <option value={6}>6 Bulan Terakhir</option>
            <option value={12}>12 Bulan Terakhir</option>
          </Select>
        </div>
      </div>
      <div className="px-5 pb-4">
        {table ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-3 font-medium">Bulan</th>
                <th className="py-2 pr-3 text-right font-medium">Kas Masuk (Rp)</th>
                <th className="py-2 pr-3 text-right font-medium">Kas Keluar (Rp)</th>
                <th className="py-2 text-right font-medium">Saldo Akhir (Rp)</th>
              </tr>
            </thead>
            <tbody>
              {flow.map((f) => (
                <tr key={f.bulan} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 pr-3 text-slate-700">{f.label}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{formatIDR(f.masuk)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-700">{formatIDR(f.keluar)}</td>
                  <td className="py-2 text-right tabular-nums font-medium text-slate-800">{formatIDR(f.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="relative" onMouseLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Grafik arus kas bulanan">
              {Array.from({ length: ticks + 1 }, (_, i) => (
                <g key={i}>
                  <line x1={padL} x2={W - padR} y1={y(i * step)} y2={y(i * step)} stroke="#e2e8f0" strokeWidth={1} />
                  <text x={padL - 8} y={y(i * step) + 3} textAnchor="end" fontSize={10} fill="#64748b">
                    {`Rp ${(i * step).toLocaleString("id-ID", { maximumFractionDigits: 0 })}`}
                  </text>
                </g>
              ))}
              {flow.map((f, i) => (
                <g key={f.bulan}>
                  {bar(cx(i) - barW - 1, f.masuk, BLUE)}
                  {bar(cx(i) + 1, f.keluar, GREEN)}
                  <text x={cx(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="#64748b">
                    {f.label}
                  </text>
                </g>
              ))}
              {flow.length > 1 && (
                <polyline
                  points={flow.map((f, i) => `${cx(i)},${y(f.saldo)}`).join(" ")}
                  fill="none" stroke={NAVY} strokeWidth={2}
                />
              )}
              {flow.map((f, i) => (
                <circle key={f.bulan} cx={cx(i)} cy={y(f.saldo)} r={4} fill="#fff" stroke={NAVY} strokeWidth={2} />
              ))}
              {flow.map((f, i) => (
                <rect
                  key={f.bulan}
                  x={padL + i * groupW} y={padT} width={groupW} height={plotH}
                  fill="transparent" onMouseEnter={() => setHover(i)}
                />
              ))}
            </svg>
            {hover !== null && flow[hover] && (
              <div
                className="pointer-events-none absolute top-2 z-10 whitespace-nowrap rounded-md bg-slate-900 px-3 py-2 text-xs text-white shadow-lg"
                style={{
                  // clamp di tepi kartu: bulan pertama rata kiri, terakhir rata kanan
                  left: `${((padL + (hover + 0.5) * groupW) / W) * 100}%`,
                  transform: hover >= n - 1
                    ? "translateX(calc(-100% + 12px))"
                    : hover <= 0 ? "translateX(-12px)" : "translateX(-50%)",
                }}
              >
                <div className="mb-1 font-semibold">{flow[hover].label}</div>
                {([
                  ["Kas Masuk", flow[hover].masuk, BLUE],
                  ["Kas Keluar", flow[hover].keluar, GREEN],
                  ["Saldo Akhir", flow[hover].saldo, "#94a3b8"],
                ] as const).map(([label, v, c]) => (
                  <div key={label} className="flex items-center gap-2 py-0.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: c }} />
                    <span className="text-slate-300">{label}</span>
                    <span className="ml-auto pl-4 font-semibold tabular-nums">{formatIDR(v)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-6 text-xs text-slate-600">
              <span className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: BLUE }} /> Kas Masuk
              </span>
              <span className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: GREEN }} /> Kas Keluar
              </span>
              <span className="flex items-center gap-2">
                <span className="relative h-0.5 w-6" style={{ background: NAVY }}>
                  <span className="absolute -top-[3px] left-1/2 -ml-1 h-2 w-2 rounded-full border-2 bg-white" style={{ borderColor: NAVY }} />
                </span>
                Saldo Akhir
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PeriodCard({
  period, canClose, onDone,
}: {
  period: Period | null;
  canClose: boolean;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function closePeriod() {
    if (!period || busy) return;
    const lo = new Date(`${period.date_01}T00:00:00`);
    lo.setMonth(lo.getMonth() + 1);
    const hi = new Date(lo.getFullYear(), lo.getMonth() + 1, 0);
    const ok = await confirmAction({
      title: "Tutup Periode",
      message: `Tutup periode ${period.label} dan buka periode ${monthLabel(lo)}? `
        + "Dokumen baru hanya bisa dibuat di periode terbuka yang baru.",
      confirmLabel: "Tutup Periode",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api("/setup/period", { method: "PUT", body: { date_01: iso(lo), date_02: iso(hi) } });
      onDone();
    } catch (e: any) {
      await confirmAction({ title: "Gagal menutup periode", message: e.message, confirmLabel: "Tutup" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={CARD}>
      <div className="flex items-center gap-2 px-5 py-4">
        <h2 className="font-semibold text-slate-800">Status Periode</h2>
        {period && (
          <span className="ml-auto rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">
            Periode Terbuka
          </span>
        )}
      </div>
      <div className="space-y-4 px-5 pb-5">
        {!period ? (
          <>
            <p className="text-sm text-slate-500">Periode akuntansi belum dikonfigurasi untuk company ini.</p>
            <Link
              href="/setup/companies"
              className="block w-full rounded-md border border-brand-600 py-2 text-center text-sm font-semibold text-brand-600 hover:bg-brand-50"
            >
              Atur Periode
            </Link>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-md bg-emerald-50 p-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-emerald-500 text-white">
                <CalendarDays size={20} />
              </span>
              <span className="min-w-0">
                <span className="block text-xs text-slate-500">Periode Akuntansi Saat Ini</span>
                <span className="block font-bold text-slate-800">{period.label}</span>
                <span className="block text-xs text-slate-500">
                  {fmtDate(period.date_01)} – {fmtDate(period.date_02)}
                </span>
              </span>
            </div>
            <div className="text-sm">
              <div className="flex items-center justify-between py-1.5">
                <span className="text-slate-500">Status</span>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Terbuka</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-slate-500">Tanggal Dibuka</span>
                <span className="font-medium text-slate-700">{fmtDate(period.date_01)}</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-slate-500">Dibuka Oleh</span>
                <span className="font-medium text-slate-700" title="Tidak tercatat di sistem">—</span>
              </div>
            </div>
            {canClose && (
              <button
                type="button"
                onClick={closePeriod}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-brand-600 py-2 text-sm font-semibold text-brand-600 hover:bg-brand-50 disabled:opacity-50"
              >
                <Lock size={15} /> {busy ? "Menutup..." : "Tutup Periode"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function RecentCard({ rows }: { rows: RecentRow[] }) {
  return (
    <div className={`${CARD} self-start lg:col-span-2`}>
      <div className="flex items-center gap-2 px-5 py-4">
        <h2 className="font-semibold text-slate-800">Transaksi Terbaru</h2>
        <Link href="/transactions" className="ml-auto text-sm font-medium text-brand-600 hover:underline">
          Lihat Semua
        </Link>
      </div>
      <div className="overflow-x-auto px-5 pb-4">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="whitespace-nowrap py-2 pr-2 font-medium">Tanggal</th>
              <th className="whitespace-nowrap py-2 pr-2 font-medium">No. Transaksi</th>
              <th className="whitespace-nowrap py-2 pr-2 font-medium">Deskripsi</th>
              <th className="whitespace-nowrap py-2 pr-2 font-medium">Akun</th>
              <th className="whitespace-nowrap py-2 pr-2 text-right font-medium">Debit (Rp)</th>
              <th className="whitespace-nowrap py-2 pr-2 text-right font-medium">Kredit (Rp)</th>
              <th className="whitespace-nowrap py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} className="py-6 text-center text-slate-500">Belum ada transaksi diposting.</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.no_package} className="border-b border-slate-100 last:border-0">
                <td className="whitespace-nowrap py-2.5 pr-2 text-slate-600">{fmtDate(r.tanggal)}</td>
                <td className="whitespace-nowrap py-2.5 pr-2">
                  <Link
                    href={`/transactions?q=${encodeURIComponent(r.no_dokumen)}`}
                    className="font-medium text-brand-600 hover:underline"
                  >
                    {r.no_dokumen}
                  </Link>
                </td>
                <td className="max-w-40 truncate py-2.5 pr-2 text-slate-600">{r.keterangan}</td>
                <td className="max-w-36 truncate py-2.5 pr-2 text-slate-600">{r.akun}</td>
                <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                  {r.debit.toLocaleString("id-ID", { maximumFractionDigits: 2 })}
                </td>
                <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                  {r.kredit.toLocaleString("id-ID", { maximumFractionDigits: 2 })}
                </td>
                <td className="py-2.5">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                    {r.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TONE: Record<string, string> = {
  amber: "bg-amber-50 text-amber-600",
  blue: "bg-blue-50 text-blue-600",
  green: "bg-emerald-50 text-emerald-600",
  slate: "bg-slate-100 text-slate-500",
};

function approvalIcon(key: string) {
  if (key === "payments") return NotebookPen;
  if (key === "sales_invoice") return FileCheck2;
  if (key === "recon") return Clock;
  return FileText;
}

function ApprovalsCard({ rows }: { rows: Approval[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? rows : rows.filter((r) => r.primary);
  const badge = rows.filter((r) => r.primary && (r.count ?? 0) > 0).length;
  return (
    <div className={CARD}>
      <div className="flex items-center gap-2 px-5 py-4">
        <h2 className="font-semibold text-slate-800">Persetujuan & Tugas</h2>
        {badge > 0 && (
          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">
            {badge}
          </span>
        )}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="ml-auto text-sm font-medium text-brand-600 hover:underline"
        >
          {expanded ? "Ringkas" : "Lihat Semua"}
        </button>
      </div>
      <div className="divide-y divide-slate-100 border-t border-slate-100">
        {shown.length === 0 && (
          <div className="px-5 py-6 text-center text-sm text-slate-500">Tidak ada tugas menunggu.</div>
        )}
        {shown.map((r) => {
          const Icon = approvalIcon(r.key);
          return (
            <Link key={r.key} href={r.href} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-md ${TONE[r.tone] ?? TONE.slate}`}>
                <Icon size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium leading-snug text-slate-700">{r.label}</span>
                <span className="block text-xs text-slate-500">{r.sub}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-slate-400" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [ov, setOv] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [bulan, setBulan] = useState("");
  const [months, setMonths] = useState(6);

  const load = useCallback(async () => {
    setError("");
    try {
      setOv(await api<Overview>("/dashboard/overview", { query: { months, bulan } }));
    } catch (e: any) {
      setError(e.message);
    }
  }, [bulan, months]);

  useEffect(() => {
    load();
  }, [load]);

  const now = new Date();
  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return { value: i === 0 ? "" : iso(d).slice(0, 7), label: monthLabel(d) };
  });

  const nothing = ov && !ov.show_gl && !ov.show_period && ov.approvals.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard</h1>
          <p className="text-sm text-slate-500">Ringkasan aktivitas keuangan perusahaan</p>
        </div>
        <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
          <CalendarDays size={15} className="text-slate-500" />
          <span className="text-sm text-slate-500">Periode</span>
          {/* Select custom (panel putih ala app), trigger dibuat menyatu dengan
              kotak Periode: border/padding/ring bawaan trigger dinolkan */}
          <Select
            value={bulan}
            onChange={(e) => setBulan(e.target.value)}
            className="min-w-40 font-semibold [&>button]:border-0 [&>button]:bg-transparent [&>button]:px-0 [&>button]:py-1 [&>button]:ring-0 [&>button]:focus:ring-0"
          >
            {monthOptions.map((m) => (
              <option key={m.label} value={m.value}>{m.label}</option>
            ))}
          </Select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Gagal memuat dashboard: {error}
        </div>
      )}
      {!ov && !error && <div className="py-16 text-center text-slate-400">Memuat dashboard...</div>}
      {nothing && (
        <div className={`${CARD} p-8 text-center`}>
          <div className="mb-1 text-lg font-semibold">Belum ada modul yang bisa diakses</div>
          <p className="mx-auto max-w-md text-sm text-slate-500">
            Dashboard menampilkan ringkasan modul yang hak aksesnya diberikan kepadamu.
            Hubungi administrator untuk meminta akses modul.
          </p>
        </div>
      )}

      {ov?.show_gl && (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {ov.kpis.map((k) => <KpiCard key={k.key} k={k} />)}
        </div>
      )}

      {(ov?.show_gl || ov?.show_period) && (
        <div className="grid gap-5 lg:grid-cols-3">
          {ov.show_gl && <CashFlowCard flow={ov.cashflow} months={months} onMonths={setMonths} />}
          {ov.show_period && <PeriodCard period={ov.period} canClose={ov.can_close} onDone={load} />}
        </div>
      )}

      {ov && (ov.show_gl || ov.approvals.length > 0) && (
        <div className="grid gap-5 lg:grid-cols-3">
          {ov.show_gl && <RecentCard rows={ov.recent} />}
          {ov.approvals.length > 0 && <ApprovalsCard rows={ov.approvals} />}
        </div>
      )}
    </div>
  );
}