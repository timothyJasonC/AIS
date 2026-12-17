# Bab 3 — Penjualan

Rantai penjualan BeMediOn mengikuti alur sehari-hari sebuah perusahaan dagang:
**Sales Quotation → Sales Order → Delivery Order → Sales Invoice**, plus
**Sales Return** untuk barang yang kembali dari pelanggan. Dokumen di ujung
rantai (invoice) adalah yang menyentuh uang: ia menagih pelanggan (piutang)
dan — kalau diotorisasi — otomatis membukukan jurnal. Delivery Order adalah
yang menyentuh gudang: stok keluar saat DO diotorisasi.

Halaman: menu **Penjualan** — Sales Quotation, Sales Order, Delivery Order,
Sales Invoice, Sales Return. Hak akses: modul `sales`
(read lihat · write buat/edit · authorize mengesahkan — lihat
[Bab 00](./00-mulai-cepat.md)). Semua data hanya melihat company aktif.

> **Sebelum mulai**: customer dan item harus sudah ada
> ([Bab 02](./02-master-data-operasional.md)), payment terms & tax kalau
> mau tagihan PPN ([Bab 01](./01-setup-akuntansi.md)). Tanggal dokumen harus
> berada di jendela periode pembukuan yang terbuka — kalau tidak, aplikasi
> menolak dengan `Cant modify this document: date ... is outside the open
> accounting period ...` (jendela ini di-setup otomatis per bulan, lihat
> Bab 01).

## Nomor dokumen

Tiap dokumen dapat nomor otomatis per company, dari counter per jenis:
quotation `SLQUO`, order `SLORD`, delivery order `DLORD`, return `SLRET`,
invoice `TRINV` — nomor invoice **dipakai bersama** antara Sales Invoice dan
Purchase Invoice (sama seperti aplikasi lawas), jadi nomor invoice tidak ada
yang kembar walaupun Anda mencatat penjualan dan pembelian. Format nomor: 5
digit, contoh `00042`. Nomor ini yang dikejar lewat pencarian `po_number` /
`po_and_invoice_number` di kolom pencarian halaman daftar.

## 3.1 Sales Quotation (Penawaran Harga)

Dokumen paling awal — penawaran ke customer. Boleh dilewati (langsung bikin
Sales Order), tapi kalau dibuat, Sales Order tinggal menariknya dan harga tidak
perlu diketik ulang.

| Field | Wajib | Arti & isi |
|---|---|---|
| Tanggal Quotation | Ya | Tanggal penawaran (harus dalam periode terbuka) |
| Customer | Ya | Pilih dari master customer (search select) |
| Payment Terms | Tidak | Terms pembayaran ([Bab 1](./01-setup-akuntansi.md)) |
| Baris item | Ya | Item, qty, harga satuan (harga default dari master item) |
| Status aktif | — | Centang; nonaktif = dokumen dibuang (soft delete) |

Dari daftar: **Tambah** isi header → simpan → buka barisannya → **Tambah
Baris** per item. Subtotal/PPN/grand total dihitung otomatis; kolom
`subtotal`, `total_vat`, `grand_total` ikut tampil di daftar.

**Otorisasi** quotation opsional — quotation bukan dokumen pembukuan. Biasa
dibiarkan; yang penting dokumen bawahannya.

## 3.2 Sales Order (SO)

Pesanan pelanggan. Cara paling aman: **Tambah** → isi tanggal + customer →
di kolom **Sales Quotation** pilih quotation → baris-baris quotation ikut
terbawa (harga & qty tidak diketik ulang). Begitu sebuah SO memakai quotation,
quotation itu otomatis "terkunci" (hilang dari pilihan untuk SO lain) — satu
quotation satu SO.

Field tambahan yang tampil di daftar: `po_number` (nomor PO customer — cari
lewat ini), `fob`. Baris SO bisa diberi diskon per baris.

Saat DO diotorisasi, SO menjadi **Sebagian Diproses** (5) kalau baru sebagian
barang dikirim, dan **Telah Digunakan** (4) kalau semua baris sudah terkirim
penuh. Anda tidak menandai ini manual — sistem yang menghitung qty-nya.

