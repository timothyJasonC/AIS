# PRD — BeMediOn (Remake ERP MEDIAN)

> **Versi:** 0.1 (draft) — 2026-11-25
> **Sumber:** `README.md`, `PROGRESS.md` (hingga sesi 26, 2026-11-22), `docs/BACKEND_CONTRACT.md`, `docs/FRONTEND_CONTRACT.md`, log git (37 commit, 2026-11-08 s.d. 2026-11-23).
> Legenda: ✅ selesai & teruji · 🟡 sebagian/ada deviasi · ⬜ belum / TBD.

---

## 1. Executive Summary & Objective

**BeMediOn — Beyond Accounting. Always On.** adalah remake total ERP MEDIAN lama (ASP.NET WebForms + MySQL/MariaDB, 566 stored procedure) menjadi aplikasi web modern: **Next.js 15 + FastAPI (Python 3.12) + PostgreSQL 17**, dengan seluruh logika bisnis dipindah ke **service layer Python** (SQLAlchemy 2.0 async + asyncpg). SP legacy sengaja tidak diporting — hanya jadi referensi perilaku (`docs/sp_signatures.txt`).

**Kenapa remake:** ERP legacy tidak bisa di-maintain (logika terpendam di ratusan SP + WebForms), tidak multi-company secara benar, dan UX ketinggalan. Remake menargetkan **parity fitur inti** (sales, purchase, inventory, GL, aset tetap, pelaporan) sekaligus **UX pola Odoo** (halaman record per entitas, switcher company, laporan kertas ala report, drill-down buku besar) — di atas skema DB legacy yang dikonversi penuh (163 tabel + 5 views) supaya data lama tetap kompatibel.

**Objective — definisi "core done" yang sudah terbukti jalan:**

1. Rantai dokumen penuh: Quotation → SO → DO → Invoice → Return (sales); Quotation → PO → Receive Item → Return → Invoice (purchase) — dengan auto-total header, chain-copy baris antar-dokumen, consumed-marking anti-duplikasi referensi.
2. Pembukuan penuh: posting GL otomatis dari dokumen (JINV/PINV/JPAY/FAS/DEPR/DSP/JCL), jurnal manual + reverse (RVL), saldo awal (OB), trial balance & tutup buku bergerbang, Neraca `balanced=true` + Laba Rugi gaya buku besar drill-down, export PDF/XLSX.
3. Stok benar: mutasi stok per dokumen, kartu stok (ledger), gerbang anti-minus, moving-average re-blend.
4. Multi-company ala Odoo: GL benar-benar terpisah per company (tabel jurnal ber-`id_kantor`), switcher di header, logika branch/cabang lama dihapus.
5. Siap pakai: RBAC per modul per user, dashboard role-aware, import/export xlsx+CSV generik, deploy staging+production via GitLab CI.

**Non-goal eksplisit:** UI kamus referensi multi-bahasa (ditolak user), port 566 SP satu-per-satu, upload bank statement, modul legacy Utility Backup & Intern Reports (digantikan script ops + laporan remake).

---

## 2. Core Modules & Feature Mapping

