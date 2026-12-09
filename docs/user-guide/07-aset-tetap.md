# Bab 7 — Aset Tetap

Modul Aset Tetap mencatat harta jangka panjang perusahaan (kendaraan, mesin, laptop, gedung) beserta penyusutannya. Setiap aset yang diotorisasi otomatis memposting jurnal akuisisi ke pembukuan, lalu setiap bulan Anda menjalankan penyusutan massal yang mengubah sebagian nilai aset menjadi beban. Semua angka dari modul ini langsung mengalir ke Neraca dan Laba Rugi (lihat [bab 8](./08-laporan-keuangan.md)).

Halaman ini halaman kustom (bukan tabel CRUD generik seperti di bab 2): ada tombol Otorisasi, Depresiasi, Disposisi, plus batch Export / Import / Otorisasi Massal.

## Di mana membukanya

- Menu sidebar: **Master Data → Aset Tetap** (alamat `http://localhost:3000/assets`).
- Backend: `be/app/routers/assets.py`, dijaga middleware untuk modul akses **`assets`** di seluruh `/api/assets/*`.
- Klik baris aset mana pun = dialog **Detail Aset Tetap** (nilai buku + riwayat penyusutan per jurnal).

Level akses modul (atur di halaman Users; read < write < authorize — lihat [bab 1](./01-setup-akuntansi.md)):

| Level | Yang bisa dilakukan di halaman ini |
|---|---|
| `read` | Melihat daftar, mencari, membuka detail & riwayat penyusutan |
| `write` | Tambah / Edit / Hapus aset, Import, Export (tombol Export/Import tersembunyi bila level < write), **Jalankan Depresiasi**, **Disposisi** |
| `authorize` | Tombol **Otorisasi** per aset dan **Otorisasi Massal** (backend menagih level `authorize` untuk setiap path yang berakhir `/authorize`) |

Bila wewenang kurang, backend membalas 403 dengan pesan: `Anda tidak punya akses modul 'assets' (butuh level 'authorize', hubungi admin)`. Tombol yang tersembunyi di layar bukan penjaga sejati — middleware backend yang menahan.

## Master terkait

Sebelum memasukkan aset, siapkan:

1. **COA / bagan akun** — aset tetap memakai akun GL: akun aset tetap (mis. `1201 Peralatan`), akumulasi penyusutan (default `1202`), beban penyusutan (default `6103`), sumber akuisisi (default `1101 Kas`), serta laba/rugi disposisi (`4102` / `6102`). Semua akun harus ada di COA kantor Anda, berstatus aktif, dan **bukan akun induk (header)**. Cara menyiapkan COA: [bab 1 — Setup Akuntansi](./01-setup-akuntansi.md).
2. **Tipe Aset** — halaman **Setup → Tipe Aset Tetap** (API `/setup/asset-types`, tabel `setup_fixed_asset_type`). Field: Kode Tipe (maks 3 karakter), Nama Tipe (wajib), Tipe Fiskal (picker ke master fiscal type), Deskripsi. Nilai ini jadi pilihan di field "Tipe Aset" pada form aset.
3. **Tipe Fiskal** — halaman **Setup → Tipe Fiskal Aset** (API `/setup/fiscal-types`, tabel `setup_fixed_asset_fiscal_type`). Field: Kode, Nama (wajib), **Metode Penyusutan** (saat ini hanya satu opsi: `STL — Garis Lurus`), Masa Manfaat dalam **tahun** (hanya data referensi), Deskripsi.

**Korelasi Asset Type ↔ Fiscal Type:** setiap Tipe Aset menunjuk satu Tipe Fiskal. Rantai ini **tidak** dipakai menghitung penyusutan di remake — rumus penyusutan memakai field aset sendiri (masa manfaat **bulan**) dan metode garis lurus saja. Fungsinya: (a) klasifikasi pelaporan, (b) **validasi import massal** — tipe aset yang diisi harus ada di master tipe aset, dan fiscal type yang dirujuknya harus ada di master fiscal type, kalau tidak baris ditolak. Detail metode & periode: bagian Depresiasi di bawah.

## Field pada form "Tambah Aset"

Label persis seperti di layar. Contoh konkret dipakai konsisten: **Mobil Innova, perolehan Rp 200.000.000, residu Rp 20.000.000, masa manfaat 4 tahun = 48 bulan**.

