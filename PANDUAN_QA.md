# Panduan Tes Manual QA — 6 Tester

**Environment:** staging · **Cara pakai:** jalankan tiap baris tabel sebagai satu skenario. Kalau hasil sesuai kolom "Expected" → centang **PASS**. Kalau tidak → centang **INVALID** dan bikin tiket pakai template di bagian akhir. Jangan dikosongkan.

---

## 0. Persiapan (WAJIB dibaca semua QA)

### 0.1 Akun login

Password semua user demo: `Demo1234!` — admin: `admin` / `admin123`

| User | Modul | Cocok untuk |
|---|---|---|
| `sales1` | masters (read), sales (write), reports (read) | QA 1 |
| `purch1` | masters (read), purchase (write) | QA 2 |
| `gudang1` | masters (read), inventory (write) | QA 3 |
| `keu1` | journal (authorize), reports (authorize) | QA 4, 5 |
| `admin` | semua (level penuh) | QA 6 + cadangan |

> Level akses: 1 = Lihat saja, 2 = Simpan & hapus, 3 = Bisa otorisasi.
> **Kalau tombol "Otorisasi" tidak muncul padahal langkah minta otorisasi, login pakai `admin` dan catat di tiket** (itu kemungkinan bug level akses).

### 0.2 Data demo yang tersedia (pakai ini, jangan bikin baru kecuali diminta)

| Jenis | Data |
|---|---|
| Customer | `PT MAJU JAYA`, `CV SENTOSA RIADY` |
| Vendor | `PT SUMBER REZEKI`, `CV BAHAN TEMAN` |
| Item + harga jual | Beras Pandan Wangi 5kg / **68.000** · Gula Pasir Premium 1kg / **16.500** · Minita Minyak Goreng 2L / **34.000** · Tepung Terigu Segitiga 1kg / **12.500** · Telur Ayam Negeri 1kg / **28.500** |
| Gudang | `Gudang Utama (WH001)`, `Gudang Cabang (WH002)` |
| Payment terms | `TRM01 — Tunai / COD` |
| Departemen | `Operasional (DP001)` |
| Akun GL penting | 1101 Kas · 1102 Bank · 1103 Piutang · 1104 Persediaan · 2101 Hutang · 2102 PPN · 3101 Modal · 4101 Pendapatan · 5101 HPP |

### 0.3 Aturan main

1. **Prefix data buatan sendiri: `TST-QAn-`** (contoh item `TST-QA3-SOYU 2L`) biar nggak tabrakan antar QA.
2. **JANGAN hapus dokumen hasil seed** (nomor 00001–00011) — itu bahan QA 4/5.
3. Tanggal input pakai tanggal hari itu kecuali disebut lain.
4. Nama tombol penting: **"Buat Dokumen"** → dialog → **"Simpan & Buka Detail"** (halaman detail terbuka otomatis untuk tambah baris) → **"Tambah Detail"**. Otorisasi ada di halaman detail: **"Otorisasi" / "Batal Otorisasi"**.
5. Badge status: hijau **"Otorisasi"**, kuning **"Belum Otorisasi"**, merah **"Nonaktif"**. Dokumen yang sudah "digunakan" (misal quotation yang sudah jadi SO) hilang dari picker default.
6. Catatan: halaman dokumen **tidak punya tombol print — hanya "Export" (xlsx)**.

### 0.4 Urutan pengerjaan

```
QA 3 (master + stok dasar) ──► QA 1 & QA 2 (flow dokumen) ──► QA 4 (jurnal/payment) ──► QA 5 (laporan)
QA 6 bisa jalan paralel dari awal (setup/login/assets), KECUALI langkah tutup periode → paling terakhir.
```

---

## QA 1 — Flow Penjualan (login: `sales1`)

Alur utuh: Quotation → SO → DO → Invoice → Lunas → Retur.

