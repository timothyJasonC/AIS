# Bab 2 — Master data operasional

Master data adalah "daftar pihak dan barang" yang dipakai dokumen transaksi:
**Item, Customer, Vendor, Karyawan, Department, Working Area**, plus master
bantuan per company: **Budget Department, Opening Balance Department, dan Hari
Libur**. Tanpa master ini, form penjualan/pembelian tidak bisa diisi.

Hak akses: halaman master data (Item/Customer/Vendor/dsb.) bermodul `masters`;
Budget, OB Department, dan Hari Libur bermodul `setup` (lihat
[Bab 0](./00-mulai-cepat.md)). Semua per company aktif. Pola sama seperti
master Setup ([Bab 1](./01-setup-akuntansi.md)): simpan dulu → **Otorisasi**
(level authorize) → baru dianggap "sah" dipakai luas; Hapus = soft delete.

## 2.1 Item (barang & jasa)

**Master Data > Item.** Satu baris = satu barang/jasa yang bisa dijual,
dibeli, atau dipegang di gudang.

| Field | Wajib | Arti & isi |
|---|---|---|
| Kode Item | — | **otomatis** dari counter; kosongkan saja (ketik manual bisa bentrok `ID already exists.`) |
| ItemName / Nama Item | Ya | nama tampilan di semua dokumen & laporan |
| Tipe Item | Ya | dari katalog: `1` Inventory Part (barang stok), `2` Non Inventory, `3` Service (jasa), `4` Group |
| Stok Awal | — | **hanya saat membuat item**, khusus tipe Inventory Part — lihat kotak di bawah |
| Stok Saat Ini | — | kolom read-only otomatis; mengedit angkanya membuat **adjustment stok otomatis** (bukan sekadar ganti angka) |
| Part Type | — | dari katalog (mis. classification pembelian/langsung) |
| Unit | — | satuan dari Item Unit ([Bab 1 §1.7](./01-setup-akuntansi.md)) |
| Warehouse | — | gudang default item (dipakai transaksi stok) |
| Department | — | penanggung jawab/divisi item |
| HPP Standar | — | harga pokok default untuk dokumen keluar tanpa harga pokok (dasar jurnal HPP) |
| Lead Time | — | hari waktu tunggu pengadaan (info perencanaan) |
| Barcode | — | pencarian cepat |
| Deskripsi | — | keterangan panjang |
| Taxable | — | centang = item kena PPN; tanpa ini faktur tidak memungut PPN sekeras apa pun tax code dipilih |
| Status | — | nonaktif = tidak muncul di pilihan dokumen baru |

**Tipe menentukan perilaku**: hanya **Inventory Part** yang menyentuh gudang.
Item Service/Non-Inventory/Group boleh ikut di DO/RI/Invoice, tapi tidak
menggerakkan stok dan tidak punya saldo.

**Stok Awal (opening balance) saat membuat item** — inilah cara mencatat stok
mula-mula perusahaan (selain [Item Adjustment](./05-inventory.md)):

- Hanya untuk tipe Inventory Part; harga dari HPP Standar.
- Saat item diotorisasi, sistem membuat baris stok awal + jurnal
  `Persediaan 1104 (D) lawan Modal 3101 (K)` — stok dan neraca langsung
  seimbang. Pesan: muncul di log otorisasi.
- Error: `stok awal hanya untuk item tipe Inventory Part`,
  `StokAwal harus angka`. Kolom StokAwal tidak bisa diedit setelah item jadi
  — koreksi lewat adjustment.

**Stok Saat Ini** di form item adalah **jalan pintas penyesuaian**: jika saldo
 ledger 10 lalu Anda ketik 12, sistem membuat adjustment +2 (dokumen
 ITMAJ-like) supaya angka 12 punya jejak, bukan direkayasa. Error:
 `Stok Saat Ini hanya untuk item tipe Inventory Part`,
 `StokSaatIni harus angka`.

## 2.2 Customer

**Master Data > Customer.** Baris = satu pelanggan. Field:

| Grup | Field |
|---|---|
| Identitas | Kode (auto), **Nama** (wajib), telepon, fax, email, website |
| Penagihan | alamat tagih, kodepos, negara, area working, NPWP kalau ada |
| Pengiriman | alamat kirim (berbeda dari tagih; jadi default DO) |
| Default penjualan | discount default %, deskripsi default baris, currency |
| Umum | Deskripsi, Status |

Customer yang sudah dipakai faktur jangan dihapus — nonaktifkan Status saja.
Kode customer adalah kunci pencarian di daftar invoice/piutang.

## 2.3 Vendor

**Master Data > Vendor.** Cermin customer, dipakai Purchase Quotation/Order/
Invoice. Field: Kode (auto), **Nama** (wajib), kontak (telepon, email, PIC /
contact person, website), alamat + kodepos + negara + area, currency default,
diskon pembelian default, Deskripsi, Status. Vendor yang sudah punya tagihan
hidup cukup dinonaktifkan, jangan dihapus.