| Modul | Fitur Utama (remake) | Endpoint / Halaman Kunci | Status |
|---|---|---|---|
| Auth & Users | JWT login (bcrypt, tabel app `remake_users`), CRUD users, lihat hak akses sendiri | `/auth/login|me|users|permissions`, `/setup/users` | ✅ |
| Multi-company | Switcher ala Odoo (company aktif = claim JWT), create company + bootstrap per company (periode, COA default 23 akun, employee types), GL kepisah per company (5 tabel jurnal + PK ber-`id_kantor`, migrasi idempoten saat boot) | `/auth/companies`, `POST /auth/company`, `/setup/companies` | ✅ (ACL per-company per user ⬜ TBD) |
| RBAC & Akses | 8 modul × tangga level read<write<authorize; middleware path→module; guard per-entity utk IO; gate tombol + filter sidebar | `core/access.py`, `GET/PUT /auth/access` | ✅ |
| Master Data | Item (tipe, Stok Awal, edit Stok Saat Ini → auto Item Adjustment, kartu grouping), Customer/Vendor + chatter dokumen terkait, rekening bank, karyawan + tipe, kategori item, unit, working area, payment terms | `/items*`, `/customers*`, `/vendors*`, `/bank-accounts`, `/setup/*`; halaman record `/items/[slug]` dst | ✅ |
| Setup & Konfigurasi | COA/GL (rename akun by `reg_no`, import/export round-trip), gudang, departemen, pajak & fiscal type, day-off (auto-generate), tipe transaksi, parameter sistem, tipe aset, company | `/setup/*` | ✅ |
| Sales | Quotation → SO → DO → Invoice(type=1) → Return; auto-total header; chain-copy baris; consumed-marking sumber (status_aktif 4/5); other-fees; flag Taxable per baris; posting JINV/PINV saat authorize (void saat un-authorize) | `/sales/*` (5 halaman) | ✅ |
| Purchase | PQ → PO → Receive Item → Return → Invoice(type=2); dekorasi harga RI dari PO; carry-through tag analytic PO→RI→PI | `/purchase/*` (5 halaman) | ✅ |
| Inventory | Item Order, Transfer (auto-baris dr item order), Adjustment, **mutasi stok** (`core/stock.py`: arah per tipe dokumen, gerbang anti-minus global+gudang, un-authorize simetris, recalc lintas bulan), Stok Sekarang + kartu mutasi per item, Item Grouping, saldo awal item | `/inventory/*`, `GET /inventory/stock[/ledger]`, script `recalc_stock` | ✅ (material_in_used ⬜) |
| Jurnal Umum & Posting | Jurnal manual (MJE/JU), wizard Saldo Awal (OB), **hanya-reverse** (RVL; delete ditolak; undo-reverse), posting otomatis invoice/pembayaran/aset/penutup, inquiry jurnal lintas sumber | `/journal*`, `/journal/{paket}/reverse`, `core/posting.py`, `/transactions` | ✅ (akun GL posting masih konstanta hardcoded 🟡) |
| Pembayaran & Recon | Advance payment (TUNAI→1101 / BANK→rekening), alokasi FIFO ke invoice (JPAY), outstanding + apply/unapply | `/payments`, `/recon` | ✅ (upload bank statement ⬜ TBD) |
| Aset Tetap | CRUD+authorize (FAS), penyusutan bulanan fiskal garis-lurus (DEPR), disposal DSP (rugi/laba + balik akumulasi), import/export + bulk authorize | `/assets*` | ✅ |
| Buku Kas/Bank | Running balance per akun kas/bank | `/cashbook` | ✅ |
| Laporan Keuangan | Neraca & Laba Rugi **gaya buku besar** (window akumulasi 1 Jan, drill-down baris jurnal per akun, plug Laba Tahun Berjalan penyeimbang), Trial Balance + tutup/unpost JCL + gerbang budget/OB dept, dashboard role-aware, export PDF (reportlab) & XLSX (openpyxl) per nama company | `/reports/balance-sheet[/lines|/export]`, `/reports/profit-loss…`, `/reports/trial-balance`, `/dashboard` | ✅ |
| Budget & Analytic | Department Budget + Dept Opening Balance (gerbang Tutup Buku + panel info di Item Order), analytic account master + tag per baris PO/PI & other-fees, laporan Commitment vs Aktual | `/setup/budget`, `/setup/dept-openings`, `/setup/analytic`, `/reports/analytic[/export]` | 🟡 v1: purchase_return belum kurangi aktual; tag sales/quotation ⬜; laporan realisasi budget ⬜ TBD |
| Import / Export generik | xlsx + CSV: template, preview dry-run (checklist BARU/UPDATE/LEWAT/ERROR), commit token 15 mnt; jurnal import INSERT-only anti dobel-posting; dokumen export-only; COA match by reg_no | `/io/entities|template|preview|commit`, `/journal/import/*` | ✅ |

**Modul legacy yang TIDAK diport (keputusan tercatat):** Utility Backup (→ `../backup/backup_db.sh|restore_db.sh|refresh_db.sh`), Intern Reports (→ laporan remake), Account/Register/TFA ASP.NET (→ reset password via Users), `material_in_used`, SN/batch, multi-bahasa.

---

## 3. Key System Requirements & Architecture [TBD]

> [TBD] = masih open decision; sisanya requirement yang sudah berjalan & terverifikasi.

### 3.1 Functional requirements (ekstrak)