| Label di UI | Wajib | Arti & sumber | Contoh |
|---|---|---|---|
| Kode Aset (ID) — WAJIB diisi manual, maks 10 karakter | Ya | Kode unik per kantor, diketik manual (tidak ada auto-number). Tidak bisa diubah setelah tersimpan | `FA-0001` |
| Nama Aset | Ya | Nama bebas aset | `Mobil Innova` |
| Tanggal Perolehan | Ya | Tanggal aset diterima; jadi tanggal jurnal akuisisi FAS | `2026-01-05` |
| Mulai Amortisasi (kosong = tanggal perolehan) | Tidak | Bulan pertama penyusutan boleh dimundurkan/majukan sendiri | `2026-01-05` |
| Nilai Perolehan (Rp) | Ya | Harga perolehan; harus angka > 0. Awalnya juga disimpan sebagai Nilai Buku (`book_value`) | `200000000` |
| Nilai Residu (Rp, default 0) | Tidak | Nilai sisa perkiraan di akhir masa manfaat; harus < nilai perolehan | `20000000` |
| Masa Manfaat (bulan) | Ya | Umur ekonomis **dalam bulan** (bukan tahun!) — 4 tahun diisi 48 | `48` |
| Departemen | Tidak | Picker departemen aktif (`/setup/departments`) | `OPERASIONAL` |
| Akun Aset Tetap — aset, mis. 1201 Peralatan | Ya | GL akun aset, picker akun COA non-header | `1201` |
| Akun Akumulasi Penyusutan — default 1202 | Tidak | GL akumulasi; kosong = terisi `1202` | `1202` |
| Akun Beban Penyusutan — default 6103 | Tidak | GL beban penyusutan; kosong = terisi `6103` | `6103` |
| Tipe Aset | Tidak | Picker dari master Tipe Aset (lihat Master terkait) | `KEND` |
| Deskripsi | Tidak | Catatan bebas | `Mobil operasional sales` |

Kolom **Nomor Inventaris** (`inventory_number`) ada di API/import tetapi tidak ada di form layar; bila kosong otomatis diisi sama dengan Kode Aset.

Daftar list menampilkan: Kode, Nama Aset, Tgl Perolehan, Nilai Perolehan, **Per Bulan** (nominal susut bulanan terhitung), **Terkumpul** (akumulasi penyusutan dari jurnal), **NBV** (nilai buku = perolehan − terkumpul), dan Status.

## Cara isi langkah demi langkah

Contoh utuh: mencatat Mobil Innova Rp 200 juta, lalu menyusutkannya.

1. **Registrasi aset** — klik **Tambah Aset**, isi field di tabel atas (FA-0001, Mobil Innova, perolehan 200000000, residu 20000000, masa manfaat `48`, akun 1201/1202/6103), lalu **Simpan**. Aset masuk daftar dengan badge **Belum Otorisasi**. Pada tahap ini **belum ada jurnal apa pun** — aset baru tercatat di master.
2. **Otorisasi (jurnal akuisisi)** — klik **Otorisasi** di baris aset. Dialog menjelaskan: `Otorisasi memposting jurnal akuisisi (kode FAS): debit 1201 sebesar Rp 200.000.000 per 2026-01-05, lawan kredit di akun sumber di bawah.` Isi **Sumber Akun Akuisisi (default 1101 Kas)** — misal dibayar dari bank, pilih `1102 Bank`. Klik **Otorisasi & Posting**. Jurnal FAS (paket nomor `FAS-00001`, dst.) terbentuk per tanggal perolehan:

   | Kode | Debit | Kredit | Nominal |
   |---|---|---|---|
   | FAS | `1201 Peralatan` | `1101 Kas` (akun sumber) | 200.000.000 |

   Badge berubah jadi **Otorisasi**; aset kini boleh disusutkan dan didisposisikan.
