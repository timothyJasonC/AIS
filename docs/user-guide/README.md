# Panduan Pengguna BeMediOn (User Guide)

Dokumentasi pemakaian aplikasi **BeMediOn** — ERP akuntansi + inventory +
penjualan/pembelian. Ditulis untuk **pengguna awam**: staf kantor yang belum
pernah membuka aplikasi ini dan tidak paham akuntansi. Setiap bab berisi:
kegunaan fitur, hak akses yang dibutuhkan, arti tiap kolom di form, cara
mengisi langkah demi langkah, status/aksi dokumen, dampak ke modul lain, dan
pesan error yang sering muncul beserta solusinya.

> Disusun otomatis berbasis kode per 2026-11-24. Kalau ada perubahan fitur,
> mohon perbarui bab terkait (lihat tabel). Tracker pengembang ada di
> [`../../PROGRESS.md`](../../PROGRESS.md); kontrak teknis untuk developer ada di
> [`../BACKEND_CONTRACT.md`](../BACKEND_CONTRACT.md) dan
> [`../FRONTEND_CONTRACT.md`](../FRONTEND_CONTRACT.md).

## Indeks bab

| Bab | Isi | Halaman menu yang dicakup |
|---|---|---|
| [00 — Mulai Cepat](./00-mulai-cepat.md) | Login, bentuk layar, pindah company, user & hak akses, checklist hari pertama, glosarium | halaman Masuk, Dashboard, Setup > Users |
| [01 — Setup & Akuntansi](./01-setup-akuntansi.md) | Company, COA/GL, Tax, Fiscal Type, Tipe Transaksi, Payment Terms, Unit & Kategori Item, Warehouse, Analytic Account, Bank Account, Parameter Sistem, import/export | menu Setup (kecuali Users) |
| [02 — Master Data Operasional](./02-master-data-operasional.md) | Item, Customer, Vendor, Employee, Department, Working Area, Budget Dept, OB Dept, Hari Libur | menu Master Data + sebagian Setup |
| [03 — Penjualan](./03-penjualan.md) | Sales Quotation → Sales Order → Delivery Order → Sales Invoice → Sales Return, alur lengkap sampai lunas | menu Penjualan |
| [04 — Pembelian](./04-pembelian.md) | Purchase Quotation → Purchase Order → Receive Item → Purchase Invoice → Purchase Return, analytic account, other fees | menu Pembelian |
| [05 — Inventory](./05-inventory.md) | Stok Sekarang, Item Order, Item Transfer, Item Adjustment, Item Grouping | menu Inventory |
| [06 — Transaksi Keuangan](./06-transaksi-keuangan.md) | Riwayat Transaksi, Jurnal Umum manual, Pembayaran, Recon Piutang/Utang, Buku Kas & Bank | menu Transaksi |
| [07 — Aset Tetap](./07-aset-tetap.md) | Registrasi aset, otorisasi FAS, depresiasi bulanan, disposisi, import massal | menu Master Data > Aset Tetap |
| [08 — Laporan Keuangan](./08-laporan-keuangan.md) | Neraca, Laba Rugi, Neraca Saldo, Analitik Pembelian, tutup buku & buka kembali periode | menu Laporan |
| [09 — Korelasi Antar Modul](./09-korelasi-antar-modul.md) | Peta besar: dokumen mana membuat jurnal/stok apa, akun GL yang dipakai tiap kejadian, no_register sebagai benang merah | — (pembacaan silang) |

## Cara memakai panduan ini

- **Pengguna baru**: baca Bab 0 sampai selesai, lalu lompat ke bab modul yang
  jadi tugas Anda.
- **Sedang macet di satu layar**: buka bab modul itu, cari sub-bab
  *Kesalahan Umum* — pesan error yang Anda lihat kemungkinan sudah terkutip di
  sana beserta solusinya.
- **Ingin paham dari mana angka laporan berasal**: Bab 09 memetakan setiap
  kejadian bisnis ke jurnal yang dibuatnya.
- **Admin / penanggung jawab IT**: Bab 00 (user & level akses) dan Bab 01
  (company, COA, parameter) adalah bab wajib Anda.

## Aturan main yang berlaku di semua modul

1. **Company aktif** (kanan-atas) menentukan semua yang Anda lihat; data
   terpisah total antar company.
2. Dokumen harus **diotorisasi** dulu supaya memengaruhi stok dan laporan;
   pembatalan dilakukan lewat *unauthorize/reverse*, bukan hapus.
3. Hak akses bertangga **Lihat saja → Simpan & hapus → Bisa otorisasi** per
   modul; tombol yang tidak boleh Anda lihat memang tidak muncul, dan server
   menolak diam-diam dengan pesan *"…hubungi admin"*.
4. Setiap dokumen punya **ID otomatis per company** (mis. `00042`) dan setiap
   posting jurnal punya **nomor paket** (MJE-00001, JIV-00001, FAS-00001,
   JCL-2026, dst.) — kunci pencarian tercepat di semua halaman daftar.