| # | Halaman / Aksi | Data yang Diisi | Hasil yang Harus Terlihat (Expected) | PASS | INVALID |
|---|---|---|---|---|---|
| 1.1 | `/sales/quotations` → "Buat Dokumen" | Quotation Date = hari ini · Customer = PT MAJU JAYA · Payment Terms = TRM01 | Nomor quotation terisi otomatis, halaman detail terbuka, badge awal "Belum Otorisasi" | ☐ | ☐ |
| 1.2 | (detail) "Tambah Detail" baris 1 | Item = Beras Pandan Wangi 5kg · Quantity = 10 · Price = 68000 | TotalPrice otomatis **680.000** tanpa diketik | ☐ | ☐ |
| 1.3 | "Tambah Detail" baris 2 | Item = Gula Pasir Premium 1kg · Quantity = 20 · Price = 16500 | TotalPrice **330.000** · header Subtotal/Grand Total = **1.010.000** | ☐ | ☐ |
| 1.4 | Klik "Otorisasi" | — | Badge → "Otorisasi" · form jadi read-only | ☐ | ☐ |
| 1.5 | `/sales/orders` → "Buat Dokumen" | Sales Quotation No. = nomor langkah 1 · Order Date = hari ini · PO Number = TST-PO-QA1 | Baris Beras+Gula **terkopi otomatis** (notice "X/Y baris disalin dari …") · quotation jadi tidak muncul di picker | ☐ | ☐ |
| 1.6 | (detail SO) isi gudang | Warehouse = Gudang Utama di tiap baris · lalu "Otorisasi" | Totals sama dengan quotation (1.010.000) · badge Otorisasi | ☐ | ☐ |
| 1.7 | `/sales/delivery-orders` → "Buat Dokumen" | Sales Order No. = SO langkah 5 · Date = hari ini | Baris terkopi dari SO (ada kolom "SO Total Price") · tanpa field harga manual | ☐ | ☐ |
| 1.8 | (detail DO) cek & "Otorisasi" | Warehouse = Gudang Utama | Muncul pesan **"Mutasi stok dicatat: 2 baris."** = stok gudang sudah dipotong. Kalau pesannya malah "Dokumen diautorisasi." berarti stok **belum** dipotong (dokumen kemungkinan sudah diotorisasi sebelumnya) → catat INVALID | ☐ | ☐ |
| 1.9 | `/inventory/stock`, cari "Beras" | — | Stok Gudang Utama **berkurang 10** dibanding sebelum otorisasi | ☐ | ☐ |
| 1.10 | `/sales/invoices` → "Buat Dokumen" | Invoice Date = hari ini · Customer = PT MAJU JAYA · Reference Form Type = DO · Reference Form No. = DO langkah 7 | Baris terkopi · Jatuh Tempo otomatis (hint "Pembayaran dalam N hari") | ☐ | ☐ |
| 1.11 | (detail invoice) aktifkan PPN | Vat (%) = 11 · Include PPN dicentang | TotalVat/baris PPN otomatis = 11% × total · Grand Total ≈ **1.121.100** (PPN ditagihkan = naik ke total; kalau Include PPN tidak dicentang, PPN tidak ditagihkan dan total = subtotal − diskon) · kolom **Cost/HPP** per baris terisi otomatis (qty × harga rata-rata item) | ☐ | ☐ |
| 1.12 | Klik "Otorisasi" invoice | — | Message **"Jurnal GL JINV otomatis diposting."** · panel Status Pembayaran = "Belum Lunas" · panel "Jurnal Terkait → Lihat Jurnal" muncul | ☐ | ☐ |
| 1.13 | Klik "Lihat Jurnal" | — | Terbuka jurnal JIV: Piutang 1103 debit = Grand Total; Pendapatan 4101 kredit; PPN 2102 kredit; HPP 5101 debit / Persediaan 1104 kredit (= Σ kolom Cost/HPP, contoh data ini **707.000**) · total Debit = Kredit | ☐ | ☐ |
| 1.14 | Klik "Catat Pembayaran" (butuh akun level 3 → switch `keu1`/`admin` kalau tombol tak muncul) | Metode = TUNAI · baris Faktur = invoice ini, sisa penuh | Label picker berbunyi "INV… · sisa Rp …" · total baris bawah sesuai | ☐ | ☐ |
| 1.15 | "Simpan Pembayaran" → "Otorisasi" | — | Badge pembayaran → Otorisasi · kembali ke invoice: pill **"Lunas"** + banner "Invoice lunas — tidak ada sisa tagihan." | ☐ | ☐ |
| 1.16 | `/sales/returns` → "Buat Dokumen" | Sales Invoice No. = invoice langkah 10 · Date = hari ini | Baris invoice terkopi · bisa diedit | ☐ | ☐ |
| 1.17 | (detail retur) ubah qty | Item Beras, Quantity = **2** · Warehouse = Gudang Utama · Isi "Item Cost" → "Otorisasi" | Stok Beras Gudang Utama **bertambah 2** (cek `/inventory/stock`) | ☐ | ☐ |
| 1.18 | `/journal`, filter bulan ini, Cari = nomor invoice | — | Paket JIV + PAY pembayaran langkah 15 terlihat, nominal balance | ☐ | ☐ |
| 1.19 | Sanity (boleh gagal = bug): edit invoice yang sudah Otorisasi; buat DO qty 999.999 > stok | — | Muncul pesan "document is authorized; un-authorize it first" dan "stok item '…' di gudang '…' tidak cukup: saldo …" — kalau bisa tembus tanpa pesan, INVALID | ☐ | ☐ |

---

## QA 2 — Flow Pembelian (login: `purch1`)

Alur utuh: PQ → PO → Receive (2 tahap) → Vendor Bill → Bayar → Retur.

