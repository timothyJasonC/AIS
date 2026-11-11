# PROGRESS — MEDIAN ERP Remake

> Status terakhir: 2026-11-11 (sesi 11: layar setup master yang ketinggalan + Item Order +
> tombol Batal Otorisasi + pickers valuta/negara/dati2 + **RBAC akses modul per user ala Odoo**).
> Legenda: [x] selesai & teruji, [~] sebagian, [ ] belum.

## ⚠️ TITIK RESUME (baca ini duluan) — update 2026-11-11 sesi 11

**Gap parity legacy ditutup (4 commit) + RBAC (1 commit):**
- **Layar setup master** yang cuma punya BE: Item Category, Working Area, Payment Terms,
  Employee, **Employee Type** (entity BARU `register_setup("/setup/employee-types")` +
  list_cols employees) — 5 halaman `EntityCrudPage` baru + entri sidebar.
- **Item Order** (`/inventory/orders`): halaman DocPage baru; `tipe_permintaan` =
  kamus ref **00021**; DocSpec orders dapat list_cols eksplisit. Transfer lama sudah
  punya dropdown IDItemOrder → rantai order→transfer tersambung.
- **Batal Otorisasi**: tombol di DocPage (dokumen) & EntityCrudPage (master) — BE toggle
  status=0 sudah ada sejak sesi 10 (invoice ikut void jurnal JINV/PINV), FE yang belum
  expose. Ini BUKAN RBAC; ini unlock legacy (dokumen terotorisasi menolak edit/hapus).
- **Dropdown valuta/negara/dati2** (user minta): tabel global `ref_valuta` 241,
  `ref_negara` 242, `ref_dati2` 539 diekstrak dari backup 2023 → `core/ref_lokasi.py`
  → bootstrap `_seed_ref_lokasi` (insert hanya saat tabel kosong; kode char di-zeropad).
  Endpoint BARU `GET /setup/lookups?name=valuta|negara|dati2&q1=` (kontrak SearchSelect).
  Dipakai di customers (currency, billing/delivery area+country), vendors (dati2, negara,
  currency), branches, warehouses, bank-accounts (valuta), employees (dati2, negara).
  Employee types default (Technisian/Kurir/Koki) ikut ke-seed per kantor kosong.
- **RBAC akses modul (permintaan user, ala Odoo):** tabel app `remake_access
  (username, module, level)` — TANPA row = tanpa akses; tangga linear
  **read < write < authorize**; `role=admin` bypass (merangkap anti-lockout guard).
  8 modul: masters, sales, purchase, inventory, assets, journal (=jurnal+transaksi+
  pembayaran+recon+cashbook), reports, setup. `core/access.py` = satu-satunya peta
  path→module; BE middleware di `main.py` (GET=read, POST/PUT/DELETE=write,
  `*/authorize` + `*closing*`=authorize); `/api/io/*` exempt dari middleware → guard
  per-ENTITY di io.py (export=read, import=write, re-check di commit); endpoint
  `GET /auth/permissions` (diri sendiri) + `GET/PUT /auth/access` (admin only,
  replace-semantics, validasi modul/level + user harus ada).
  FE: `fe/lib/access.ts` (mirror FIRST_SEGMENT; cache 1 fetch per sesi,
  `useModuleLevel(apiPath)`); sidebar menyembunyikan item tanpa akses read (grup ikut
  hilang kalau kosong; Users khusus admin); EntityCrudPage/DocPage gate tombol
  (write utk tambah/edit/hapus/import, authorize utk otorisasi/batal; level 0 →
  kartu "tidak punya akses") — kosmetik, middleware yang jadi penjaga sejati.
  Halaman Users: dialog editor hak akses per modul (admin = tanpa batas, di-disable).
  Halaman kustom (journal/payments/recon/assets/cashbook/TB/2 laporan) BELUM meng-gate
  tombol internalnya — sidebar sudah hidden + API 403, cukup utk pass 1.
  Login FE tidak lagi pre-fill admin/admin123.
- **Konfirmasi in-app (feedback user — screenshot popup browser jelek):** `window.confirm`
  DIHAPUS dari seluruh app (14 titik: crud/doc/journal/payments/assets/trial-balance).
  `components/confirm.tsx`: `<GlobalConfirm/>` (dipasang sekali di (app)/layout) +
  helper promise `confirmAction({title, message, confirmLabel, danger})` — modal Dialog
  biasa, aksi destruktif tombol merah, Esc/backdrop = batal. Fallback native kalau
  provider belum ke-mount.

**Tambahan sesi 12 (ops + CSV):**
- **Folder `../backup/` (di root `~/Documents/median`, DI LUAR git repo)** — 3 script ops +
  hasil backup pertama `median_backup_20261111_234404.sql` (408 KB, TERUJI: di-load bersih
  ke DB buangan median_test — 165 tabel, 38 jurnal aktif, lalu DB buangan dibuang lagi).
  `backup_db.sh` = pg_dump plain --clean --if-exists timestamped; `restore_db.sh [file]` =
  terminate koneksi → DROP/CREATE DATABASE median → psql -1 satu transaksi (default: backup
  terbaru, ada konfirmasi y/N); `refresh_db.sh [--demo]` = down -v (volume terbang!) → initdb
  load `db/pg/schema.sql` → BE bootstrap default → opsional seed_demo, tunggu /api/health.
- **Import kini terima CSV** selain xlsx: `core/uploadgrid.py` (`read_grid`, utf-8-sig,
  delimiter disniff dari baris header , ; tab — Excel Indonesia pakai ';') dipakai
  `/journal/import/preview` + `/io/preview`; FE ImportDialog `accept=".xlsx,.csv"` + hint;
  Info sheet template xlsx ikut memberi tau. Contoh uji:
  `backup/contoh_import_opening_balance.csv` (paket OB-0001, 7 kaki saldo awal pake akun
  COA demo; preview curl: 7 insert 0 error — TIDAK di-commit ke DB dev). Paket `OB-` bisa
  dihapus via halaman Jurnal (guard DELETE JU/OB/MJE).
  Tambahan: `backup/contoh_import_jurnal_2025.csv` (24 baris P&L 2025: penjualan 647jt,
  HPP 388jt, gaji 180jt, opex 32jt; marker `| cmp25` di keterangan utk bersih-in SQL).
  Teruji E2E (import->laporan->delete fisik): semantics `compare=previous` P&L =
  rentang SEPANJANG sama yang bersebelahan (meta.prev_from/prev_to) — 2026-01-01..11-30
  membandingkan 2025-02-01..12-31; pakai from=2026-01-01 to=2026-12-31 utk bandingkan
  TAHUN PENUH 2025 persis. Neraca `compare=year` = saldo per 31 Des tahun sebelumnya ✓. Handler call-site sudah async semua, tinggal await.
