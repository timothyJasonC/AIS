# Bab 8 — Laporan Keuangan & Tutup Buku

Bab ini membahas menu **Laporan**: empat halaman (Laporan Neraca, Laba Rugi, Neraca Saldo, Analitik Pembelian) plus wizard **Tutup Buku Tahunan**. Semua angka laporan diambil dari satu sumber yang sama: jurnal GL (`master_transaksi`) yang dibukukan modul lain — invoice penjualan/pembelian, pembayaran, penyusutan aset, jurnal manual ([bab 9](./09-korelasi-antar-modul)). Tidak ada "buku kedua": kalau jurnalnya benar, laporannya pasti ikut benar. Dokumen yang **belum diotorisasi** atau yang jurnalnya sudah dibatalkan tidak ikut dihitung sama sekali.

Bab ini ditulis untuk staf kantor tanpa latar belakang akuntansi — tiap laporan disertai cara membacanya dan contoh angka sederhana.

## Di mana membukanya

Menu sidebar **Laporan** berisi empat halaman:

| Menu | Alamat | Isi singkat |
|---|---|---|
| Laporan Neraca | `http://localhost:3000/reports/balance-sheet` | Posisi harta perusahaan & dari mana dananya datang, per satu tanggal |
| Laba Rugi | `http://localhost:3000/reports/profit-loss` | Pendapatan dikurangi biaya, akumulasi sejak 1 Januari |
| Neraca Saldo | `http://localhost:3000/reports/trial-balance` | Daftar saldo SEMUA akun rincian per rentang tanggal; di halaman inilah tombol **Tutup Buku Tahunan** berada |
| Analitik Pembelian | `http://localhost:3000/reports/analytic` | Janji beli (Purchase Order) vs realisasi tagihan (Purchase Invoice) per Analytic Account |

Sisi backend: `be/app/routers/reports.py` (Neraca, Laba Rugi, Analitik, drill-down) dan `be/app/routers/trial_balance.py` (Neraca Saldo + tutup buku). Rendering file export ada di `be/app/reports_export.py`.

Semua halaman ini dijaga modul akses **`reports`** (label "Laporan Keuangan & Tutup Buku" di halaman Users — lihat [bab 0](./00-mulai-cepat.md)). Tangga hak aksesnya read < write < authorize ([bab 1](./01-setup-akuntansi.md)):

| Level | Yang bisa dilakukan di menu Laporan |
|---|---|
| `read` | Membuka keempat halaman, melihat angka, **export PDF/Excel**, memuat Preview tutup buku |
| `write` | Tidak ada tambahan — laporan hanya dibaca, angkanya tidak bisa diubah dari sini |
| `authorize` | **Tutup Buku** dan **Unpost** jurnal penutup — satu-satunya aksi tulis di menu ini |

Kenapa tutup buku butuh `authorize`: jurnal penutup memindahkan Laba/Rugi setahun ke akun Laba Ditahan — sekuat wewenang mengotorisasi jurnal, karena mengubah angka modal (lihat komentar aturan di `be/app/core/access.py`). Backend menuntut level `authorize` untuk setiap API yang jalurnya memuat `/closing/`; di layar, tombol "Tutup Buku"/"Unpost" disembunyikan bila level Anda < 3. Tapi penjaga sejati tetap backend — bukan tombolnya.

**Semua laporan scoped ke company aktif** (login company switcher, [bab 0](./00-mulai-cepat.md)). Header setiap lembar laporan menampilkan `nama_kantor` company yang sedang aktif + "Kode company"-nya, dan file PDF/Excel mencetak nama company yang sama — jadi pindah company = angka laporan ikut pindah. Cabang TIDAK membatasi laporan: jurnal dan laporan dihitung level company (cabang hanya penanda pembuat dokumen), sehingga angka antar halaman selalu nyambung.

## Cara baca: Laporan Neraca

**Neraca (Balance Sheet) = foto kekayaan perusahaan pada satu tanggal.** Pertanyaan yang dijawab: "perusahaan saya punya apa saja, dan uangnya dari mana?" Formatnya gaya buku besar ala Odoo (baris per akun, bisa di-expand).

