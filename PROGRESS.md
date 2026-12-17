# PROGRESS — MEDIAN ERP Remake

> Status terakhir: 2026-12-15 sesi 36 (lihat blok sesi 36: **SQL snapshot data
> demo + service compose ber-profile** — db/pg/seed_data.sql (pg_dump
> data-only 163 tabel + 3 sequence, truncate+load satu transaksi) dijalankan
> lewat service `seed` (profiles: ["seed"], tidak ikut `up` biasa):
> `docker compose --profile seed run --rm seed`).
> Sebelumnya 2026-12-15 sesi 35 (lihat blok sesi 35: **slug detail semua
> dokumen DocPage** — 11 route /[id] baru (sales/purchase quotations, orders,
> DO/RI, returns + inventory transfers/adjustments/orders); view record
> dipindah dari inline DocPage ke components/doc_detail.tsx (DocDetailView),
> konfigurasi per keluarga jadi spec.ts sibling page; form terkunci saat
> terotorisasi).
> Sebelumnya 2026-12-15 sesi 34 (lihat blok sesi 34: **Sales/Purchase
> Invoice detail ala referensi AIS Web** — route slug /sales/invoices/[id] &
> /purchase/invoices/[id] (id = id_transaction_invoice, pola /journal/[pkg]);
> panel kanan referensi (Ringkasan Invoice, Status Pembayaran + Catat
> Pembayaran, Jurnal Terkait) masuk halaman route, bukan komponen inline;
> list invoice klik baris = navigate; endpoint baru GET
> /payments/by-invoice/{id} + filter exact no_dokumen di GET /journal).
> Sebelumnya 2026-12-15 sesi 33 (lihat blok sesi 33: **General Ledger per
> akun di Laporan** — halaman /reports/general-ledger ala referensi (filter
> Periode/Rentang/Akun/Jurnal + Reset + Tampilkan, kartu Saldo Awal/Total
> Debit/Total Kredit/Saldo Akhir, detail saldo berjalan, Export xlsx/pdf);
> endpoint baru GET /reports/general-ledger (+/export) parity dengan
> /cashbook; menu sidebar Laporan + "General Ledger").
> Sebelumnya 2026-12-15 sesi 32 (lihat blok sesi 32: **Journal Entry ala
> referensi AIS Web** — route baru /journal/new (form baris satu sisi →
> pasangan balance saat posting) + /journal/[pkg] (halaman entri penuh:
> status card + stepper Draft→Diposting→Dibalik, reverse/batalkan reversal);
> list /journal dirampingkan (dialog editor & detail pindah ke route);
> fix BE: entri status 2 (sudah di-reverse) tetap bisa dibuka + interpretasi
> no_package_reverse dibedakan per status).
> Sebelumnya 2026-12-15 sesi 31 (lihat blok sesi 31: **Chart of Accounts
> ala referensi AIS Web** — halaman /setup/gl-accounts ditulis ulang dari
> EntityCrudPage generik jadi layout referensi: filter bar (cari + Tipe +
> Kategori + Status + Filter + Export + Tambah Akun), Daftar Akun sortable
> (badge tipe berwarna, pill status, checkbox bulk hapus, paging 15/halaman),
> panel Detail Akun (saldo sisi normal rollup GL per hari ini + riwayat
> create/update); endpoint baru GET /setup/coa).
> Sebelumnya 2026-12-15 sesi 30 (lihat blok sesi 30: **Dashboard visual
> ala referensi AIS Web** — endpoint baru GET /dashboard/overview (KPI GL,
> arus kas N bulan, periode terbuka, transaksi terbaru, persetujuan; RBAC
> per widget), FE dashboard ditulis ulang mengikuti screenshot referensi
> (KPI + trend, grafik Arus Kas SVG bar+line satu sumbu Rp + tooltip +
> toggle tabel, Status Periode + Tutup Periode, Transaksi Terbaru,
> Persetujuan & Tugas), topbar baru (pencarian global, lonceng persetujuan,
> chip user), sidebar rebrand AIS Web navy + pill aktif rounded; diverifikasi
> screenshot headless dev + container prod).
> Sebelumnya 2026-12-09 sesi 29 (lihat blok sesi 29: **Akun Default ala
> Odoo + pilahan akun default JURNAL vs BIASA** — halaman baru Setup>Akun
> Default (section Company/Taxation/Currency/Fixed Assets/Project/Item Default
> Account, storage setup_references per kantor; GET/PUT /setup/accounts) +
> akun default debit/kredit PER JURNAL (setup_journal.acc_debit/acc_credit,
> diedit di form Setup>Journals); mesin posting (invoice JINV/PINV, payment
> JPAY, penyusutan/disposisi DEPR/DSP, closing JCL) tak lagi hardcode —
> rantai resolusi core/accounts.py: dokumen > jurnal > global > fallback demo.
> Diverifikasi live end-to-end di dev stack).
> Sebelumnya 2026-12-04 sesi 28 (Jurnal Saldo Awal Item — port "jurnal umum
> dari item" app lama: core/opening.py + hook after_authorize, GET/PUT
> /items/{id}/gl-account + /setup/company-gl, script backfill
> post_item_openings; flow lama diverifikasi live di MariaDB temp
> tmp-legacy-db/)).
> Sebelumnya 2026-12-02 sesi 27 (lihat blok sesi 27: **jurnal ala Odoo** —
> master setup_journal + mapping default per kode_transaksi + journal_code di
> master_transaksi, dropdown jurnal di form dokumen, filter journal di semua
> laporan + export; bonus: UI Neraca 2 kolom AKTIVA|PASIVA full-width).
> Sebelumnya 2026-11-22 sesi 26 (lihat blok sesi 26: **logika branch/cabang
> DIHAPUS TOTAL** — journal tables ikut id_kantor, view_all_transaksi di-fix,
> jurnal + laporan beneran kepisah per company). Sebelumnya 2026-11-22 sesi 25
> (lihat blok sesi 25: **multi-company** —
> switcher company di header ala Odoo, create company + bootstrap, nama
> company di laporan tidak lagi hardcode). Sebelumnya 2026-11-21 sesi 24 (lihat blok sesi 24: edit inline di
> halaman record + Stok Saat Ini editable → auto Item Adjustment). Sesi 23: **5 adjustment** — jurnal hanya reverse
> (delete ditutup), Neraca & Laba Rugi gaya buku besar + inquiry akumulasi 1 Jan,
> service/non-inventory keluar dari gudang, Stok Awal + show stock di form item;
> lihat blok sesi 23). Sebelumnya sesi 22: Analytic Account procurement — master
> analytic_account + tag per baris PO/Purchase Invoice + other fees, laporan
> Commitment vs Aktual + export PDF/xlsx. Sebelumnya sesi 20:
> mutasi stok core/stock.py + halaman Stok Sekarang; sesi 19: fix GL account edit
> & import/export).
> Sebelumnya sesi 17: chain-copy baris invoice dari SO/DO & PO/RI bener — baris DO/RI
> bawa harga dr SO/PO + master item, gagal copy tampil di notice. Sesi 16: batch parity
> "Sisa kerja #5" — budget dept, OB dept, day-off, tipe transaksi, item grouping,
> parameter sistem, reverse jurnal, batch aset).
> Legenda: [x] selesai & teruji, [~] sebagian, [ ] belum.

## ⚠️ TITIK RESUME (baca ini duluan) — update 2026-12-15 sesi 36

- [x] **2026-12-15: SQL data sekarang + service seed ber-profile (sesi 36)** —
  user minta snapshot data yang ada sekarang jadi SQL yang bisa dijalankan
  lewat satu service docker tambahan ber-profile (tidak jalan otomatis).
- [x] `db/pg/seed_data.sql` (~228 KB): `pg_dump --data-only --inserts
  --no-owner --no-privileges` dari ais-db/median per 2026-12-15 (1505 INSERT,
  163 tabel public + setval 3 sequence). Wrapper: BEGIN →
  `SET session_replication_role = replica` (trigger FK off selama load,
  median_app superuser) → TRUNCATE semua tabel public CASCADE → isi dump →
  reset role → COMMIT. Gagal di tengah = rollback penuh; aman diulang.
  DDL idempotent dua tabel remake-native (remake_users/remake_access —
  normalnya dibuat BE core/models.py saat startup) ikut di depan: CREATE
  TABLE IF NOT EXISTS + guard IF NOT EXISTS ke pg_class/pg_constraint
  (identity seq & PK/unique); exception-swallow tidak cukup karena PG
  melempar 42P07/42P16 sebelum duplicate_object.
- [x] `docker-compose.yml` service `seed`: image postgres:17.0,
  `profiles: ["seed"]`, env PG* menunjuk ke db, mount seed_data.sql ro,
  `command: psql -v ON_ERROR_STOP=1 -f /seed/seed_data.sql`, depends_on db
  healthy. Pakai: `docker compose --profile seed run --rm seed`
  (atau `--profile seed up seed`); override target `-e PGDATABASE=db_lain`.
  `docker compose config --services` tanpa profile = db/be/fe saja.
- [x] Verifikasi: database scratch median_seedtest (schema.sql dulu, tanpa
  BE) → 3 run berturut COMMIT; count per tabel (query_to_xml) + last_value
  sequence IDENTIK dengan live (163 tabel); users admin/sales1/purch1 ikut;
  scratch di-drop. Data live tidak disentuh selama uji.
- NB: seed MENGANTI data (truncate), bukan merge — memang tombol "reset ke
  snapshot demo"; profile menjaganya tidak pernah jalan tanpa diminta.
  Regenerate snapshot: pg_dump ulang + bungkus wrapper yang sama (lihat
  komentar kepala file).

## ⚠️ Riwayat TITIK RESUME — update 2026-12-15 sesi 35

- [x] **2026-12-15: slug detail 11 keluarga dokumen (sesi 35)** — lanjutan
  sesi 34: user minta model yang detailnya masih "open komponen lain" ikut
  punya route slug. Keluarga: sales/quotations, sales/orders,
  sales/delivery-orders, sales/returns, purchase/quotations, purchase/orders,
  purchase/receive-items, purchase/returns, inventory/transfers,
  inventory/adjustments, inventory/orders. Slug = id dokumen (pola
  /journal/[pkg] & invoices sesi 34).
- [x] Refactor `components/doc.tsx`: DocPage sekarang HANYA list + create
  dialog (klik baris & selesai create → router.push(detailHref)); view record
  (header form + tabel detail + edit baris + other fees + otorisasi/hapus)
  dipindah utuh ke `components/doc_detail.tsx` (DocDetailView, load sendiri
  via GET {apiPath}/{id}). Helper bersama di-export: applyLineMath,
  mapSourceLine, money, chainSourcePath, copyChainDetails (dipakai create-copy
  DocPage & salin-manual DocDetailView). Tipe DocConfig = kontrak bersama.
- [x] Konfigurasi tiap keluarga pindah ke `spec.ts` sibling page.tsx
  (inventory/orders: spec.tsx — ikut memindah DepartmentBudgetPanel sesi 18);
  page.tsx jadi wrapper `<DocPage {...spec} detailHref>`; route `[id]/page.tsx`
  = `<DocDetailView {...spec} id>`. NB: Next typed routes MELARANG export
  tambahan dari page.tsx (error TS2344 di .next/types) — karena itu spec
  harus modul terpisah, bukan named export page.
- [x] DocDetailView: dokumen terotorisasi terkunci di FE (editable =
  effWrite && !otorisasi): form header readOnly, tombol Simpan/Tambah
  Detail/other-fees/Hapus disembunyikan (BE memang menolak; sebelumnya
  tombol tetap tampil dan ujungnya error). FormRenderer: textarea sekarang
  menghormati readOnly + input/textarea readOnly diberi bg-slate-50.
- [x] Verifikasi: tsc bersih (termasuk typed routes); puppeteer dev :3001:
  klik list SO → /sales/orders/00007; slug langsung DO/transfer/RI/sales-return
  render Header+Detail; Kembali → list; draft SO create → tambah baris
  (2×50.000=100.000) → otorisasi → badge Otorisasi + form terkunci → batal
  otorisasi → hapus → balik list; mobile PO screenshot; container prod
  di-rebuild: klik list RI → /purchase/receive-items/00001 + adjustments slug.
- NB: halaman setup (EntityCrudPage) masih detail inline — keluarga master
  items/customers/vendors sudah punya [slug] sejak sebelumnya; setup bisa
  menyusul dengan pola yang sama bila diminta.

## ⚠️ Riwayat TITIK RESUME — update 2026-12-15 sesi 34

- [x] **2026-12-15: Detail Sales/Purchase Invoice ala referensi (sesi 34)** —
  user kasih screenshot "Sales Invoice" AIS Web + minta panel kanannya masuk
  halaman slug `/uuid-transaksi` (di remake: id_transaction_invoice, mengikuti
  pola /journal/[pkg]), bukan komponen yang dibuka inline dari list.
- [x] FE `components/invoice_specs.ts`: konfigurasi DocPage sales+purchase
  invoice dipindah dari page.tsx jadi spec bersama (list & detail satu sumber
  kebenaran); field baru `DueDate` (kolom due_date sudah ada di schema,
  keymap camel→snake otomatis) + auto jatuh tempo = tanggal + net_due_in
  terms saat terms/tanggal diganti.
- [x] FE `components/invoice_detail.tsx` + route `sales/invoices/[id]` &
  `purchase/invoices/[id]`: kiri = kartu Informasi Invoice (No terkunci,
  Tanggal, Customer/Vendor, Jatuh Tempo, Terms + hint "Pembayaran dalam N
  hari", Journal, referensi SO/DO|PO/RI, Alamat; collapse "Informasi Lainnya"
  berisi sisa headerFields; aksi Simpan/Otorisasi/Batal Otorisasi/Hapus sesuai
  ACL + status), kartu Daftar Item (tabel desktop + kartu baris mobile,
  dialog Tambah/Edit Item pakai DocForm + applyLineMath, salin baris dari
  sumber), Catatan, Biaya Lain/Other Fees (+analytic purchase); kanan =
  Ringkasan Invoice (rumus mirror BE _recalc_totals: subtotal item + fees −
  diskon + PPN kecuali include_ppn; Piutang/Hutang Terbentuk), Status
  Pembayaran (badge Lunas/Sebagian/Belum Lunas, progress total_paid/grand,
  riwayat alokasi, tombol Catat Pembayaran → /payments?new=1&type&partner&
  invoice&amount), Jurnal Terkait (JINV/PINV per no_package, link /journal/
  {pkg} + Lihat Jurnal), Riwayat Dokumen (create/update/otorisasi).
- [x] `DocPage.detailHref` (doc.tsx): klik baris list & selesai create →
  router.push ke slug; halaman lain tanpa detailHref tetap inline seperti
  sebelumnya. applyLineMath/mapSourceLine/money di-export untuk dipakai detail.
