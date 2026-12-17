# Bab 6 — Transaksi keuangan

Menu **Transaksi** adalah pusat uang: **Riwayat Transaksi** (semua posting
jurnal), **Jurnal Umum** manual, **Pembayaran** (masuk/keluar), **Recon**
(piutang & utang), dan **Buku Kas & Bank**. Modul aksesnya `journal`
(bayar/kas level write; otorisasi jurnal level authorize —
[Bab 0](./00-mulai-cepat.md)).

Peta mental: dokumen penjualan/pembelian/aset membuat jurnal **otomatis**
(kode `JIV/JPU/JFAS/...`); halaman ini menambah jurnal **manual**
(kode `JU`/`MJE`) dan mencatat **pembayaran** (`JPAY`) yang melunasi
piutang/utang dari jurnal otomatis itu. Peta lengkap:
[Bab 09](./09-korelasi-antar-modul.md).

## 6.1 Riwayat Transaksi

Halaman daftar semua posting jurnal company aktif, per tanggal
(from/to), per jenis (`type`), pencarian bebas (`q` — nomor paket,
no_register, keterangan). Kolom penting: **kode jurnal**, **no_register**
(nomor dokumen asalnya — benang merah ke halaman dokumen,
[Bab 09](./09-korelasi-antar-modul.md)), no. paket (MJE-00001, JIV-00001,
JCL-2026, ...), D/K, nominal, keterangan. Total debit = kredit tampil di
bawah daftar; halaman dibatasi 500 baris terakhir — perkecil rentang tanggal
kalau butuh lebih tua.

Klik satu baris → **detail jurnal**: semua pasangan debit-kredit dalam satu
paket (misal satu faktur = beberapa baris JIV). Dari detail, jurnal manual
bisa di-**reverse**; jurnal otomatis tidak (unauthorize dokumen asalnya —
[Bab 3](./03-penjualan.md)/[Bab 4](./04-pembelian.md)).

## 6.2 Jurnal Umum manual

Buat jurnal yang tidak dihasilkan modul mana pun: penyesuaian, amortisasi,
beban tanpa dokumen, pembatalan retur (lihat Bab 3 §3.5).

- **Tambah** → header: tanggal (dalam periode terbuka), **kode** default
  `JU`, keterangan. Nomor dokumen otomatis: paket manual `MJE-00001` dst.
  (counter MJEN per company).
- **Baris**: akun debit, akun kredit, nominal, keterangan tiap baris. Boleh
  beberapa pasangan dalam satu jurnal.
- Validasi: minimal 1 baris; akun debit & kredit wajib dan **tidak boleh sama
  akun**; nominal > 0; akun harus **ada dan leaf** —
  `akun X adalah akun induk (header), pakai akun rincian`.
- **Otorisasi** (authorize) → jurnal sah & masuk laporan. Unauthorize =
  membalikkan. **Reverse** membuat jurnal cermin (debit/kredit ditukar,
  no_package reverse) — riwayat asli tetap terbaca.
- Hapus hanya untuk jurnal **manual/JU/OB** yang belum sah; jurnal modul
  tidak bisa dihapus dari sini:
  `hanya jurnal manual (JU/OB atau paket MJE-/OB-xxxxx) yang bisa di-reverse`.
- Import/export xlsx dengan pola pratinjau yang sama ([Bab 0](./00-mulai-cepat.md)).

Tips: jurnal manual untuk beban/biaya tetap butuh level **authorize** untuk
sah — kasir level write boleh membuat draft, atasan yang mengesahkan.

## 6.3 Pembayaran

Dua tab: **Penjualan** (penerimaan dari customer) dan **Pembelian**
(pembayaran ke vendor). Satu halaman = satu dokumen pembayaran
(kode `JPAY`, counter paket sendiri).

| Field | Isi |
|---|---|
| Tanggal | dalam periode terbuka |
| Customer / Vendor | partner picker |
| Metode | `TUNAI` → akun Kas `1101`; `BANK` → akun Bank `1102`; atau pilih akun COA leaf lain (mis. giro khusus) |
| Baris alokasi | picker **faktur belum lunas** (label `INV… · sisa …`), nominal ≤ sisa tiap faktur. Satu pembayaran boleh ke beberapa faktur |

Validasi: `minimal satu baris alokasi invoice wajib diisi`; faktur belum
diotorisasi tidak muncul di picker; alokasi > sisa ditolak.

**Otorisasi** → jurnal `JPAY` per alokasi:

| Arah | Debit | Kredit |
|---|---|---|
| Penerimaan penjualan | Kas 1101 / Bank 1102 | 1103 Piutang Dagang |
| Pembayaran pembelian | 2101 Hutang Dagang | Kas 1101 / Bank 1102 |

