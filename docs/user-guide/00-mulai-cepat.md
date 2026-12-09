# Bab 0 — Mulai Cepat (Getting Started)

Bab ini memperkenalkan aplikasi BeMediOn dari nol: cara masuk, bentuk layar, cara
pindah company, cara admin membuat user dan mengatur hak akses, serta urutan
pengisian data pertama kali. Baca bab ini dulu sebelum bab lain — semua bab
lain memakai istilah dan pola yang dijelaskan di sini.

## Apa itu BeMediOn

BeMediOn adalah aplikasi perkantoran terpadu (ERP) sederhana untuk mencatat:

- **Penjualan** — penawaran ke customer, order, pengiriman, faktur, retur;
- **Pembelian** — penawaran vendor, purchase order, penerimaan barang, tagihan vendor, retur;
- **Inventory** — stok barang di gudang, transfer antar gudang, penyesuaian stok;
- **Keuangan** — jurnal umum, pembayaran, buku kas & bank, rekonsiliasi piutang/utang;
- **Aset tetap** — registrasi aset dan penyusutan bulanan;
- **Laporan** — neraca, laba rugi, neraca saldo, analitik pembelian, tutup buku.

Semua modul saling terhubung: satu dokumen penjualan yang diotorisasi langsung
membuat jurnal akuntansi dan/atau pergerakan stok secara otomatis. Anda tidak
perlu mengetik jurnal dua kali. Detail korelasinya ada di
[Bab 9 — Korelasi Antar Modul](./09-korelasi-antar-modul.md).

Istilah "company" di aplikasi ini berarti **perusahaan/buku besar terpisah**
(ala Odoo). Satu installation bisa menampung beberapa company, dan datanya
terpisah total antar company.

## Masuk aplikasi (login)

1. Buka alamat aplikasi di browser (contoh di mesin pengembangan:
   `http://localhost:3000`; untuk produksi tanya admin Anda).
2. Halaman pertama adalah halaman **Masuk** dengan dua kolom:
   - **Username** — nama pengguna yang diberikan admin;
   - **Password** — kata sandi.
3. Klik tombol **Masuk**.

Kalau username/password salah, aplikasi menampilkan pesan:

> `invalid username or password`

Login pertama kali: user **admin** dibuat otomatis saat aplikasi pertama kali
dijalankan (kredensial default dari konfigurasi server, biasanya
`admin` / `admin123` — lihat `.env` / `docker-compose.yml`). **Segera ganti
password admin setelah login pertama** (menu Setup > Users > Reset Password —
lihat bagian User di bab ini).

Sesi login tersimpan di browser dan punya masa berlaku (default 12 jam,
`JWT_EXPIRE_MINUTES`). Setelah kedaluwarsa, aplikasi otomatis melempar Anda
kembali ke halaman Masuk — itu normal, bukan error. Tombol **Keluar** ada di
bawah sidebar untuk keluar manual.

## Bentuk layar

- **Sidebar kiri (gelap)** — menu utama, dikelompokkan: *Dashboard, Master Data,
  Penjualan, Pembelian, Inventory, Transaksi, Laporan, Setup*. Tiap grup bisa
  dibuka/ditutup (klik judul grup). Tombol kecil di header sidebar
  mempersempit menu jadi ikon saja. Di layar kecil (HP/tablet), sidebar jadi
  drawer yang dimunculkan dari tombol menu. Menu yang tidak Anda punya aksesnya
  **tidak muncul sama sekali** — jadi daftar menu tiap orang bisa berbeda.
- **Header atas** — nama **company aktif** (button company switcher), dan
  pencarian cepat.
- **Footer sidebar** — nama Anda + nama company, dan tombol **Keluar**.

## Pindah company

BeMediOn multi-company: semua data (item, customer, dokumen, jurnal, laporan)
terpisah per company. Company aktif menentukan apa yang Anda lihat dan ke mana
data baru disimpan.

1. Klik button nama company di header (ikon gedung).
2. Dropdown menampilkan daftar company aktif (hanya yang `status_aktif = 1`).
3. Klik salah satu — aplikasi reload dan seluruh halaman langsung menampilkan
   data company baru itu.