- **Otorisasi dokumen/master:** semua entitas ber-`status_otorisasi`; terotorisasi menolak edit/hapus; tersedia un-authorize (dokumen: void jurnal + balikin stok; master: untuk edit).
- **Gerbang periode:** create/authorize di luar jendela `system_date` EOM ditolak 400; update/delete/hapus valid selama dokumen belum pernah diotorisasi; bootstrap membuka bulan berjalan otomatis. Tutup buku bergerbang (TB harus balance, belum pernah ditutup, budget/OB dept terotorisasi semua).
- **Counter kode:** `ref_sys` per company per modul (MJE/RVL/JIV/JPAY/FAS/CBG/…), self-create saat company baru.
- **Stok:** hanya item stockable (service/non-inventory/fob keluar gudang di-skip); minus ditolak; un-authorize ditolak bila stok sudah terlanjur terpakai (deviasi sadar dari legacy yang membiarkan drift).
- **Multi-company:** semua query scope `id_kantor` dari token; pindah company = re-issue JWT; company baru otomatis di-bootstrap (periode + COA default + employee types), penomoran COA custom perusahaan tidak pernah kesenggol.
- **Audit & soft delete:** stamp create/update/delete user+date otomatis; delete master/dokumen = `status_data=0`; jurnal manual hanya reverse.

### 3.2 Non-functional requirements

| Aspek | Requirement | Status |
|---|---|---|
| Auth | JWT (bcrypt password), token claim berisi user+kantor+cabang+role | ✅ |
| RBAC | Tanpa row `remake_access` = tanpa akses; admin bypass anti-lockout; middleware di BE (penjaga sejati), gate FE kosmetik | ✅ |
| Multi-tenancy | Isolasi per `id_kantor` sampai level PK tabel jurnal + view; ACL user-per-company | ✅ / ⬜ TBD |
| Performa | List = pagination server + projection kolom slim (blob tak ikut), ILIKE search, EXPLAIN Index Scan+Limit | ✅ |
| Migrations | Tanpa Alembic; DDL app-tabel + migrasi idempoten jalan saat boot (`core/seed.py`) | ✅ pola; ⬜ TBD pindah ke migration tool utk produksi |
| Backups | `backup/backup_db.sh` (pg_dump timestamped), restore 1 transaksi, refresh DB dari nol; sudah diuji load bersih | ✅ |
| Observability | `GET /api/health` dipake CI wait; log uvicorn; tidak ada metrics/APM | 🟡 / ⬜ TBD |
| Keamanan prod | `JWT_SECRET`/`SEED_ADMIN_PASSWORD` dev wajib ganti; secret staging via Relic/Vault, prod via CI File var | ✅ mekanisme; ⬜ TBD rotasi & hardening |
| Kapasitas/HA | Single-host (server 182), staging+prod satu host dua stack | ⬜ TBD (kapasitas, HA, monitoring) |

---

## 4. Project Development Timeline [TBD]

Berdasarkan log git (37 commit; sesi 1–5 pra-repo berjalan awal Nov sebelum `Init main project`) + blok resume `PROGRESS.md`:

| Fase | Tanggal | Commit | Milestone |
|---|---|---|---|
| 0. Fondasi | ~1–7 Nov 2026 | (pra-repo) | Scaffold be/fe, SP-caller generik era MariaDB → **refactor ORM service-layer penuh** (6 Nov), lifecycle sales/purchase teruji |
| 1. PG + Laporan Odoo | 8–9 Nov | 3 | **Migrasi DB → PostgreSQL 17** (`convert_schema.py`, SP tidak diport), Neraca/Laba Rugi ala report Odoo, UI polish + export PDF/XLSX, rebrand **BeMediOn**, deploy production `bemedion.buana.ai` (server 182) |
| 2. GL core | 10 Nov | 4 | Jurnal umum + Saldo Awal, import/export semua entity, pembayaran+recon, aset tetap+penyusutan+disposal, trial balance & tutup buku, cash book, halaman record ala Odoo |
| 3. RBAC & parity | 11–12 Nov | 12 | RBAC modul per user, layar setup parity (5 entity), Item Order, un-authorize, pickers valuta/negara/dati2, CSV import, script ops backup/restore, **dashboard role-aware**, auto-total + chain-copy + consumed-marking |
| 4. Batch parity legacy | 14–16 Nov | 7 | Reverse jurnal RVL, edit/hapus 1 baris detail, other-fees UI, day-off, tipe transaksi, budget dept + gerbang closing, item grouping, sysconfig, aset bulk; fix COA reg_no round-trip; fix label kelas akun, GL adjustment |
| 5. Stok & staging | 17–18 Nov | 8 | **Mutasi stok `core/stock.py`** + halaman Stok Sekarang/kartu + recalc, flag Taxable ke DB, deploy staging (CI + Relic/Vault), **analytic account procurement** + laporan Commitment vs Aktual, budget polish |
| 6. Multi-company | 22–23 Nov | 3 | Switcher company ala Odoo, **logika branch/cabang dihapus total**, GL kepisah per company (migrasi `id_kantor` + PK + fix fan-out view), fix aftermath + hardening login |
| 7. Berikutnya | TBD | — | Kandidat (lihat §5 + daftar sisa PROGRESS): ACL per-company, posting GL dari dokumen inventory, bank statement recon, laporan realisasi budget, migration tool, klik-uji browser menyeluruh |