Kolom `total_paid` faktur ikut bertambah; Recon ikut kurang. Unauthorize
membatalkan leg JPAY + mengembalikan total_paid. Edit dokumen sah diblok:
`payment is authorized; un-authorize it first`.

## 6.4 Recon — Rekonsiliasi piutang & utang

Dua sudut pandang, semuanya dari jurnal faktur + JPAY yang **sudah
diotorisasi**:

**a) Per faktur (aging).** Daftar faktur belum lunas: tanggal jatuh tempo
(dari payment terms — [Bab 1 §1.6](./01-setup-akuntansi.md)), nilai tagihan,
sudah dibayar, **kurang**, dan **hari telat**. Ringkasan bucket umur di atas
tabel: `current`, `1-30`, `31-60`, `61-90`, `>90` beserta total per bucket.
Ini alat tagih harian: mulai dari bucket paling tua.

**b) Per partner (statement).** Mirip rekening koran: per customer/vendor,
daftar faktur (debit) dan pembayaran (kredit) dengan **saldo berjalan** —
cocok dilampirkan ke customer sebagai lembar tagih. Catatan: layar Recon
bekerja dari dokumen/jurnal, bukan dari *bank statement* — mencocokkan dengan
mutasi bank dilakukan manusia (lihat FAQ Bab 8).

## 6.5 Buku Kas & Bank

Per **akun COA** (pilih `1101 Kas`, `1102 Bank`, atau subakun leaf lain —
rekening bank yang dibuat di [Bab 1 §1.10](./01-setup-akuntansi.md) di bawah
`1102` ikut terbaca dari akunnya). Rentang tanggal default = bulan berjalan.

- **Saldo awal** dihitung dari posting sebelum tanggal mulai, di sisi normal
  akun.
- Baris per posting: **debit**, **kredit**, **saldo berjalan** (baris JU,
  JPAY, JCL/tutup buku semuanya masuk — karena itu buku kas juga memuat
  transfer antar rekening lewat jurnal manual).
- Total D/K + saldo akhir di bawah. Export xlsx untuk arsip/cetak.

Kegunaan: penutupan kasir harian (pilih 1101, tanggal hari itu) dan
rekonsiliasi bank manual (pilih 1102, sebulan — cocokkan baris per baris
dengan rekening koran dari bank; selisih dicatat dengan jurnal manual).

## Kesalahan umum

| Pesan | Sebab | Solusi |
|---|---|---|
| `minimal satu baris alokasi invoice wajib diisi` | Pembayaran tanpa faktur | Alokasikan ke minimal satu faktur |
| Alokasi ditolak (lebih dari sisa) | Nominal > `sisa` label picker | Pecah pembayaran / kurangi |
| Faktur tidak muncul di picker pembayaran | Faktur belum diotorisasi | Otorisasi faktur dulu ([Bab 3](./03-penjualan.md)/[Bab 4](./04-pembelian.md)) |
| `payment is authorized; un-authorize it first` | Edit pembayaran sah | Unauthorize, perbaiki, sahkan ulang |
| `hanya jurnal manual (JU/OB atau paket MJE-/OB-xxxxx) yang bisa di-reverse` | Reverse jurnal modul | Unauthorize dokumen sumbernya |
| `akun X adalah akun induk (header), pakai akun rincian` | Akun debit/kredit berupa header | Pilih leaf ([Bab 1 §1.2](./01-setup-akuntansi.md)) |
| `Cant modify this document: date ... is outside the open accounting period ...` | Tanggal di luar window | Pakai tanggal window; atur periode ([Bab 1 §1.11](./01-setup-akuntansi.md)) |
| Jurnal dibuat tapi laporan tidak berubah | Belum diotorisasi | Tekan Otorisasi |
| Buku Kas tidak memuat transaksi | Akun yang dipilih bukan akun tempat posting terjadi | Pilih 1101/1102 atau leaf tempat jurnal benar-benar lewat |

## FAQ & tips

- **Transfer antar rekening bank?** Jurnal manual: debit 110202 (rekening B)
  kredit 110201 (rekening A) — nanti muncul di Buku Kas kedua rekening.
- **Menerima uang muka?** Tidak ada invoice; catat kasir dengan jurnal manual
  (debit Kas, kredit 2101 atau akun uang muka sendiri) lalu saat faktur terbit
  lunasi dengan Pembayaran normal.
- **Potongan tunai (terms 10/30)?** Aplikasi tidak memotong otomatis; bayar
  sesuai jumlah yang disepakati, selisihnya jurnal manual beban penjualan.
- **Retur sudah lewat tapi uang sudah dibayar?** Unauthorize pembayaran →
  urut mundur ([Bab 3 FAQ](./03-penjualan.md)).
- **Kejar piutang tua**: bucket `>90` di Recon, lalu buka statement partner
  untuk cetak tagih.