**Filternya satu tanggal saja**: kolom "Sampai Tanggal (akumulasi 1 Januari)". Default hari ini. Angka yang muncul = saldo kumulatif sejak perusahaan berdiri SAMPAI tanggal itu; kolom Debit/Kredit hanya merangkum mutasi sejak 1 Januari tahun tanggal tersebut. Contoh: isi `2026-11-30` → Saldo = posisi per 30 Nov 2026 (termasuk saldo tahun-tahun sebelumnya), Debit/Kredit = gerak Januari–November 2026.

Lembar dibagi tiga seksi (label backend: ASET, KEWAJIBAN, MODAL):

- **Aset** = harta: kas, uang yang dipinjamkan ke customer (piutang), stok barang, peralatan.
- **Kewajiban** = utang: tagihan vendor yang belum dibayar, PPN yang belum disetor.
- **Modal** = uang pemilik + laba yang belum dibagi.

Aturan wajib yang membuat neraca bisa dibaca: **Total Aset = Total Kewajiban + Modal** ("harta selalu sama dengan sumber dananya"). Pojok kanan atas menampilkan badge hijau **"Neraca seimbang"** atau merah **"Neraca TIDAK seimbang"** — ini tombol cek otomatis backend (selisih boleh ≤ 0,51 rupiah karena pembulatan sen).