## 3.3 Delivery Order (DO) — stok keluar

Surat jalan. Isi tanggal, customer, **referensi SO** (baris & harga ikut), dan
**warehouse** sumber. Baris DO **tidak punya harga sendiri** — harga selalu
diwarisi dari baris SO asalnya (atau harga jual default item), supaya tidak
mungkin ada selisih harga antara order dan pengiriman.

**Efek otorisasi DO (level authorize):**

- Stok item inventory **keluar** dari warehouse yang dipilih — tercatat di
  ledger stok per hari, plus kartu mutasi item (`Mutasi stok dicatat: N
  baris`). Item service/non-inventory tidak menggerakkan stok.
- Ada penjaga **stok tidak boleh negatif**: otorisasi DO ditolak kalau stok
  gudang itu tidak cukup. Solusinya: kirim dari warehouse lain, pindahkan stok
  lewat [Item Transfer](./05-inventory.md), atau catat stok dulu
  ([Bab 2 — Stok Awal](./02-master-data-operasional.md)).
- DO **tidak membuat jurnal GL** — pergeseran nilai persediaan baru dibukukan
  saat invoice (lihat 3.4 & [Bab 09](./09-korelasi-antar-modul.md)).

Unauthorize DO membalikkan mutasi stok — tapi bisa **ditolak** kalau stok yang
dikembalikan sudah terlanjur dipakai dokumen lain yang lebih baru; batalkan
dokumen pemakainya dulu (urut mundur).

## 3.4 Sales Invoice (SI) — piutang + jurnal

Faktur ke customer. Nomor counter `TRINV`. Header: tanggal, customer, payment
terms (menentukan tanggal jatuh tempo → penting untuk aging di
[Bab 6 Recon](./06-transaksi-keuangan.md)), `po_and_invoice_number`, fob.
Invoice bisa merujuk **SO, DO, PO, atau Receive Item** — pilih sumbernya dan
baris + harga ikut terbawa dari sana.

Baris: item, qty, harga, diskon; PPN per baris mengikuti flag **Taxable**
item × tax code. Kolom `total_paid` di daftar menampilkan berapa sudah
dilunasi (diisi otomatis oleh pembayaran — lihat 3.6).

**Efek otorisasi SI** — jurnal GL otomatis kode `JINV` (paket `JIV-00001`,
dst.), tiap pasangan balance:

| Jurnal | Debit | Kredit | Nominal |
|---|---|---|---|
| Penjualan | `1103 Piutang Dagang` | `4101 Pendapatan Penjualan` | nilai netto (grand total − PPN) |
| PPN keluaran | `1103 Piutang Dagang` | `2102 Hutang Pajak PPN` | PPN faktur |
| HPP (bila header punya total cost) | `5101 HPP Penjualan` | `1104 Persediaan Barang` | harga pokok |

Pesan sukses: `Jurnal GL JINV otomatis diposting.` Otorisasi ulang pada invoice
yang sama **tidak** membuat jurnal kedua (anti-dobel); unauthorize membatalkan
leg-nya (`N baris jurnal JINV dibatalkan`). Akunku adalah COA standar company;
lihat [Bab 09](./09-korelasi-antar-modul.md) untuk peta lengkap.

## 3.5 Sales Return

Retur barang dari pelanggan (rusak, salah kirim). Referensi invoice kalau ada.
Otorisasi = stok **masuk kembali** ke warehouse (harga pokok dari baris
`item_cost`). Return **tidak membuat jurnal pembatalan penjualan otomatis** —
penyesuaian nilainya (mengurangi piutang/pendapatan) dilakukan manual lewat
[Jurnal Umum](./06-transaksi-keuangan.md), mis. debit 4101 kredit 1103. Ini
sengaja — lihat batas itu di [Bab 09](./09-korelasi-antar-modul.md).

## 3.6 Pelunasan: Pembayaran + Recon

