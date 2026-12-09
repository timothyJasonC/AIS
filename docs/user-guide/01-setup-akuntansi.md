# Bab 1 — Setup & fondasi akuntansi

Halaman-halaman di menu **Setup** adalah fondasi: sekali diisi dengan benar,
seluruh modul lain tinggal memakainya. Bab ini membahas company, COA (GL
Account), PPN, Fiscal Type, Tipe Transaksi, Payment Terms, Unit & Kategori
Item, Warehouse, Analytic Account, Rekening Bank, dan Parameter Sistem.
(User & hak akses sudah dibahas di [Bab 0](./00-mulai-cepat.md); Item,
Customer, Vendor, Karyawan dkk di [Bab 2](./02-master-data-operasional.md);
Asset Type & Fiscal Type dipakai detail di [Bab 7](./07-aset-tetap.md).)

Hak akses menu Setup: modul `setup` — **Lihat saja** untuk melihat, **Simpan &
hapus** untuk mengisi, **Bisa otorisasi** untuk menekan tombol Otorisasi.

## 1.1 Company (perusahaan)

BeMediOn multi-company: tiap company punya COA, dokumen, jurnal, dan laporan
sendiri — terpisah total.

**Halaman: Setup > Company.** Isinya daftar company + tombol **Tambah
Company** + **Pindah**.

- **Pindah** (atau switcher di header kanan-atas) = pindah company aktif.
  Semua halaman langsung membaca data company baru itu.
- **Tambah Company**: isi minimal **Nama Kantor** (kolom alamat, Dati II,
  kodepos, NPWP, telepon, email opsional). Kode company (`id_kantor`) otomatis
  nomor berikutnya (8 digit, mis. `02040002`). Saat company dibuat, sistem
  otomatis menyiapkan:
  - jendela periode pembukuan di sekitar tanggal hari ini (lihat 1.11),
  - **COA standar** (bagan akun default, lihat 1.2),
  - tipe karyawan standar.

  Jadi company baru siap dipakai tanpa setup COA manual — tinggal dikoreksi
  kalau perlu.
- Company nonaktif (status 0) hilang dari switcher, tapi datanya tetap ada.

Error yang bisa muncul: `field 'nama_kantor' is required` (nama kosong),
`company 02040002 already exists` (kode bentrok), `company 02040002 not found`
(pindah ke company yang sudah dihapus).

## 1.2 GL Account / COA (bagan akun)

Semua angka laporan berasal dari posting ke akun-akun COA. Halaman
**Setup > GL Account** (khusus company aktif) menampilkan pohon akun.

COA standar yang otomatis dibuat (kode 4 digit; 3 karakter pertama = kelas):

| Kelas | Kode contoh | Nama |
|---|---|---|
| 1 Harta | `1101` Kas, `1102` Bank, `1103` Piutang Dagang, `1104` Persediaan Barang, `1201` Peralatan, `1202` Akumulasi Penyusutan | normal Debit |
| 2 Kewajiban | `2101` Hutang Dagang, `2102` Hutang Pajak PPN | normal Kredit |
| 3 Modal | `3101` Modal Pemilik, `3102` Laba Ditahan | normal Kredit |
| 4 Pendapatan | `4101` Pendapatan Penjualan, `4102` Pendapatan Lain-lain | normal Kredit |
| 5 HPP | `5101` HPP Penjualan | normal Debit |
| 6 Beban | `6101` Beban Gaji & Tunjangan, `6102` Beban Operasional Lain-lain, `6103` Beban Penyusutan | normal Debit |

Cara baca & isi form:

| Field | Wajib | Arti |
|---|---|---|
| No. Akun (`account_no`) | Ya | Kode unik per company; akun baru biasanya turunan (mis. `110201` di bawah `1102`) |
| Nama Akun | Ya | Nama tampilan di laporan |
| Kelas Akun | Ya | 1 Harta s/d 9 — menentukan posisi di laporan |
| Akun Induk | — | kosong = akun tingkat atas (header); terisi = akun rincian (leaf) yang bisa dipakai posting |
| Saldo Normal | — | D (debit) atau C (kredit); saldo di laporan tampil di sisi normalnya |

**Hanya akun rincian (leaf) yang boleh dipakai posting** — jurnal yang memakai
akun header langsung ditolak:
`akun X adalah akun induk (header), pakai akun rincian`. Header hanya
penjumlahan otomatis di Neraca.