Semua user boleh melihat daftar company; yang membedakan hanyalah hak akses per
modul. Membuat company baru (sekalian menyiapkan COA & periode otomatis untuk
company itu) dilakukan lewat **Setup > Company** — lihat
[Bab 1 — Setup & Akuntansi](./01-setup-akuntansi.md).

Penting: sebelum mengisi data apa pun, pastikan **company di header adalah company
yang benar**. Data yang tersalah company tidak bisa dipindah lewat layar.

## User dan hak akses

Hak akses BeMediOn punya dua lapis:

1. **Role** pada user: `admin` atau `user`. Admin menembus semuanya (dan menu
   Setup > Users hanya muncul untuk admin). Admin tidak bisa menurunkan
   akses dirinya sendiri — ini sengaja, pengaman agar tidak terkunci.
2. **Level akses per modul** (untuk role `user`), berlaku tangga
   (level tinggi otomatis mencakup yang di bawah):

   | Level | Artinya | Contoh pekerjaan |
   |---|---|---|
   | *(kosong / tanpa akses)* | modul tidak muncul sama sekali | — |
   | **Lihat saja** (`read`) | bisa membuka halaman, mencari, export | manajer yang cuma memantau |
   | **Simpan & hapus** (`write`) | + buat/edit dokumen, import | staf operasional harian |
   | **Bisa otorisasi** (`authorize`) | + tombol Otorisasi/Unauthorize, tutup buku | atasan/verifikator |

Delapan modul yang bisa diatur: `masters` (item/customer/vendor/rekening),
`sales`, `purchase`, `inventory`, `assets`, `journal`, `reports`, `setup`.

Contoh pembagian yang lazim dipakai perusahaan kecil (silakan sesuaikan — ini
hanya contoh):

| Modul | Admin | Manajer | Staf sales | Staf gudang | Kasir |
|---|---|---|---|---|---|
| Master Data | authorize | read | read | write | read |
| Penjualan | authorize | authorize | write | read | read |
| Pembelian | authorize | authorize | — | write | read |
| Inventory | authorize | read | read | write | — |
| Aset Tetap | authorize | authorize | — | — | — |
| Jurnal/Pembayaran | authorize | authorize | — | — | write |
| Laporan & Tutup Buku | authorize | authorize | — | — | read |
| Setup | authorize | read | — | — | — |

Kalau Anda mengklik sesuatu lalu muncul pesan:

> `Anda tidak punya akses modul 'xxx' (butuh level 'yyy', hubungi admin)`

berarti level Anda kurang — minta admin menaikkan lewat halaman Users.

### Membuat user baru (khusus admin)

1. Buka **Setup > Users** (hanya muncul untuk admin).
2. Klik **Tambah User**.
3. Isi: **Username**, **Password** (minimal 6 karakter), **Nama Lengkap**,
   **Role** (user/admin).
4. Simpan. User baru otomatis masuk ke **company yang sedang aktif** di
   header saat Anda membuat user — pindah company dulu bila ingin merekrut ke
   company lain.

Error yang mungkin muncul:

- `username required, password min 6 chars` — kolom kosong / password pendek;
- `username '...' already exists` — nama dipakai, ganti.

### Mengatur level akses modul

1. Di tabel Users, klik tombol **Akses** pada user yang dimaksud.
2. Pilih per modul: **— tanpa akses — / Lihat saja / Simpan & hapus / Bisa otorisasi**.
   Tanpa baris = tanpa akses. Tutup buku dihitung setingkat otorisasi.
3. **Simpan Hak Akses**. Perubahan langsung berlaku (user yang sedang login
   perlu buka ulang/muat ulang halaman untuk melihat efeknya).

User ber-role admin tidak punya dialog ini — aksesnya penuh dan tidak bisa
dibatasi.

### Reset password

Klik **Reset Password** pada user, isi password baru (min. 6 karakter), simpan.
Belum ada halaman "ganti password sendiri" untuk user biasa — mintakan admin.

## Dashboard

Halaman pertama setelah login adalah **Dashboard**. Isinya kartu per modul
**yang Anda punya akses**: jumlah dokumen belum diotorisasi, piutang/utang,
saldo kas, dsb. Tiap kartu bisa diklik dan membawa ke halaman yang bisa
memproses angka itu (misal kartu "belum diotorisasi" membuka daftar dokumen
tempat atasan menekan Otorisasi). Sudut kanan atas tiap kartu menampilkan
level akses Anda pada modul itu. Jika dashboard kosong dan muncul tulisan
"Belum ada modul yang bisa diakses", hubungi admin untuk pemberian akses.