- [x] BE: `GET /payments/by-invoice/{invoice_id}?type=` (payments.py) —
  alokasi per faktur join advance_payment aktif (draft ikut tampil, ditandai);
  `GET /journal` + param `no_dokumen` exact (journal.py) supaya kartu Jurnal
  Terkait tidak tercampur ILIKE q.
- [x] Payments page: prefill deep-link (useSearchParams + Suspense wrapper) —
  editor create terbuka dengan partner + baris alokasi + nominal sisa +
  deskripsi "Pembayaran invoice {id}", query dibersihkan setelah dibuka.
- [x] FormRenderer (crud.tsx) responsive: grid-cols-1 sm:grid-cols-2 (semua
  form app ikut lega di mobile; desktop tidak berubah).
- [x] Verifikasi: tsc bersih; puppeteer-core + Chrome headless di dev :3001:
  klik list → URL slug; detail 00004/00003 desktop+mobile; edit baris auto
  2×100.000 → 200.000 + PPN 22.000; tambah baris via picker → total 288.600;
  otorisasi → Posted + jurnal JIV-00002 muncul di Jurnal Terkait + link
  /journal/JIV-00002 terbuka; batal otorisasi → Draft editable lagi;
  Catat Pembayaran → dialog payments terprefill sisa 1.159.672,5; purchase
  00001 = Lunas 100% + Hutang Terbentuk; container prod di-rebuild & dicek.
- NB deviasi sadar: referensi punya tombol Cetak/Kirim — belum ada storage/
  attachment & email di BE, jadi tidak dibuat; "Approve" referensi = Otorisasi
  kita (posting GL JINV/PINV); stepper persetujuan tidak dipakai karena state
  machine kita Draft→Posted (sama seperti keputusan sesi 32).

## ⚠️ Riwayat TITIK RESUME — update 2026-12-15 sesi 33

- [x] **2026-12-15: General Ledger per akun (sesi 33)** — user minta fitur cek
  buku besar per akun di reporting dengan UI referensi. BE:
  `GET /reports/general-ledger?account=&from=&to=&journal=` (reports.py):
  validasi leaf (header ditolak), saldo awal = net sebelum window, baris
  mutasi urut tanggal+reg_no dengan saldo berjalan sisi normal_balance
  (konvensi /cashbook), totals debit/kredit/saldo_akhir; parity angka
  diverifikasi identik dengan /cashbook untuk akun+rentang sama.
  `GET /reports/general-ledger/export?fmt=xlsx|pdf` memakai writer baru
  reports_export.general_ledger_xlsx/pdf (kolom Tanggal|No|Deskripsi|Debit|
  Kredit|Saldo Berjalan — beda layout dengan Neraca, style/header/footer
  dipakai bersama; baris Saldo Awal + baris total bold).
- [x] FE `reports/general-ledger/page.tsx`: filter bar (Periode select 12
  bulan + Custom, Rentang Tanggal dua DatePicker sinkron dengan Periode,
  Akun SearchSelect leaf, Jurnal JournalSelect, Reset, Tampilkan =
  draft→applied); kartu ringkasan akun (ikon Landmark + nama + deskripsi COA
  + 4 tile: Saldo Awal hijau / Total Debit biru / Total Kredit merah /
  Saldo Akhir ungu, sub "per {tanggal}" / "selama periode"); Detail General
  Ledger: baris Saldo Awal tint + mutasi dengan No. Transaksi link ke
  /journal/{paket} + saldo berjalan bold; Export dropdown Excel/PDF
  (apiBlob+saveBlob). Sidebar grup Laporan + item "General Ledger"
  (BookOpen, mod reports).
- [x] Verifikasi: tsc bersih; screenshot prod: default 1101, ganti 1102 →
  total 26.159.672,5 / 29.322.451 / saldo akhir -3.162.778,5 sama dengan
  curl BE & /cashbook; file export xlsx/pdf valid (file magic dicek);
  filter bar satu baris di 1440px setelah lebar kontrol dirapatkan.
- NB deviasi sadar: slot "Status" referensi diganti "Jurnal" (GL kita hanya
  posted; filter journal = konvensi laporan sesi 27); Rentang Tanggal
  editable (referensi tampak display-only) supaya inquiry bebas tetap bisa;
  akun default 1101 Kas (referensi 1102 Bank BCA — data demo kita beda).
  Lanjutan sesi 33 (permintaan user): default pageSize SearchSelect 5 → 25
  (semua picker master ikut; sebelumnya tampak 4 di GL karena filter header
  membuang 1 dari 5 fetched) + panel diberi max-h-80 supaya 25 baris scroll
  dengan search box sticky, bukan panel setinggi layar.

## ⚠️ Riwayat TITIK RESUME — update 2026-12-15 sesi 32

- [x] **2026-12-15: Journal Entry ala referensi (sesi 32)** — user kasih
  screenshot "4.1.4 Journal Entry" + instruksi "sesuaikan aja sama logic yg
  ada". FE baru `components/journal_entry.tsx` + route `journal/new` dan
  `journal/[pkg]` (Next static "new" menang atas [pkg]).
  **Create**: kartu Informasi Jurnal (pill Draft, Nomor Jurnal read-only
  "Otomatis (MJE-…)", Tanggal, Referensi=no_dokumen, Kode JU/OB, Journal
  (JournalSelect), Keterangan textarea + counter /300); kartu Detail Jurnal
  baris SATU SISI (checkbox, No., Akun SearchSelect leaf, Deskripsi, Debit
  ATAU Kredit — isi satu sisi mengosongkan sisi lain, Aksi trash) + Tambah
  Baris + Hapus Baris (bulk via checkbox) + baris Total + banner seimbang
  hijau / belum seimbang merah (selisih Rp) / kosong slate; footer Batal +
  Posting Jurnal (disabled sampai balance). Saat submit baris satu sisi
  dikonversi FIFO per sisa nominal (integer cents, pecah bila perlu) ke
  pasangan acc_debit+acc_credit+nominal = kontrak POST /journal yang ada;
  sukses → router.push ke halaman entri barunya.
  **View**: informasi read-only + pill Posted/Dibalik/Reversal, tabel NET
  PER AKUN (konvensi sesi 23 dipertahankan), banner seimbang, notice
  reversal ber-link, footer Kembali + Reverse Jurnal (can_reverse) +
  Batalkan Reversal (RVL- → DELETE void → push ke jurnal asli).
  **Kanan**: Status & Persetujuan (Status/Dibuat Oleh/Tanggal Dibuat/
  Terakhir Diubah) + stepper vertikal Draft → Diposting → Dibalik/Reversal
  (adaptasi: BE tidak punya alur approval; simpan = posting).
  **List** /journal dirampingkan 808→467 baris: JournalEditor & EntryDetail
  dialog dihapus, tombol Buat Jurnal → /journal/new, klik baris →
  /journal/{pkg}; wizard Saldo Awal, Import/Export, reverse per baris tetap.
- [x] Fix BE journal.py (dua bug ketemu saat uji UI): (1) GET /journal/entry
  dulu seed status=1 saja → jurnal asli yang sudah di-reverse (status 2)
  404 "not found" setelah reverse dari halaman entri; sekarang seed
  status IN (1,2) dan kaki mengikuti status seed. (2) journal_reverse
  menulis no_package_reverse di DUA sisi (cermin DAN asli); entry detail
  sekarang: status 2 → field itu = reversed_by ("dibalik OLEH"), status 1
  dengan field itu = reversed_of ("reversal DARI") — pill/notice/stepper
  benar untuk kedua sisi.
- [x] Verifikasi: tsc bersih; alur UI penuh di container prod (puppeteer):
  isi 2 baris (6102 D 2.5jt / 1101 K 2.5jt) → banner hijau → Posting →
  MJE-xxxxx Posted (stepper Diposting aktif) → Reverse → pill Dibalik +
  link RVL → buka RVL (pill Reversal + Batankan Reversal) → batalkan →
  kembali ke asli Posted. Data uji dibersihin lewat SQL (DELETE MJE-%/RVL-%
  + reset counter MJEN/RVLN ke 0) karena jurnal manual tidak bisa dihapus
  lewat API (hanya reverse).
- NB deviasi sadar dari referensi: tidak ada tombol Simpan Draft / Ajukan
  Persetujuan (BE: simpan = posting, pembatalan = reverse); kartu Lampiran
  tidak dibuat (belum ada storage attachment di BE); tampilan entri
  tersimpan tetap net per akun, bukan baris mentah referensi.

## ⚠️ Riwayat TITIK RESUME — update 2026-12-15 sesi 31

- [x] **2026-12-15: Chart of Accounts ala referensi (sesi 31)** — user kasih
  screenshot "4.1.3 Chart of Account (COA)", minta halaman COA mengikuti.
  BE: `GET /setup/coa` (setup.py) — semua akun status_data=1 + saldo sisi
  normal per hari ini memakai helper reports (_coa_accounts +
  _signed_balances + _apply_balances, induk = rollup subtree sama dengan
  Neraca) + level + parent_name + jejak create_date/user & update_date/user
  untuk panel detail. Filter/sort/paging di FE (satu fetch, COA per kantor
  puluhan-ratusan baris). CRUD tetap lewat register_setup generic
  (POST/PUT /setup/gl-accounts — edit mengunci baris via RegNumber,
  DELETE /setup/gl-accounts/{no} soft delete); round-trip curl
  create→rename→delete diverifikasi, data uji dibersihin.
- [x] FE `setup/gl-accounts/page.tsx` ditulis ulang (sebelumnya
  EntityCrudPage): header + breadcrumb "Setup › Chart of Accounts"; filter
  bar draft+applied (tombol Filter / Enter menerapkan; cari kode/nama, Tipe
  = kelas 1-6, Kategori = induk, Status aktif/non); Export memakai IoButtons
  allowImport=false (/io/export xlsx); Tambah Akun + Edit (panel detail)
  membuka Dialog form (kelas, induk header-only, saldo normal D/C, flag &
  GL value dari /setup/refs 00004/00005 — kunci response Kode/Keterangan
  huruf besar!, deskripsi, checkbox aktif → 1/0). Daftar Akun: kolom
  sortable (Kode/Nama/Tipe/Kategori/Saldo Normal/Status), badge kelas
  berwarna (1 Aset biru, 2 Liabilitas merah, 3 Ekuitas ungu, 4 Pendapatan
  hijau, 5 HPP amber, 6 Beban oranye), tag "induk" untuk header, pill
  Aktif/Non-Aktif, checkbox bulk + bar hapus (confirmAction danger, gagal
  per-akun dilaporkan), paging (10/15/25/50, default 15) + pager windowed.
  Detail Akun: avatar huruf kelas, pasangan label/value grid kiri, kotak
  Saldo Akun bg-brand-50 "Per {hari ini}", timeline Riwayat Perubahan
  (create hijau / update abu). RBAC: tombol tulis & checkbox hanya
  setup level >=2.
- [x] Verifikasi: tsc bersih; screenshot headless container prod: list +
  detail, filter Liabilitas → 3 akun, dialog Tambah (opsi flag/GL value
  terisi), klik baris pindah detail. Deviasi sadar: breadcrumb "Setup"
  (COA di app ini di bawah Setup, bukan Master Data seperti referensi);
  "Riwayat Perubahan" maksimal 2 entri (create+update) sehingga link
  "Lihat Semua" referensi tidak dibuat (tidak ada audit trail terpisah);
  kategori memakai nama induk apa adanya (mis. "ASET LANCAS").

## ⚠️ Riwayat TITIK RESUME — update 2026-12-15 sesi 30

- [x] **2026-12-15: dashboard visual ala referensi AIS Web (sesi 30)** — user
  kasih screenshot "4.1.2 Main Dashboard" app lama, minta tampilan dashboard
  sama persis. BE: endpoint baru `GET /dashboard/overview` (reports.py, di
  bawah /dashboard lama yang tetap ada tapi tidak lagi dipakai FE): KPI
  Kas & Bank / Piutang / Hutang / Pendapatan bulan ini + nilai bulan lalu
  (semua dari GL `_signed_balances`, sama dengan Neraca/Laba Rugi — bukan
  outstanding invoice); himpunan akun: kas/bank = sisi jurnal PEMBAYARAN +
  account_flag 02/03 + bank_account.gl_induk + fallback 1101/1102, piutang/
  hutang = AccountCtx.resolve receivable/payable (sisi jurnal PENJUALAN/
  PEMBELIAN), pendapatan = mutasi kelas 4. Arus kas N bulan (date_trunc +
  saldo berjalan dari opening sebelum window), 5 paket jurnal terakhir
  (kaki perwakilan: non-kas D > non-kas K > K > D), approvals per modul
  (pembayaran/purchase invoice/sales invoice + baris reminder recon) +
  daftar lengkap untuk expand, periode dari system_date EOM. Param
  `months` (3/6/12) & `bulan` (YYYY-MM anchor, clamp <= bulan berjalan).
  RBAC: show_gl (journal|reports >=1), show_period (setup|journal >=1),
  can_close (setup >=2); approvals difilter per modul. `GET /transactions`
  + param `q` (ILIKE no_dokumen/keterangan/account_name).
- [x] FE: `app/(app)/page.tsx` ditulis ulang penuh mengikuti referensi —
  baris 4 KPI (ikon tint + trend % dari bulan lalu), kartu Arus Kas (SVG
  buatan sendiri: bar grup biru/hijau + garis navy saldo akhir, SATU sumbu
  Rp, grid recessive, legend, tooltip hover di-clamp di tepi kartu, toggle
  tabel untuk aksesibilitas), Status Periode (pill Terbuka, kotak hijau,
  tombol Tutup Periode = confirmAction + PUT /setup/period bulan berikutnya),
  Transaksi Terbaru (link No. Transaksi -> /transactions?q=), Persetujuan &
  Tugas (badge merah = jenis pending, Lihat Semua = expand inline).
  `components/topbar.tsx` baru: pencarian global (halaman/laporan lokal +
  akun /setup/gl-accounts + transaksi /transactions?q, debounce 250ms,
  Enter -> /transactions?q=), lonceng (badge + dropdown approvals), chip
  user (inisial + nama + role + menu Keluar). Sidebar: rebrand AIS Web +
  logo.svg + tagline, navy #102a43, pill aktif rounded brand-600, header
  grup jadi baris berikon (accordion tetap), hamburger topbar me-collapse
  rail lewat event `median:toggle-sidebar`. globals.css: brand biru
  #2563eb family + body bg-slate-100; root layout metadata AIS Web + icon.
  Deep-link: /transactions?q= (from kosong = tanpa batas tanggal),
  /cashbook?account=. Dropdown Periode + jendela bulan chart memakai
  Select custom ui.tsx (panel putih + check + keyboard nav, bukan select
  native yang popup-nya gelap ala OS — komplain user sesi 30); trigger
  Periode dibuat menyatu dengan kotak ikon+label lewat override
  `[&>button]:border-0/bg-transparent/px-0/ring-0` + min-w-40 supaya nama
  bulan tidak truncate di panel.