Satu baris khusus ada di seksi Modal: **"Laba Tahun Berjalan (belum ditutup)"** (kode akun `0000`). Ini laba bersih tahun ini yang belum dipindah ke Laba Ditahan — baris penyeimbang tanpa mutasi sendiri (kolom Debit/Kredit-nya kosong). Setelah Anda tutup buku ([bagian Tutup Buku](#tutup-buku-tahunan-periode)), baris ini menjadi 0 dan angkanya pindah ke akun Laba Ditahan.

Akun "lawan" ditampilkan **negatif (merah)** di dalam seksinya, bukan dipindah ke seksi lain. Contoh paling umum: **Akumulasi Penyusutan** (`1202`) muncul sebagai angka minus di dalam Aset — meaning: nilai peralatan sudah "dimakan" penyusutan sekian (lihat [bab 7](./07-aset-tetap.md)).

### Contoh angka sederhana

Perusahaan baru memakai COA bawaan ([bab 1](./01-setup-akuntansi.md)). Tiga kejadian selama Januari–November 2026: pemilik setor modal tunai 500.000; terbit invoice penjualan 1.000.000 (HPP barang terjual 600.000); gaji dibayar tunai 300.000. Neraca per 30 Nov 2026 akan membaca kira-kira:

| Seksi | Akun | Saldo | Dibaca awam |
|---|---|---:|---|
| Aset | Kas (1101) | 200.000 | modal 500rb − gaji 300rb |
| Aset | Piutang Dagang (1103) | 1.000.000 | invoice belum dilunasi customer |
| Aset | Persediaan Barang (1104) | −600.000 | stok keluar karena terjual (HPP) |
| Aset | **Total Aset** | **600.000** | |
| Kewajiban | — | 0 | tidak ada utang |
| Modal | Modal Pemilik (3101) | 500.000 | setoran pemilik |
| Modal | Laba Tahun Berjalan (belum ditutup) | 100.000 | 1.000.000 − 600.000 − 300.000 |
| Modal | **Total Kewajiban dan Modal** | **600.000** | **= Total Aset → "Neraca seimbang"** |

Kalau badge merah muncul, jangan panik — cek dulu apakah ada jurnal debit/kredit yang tidak seimbang atau akun posting di luar COA; laporan tidak pernah "salah hitung", yang ada sumber jurnalnya tidak beres.

## Cara baca: Laba Rugi

**Laba Rugi (Profit & Loss) = cerminan kinerja, bukan posisi.** Pertanyaan yang dijawab: "sejak awal tahun sampai tanggal yang dipilih, perusahaan untung atau rugi berapa?" Sama seperti Neraca, filternya satu tanggal ("Sampai Tanggal (akumulasi 1 Januari)") — jadi laba Rugi selalu **akumulasi 1 Januari s.d. tanggal itu**, bukan per bulan. Untuk melihat angka satu bulan saja, bandingkan laporan per akhir bulan ini dikurangi laporan per akhir bulan lalu (dashboard juga punya tile "Laba bulan ini" yang menghitung selisih itu otomatis).

Tiga seksi, dibaca seperti tangga dari atas ke bawah:

1. **PENDAPATAN** (kelas akun 4) — hasil penjualan/pendapatan lain.
2. **HARGA POKOK PENJUALAN** (kelas 5) — modal murni barang/jasa yang terjual.
3. **BEBAN** (kelas 6) — biaya operasional: gaji, listrik, penyusutan, dsb.

Baris ringkasan di bawah (dihitung backend, label layar):

- **Laba Kotor** = Pendapatan − HPP. Menjawab: "jualan saya sehat tidak marginnya, sebelum memikirkan gaji & kantor?"
- **Laba Bersih** = Pendapatan − HPP − Beban. Angka untung/rugi sesungguhnya; kalau negatif tampil merah (rugi).

Kolom per baris akun sama dengan Neraca: Debit/Kredit = mutasi sejak 1 Januari, **Saldo = selisih net akun itu dalam periode**. Baris akun induk (group, huruf tebal) bisa di-click untuk membuka/sembunyikan akun anak-anaknya.

Lanjutan contoh Neraca di atas, Laba Rugi per 30 Nov 2026:

| Baris | Angka | Dibaca awam |
|---|---:|---|
| Total Pendapatan (4101) | 1.000.000 | omzet kumulasi |
| Total HPP (5101) | 600.000 | modal barang yang laku |
| **Laba Kotor** | **400.000** | margin 40% — cukup sehat |
| Total Beban Operasional (6101) | 300.000 | gaji |
| **Laba Bersih** | **100.000** | angka yang juga muncul sebagai plug di Neraca |

Angka Laba Bersih di halaman ini **selalu sama** dengan baris "Laba Tahun Berjalan (belum ditutup)" di Neraca tanggal yang sama — keduanya dihitung dari akun kelas 4/5/6 yang sama.

## Cara baca: Neraca Saldo

**Neraca Saldo (Trial Balance) = daftar semua akun rincian yang bergerak, beserta saldonya.** Ini laporan "bahan baku" Neraca & Laba Rugi: kalau Anda curiga ada laporan aneh, cek di sini dulu. Bedanya dengan dua laporan sebelumnya: filternya **rentang dua tanggal** ("Dari Tanggal" & "Sampai Tanggal", default 1 Januari s.d. hari ini), dan yang ditampilkan SEMUA akun COA rincian (kelas 1–6) yang punya jejak, bukan per seksi.

Tabelnya tiga kelompok kolom × (Debit, Kredit):

| Kelompok | Artinya (persis definisi backend) |
|---|---|
| **Saldo Awal** (Debit/Kredit) | posisi bersih akun dari SEMUA jurnal aktif **sebelum** "Dari Tanggal" (kosong bila Dari Tanggal dikosongkan → 0) |
| **Periode** (Debit/Kredit) | mutasi murni di dalam rentang [Dari … Sampai] |
| **Saldo Akhir** (Debit/Kredit) | Saldo Awal + mutasi Debit − mutasi Kredit |

Cara membacanya: akun normal-debit (aset, HPP, beban) umumnya berhenti di kolom Debit Saldo Akhir; akun normal-kredit (kewajiban, modal, pendapatan) di kolom Kredit. Saldo negatif tidak ditampilkan sebagai minus — **otomatis dipindah ke kolom lawan** (akun Kas yang tekor jadi muncul di Kredit). Akun tanpa satu pun jejak jurnal di rentang itu tidak muncul sama sekali. Badge **"SEIMBANG"/"TIDAK SEIMBANG"** mengecek tiga pasang total (D = K untuk Saldo Awal, Periode, dan Saldo Akhir; toleransi 0,51 untuk pembulatan sen).

Contoh, rentang 1 Jan – 30 Nov 2026 (kejadian sama dengan contoh Neraca): 1101 Kas Debit 500.000 / Kredit 300.000 → Akhir Debit 200.000; 1103 Piutang Debit 1.000.000 → Akhir 1.000.000; 1104 Persediaan Kredit 600.000 → Akhir Kredit 600.000; 3101 Modal Kredit 500.000; 4101 Pendapatan Kredit 1.000.000; 5101 HPP Debit 600.000; 6101 Beban Debit 300.000. Total Debit = Total Kredit = **2.400.000 → SEIMBANG**.

Tombol **Export** di kanan atas mengunduh **Excel saja** (satu sheet "Neraca Saldo", kolom sama persis dengan layar; nama file `trial_balance_<dari>_<sampai>.xlsx`). Tidak ada tombol PDF di halaman ini, dan drill-down baris jurnal juga tidak ada di sini — pakai halaman Neraca/Laba Rugi untuk itu.

## Cara baca: Analitik Pembelian (Commitment vs Aktual)

**Halaman: Laporan > Analitik Pembelian.** Menjawab: "seberapa besar janji beli
(PO) vs tagihan nyata (faktur) untuk tiap proyek/divisi?" Angkanya diambil
langsung dari dokumen (bukan jurnal), per **Analytic Account** yang Anda tag
di baris PO/PI ([Bab 4 §4.2/4.4](./04-pembelian.md)):

- **Commitment** = total baris item + other fees PO yang sudah diotorisasi,
  tanggal PO dalam rentang filter.
- **Actual** = total baris item + other fees Purchase Invoice (tipe pembelian)
  yang sudah diotorisasi, tanggal faktur dalam rentang.
- **Variance** = Actual − Commitment (positif = vendor menagih lebih dari
  di-PO-kan).

Baris tanpa tag analytic masuk bucket **(belum di-tag)** supaya totalnya tetap
bisa dicek silang ke grand total dokumen. Un-authorize dokumen otomatis
menghilangkannya dari laporan (laporan membaca status, bukan jurnal).
Catat versi ini: Purchase Return belum mengurangi Actual.

## Drill-down: membongkar angka sebuah akun

Di Neraca dan Laba Rugi, baris akun yang punya mutasi bisa dibuka: tampil
baris jurnal akun itu ala buku besar (tanggal, kode transaksi, nomor dokumen,
nominal debit/kredit) — cara tercepat menjawab "kok angkanya segini?" sambil
tetap scoped company yang sama. Dari nomor dokumen di situ Anda lompat ke
dokumen asalnya ([Bab 3](./03-penjualan.md)/[Bab 4](./04-pembelian.md)) atau
ke entri jurnal ([Bab 6](./06-transaksi-keuangan.md)).

## Filter & export

- **Neraca & Laba Rugi**: satu tanggal akhir; akumulasi 1 Januari s.d. tanggal
  itu. Export **PDF dan Excel** (`neraca_<tanggal>.`, `laba_rugi_<...>.`).
- **Neraca Saldo**: rentang Dari–Sampai; export **Excel** saja
  (`trial_balance_<dari>_<sampai>.xlsx`).
- **Analitik**: rentang tanggal; export tersedia.
- Semua file export memakai **nama company aktif** di kepala laporan — angka
  layar dan file selalu identik.

## Tutup Buku Tahunan (Periode)

Tutup buku = memindahkan Laba/Rugi satu tahun buku ke **Laba Ditahan**,
sehingga laporan tahun itu "terkunci rapi" dan Laba Tahun Berjalan di Neraca
kembali nol untuk tahun berikutnya. Halaman: **Neraca Saldo**, tombol
**Tutup Buku Tahunan** (butuh level **Bisa otorisasi** di modul laporan —
setara wewenang otorisasi jurnal).

Langkah (wizard):

1. Pilih **tahun** buku (mis. 2025). Preview menampilkan net per akun Laba
   Rugi (kelas 4/5/6) dan total Laba/Rugi-nya.
2. Sistem memeriksa **gerbang**: semua baris **Budget Department** dan **OB
   Department** harus sudah diotorisasi. Kalau belum, tutup buku ditolak:
   `Tutup buku ditolak — masih ada data setup BELUM diotorisasi: Budget
   Department (n baris), OB Department (m baris). Otorisasi dulu lewat menu
   Setup > Budget Department / OB Department (atau hapus barisnya).`
3. Pilih akun Laba Ditahan (default `3102`).
4. Konfirmasi. Sistem memposting satu paket jurnal **JCL** (nomor dokumen
   `JCL-<tahun>`, tanggal 31 Des tahun itu — atau hari ini bila tahun
   berjalan): pendapatan di-debit, beban di-kredit, selisihnya ke Laba
   Ditahan. Pesan: `Tahun <tahun> ditutup: Laba/Rugi <jumlah> dipindah ke
   3102 Laba Ditahan`.

Buka kembali (mis. ketemu koreksi): tombol **Unpost** membatalkan seluruh
leg JCL tahun itu (`<n> baris jurnal JCL-<tahun> dibatalkan`) — lalu
bisa ditutup ulang. Menutup tahun yang sudah tertutup langsung ditolak:
`Tahun <tahun> sudah ditutup (jurnal JCL-<tahun>) — unpost dulu`. Tahun
tanpa satu pun mutasi Laba Rugi juga ditolak (`tidak ada yang ditutup`).

Catatan periode: aplikasi juga membuka **jendela tanggal input** (tanggal
dokumen harus jatuh di window yang terbuka; lihat error
`... is outside the open accounting period ...` di [Bab 3](./03-penjualan.md)).
Jendela ini ber beda dari tutup buku tahunan: yang pertama mengunci TANGGAL
input, yang kedua memindah LABA.

## Kesalahan umum

| Pesan | Sebab | Solusi |
|---|---|---|
| `Neraca TIDAK SEIMBANG` (badge merah) | Sumber jurnal tidak balance — biasanya posting manual di luar aplikasi | Buka Neraca Saldo → cari akun ganjil → perbaiki dengan jurnal pembalik ([Bab 6](./06-transaksi-keuangan.md)) |
| Laporan kosong padahal sudah ada transaksi | Dokumen belum diotorisasi, atau company aktif salah | Otorisasi dokumen; cek switcher company ([Bab 0](./00-mulai-cepat.md)) |
| `Tahun ... sudah ditutup (jurnal JCL-...) — unpost dulu` | Tutup buku dua kali | Unpost dulu bila memang perlu koreksi |
| `Tutup buku ditolak — masih ada data setup BELUM diotorisasi` | Baris Budget/OB Department belum sah | Otorisasi di Setup > Budget Department / OB Department ([Bab 2](./02-master-data-operasional.md)) |
| `invalid date: ... (use yyyy-mm-dd)` / `'from' must be <= 'to'` | Format/rentang filter | Pakai `yyyy-mm-dd`, Dari ≤ Sampai |
| Export tidak muncul | Popup blocker | Izinkan download; nama file di tab |

## FAQ & tips

- **Mulai tiap pagi**: cek Dashboard (tile belum diotorisasi) → otorisasi
  dokumen → Neraca/Laba Rugi hari ini sudah mencerminkan semuanya.
- **Angka "Laba Tahun Berjalan" tiba-tiba besar/kecil**: normal — angka itu
  Laba Rugi kumulatif yang belum di-closing. Setelah tutup buku ia nol lagi.
- **Ingin laporan bulanan**: Laba Rugi = kumulatif 1 Jan; selisih dua tanggal
  akhir bulan = angka bulan itu (tile dashboard "Laba bulan ini"
  menghitungnya untuk Anda).
- **Pindah company saat menganalisis**: header semua laporan selalu menyebut
  nama company — jangan bandingkan angka dua company tanpa sadar.
- **Audit trail**: drill-down baris akun → nomor dokumen → dokumen asal;
  rantai tidak pernah terputus karena semua posting memakai satu mesin
  jurnal ([Bab 09](./09-korelasi-antar-modul.md)).