**Dashboard role-aware (sesi 13, 2026-11-12, permintaan user):**
- Frontend lama ternyata TIDAK punya dashboard berfungsi — `Pages/Dashboard.aspx`
  cangkang kosong (markup + Page_Load kosong), redirect login di-comment, file
  `dashboard*.html` cuma demo theme Metronic. Jadi tidak ada parity untuk dijaga.
- `GET /api/dashboard` ditulis ulang: BUKAN payload global — sekarang per-section
  berdasar RBAC pemanggil (`load_levels`; admin = semua level 3). Respons:
  `{role, levels, today, sections:[{module,title,level,stats:[{label,value,href,money}],table?}]}`.
  Isi per modul: sales (penjualan bulan ini, piutang belum lunas + jumlah invoice,
  5 hitungan "belum diotorisasi" → link halaman), purchase (mirror, tipe 2),
  inventory (nilai stok [tetap latest item_opening_balance], item punya kartu stok,
  order/transfer/adjustment pending), journal (jurnal & mutasi bulan ini, pembayaran
  belum otorisasi, tabel 5 entri paket master_transaksi terbaru), assets (aset aktif,
  perolehan, nilai buku, pending), reports (total aset s/d hari ini, laba bulan ini,
  laba berjalan belum ditutup — semua pakai `_coa_accounts`+`_signed_balances`,
  angka SAMA dgn halaman Neraca/Laba Rugi), masters (count item/customer/vendor/
  rekening + Pengguna utk admin), setup (gudang/departemen/COA/karyawan).
  Section hanya dikirim kalau level>=1 modul tsb. `count_of` guard tabel per-kantor
  (setup_department/employee tanpa id_cabang — ikut pola `"id_cabang" in tbl.c` setup.py).
- FE `page.tsx` ditulis ulang dari renderer generik (dulu cuma render field numerik
  top-level → "cuma nampilin stock" + kartu IDKantor/IDCabang) jadi section cards:
  tile clickable (Link), angka uang `Rp` id-ID + negatif merah, badge level akses
  (Lihat saja / Simpan & hapus / Bisa otorisasi), tabel entri jurnal, empty state
  "hubungi administrator" utk user tanpa akses. Header tanggal id-ID.
- Verifikasi: py_compile + tsc bersih; stack up; curl admin → 8 section; user
  granted inventory/journal=read + sales=write → HANYA 3 section (level 1/1/2);
  user tanpa grant → sections=[]; FE / 200. Tester `rbac_*_test` dihapus fisik
  (psql: 3 access rows, 2 users). NB: container DB = `median-db` (bukan `median`).

Verifikasi sesi 11: `tsc` bersih; `next build` image fe di-rebuild; 16 route FE 200;
smoke RBAC via curl: user non-admin tanpa row → 403 pesan Indonesia (items & sales),
grant masters=read → GET items OK / POST items 403, sales=write → authorize 403
(butuh authorize), closing/unpost 403, io export masters 200, `/auth/access` 404 user
hantu + 422 level "root", admin tak terpengaruh. Tester + rows dihapus fisik (psql).
Catatan ops: DB container namanya **median-db** (user median_app) — psql:
`docker compose exec -T db psql -U median_app -d median`. Sesi 8/9/10 ternyata SUDAH
ter-commit di `c342e29` (judul "BELUM DI-COMMIT" di bawah sudah tidak berlaku).

_(sesi 7 di bawah tetap berlaku sebagai riwayat — cari "sesi 7")_

## ⚠️ Riwayat TITIK RESUME — update 2026-11-10 sesi 7

**Prefill edit bener (bug user: "field default value ga masuk"):** akar = kunci form
PascalCase legacy nggak selalu = nama kolom snake_case. Dulu FE nebak doank
(`ItemName`→`item_name` padahal kolomnya `nama_item`; `AlamatVendor`→`alamat_vendor`
padahal `alamat`; `DefaultDepartment`→`id_department`; `WarehouseID`→`id_warehouse`;
`ItemDesc`→`deskripsi`; `DefaultCurrency`(vendor)→`valuta`). Fix: **`fe/lib/keymap.ts`**
mirror tabel EXCEPTIONS backend (`be/app/core/params.py`); `EntityCrudPage` kini terima
prop `table` (item/customer/vendor), `openEdit` coba candidates
`[dataKey, fieldCol(key,table), spKeyToCol, key]`. Catatan: field yang masih kosong di
Edit Item/Vendor (warehouse, dept, HPP, barcode, tipe, alamat) emang NULL di seed —
bukan bug; mapping-nya udah bener (terbukti `GET /api/items/00001` kumpulin semua key).

**Detail record ala Odoo (slug id) untuk item/customer/vendor:** halaman
`/items/00001-beras-pandan-wangi-5kg`, `/customers/00001-pt-maju-jaya`,
`/vendors/00001-pt-sumber-rezeki` (`fe/app/(app)/{item,customer,vendor}/[slug]/page.tsx`
+ komponen `fe/components/record_detail.tsx`). id = segmen sebelum dash pertama
(`fe/lib/slug.ts` `idFromSlug`; link dibuat `recordHref(id, nama)` — kolom pertama list
jadi link biru). Data dari **endpoint BARU `GET /api/{items,customers,vendors}/{id}`**
(`register_master.get_row` di masters.py — row PENUH + dekorasi, bukan slim list). 404 →
400 legacy "data not found". Read-only dulu (edit masih dr dialog list).

Verifikasi sesi 7: `tsc` bersih; be+fe di-rebuild & `up -d`; `GET /items/00001` keys ok,
`/vendors/00001`, `/customers/00001` ok; `items/ZZZZ`→400; resolve SearchSelect
`q1=WH001`→1; ke-3 halaman detail 200; baris list punya `nama_*` utk slug.
Catatan ops: token smoke `/tmp/pgtok` hilang tiap hari — login `POST /api/auth/login`
admin/admin123 → field **`token`** (bukan access_token).

