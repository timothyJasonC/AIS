"use client";

// Layout login mengacu ke desain referensi "AIS Web" (split screen: panel
// kiri brand/marketing + kanan form). LOGO: semua tempat memakai
// <img src="/logo.svg"> — ganti fe/public/logo.svg dengan logo asli.

import { useState } from "react"; // useEffect dipakai lagi kalau "Ingat saya" diaktifkan
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User,
  Users,
} from "lucide-react";
import { api, setSession } from "@/lib/api";
import { clearAccess } from "@/lib/access";

// TODO(be): "Ingat saya" & "Lupa password" dimatikan dulu — backend belum support.
// const REMEMBER_KEY = "ais_login_user";

function Feature({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="flex items-start gap-4">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/80 text-blue-600 shadow-sm">
        {icon}
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-800">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{desc}</p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  // const [remember, setRemember] = useState(true); // "Ingat saya" dimatikan dulu
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // useEffect(() => {
  //   // "Ingat saya" = isi ulang username kunjungan sebelumnya
  //   setUsername(localStorage.getItem(REMEMBER_KEY) ?? "");
  // }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api("/auth/login", { method: "POST", body: { username, password } });
      setSession(data.token, data.user);
      clearAccess(); // next pages must re-pull THIS user's module access
      // if (remember) localStorage.setItem(REMEMBER_KEY, username);
      // else localStorage.removeItem(REMEMBER_KEY);
      router.replace("/");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-white">
      {/* ---------------- panel kiri: brand + marketing ---------------- */}
      <div className="relative hidden flex-1 flex-col overflow-hidden bg-gradient-to-br from-[#eaf2fc] via-[#e3eefb] to-[#d8e9f6] px-12 py-10 lg:flex xl:px-16">
        {/* wave dekorasi bawah */}
        <svg
          className="pointer-events-none absolute inset-x-0 bottom-0 h-72 w-full"
          viewBox="0 0 900 300"
          preserveAspectRatio="none"
          aria-hidden
        >
          <path d="M0,180 C220,120 420,240 900,140 L900,300 L0,300 Z" fill="#cfe3f5" opacity="0.7" />
          <path d="M0,230 C260,170 520,280 900,200 L900,300 L0,300 Z" fill="#b9d9ee" opacity="0.6" />
          <path d="M0,270 C300,220 600,300 900,250 L900,300 L0,300 Z" fill="#a5cfe8" opacity="0.5" />
        </svg>
        {/* dedaunan kiri bawah */}
        <svg
          className="pointer-events-none absolute -left-6 bottom-0 h-64 w-40 text-[#7fb6a4]"
          viewBox="0 0 160 260"
          fill="currentColor"
          aria-hidden
        >
          <path d="M40 260 C30 180 60 120 40 40 C70 110 60 190 70 260 Z" opacity="0.8" />
          <path d="M70 260 C80 190 120 150 150 120 C120 180 100 210 95 260 Z" opacity="0.6" />
          <path d="M30 260 C10 210 10 160 0 130 C30 170 40 210 45 260 Z" opacity="0.7" />
        </svg>

        {/* brand */}
        <div className="relative flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="Logo AIS Web" className="h-12 w-12" />
          <div>
            <p className="text-xl font-extrabold tracking-tight text-slate-800">AIS Web</p>
            <p className="text-xs text-slate-500">Accounting Information System</p>
          </div>
        </div>

        <h1 className="relative mt-16 text-4xl font-extrabold leading-tight tracking-tight text-slate-800 xl:text-5xl">
          Sistem Informasi
          <br />
          Akuntansi Terintegrasi
        </h1>
        <p className="relative mt-6 max-w-md text-sm leading-relaxed text-slate-600">
          Kelola data keuangan, transaksi, dan laporan perusahaan dengan lebih
          mudah, akurat, dan transparan.
        </p>

        <div className="relative mt-12 space-y-7">
          <Feature
            icon={<BarChart3 size={20} />}
            title="Laporan Keuangan Real-time"
            desc="Akses laporan keuangan kapan saja"
          />
          <Feature
            icon={<ShieldCheck size={20} />}
            title="Kontrol & Persetujuan"
            desc="Alur persetujuan yang aman dan terstruktur"
          />
          <Feature
            icon={<Users size={20} />}
            title="Multi-Role Access"
            desc="Untuk Staff Accounting, Finance Manager, Auditor dan pihak terkait lainnya"
          />
        </div>

        {/* ilustrasi laptop + kartu keuangan */}
        <svg
          className="pointer-events-none absolute bottom-2 right-0 w-[480px] max-w-[55%] xl:w-[540px]"
          viewBox="0 0 540 380"
          fill="none"
          aria-hidden
        >
          {/* kartu Rp */}
          <g>
            <rect x="30" y="150" width="110" height="80" rx="10" fill="#ffffff" />
            <text x="48" y="185" fontSize="26" fontWeight="700" fill="#2f6bdb">Rp</text>
            <rect x="48" y="198" width="70" height="6" rx="3" fill="#d3e2f4" />
            <rect x="48" y="210" width="50" height="6" rx="3" fill="#d3e2f4" />
          </g>
          {/* kalkulator */}
          <g>
            <rect x="170" y="90" width="70" height="90" rx="10" fill="#ffffff" />
            <rect x="180" y="100" width="50" height="18" rx="4" fill="#dbeafe" />
            <circle cx="188" cy="132" r="5" fill="#93c5fd" />
            <circle cx="205" cy="132" r="5" fill="#93c5fd" />
            <circle cx="222" cy="132" r="5" fill="#93c5fd" />
            <circle cx="188" cy="150" r="5" fill="#93c5fd" />
            <circle cx="205" cy="150" r="5" fill="#93c5fd" />
            <circle cx="222" cy="150" r="5" fill="#93c5fd" />
            <circle cx="188" cy="168" r="5" fill="#93c5fd" />
            <circle cx="205" cy="168" r="5" fill="#93c5fd" />
            <circle cx="222" cy="168" r="5" fill="#60a5fa" />
          </g>
          {/* laptop */}
          <g>
            <rect x="120" y="170" width="300" height="170" rx="12" fill="#1e293b" />
            <rect x="132" y="182" width="276" height="140" rx="6" fill="#334155" />
            {/* sidebar */}
            <rect x="140" y="190" width="46" height="124" rx="4" fill="#1e293b" />
            <rect x="148" y="200" width="30" height="5" rx="2.5" fill="#64748b" />
            <rect x="148" y="212" width="30" height="5" rx="2.5" fill="#475569" />
            <rect x="148" y="224" width="30" height="5" rx="2.5" fill="#475569" />
            {/* header */}
            <rect x="194" y="190" width="206" height="14" rx="4" fill="#1e293b" />
            {/* bar chart */}
            <rect x="194" y="212" width="110" height="70" rx="4" fill="#ffffff" />
            <rect x="204" y="252" width="12" height="22" rx="2" fill="#2f6bdb" />
            <rect x="222" y="240" width="12" height="34" rx="2" fill="#2f6bdb" />
            <rect x="240" y="228" width="12" height="46" rx="2" fill="#60a5fa" />
            <rect x="258" y="246" width="12" height="28" rx="2" fill="#2f6bdb" />
            <rect x="276" y="234" width="12" height="40" rx="2" fill="#60a5fa" />
            {/* pie chart */}
            <rect x="312" y="212" width="88" height="70" rx="4" fill="#ffffff" />
            <circle cx="356" cy="247" r="24" fill="#dbeafe" />
            <path d="M356 247 L356 223 A24 24 0 0 1 377 259 Z" fill="#2f6bdb" />
            <path d="M356 247 L377 259 A24 24 0 0 1 344 269 Z" fill="#60a5fa" />
            {/* line */}
            <rect x="194" y="288" width="206" height="26" rx="4" fill="#ffffff" />
            <path d="M202 306 L226 298 L250 304 L274 294 L298 300 L322 292 L346 298 L370 290 L392 296" stroke="#2f6bdb" strokeWidth="3" fill="none" strokeLinecap="round" />
            {/* base */}
            <path d="M100 340 L440 340 L460 356 L80 356 Z" fill="#cbd5e1" />
            <rect x="240" y="340" width="60" height="6" rx="3" fill="#94a3b8" />
          </g>
          {/* kartu bar chart kanan */}
          <g>
            <rect x="430" y="120" width="80" height="100" rx="10" fill="#ffffff" />
            <rect x="442" y="176" width="10" height="28" rx="2" fill="#34d399" />
            <rect x="458" y="160" width="10" height="44" rx="2" fill="#34d399" />
            <rect x="474" y="144" width="10" height="60" rx="2" fill="#10b981" />
            <rect x="490" y="168" width="10" height="36" rx="2" fill="#34d399" />
          </g>
          {/* kartu pie kanan bawah */}
          <g>
            <rect x="420" y="250" width="90" height="80" rx="10" fill="#ffffff" />
            <circle cx="465" cy="290" r="26" fill="#dcfce7" />
            <path d="M465 290 L465 264 A26 26 0 0 1 488 302 Z" fill="#10b981" />
            <path d="M465 290 L488 302 A26 26 0 0 1 452 314 Z" fill="#34d399" />
          </g>
        </svg>
      </div>

      {/* ---------------- panel kanan: form ---------------- */}
      <div className="flex flex-1 items-center justify-center bg-[#f7f9fc] px-6 py-10 lg:bg-white">
        <div className="w-full max-w-md rounded-2xl bg-white p-10 shadow-[0_12px_40px_rgba(30,64,175,0.10)]">
          {/* brand */}
          <div className="flex items-center justify-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.svg" alt="Logo AIS Web" className="h-12 w-12" />
            <div>
              <p className="text-xl font-extrabold tracking-tight text-slate-800">AIS Web</p>
              <p className="text-xs text-slate-500">Accounting Information System</p>
            </div>
          </div>

          <h1 className="mt-8 text-center text-2xl font-extrabold tracking-tight text-slate-800">
            Masuk ke AIS Web
          </h1>
          <p className="mx-auto mt-3 max-w-[260px] text-center text-sm leading-relaxed text-slate-500">
            Silakan masuk dengan akun Anda untuk mengakses sistem.
          </p>

          <form onSubmit={submit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="login-user" className="mb-2 block text-sm font-semibold text-slate-700">
                Email / Username
              </label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-user"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan email atau username"
                  autoFocus
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-pass" className="mb-2 block text-sm font-semibold text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-pass"
                  type={showPw ? "text" : "password"}
                  className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-700 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                />
                <button
                  type="button"
                  aria-label={showPw ? "Sembunyikan password" : "Tampilkan password"}
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* TODO(be): "Ingat saya" & "Lupa password" disembunyikan dulu — backend belum ada.
            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                />
                Ingat saya
              </label>
              <a href="#" className="text-sm font-medium text-blue-600 hover:text-blue-700">
                Lupa password?
              </a>
            </div>
            */}

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-[#2f6bdb] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? "Masuk..." : "Masuk"}
            </button>
          </form>

          <div className="my-6 flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            atau
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <div className="flex items-start gap-3 rounded-xl bg-blue-50 p-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-blue-600">
              <Users size={18} />
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Role-based access untuk{" "}
              <span className="font-semibold text-slate-700">
                Staff Accounting, Finance Manager, Auditor
              </span>{" "}
              dan peran lainnya sesuai hak akses.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}