3. **Depresiasi bulanan** — klik tombol **Depresiasi** (di judul halaman). Pilih **Bulan (YYYY-MM)**, klik **Validasi** → muncul tabel preview per aset: *Per Bulan, Akan Diposting, Terkumpul, NBV Sesudah*, plus badge `FULL bulan ini` bila bulan ini bulan terakhir susut. Klik **Jalankan** (ada konfirmasi `Jalankan penyusutan untuk 2026-01?`). Backend memposting **satu jurnal DEPR per aset** (paket `DEP-00001`, dst.) lalu meng-update Nilai Buku aset:

   | Kode | Debit | Kredit | Nominal |
   |---|---|---|---|
   | DEPR | `6103 Beban Penyusutan` | `1202 Akumulasi Penyusutan` | 3.750.000 |

4. **Ulangi langkah 3 setiap bulan.** Untuk Mobil Innova: nilai susut per bulan = (200.000.000 − 20.000.000) / 48 = **3.750.000**. Setelah 12 bulan: Terkumpul 45.000.000, NBV 155.000.000.
5. **Cek riwayat** — klik baris aset → **Riwayat Penyusutan (DEPR)** menampilkan tanggal, no. paket jurnal (`DEP-…`), keterangan, nominal, dan total akumulasi.

### Aturan main penyusutan (sesuai kode)

- **Metode: hanya garis lurus (straight line)**, bulanan. Fiscal type menyimpan metode sebagai angka `0 = STL`; belum ada metode saldo menurun/unit.
- Nominal bulanan = (nilai perolehan − residu) / masa manfaat bulan, **dibulatkan 2 desimal**. Bulan terakhir memakai **sisa nilai susut**, bukan nominal bulanan penuh, sehingga NBV tidak pernah turun di bawah nilai residu; aset lalu berbadge **FULL**.
- Tanggal posting DEPR = `min(akhir bulan terpilih, hari ini)`.
- **Guard anti-dobel**: satu jurnal DEPR aktif per aset per bulan. Menekan Jalankan dua kali untuk bulan sama → aset yang sudah tersusut bulan itu tidak masuk preview.
- Yang ikut susut hanya aset: berautorisasi, aktif, belum JUAL/DISPOSED, punya masa manfaat ≥ 1 dan nilai susut > 0, tanggal mulai amortisasi ≤ akhir bulan terpilih, dan belum FULL.
- Bulk authorize & import **tidak pernah** menjalankan depresiasi otomatis — selalu lewat tombol Depresiasi (deviasi keselamatan dari sistem lama).

### Disposisi (jual/buang aset)

Klik **Disposisi** pada aset berautorisasi. Isi **Tanggal Disposisi**, **Harga Jual (Rp, 0 = dibuang)**, **Akun Penerima (kas/bank, default 1101)**. Dialog menampilkan proyeksi NBV, harga, dan laba/rugi. Klik **Disposisi & Posting** → jurnal DSP (paket `DSP-…`) melepas aset dari buku. Contoh jual 150.000.000 setelah akumulasi 45.000.000 (NBV 155.000.000 → rugi 5.000.000):

| Kode | Debit | Kredit | Nominal |
|---|---|---|---|
| DSP | `1101 Kas` | `1201 Peralatan` | 150.000.000 |
| DSP | `1202 Akumulasi Penyusutan` | `1201 Peralatan` | 45.000.000 |
| DSP | `6102 Beban Operasional Lain-lain` | `1201 Peralatan` | 5.000.000 |

(Bila harga di atas NBV, keunggulannya dikredit ke `4102 Pendapatan Lain-lain`.) Setelah posting, aset menjadi status **JUAL/DISPOSED** (badge merah `DISPOSED` di layar), Nonaktif, Nilai Buku 0, dan tidak ikut depresiasi lagi.

## Status & aksi

Badge pada kolom Status: `Belum Otorisasi` / `Otorisasi` (hijau), `Nonaktif` (merah), `FULL` (amber, susut penuh), `DISPOSED` (merah).

| Keadaan | Aksi yang tersedia |
|---|---|
| Belum Otorisasi | **Otorisasi**, Edit (ikon pensil), Hapus (soft delete), boleh dicentang untuk **Otorisasi Massal** |
| Sudah Otorisasi | **Unauthorize** (membatalkan otorisasi; semua baris jurnal FAS aset itu di-void — pesan: `Otorisasi dibatalkan, N baris jurnal FAS di-void`), **Disposisi**. Edit & Hapus **terkunci** |
| DISPOSED / JUAL | Hanya klik detail (jejak GL tetap bisa ditelusuri) |

