# BeMediOn — Beyond Accounting. Always On.

Remake dari ERP MEDIAN lama (ASP.NET WebForms + MySQL/MariaDB) menjadi:

- **Frontend**: Next.js 15 (App Router) + Tailwind CSS — `fe/`
- **Backend**: FastAPI (Python 3.12), seluruh logika bisnis di **service layer
  Python** (SQLAlchemy 2.0 async) — `be/`
- **Database**: **PostgreSQL 17.0** — schema hasil konversi dump legacy
  (`db/pg/schema.sql`, digenerate `db/pg/convert_schema.py` dari
  `../Database/median-20261102.sql`). 163 tabel + 5 views **dikonversi penuh**;
  566 stored procedure & 21 function **sengaja tidak diporting** — logikanya
  sudah hidup di Python (counter `ref_sys`, dup-guard, audit stamp, soft delete,
  gerbang periode `system_date`, otorisasi dokumen).

## Konfigurasi

Semua konfigurasi lewat environment; di Docker sudah diset di
`docker-compose.yml`, jadi tidak ada yang perlu diubah untuk jalan:

| Variabel | Nilai (compose) | Catatan |
|---|---|---|
| `DB_HOST` / `DB_PORT` | `db` / `5432` | dari host: `127.0.0.1:5433` |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | `median_app` / `median_app_pw` / `median` | dibuat otomatis oleh image postgres |
| `JWT_SECRET` | `dev-secret-change-me` | **ganti di produksi** |
| `JWT_EXPIRE_MINUTES` | 720 | |
| `DEFAULT_ID_KANTOR` / `DEFAULT_ID_CABANG` | `02040001` / `000001` | scope user & data seed |
| `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` | `admin` / `admin123` | **ganti di produksi** |

Nama var = field `Settings` di `be/app/core/config.py` (case-insensitive).
Contoh `.env` untuk jalan di host (tanpa Docker): `be/.env.example`.

## Menjalankan

```bash
cd remake
docker compose up -d --build
```

- FE: http://localhost:3000  (login: `admin` / `admin123`)
- BE API + Swagger: http://localhost:8000/docs
- DB: PostgreSQL 17 di `localhost:5433` (`psql -U median_app -d median`)

**Skema** termuat otomatis saat volume DB masih kosong
(`db/pg/schema.sql` di-mount ke `docker-entrypoint-initdb.d`). Kalau skema
diubah, reload paksa: `docker compose down -v && docker compose up -d`.

## Seed (dua lapis)

DB produksi memang **kosong** — tidak ada seed data master dari dump lama
(script era MariaDB `db/seed_from_old_backup.sh` sudah deprecated/arsip).

1. **Bootstrap otomatis saat BE start** (`be/app/core/seed.py`, idempoten):
   user `admin`, baris `setup_kantor`, jendela periode `system_date`
   (EOM/EOD/EOY bulan berjalan), **template COA default** 23 akun di
   `setup_gl_master` (kelas 1 Aset … 6 Beban, header + leaf — hanya dibuat
   kalau kantor belum punya akun sama sekali; perusahaan dengan penomoran
   sendiri aman), dan label `ref_umum_detil` untuk dekorasi list.
2. **Demo opsional** (data acak seed-fix buat uji coba & laporan):
   ```bash
   docker compose exec -T be python -m app.scripts.seed_demo
   ```
   Mengisi unit/departemen/gudang/pajak/terms, 2 customer + 2 vendor + item,
   ±35 dokumen sales/purchase terotorisasi (8 rantai quotation→order→DO→invoice,
   1 return, 1 rantai purchase), transfer/adjustment, saldo awal item, dan
   37 jurnal GL (`master_transaksi`) — cukup untuk melihat Neraca & Laba Rugi
   terisi dan `balanced=true`. Jurnal manual saat ini hanya lewat seed ini
   (form input jurnal umum belum dibuat; modul posting otomatis dari dokumen
   juga belum).

## Endpoint inti

Lengkap di Swagger `/docs`. Yang penting:

- `/api/auth/login|me|users`
- `/api/items|customers|vendors|bank-accounts`, `/api/sales/*`,
  `/api/purchase/*`, `/api/inventory/*` (list/create/update/delete/`/authorize`
  + detail grid), `/api/setup/*`