## Urutan pengisian data pertama kali (checklist)

Sehari pertama pakai BeMediOn untuk company baru, isi dulu urut begini
(detil tiap langkah ada di bab yang ditunjuk):

1. **Login sebagai admin** dan pastikan company aktif benar.
2. **(Opsional) Buat company tambahan** — Setup > Company. Setiap company baru
   otomatis dibekali jendela periode pembukuan, **COA standar**, dan tipe
   karyawan standar, jadi siap posting langsung — tinggal dikoreksi/dilengkapi
   kalau perlu. → [Bab 1](./01-setup-akuntansi.md)
3. **Cek/lengkapi COA (GL Account)** — Setup > GL Account. → Bab 1
4. **Setup operasional** — Warehouse, Tax (mis. PPN), Payment Terms, Item Unit,
   Item Category, Bank Account. → Bab 1
5. **Master operasional** — Item, Customer, Vendor, Department, Employee.
   Isi **Stok Awal** pada item inventory di sini. → [Bab 2](./02-master-data-operasional.md)
6. **Buat user & atur level akses** pegawai (bagian "User dan hak akses" di bab ini).
7. Baru mulai transaksi: penawaran/order → pengiriman → faktur → pembayaran.
   → [Bab 3](./03-penjualan.md), [Bab 4](./04-pembelian.md),
   [Bab 5](./05-inventory.md), [Bab 6](./06-transaksi-keuangan.md)

## Import & Export Excel (serba bisa, ada di hampir semua halaman)

Hampir semua halaman daftar punya tombol **Import** dan **Export**:

- **Export** mengunduh apa yang sedang tampil (menghormati filter & pencarian)
  dalam Excel — dipakai juga sebagai **template** untuk import: kolom yang
  muncul di file export adalah kolom yang bisa diisi saat import.
- **Import** selalu **validasi dulu**: aplikasi menampilkan daftar per baris
  (BARU / UPDATE / LEWAT / ERROR beserta sebabnya) sebelum ada satu baris pun
  masuk database. Perbaiki baris ERROR, baru tekan Impor.

Catatan penting: file import **tidak pernah menyentuh database** sampai Anda
menyetujui pratinjau itu — silakan coba-coba, tidak berbahaya.

## Glosarium singkat

| Istilah | Artinya di aplikasi ini |
|---|---|
| **Otorisasi** | "sahkan" dokumen. Dokumen yang belum disahkan belum memengaruhi stok/laporan. Setelah disahkan, sistem otomatis membuat jurnal/pergerakan stok. |
| **Unauthorize / Reverse** | membatalkan pengesahan; jurnal otomatisnya ikut dibatalkan (reverse). Menghapus dokumen yang sudah disahkan umumnya ditutup — gunakan unauthorize/reverse. |
| **COA / GL Account** | Daftar akun pembukuan (Kas, Bank, Piutang, Persediaan, Pendapatan, dll). Semua angka laporan berasal dari akun-akun ini. |
| **Debit / Kredit** | Dua sisi tiap jurnal; totalnya harus selalu sama ("balance"). Aplikasi menolak jurnal tidak seimbang. |
| **Piutang** | Uang customer yang masih harus diterima (dari faktur penjualan). |
| **Utang** | Uang yang masih harus dibayar ke vendor (dari tagihan pembelian). |
| **Posting** | Proses otomatis mengubah dokumen menjadi baris jurnal/stok. |
| **Analytic Account** | Label tambahan pada baris pembelian untuk laporan biaya per proyek/divisi. |
| **ID dokumen** | Nomor urut otomatis per company per jenis dokumen (dari counter), mis. `00042` — alat pencari tercepat di daftar. Jurnal punya "nomor paket" sendiri (MJE-00001, JIV-00001, FAS-00001, dst.). |

## Selanjutnya

- Bab per fitur ada di [README indeks user guide](./README.md).
- Untuk developer: lihat `docs/BACKEND_CONTRACT.md` dan `docs/FRONTEND_CONTRACT.md`
  di folder `remake/docs/`.