| # | Halaman / Aksi | Data yang Diisi | Hasil yang Harus Terlihat (Expected) | PASS | INVALID |
|---|---|---|---|---|---|
| 2.1 | `/purchase/quotations` → "Buat Dokumen" | Tanggal Quotation = hari ini · Vendor = PT SUMBER REZEKI · Payment Type = TRM01 | Detail terbuka otomatis | ☐ | ☐ |
| 2.2 | "Tambah Detail" baris 1 | Item = Beras · Qty = 50 · Harga Satuan = 47.600 | Total Harga otomatis 2.380.000 | ☐ | ☐ |
| 2.3 | "Tambah Detail" baris 2 | Item = Minita Minyak Goreng 2L · Qty = 30 · Harga Satuan = 23.800 | Total Harga 714.000 · Subtotal header = **3.094.000** | ☐ | ☐ |
| 2.4 | "Otorisasi" PQ | — | Badge Otorisasi | ☐ | ☐ |
| 2.5 | `/purchase/orders` → "Buat Dokumen" | No. Quotation = PQ langkah 1 · Tanggal PO = hari ini · Tanggal Pengiriman = +7 hari | Baris terkopi · PQ jadi "digunakan" · kolom "Diterima" = 0 | ☐ | ☐ |
| 2.6 | "Otorisasi" PO | — | Badge Otorisasi | ☐ | ☐ |
| 2.7 | `/purchase/receive-items` → "Buat Dokumen" | Purchase Order = PO langkah 5 · Tanggal Penerimaan = hari ini · baris Beras Qty diubah jadi **30** (sebagian) · Warehouse (WAJIB) = Gudang Utama | Detail tersalin dari PO · qty bisa dikurangi untuk terima sebagian | ☐ | ☐ |
| 2.8 | "Otorisasi" RI #1 | — | Message otorisasi · stok Beras Gudang Utama **+30** · PO: kolom Diterima = 30, jadi status "Sebagian Diproses" (masih bisa dipilih lagi) | ☐ | ☐ |
| 2.9 | `/purchase/receive-items` → RI #2 dari PO yang sama | Beras sisa 20 · Minita 30 · Warehouse = Gudang Utama → "Otorisasi" | Stok Minita +30 · PO penuh → tidak muncul lagi di picker default | ☐ | ☐ |
| 2.10 | `/inventory/stock` | cari Beras, Minita | Bertambah sesuai total diterima (50 & 30) — HPP rata-rata item berubah (moving average), catat angkanya buat QA 5 | ☐ | ☐ |
| 2.11 | `/purchase/invoices` → "Buat Dokumen" | Tanggal Invoice = hari ini · Vendor = PT SUMBER REZEKI · Tipe Referensi = Receive Item · No. Referensi (PO/RI) = RI #2 · No. Invoice Vendor = FTR-001/2026 | Baris & harga tersalin dari PO (bukan diketik manual) | ☐ | ☐ |
| 2.12 | "Otorisasi" invoice beli | — | Message **"Jurnal GL PINV otomatis diposting."** · jurnal: Persediaan 1104 debit / Hutang 2101 kredit | ☐ | ☐ |
| 2.13 | `/payments` tab **"Pembelian (Pembayaran)"** → "Tambah" (login `keu1`/`admin` bila tombol otorisasi tak ada) | Pemasok = PT SUMBER REZEKI · Tanggal = hari ini · Metode = TRANSFER · Akun Kas / Bank = 1102 Bank · Faktur = invoice 2.11 · Jumlah Bayar = penuh | Total baris bawah: "Total pembayaran: Rp … · metode TRANSFER via …" | ☐ | ☐ |
| 2.14 | "Otorisasi" pembayaran | — | Badge Otorisasi · invoice beli jadi **"Lunas"** · jurnal JPAY: Hutang 2101 debit / Bank 1102 kredit | ☐ | ☐ |
| 2.15 | `/purchase/returns` → "Buat Dokumen" | Purchase Invoice = invoice 2.11 · Tanggal Retur = hari ini · baris Beras Qty = 5 · Harga Satuan = 47.600 · Warehouse = Gudang Utama | Harga awal dari invoice, boleh diedit | ☐ | ☐ |
| 2.16 | "Otorisasi" retur | — | Stok Beras **−5** di `/inventory/stock` | ☐ | ☐ |
| 2.17 | Sanity: edit dokumen berstatus Otorisasi | — | Ditolak: "document is authorized; un-authorize it first" | ☐ | ☐ |

---

## QA 3 — Inventory & Master Data (login: `gudang1`, pakai `admin` untuk otorisasi item/master)