Edit nomor akun: kalau akun nomor lama sudah pernah diposting, sistem menolak
nomor baru yang bentrok (`No. Akun '...' sudah dipakai akun lain.`). Nonaktif
kan saja akun lama lewat checkbox **Status**, jangan ganti nomor.

Seperti master lain: ubahan harus **Otorisasi** (level authorize) supaya
dipakai; Hapus = soft delete — akun yang sudah dipakai posting sebaiknya
dinonaktifkan, bukan dihapus.

## 1.3 Tax (PPN dan pajak lain)

**Setup > Tax.** Satu baris = satu kode pajak.

| Field | Wajib | Arti & contoh |
|---|---|---|
| Kode Pajak (`tax_code`) | Ya | Singkatan, mis. `PPN` |
| Nama Pajak (`tax_name`) | Ya | mis. PPN 11% |
| Tarif (`tax_rate`) | — | Persentase, mis. `11` |
| Akun Pajak Penjualan / Pembelian | — | catatan akun pajak (posting PPN standar memakai `2102 Hutang Pajak PPN`) |

Hubungannya dengan dokumen: saat mengisi baris penjualan/pembelian, PPN
terpakai kalau **item ditandai Taxable** ([Bab 2](./02-master-data-operasional.md))
**dan** kode pajak dipilih di dokumen. Item non-Taxable tidak kena PPN apa pun.

## 1.4 Fiscal Type (untuk aset tetap)

**Setup > Fiscal Type.** Aturan penyusutan "fisikal/pajak" (nama, estimated
life tahun, metode). Dipilih per aset saat registrasi aset — penjelasan penuh
di [Bab 7](./07-aset-tetap.md). Perhitungan penyusutan remake memakai bulan
pada aset; fiscal type terutama data referensi pajak.

## 1.5 Tipe Transaksi

**Setup > Tipe Transaksi.** Katalog jenis transaksi manual dengan pasangan akun
default (modul debit/kredit, akun debit/kredit, dsb.) — warisan aplikasi lama
untuk mempercepat input. Pemakaian sehari-hari jarang: jurnal manual biasa
langsung pilih akun ([Bab 6](./06-transaksi-keuangan.md)). Error yang muncul:
`ModulDebit dan ModulCredit wajib dipilih`, `Data sudah terdaftar (kode sama)`.

## 1.6 Payment Terms (syarat pembayaran)

**Setup > Terms** — menentukan tanggal jatuh tempo faktur, sehingga memengaruhi
aging piutang/utang di Recon ([Bab 6](./06-transaksi-keuangan.md)).

| Field | Arti & contoh |
|---|---|
| Terms Name | mis. `Net 30`, `30 MB` |
| If Paid Within | hari potongan awal, mis. 10 |
| Discount | % diskon kalau bayar dalam "If Paid Within" |
| Net Due In | jatuh tempo bersih (hari), mis. 30 → faktur 1 Jan jatuh tempo 31 Jan |
| Cash on Delivery | centang = bayar saat terima |

Catatan: Terms **tidak bisa dihapus** dari layar (hanya dinonaktifkan), karena
faktur lama merujuknya.

## 1.7 Item Unit & Item Category

**Setup > Item Unit** — satuan hitung (pcs, box, kg, liter...). Dipakai di form
Item. **Setup > Item Category** — pengelompokan item untuk laporan/grafik.
Dua-duanya master sederhana: kode + keterangan; isi sebelum membuat Item.

## 1.8 Warehouse (gudang)

**Setup > Warehouse.** Satu baris = satu lokasi penyimpanan fisik.

| Field | Wajib | Arti |
|---|---|---|
| Kode Gudang | Ya | mis. `GUD1` |
| Nama Gudang | Ya | mis. Gudang Jakarta |
| Tipe / Alamat / Dati II / PIC | — | pelengkap |

Isi gudang **sebelum** transaksi: DO penjualan, Receive Item pembelian,
transfer, dan adjustment semuanya butuh gudang sumber/tujuan
([Bab 5](./05-inventory.md)). Hapus = nonaktifkan saja kalau sudah terpakai.

## 1.9 Analytic Account

**Setup > Analytic Account** (penanda biaya per proyek/divisi — tambahan
remake). Setelah dibuat, akun ini bisa dipakai sebagai **tag per baris** pada
Purchase Order dan Purchase Invoice; hasilnya jadi laporan **Commitment vs
Aktual** per akun analitik ([Bab 4 §Analytic](./04-pembelian.md),
[Bab 8](./08-laporan-keuangan.md)). Tidak wajib diisi — baris tanpa tag masuk
kelompok tanpa akun di laporan itu.