- `/api/dashboard` — hitungan master/dokumen belum diotorisasi + nilai stok
- `/api/transactions?from=&to=&type=` — jurnal GL dari view `view_all_transaksi`
- **Laporan keuangan** (sumber = jurnal `master_transaksi` status=1 × tree COA):
  - `/api/balance-sheet?as_of=yyyy-mm-dd&compare=year|none` — Neraca per
    tanggal; `compare=year` menambah kolom saldo awal (per 31 Des tahun
    sebelumnya). Laba tahun berjalan yang belum ditutup tampil sebagai baris
    penyeimbang di MODAL (ala "Unallocated Earnings" Odoo); field
    `totals.balanced` jadi indikator balance.
  - `/api/profit-loss?from=&to=&compare=previous|none` — Laba Rugi per
    rentang; `compare=previous` membandingkan periode sebelumnya dengan
    panjang rentang sama.
  - **Export**: `…/balance-sheet/export?…&format=pdf|xlsx` dan
    `…/profit-loss/export` — PDF (reportlab) & Excel (openpyxl) digenerate
    backend, FE (`apiBlob`) mengunduhnya sebagai file (`neraca-2026-11-08.pdf`
    dst), bukan print browser.
- **Semua endpoint list** mendukung pagination server + projection hemat:
  `?page=1&page_size=25` (maks 200) → `{"rows", "total", "page", "page_size"}`;
  query cuma select kolom yang dibutuhin grid (Daftar `list_cols` per entity di
  `DocSpec`/router — blob `image_data` item misal nggak ikut ke list); search box
  FE ngirim `q1` (ILIKE ke id + nomor PO/invoice). `GET /api/<module>/{id}` ngasih
  baris penuh utk form edit.

Halaman FE: **Laporan → Laporan Neraca** (`/reports/balance-sheet`) dan
**Laba Rugi** (`/reports/profit-loss`) — kertas putih ala report Odoo:
header perusahaan, baris grup COA bisa di-collapse, kolom saldo awal,
total bergaris, tombol Cetak.

## Mode development

Backend: container `be` sudah mount `./be/app` + `uvicorn --reload`.
Frontend: `cd fe && npm run dev` (port 3000; hentikan container `fe` dulu bila
sedang jalan). FE di image = build standalone, jadi perubahan kode FE butuh
`docker compose build fe && docker compose up -d fe`.

## Struktur

```
remake/
├── docker-compose.yml        # db (postgres:17.0) + be + fe
├── db/
│   ├── pg/schema.sql         # DDL PG hasil konversi dump legacy
│   ├── pg/convert_schema.py  # generator schema.sql (MariaDB dump → PG17)
│   └── seed_from_old_backup.sh  # DEPRECATED (era MariaDB) — arsip saja
├── docs/
│   ├── BACKEND_CONTRACT.md   # pola router service-layer
│   ├── FRONTEND_CONTRACT.md  # pola halaman FE
│   └── sp_signatures.txt     # signature SP legacy (referensi logika, bukan utk dipanggil)
├── be/
│   └── app/
│       ├── core/     # engine async, refleksi metadata, JWT, service layer,
│       │             # doc_crud (factory dokumen), seed.py (bootstrap)
│       ├── routers/  # auth, setup, masters, sales, purchase, inventory, reports
│       └── scripts/seed_demo.py
└── fe/
    ├── app/          # halaman (login, dashboard, master, sales, purchase, inventory, reports, setup)
    ├── components/   # EntityCrudPage, DocPage, report.tsx (kerangka laporan ala Odoo), ui
    └── lib/api.ts    # fetch wrapper + token
```

## Catatan penting

- **Identifier PG quoted & case-preserved** — cara `convert_schema.py`
  mem-port kolom/tabel mixed-case legacy supaya refleksi SQLAlchemy tetap cocok.
- **Otorisasi**: dokumen/master baru `status_otorisasi=0`; un-authorize dulu
  sebelum edit/hapus. Posting GL otomatis dari dokumen **belum** ada (modul
  posting di luar scope) — jurnal masuk via `seed_demo` atau API jurnal.
- **Gerbang periode**: dokumen di luar jendela `system_date` EOM ditolak
  (400) untuk update/otorisasi/hapus — bootstrap otomatis membuka bulan berjalan.
- Password login di-hash **bcrypt** di `remake_users` (tabel milik app, dibuat
  otomatis saat start); `setup_user_internal` warisan tidak dipakai login.