| # | Halaman / Aksi | Data yang Diisi | Hasil yang Harus Terlihat (Expected) | PASS | INVALID |
|---|---|---|---|---|---|
| 3.1 | `/inventory/stock` | cari "Gula" · klik satu baris item | Dialog **"Kartu Mutasi"** terbuka: tile Stok sekarang / HPP rata-rata / Nilai persediaan · tabel Tanggal-Saldo Awal-Masuk-Keluar-Saldo Akhir, saldo akhir = stok sekarang | ☐ | ☐ |
| 3.2 | `/inventory/orders` → "Buat Dokumen" | Tanggal Order = hari ini · Gudang = Gudang Utama · Tipe Permintaan = **Purchase Item** | Detail terbuka | ☐ | ☐ |
| 3.3 | (detail) "Tambah Detail" | Item = Telur Ayam Negeri · Tanggal Dibutuhkan = +3 hari · Qty = 20 · Departemen = Operasional | Panel bonus **"Budget Operasional — <bulan>"** muncul (atau pesan "Tidak ada baris budget department ini…") · tidak memblokir | ☐ | ☐ |
| 3.4 | "Otorisasi" Item Order | — | Badge Otorisasi | ☐ | ☐ |
| 3.5 | `/inventory/transfers` → "Buat Dokumen" | Tanggal Transfer = hari ini · Warehouse Asal = Gudang Utama · Warehouse Tujuan = Gudang Cabang | Catat stok Beras kedua gudang dulu dari 3.1 sebagai pembanding | ☐ | ☐ |
| 3.6 | (detail) baris transfer | Item = Beras → field **"Qty Saat Ini" terisi otomatis** dari stok gudang asal · Qty Transfer = 10 → "Otorisasi" | Gudang Utama −10, Gudang Cabang +10 (cek `/inventory/stock`, view per gudang) | ☐ | ☐ |
| 3.7 | "Batal Otorisasi" transfer yang sama → otorisasi ulang | — | Stok kembali persis sebelum transfer, lalu pindah lagi (reversible bersih) | ☐ | ☐ |
| 3.8 | `/inventory/adjustments` → "Buat Dokumen" | Tanggal Adjustment = hari ini · Warehouse = Gudang Cabang · GL Account = 1104 Persediaan | Detail terbuka | ☐ | ☐ |
| 3.9 | (detail) pengurangan | Item = Gula · Tipe Adjustment = **Pengurangan (Reduction)** · Qty Adjustment = 2 → "Otorisasi" | Stok Gula di Gudang Cabang −2 · Qty Saat Ini auto-fill saat pilih item | ☐ | ☐ |
| 3.10 | Adjustment penambahan | Warehouse = Gudang Cabang · Item = Beras · Tipe = **Penambahan (Addition)** · Qty = 3 | Stok Cabang +3 | ☐ | ☐ |
| 3.11 | `/inventory/groupings` → "Tambah Item Grouping" | Biarkan Kode kosong · Unit = KGM · Selling Price = 20.000 · Akun Penjualan / Akun Retur / Akun Diskon = akun leaf GL mana pun · Status Aktif on | Kode auto (ITMGR0000…) · dialog detail "Grouping <kode>" terbuka | ☐ | ☐ |
| 3.12 | (detail grouping) tambah isi | "— cari item —" = Tepung Terigu · Quantity = 10 → "Otorisasi" | Row item tampil · setelah Otorisasi, edit/ditolak → coba ubah, harus diminta "Batal Otorisasi" dulu | ☐ | ☐ |
| 3.13 | `/items` → "Tambah Item" | Nama = **TST-QA3-SOYU 2L** · Tipe Item = Inventory Part · Unit = LTR · Warehouse = Gudang Utama · Stok Awal = 10 · HPP Standar = 9.000 · kode kosong | Kode item auto · Stok Awal tampil sebagai saldo 10 | ☐ | ☐ |
| 3.14 | "Otorisasi" item TST-QA3-SOYU (level 3 / admin) | — | Di halaman record item: kartu **"Jurnal Saldo Awal"** terisi · di `/journal` muncul paket OB/OBI (Dr akun persediaan / Kr Modal) | ☐ | ☐ |
| 3.15 | Item ini muncul di dokumen | `/sales/quotations` baru → baris item: cari "SOYU" | Item authorized bisa dipilih di picker; yang belum otorisasi tidak muncul | ☐ | ☐ |
| 3.16 | Edit item, ubah **"Stok Saat Ini"** | 10 → 15 · simpan | Muncul **Item Adjustment otomatis berstatus otorisasi** (+5) — cek `/inventory/adjustments` — stok jadi 15, bukan edit manual angka | ☐ | ☐ |
| 3.17 | Item jasa | Tambah: Nama = TST-QA3-JASA CUCI · Tipe = **Service** | Kolom Stok di list = "—" · field Stok Awal tidak berlaku | ☐ | ☐ |
| 3.18 | `/customers` → Tambah | Nama = **TST-QA3-TOKE WARUNG** · telepon · area/kodepos diisi · Otorisasi → Batal Otorisasi → Otorisasi lagi | Dialog confirm "Batalkan otorisasi <id>? Data kembali bisa diedit dan dihapus." · pesan "Terautorisasi." / "Otorisasi dibatalkan." | ☐ | ☐ |
| 3.19 | `/vendors` → Tambah | Nama = **TST-QA3-SUPPLIER X** · Contact Person · Otorisasi | Vendor baru muncul di picker Purchase Quotation | ☐ | ☐ |
| 3.20 | `/items/[slug]` TST-QA3-SOYU | klik baris item | Section "Stok" (0 untuk Service/Non-Inventory memang wajar), "Informasi Item", kartu grouping & saldo awal tampil semua | ☐ | ☐ |