---

## 5. Risk Assessment & Mitigations

| # | Risiko | Dampak | Mitigasi | Status |
|---|---|---|---|---|
| 1 | **Downtime deploy = window migrasi DDL** (ADD COLUMN / swap PK / DROP-CREATE view jalan saat be start; tabel jurnal besar memblokir boot) | Startup lama/gagal saat upgrade produksi | Uji di staging dulu; ke depan: skrip migrasi eksplisit pra-deploy, bukan boot | ⬜ TBD |
| 2 | **Skema tanpa Alembic** — DDL tersebar di `schema.sql` + migrasi idempoten boot | Drift skema antar environment sulit dilacak | Guard idempoten + komentar definisi view terpusat; `refresh_db.sh` untuk reset; TBD: migration tool | 🟡 |
| 3 | **Akun posting GL hardcoded** (1103/4101/2102/5101/1104/1101/2101; halaman Setup Transaction types belum dikonsumsi posting) | Salah posting utk perusahaan dgn COA custom | Keputusan: konsumsi `setup_transaksi` sbg source akun | ⬜ TBD |
| 4 | **Multi-company belum ada ACL per user** — semua user login bisa switch ke company mana pun | Kebocoran data antar company dlm satu server | Tabel `remake_access` per company + guard resolve company di token | ⬜ TBD |
| 5 | **Recon tanpa bank statement** — pencocokan hanya alokasi pembayaran manual | Volume rekonsiliasi bank nyata belum teruji | Eksplorasi import statement (format mutasi) sbg fitur berikutnya | ⬜ TBD |
| 6 | **Klik-uji browser sebagian besar belum** (verifikasi dominan curl/API + build) | Regresi UX tak terlihat sampai user pakai | Sweep manual per rilis di staging; PROGRESS sudah track per sesi | 🟡 |
| 7 | **Gap parity legacy tersisa** (material_in_used, SN/batch, posting GL dokumen inventory, laporan realisasi budget, validasi stok per-tanggal) | Permintaan user lapangan di luar cakupan | Daftar eksplisit di PROGRESS §"Belum"; prioritas diminta user | 🟡 |
| 8 | **Secrets dev di compose** (`dev-secret-change-me`, admin/admin123) | Kompromi jika kebawa produksi | compose dev terpisah dari `deploy/`; staging via Relic/Vault, prod File var CI; TBD: rotasi & hapus hint | 🟡 |
| 9 | **Rantai dokumen ber-pk 1-baris-per-item** (pola legacy: 1 item tak bisa 2 baris di dokumen sama) | Limitasi input nyata user | Diketahui; evaluasi redesign detail PK = keputusan besar | ⬜ TBD |
| 10 | **Staging & production satu host** (server 182, dua stack) | SPOF; beban bersama | resource_group CI, port terpisah, volume terpisah; TBD: monitoring/backup offsite | 🟡 |
| 11 | **Bug laten porting generik** (heuristik camel→snake buang key tak dikenal diam-diam; sudah bolak-balik bikin bug: Taxable, GLAccount, warehouse_from, RegNumber) | Field hilang tanpa pesan | Tabel EXCEPTIONS params.py/keymap.ts + uji round-trip per field; pertimbangkan strict-mode unknown key | 🟡 |
| 12 | **Data legacy pra-fitur** (stok negatif dr dokumen tanpa OB, ref kotor) | Laporan stok jujur tapi "aneh" bagi user lama | `recalc_stock` + keputusan per data; DB produksi target = kosongan (tanpa migrasi data lama) | ✅ keputusan |

---

## 6. Architecture

### 6.1 Komponen & alur