Reverse yang tersedia: **Unauthorize** untuk membatalkan akuisisi (sebelum/penyusutan harus diperbaiki manual bila sudah jalan), dan Depresiasi yang salah diperbaiki lewat modul Jurnal/Transaksi (kode `DEPR`) — tidak ada tombol batal-depresiasi khusus. Hapus aset = *soft delete*: baris disembunyikan, tidak dimusnahkan.

Batch (butuh level seperti di tabel "Di mana membukanya"): **Export** mengunduh daftar hasil filter halaman ini sebagai xlsx; file export bisa diedit lalu di-**Import** balik (header kolom sama, alias Indonesia diterima: `kode aset`, `nama aset`, `tanggal perolehan`, `harga perolehan`, `masa manfaat`, dll.). Import memvalidasi baris per baris — satu baris rusak tidak membatalkan sisanya; hasil: `N aset diimpor, M baris ditolak`, aset baru masuk **BELUM berautorisasi**. **Otorisasi Massal** (centang beberapa aset) memposting jurnal FAS per aset dengan satu sumber akun bersama; error dilaporkan per aset.

## Dampak ke modul lain

Semua jurnal modul ini ditulis lewat penulis GL tunggal (`post_pairs`/`void_legs` di `be/app/core/posting.py`) ke tabel `master_transaksi` sebagai pasangan debit-kredit yang selalu balance. Tabel cermin warisan `history_asset` tidak lagi ditulis remake. Tiga kode transaksi yang lahir dari modul ini:

| Kode | Paket | Kapan | Contoh debit → kredit |
|---|---|---|---|
| `FAS` | `FAS-nnnnn` | Otorisasi aset | 1201 Peralatan → 1101 Kas, 200.000.000 |
| `DEPR` | `DEP-nnnnn` | Jalankan Depresiasi bulanan | 6103 Beban Penyusutan → 1202 Akumulasi Penyusutan, 3.750.000 |
| `DSP` | `DSP-nnnnn` | Disposisi | 1101 Kas / 1202 / 6102 → 1201 (laba ke 4102) |

- **Jurnal & Buku Kas** ([bab 6](./06-transaksi-keuangan.md)): ketiga jurnal di atas muncul di daftar Jurnal/Transaksi dan Buku Kas (ada mutasi kas saat akuisisi & penerimaan disposisi), sehingga ikut rekonsiliasi bank.
- **Neraca** ([bab 8](./08-laporan-keuangan.md)): `1201` menambah aset Rp 200.000.000; `1202` mengurangi nilai aset (setelah 12 bulan: net book value 155.000.000). disposisi menghapus keduanya dari buku.
- **Laba Rugi**: setiap DEPR menambah beban `6103` (contoh 3.750.000 per bulan); disposisi menyentuh `6102` (rugi) atau `4102` (laba).
- **Trial Balance & Jurnal Penutup**: saldo keenam akun di atas ikut neraca saldo; saat tutup buku saldo Laba Rugi dipindah seperti biasa. Kaitan antar modul dirangkum di [bab 9](./09-korelasi-antar-modul.md).

Penting: akuisisi aset **tidak** lewat modul Pembelian (bab 4). Tidak ada PO/Invoice untuk aset — kredit akuisisi ditentukan manual saat Otorisasi (akun sumber). Pembayaran aset ke vendor tidak direkam sebagai tagihan vendor.

## Kesalahan umum