---

## QA 4 — Jurnal, Pembayaran & Kas (login: `keu1`)

> Cashbook dan Recon adalah **layar baca-saja** (hasil posting), jadi skenarionya verifikasi angka, bukan input.

| # | Halaman / Aksi | Data yang Diisi | Hasil yang Harus Terlihat (Expected) | PASS | INVALID |
|---|---|---|---|---|---|
| 4.1 | `/journal` | Dari/Sampai = awal s/d hari ini · Kode Jurnal = JINV | Baris kaki jurnal invoice QA 1 tampil · total Debit = total Kredit di halaman | ☐ | ☐ |
| 4.2 | Klik satu baris | — | Entry gaya Odoo: baris **net per akun**, kolom Debit/Kredit, totals seimbang · pill status | ☐ | ☐ |
| 4.3 | `/journal` → "Buat Jurnal" | Tanggal = hari ini · Referensi = TST-BIAYA-LISTRIK · Kode = JU · Keterangan = "Listrik kantor" | "Nomor Jurnal" read-only berbunyi "Otomatis (MJE-…) saat posting" | ☐ | ☐ |
| 4.4 | Isi baris jurnal | "Tambah Baris": baris 1 Akun = 6101/anak akun Beban Listrik, Debit = 150.000 · baris 2 Akun = 1101 Kas, Kredit = 150.000 | Saat Debit diisi, Kredit baris itu otomatis kosong (satu sisi saja) · SearchSelect hanya menampilkan akun leaf | ☐ | ☐ |
| 4.5 | Sengaja tidak balance | ubah baris 2 jadi 100.000 | Banner **"Jurnal belum seimbang — Selisih Rp 50.000"** · tombol "Posting Jurnal" mati · kembalikan ke 150.000 → "Jurnal seimbang" | ☐ | ☐ |
| 4.6 | "Posting Jurnal" | — | MJE-xxxxx muncul di `/journal`, pill "Posted" · stepper Draft → **Diposting** | ☐ | ☐ |
| 4.7 | Reverse MJE tsb | tombol "Reverse Jurnal" | Paket **RVL-**xx dibuat mirror (debit/kredit tertukar) · paket asli pill **"Dibalik"** | ☐ | ☐ |
| 4.8 | "Batalkan Reversal" pada RVL | — | MJE asli kembali berstatus Posted | ☐ | ☐ |
| 4.9 | `/journal/new` → Kode = OB ("Saldo Awal") via tombol "Saldo Awal" | Per Tanggal = awal bulan · Akun Penyeimbang = 3101 Modal · 1 baris: 1101 Kas Debit 100.000 | Jurnal OB ke-posting; muncul di daftar dengan kode OB | ☐ | ☐ |
| 4.10 | `/payments` tab **"Penjualan (Penerimaan)"** → Tambah | Pelanggan = PT MAJU JAYA · Tanggal = hari ini · Metode = TUNAI · Akun Kas / Bank = 1101 | Bila invoice QA1 sudah Lunas, picker Faktur **tidak** menampilkan invoice itu (hanya yang sisa > 0) — catat kalau muncul | ☐ | ☐ |
| 4.11 | Buat penerimaan untuk invoice yang masih ada sisa (pakai hasil QA2 kalau ada, atau invoice baru dari flow QA1) | Faktur = label "INV… · sisa Rp X" · Jumlah Bayar = **50% sisa** · Simpan → "Otorisasi" | Message posting JPAY · invoice tetap "Belum Lunas" dengan sisa berkurang · `total_paid` naik | ☐ | ☐ |
| 4.12 | Coba over-allocate | Jumlah Bayar > sisa → "Otorisasi" | Ditolak: "invoice …: sisa tinggal X — alokasi Y tidak muat" | ☐ | ☐ |
| 4.13 | "Unauthorize" pembayaran 4.11 | — | Sisa invoice kembali persis sebelum pembayaran (rollback bersih) | ☐ | ☐ |
| 4.14 | `/cashbook` | Akun = 1101 · Dari = tanggal 1 bulan ini · Sampai = hari ini · "Muat" | Baris "Saldo Awal per …" · mutasi berjalan: setiap Debit/Kredit ada di kolomnya, kolom **Saldo = running balance** Saldo Awal + Debit − Kredit · footer total sesuai | ☐ | ☐ |
| 4.15 | Cek posting MJE/manual di cashbook | cari baris jurnal dari 4.6 (kalau belum di-reverse) / 4.9 | Nominal & sisi Debit/Kredit konsisten dengan cashbook | ☐ | ☐ |
| 4.16 | Ganti Akun = 1102 | Muat ulang | Hanya mutasi pembayaran metode TRANSFER QA2 yang tampil | ☐ | ☐ |
| 4.17 | `/recon` tab "Penjualan (Piutang)" | — | Satu baris per invoice Otorisasi: Tagihan, Dibayar, **Kurang**, Aging per bucket ("Lancar" / "1-30 hari" / dst) | ☐ | ☐ |
| 4.18 | Klik baris partner → dialog "Rekening Koran — <partner>" | — | Kronologis: Faktur (debit) + Pembayaran (kredit) · Saldo berjalan · saldo akhir = total "Kurang" baris tadi | ☐ | ☐ |
| 4.19 | `/recon` tab "Pembelian (Hutang)" | — | Data hutang QA2 muncul, Kurang berkurang setelah pembayaran 2.14 | ☐ | ☐ |
| 4.20 | `/transactions` | Cari = nomor invoice QA1 · filter "Tipe Transaksi" · tombol "Reset 30 hari" | Hanya transaksi posted; kolom Mutasi merah untuk negatif; tidak error saat kosong | ☐ | ☐ |
| 4.21 | Un-authorize invoice QA1 dari halamannya, cek `/journal` | — | Message "N baris jurnal JINV dibatalkan." · kaki JINV hilang dari daftar (status 0) — otorisasi lagi harus idempotent (tidak dobel posting) | ☐ | ☐ |