```
Browser (FE Next.js 15, App Router + Tailwind v4)
  │  components generik: EntityCrudPage | DocPage | ReportSheet | SearchSelect | DatePicker | GlobalConfirm
  │  lib/api.ts (JWT + blob download) · lib/access.ts (mirror RBAC) · CompanySwitcher
  ▼  /api/* (nginx: /api/ → be, sisanya → fe)
FastAPI (Python 3.12, uvicorn)
  ├ middleware RBAC (core/access.py: path → modul → level)
  ├ routers (tipis): auth, setup, masters, sales, purchase, inventory, journal,
  │            posting-aware: payments, recon, assets, cashbook, trial_balance,
  │            reports, budget, dayoff, trx_type, sysconfig, item_grouping, io
  └ core = service layer (logika SP legacy di sini, TANPA SP):
       service.py    list/update/soft-delete/authorize + counter ref_sys + dup-guard + audit stamp + gerbang periode
       doc_crud.py   factory dokumen (DocSpec): header+details+other-fees, chain-copy price join,
                     consumed-marking, recalc totals, hook authorize → posting + mutasi stok
       posting.py    post_pairs/void_legs → master_transaksi (JINV/PINV/JPAY/FAS/DEPR/DSP/JCL)
       stock.py      mutasi stok + ledger item_saldo/qty_item_by_warehouse/item_history + rebuild/recalc
       company.py    list/create company, resolve cabang, bootstrap company baru
       seed.py       bootstrap idempoten saat boot (users, RBAC, periode, COA, ref labels, migrasi DDL)
       params.py+registry.py  mapping payload PascalCase↔kolom snake_case + registry 27+ entity utk IO
  ▼
PostgreSQL 17 (skema legacy hasil convert_schema.py: 163 tabel + 5 views,
identifier quoted case-preserved; 566 SP & 21 function TIDAK ada)
```

### 6.2 Keputusan kunci

- **Schema-first legacy-compat:** DB = dump legacy dikonversi (`db/pg/convert_schema.py` → `schema.sql`), identifier mixed-case di-quote supaya refleksi SQLAlchemy cocok; view `view_all_transaksi` didefinisikan ulang dari konstanta Python tiap boot (anti drift).
- **Logic di Python, data di skema lama:** semua guard SP (otorisasi, dup, periode, counter) diport ke service layer; SP & FE ASP.NET hanya rujukan (`docs/sp_signatures.txt`, halaman legacy).
- **Multi-company = token claim:** company aktif di JWT; `ctx()` mengembalikan (kantor, cabang) tetapi sejak sesi 26 cabang bukan filter — hanya write-tag & pair-key ledger stok. PK 5 tabel jurnal ikut `id_kantor`.
- **Factory-driven:** satu `DocSpec`/`register_master`/`register_setup` menghasilkan CRUD+authorize+IO+RBAC konsisten utk 40+ entity; FE halaman = config kecil di atas EntityCrudPage/DocPage.
- **Idempoten di semua sisi:** seed/migrasi boot, posting (flag otorisasi berubah baru jalan), backfill consumed-mark, seed ref — supaya restart/repeat aman.
- **App-owned tables:** `remake_users` + `remake_access` DDL idempoten, bukan bagian skema legacy.

### 6.3 Deployment & CI/CD

- **Dev:** `docker compose up -d --build` — db :5433, be :8000 (hot-reload), fe :3000 (image standalone / `npm run dev`).
- **Server 182** (repo.buana.ai GitLab → runner shell): nginx publik → `bemedion.buana.ai` (prod, stack `bemedion`, be 3022/fe 3023) dan `bemedion-staging.buana.ai` (stack `bemedion-staging`, be 3024/fe 3025); port bind 127.0.0.1 saja.
- **Pipeline** (`.gitlab-ci.yml`): branch `main`→production (env dari File var `ENV_FILE`), branch `staging`→staging (secret dari **Relic/Vault KV v2** via `VAULT_TOKEN`+`VAULT_PATH_STAGING`); `docker compose -f deploy/docker-compose.yml up -d --build --wait` lalu health-check `/api/health`; image prune.
- **Backup/ops:** `backup/backup_db.sh|restore_db.sh|refresh_db.sh` (restore diuji load bersih).
- **Konfigurasi:** semua via env (= field `Settings` pydantic, case-insensitive); `deploy/.env` tidak pernah di-commit.

---

*Dokumen ini rangkuman snapshot per 2026-11-25; detail implementasi & riwayat tiap sesi tetap di `PROGRESS.md`, kontrak pola coding di `docs/`.*