- [x] Verifikasi: tsc bersih; screenshot headless (puppeteer /tmp/ais-shot)
  login admin di dev :3001 DAN container prod :3000 setelah
  `docker compose up -d --build fe`; uji interaksi: tooltip, toggle tabel,
  expand approvals, dropdown search + lonceng, ganti periode (KPI ikut
  anchor), dialog Tutup Periode muncul lalu dibatalkan (data demo tidak
  diubah). Palette bar divalidasi scripts/validate_palette.js dataviz
  (blue #3b82f6 + green #22c55e pass CVD; garis navy = overlay ink dengan
  encoding bentuk sendiri; WARN kontras green relieved oleh tabel+tooltip).
- NB deviasi sadar dari screenshot: (1) toggle dark mode (ikon bulan) TIDAK
  dibuat — theme gelap app-wide belum ada, tombol mati lebih buruk daripada
  tidak ada; (2) "Dibuka Oleh" = "—" (system_date tidak punya kolom audit
  user); (3) baris reminder "Rekonsiliasi Piutang/Utang" (app belum punya
  recon bank); (4) menu sidebar tetap struktur RBAC app ini (referensi
  punya nav flat app lama yang tidak mencakup semua halaman remake);
  (5) data demo hanya Desember 2026 -> trend "—" dan chart 1 bulan berbar;
  piutang/hutang GL bisa negatif kalau pembayaran melebihi invoice (demo).

## ⚠️ Riwayat TITIK RESUME — update 2026-12-09 sesi 29

**AKUN DEFAULT ALA ODOO — pilahan "akun default JURNAL" vs "akun default
BIASA" (request user, 4 screenshot halaman Accounting Settings app lama).**

1. **Storage & rantai resolusi** — `be/app/core/accounts.py` (BARU, satu-satunya
   tempat daftar field): `FIELDS` (key → kolom setup_references + fallback demo +
   label), `GROUPS` (section Company/Taxation/Currency/Fixed Assets/Project/
   Item Default Account — FE render generic, nambah field = nambah di BE doang),
   class `AccountCtx` (satu fetch refs+COA+jurnal per posting). Rantai:
   **eksplisit dokumen > akun default JURNAL (setup_journal.acc_debit/acc_credit,
   sisi D/K) > akun default GLOBAL (setup_references) > fallback demo COA** —
   kode configured wajib leaf aktif, kalau tidak posting 400 dengan pesan jelas.
2. **Schema** (idempoten, dua tempat): `db/pg/schema.sql` ALTER
   setup_journal acc_debit/acc_credit + setup_references acc_tax_output/input
   (+_name) — PPN dulu hardcoded 2102; catch-up ALTER volume lama di
   seed.py blok migrasi journal (~line 180).
3. **Wiring posting** (konstanta hardcode DIHAPUS):
   - doc_crud.py `_invoice_legs(h, acc)` — JINV: Piutang=jurnal D / Penjualan=
     jurnal K / PPN=refs / HPP+Persediaan=refs; PINV simetris (Persediaan D /
     Hutang K). ctx jurnal = resolve_journal(kode, pilihan dokumen).
   - payments.py JPAY: kas = id_reference_form > jurnal D (terima) / K (bayar) >
     tipe 1102/1101; lawan Piutang/Hutang = resolve global.
   - assets.py DEPR/DSP + create/import aset: expense/accum/gain/loss lewat
     resolve (aset masih bisa override per baris).
   - trial_balance.py JCL: retained = form > refs > 3102.
   - opening.py OB tidak diubah (rantainya item > refs > default SUDAH sesuai).
4. **API**: `GET/PUT /setup/accounts` (routers/setup.py; read_all/save_all —
   save_all menormalkan *_name, insert row refs per kantor, PUT {values:{key:
   code}} key tak dikenal diabaikan, kosong = hapus). Journals: list_cols +
   acc_debit/acc_credit, `register_setup(pre_save=)` baru (validasi GL leaf
   saat create+update; ""→NULL).