---

## QA 5 — Laporan & Dashboard (login: `keu1`)

> Mulai QA5 setelah QA1–4 selesai, karena angkanya diambil dari transaksi mereka.

| # | Halaman / Aksi | Data yang Diisi | Hasil yang Harus Terlihat (Expected) | PASS | INVALID |
|---|---|---|---|---|---|
| 5.1 | `/reports/general-ledger` | Periode bulan ini · jalankan | Per akun ada Debit/Kredit/Saldo · akun 1101 sama dengan saldo akhir cashbook QA4 · tombol Export → xlsx ter-download & terbuka tanpa rusak | ☐ | ☐ |
| 5.2 | `/reports/trial-balance` | Periode bulan ini | **Total Debit = Total Kredit** (balance!) · 1103 Piutang = total "Kurang" Piutang di `/recon` QA4 | ☐ | ☐ |
| 5.3 | `/reports/balance-sheet` | Periode bulan ini | Total ASET = Total PASIVA · angka Persediaan 1104 mendekati Σ Nilai persediaan `/inventory/stock` | ☐ | ☐ |
| 5.4 | `/reports/profit-loss` | Periode bulan ini | Pendapatan = total invoice penjualan PPN-di-luar · HPP dari posting JINV QA1 · ada perbandingan bulanan | ☐ | ☐ |
| 5.5 | `/reports/analytic` | jalankan default | Laporan tampil; baris analytic (dari PO/fee QA2) muncul bila ada | ☐ | ☐ |
| 5.6 | Semua laporan: ganti periode ke bulan lalu & periode kosong | — | Tidak error/blank putih; tabel kosong rapi dengan 0 | ☐ | ☐ |
| 5.7 | `/` Dashboard | bulan = bulan ini | KPI **Kas & Bank** = cashbook 1101 + 1102 · **Piutang / Hutang** = total Kurang `/recon` · **Pendapatan Bulan Ini** = P&L · ada pembanding bulan lalu | ☐ | ☐ |
| 5.8 | Dashboard kartu "Arus Kas" | toggle "Lihat grafik" ↔ "Lihat tabel" | Grafik & tabel isi sama · Masuk/Keluar/Saldo konsisten cashbook | ☐ | ☐ |
| 5.9 | Dashboard "Transaksi Terbaru" → "Lihat Semua" | — | Navigasi ke `/transactions`, entri terbaru = dokumen yang baru QA1–4 posting | ☐ | ☐ |
| 5.10 | Dashboard "Persetujuan & Tugas" | — | Hitungan badge per modul = jumlah dokumen "Belum Otorisasi" di modul itu (cek manual 1 modul) | ☐ | ☐ |
| 5.11 | **[PALING TERAKHIR]** Dashboard "Tutup Periode" | confirm dialog "Tutup periode <X> dan buka periode <Y>?" | Periode naik 1 bulan · coba buat dokumen ber-tanggal bulan yang baru ditutup → ditolak pesan "outside the open accounting period" · **laporkan ke dev untuk buka lagi / lanjut ke bulan berikutnya dengan sengaja** | ☐ | ☐ |
| 5.12 | Semua halaman laporan: resize browser + dark/light | — | Tabel tidak sobak, angka tidak kepotong | ☐ | ☐ |