Setelah invoice diotorisasi, pelanggan membayar lewat
**Transaksi > Pembayaran** tab Penjualan (tipe penerimaan: debit Kas 1101 /
Bank 1102, kredit Piutang 1103 per alokasi invoice) — jurnal `JPAY`. Kolom
`total_paid` di daftar invoice dan sisa kurang di **Recon** ([Bab
6](./06-transaksi-keuangan.md)) ikut bergerak otomatis.

## Status & aksi dokumen (seragam di semua halaman Penjualan)

| Keadaan | Aksi |
|---|---|
| Draft (belum otorisasi) | Edit header & baris, Tambah Baris, **Otorisasi**, Hapus (soft) |
| Authorized | **Unauthorize** dulu; edit baris diblok: `document is authorized; un-authorize it first` |
| Dibatalkan/dibuang | Status aktif = 0; sumber yang dirujuk otomatis kembali bebas dipilih |

## Dampak ke modul lain

- **Inventory**: stok keluar per DO, masuk per return — lihat
  [Bab 5](./05-inventory.md).
- **Jurnal & Laporan**: jurnal `JIV` (JINV) mengalir ke Riwayat Transaksi,
  Buku Kas (bukan — kas belum bergerak), Neraca (piutang, PPN, persediaan)
  dan Laba Rugi (pendapatan, HPP) — [Bab 6](./06-transaksi-keuangan.md),
  [Bab 8](./08-laporan-keuangan.md).
- **Dashboard**: tile "Sales belum diotorisasi" menghitung draft di semua
  halaman Penjualan ([Bab 0](./00-mulai-cepat.md)).

## Kesalahan umum

| Pesan | Sebab | Solusi |
|---|---|---|
| `Cant modify this document: date ... is outside the open accounting period ...` | Tanggal di luar jendela bulan yang dibuka | Pakai tanggal dalam periode terbuka, atau minta admin membuka periode ([Bab 1 Parameter Sistem](./01-setup-akuntansi.md)) |
| `document is authorized; un-authorize it first` | Mau edit/hapus dokumen yang sudah sah | Unauthorize, perbaiki, otorisasi ulang |
| `field 'id_customer' is required` / `field '..._date' is required` | Header kurang lengkap | Isi customer & tanggal sebelum simpan |
| `data not found` | Nomor dokumen dari company lain / sudah dihapus | Cek company aktif di header |
| ID already exists. | Nomor manual yang Anda ketik sudah terpakai | Kosongkan saja, nomor otomatis |
| Jurnal tidak terbentuk padahal invoice sudah otorisasi | Nilai invoice nol (`Invoice tanpa nilai — tidak ada jurnal yang diposting.`) | Baris invoice memang kosong — isi baris |
| Otorisasi DO ditolak | Stok gudang tidak cukup | Transfer stok / warehouse lain / catat stok dulu; cek saldo di Stok Sekarang ([Bab 5](./05-inventory.md)) |
| `Anda tidak punya akses modul 'sales' (butuh level 'authorize', hubungi admin)` | Level kurang | Admin menaikkan level di Setup > Users |

## FAQ & tips

- **Boleh langsung Sales Order tanpa Quotation?** Boleh. Quotation hanya
  opsional untuk tahap negosiasi.
- **Harga di DO bisa diubah?** Tidak — harga terwarisi dari SO. Koreksi harga
  dilakukan dengan merevisi SO (unauthorize bila perlu), DO ikut sumbernya.
- **Ingin membatalkan penjualan yang sudah diinvoice?** Urut mundur:
  unauthorize pembayaran → unauthorize invoice → unauthorize DO. Jangan
  lupa hapus/unauthorize dokumen yang sudah telanjur masuk periode tertutup.
- **Cari cepat satu transaksi**: ketik `po_number` / nomor invoice di kolom
  pencarian daftar, atau pakai `no_register` dari Riwayat Transaksi
  ([Bab 6](./06-transaksi-keuangan.md)).
- **Aging tagihan**: invoice jatuh temponya dihitung dari payment terms;
  tagihan lewat tempo langsung appear di bucket 1-30/31-60/... di Recon.
- **Massal**: halaman daftar punya Import/Export xlsx — pola amannya
  Export dulu jadi template ([Bab 0 Import/Export](./00-mulai-cepat.md)).