## 1.10 Bank Account (rekening bank)

**Setup > Bank Account** (modul aksesnya ikut `masters`). Satu baris = satu
rekening.

| Field | Wajib | Arti |
|---|---|---|
| Nomor Rekening | Ya | kunci rekening |
| Nama Pemilik | Ya | nama di rekening |
| Bank (sandi) / Jenis Penempatan / Valuta / Lokasi | — | identitas |
| Tanggal Buka / Saldo Awal / Jangka Waktu / Suku Bunga | — | untuk deposito dsb. |
| Akun GL induk (`gl_induk`) | — | akun COA payung rekening (mis. `1102`) |

Hubungan ke modul lain: saat pembayaran tunai di **Transaksi > Pembayaran**,
metode BANK memakai akun `1102 Bank` sebagai default — dan Buku Kas per
rekening dibaca dari akun COA-nya ([Bab 6](./06-transaksi-keuangan.md)).

## 1.11 Parameter Sistem & jendela periode

**Setup > Parameter Sistem** = kunci perilaku aplikasi (pengganti GlobalParam
aplikasi lama): pasangan nama parameter + nilai per company. Jangan diubah
kecuali tahu dampaknya; admin sistem biasanya yang pegang.

Bagian terpenting yang berkaitan dengan periode: aplikasi membuka **jendela
tanggal** per company di sekitar hari ini — satu window bulanan (EOM), window
hari ini (EOD), dan window setahun berjalan (EOY). Dokumen dengan tanggal di
luar window ditolak saat simpan:

> `Cant modify this document: date 2026-12-25 is outside the open accounting period 2026-11-01..2026-11-30`

Solusi: pakai tanggal dalam rentang terbuka itu (umumnya tanggal hari ini),
atau minta admin mengatur jendela periode. Saat ganti bulan, window ikut
bulan — jadi dokumen akhir bulan jangan "disimpan untuk nanti".

## 1.12 Import & Export

Semua halaman Setup & Master punya **Export** (xlsx isi daftar saat ini,
menghormati filter) dan **Import** (xlsx). Alur import selalu dua langkah:
upload → pratinjau per baris (**BARU / UPDATE / LEWAT / ERROR** + sebabnya) →
baru commit. File hasil Export adalah template kolom yang benar — biasakan
Export dulu, isi, lalu Import balik.

## Kesalahan umum

| Pesan | Sebab | Solusi |
|---|---|---|
| `ID already exists.` | Kode manual yang diketik sudah ada | Kosongkan kode, biar otomatis |
| `field '...' is required` | Kolom wajib kosong | Lengkapi kolom bertanda |
| `No. Akun wajib diisi` | Simpan GL account tanpa nomor | Isi No. Akun |
| `No. Akun '...' sudah dipakai akun lain.` | Ganti nomor akun ke nomor bentrok | Pakai nomor lain / nonaktifkan akun lama |
| `akun X adalah akun induk (header), pakai akun rincian` | Posting ke akun header | Pilih akun leaf (rincian) |
| `Anda tidak punya akses modul 'setup' (butuh level 'write', hubungi admin)` | Level kurang | Admin menaikkan level ([Bab 0](./00-mulai-cepat.md)) |
| Data yang diedit "tidak muncul-muncul" padahal sudah Simpan | Belum di-Otorisasi | Klik Otorisasi pada baris itu |

## FAQ & tips

- **Boleh langsung posting padahal master belum diotorisasi?** Master yang
  belum sah tetap tampil di combo, tapi aturannya: otorisasi master dulu, baru
  transaksi — supaya tidak ada dokumen menggantung ke master yang ternyata
  salah.
- **Company baru ternyata kurang akun?** Tambah sendiri di GL Account
  (1.2) — COA awal sengaja dibuat minimal; tambahkan subakun sesuai kebutuhan
  (mis. `110201 BCA` di bawah `1102`).
- **Gudang lama mau ditutup?** Nonaktifkan statusnya; dokumen historis tetap
  terbaca dan stok lama tetap muncul di laporan.
- **Pajak berubah tarif?** Jangan edit kode lama yang sudah dipakai; buat kode
  baru (mis. `PPN12`) lalu pakai di dokumen baru.