| Pesan error (persis dari kode) | Penyebab | Solusi |
|---|---|---|
| `kode aset (id_fixed_assets) wajib diisi` / `kode aset maksimal 10 karakter` | ID kosong / terlalu panjang | Isi kode unik ≤ 10 karakter, mis. `FA-0001` |
| `ID already exists.` | Kode aset sudah dipakai kantor ini (juga di baris import yang sama) | Ganti kode aset |
| `tanggal perolehan (acquisition_date) wajib diisi` | Tanggal kosong | Isi Tanggal Perolehan |
| `nilai perolehan (acquisition_value) harus angka` / `... harus lebih besar dari 0` | Harga kosong/nol/negatif atau ada huruf | Isi angka murni tanpa pemisah ribuan |
| `nilai residu (residual_value) tidak boleh negatif` / `... harus lebih kecil dari nilai perolehan` | Residu ≥ perolehan | Kecilkan residu (boleh 0) |
| `masa manfaat (useful_life) minimal 1 bulan` | Kosong / 0 / bukan angka | Isi bulan, mis. 48 |
| `akun GL '1299' (akun aset tetap) tidak dikenal untuk kantor ini` | Akun tidak ada di COA kantor | Pilih akun yang ada, atau buat dulu di COA ([bab 1](./01-setup-akuntansi.md)) |
| `akun GL '1200' (akun akumulasi penyusutan) adalah akun induk (header) — pilih akun rincian` | Akun header tidak boleh dipakai posting | Pilih akun rincian, mis. `1202` |
| `aset sudah berautorisasi — batalkan otorisasi dulu untuk mengubah` | Edit aset terotorisasi | Unauthorize dulu, edit, otorisasi ulang |
| `document is authorized; un-authorize it first` | Hapus aset terotorisasi | Unauthorize dulu (jurnal FAS ikut di-void) |
| `aset sudah berautorisasi` | Otorisasi dua kali | Tidak perlu; atau Unauthorize bila sumber akun salah |
| `sumber akun akuisisi tidak boleh sama dengan akun aset tetap` | Akun sumber = akun aset | Pilih kas/bank berbeda (default 1101) |
| `aset belum berautorisasi — otorisasi dulu sebelum disposisi` | Disposisi aset belum FAS | Otorisasi dulu |
| `aset sudah didisposalkan` | Disposisi ulang aset JUAL/DISPOSED | Tidak bisa; aset sudah keluar buku |
| `bulan '2026-13' tidak valid (pakai format YYYY-MM)` | Format bulan Depresiasi salah | Pakai `YYYY-MM` |
| `Tidak ada aset yang memenuhi syarat untuk bulan ini.` (preview kosong) | Semua aset belum diotorisasi / sudah susut bulan itu / FULL / disposal | Cek status badge & jalankan untuk bulan lain |
| `file wajib punya kolom header 'id_fixed_assets' (pakai header hasil /assets/export)` | Header import tidak dikenali | Export dulu, pakai file itu sebagai template |
| `tipe aset 'KND' tidak ada di setup_fixed_asset_type` (saat import) | Tipe aset tidak ada di master | Buat tipe aset di Setup, atau kosongkan kolom |
| `Anda tidak punya akses modul 'assets' (butuh level 'write', hubungi admin)` | Level akses kurang | Admin menaikkan level di halaman Users |

## FAQ & tips

- **Lupa susut satu bulan boleh dikejar?** Ya — jalankan Depresiasi untuk bulan lampau (`YYYY-MM` lama). Tanggal posting otomatis `min(akhir bulan itu, hari ini)`; guard hanya mencegah dobel per aset per bulan.
- **Kenapa masa manfaat dipakai bulan, sedangkan Tipe Fiskal menyebut tahun?** Hitungan remake memakai bulan pada aset (`useful_life`). `estimated_life` fiskal (tahun) hanya data referensi master.
- **Bagaimana mengubah aset yang salah akun/kode setelah diotorisasi?** Unauthorize (jurnal FAS di-void), perbaiki, lalu otorisasi ulang dengan sumber akun benar.
- **Bagaimana dengan periode yang sudah ditutup?** Jalur aset (otorisasi FAS, depresiasi DEPR, disposisi DSP) tidak memeriksa guard periode — jurnal di-post pada tanggal perolehan / akhir bulan terpilih. Karena itu bias jalankan depresiasi per bulan, bukan menumpuk di belakang (tanggal posting DEPR dibatasi `min(akhir bulan, hari ini)`).
- **Aset mau dibuang tanpa dijual?** Disposisi dengan Harga Jual `0` — jurnal DSP melepas 1201 & 1202, selisihnya jadi rugi di `6102`.
- **Cara paling aman mengisi massal:** tombol **Export** → isi baris di Excel → **Import** (cek daftar `Baris ditolak` per nomor baris) → centang semua → **Otorisasi Massal** → jalankan **Depresiasi** untuk bulan berjalan. Import dan bulk authorize sengaja tidak menyusutkan otomatis.
- **Nominal bulanan tidak pas-pasan?** Pembulatan 2 desimal membuat bulan terakhir memakai nilai sisa (preview menandainya badge `FULL bulan ini`), jadi total susut = perolehan − residu persis.