## 2.4 Karyawan (Employee)

**Setup > Employee.** Data pegawai: nama (wajib), tipe employee (dari
Employee Type — company baru dibekali tipe standar otomatis), alamat, Dati II,
kodepos, negara, telepon/HP, email, Status, Otorisasi. Dipakai sebagai
penanggung jawab/PIC di dokumen dan referensi gaji/analitik; bukan modul gaji
(bayar gaji dicatat lewat [jurnal manual](./06-transaksi-keuangan.md)).
Satu-satunya master tambahan: **Setup > Employee Type** (kode + keterangan).

## 2.5 Department & Working Area

- **Setup > Department** — struktur organisasi: kode, nama, **induk** (pohon),
  kepala departemen, sektor. Dipakai item, OB Department, dan Budget.
- **Setup > Working Area** — area kerja (kode + nama) untuk alamat
  customer/vendor dan dokumen.

## 2.6 Budget Department

**Setup > Budget Dept** — plafon anggaran per department per bulan. Tampilan
grid; baris: department, **year** (4 digit), **month** (1–12), nilai.
Bisa otorisasi per baris atau **Authorize Semua** sekaligus. Error:
`year tidak valid (1900..9999)`, `month harus 1..12`. Budget adalah angka
perencanaan — dia **tidak** memblokir transaksi; dia jadi pembanding di
laporan analitik ([Bab 8](./08-laporan-keuangan.md)).

## 2.7 Opening Balance Department

**Setup > OB Dept** — saldo awal per department (mis. modal awal divisinya).
Field: department, akun GL (leaf), nilai, sisi normal (D/C), dan
**opening_balance_date** (wajib, format `yyyy-mm-dd`). Jurnal awal dibukukan
pada tanggal itu. Error: `opening_balance_date wajib diisi (format yyyy-mm-dd)`.
Sama seperti master Setup lain: baris harus diotorisasi supaya dihitung
laporan; dokumen yang menyentuh periode tertutup tidak boleh mengubahnya.

## 2.8 Hari Libur (Day Off)

**Setup > Hari Libur** — kalender libur/tidak-efektif per company; dipakai
menghitung tanggal jatuh tempo & pengiriman realistis.

- Tambah manual: **tanggal** (wajib, `yyyy-mm-dd`) + keterangan. Error:
  `Tanggal libur wajib diisi (format yyyy-mm-dd)`,
  `Tanggal ini sudah terdaftar sebagai hari libur` (tidak dobel).
- **Generate** (wizard): isi TanggalMulai, lalu **TahunLibur** (setahun penuh)
  atau TanggalAkhir (rentang) — sistem mengisi hari libur sesuai pola
  akhir pekan. 
- Otorisasi per tanggal atau **Authorize Semua**; hapus boleh untuk draft.
- Tidak ada guard keras: tanggal libur tidak menolak transaksi — dia hanya
  informasi kalender bagi manusia yang membaca dokumen.

## Kesalahan umum

| Pesan | Sebab | Solusi |
|---|---|---|
| `ID already exists.` | Kode manual bentrok | Kosongkan, pakai auto |
| `stok awal hanya untuk item tipe Inventory Part` | StokAwal diisi di item jasa | Ubah tipe, atau kosongkan; stok jasa memang tidak dicatat |
| `StokSaatIni harus angka` | Kolom stok berisi teks | Isi angka |
| `Tanggal libur wajib diisi (format yyyy-mm-dd)` / `Tanggal ini sudah terdaftar...` | Kalender libur | Isi tanggal benar; cek daftar dulu |
| `year tidak valid (1900..9999)` / `month harus 1..12` | Budget | Betulkan tahun/bulan |
| `opening_balance_date wajib diisi (format yyyy-mm-dd)` | OB Dept tanpa tanggal | Isi tanggal saldo awal |
| `data not found` | Master milik company lain | Cek company aktif |
| Item/customer sudah dibuat tapi tidak muncul di dokumen | Belum diotorisasi / Status nonaktif | Otorisasi & aktifkan Status |

## FAQ & tips

- **Kode manual atau otomatis?** Otomatis selalu aman; kode manual hanya kalau
  Anda punya kode lama dari sistem lain (hati-hati bentrok).
- **Saldo stok salah?** Jangan edit angka di database — pakai Stok Saat Ini
  (adjustment otomatis) atau [Item Adjustment](./05-inventory.md) supaya ada
  jejak audit.
- **Customer = vendor?** Buat dua master terpisah; sistem tidak punya konsep
  "mitra ganda".
- **Import massal**: semua halaman master punya Import/Export — pola amannya
  Export dulu jadi template ([Bab 0](./00-mulai-cepat.md)).