---

## QA 6 — Setup, User, Login & Aset Tetap (login: `admin`)

| # | Halaman / Aksi | Data yang Diisi | Hasil yang Harus Terlihat (Expected) | PASS | INVALID |
|---|---|---|---|---|---|
| 6.1 | `/login` | password salah → login; form dikosongkan | "invalid username or password" / "username and password required" · login benar → Dashboard · centang "Ingat saya" persist setelah tutup tab | ☐ | ☐ |
| 6.2 | `/setup/users` → "Tambah User" | Username = **tst_qa6** · Password = `qa6test123` · Nama Lengkap · Role = user · Hak Akses Modul: sales = "Lihat saja" | User tersimpan · grid level per modul tersimpan (cek reload) | ☐ | ☐ |
| 6.3 | Password lemah | buat user dgn password < 6 karakter | Ditolak: "username required, password min 6 chars" | ☐ | ☐ |
| 6.4 | Login sebagai `tst_qa6` | buka `/sales/quotations` lalu `/journal` | Quotation hanya-lihat: **tidak ada** tombol "Buat Dokumen" · modul tanpa akses → pesan akses / 403 "(butuh level '…', hubungi admin)" | ☐ | ☐ |
| 6.5 | `/setup/users` → Reset Password tst_qa6 · lalu nonaktifkan/hapus | — | Login dgn password lama gagal, password baru berhasil | ☐ | ☐ |
| 6.6 | `/setup/companies` | buka, cek data PT MEDIAN SEJAHTERA + periode Dari/Sampai | Data seed tampil benar (read-check saja, jangan ubah) | ☐ | ☐ |
| 6.7 | `/setup/warehouses` → Tambah | Nama = **TST-QA6 GUDANG BARU** | Muncul di picker Warehouse di dokumen purchase/inventory; coba hapus setelah kepakai → harus ditolak | ☐ | ☐ |
| 6.8 | `/setup/payment-terms` → Tambah | TRM-QA6 · "Bayar Dalam" = 30 hari · Otorisasi | Muncul di picker quotation · invoice dengan terms ini: Jatuh Tempo auto +30 hari | ☐ | ☐ |
| 6.9 | `/setup/gl-accounts` → "Tambah/Edit Akun" | No. Akun = 6109 · Nama = TST-QA6 Beban Lain · Kelas = Beban · Akun Induk sesuai · Saldo Normal Debit · Status | Akun jadi leaf: bisa dipilih di jurnal manual & grouping GL · akun induk tidak bisa dipakai posting | ☐ | ☐ |
| 6.10 | `/setup/accounts` (Akun Default) | lihat isian; kosongkan 1 → simpan → isi lagi seperti semula | Kosong tampil "— ikut fallback —" · perubahan langsung terasa di jurnal dokumen berikutnya (cek cepat via invoice baru) | ☐ | ☐ |
| 6.11 | `/setup/journals` → Tambah | Kode = TSTJR · Nama = TST-QA6 Jurnal · Tipe = general · isi Akun Default Debit/Kredit | Panel "Akun Awal Item" ada di atas · JournalSelect di form invoice/jurnal menampilkan TSTJR | ☐ | ☐ |
| 6.12 | `/setup/taxes` → Tambah | Kode TST · Tarif = 11 · Akun Pajak Penjualan = 2102 | Bisa dipilih sbg Tax Code/Tax Rate di baris dokumen; TotalVat ikut tarif | ☐ | ☐ |
| 6.13 | `/setup/day-offs` → Tambah Hari Libur | Tanggal = hari kerja bulan ini · checklist weekday → "Otorisasi Semua Hari Libur" → "Batal Otorisasi" | Badge Otorisasi per row sesuai aksi | ☐ | ☐ |
| 6.14 | `/setup/transaction-types` → "Tambah Tipe Transaksi" | Modul Debit/Kredit dipilih (kode auto dari pasangan) · Akun Debit/Kredit · Keterangan = TST-QA6 → "Otorisasi" | Kode auto terisi · edit row yang sudah dipakai jurnal → ditolak "Tipe transaksi sudah dipakai jurnal — tidak bisa diubah/dihapus." (kalau ada) | ☐ | ☐ |
| 6.15 | `/setup/budget` → "Tambah Baris Budget" | Department = Operasional · Bulan = bulan ini · Akun = 6101 · Nominal = 5.000.000 | Di `/inventory/orders` dengan Departemen Operasional → panel "Budget … (info; tidak memblokir pesanan)" tampil | ☐ | ☐ |
| 6.16 | `/setup/asset-types` + `/setup/fiscal-types` | Tambah Tipe Aset (kode maks 3 karakter — cek validasinya) · Tipe Fiskal metode "STL — Garis Lurus", masa manfaat 4 tahun | Tersimpan & bisa dipilih di form aset | ☐ | ☐ |
| 6.17 | `/assets` → "Tambah Aset" | Kode = **FA-QA6-01** · Nama = Laptop QA · Tanggal Perolehan = tgl 1 bulan ini · Mulai Amortisasi = sama · Nilai Perolehan = 10.000.000 · Residu = 1.000.000 · Masa Manfaat = 24 bulan · akun default 1201/1202/6103 | Kolom "Per Bulan" = **375.000** ((10jt−1jt)/24) · NBV awal = 9.000.000 · cek validasi: Kode kosong / > 10 karakter harus ditolak | ☐ | ☐ |
| 6.18 | "Otorisasi" aset → dialog "Otorisasi & Posting" | Sumber Akun Akuisisi = default 1101 Kas | Jurnal **FAS** muncul di `/journal` · Cashbook 1101 berkurang | ☐ | ☐ |
| 6.19 | "Depresiasi Bulanan (Garis Lurus)" | Bulan = bulan ini → preview → "Jalankan" | Preview per aset kolom Akan Diposting = 375.000 · jurnal **DEPR** per aset (Dr 6103 / Kr 1202) · kolom Terkumpul & NBV list bergerak sesuai · detail aset punya "Riwayat Penyusutan (DEPR)" | ☐ | ☐ |
| 6.20 | Jalankan depresiasi bulan yang sama 2× | — | Tidak dobel posting (idempotent / ditolak dengan pesan jelas) | ☐ | ☐ |
| 6.21 | Disposisi aset | Tanggal Disposisi = hari ini · Harga Jual = 0 (dibuang) · Akun Penerima → "Disposisi & Posting" | Status aset berubah · jurnal disposisi muncul | ☐ | ☐ |
| 6.22 | `/assets` → "Import Aset Massal" | file csv 2 aset TST-QA6 | Row masuk tanpa auto-posting (status belum otorisasi) | ☐ | ☐ |
| 6.23 | Tur menu: klik **semua** item sidebar sekali-kali, + setiap halaman list tekan "Export" | — | Tidak ada halaman blank/error/stack; semua xlsx ter-download | ☐ | ☐ |
| 6.24 | `/setup/bank-accounts` → Tambah | No. Rekening = 999-000 · Pemilik = PT MEDIAN SEJAHTERA · Jenis = Giro · Saldo Awal = 1.000.000 | Tersimpan; saldo awal OB department/akun terkait muncul di cashbook/laporan (cek sekilas) | ☐ | ☐ |
| 6.25 | `/setup/config` (Parameter Sistem) | lihat daftar (mis. SALES_AUTO_CLOSE) — jangan ubah nilai | Halaman load tanpa error; dialog tambah/edit punya field Kode/Deskripsi/Angka 1-2/Teks 1-2/Desimal 1 | ☐ | ☐ |