_(sesi 6 di bawah tetap berlaku — cari "sesi 6")_

## ⚠️ Riwayat TITIK RESUME — update 2026-11-08 sesi 6

**DB sudah PostgreSQL 17.0** (bukan MariaDB lagi): container `median-db` postgres:17.0
:5433, schema dari `db/pg/schema.sql` (converter `db/pg/convert_schema.py`, SP/functions
tidak diporting). BE murni SQLAlchemy async + asyncpg — `core/sp.py` & `/api/sp/*` gone.
Seed: bootstrap otomatis saat BE start (`core/seed.py`: admin, kantor, periode, **COA
default 23 akun**) + demo acak `docker compose exec -T be python -m app.scripts.seed_demo`.
`db/seed_from_old_backup.sh` deprecated (era MariaDB, arsip saja).

**Laporan keuangan ala Odoo jadi**: BE `GET /api/balance-sheet` & `GET /api/profit-loss`
(reports.py, dihitung kumulatif dari `master_transaksi` × tree COA, plug "Laba Tahun
Berjalan" penyeimbang neraca); FE `/reports/balance-sheet` & `/reports/profit-loss`
(kertas ala report Odoo, grup COA collapsible, kolom saldo awal/periode sebelumnya,
tombol Cetak). Terverifikasi API: neraca `balanced=true`, net P&L -8.331.099 == plug
neraca; `tsc` bersih; fe image di-rebuild, dua route 200.

Stack hidup: `docker compose up -d --build` — fe :3000, be :8000, db :5433 healthy.
Token smoke: `/tmp/pgtok` (admin/admin123). Reload schema dari nol:
`docker compose down -v && docker compose up -d` lalu seed_demo.

**UI POLISH + EXPORT (sesi 5, 2026-11-08)** — 4 track paralel, semua terverifikasi API/build:
- **Responsive**: sidebar jadi drawer (hamburger top-bar lg:hidden, backdrop fade, slide
  300ms, close via Esc/backdrop/route-change) + desktop icon-rail collapse (w-60↔w-14) +
  accordion grup menu (grid-rows 0fr/1fr) + persist `localStorage("median_sidebar")` +
  `prefers-reduced-motion` dihormati.
- **Select modern** (`ui.tsx`): listbox custom (button+panel animasi fade/scale, keyboard
  nav, check icon, optgroup, z-[70] aman atas Dialog) — API identik, 5 call site nggak diubah.
- **Print → file**: tombol Cetak/window.print DIHAPUS; ReportSheet sekarang tombol PDF &
  Excel → `apiBlob()` download blob. BE: `/api/balance-sheet/export` &
  `/api/profit-loss/export?format=pdf|xlsx|excel` (builder diextract dari endpoint JSON;
  renderer di `be/app/reports_export.py`; deps baru openpyxl+reportlab di requirements).
- **List di-optimasi**: semua list endpoint select slim (`DocSpec.list_cols` eksplisit
  per entity + `_auto_list_cols` fallback; masters/setup tuple; bank-accounts &
  item-categories/working-areas/employees masih full-select krn nonkonsumen FE),
  pagination server (`page`/`page_size≤200`/`total` di envelope), q1 = ILIKE id OR
  `search_cols` (po_number dll). Endpoint BARU `GET {path}/{id}` (row penuh + dekor) utk
  prefill edit DocPage. FE: footer "Halaman X dari Y (N data)" + Prev/Next + page-size
  Select (10/25/50/100) di EntityCrudPage & DocPage; DocPage dpt search box; option
  dropdown kirim page_size=200. EXPLAIN: Index Scan + Limit.
- Data demo: row setup (warehouse/tax/terms/unit/dept) di-otorisasi via SQL supaya
  dropdown AllAktif terisi (seed sekarang sudah ngset 1; DB hasil seed versi lama).

**UI POLISH #2 (sesi 6, 2026-11-08)** — feedback user dari screenshot:
- **DatePicker** (`ui.tsx`, zero-dep): trigger ala Input + Calendar icon, display id-ID
  ("8 Nov 2026"), popover kalender animasi (z-[70], Esc stopPropagation biar Dialog nggak
  ikut tutup), nav bulan + <<>>tahun, ring hari ini, min/max, "Kosongkan". Dipakai di
  SEMUA field date (FormRenderer crud/doc + filter transactions & 2 laporan).
- **SearchSelect** (`search_select.tsx`): dropdown master-data jadi async — buka = fetch
  5 baris (`page_size=5`, `field2=AllAktif`), input cari + **debounce 300ms** → `q1`
  server-side (ILIKE id/nama — verified semua endpoint master/setup), response
  out-of-order dibuang (seq counter), prefill label via resolve `q1=value` (cache
  value→label). ~70 def `optionsFrom` di semua halaman otomatis kena (funnel FormRenderer);
  `useOptions` nggak lagi preload 200 baris; list kecil statis (refs, page-size,
  perbandingan, role) tetap Select.
- **Sidebar rail bug**: penyebab = `lg:hidden` di wrapper item accordion → seluruh item
  grup ilang di mode rail (cuma Dashboard+Logout sisa). Fix: wrapper selalu grid,
  `groupOpen` force 1fr saat collapsed; spacing lg + scroll oke; accordion restored
  pas expand. JANGAN pasang `lg:hidden` di wrapper itu (ada komentar warning di kode).
- fe image rebuilt; smoke: top5/q1=beras/gl kas/resolve-by-value semua pass, 5 route 200.

Sisa kerja = **polish Tahap 2**, bukan blocker (list sesi 11 — core-nya makin tipis):
1. Klik-uji manual FE di browser (semua perubahan sesi 5–11: drawer/rail, DatePicker,
   SearchSelect, pagination, layar baru sesi 11, filter menu RBAC — baru diuji API/curl+build).
2. UI other-fees — endpoint BE sudah ada (`/sales|purchase/orders/{id}/other-fees`,
   keys GlAccount/GlAccountName/Price), DocPage belum expose UI-nya. **Ditunda user 2026-11-11**
   (dianggap tidak penting sekarang).
3. Select GL `NormalBalance` menyimpan D/C tapi sumber options ref 00006 (1/2) →
   prefill kosong (§5).
4. Gate tombol internal halaman kustom (journal/payments/recon/assets/cashbook/TB) via
   `useModuleLevel` — pass 1 cuma sidebar+middleware.
5. Modul legacy yang belum ada sama sekali (tabelnya sudah di skema PG; **keputusan
   prioritas belum taken**): Budget per department (`department_budget`), Department
   Opening Balance, Item Grouping (`item_grouping`+details), Setup Day-Off
   (`setup_day_off`), Setup/Transactions master tipe transaksi (`setup_transaksi`),
   Reverse jurnal proper utk transaksi posted (UI; void via un-authorize sudah ada),
   Batch Register fixed assets + import/export aset. Utility Backup/DB & Intern Reports
   legacy: sengaja TIDAK diport (ops pg_dump + laporan remake sudah menggantikan);
   Account/Register/TFA boilerplate ASP.NET: tidak, cukup reset password via Users.
6. Kamus referensi (Preferences legacy): CRUD UI custom — **DITOLAK user 2026-11-11**
   (multi-bahasa tidak perlu); label bisa diedit via SQL/Import kalau perlu.

## 1. Infrastruktur & Docker

- [x] `docker-compose.yml` (db + be + fe) — FastAPI :8000, Next.js :3000
- [x] **2026-11-08: migrasi DB → PostgreSQL 17.0** (permintaan user): service `db`
  = `postgres:17.0` :5433 (user/pw/db sama: median_app). Skema = `db/pg/schema.sql`
  hasil `db/pg/convert_schema.py` (dump MariaDB → PG DDL: 163 tabel + 5 views,
  identifier quoted case-preserved, FK via ALTER di akhir; **566 SP + 21 function
  sengaja tidak diporting** — logika sudah di Python). initdb hanya jalan saat volume
  kosong → reload skema: `docker compose down -v && docker compose up -d`
- [x] Dump MariaDB `../Database/median-20261102.sql` auto-import (era pra-PG;
  kini jadi INPUT converter, tidak di-mount lagi ke container)
- [~] `db/seed_from_old_backup.sh` — **DEPRECATED 2026-11-08** (pakai client mariadb,
  mati terhadap container PG); arsip saja, diganti bootstrap + seed_demo (§4 baru)
- [x] Auto-buka periode akuntansi di seed (`system_date` EOM/EOD/EOY → bulan berjalan)
- [x] BE container dev-mode (`--reload` + volume mount), FE dev-mode (`npm run dev`)
- [x] FE `Dockerfile` multi-stage (standalone) + `.gitignore` + `README.md`
- [x] `docker compose up -d --build` full stack 3-service terverifikasi 2026-11-07
      (fe image standalone build bersih; :3000 /login+/sales/orders 200, :8000 health ok, db healthy)

## 2. Backend (FastAPI) — `be/`

### Core
- [x] SP-caller generik (`core/sp.py`): refleksi parameter via `information_schema`,
  map payload JSON → IN params (case-insensitive), collect semua result set + OUT vars
  (`ok/proses/message/id_register/rows`)
- [x] Fix kolasi MariaDB 11.4: `SET NAMES utf8mb4 COLLATE utf8mb4_uca1400_ai_ci` per koneksi
- [x] JWT auth (`core/security.py`) + tabel `remake_users` (bcrypt) auto-create + seed admin/admin123
- [x] `core/crud.py` — factory `register_crud`: GET list (display SP), POST create, PUT update,
  DELETE, POST authorize, GET/POST/DELETE details — IDKantor/IDCabang/user di-inject dari token
- [x] Router `auth` (login/me/users) + `system` (passthrough `POST /api/sp/{proc}` — akses semua 566 SP)
- [x] **ORM refactor (permintaan user, 2026-11-06)**: SQLAlchemy 2.0 async — `core/models.py`,
  `core/db.py` (engine+session dgn collation event), `core/metadata.py` (refleksi on-demand),
  `core/service.py` (counter ref_sys, dup-guard, audit stamp, soft delete, gerbang periode EOM,
  authorize — logika SP diporting ke Python, TANPA CALL SP), auth/setup/reports/masters dirombak ORM.
  Teruji penuh 2026-11-06. Catatan: Alembic TIDAK dipakai — schema DB bukan milik app ini
  (di-load dari skema legacy), satu-satunya tabel milik app (`remake_users`) dibuat
  idempoten saat startup.
- [x] **2026-11-08: jalur SP passthrough DIMATIKAN** — `core/sp.py`, router `system`
  (`POST /api/sp/{proc}`), pool aiomysql, dan fix kolasi MariaDB semuanya dihapus;
  modul dokumen kini via `core/doc_crud.py` (factory REST di atas service layer).
  Koneksi sekarang asyncpg/PostgreSQL 17.
- [x] `.env` contoh (`be/.env.example` — semua field pydantic `Settings`)
- [x] **2026-11-08 sesi 5: list di-optimasi di `doc_crud.py` + `service.list_rows` +
  masters/setup routes** — semua list endpoint pakai envelope `{rows, total, page,
  page_size}` (page_size≤200, total via COUNT), proyeksi slim kolom (`DocSpec.list_cols`
  eksplisit per entity, `_auto_list_cols` sbg fallback, `search_cols`; masters tuple per
  entity — blob `image_data` item & kolom audit/geo keluar dari list; bank-accounts +
  item-categories/working-areas/employees tetap full-select krn tak ada konsumen FE),
  q1 = ILIKE id OR search_cols (po_number/po_and_invoice_number). Endpoint baru
  `GET {path}/{id}` (row penuh + dekor) utk prefill edit DocPage. EXPLAIN: Index Scan + Limit.
- [x] **2026-11-10 sesi 7: `GET /api/{items,customers,vendors}/{id}`** — route
  `register_master.get_row` (row PENUH tanpa proyeksi + dekorasi `keterangan_*`;
  tidak ketemu → 400 "data not found"). Dipakai halaman detail record FE.
- [x] **2026-11-08 sesi 5: `reports_export.py`** — renderer PDF (reportlab platypus: header
  PT, tabel seksi ber-indent level COA, LINEBEFORE total, kotak total, footer halaman) &
  XLSX (openpyxl: indent per level, number_format `#,##0.00`, kolom Saldo Awal).
  Deps `openpyxl==3.1.5` + `reportlab==4.2.5` masuk `requirements.txt` (image be di-rebuild).

### Module routers
- [x] `masters.py` — /items, /customers, /vendors, /bank-accounts (smoke-tested penuh: GET/POST/PUT/authorize/DELETE)
- [x] `setup.py` — /setup/branches, warehouses, departments, gl-accounts, taxes, item-units,
  item-categories, working-areas, terms, employees + `GET /setup/refs?code=` (dropdown)
- [x] `purchase.py` — quotations, orders (+other-fees), receive-items, returns,
  invoices (mirror `transaction_invoice_*`, TransactionType=2) — lifecycle penuh teruji
- [x] `inventory.py` — transfers, adjustments, orders + stock endpoints
- [x] `reports.py` — `GET /dashboard` (counts, unapproved per dokumen, nilai stok) +
  `GET /transactions` (view_all_transaksi, filter tanggal/tipe)
- [x] **2026-11-08: laporan keuangan ala Odoo di `reports.py`** —
  `GET /balance-sheet?as_of=&compare=year|none` & `GET /profit-loss?from=&to=&compare=previous|none`.
  Sumber tunggal = jurnal `master_transaksi` (status=1) dihitung kumulatif × tree COA
  (`setup_gl_master`: account_class + account_no_parent) — TIDAK pakai gl_saldo/saldoharian
  (tabel recompute warisan SP, sudah mati). Sign baris ikut KELAS akun (contra spt
  Akumulasi Penyusutan tampil negatif), grup COA di-rollup & baris nol di-prune, kolom
  pembanding = saldo 31 Des thn sebelumnya (neraca) / periode sebesar rentang sebelumnya (P&L),
  dan plug "Laba Tahun Berjalan (belum ditutup)" di MODAL (ala Unallocated Earnings Odoo).
  Terverifikasi API: `balanced=true`; net P&L == plug neraca (-8.331.099)
- [x] **2026-11-08 sesi 5: export file** — `GET /balance-sheet/export` &
  `GET /profit-loss/export?format=pdf|xlsx|excel` (builder `build_balance_sheet`/
  `build_profit_loss` diextract dr endpoint JSON — bentuk respons JSON tak berubah;
  format invalid → 422; Content-Disposition filename per periode). Terverifikasi:
  `file(1)` PDF/zip valid utk 2 laporan 2 format; FE download via `apiBlob` di `lib/api.ts`
- [x] `sales.py` — **teruji penuh 2026-11-06** (quotations, orders +other-fees, delivery-orders,
  invoices(type=1), returns + details). Chain terverifikasi: Q00004→SO00004→DO00003→INV00006→RET00003
  (semua otorisasi, tertinggal sbg demo chain di DB). Catatan: `other_fees` key = GlAccount/
  GlAccountName/Price; GET list orders/DO/returns kini punya default field1/field2 (`_list_route`).
- [ ] `closing`/fixed-assets/reports-detail — sengaja di luar scope tahap 1 (pilih core modules)
  → per sesi 10: assets & closing (trial-balance) SUDAH ada; yang masih legacy-only lihat
  daftar "Sisa kerja" #5 (budget, day-off, item grouping, setup_transaksi, reverse UI, dst).
- [x] **2026-11-11 sesi 11: RBAC** — `core/access.py` (8 modul, tangga read/write/authorize,
  peta path→module tunggal) + middleware di `main.py` + guard per-entity di `io.py` +
  `GET /auth/permissions` & `GET/PUT /auth/access`; tabel app `remake_access`
  (DDL idempoten di seed bootstrap). `role=admin` bypass + Users tetap admin-only.

## 3. Frontend (Next.js) — `fe/`

### Core (scaffold)
- [x] Tailwind v4 + layout, `lib/api.ts` (fetch + JWT + error), guard auth di `app/(app)/layout.tsx`
- [x] Halaman login (token localStorage, auto-redirect 401)
- [x] `components/ui.tsx` (Button/Input/Select/Dialog/Badge/Table helpers)
- [x] `components/crud.tsx` — `EntityCrudPage` generik (list+search+dialog form+otorisasi+hapus,
  mapping key PascalCase↔snake_case, dropdown refs/optionsFrom)
- [x] `components/doc.tsx` — `DocPage` (list dokumen, buat header, panel detail:
  edit header, add-row line editor, kosongkan detail, otorisasi, hapus)
- [x] Sidebar navigasi (menu mengikuti struktur app lama)
- [x] Dashboard page (render defensif dari /api/dashboard), halaman Items (referensi)
- [x] Type-check `tsc --noEmit` bersih di scaffold
- [x] **2026-11-08 sesi 5: sidebar responsive** (`layout.tsx` + `sidebar.tsx`) — drawer
  mobile (hamburger top-bar lg:hidden, backdrop fade, slide 300ms, close Esc/backdrop/
  route-change) + desktop icon-rail collapse (w-60↔w-14) + accordion grup (grid-rows
  0fr/1fr) + persist `localStorage("median_sidebar")` + `prefers-reduced-motion`.
  ⚠ QUIRK FE: JANGAN pernah pasang `lg:hidden` di wrapper item accordion — bikin semua
  item grup ilang di mode rail (bug sesi 5, diperbaiki sesi 6; ada komentar warning di kode).
- [x] **2026-11-08 sesi 5: `Select` di `ui.tsx` jadi listbox custom** (API kompatibel —
  5 call site lama ikut tanpa perubahan): button + panel animasi fade/scale, keyboard nav,
  check icon, optgroup, z-[70] aman atas Dialog.
- [x] **2026-11-08 sesi 6: `DatePicker` di `ui.tsx`** (zero-dep) — trigger ala Input +
  Calendar icon, display id-ID "8 Nov 2026", popover kalender animasi (nav bulan + <<>>
  tahun, ring hari ini, min/max, "Kosongkan", Esc stopPropagation biar Dialog nggak ikut
  nutup); nilai & onChange ISO `yyyy-mm-dd` (drop-in `<Input type="date">`). Dipakai di
  SEMUA field date: FormRenderer (master+dokumen) & filter transactions/laporan.
- [x] **2026-11-08 sesi 6: `search_select.tsx` (`SearchSelect`)** — dropdown master-data
  async sesuai request user: buka = fetch 5 baris (`page_size=5`, `field2=AllAktif`),
  input cari + **debounce 300ms** → `q1` server-side (ILIKE id/nama, semua endpoint
  master/setup support), out-of-order dibuang (seq counter), prefill label via resolve
  `q1=value` (cache). Wired via funnel `FormRenderer`: ~70 def `optionsFrom` di semua
  halaman otomatis lazy; `useOptions` tak lagi preload 200 baris; list statis kecil
  (refs, page-size, perbandingan, role) tetap `Select`.
- [x] **2026-11-08 sesi 5: pagination+search di `crud.tsx`/`doc.tsx`** — footer
  `ListPagination` ("Halaman X dari Y (N data)" + Prev/Next + page-size 10/25/50/100),
  search box DocPage, opsi dropdown kirim page_size=200 (sesi 6: optionsFrom jadi
  SearchSelect, preload ilang).
- [x] **2026-11-10 sesi 7: fix prefill edit form** — `fe/lib/keymap.ts` (mirror
  `params.py` EXCEPTIONS: ItemName→nama_item, AlamatVendor→alamat, DefaultDepartment→
  id_department, WarehouseID→id_warehouse, DefaultCurrency→valuta vendor, dst);
  `EntityCrudPage` prop `table` + `openEdit` candidates [dataKey, fieldCol, camel, key].
- [x] **2026-11-10 sesi 7b: kamus referensi kosong (bug user: "Tipe Item isi dmn?")** —
  DB baru cuma ke-seed 6 label `ref_umum_detil`; dropdown `refCode` (00015 Tipe Item,
  00016 Part Type, 00003/00004 kelas GL, 00011/00019/00020 fasilitas pajak, dst) kosong
  semua. Fix: **124 baris / 25 kode ref** diekstrak dari backup legacy 2023
  (`Frontend/MEDIAN/MEDIAN/BackupDB/backup_20230526145555.sql`) →
  `be/app/core/ref_master.py` (`REF_DETAIL_ROWS`) → bootstrap `_seed_ref_labels` nyemai
  semua (row existing tak pernah di-overwrite; `REF_LABELS` ID menang di kode yg sama).
  Sekalian hapus label fob 00024 kode "1/2" yang BOGUS (legacy = "01/02"; kini
  `fob_name` list dokumen ikut kebaca). Verifikasi: `refs?code=00015` → 4 opsi,
  total row = 124.
- [x] **2026-11-10 sesi 7c: SearchSelect key kapital (bug Unit di Item)** — spec
  `optionsFrom value:"Kode"` (sisa PascalCase jaman SP; 1-satunya dari 70+ spec) bikin
  option value kosong → select nggak ngisi. Fix items page → `"kode"` + SearchSelect
  lookup case-insensitive & baris tanpa value dibuang (`pick()`).
- [x] **2026-11-10 sesi 7: halaman detail record ala Odoo (slug id)** —
  `/items/[slug]`, `/customers/[slug]`, `/vendors/[slug]` + `components/record_detail.tsx`
  + `lib/slug.ts` (recordHref/idFromSlug — id sebelum dash pertama); kolom pertama list
  jadi link biru (`detailBase`+`detailNameKey`). Read-only dulu — edit masih dari dialog
  list. [ ] klik-uji browser + pertimbangkan aksi Edit di halaman detail + related
  documents (chatter ala Odoo) kalau perlu.

### Pages
- [x] /items, /customers, /vendors (agent FE-1, config + curl-verified)
- [x] /setup/branches, warehouses, departments, gl-accounts, taxes + /setup/users (custom)
- [x] /sales/* (5), /purchase/* (5), /inventory/* (2), /transactions — **terverifikasi 2026-11-06/07**
      (agent: tiap halaman live-tested GET list + POST throwaway + details + soft-delete; semua 13
      throwaway dibersihkan, demo chain tak tersentuh). Fix prefill `dataKey` utk SubTotal/
      POInvoiceNumber/warehouse from-to; label dropdown dept → `nama_department`; purchase/invoices
      `TaxDocument` (bukan TaxDocumentNo) + header IDReferenceForm/ReferenceFormType ditambahkan.
- [x] Fix prefill GL edit: `dataKey account_no` + field read-only `RegNumber` (SP update keyed reg_no)
- [x] `/transactions` page cocok 100% dgn reports.py anyar (param from/to/type, kolom view)
- [x] **2026-11-11 sesi 11: layar parity** — /setup/item-categories, /setup/working-areas,
  /setup/terms, /setup/employees, /setup/employee-types (entity BE baru), /inventory/orders
  (Item Order; combo ref 00021) + entri sidebar.
- [x] **2026-11-11 sesi 11: RBAC** — filter menu sidebar + gate tombol CRUD/Doc via
  `lib/access.ts` (mirror `core/access.py`); editor hak akses per modul di /setup/users;
  pickers valuta/negara/dati2 (`/setup/lookups`) di 6 halaman master.
- [x] **2026-11-08: `/reports/balance-sheet` & `/reports/profit-loss`** (ala report Odoo) —
  `components/report.tsx` (ReportSheet kertas putih + header PT,
  AccountTable grup COA collapsible + indent level + angka mono rata kanan, SummaryLine
  bergaris, FilterBar tanggal+compare). Badge "Neraca seimbang/tidak" dari totals.balanced.
  Sidebar sudah punya menu Laporan. `tsc` bersih; fe image rebuild; dua route HTTP 200.
  Update sesi 5: tombol Cetak/`window.print()` DIHAPUS → ReportSheet dpt prop
  `exportPath/exportQuery/fileNameBase` + tombol **PDF & Excel** (download blob dr BE);
  filter tanggal halaman2 ini pakai DatePicker (sesi 6).
  [ ] klik-uji manual di browser (render visual belum dilihat langsung)
- [ ] Dropdown currency/negara/dati2 (ref_valuta/ref_negara/ref_dati2) — masih free-text

## 4. Data seed (dev DB) — rombak total 2026-11-08 mengikuti arah "prod kosongan"

DB dev lama (era MariaDB + seed backup 2023 + data uji SP) sudah DIBUANG bersama volume
lamanya. Seed sekarang dua lapis, semuanya lewat service layer yang sama dgn API:

- [x] **Bootstrap otomatis saat BE start** (`core/seed.py`, idempoten): remake_users +
  **remake_access** (RBAC) + admin/admin123, baris setup_kantor, jendela `system_date`
  EOM/EOD/EOY bulan berjalan, **COA default 23 akun** (`DEFAULT_COA` setup_gl_master —
  hanya bila kantor kosong total; import COA sendiri tidak pernah kesenggol), label
  ref_umum_detil + **ref_valuta 241 / ref_negara 242 / ref_dati2 539** (`ref_lokasi.py`,
  hanya seed saat tabel kosong) + tipe karyawan default legacy per kantor kosong
- [x] **Demo acak opsional**: `docker compose exec -T be python -m app.scripts.seed_demo`
  (random seed=7, repeatable): setup units/dept/wh/tax/terms, 2 customer + 2 vendor + items,
  8 rantai Q→SO→DO→INV + return + 1 rantai purchase (±35 dokumen otorisasi), transfer/
  adjustment, saldo awal item, 37 jurnal GL → Neraca balance & P&L terisi
- [~] Verifikasi live DB PG saat ini: 2 customer/2 vendor/5 item/37 jurnal; neraca
  `balanced=true` — tapi klik-uji visual laporan di browser belum
- [ ] Dropdown ref_valuta/negara/dati2 belum disemai (masih free-text di FE; lihat §3)

## 5. Known quirks legacy (terdokumentasi, TIDAK diubah di SP kecuali dicentang)

- [x] Gerbang periode: `*_update/_otorisasi/_delete` cuma valid dalam jendela `system_date` EOM
  → seed otomatis buka periode bulan berjalan
- [x] `item_update` legacy rusak (referensi kolom tak ada) → workaround `UpdateImage:1` di BE;
  [ ] opsi: perbaiki body SP-nya di dev DB
- [x] `setup_terms_delete` tidak ada di DB → endpoint DELETE terms tidak diekspos
- [x] `bank_account_otorisasi` cacat utk nomor rekening alphanumeric (legacy bug, didokumentasikan)
- [x] `bank_account_update` & `setup_gl_master_update` di-key oleh `RegNo`/`RegNumber`
- [x] `*_details_create` tanpa OUT param → `ok:false` padahal sukses (HTTP 200) — FE tidak boleh
  bergantung pada flag itu utk detail
- [x] `setup_kantor_create` tanpa param IDCabang; update/delete/otorisasi keyed IDCabang
  (routed via thin routes, token ctx di-override)
- [x] `PaymentType` pendek: "CREDIT" gagal, "CASH" aman
- [x] `transaction_invoice_update` SENGAJA mereset `status_otorisasi`→0 (terbukti: authorize→PUT→jadi 0;
      FE harus minta otorisasi ulang habis edit invoice)
- [x] Urutan hapus dokumen sales = child-first: return/invoice → DO → SO → quotation
      (SP `sales_order_delete` menolak 400 selama masih direferensikan DO aktif)
- [x] SO yang direferensi DO diubah legacy ke `status_aktif=4` (debug SP `sp do_update_status_aktif_so`)
- [x] Display SP dokumen sales TIDAK mengembalikan baris kalau FieldName1/2 kosong — route BE sudah
      memberi default field combo (IDSalesOrder/All dsb.)
- [x] `transaksi_general_entries_create` (dan kemungkinan `transaksi_*` lain) CACAT: SP mereferensi
      tabel `Setup_Transaksi` yang tidak ada di dump → gagal total. Jurnal GL demo dibuat INSERT manual
      ke `master_transaksi` (kolom `no_package`/`no_package_reverse` NOT NULL tanpa default).
      Modul posting GL (mengisi master_transaksi otomatis dari dokumen) DI LUAR scope Tahap 1.
- [x] `view_all_transaksi` = union master_transaksi+history_gl × debit/credit → 1 jurnal muncul 2 baris
      dgn `nominal_transaksi` ±; kosong selama belum ada jurnal (bukan bug tampilan)
- [x] Fix sesi 2: `reports.py` `/transactions` pakai `.rows()` (tak ada di SQLAlchemy) → `fetchall()`
- [x] Nilai stok dashboard = SUM `item_opening_balance.total` (baris terbaru per item+gudang);
      `item.current_qty` & `item_saldo` TIDAK dipakai — keduanya cuma terisi oleh modul posting GL
- [ ] Dokumen terotorisasi → harus un-authorize dulu sebelum delete (UX: tambah tombol "Batal Otorisasi")
- [x] SP `*_update/_delete` mensyaratkan `status_aktif==1`; dokumen dibuat tanpa param
      `StatusAktif` (SP insert NULL/4) menolak modifikasi — FE selalu kirim StatusAktif, 
      hanya curl/SP passthrough yang bisa kena
- [x] Halaman GL: select `NormalBalance` pakai ref 00006 (1/2) tapi kolom menyimpan "D"/"C"
      → prefill select kosong (nilai tetap selamat saat save). Fix kandidat: simpan nilai D/C apa adanya

## 6. Integrasi & uji akhir

- [x] Verifikasi 2 agent terakhir tuntas (BE sales lifecycle 2026-11-06; FE 13 halaman
  live-verified 2026-11-07 — lihat §2/§3)
- [x] ORM refactor (§2 Core)
- [~] E2E end-to-end via **API/curl** lolos (login→Q→SO→DO→INV→otorisasi→/transactions muncul→
  dashboard berubah) — klik-uji manual di browser BELUM dilakukan
- [x] `next build` produksi bersih (exit 0, 22 routes) + image fe standalone jalan di :3000
- [x] Update README (2 jalur backend, endpoint inti, data demo), PROGRESS centang akhir
- [x] **2026-11-08 sesi 5/6 akhir**: `tsc` bersih + `next build` 29 routes; image `be`
  (deps reportlab/openpyxl) & `fe` di-rebuild; smoke API pass semua: export PDF/XLSX valid
  (2 laporan × 2 format, `format=doc`→422), envelope pagination (orders 5/8, page2 beda,
  q1=00003→1, page_size=500→422), dekorasi row tetap utuh (customer_name, so_total_price
  DO=grand_total SO, resolve-by-value SearchSelect), dropdown AllAktif terisi setelah
  row setup di-authorisasi, 5 route FE 200
- [x] **2026-11-10 sesi 8: halaman Jurnal Umum (COMMITTED di c342e29)** —
  `be/app/routers/journal.py`: GET /journal (desc, filter from/to/kode/q, page, total D/K per
  halaman + nama akun), GET /journal/codes, POST /journal (baris balance acc_debit↔acc_credit,
  paket MJE-nnnnn dari counter ref_sys MJEN, validasi akun leaf/tidak sama/nominal>0, TANPA
  gate periode), DELETE /journal/{paket}?kode= hanya JU/OB/MJE- (guard tolak JINV/PINV).
  GET /journal/entry/{paket} = ENTRI UTUH: dokumen memposting beberapa paket sekaligus
  (penjualan+PPN+HPP kode & no_dokumen & tanggal sama → digabung 1 entri ala Odoo);
  manual (MJE-) = 1 paket. FE `journal/page.tsx`: list semua jurnal (manual+otomatis) +
  wizard Saldo Awal (akun penyeimbang auto "MODAL", kode OB) + editor Jurnal Manual (JU/OB) +
  klik baris → modal rincian debit/kredit layout T-account ala Odoo (1 baris per akun, kolom Debit kiri / Kredit kanan, total di kedua kolom). SearchSelect prop `filter`; gl-accounts list_cols
  +header_status (picker hides akun header). Verifikasi: tsc bersih, entry PKG0007 → 3 kaki
  (Kas→Pendapatan 384.500 + Kas→PPN 42.295 + HPP→Persediaan 249.925, total 676.720 D=K),
  neraca tetap balanced setelah create/delete, void→404, guard delete dokumen → 400.
- [x] **2026-11-10 sesi 9: Import/Export semua list (COMMITTED di c342e29)** —
  `core/registry.py` didaftarkan otomatis oleh register_setup/masters/doc (27 entity).
  `routers/io.py`: GET /io/entities|/io/export|/io/template (sheet Import+Info),
  POST /io/preview (DRY-RUN: header wajib id_col, coerce tipe per kolom xlsx,
  pesan panjang/not-null, checklist insert/update menentukan aksi, guard COA match
  on account_no [PK-nya reg_no] -> insert tolak dobel, update ke reg_no existing;
  dup intra-file dideteksi), POST /io/commit (token 15mnt, savepoint per baris,
  pesan IntegrityError diringkas _short_err). Dokumen (header+detail) EXPORT-ONLY
  by design — flat sheet gak bisa bawa baris detail + efek posting.
  Jurnal khusus (`journal.py`): /journal/export, /journal/import/template|preview|
  commit — INSERT-only + guard anti dobel-posting (paket ada -> skip; kaki identik
  status=1 -> skip; akun header -> error; multi-baris 1 no_package = 1 entri).
  requirements += python-multipart. FE: lib/api apiUpload+saveBlob,
  components/io.tsx (IoButtons + ImportDialog checklist -> Validasi -> tabel
  BARU/UPDATE/LEWAT/ERROR -> Import), EntityCrudPage prop io (both/export/none),
  doc.tsx Export only, jurnal page Export+Import (mode checklist disembunyikan).
  Verifikasi curl: items upsert (1 insert IOT1, 1 update 00001, dup PK savepoint
  "kode duplikat"), COA (update 1101 in-place 1 baris, insert 9999 reg_no auto,
  insert-only nolak dgn pesan guard), jurnal (identik & PKG0005 skip, akun header
  error, BARU-1 2 kaki 1 entri), export so(8)/coa(23)/jurnal ok, doc import -> 400
  jelas. SEMUA data uji dibalik (item, COA, jurnal) — DB dev identik sebelum uji.
- [x] **2026-11-10 sesi 10: Pembayaran, Recon, Buku Kas/Bank, Aset Tetap+Penyusutan, Neraca Saldo & Jurnal Penutup (COMMITTED di c342e29)** —
  Fondasi posting: `core/posting.py` (post_pairs/next_package/void_legs via counter
  ref_sys), `doc_crud authorize hook` → invoice di-authorize memposting JINV/PINV
  otomatis (JIV-/PIV-nnnnn, idempotent; un-authorize membatalkan kaki via void_legs) —
  sebelumnya HANYA seed_demo yang menulis master_transaksi.
  Router baru: `payments.py` (advance_payment; metode TUNAI→1101/BANK→rekening,
  jatuh ke invoice FIFO, JPAY), `recon.py` (list outstanding + apply/unapply,
  tabel transaction_invoice_advance_payment), `assets.py` (fixed_assets CRUD+authorize
  → jurnal FAS, penyusutan bulanan DEPR (metode fiskal: 0=garis lurus, maskot
  int), disposal DSP dg pembongkaran pasang: akumulasi dibalik + buku↔kas + rug/laba),
  `trial_balance.py` (GET /reports/trial-balance + closing preview/post/unpost JCL,
  guard anti tutup dua kali), `cashbook.py` (GET /cashbook?account=&from=&to= running
  balance per akun kas/bank). FE halaman baru: /payments, /recon, /assets (depreciate
  + dispose), /cashbook, /reports/trial-balance (+wizard tutup buku) — sidebar
  Transaksi & Laporan diperluas.
  Perbaikan schema-wiring: bank_account id_col "account_no" phantom → nomor_rekening
  (PK asli id_kantor,id_cabang,nomor_rekening); seed ref_jenis_penempatan (kode 10/20/
  30/40 dari backup legacy 2023 — kolom varchar(2), opsi FE lama "Giro"/"Tabungan" free
  text pasti 500); guard length generik di map_payload (400 "maksimal N karakter",
  bukan 500 truncation asyncpg); insert_row membungkus IntegrityError (raised at
  execute, bukan commit — commit_or_400 tidak pernah melihatnya) → 400 "kode/data
  duplikat"; dup-precheck master tak lagi filter status_data (baris soft-delete tetap
  memegang PK, legacy behaviour); payment_type TUNAI/BANK & asset_status AKTIF/JUAL
  (kolom varchar(5)).
  Verifikasi curl end-to-end: authorize invoice 00010 → JIV-00001 3 kaki (idempoten),
  PAY-00001 1102→1103 + recon paid 600rb/outstanding 510rb, statement kas & bank
  running balance, FAS-00001 12jt → DEP-00001 166.666,67 → DSP-00001 rugi 1.833.333,33,
  TB balanced True, tutup buku 2026 JCL-00001 (pindah 32,163,161 ke 3102) → post ulang
  ditolak → unpost bersih. bank-accounts full CRUD+authorize (guard hapus tdk
  terotorisasi), payload kepanjangan → 400 rapi, ID soft-delete ditolak. SEMUA data uji
  dihapus fisik (GL+header+asset+bank+counter JIVN/JCLN/MJEN/PAYN/PAYMT/DEPN/DISP/FASN,
  TRINV→9) — TB demo 168.899,232 D=K, neraca 106.576,621 balanced. FE image rebuilt;
  9 halaman 200. Build fe pertama gagal transient, ulangan plain-build sukses.