5. **FE**: halaman baru `fe/app/(app)/setup/accounts/page.tsx` (section generic
   dr payload + SearchSelect leaf-only + kolom nama akun + chip "bisa per
   jurnal"); hub Setup item "Akun Default" (Coins); Journals: form field
   AccDebit/AccCredit (optionsFrom gl-accounts field2=All) + kolom D/K grid.
   tsc clean, image fe rebuilt + container baru (route /setup/accounts 200,
   chunk berisi string baru — diverifikasi).
6. **Diverifikasi LIVE (dev stack docker, kantor 02040001)**: GET/PUT refs OK;
   header-induk 2100 ditolak 400 (refs & journals); payment vendor 50rb ke PI
   00004 dgn payable configured 2102 → leg JPAY Dr 2102 / Cr 1101 jurnal
   PEMBAYARAN (bukan fallback 2101) ✓. Cleanup test done: payment un-authorize +
   delete (draft ghost 00004 di-soft-delete via SQL karena gate periode Nov),
   semua nilai test di setup_references & journals di-restore NULL/empty.
7. **Belum/roadmap**: field refs yang belum ada mesin konsumennya (advance
   purchase/sales, sales discount, project, item discount/return/transit/
   expense/unbilled/admin — ke-save doang); akun per-LINE invoice (per item
   dari item_gl_account) — invoice masih agregat header; GL dokumen inventory
   (gap lama sesi 23) belum nyambung ke halaman ini.
   **UPDATE 2026-12-09 (recheck+test sesi 29, live dev stack)**: rantai
   jurnal>global>fallback+stale-code 400 diverifikasi ulang end-to-end via
   PINV 00007 (dibuat→posted→tiers dicek satu-satu→dibersihkan, cleanup OK;
   bonus: sisa drift cleanup lama PI 00004 total_paid=50rb tanpa alokasi
   di-restore NULL — bukan bug kode, jalur API sudah benar). Audit per-key:
   **13 key BERKONSUMEN** (receivable, payable, item_sales, item_inventory,
   item_cogs, vat_output/input, retained_earning, opening_balance,
   accumulated_depreciation, depreciation_expense, realized/unrealized) vs
   **23 key KE-SAVE DOANG** — semua ditandai komentar `[BELUM ADA KONSUMEN]`
   di core/accounts.py FIELDS (grep-able, JANGAN DIHAPUS — fondasi next dev;
   wired key pakai komentar call-site). Temuan spesifik: `fixed_assets` ikut
   daftar ke-save — form aset minta master_acc manual, belum fallback ke refs
   (quick win: resolve("fixed_assets") sbg default master_acc create/import);
   return sales/purchase = reverse jurnal, jadi akun kontra legacy-nya tak
   dipakai.
   **FULL LIVE TEST 13 KEY WIRED (2026-12-09 sesi test, semua diverifikasi
   end-to-end lalu dibersihkan total — GL test aktif 0, refs NULL, jurnal
   NULL, dokumen/aset/item test dihapus):** JINV (Dr/Kr Piutang+Penjualan
   tier global≠fallback, override jurnal menang di sisi Piutang/Penjualan
   saja — PPN/HPP tetap global sesuai desain; item_cogs+item_inventory HPP
   ✓), PINV (3 tier payable/inventory + vat_input: PPN Dr akun refs
   ✓), JPAY (B1 explicit kas id_reference_form > jurnal ✓, B2 kas NULL →
   sisi jurnal D kepakai ✓, lawan Piutang fallback ✓), DEPR (Dr/Cr dari
   refs default yang ke-bake di baris aset saat create: 5101/6102 ✓), FAS
   (Dr master_acc eksplisit / Cr sumber ✓ — `fixed_assets` refs PROVEN
   unused: create tanpa master_acc error walau refs diisi), DSP rugi→
   unrealized refs (6103) & laba→realized refs (4101) ✓, OB item saldo awal
   (Dr 1104 / Cr opening_balance refs 4102 ✓, un-otorisasi me-void), JCL
   (retained refs 3101 dipakai, BUKAN fallback 3102 ✓; retained diisi akun
   P&L -> ditolak "akun debit/kredit harus berbeda" — validasi jalan;
   unpost membatalkan 5 kaki ✓).
   **2 TEMUAN BARU (belum diperbaiki):** (a) `payments_create/update` selalu
   mengisi id_reference_form = cash_account or CASH_DEFAULT(1101) → tier
   "akun default jurnal kas" & tier tipe-BANK(1102) TIDAK PERNAH kepakai
   lewat API normal (authorize chain benar, create-nya yang menimbun);
   (b) `transaction_type` string non-numerik ("sales") → ValueError uncaught
   = HTTP 500, harusnya ApiLogicError 400 (`_as_tt` payments.py:295).
   **KAKI DISKON JINV DIWIRE (2026-12-09, request user):** riset dump legacy
   membuktikan SP `transaksi_sales_invoice_create` MEMANG posting kaki diskon
   (baris: Dr acc_item_discount [item_gl_account > setup_references] / Cr
   Piutang; header: Dr acc_sales_discount / Cr Piutang; penjualan di-post
   GROSS), sedangkan `transaksi_purchase_invoice_create` HANYA prorate diskon
   ke nilai persediaan (PricePerItem = Total×tp/Subtotal/qty) —
   AccItemDiscount cuma divalidasi SP, tak pernah jadi kaki. Port:
   `doc_crud._invoice_disc_lines` (nominal = detail.discount_decimal — FE
   sudah menyimpan nominal hasil %; resolve override-item > global, merge per
   akun, non-leaf -> 400) + `_invoice_legs(h, acc, line_discs)` (gross-up
   Penjualan + kaki Dr Diskon/Cr Piutang; AR & revenue net tetap sama
   dengan perilaku lama). **Opt-in per bucket**: akun kosong = kaki dilipat
   — diverifikasi live 3 skenario (akun global ✓, override item ✓, semua
   kosong = net persis perilaku lama ✓) + guard non-leaf 400 ✓, cleanup ✓,
   Piutang net = grand_total. `sales_discount`+`item_discount` keluar dari
   UNWIRED_KEYS (kini 21 non-consumer / 15 wired). PINV sengaja TANPA kaki
   diskon (parity legacy). FE: fold + chip sudah ada; teks keterangan
   kolom-3 utk field ber-fallback-kosong akhirnya DIHAPUS (kolom diam saja,
   user minta) — rebuild chunk page-863dc476. Gap baru dicatat: UI
   Item›GL-Account masih cuma expose akun persediaan — override diskon per
   item sudah dibaca engine tapi belum bisa diisi dari form.
   **PERIODE TERBUKA via UI (2026-12-09, request user setelah kejeblok gate):**
   GET/PUT `/setup/period` (routers/setup.py) baca-tulis `system_date` EOM per
   kantor — sebelumnya cuma bisa via SQL. Aturan: window SELALU bulan penuh
   (tanggal di-clamp otomatis: awal→tgl 1, akhir→akhir bulan), tolak terbalik/
   garbage (400 pesan jelas), dan guard: membuka kembali periode MELEWATI
   tahun yang jurnal JCL-nya masih aktif ditolak ("unpost closing dulu") —
   diverifikasi live (post closing → blokir → unpost → lolos). Card FE di
   Setup›Perusahaan (page.tsx companies): dua date-input + tombol ‹ › geser
   sebulan + Simpan; tsc clean, image rebuilt (chunk page-44a88028e2ae399a
   terverifikasi). Catatan: tutup-bulan penuh (validasi + JCL + geser EOM
   sekali klik) belum — masih dua langkah manual, kandidat fitur berikutnya.
   FE fold sudah DIIMPLEMENTASI (2026-12-09): `UNWIRED_KEYS` di
   core/accounts.py diekspos GET /setup/accounts sbg `unwired_keys` (23);
   page.tsx menggulung field unwired-yang-kosong per section (tombol "＋
   tampilkan … field yang belum dipakai mesin posting"), yang sudah terisi
   tetap tampil + chip amber "belum aktif" — tidak ada yang dihapus, save
   tetap utuh. Default tampil: 13 dari 36. Sinkronisasi: kalau sebuah key
   di-wire, HAPUS dari UNWIRED_KEYS (komentar sudah menandai). TSC clean,
   image fe rebuilt, diverifikasi live (route 200 + chunk ber-string baru).

## ⚠️ Riwayat TITIK RESUME — update 2026-12-04 sesi 28

**JURNAL SALDO AWAL ITEM (fitur lama "jurnal umum di item" yang kelupaan diport;
user minta implement). Flow lama DIVERIFIKASI LIVE: dump schema-only
`Database/median-20261102.sql` di-restore ke MariaDB 11.4 container temp
(`median/tmp-legacy-db/docker-compose.yml`, port 13306, root/tmproot,
WAJIB `--lower-case-table-names=1` karena SP lama nulis `Setup_Transaksi`
uppercase — jalan di Windows doang; `e2e-test.sql` = repro test sintetis,
semua objek tabel/SP nambah di DB itu TIDAK menular ke file SQL manapun).
Hasil: Pages/Items.aspx (BUKAN Registration/Items.aspx — itu kode mati, semua
call opening balance di-comment) act=4 → SP
`transaksi_item_opening_balance_create` → jurnal 007002000 DEBIT
`item_gl_account.acc_item_inventory` (fallback `setup_references
.acc_item_inventory`) KREDIT `setup_kantor_gl.gl_opening_balance`, nominal
qty×unit_price, per baris OB bulan berjalan flag_data=0 status_otorisasi=0 →
post + tandai status_otorisasi=1; update/delete item → `master_transaksi_cancel`
(status 1→2). ⚠ BUG lama yang SENGAJA TIDAK diport: SP nelen error posting —
OB row tetep ke-mark otorisasi + Proses=1 padahal jurnal gak jadi (keliatan di
test run pertama). Container legacy masih hidup: `docker compose -f
median/tmp-legacy-db/docker-compose.yml down -v` + hapus folder itu kalau
sudah tidak perlu.**

1. **Trigger = otorisasi item** (parity lama). `register_master` sekarang punya
   param `after_authorize(session, user, row_id, status)` (masters.py) —
   dipanggil setelah `set_authorized`, sebelum commit (satu transaksi: posting
   gagal → otorisasi ikut batal, 400). Item = `_item_opening_on_authorize`:
   status 1 → `post_item_opening`, status 0 → `void_item_opening`. Delete
   gak perlu hook (soft_delete udah nolak baris terotorisasi — un-authorize
   duluan yang ngosongin jurnal).
2. **`be/app/core/opening.py` (baru)** — satu-satunya penulis jurnal OB item:
   `post_item_opening(session, user, item_id)` idempoten, jalan per baris OB
   (`post_pairs` kode **"OB"** — kode remake utk saldo awal, mapping jurnal
   GENERAL udah ada; no_dokumen=id item; paket `OBI-nnnnn` counter ref_sys
   `OBIN`; tgl = tanggal baris; keterangan "Saldo Awal Item x — nama"):
   Dr = `item_gl_account.acc_item_inventory` > `setup_references
   .acc_item_inventory` > fallback demo `1104`; Kr = `setup_kantor_gl
   .gl_opening_balance` > `setup_references.acc_opening_balance` > fallback
   `3101`. Akun configured divalidasi leaf+exist (400), blank = default (DB
   dev setup_kantor_gl/setup_references KOSONG, jadi default harus ada).
   `void_item_opening` = `void_legs` OB (status→0, bukan 2 ala lama — sama
   seperti pola payments/closing remake) + lepas penanda baris.
3. **KEPUTUSAN PENTING — baris yang di-jurnal = `flag_data=1`** (bukan 0 ala
   lama): di remake baris `flag_data=1`-lah yang menghidupi ledger stok
   (`stock.py::_carry`/`rebuild_stock` baca itu; `inventory.py` fallback juga).
   Jurnal yang sama persis bikin GL Persediaan == item.current_total. Baris
   flag_data=0 (artefak lama/draft) diabaikan. `_item_initial_stock` (StokAwal
   saat create) ditulis `status_otorisasi=0` (= "belum di-jurnal GL", semantik
   lama) — sebelumnya 1. Idempotensi: item sudah punya jurnal OB aktif → hanya
   baris status_otorisasi=0 baru yang ikut; belum punya sama sekali → semua
   flag_data=1 di-post (menangkan backfill data lama).
4. **API baru:** `GET/PUT /items/{id}/gl-account` (override akun persediaan per
   item + info: effective debit/credit, daftar baris OB + status post, paket
   jurnal aktif) dan `GET/PUT /setup/company-gl` (setup_kantor_gl
   .gl_opening_balance kantor aktif; kosong = balik default). Keduanya di
   routers/masters.py & setup.py.
5. **FE:** kartu `components/item_opening_card.tsx` di footer record item
   (tabel saldo awal + badge diposting/belum, picker akun persediaan
   SearchSelect /setup/gl-accounts filter non-header, chip paket OBI) dan
   `CompanyGlCard` = kartu **"Akun Awal Item"** (kredit gl_opening_balance +
   effective) — diminta user 2026-12-06 dipindah PALING ATAS `/setup/journals`
   (di bawah, dropdown SearchSelect-nya mentok viewport) dan di-rename dari
   "Akun Saldo Awal Kantor".
   Jurnal OB otomatis muncul di halaman Jurnal Umum (kode OB, inquiry detail
   kode+no_dok+tanggal).
6. **Backfill:** `docker compose exec -T be python -m
   app.scripts.post_item_openings [--kantor X] [--dry-run]` — utk item
   terotorisasi YANG SUDAH ADA sebelum fitur ini (tombol otorisasi gak pernah
   ditekan ulang). Item baru: cukup otorisasi biasa.
7. **Uji API live (kantor 02040001):** create item StokAwal 50@1000 → OB row
   flag_data=1 status 0 → authorize → 1 pasang `OBI-00001` Dr 1104/Kr 3101
   50.000 + baris ditandai; re-authorize → tetap 1 (idempoten); un-authorize →
   kaki status 0 + baris balik 0; re-authorize → posting ulang; item dgn baris
   flag_data=0 saja → 0 jurnal; override akun item (PUT 1101) → jurnal Dr 1101;
   company-gl PUT 3102 → re-auth jadi Kr 3102; PUT header/nonexist → 400;
   trial-balance & Neraca balance (total aset = kewajiban+modal, akun 1104 &
   3101 bergerak persis +50.000); backfill dry-run scanned=3 posted=0. SEMUA
   data uji dipurge fisik (item 00007/00008 + jurnal + ledger + ref_sys OBIN +
   setup_kantor_gl + item_gl_account — dev DB balik persis kondisi awal).
   tsc bersih; FE rebuilt & serve (chunk kartu baru ada di image); BE reload.
8. **Klik-uji browser user BELUM** (halaman record item kartu Jurnal Saldo
   Awal, Setup>Journals kartu akun saldo awal, entry OB di Jurnal Umum).
   NB: sempat jalan pakai override port sementara (db 5444, fe 3001) karena
   5433/3000 lagi dipakai proses lain di host; override sudah DIHAPUS dan
   stack kembali ke `docker-compose.yml` normal (db 5433, be 8000, fe 3000).

## ⚠️ Riwayat TITIK RESUME — update 2026-12-02 sesi 27

**JURNAL ALA ODOO: setiap transaksi tagged ke satu journal, laporan bisa
filter by journal (permintaan user, keputusan via tanya-jawab: master
`setup_journal` + kolom `journal_code` di `master_transaksi`; backfill otomatis
lewat mapping `setup_journal_default`; dropdown jurnal di form tiap dokumen GL;
filter jurnal di SEMUA laporan: Neraca, Laba Rugi, Trial Balance, drill-down
lines + ikut ke export PDF/XLSX). Sesi yang sama: UI Neraca dirombak jadi 2
kolom AKTIVA|PASIVA (bentukan mock user, warna/typo ikut design system yang
ada) + full-width (`ReportSheet className` + plafon `main max-w-7xl` lepas
khusus route `/reports/balance-sheet`).**

1. **Skema (addition remake, pola analytic_account):** `setup_journal`
   (id_kantor, journal_code(10) PK, journal_name, journal_type, deskripsi +
   status/otorisasi/audit) + `setup_journal_default` (id_kantor,
   kode_transaksi → journal_code). `journal_code varchar(10)` ditambah di
   `master_transaksi`, `history_gl`, `transaction_invoice`, `advance_payment`,
   `fixed_assets` + index `idx_master_transaksi_journal_code`. DDL ada di
   `db/pg/schema.sql` DAN bootstrap idempoten `core/seed.py` (volume lama ikut
   ALTER saat BE start — sudah terbukti: BE mati-live lalu reload, ALTER+seed+
   backfill jalan tanpa langkah manual).
   ⚠ PITFALL TERTEMUK: `view_all_transaksi` UNION `master_transaksi.*` +
   `history_gl.*` → ALTER di satu tabel tanpa `history_gl` =
   "each UNION query must have the same number of columns" → startup BE GAGAL.
   history_gl WAJIB ikutALTER (sudah dicatat di komentar schema.sql & seed.py).
2. **Seed & mapping default (core/seed.py::_seed_journals, idempoten):**
   jurnal GENERAL/PENJUALAN/PEMBELIAN/PEMBAYARAN/ASET per kantor + mapping
   JU,OB,JCL→GENERAL; JINV→PENJUALAN; PINV→PEMBELIAN; JPAY→PEMBAYARAN;
   FAS,DEPR,DSP→ASET. Backfill GL lama: `UPDATE ... SET journal_code =
   COALESCE(mapping,'GENERAL') WHERE journal_code IS NULL` (di dev DB terverifikasi
   42 baris ke-tag sesuai distribusi kode).
3. **Resolusi jurnal saat posting (`core/posting.py::resolve_journal`):**
   eksplisit dari dokumen (divalidasi ke master aktif → ApiLogicError 400 kalau
   tidak dikenal) > mapping setup_journal_default > GENERAL. `post_pairs()`
   dapat param `journal`; SEMUA jalur tulis GL ikut: doc_crud authorize invoice
   (baca header.journal_code), payments JPAY, assets FAS/DSP (header), DEPR
   lewat mapping, manual journal `POST /journal` (body.journal), reversal
   (warisi jurnal baris asli, fallback mapping), import commit (mapping per
   kode, di-cache), seed_demo.py (dict sama dengan bootstrap).
4. **API:** `register_setup("/setup/journals", ...)` (CRUD+authorize+io generik;
   delete kena guard 'un-authorize dulu' — konsisten master lain) +
   `GET/PUT /setup/journal-defaults` (union kode known∪terpakai∪mapped; PUT bulk,
   kosong=hapus mapping). Laporan: param `journal` di /balance-sheet,
   /balance-sheet/export, /balance-sheet/lines, /profit-loss(+export/lines),
   /reports/trial-balance(+export) — dibenang ke _signed_balances/_window_
   movement/_account_lines/_leg_sums; meta.journal di-blas di subtitle export
   (reports_export._meta) & subjudul halaman.
5. **FE:** komponen bersama `components/journal.tsx` (useJournals + JournalSelect;
   cache 1 fetch, baca cross-module pola gl-accounts, empty = "Semua Jurnal"/
   "Default (mapping)"). Halaman baru Setup>Journals = EntityCrudPage + kartu
   mapping (gate level>=2). Field jurnal: sales & purchase invoices
   (FieldDef `JournalCode` optionsFrom /setup/journals — auto masuk body
   DocPage), payments & journal editor (Select + body.journal), assets form
   (AssetFormState.journal ↔ kolom journal_code via normalisasi di BE update).
   Filter jurnal di 3 halaman laporan (+ exportQuery + GLTable lineQuery/key).
6. **Uji API live (admin, kantor 02040001):** filter balance-sheet PENJUALAN
   10.000.000 + GENERAL 1.672.000.000 = all 1.682.400.000 & balance per jurnal;
   trial-balance PEMBAYARAN D=K=3.100.000; lines 1101 5 baris vs 2 baris
   (GENERAL); export pdf 200 (3102 B) xlsx 200 (5575 B); POST /journal override
   PENJUALAN + default GENERAL + jurnal tak dikenal→400; CRUD jurnal create/
   update/authorize/delete penuh; mapping roundtrip JPAY→GENERAL→PEMBAYARAN ok.
   Data uji dibersihin fisik (4 paket smoke + 1 MJE BANK + setup_journal BANK,
   totals persis kembali 1.682.400.000). tsc bersih; fe rebuilt (halaman 200,
   chunk Baru ada di image); BE hot-reload. NB: di app ini "reverse" =
   replace (baris asli status 2 keluar dari saldo, mirror masuk) — bukan
   netralisasi Odoo; TIDAK diubah di sesi ini.
7. Klik-uji browser user BELUM (halaman Setup>Journals, filter laporan, form
   dokumen).

## ⚠️ Riwayat TITIK RESUME — update 2026-11-22 sesi 26

**LOGIKA BRANCH/CABANG DIHAPUS TOTAL → jurnal + laporan kepisah per company
(permintaan user: "semua logic branch hapus aja, kita mainnya udah pake company,
logic branch pindah ke company, biar journal dan reporting beneran kepisah").**

1. **Temuan inti: GL journal gak punya `id_kantor` sama sekali.** 5 tabel
   jurnal — `master_transaksi, history_aba, history_asset, history_gl,
   history_item` — di-scope HANYA oleh `id_cabang`. Selama sesi 25 "pindah
   company" cuma nutup master/pelaporan; jurnal lama lintas company sebenernya
   ketumpuk di cabang yang sama.
2. **Migrasi idempoten tiap boot — `core/seed.py::_migrate_journal_kantor`**:
   per tabel 5 itu → `ADD COLUMN IF NOT EXISTS id_kantor VARCHAR(8)` →
   backfill (company owner cabang tsb: `min(id_kantor)` dari setup_kantor
   aktif; sisa → `settings.default_id_kantor` via `text()` bound — NB:
   `exec_driver_sql` asyncpg gak nge-rewrite `:name`) → `SET NOT NULL` →
   swap PK jadi **(id_kantor, id_cabang, userid, tanggal_transaksi, reg_no,
   no_package, kode_transaksi)** (guard cek pg_index biar gak swap ulang tiap
   boot). Data lama semua ada di cabang 000001 → ke-backfill ke 02040001,
   NOL re-tag manual.
3. **Bug fan-out `view_all_transaksi` ikut ketutup**: view nge-join
   `setup_gl_master` cuma by `account_no` — kode COA sama beda company bisa
   saling nangkep (journal legs bisa dobel/nempel company lain). Sekarang tiap
   join +`AND sgm.id_kantor = trx.id_kantor`; view DROP+CREATE tiap boot dari
   konstanta `_VIEW_ALL_TRANSAKSI` biar definisi gak bisa drift.
4. **Semua scoping cabang → kantor.** Filter/join `id_cabang == cabang`
   DIHAPUS dari: service.py (list/update/soft-delete/authorize/list-details),
   journal.py (18 filter + 3 insert kirim id_kantor), posting.py (insert mt
   + counter no_register per kantor + void_legs), doc_crud.py, reports.py
   (tiles dashboard + GL), trial_balance.py, cashbook.py, stock.py (lookup
   item/dokumen), payments, recon, assets, inventory, budget, dayoff,
   item_grouping, masters, io.py. `ctx()` TETAP ngembaliin (kantor, cabang)
   tapi cabang **nggak pernah jadi filter** — dia cuma *write-tag* baris lama
   (PK masih nyimpen dia) dan sengaja TETAP dipakai sbg pair-key ledger stok
   (`item_saldo`, `qty_item_by_warehouse`, `item_history`, carry OB) karena
   PK tabel-tabel itu emang begitu; yang penting lookup-nya kantor-only.
5. **Setup/FE**: CRUD cabang yang sesi 25 tempel di bawah tabel Company
   **dihapus total** — halaman Company tinggal list+create+Pindah doang;
   route `/setup/branches` + registrasi BE dihapus (→404); `list_companies`
   gak ngirim hitungan cabang lagi. `meta.company_name` ikut ditambah di
   cashbook & neraca-saldo (sebelumnya cuma neraca/LR/analytic).
6. **Uji curl E2E (2026-11-22)**: bikin 2 company uji (02040002 "Company wow",
   02040003 "PT E2E DUA") + item + Item OB + jurnal manual MJE-00001 di
   dalemnya → GET /journal di 02040002 = **cuma 1 dokumen**; neraca/tb/stok
   02040002 murni miliknya (Kas 5jt, ITEM E2E DUA qty 7); 02040001 gak
   keganggu (tetap 36 jurnal, stok 2 item, tanpa ITEM E2E nyelip); switch ke
   company yang udah dihapus → pesan "company 02040002 not found"; detail
   entry via PK baru OK (JIV-00002). Verifikasi DB: kelima tabel jurnal
   id_kantor NOT NULL + masuk PK, backfill nol NULL. SEMUA artefak uji dihapus
   via SQL (65 baris data + 2 setup_kantor) — DB balik 1 company. `import
   app.main` oke di container, `tsc --noEmit` bersih (sisa artifacts .next
   basi route branches dibersihin), halaman companies 200 / branches 404.

## ⚠️ Riwayat TITIK RESUME — update 2026-11-22 sesi 25

**MULTI-COMPANY ala ODOO + fix nama company di laporan (permintaan user).**

1. **Desain: company = `id_kantor`; company AKTIF = klaim JWT.** Semua query
   service layer sudah di-scope `id_kantor`/`id_cabang` dari token dan
   `insert_row` default-kan `id_kantor` dari token juga — jadi "pindah
   company" = re-issue JWT, NOL perubahan query; semua model otomatis ikut
   company aktif (list, form default, laporan, import/export).
2. **BE `core/company.py` baru**: `company_name` (nama = nama_kantor cabang
   head/id_cabang terkecil), `list_companies` (per id_kantor + jumlah cabang
   + status), `resolve_cabang` (cabang user dipakai kalau ada di company
   tujuan, selain itu head), `create_company` (kode kantor auto = max+1 pad
   8 → 02040002 dst, cabang head 000001, lalu bootstrap SAMA kayak startup
   seed: periode EOM/EOD/EOY + COA default + employee types — counter ref_sys
   sudah self-create per kantor). auth: login & `/auth/me` kini kirim
   `nama_kantor`; `GET /auth/companies` (list utk switcher, login-only);
   `POST /auth/company` = switch (valid company exist → token baru). setup:
   `GET/POST /setup/companies` (create ADMIN-only, modul setup). Bugfix:
   `POST /auth/users` default-kan kantor/cabang = company SI PEMBUAT (bukan
   config default).
3. **Nama company di laporan (dulu hardcode "PT Median Sejahtera"!).**
   `reports_export.COMPANY` DIHAPUS; build_balance_sheet/build_profit_loss/
   build_analytic_report kini isi `meta.company_name` (resolve setup_kantor
   dr token) → PDF header+footer+author, XLSX A1, analytic ikut bener. FE
   `report.tsx` pakai `user.nama_kantor` (localStorage di-refresh dr
   /auth/me di AppLayout). Nama "PT MEDIAN SEJAHTERA edan" hasil rename user
   sekarang muncul di mana-mana.
4. **FE**: header desktop baru (h-14 putih, kanan-atas) + `CompanySwitcher`
   dropdown ala Odoo (juga di top-bar mobile) — `switchCompany()` = POST
   /auth/company → setSession → `window.location.reload()` (flush semua
   halaman). Halaman baru `Setup > Company` (list semua company + create
   dialog + tombol Pindah). Menu sidebar **"Branch / Kantor" DIHAPUS**
   (permintaan user 2026-11-22, ngerasa dobel): CRUD cabang
   (`EntityCrudPage /setup/branches`, config lama dipindah apa adanya) kini
   **embedded di bawah tabel company** di halaman Company — cabang cuma utk
   company AKTIF, route /setup/branches lama dihapus (404). Company (
   id_kantor, buku terpisah) vs Cabang (id_cabang dlm satu company, scoping
   dokumen/jurnal juga by cabang) TETAP beda konsep — yang digabung cuma
   menunya.
5. **Uji curl E2E**: create "PT Company Dua Test" → 02040002; switch → items
   kosong (isolasi oke, cabang resolved 000001); balance-sheet meta
   company_name bener; export xlsx A1 & PDF footer/author = "PT Company Dua
   Test"; user baru di company 2 ke-default 02040002; switch ke kode bogus →
   400 "company 99999999 not found". FE build bersih. SEMUA artefak uji
   (company 02040002 + user ztest_kantor2) DIHAPUS via SQL — DB balik 1
   company. CATATAN: switcher terbuka utk SEMUA user login (belum ada ACL
   per-company di remake_access — kalau perlu "user X cuma company Y", itu
   lapisan berikutnya).

## ⚠️ Riwayat TITIK RESUME — update 2026-11-21 sesi 23

**5 ADJUSTMENT (permintaan user 2026-11-21: jurnal tak bisa dihapus; Neraca/LR
ala buku besar; inquiry akumulasi; service/non-inventory keluar dari gudang;
stok di form item).**

1. **JURNAL TIDAK BISA DIHAPUS, hanya Reverse.** FE `journal/page.tsx`: tombol
   trash (list + EntryDetail) dihapus; masuk subtitle halaman. BE
   `journal_delete` KINI menolak apa pun selain paket `RVL-*` (undo reverse —
   jurnal asli status 2 → 1). Button "Batalkan Reversal" (Undo2) muncul di
   EntryDetail saat entri yang dibuka adalah RVL. Uji: DELETE MJE → 400 dgn
   pesan; reverse MJE-00048 → RVL-00001; DELETE RVL → jurnal balik status 1.
2. **NERACA & LABA RUGI = gaya BUKU BESAR (screenshot user).** Bukan menu baru
   — halaman yang sama di-rombak: `GLTable` baru di `fe/components/report.tsx`
   (kolom Perkiraan|Tanggal|Partner|Mata Uang|Debit|Kredit|Saldo; baris akun
   chevron — akun induk buka anak, akun rincian expand BARIS JURNAL lazy-load;
   saldo jalan merah kalau negatif; baris "Saldo awal sebelum <window>" duluan).
   `AccountTable`/`ReportRow` lama DIHAPUS. Endpoint drill-down baru
   `GET /balance-sheet/lines` & `/profit-loss/lines` (`_account_lines`:
   window 1 Jan–tanggal, opening = saldo sebelum window, partner resolve
   invoice JINV/PINV + JPAY via id_customer_and_vendor, currency "IDR").
   Guard RBAC ikut prefix lama (reports) — access.py gak berubah.
3. **Inquiry AKUMULASI sejak awal periode.** Dua laporan kini satu tanggal
   saja: `as_of` (neraca) / `to` (laba rugi), default today; window otomatis
   1 Januari tahun tanggal tsb. Kolom Debit/Kredit = mutasi window
   (`_window_movement`), Saldo = TETAP kumulatif penuh s/d tanggal (neraca
   tet seimbang — opening OB 31 Des masuk Saldo + baris "Saldo awal").
   compare/prev/total_prev DIHAPUS dari endpoint; FE buang dropdown
   Perbandingan; export PDF/xlsx 4 kolom baru (Debit|Kredit|Saldo),
   `_show_prev`/`_row_prev`/`_shift_year` mati. Plug "Laba Tahun Berjalan"
   tetap (debit/credit null → "-" di file). Pruning baris: saldo ATAU mutasi.
4. **Service & Non-Inventory TIDAK masuk gudang.** `core/stock.py`:
   `NON_STOCK_TYPES={"2","3","4"}` (ref 00015) — `_build_movements` skip item
   tipe itu (NULL/kosong tet stockable, sama kyot demo/legacy), `rebuild_stock`
   skip OB row-nya. Ini fix error "stok tidak cukup" waktu jual jasa (DO
   authorize). Uji: DO 1 baris service (00005, tipe 3) + 1 inventory →
   authorize OK, "Mutasi stok dicatat: 1 baris", qty_item_by_warehouse cuma
   baris item inventory.
5. **Form Item: Stok Awal + show stock ala Odoo.** `register_master` hook baru
   `after_create(session,user,values,body)`; item: key `StokAwal` (create only,
   PUT diabaikan) → apply_movements D + insert item_opening_balance (status_trx
   NOT NULL! isi status_trx/otorisasi=1; ORDER: movement DULU baru OB row,
   kalau tidak `_carry()` seed dobel — ketahuan pas uji: end_balance 90 vs
   current 40, udah dibenerin + rebuild). StokAwal item non-stok → 400.
   `list_cols` item +current_qty/current_price/current_total; FE: kolom Stok
   di grid, FieldDef baru `showIf:{field,in}` (crud.tsx), field StokSaatIni
   (readOnly, dataKey current_qty) + StokAwal muncul saat Tipe=Inventory Part;
   section "Stok Sekarang" di halaman detail item.
   ⚠ DB dev sekarang isinya 3 item doang (bukan demo penuh) — recalc_stock
   di-run ulang saat bersih-bersih data uji: openings=0 documents=5,
   warning item 00001 CENTRE -3 (dok consume tanpa OB, gap lama — bukan
   kerusakan sesi ini).

BONUS (keluhan user pasca-deploy): panel kalender `DatePicker` (ui.tsx) selalu
`left-0 top-full` + ngikut lebar field → kepotong di ujung kanan layar. Kini
ukur rect trigger saat buka: flip ke `right-0` kalau overflow kanan, buka ke
ATAS (`bottom-full`) kalau overflow bawah; panel `w-max` (lebar konten, TIDAK
lagi dipaksa selebar field/label), sel tanggal w-9→w-10. tsc bersih, fe image
di-rebuild & up -d.

curl E2E: balance-sheet/lines 1103 (opening 647M + 4 baris → balance row akun
exak), PL akumulasi 1 Jan–today, export xlsx 4 kolom kebaca openpyxl + pdf
%PDF, dashboard 200, tsc bersih, `docker compose build fe` sukses (FE perlu
rebuild image — container fe lama masih jalan sebelum rebuild; BE hot-reload).
Klik-uji browser user BELUM (neraca expand, form item StokAwal).

## ⚠️ TITIK RESUME — update 2026-11-21 sesi 24 (lanjutan sesi 23)

**Edit inline di halaman record master + Stok Saat Ini editable (keluhan user).**

1. **Edit di slug page, bukan wizard list.** Pencil di EntityCrudPage dgn
   `detailBase` kini LINK ke `{slug}?edit=1` (crud.tsx; deep-link `?edit=<id>`
   di list DIHAPUS). RecordDetail dpt prop `formFields`+`table`: tombol Edit
   tuker sections → FormRenderer inline, PUT lalu reload; level RBAC >=2.
   Definisian form di-share via `app/(app)/{items,customers,vendors}/fields.ts`
   (satu sumber utk dialog Tambah & edit inline). Item/Customer/Vendor ikut
   semua (share komponen). Entity tanpa slug page tetap dialog.
2. **Stok Saat Ini bisa diedit di form Item** (permintaan user; sesi 23 bikin-nya
   readOnly): FieldDef baru `editOnly` (hilang di dialog create), StokSaatIni
   editable hanya di edit. BE: `register_master` hook baru `after_update`;
   item: kalau StokSaatIni != ledger → SELALU dokumen `item_adjustment`
   auto-terotorisasi (tipe 1/2, wh = Warehouse default form, '' = CENTRE,
   gl_account 1104, deskripsi "Penyesuaian stok otomatis...") lalu
   `post_document` — current_qty TIDAK pernah ditulis langsung; gerbang
   stok-minus, day rows, dan replay rebuild_stock konsisten. Service/Non-
   Inventory → 400. curl E2E: 2→5 (adj 00006 tipe 1), 5→2 (00007 tipe 2),
   5→-3 DITOLAK "saldo global 5.00, keluar 8.0" (rollback utuh), item jasa
   00006 → 400, PUT tanpa field = no-op. tsc bersih; fe image di-rebuild+up -d;
   BE hot-reload. Adjustment 00006/00007 = artefak uji (un-authorize = reverse
   bersih kalau mau dibuang).

## ⚠️ Riwayat TITIK RESUME — update 2026-11-18 sesi 22

**ANALYTIC ACCOUNT PROCUREMENT (permintaan user: "pingin nambahin analytic
account di sistem procure", pilih desain Opsi B + report aktual&commitment,
"gas exec di branch staging").**
Fitur BARU remake (bukan legacy). Kolom `id_department`/`id_project` legacy di
baris procurement SENGAJA gak dipakai/diubah — dimensi analytic baru:

- Skema: tabel master `analytic_account` (kantor-scoped persis setup_department;
  ada di `db/pg/schema.sql` DAN di-bootstrap idempoten di `core/seed.py` —
  DB volume lama otomatis ALTER saat BE start, terverifikasi: psql manual gw
  malah "already exists" karena bootstrap keburu jalan). Kolom
  `id_analytic_account varchar(5)` di 4 tabel baris: purchase_order_item_details,
  purchase_order_other_fees, transaction_invoice_item_details,
  transaction_invoice_other_fees (tabel invoice shared sales+purchase → sales
  bisa ikut nanti, sekali ALTER). ALTER manual DB dev udah jalan.
- BE: `register_setup("/setup/analytic-accounts", ...)` (crud+authorize ala
  departments; AllAktif nolak row belum terotorisasi — master hrs di-Otorisasi
  dulu biar muncul di picker). `_decorate_details` +nama_analytic_account
  (juga utk baris other-fees — fees_list kini dekorasi). PRICE_JOIN_COLS
  +id_analytic_account → baris RI kebawa `po_id_analytic_account`.
  POST/PUT detail & other-fees generik map_payload: key `IDAnalyticAccount`
  aman via heuristik camel (tanpa exception params/keymap).
- Laporan TANPA jurnal analytic: baca baris dokumen terotorisasi (status_otorisasi
  =1 & status_data=1, tanggal dlm rentang) → un-authorize otomatis void.
  `GET /reports/analytic?from=&to=` (default 1 Jan–today) + `/export?format=pdf|xlsx`
  (renderer baru di reports_export: `_analytic_xlsx`/`_analytic_pdf`).
  COMMITMENT = PO (item total_price + fee price), AKTUAL = PI transaction_type=2
  (item + fee); untagged → bucket "(belum di-tag)"; bersih PPN; **purchase_return
  belum mengurangi aktual (v1)**. RBAC: master=modul setup, laporan=reports
  (FIRST_SEGMENT udah cover, gak ada perubahan access.py).
- FE: halaman `/setup/analytic` (EntityCrudPage), sidebar Setup+Laporan,
  kolom/picker analytic di detail & other-fees layar PO dan Purchase Invoice
  (prop DocPage baru `feeAnalytic{path,valueKey,labelKey}` — form & grid fee),
  lineAlias invoice `IDAnalyticAccount:["po_id_analytic_account"]` (invoice dr
  RI/PO otomatis bawa tag PO), halaman `/reports/analytic` (tabel 4 kolom +
  TOTAL + PDF/Excel via ReportSheet). tsc bersih; fe image ke-rebuild; 200 semua.

BUG SAAT UJI (fixed, PENTING): `Table.join(t, c1, c2, c3)` multi-arg di
SQLAlchemy 2.0.36 **diam-diam cuma pakai on-clause pertama** kalau clause
pertama perbandingan kolom-vs-konstanta → baris fee ke-fan-out ke semua header
yang cocok, semua SUM dobel 2x. Repro minimal live, fix: `and_(...)` (komentar
di reports.py). Juga: `await get_table(x).c` = precedence salah (harus
`(await get_table(x)).c`), dan GROUP BY coalesce(col, '') bikin GroupingError
(group by raw column, folding NULL di python).

curl E2E (DB dev, semua dokumen uji DIHAPUS + jurnal PINV-nya, analytic master
dikosongkan): 3 master (2 otorisasi, 1 tidak → filter AllAktif bener), PO + 2
baris + fee (dekorasi nama ok, authorize), PI + baris + fee authorize (jurnal
PINV nyalah), report angka exak (commitment 50k / aktual 50k / bucket untagged
bener), export xlsx+pdf valid, baris RI kebawa po_id_analytic_account.
Klik-uji browser user BELUM (form PO/PI + halaman Setup>Analytic + report).

BELUM / sengaja di luar scope v1: tag analytic di quotation & layar sales
(tabel invoice-nya udah siap), purchase_return ngurangin aktual, split % 1 baris
ke beberapa akun (Opsi C, ditunda user), report department/project legacy.

## ⚠️ Riwayat TITIK RESUME — update 2026-11-16 sesi 20

**MUTASI STOK (permintaan user: "ada request buat bikinin mutasi stock fitur
yg blm di inventory, coba kerjain").**
Port SP legacy `transaksi_inventory_update` + helper-nya (`item_saldo_create`,
`qty_item_by_warehouse_create`, `recalculate_item_saldo` /
`recalculate_qty_item_by_warehouse`) ke service layer BARU:
`be/app/core/stock.py`. Routing setup_transaksi modul-007 legacy (yang emang
ga diport) diganti arah per TIPE dokumen: receive_item=MASUK (valuasi
base_price, moving-average di-reblend), sales_return=MASUK (item_cost),
delivery_order & purchase_return=KELUAR (valuasi current_price rata-rata
berjalan), item_transfer=KELUAR dari warehouse_from + MASUK ke warehouse_to
(nilai current_price kedua sisi; same-warehouse di-skip), item_adjustment:
tipe 1=Penambahan masuk, tipe 2=Pengurangan keluar (nilai current_price).
Hook di authorize endpoint `doc_crud.py`: authorize MENULIS mutasi + gerbang
stok tak boleh minus (global item.current_qty DAN saldo live harian gudang
start+dr−cr), un-authorize MEMBATALKAN persis simetris (DITOLAK kalau stok
udah terlanjur kepakai — legacy membiarkan drift negatif, remake menolak),
idempoten (hanya jalan pas flag otorisasi beneran berubah). Yang ditulis:
`item.current_qty/current_total/current_price` + day row `item_saldo`
(account_no_actual = cabang+item) + day row `qty_item_by_warehouse` +
`item_history` (key_param RI/PR/DO/SR/TRF/ADJ, dan 'OB' utk opening).
Day row hanya untuk hari yang bermutasi (legacy pra-create 31 baris nol);
recalc saldo jalan dari tanggal posting s/d baris TERAKHIR pair lintas bulan
(legacy cuma sampai akhir bulan lalu membekukan bulan berikutnya). Guard:
kode gudang wajib ada di setup_warehouse ('' = CENTRE boleh).

MIGRASI/REPAIR: `docker compose exec -T be python -m app.scripts.recalc_stock`
[=kantor/cabang] — wipe + rebuild total ledger dari item_opening_balance +
semua dokumen terotorisasi (validate OFF, saldo negatif akhir dilaporkan).
SUDAH dijalankan di DB dev sesi ini: dokumen lama pra-fitur (DO warehouse
kosong, barang ga pernah diterima) kini jujur tampil negatif — item 00001
CENTRE −3, item 00002 +2; un-authorize DO lama tsb aman (cuma ngembaliin
stok), user bisa isi warehouse bener lalu authorize ulang. seed_demo kini
memanggil rebuild_stock di akhir (demo sengaja over-sell → warning negatif
expected). `GET /inventory/stock` jadi ledger-first (end_balance row terakhir
per item+gudang, kolom `qty`), fallback item_opening_balance utk item tanpa
mutasi; row didekorasi nama_item/item_unit/warehouse_name ('' → CENTRE).
FE BARU: halaman `/inventory/stock` ("Stok Sekarang" + item sidebar Inventory)
— tabel saldo per item+gudang; klik baris → Dialog kartu mutasi (saldo
awal/masuk/keluar/akhir per hari + HPP rata-rata + nilai persediaan) dari
endpoint BARU `GET /inventory/stock/ledger?id_item&id_warehouse`. fe image
di-rebuild (tsc bersih); /inventory/stock & /inventory/orders = 200, tapi
layout (app) gate auth di client → konten cuma muncul di browser: klik-uji
user BELUM.

BUG IKUTAN (laporan user, form Item Transfer error "field 'warehouse_from'
is required"): header item_transfer belum punya entri DOC_EXCEPTIONS di
`core/params.py` — FE key IDWarehouseFrom/IDWarehouseTo nebak-heuristic jadi
id_warehouse_from (bukan kolom) → ilang → required. Kini dipetakan ke
warehouse_from/warehouse_to (keymap FE gak perlu berubah: FieldDef transfer
sudah declare dataKey + prefill via full[dataKey]). Verified curl dgn body
persis payload FE: create sukses, header round-trip, tes dihapus. BE hot
reload, FE gak di-rebuild buat fix ini. (Form transfer FE rupanya BELUM PERNAH
bisa save sebelum sesi ini — bug laten porting.)

ITEM TRANSFER ← ITEM ORDER (permintaan user: "harusnya otomatis ngisi line nya
sesuai referensi + auto isi field berkaitan"): page transfer kini opt-in
`chainSource={{refField IDItemOrder, apiPath /inventory/orders, linkCol
id_item_order}}` — line item_order_details (qty+unit) disalin otomatis begitu
header dibuat dgn referensi (mesanisme lama SO→DO/PO→RI, HANYA saat create —
transfer lama yg detailnya kosong ga terisi, recreate). Snapshot NOT NULL
`current_quantity` yg ga ada di sumber: DocSpec BARU `detail_defaults`
(default dict, diterapkan di details_add; transfer & adjustment = 0). Autofill
interaktif: prop DocPage BARU `detailPickFill(fieldKey, picked, ctx{detail
values+header values}) -> patch` — dipanggil dr setDetailAuto saat field
optionsFrom berubah; transfer: IDItem -> Unit (item master) + CurrentQuantity
(stok di gudang ASAL via /inventory/stock), adjustment: IDItem ->
CurrentQuantity (stok gudang header). Gagal fetch = diam, manual tetap jalan.
fe rebuild; curl: detail transfer/adjustment tanpa current_quantity kini
 kebentuk (snapshot 0), halaman2 200. Klik-uji browser user belum.

curl E2E (DB dev): RI +10 @5000 (price blend, ledger gudang+saldo+history ok)
→ DO 15 DITOLAK "stok ... tidak cukup: saldo global 10" → edit 4 → SUKSES
(sisa 6) → authorize 2x ga dobel → un-authorize DO & RI balikin persis,
history terhapus; adjustment +5 ok, −100 DITOLAK; gudang 'GHOST1' DITOLAK;
transfer WH001→WH002 nulis 2 ledger + item_saldo ikut, un-authorize balikin
dua gudang; semua dokumen uji dihapus, ledger balik dr=cr saldo 0.
Residu ditinggal di DB dev (disengaja): gudang WH001+WH002 (dibikin utk tes;
WH002 belum kepake).

BELUM / sengaja di luar scope: jurnal GL uang utk dokumen inventory (tetap
cuma invoice JINV/PINV), material_in_used (tabel ada, UI/router remake ga ada
→ ga diport), SN/batch, validasi per-tanggal-efek (cek saldo SEKARANG, sama
kayak legacy).

## ⚠️ Riwayat TITIK RESUME — update 2026-11-14 sesi 19

**FIX GL ACCOUNT: edit "data not found" + import/export COA bolak-balik (laporan user:**
"ga bisa edit account nya… malah data not found"; "export tuh munculin id biar bisa update";
"kolom 'reg_no' tidak boleh diimpor…" saat upload file export). Semua direpro via curl ke API
sebelum & sesudah fix (akun uji 9999→9998→9997, soft-deleted lagi, DB bersih).**

Akar masalah: PK `setup_gl_master` = (id_kantor, reg_no, account_no) tapi update/lookup
berbasis `account_no` doang. Ganti No. Akun di form → PUT nyari nomor BARU → "data not
found" (kalau nomor baru sudah ada: DIAM-DIAM ngubah baris milik akun lain — bahaya).
Import: Export ngeluarin kolom list (termasuk reg_no/account_no_flag/status_aktif/
status_otorisasi) tapi preview menolak kolom2 NO_IMPORT tsb → file export sendiri ga bisa
diupload balik; match akun cuma via account_no → baris ekspor yang ganti nomor jadi INSERT
dobel.

Yang diubah:
- `service.py update_row`: param `ident_col` (kolom penentu baris; default id_col = perilaku
  lama persis). Kolom identitas selalu di-strip dari SET; id_col jadi kolom SET biasa kalau
  identitasnya beda → rename `account_no` jadi mungkin.
- `setup.py upd` jalur COA: locate baris via `RegNumber`→reg_no (int! bind varchar bikin
  UndefinedFunctionError asyncpg — sempat kena, sudah di-cast), guard bentrok "No. Akun X
  sudah dipakai akun lain", mirror `account_no_flag` (pre_create), No. Akun kosong ditolak.
  Tanpa RegNumber (build FE lama) → fallback semantik lama.
- `params.py` EXCEPTIONS gl: `RegNumber → reg_no` (sebelumnya key FE ini DI-HILANGKAN
  heuristic camel — RegNumber jadi "reg_number" unknown).
- `io.py` COA: `reg_no` ikut template/importable (identity-only, tak pernah ditulis);
  preview match by reg_no klo ada (reg_no tak dikenal = error dengan petunjuk, bukan
  insert diam-diam), guard bentrok No. Akun per baris, duplikat reg_no dlm file; kolom
  sistem dari Export DIABAIKAN + dilaporkan sbg `ignored_columns` (bukan error baris lagi);
  commit COA update by ident_col=reg_no + mirror flag; `_required_cols`: reg_no COA ga ikut
  NOT NULL-auto (service yang ngasign).
- FE: `io.tsx` tampilkan "Kolom sistem dari file tidak diimpor: …"; label form GL
  "No. Register (identitas baris)" + komentar kontrak. FE di-rebuild `docker compose
  build fe && up -d fe`.

Alur user yang sekarang jalan: edit form ganti No. Akun → ke baris itu sendiri; Export →
edit Excel (ganti nama/No. Akun/baris baru reg_no kosong) → upload → Validasi (0 error,
kolom sistem diabaikan) → Import = update beneran. Sisa: klik-uji browser user sendiri;
gl_value CHECK legacy `=1` masih ada di schema (select GLValue ref 00005 != 1 bakal
IntegrityError — belum disentuh, di luar laporan).

## ⚠️ Riwayat TITIK RESUME — update 2026-11-14 sesi 18

**KONSUMEN BUDGET DEPARTMENT (permintaan user: "lanjut lanjutan dari budget department").**
Investigasi dulu: di remake `department_budget` TIDAK punya konsumen sama sekali (hanya
`budget.py` yang membacanya; dashboard/laporan/Item Order tidak menyentuh). Konsumen legacy
cuma 2 — laporan realisasi budget TIDAK ADA di legacy (bagian Intern Reports yang tak diport):

- **Gerbang closing** (`trial_balance.py`, port `closing_verification(_unauthorize)`):
  `POST /reports/closing/post` DITOLAK selama ada baris `department_budget` /
  `department_opening_balance` status_data=1 & status_otorisasi=0. Hitung per **id_kantor
  TANPA cabang** — persis SP legacy (kompak, dikomentarin). Cek modul lain dalam SP legacy
  (purchase return dll.) bukan jalur posting remake → tidak diport. `GET /reports/closing/
  preview` kini membuka `guard.closing_gate` `{label: n}` (kosong = aman); FE wizard TB:
  banner merah per label + tombol "Tutup Buku" disabled + title tooltip.
  curl E2E (dev DB): bikin baris DP999 via API (create menghidupkan kembali baris soft-deleted
  user — "Baris lama dihidupkan kembali", nominal ketimpa 1) → preview gate {'Budget
  Department':1} → post 2026 → 400 pesan gate → authorize DP999 2026 → gate {} → post 2025
  TERNYATA PUNYA P&L 1,247 M (demo 2025! asumsi "tahun kosong" salah) → JCL-2025 ke-post
  — LANGSUNG di-unpost (4 kaki status_transaksi=0, diverifikasi nol JCL aktif, buku bersih)
  → un-authorize DP999 + SQL kembalikan baris 4101/2026-11 ke kondisi user (soft-deleted,
  9 jt). Tabel budget akhir identik dgn tinggalan user (3 baris soft-deleted).
- **Panel budget Item Order** (port `DisplayDepartmentItem` legacy — info saja, tanpa blokir):
  `doc.tsx` dapat hook generik `detailExtra(detailValues, headerValues) => ReactNode`,
  dirender di bawah kartu Detail pada record view. Halaman orders menginstal
  `DepartmentBudgetPanel`: GET `/setup/budget?id_department&year&month&page_size=100`
  (tahun/bulan dr `ItemOrderDate` form header, fallback bulan berjalan) → mini-table
  Akun GL/Nama/Nominal/status + total. Dept form baris kosong ATAU fetch gagal (403 user
  inventory tanpa read setup) → panel tersembunyi. Header panel ditulis "(info; tidak
  memblokir pesanan)" — sama seperti legacy yg ga pernah validasi over-budget.
- **Laporan realisasi budget (budget vs actual) BELUM dibuat** — fitur BARU (bukan parity):
  realisasi harus dihitung dari `*_item_details.id_department` (kaki `master_transaksi`
  tidak punya department) + mapping akun GL item. Nunggu perintah user.

FE di-rebuild + `up -d` (tsc bersih via Next build); klik-uji browser utk banner gate &
panel orders BELUM. Halaman /inventory/orders, /reports/trial-balance, /setup/budget = 200.
Budget/OB/day-off/trx-type/sysconfig/grouping/aset batch tetap status "agent BELUM LAPOR"
di checkpoint sesi 16 — tapi budget page sudah dipegang user di browser (3 baris uji DP999
di-hapus user via "Hapus Semua Setahun" — soft-delete, benar).

## ⚠️ Riwayat TITIK RESUME — update 2026-11-14 sesi 16

**MEGA-BATCH PARITY (permintaan user: "kerjain yg belum digarap semua") — 8 modul + polish.**
Router baru sudah di-stub & di-include di main.py sejak awal (`budget, item_grouping, dayoff,
trx_type, sysconfig`); EXCEPTIONS params.py utk setup_transaksi + system_config sudah dimasukkan;
sidebar 6 entri baru sudah dipasang (Budget Dept, OB Dept, Hari Libur, Tipe Transaksi, Parameter
Sistem di Setup; Item Grouping di Inventory).

SELESAI & TERUJI curl E2E (data uji dibersihkan fisik):
- **Reverse jurnal** (`journal.py` POST /journal/{paket}/reverse + FE): port `transaksi_reverse_create`
  + `master_transaksi_cancel` — entri cermin paket **RVL-nnnnn** (counter ref_sys RVLN; debit/kredit
  TERTUKAR, bukan nominal negatif seperti legacy — efek di laporan sama, T-account tetap positif),
  kaki asli → **status_transaksi=2** + no_package_reverse dua arah. GUARD: hanya manual JU/OB/
  MJE-/OB-; paket hasil-reversal tidak bisa di-reverse lagi; RVL-* TIDAK bisa di-reverse tapi bisa
  DIHAPUS via DELETE /journal → **original bangkit status 1** (undo path). Deviasi: tanpa gate
  periode (konsisten dgn filosofi modul jurnal yg gate-free; legacy gated FOM..EOM). FE: tombol
  RotateCcw per baris + di modal entri, banner "reversal dari / dibalik oleh", notice hijau.
- **Edit/hapus SATU baris detail** dokumen (doc_crud: PUT+DELETE `{path}/{id}/details/{id_item}` —
  semua tabel *_item_details ber-PK id_item; recalc header + consumed-mark + po_received_sync DELTA)
  — dulu cuma "Kosongkan semua". FE doc.tsx: ikon Pencil/Trash per baris + form baris jadi mode
  edit (IDItem read-only). Terverifikasi: PUT qty→recalc subtotal, DELETE baris→recalc, baris
  hantu→400 id, dokumen terotorisasi→400.
- **Other-fees UI** (doc.tsx prop `otherFees`, panel "Biaya Lain" + add/picker akun GL leaf + hapus
  semua) dipasang di 4 halaman: sales/orders, purchase/orders, sales/invoices, purchase/invoices.
  BE fees_add kini auto-isi gl_account_name dr setup_gl_master. Recalc subtotal ikut other-fees.
  Terverifikasi: fee 15rb → subtotal 115k; clear → 100k.
- **NormalBalance GL** (bug §5): select static D/C (bukan ref 00006 1/2) — prefill Edit Akun GL kini
  terisi; DB memang simpan "D"/"C".
- **RBAC pass-2 gate tombol halaman kustom**: Jurnal Umum (Buat/Saldo Awal/Import/Hapus/Reverse ≥
  write), Pembayaran (Tambah/Edit/Hapus ≥ write; Otorisasi/Unauthorize ≥ authorize), Trial-Balance
  wizard (Tutup Buku/Unpost ≥ authorize + teks penjelasan). Recon & Cashbook read-only → tak ada
  yg digate. (crud.tsx/doc.tsx memang sudah sejak sesi 11.)
- **Chatter dokumen terkait** customer/vendor: BE GET /customers|vendors/{id}/documents
  (masters.py `_PARTNER_DOCS` — 5 tabel per sisi, invoice via transaction_type 1/2, limit 10/tabel
  25 total, sort tanggal desc; item sengaja TANPA chatter — dikomentarin). FE record_detail:
  seksi "Dokumen Terkait" + tombol **Edit deep-link** `?edit=ID` → EntityCrudPage auto-buka dialog
  edit (effect baru di crud.tsx, hormati effUpdate).
- **Day-Off** (agent; `dayoff.py`): GET+filter from/to, POST manual (kode auto YYYYMMDD),
  POST generate = persis `setup_day_off_create` (TanggalAkhir diisi → semua tanggal dlm rentang;
  kosong → s/d 31 Des TahunLibur hanya hari flag=1; skip existing), PUT rekey, DELETE fisik,
  authorize per kode + POST /all/authorize?year= (kemudahan). FE /setup/day-offs + dialog Generate
  (checkbox Senin..Minggu). Deviasi: update_next_working_day TIDAK diport (nol pembaca di remake).
- **Tipe Transaksi** (agent; `trx_type.py`, KANTOR-scoped, murni referensi — posting remake tidak
  membacanya, dikomentarin): kode auto ModulDebit+ModulCredit+NNN (guard >999), PUT ganti pair →
  rekey kode + reset otorisasi (persis SP), guard terpakai-jurnal (pakai master_transaksi, BUKAN
  history_gl legacy; logika guard delete legacy yg terbalik ikut dikoreksi + dikomentarin),
  io register kantor-scope import OFF. keymap.ts +entri setup_transaksi (mirror params.py).
- **Fix lintas-modul (gue):** guard `status_data` kini kondisional di `setup._list` +
  `service.list_rows` — tabel legacy tanpa kolom itu (setup_day_off) bikin io export 500; setelah
  fix → 200 xlsx valid.

STATUS AGENT SAAT CHECKPOINT (jalan, file mereka sendiri — JANGAN disentuh sampai laporan masuk):
- agent budget (`routers/budget.py` + fe /setup/budget + /setup/dept-openings) — BELUM LAPOR
- agent item grouping (`routers/item_grouping.py` + fe /inventory/groupings) — BE sudah masuk &
  jalan; FE-nya tidak pernah jadi (link sidebar 404). fe /inventory/groupings ditulis manual di
  sesi 2026-11-14 (grid master + dialog hybrid kode + akun GL resolve BE + dialog detail item;
  guard otorisasi ditampilkan read-only), tsc bersih, fe image di-rebuild.
- agent parameter sistem (`routers/sysconfig.py` + fe /setup/config; CRUD penuh system_config,
  deviasi: legacy cuma bisa edit row existing & kosong selamanya) — BELUM LAPOR
- agent batch aset (edit `routers/assets.py` + fe /assets: import xlsx/csv guard pola jurnal,
  export, bulk authorize "assets/bulk/authorize" TANPA auto-depresiasi — deviasi safety) — BELUM
  LAPOR. Setelah E selesai: gate tombol Import/OtorisasiMasaLalunya di assets page via
  useModuleLevel("/assets") + rebuild fe image.
JUGA MASIH BELUM: klik-uji browser (post-rebuild), PROGRESS centang utk yg agent-nya belum lapor.
NB: token /tmp habis tiap hari; vendor & rantai purchase demo SUDAH kosong di DB (dibersihkan
sesi 15) — chatter vendor kosong itu benar, bukan bug.

_(riwayat sesi 11 ke bawah tetap di bawah — cari "sesi 11" dst)_

## ⚠️ Riwayat TITIK RESUME — update 2026-11-11 sesi 11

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
**Chain-copy baris invoice dari SO/DO jalan lagi (sesi 17, 2026-11-14, keluhan user):**
- Gejala user: bikin sales invoice, reference (SO/DO) sudah diisi, tab Detail kosong —
  "0 baris" tanpa pesan apa-apa. Purchase invoice ← Receive Item kena bug yang sama.
- Akar masalah (bukan di FE copy-nya, tapi di data sumber): `delivery_order_item_details`
  sama sekali TIDAK punya kolom harga (hanya qty/warehouse), `receive_item_item_details`
  cuma `base_price`. chain-copy sesi 14 mapping dari kolom sumber → body POST tanpa
  `Price` → BE nolak `NotNullViolation` di `transaction_invoice_item_details.price`,
  dan FE `catch {}` per baris bikin kegagalan hilang tanpa jejak. Jadi invoice dari DO
  memang tidak pernah bisa bawa baris.
- BE `DocSpec.price_from_source(src_details, ref_col, prefix, fb_table, fb_price_col)`
  + `_attach_source_prices()` di `_details_all` = port join
  `delivery_order_item_details_display` / `receive_item_item_details_display` versi legacy:
  baris DO/RI didekorasi kolom baris SO/PO untuk item yg sama
  (`so_price, so_unit, so_vat, so_tax_code, so_tax_rate, so_total_price,
  so_discount_percent, so_discount_decimal` / `po_*`) + harga default master item
  (`so_default_price` dr `item_sales.default_selling_price` / `po_default_price` dr
  `item_purchase.purchase_price`). Dipasang di DO (sales.py) & RI (purchase.py).
  Nama kolom sengaja tanpa nama legacy `so_sales_price`/`po_purchase_price` — kontrak API
  baru, kolom DB tetap legacy.
- FE `ChainSource.lineAlias{fieldDefKey -> kolom sumber tambahan}` (dicoba SEBELUM guess
  nama kolom): invoice sales pakai `so_*`, purchase invoice pakai `po_*` → Price/Discount/
  TaxRate/TaxCode/Unit ketarik dari SO/PO walau sumbernya DO/RI. `copyDetailsFrom` kini:
  (a) kalau baris punya `Price` tapi `TotalPrice` kosong → derive pakai `applyLineMath`
  (rumus sama dgn editor baris), (b) baris tanpa harga tidak dikirim + alasan eksplisit
  ("item X: harga kosong di DO 00003 dan di master item"), (c) `reason` error pertama
  ikut ditampilkan di notice create & tombol "Salin baris dari sumber" (dulu ditelan).
- Verifikasi (port FE->API 1:1 via skrip, BUKAN klik browser): DO 00003→invoice
  1/1 baris, price 5jt dr SO 00005, header subtotal/grand 5jt OTOMATIS; DO 00002→1/1,
  price 1jt disc 10% → total 900rb, tax_rate 15 → PPN 135rb, grand 1.035.000 (sama persis
  angka SO 00004); SO 00003 (tanpa DO) → 1/1; RI baru → detail muncul `po_price 250rb,
  po_tax_rate 11, po_discount_percent 10`. tsc bersih, fe image rebuilt, chunk
  `sales/invoices/page-*.js` + shared chunk 3405 mengandung kode baru (grep bundle).
- Data uji dihapus fisik (invoice 00003-00007 + detailnya, baris SO 00003, PO 00001 +
  RI 00001) + ref_sys dipadatkan (TRINV→2, PRORD/RITEM→0); backfill start BE melepas
  mark basi (SO 00003 & DO 00002/00003 kembali 1). TIDAK ada jurnal tersisa (semua uji
  belum diotorisasi).
- GAP TERBUKA yang ketemu sambil cek (belum diperbaiki): field **"Taxable" di form detail
  6 halaman dokumen tidak pernah masuk ke DB** — kolom flag-nya `vat`, FE kirim key
  "Taxable" → `map_payload` buang key tak dikenal (lihat `map_payload` docstring:
  unknown keys dropped, tolerant ala SP legacy). PPN tetap benar krn TaxRate/TotalVat
  jalan; cuma flag per-baris hilang. Kandidat: DOC_EXCEPTIONS
  `{"Taxable": "vat"}` per tabel *_item_details + alias `Taxable:["vat","so_vat"]` di copy.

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
- **BUG FIX pembayaran (laporan user via screenshot dialog "Tambah Pembayaran"):**
  simpan pembayaran ke invoice selalu gagal "baris 1: invoice tidak boleh berupa
  pembayaran ini sendiri". Akar: guard `inv_id == pid` di `_clean_lines` payments.py
  — id invoice & id payment beda namespace tapi sama format zero-pad 5 digit, payment
  PERTAMA (PAYMT counter → "00001") nabrak invoice "00001". Guard dihapus (lookup
  di bawahnya sudah pin baris ke tabel transaction_invoice → guard cuma source
  false-positive). NB relevan: header total dokumen TIDAK dihitung BE (legacy FE yang
  hitung — SP details_create legacy pun cuma INSERT); DocPage bikin header dulu baru
  add rows → subtotal/grand_total NULL kalau user tidak isi manual (invoice 000001
  user: line 100rb tapi header kosong → recon/statement & posting JINV "tanpa nilai").
  Kandidat fix lanjutan: recalc header dari detail di details_add/clear
  (formula seed_demo: subtotal=Σ total_price, vat=Σ total_vat, grand=subtotal+vat,
  total_cost=Σ item_cost) — BELUM dikerjakan.
- Verifikasi fix pembayaran E2E lalu BALIKIN DB: create pay 00001 (tt=1, TUNAI 1101,
  line inv 00001 @100rb) → authorize → JPAY PAY-00001 (D 1101 / C 1103 100rb),
  invoice total_paid=100rb, recon outstanding 0/bucket current, statement debit+credit
  saldo 0 → un-authorize (kaki void, total_paid turun) → DELETE (soft status_data=0,
  alloc rows fisik kosong, JPAY status_transaksi=0). Konfirmasi recon flow = payment
  DIALOASIKAN saat input (bukan upload statement bank; fitur itu belum ada).

**Auto-compute total + chain-copy dokumen (sesi 14, 2026-11-12, keluhan user):**
- Dua gap flow: (a) pilih reference quotation/SO/DO/invoice NGGAK narik baris
  sumber (legacy ASP.NET nge-fetch details sumber ke grid), (b) total header
  (subtotal/vat/grand) dan total per baris harus diisi manual — SP legacy cuma
  insert baris, TOTAL DIHITUNG FE ASP.NET (CalculateItemDetails* /
  CalculateFinal*), yang tidak ikut diport.
- BE `doc_crud._recalc_totals` (formula persis legacy): subtotal = Σ
  detail.total_price + Σ other_fees.price; total_vat = Σ detail.total_vat;
  grand = subtotal − disc header (%×subtotal lebih diprioritaskan thd nominal,
  include_ppn=1 → vat TIDAK ditambah) clamp ≥0; total_cost = Σ item_cost.
  Dipanggil SETELAH detail add/clear + other-fees add/clear + header PUT
  (PUT pakai require_lines=True biar draft header-only nggak nol-total).
  Guard kolom per tabel (DO/receive-item/inventory docs tanpa kolom money →
  skip). JINV/PINV posting + recon + dashboard otomatis dapat angka bener.
- FE: FieldDef `auto` (read-only + hint "otomatis") dipasang di semua field
  money header/detail 8 halaman dokumen. DocPage `applyLineMath` live di
  editor baris: gross=qty×price, disc_dec=%×gross, total=−disc, vat=rate%×total
  (hanya jalan setelah user menyentuh qty/price/disc). `reloadAutoHeader`
  nge-refresh kolom money header dari server setelah add/clear detail & PUT.
- FE chain copy: prop `chainSource{refField,(typeField+typeMap|apiPath),linkCol}`
  — createHeader auto-fetch GET {src}/{ref}/details terus re-POST per baris
  (mapSourceLine: dataKey→fieldCol→lowercase + varian lepas id_ prefix; linkCol
  inject kolom relasi: SO←id_sales_quotation, DO←id_sales_order, RI←
  id_purchase_order; PO/return/invoice detail legacy TIDAK punya kolom relasi).
  Invoice pake typeMap SO/DO (sales) & PO/RI (purchase), return ← invoice.
  Tombol "Salin baris dari sumber" utk dokumen existing (best-effort, gagal
  ≠ gagal create). NB: PO quotation detail TIDAK punya link quotation (skema).
- Verifikasi curl: quotation + 1 baris (2×50rb, disc10%, PPN11) → header
  99.000/10.890/109.890 OTOMATIS; chain copy ke SO → baris nyangkut +
  id_sales_quotation terisi + header SO sama persis; Kosongkan Detail →
  header 0/0/0. Test docs dihapus. tsc bersih, fe image rebuilt, route 200.
- Field REFERENCE jadi picker (feedback user screenshot "harusnya dropdown"):
  SO←quotation, DO←SO, SalesReturn←sales invoice, (sudah: PO←PQ, RI←PO,
  PR←purchase invoice) pakai optionsFrom SearchSelect label=id. Invoice
  IDReferenceForm → FieldDef BARU `dynamicFrom{field,map}` di FormRenderer:
  daftar sumber berganti mengikuti ReferenceFormType (sales SO/DO, purchase
  PO/RI); tipe belum dipilih → Select disabled "pilih tipe referensi dulu".
  SearchSelect sudah reactive thd fetchPath (dep array [value, fetchPath]) +
  key={path} remount saat ganti tipe. NB minor: ganti tipe TIDAK mengosongkan
  nilai ref lama (label resolve beda namespace — user sadar sendiri dari
  picker).
- Known gap tersisa: TIDAK ada edit/hapus satu baris detail (hanya Kosongkan
  semua) — koreksi 1 baris = kosongkan + tambah ulang; kandidat fitur berikut.

**Consumed-marking one2one dokumen sumber (sesi 15, 2026-11-12, keluhan user):**
- Bug user: quotation yg UDAH jadi SO masih bisa dipilih lagi dr picker SO —
  bikin 2 SO dr 1 quotation. Legacy nyegah ini via SP helper `*_update_status_aktif_*`
  (quotation di-mark status_aktif=4 selama ada dokumen hidup referensi dia;
  picker legacy jalan dgn field2=AllAktif = status_aktif=1 AND status_otorisasi=1,
  mark 4 otomatis hilang dr daftar). Port belum ikut → gap.
- BE `DocSpec.consumes(ref_col, src_table, src_id_col, mode, src_details_table)`:
  mode "" = biner (so_update_status_aktif_sq / po_update_status_aktif_pq /
  ti_update_status_aktif_so_do_po_ri: 4 selama ADA header hidup referensi, else 1)
  dipasang di SO←SQ & PO←PQ; invoice via branch khusus `INVOICE_SOURCE`
  (reference_form_type SO/DO/PO/RI → tabel sumber, count per transaction_type).
  mode "qty" = do_update_status_aktif_so / ri_update_status_aktif_po: baris
  sumber vs terkirim (Σ qty detail dokumen HIDUP via link header) — semua penuh
  →4, sebagian →5, none →1; dipasang di DO←SO & RI←PO. RECOMPUTE (bukan
  set-once) dipanggil setelah create / PUT (prev_map: ref lama ikut dihitung
  ulang biar link yg dipindah/bebas melepas sumber lama) / DELETE (soft-delete
  gugur dr count) / detail add+clear (baris qty berubah).
- FE: picker DO←SO & RI←PO kirim `query:{field2:"All"}` (persis legacy — satu
  SO/PO boleh beberapa DO/RI parsial; mark 5/4 di sini cuma label), quotation
  & invoice tetap AllAktif default → sumber terpakai tak bisa dipilih lagi.
- Label ref 00001 ditambah: 4="Telah Digunakan", 5="Sebagian Diproses" (legacy
  cuma seed 0/1 → keterangan_status_aktif kosong). seed.py `seed()` kini panggil
  `_backfill_consumed_marks` (6 UPDATE idempoten, recompute murni dr dokumen
  hidup, skip row status_aktif=0) — data lama ikut konsisten tiap BE start.
- Verifikasi curl: SO link SQ → SQ=4 & hilang dr AllAktif, PUT unlink → 1,
  relink → 4, hapus SO → 1; DO baris 0.5/1 → SO=5, clear → 1, penuh → 4,
  hapus DO → 1; invoice ref SO0004 → 4, PUT pindah ref ke SO0001 → 0004=1 &
  0001=4, hapus → 1; rantai purchase penuh (PQ→PO→RI parsial/penuh→PI→hapus
  bertingkat) cocok. PK detail 1 item/doc (legacy sama) → "penuh" = 1 baris qty
  pas, bukan 2 baris numpuk (uji awal salah, API nolak dup dgn 400 rapi).
  Semua data uji dihapus fisik (SO test 00005, DO 00002, invoice test,
  PQ/PO/RI/PI/vendor test) + ref_sys dipadatkan balik ke max baris tersisa
  (SLORD 4, DLORD/TRINV 1, PRQUO/PRORD/RITEM/VNDOR 0 — konvensi sesi 10).
  Backfill kena data
  lama: SQ 00003 → 4 (SO 00004 hidup referensi), SO 00001 → 4 (DO 00001 kirim
  penuh); ref kotor legacy "0001"/"test" tak cocok baris mana pun → tetap 1.
  NB: race reload watchfiles pas edit seed 2 tahap = startup fail sekali lalu
  reload kedua sukses — bukan bug kode. tsc bersih, fe image rebuilt, 4 route 200.
- Catatan: status_aktif sumber juga ditulis pembuat LAIN (SO di-mark 4 oleh DO
  penuh ATAU invoice; penulis terakhir menang — sama seperti legacy, dua SP
  nulis kolom yg sama). Toggle manual status_aktif=0 selalu hormat (guard IN(1,4,5)).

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

- [x] **Form Kantor Cabang (`/setup/branches`) 400 "field 'id_cabang' is required".**
  Akar: kode cabang itu bukan input user. SP lama `setup_kantor_create` TIDAK punya
  param `IN IDCabang` — dia alokasi sendiri dari counter `ref_sys` (`id_ref='CBG'`,
  `id_cabang='000000'`, pad 6 digit, skip kode yang sudah dipakai). Jalur generik
  `register_setup` menuntut PK dikirim, dan form FE malah nyaji "Kode Cabang" sebagai
  textbox biasa tanpa tanda wajib → user isi semua field yang diminta, kode kosong,
  ditolak 400.
  Fix: `register_setup` +`ref_code`/`id_width` → `create()` alokasi via `next_id`
  (counter lama, bukan max(id)+1), branches didaftarkan `ref_code="CBG", id_width=6`
  (`next_id` dapat arg `width`, default tetap 5 — `id_cabang` varchar(6), SP-nya
  `@Iterasi = 6`). Field FE `IDCabang` jadi `auto: true` (read-only, "(otomatis)").
  Kode eksplisit tetap dihormati (jalur import/IO) + dup-precheck seperti sebelumnya.
  Ikut sekalian: `pre_create` setup_kantor meniru SP — `status_aktif=1` memaksa
  `tanggal_non_aktif` NULL. `insert_row` sudah setdefault `id_cabang` dari token,
  jadi tanpa fix ini cabang baru bakal ketempel cabang si pembuat (000001) — diverifikasi
  tidak terjadi: baris baru dapat 000002/000003, id_cabang si user tidak kebawa.
  Uji curl: create tanpa IDCabang → 000002, create lagi → 000003 (counter CBG=2→3),
  PUT edit keying IDCabang OK, kode eksplisit nabrak → "ID already exists.",
  authorize OK, status_aktif=0 tetap menyimpan tanggal_non_aktif. Data uji dihapus
  fisik (setup_kantor + baris counter CBG) — DB balik ke 1 kantor seed.

- [x] **2026-11-16: dropdown "Kelas Akun" (00003) label 4/5 ketuker** — bug user: form
  GL akun nyaji "Expense (4)" padahal list kolom Kelas udah bener ("Pendapatan").
  Akar: 2 sumber label beda — list pake `CLASS_LABELS` statis di `be/app/routers/setup.py`
  (4=Pendapatan, 5=Harga Pokok, 6=Beban), dropdown `refCode:"00003"` baca
  `ref_umum_detil` hasil seed `ref_master.py` (legacy backup: 4=Expense, 5=Income —
  kebalik dari konvensi COA kita). Fix: tukar 2 label di `REF_DETAIL_ROWS`
  (4=Income, 5=Expense) + `UPDATE` 2 baris existing di DB (WHERE guard label lama,
  label hasil rename perusahaan aman ke-skip). BE nggak perlu rebuild — opsi dibaca
  runtime dari DB; fix file cuma ngaruh ke seed volume baru. Verifikasi psql:
  00003 → 4=Income, 5=Expense. NB: dropdown masih label EN, list label ID —
  bisa disatuin nanti kalau mau (REF_LABELS belum punya entri 00003).

- [x] **2026-11-16: Item Adjustment gagal "field 'gl_account' is required"** — bug user:
  form udah keisi semua tapi create ditolak. Akar: key FE `GLAccount` — heuristik
  camel→snake (`params.py`/`keymap.ts`) nebak "glaccount" (gak ada batas lower→Upper
  di "GL") → bukan kolom → key dibuang diam-diam → `check_required` lihat kosong.
  Prefill edit juga kena (spKeyToCol sama-sama meleset). Fix: key jadi `GlAccount`
  (konvensi lain-fees; heuristik → `gl_account` dua sisi) — tanpa exception table.
  Sekalian 2 kolom list adjustment selalu kosong: `warehouse` → `nama_warehouse`
  (dekorasi yang udah ada), `nama_gl` belum didekorasi BE → `_decorate_headers` +lookup
  `setup_gl_master` → `nama_gl` (alias SP display lama; guardnya keyed ke
  `get_table(spec.table).c` BUKAN isi rows — `_detail_wh` nyuntik key `warehouse`
  ke rows list dokumen ber-detail-gudang, check berbasis row salah deteksi &
  bayar lookup COA tiap list delivery/receive; delivery order cs. emang gak punya
  kolom gl_account di header jadi aman nol lookup). Uji curl live (2x, round-2
  pasca-guard): key lama → persis error dilaporkan; key baru → create OK
  (gl_account keisi), list adjustment nampilin nama_gl+nama_warehouse, list
  delivery-orders normal, GET header buat prefill ada gl_account. Baris uji
  dihapus (soft) dua-duanya.

- [x] **2026-11-16: kartu Item Grouping di halaman detail item** — fitur user:
  "/items/[slug] perlu bisa ngelola grouping langsung dari item, gak muter lewat
  halaman Item Grouping." RecordDetail +prop `footer` (slot kartu interaktif
  antara sections & Riwayat, dirender kalau row ke-load). Komponen baru
  `fe/components/item_grouping_card.tsx`: list grouping si item + tambah
  (picker + qty default 1 + unit bawaan unit master via GET /{kode}) + keluarkan
  (per-baris, cuma kalau draf). Mutasi NEMPAT di endpoint master yang udah ada
  (POST/DELETE {grouping}/details) — semua guard BE ikut: grouping terotorisasi
  nolak (FE ngasih hint amber sebelum user kena 400, dr status hasil GET master),
  RBAC pake useModuleLevel("/inventory/item-groupings") ala halaman grouping
  (level 0 = kartu ilang, <2 = read-only). BE item_grouping.py: endpoint baru
  GET /inventory/item-groupings/by-item/{id_item} (join detail×master aktif,
  bawa status_otorisasi+master_unit+nama_unit; route literal "by-item" gak
  nabrak /{row_id} segments), _decorate +`nama_grouping` (deskripsi, fallback
  kode — grouping gak punya kolom nama, labelKey SearchSelect butuh kolom isi),
  details_add +guard dup "Item X sudah masuk grouping Y" (sebelumnya
  UniqueViolation mentah 400; kartu bikin do-add umum) + FE filter ngilangin
  grouping yang udah di-follow item dari picker. Uji curl live: by-item sblm/
  sesudah, add draf OK, add ke grouping terotorisasi → pesan guard, dup → pesan
  ramah, delete OK, baris uji dibersihin. tsc --noEmit bersih, halaman slug
  compile 200.

- [x] **2026-11-17: bug flag per-baris "Taxable" gak pernah ke DB** (tutup GAP TERBUKA
  sesi 17) — checkbox "Taxable" (4 layar sales) / select "Kena PPN" (4 layar purchase)
  kirim key `Taxable`; heuristik camel→snake nebak "taxable" (bukan kolom) → key dibuang
  diam-diam → kolom `vat` (integer 0/1, cek legacy SalesOrder.aspx.cs:1027
  checked?"1":"0") di 7 tabel *_item_details selalu NULL. delivery/receive gak kena —
  tabelnya emang gak punya vat. Fix: BE params.py DOC_EXCEPTIONS +loop 7 tabel detail
  {"Taxable": "vat"}; FE 8 halaman +`dataKey: "vat"` di FieldDef (prefill edit
  dok.tsx:494 bacanya lewat dataKey — spKeyToCol "taxable" meleset dua sisi, pola
  identik GLAccount adjustment); chain-copy invoice lineAlias +`Taxable:["vat",
  "so_vat"]` (sales) / `["vat","po_vat"]` (purchase) — baris invoice dari DO/RI ambil
  flag dari baris SO/PO (dekorasi PRICE_JOIN_COLS so_vat/po_vat udah ada, cuma belum
  dirujuk). Rantai SO→invoice & PO→invoice cukup dataKey (tabel sumber punya vat).
  Uji curl live: quotation draft baru, 2 baris Taxable 1/0 → GET details vat 1/0,
  PUT flip → vat 0, DO details show so_vat ke-dekorasi; quotation uji dihapus.
  NB temuan sambil cek: jurnal invoice/pembayaran/bayar remake PAKAI KONSTANTA
  hardcoded (doc_crud 738-740: 1103/4101/2102/5101/1104/1101/2101), halaman Setup
  Transaksi (setup_transaksi, acc_debit/acc_credit per kode) tồn-crud doang —
  belum dikonsumsi posting. User nanya perlu custom/di-setup? — diskusi, BELUM
  diputuskan/dikerjakan.

- [x] **2026-11-18: analytic account procurement (sesi 22)** — lihat blok TITIK
  RESUME sesi 22 di atas buat detail lengkap. Inti: master `analytic_account`
  baru (schema.sql + bootstrap seed idempoten), kolom `id_analytic_account` di 4
  tabel baris PO/PI, picker per baris + other-fees (prop DocPage `feeAnalytic`),
  carry-through PO→RI→PI via PRICE_JOIN_COLS+lineAlias, laporan
  `/reports/analytic` Commitment vs Aktual tanpa jurnal baru (un-authorize =
  void) + export pdf/xlsx (`_analytic_xlsx`/`_analytic_pdf`). Temuan SQLAlchemy
  penting: join multi-onclause nelen semua kecuali clause pertama kalau clause
  pertama kolom-vs-konstanta (SUM dobel) → wajib `and_()`. Curl E2E exak pass,
  data uji dibersihin; tsc bersih, fe rebuilt, halaman 200; klik-uji browser
  user belum.