---

## Template Tiket Bug (wajib format ini)

```
[QA<n>] <Judul singkat — halaman & aksi>
Halaman  : /sales/invoices
Akun     : sales1
Langkah  : 1) ... 2) ... 3) ...
Input    : Quotation No. 00012, Item Beras, Qty 10, Price 68000
Expected : ...
Actual   : ... (error message / perilaku)
Screenshot: [lampir]
Nomor dokumen terkait: SO 00007, JIV-00003
```

## Perilaku wajar aplikasi — JANGAN dilaporkan sebagai bug

- **Retur boleh melebihi qty invoice** dan **Receive Item boleh melebihi qty PO** (tidak ada cap qty — by design saat ini).
- Pill **"Lunas"/"Belum Lunas"** dihitung dari `grand_total vs total_paid`, bukan status tersimpan.
- **Cashbook, Recon, Transactions, Laporan = layar baca-saja** — tidak ada tombol input di sana.
- Dokumen hanya bisa **Export xlsx**, tidak ada print; Import hanya ada di Jurnal & Aset.
- `/transactions` dibatasi 500 baris paling baru.
- Stok item Service/Non-Inventory memang selalu 0 / "—".
- Picker master default hanya menampilkan data **Aktif + Otorisasi**; dokumen "sudah digunakan" (kode status 4/5) hilang dari picker.

## Rekap Harian

| QA | Area | Skenario jalan | PASS | INVALID | Tiket dibuka |
|---|---|---|---|---|---|
| 1 | Flow Penjualan | 19 | | | |
| 2 | Flow Pembelian | 17 | | | |
| 3 | Inventory & Master | 20 | | | |
| 4 | Jurnal, Payment, Kas | 21 | | | |
| 5 | Laporan & Dashboard | 12 | | | |
| 6 | Setup, User, Aset | 25 | | | |
