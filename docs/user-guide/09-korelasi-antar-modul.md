# Bab 9 — Korelasi antar modul

Bab ini bukan manual layar, melainkan **peta besar**: kejadian bisnis apa
membuat jurnal/stok apa, di akun mana, dan nomor apa yang menghubungkannya.
Baca bab ini kalau Anda ingin memahami *dari mana* angka laporan berasal,
atau sedang melacak selisih.

## 9.1 Benang merah: no_register & nomor paket

Setiap dokumen punya **ID/no_register 5 digit per company** (`00042`) dari
counter jenis dokumen, dan setiap posting jurnal punya **nomor paket**
(`JIV-00001`). Di Riwayat Transaksi, kolom `no_register` menunjuk kembali ke
dokumen asal; dari halaman dokumen, nomor paket menunjuk ke jurnalnya. Dengan
dua nomor ini rantai penuh bisa ditelusuki dua arah.

Counter nomor dokumen (per company, 5 digit):

| Modul | Dokumen → prefix | Counter |
|---|---|---|
| Penjualan | quotation `SLQUO` · order `SLORD` · delivery `DLORD` · return `SLRET` | masing-masing sendiri |
| Penjualan/Pembelian | **invoice → `TRINV`** | **satu counter bersama** SI & PI — nomor faktur tidak mungkin kembar |
| Pembelian | quotation `PRQUO` · order `PRORD` · receive `RITEM` · return `PRRET` | masing-masing sendiri |
| Inventory | item order `ITMOR` · transfer `ITMTR` · adjustment `ITMAJ` | masing-masing sendiri |
| Aset tetap | registrasi → paket `FAS-…`, depresiasi `DEP-…`, disposisi `DSP-…` | [Bab 7](./07-aset-tetap.md) |
| Jurnal manual | paket `MJE-00001…` (counter MJEN), kode header `JU`/`OB` | [Bab 6](./06-transaksi-keuangan.md) |
| Tutup buku | paket `JCL-2026` (per tahun) | [Bab 8](./08-laporan-keuangan.md) |

## 9.2 Alur penjualan — apa terjadi di tiap tahap

| Tahap | Stok | Jurnal GL | Nomor paket |
|---|---|---|---|
| Quotation | — | — | `SLQUO-nnnnn` |
| Sales Order | — (komitmen saja) | — | `SLORD-nnnnn` |
| **Delivery Order** (otorisasi) | **keluar** dari warehouse; guard anti stok negatif | — | `DLORD-nnnnn` |
| **Sales Invoice** (otorisasi) | — | `JINV`: D 1103 Piutang / K 4101 Pendapatan (netto) · D 1103 / K 2102 PPN · D 5101 HPP / K 1104 Persediaan (bila total cost terisi) | `JIV-00001` |
| Sales Return (otorisasi) | **masuk** kembali (harga pokok baris retur) | **tidak otomatis** — koreksi piutang/pendapatan via jurnal manual | `SLRET-nnnnn` |
| Pembayaran masuk (otorisasi) | — | `JPAY`: D Kas 1101/Bank 1102 / K 1103 per alokasi | paket JPAY |

Catatan penting: **DO tidak menjurnal, invoice tidak menggerakkan stok** —
karena itu angka persediaan di Neraca hanya "bergerak" lewat invoice
(HPP dan penerimaan pembelian), sementara fisik gudang bergerak lewat DO/RI.
Dua dunia itu ditempelkan oleh moving average, bukan oleh DO.

## 9.3 Alur pembelian

| Tahap | Stok | Jurnal GL | Nomor |
|---|---|---|---|
| Quotation / PO | — | — | `PRQUO/PRORD-nnnnn` |
| **Receive Item** (otorisasi) | **masuk** gudang; harga RI/PO menjadi input **moving average** | — | `RITEM-nnnnn` |
| **Purchase Invoice** (otorisasi) | — | `PINV`: D 1104 Persediaan / K 2101 Hutang (netto) · D 2102 PPN masukan / K 2101 | `JPU-00001` |
| Purchase Return (otorisasi) | **keluar** | **tidak otomatis** — koreksi utang via credit note/jurnal manual | `PRRET-nnnnn` |
| Pembayaran vendor (otorisasi) | — | `JPAY`: D 2101 / K Kas/Bank per alokasi | paket JPAY |

Sama seperti penjualan: RI mengurus jumlah, PI mengurus nilai. Baris PO/PI
boleh ditag **Analytic Account** → laporan Commitment vs Aktual
([Bab 8](./08-laporan-keuangan.md)) tanpa memengaruhi GL.

## 9.4 Dokumen inventory murni (stok saja, tanpa GL)

| Dokumen | Efek stok | GL |
|---|---|---|
| Item Order (`ITMOR`) | tidak ada (perencanaan) | — |
| Item Transfer (`ITMTR`, otorisasi) | keluar gudang A, masuk gudang B — saldo company tetap | — |
| Item Adjustment (`ITMAJ`, otorisasi) | naik/turun langsung per gudang (stock opname, barang rusak) | — |

Nilai persediaan di Neraca **tidak otomatis terkoreksi** oleh transfer/
adjustment — hanya jumlahnya. Koreksi nilai bila perlu lewat jurnal manual
(D 6102 beban / K 1104, atau sebaliknya). Kolom **Stok Saat Ini** pada form
Item juga membuat adjustment otomatis (lihat
[Bab 2 §2.1](./02-master-data-operasional.md)). Ledger stok per item per
gudang per hari bisa direkonstruksi ulang dengan script `recalc_stock`
(admin, bukan layar).

## 9.5 Aset tetap

| Kejadian | Jurnal GL | Paket |
|---|---|---|
| Registrasi aset diotorisasi | D 1201 Peralatan / K sesuai sumber (Kas 1101 / Bank 1102 / Hutang 2101) | `FAS-00001` |
| Depresiasi bulanan | D 6103 Beban Penyusutan / K 1202 Akumulasi Penyusutan | `DEP-00001` |
| Disposisi | K 1201 (nilai perolehan), D 1202 (akumulasi dilepas), D penerimaan (Kas/Piutang) atau K penjualan, untung/rugi di 4102/6102 | `DSP-00001` |

Detail & urutan: [Bab 7](./07-aset-tetap.md).

## 9.6 Jurnal manual, OB, dan tutup buku

- **JU/MJE** — jembatan untuk segala hal tanpa dokumen (beban gaji,
  amortisasi, koreksi retur, transfer antar rekening, penyesuaian persediaan).
  [Bab 6 §6.2](./06-transaksi-keuangan.md).
- **OB item (StokAwal)** — D 1104 / K 3101, dibuat saat item diotorisasi
  ([Bab 2 §2.1](./02-master-data-operasional.md)).
- **OB Department** — jurnal saldo awal divisi per
  `opening_balance_date` ([Bab 2 §2.7](./02-master-data-operasional.md)).
- **Tutup buku tahunan (JCL-2026)** — menutup 4xxx/5xxx/6xxx ke 3102 Laba
  Ditahan; gate menolak kalau masih ada dokumen `status_otorisasi = 0`
  (invoice, payment, budget, dsb.) — pesan dan cara buka kembali ada di
  [Bab 8](./08-laporan-keuangan.md).

## 9.7 Status dokumen & aturan pembatalan

Semua dokumen transaksi memakai lifecycle yang sama:

1. **Draft** (`status_otorisasi = 0`) — bebas diedit/dihapus (soft).
   Dashboard menghitungnya sebagai "belum diotorisasi".
2. **Authorized** — edit baris diblok
   (`document is authorized; un-authorize it first`); jurnal/stok sudah
   tercipta. Re-authorize **tidak** membuat posting kedua (anti-dobel).
3. **Pembatalan berjenjang** — selalu **urut mundur** dari ujung uang:
   unauthorize pembayaran → unauthorize invoice → unauthorize DO/RI →
   unauthorize order/quotation. Unauthorize membalikkan leg jurnal dan
   mutasi stok; bisa ditolak kalau barang/saldo sudah dipakai dokumen
   berikutnya yang lebih baru — batalkan yang itu dulu.
4. **Reverse jurnal manual** — jurnal cermin, bukan hapus; riwayat asli
   tetap terbaca di Riwayat Transaksi.

## 9.8 Jendela periode & company scope

- Tanggal semua dokumen/jurnal/pembayaran harus berada dalam **window periode
  terbuka** company (bulanan EOM + harian EOD + tahunan EOY —
  [Bab 1 §1.11](./01-setup-akuntansi.md)); di luar itu ditolak dengan pesan
  `Cant modify this document: date ... is outside the open accounting
  period ...`. Window yang sama dipaksa saat tutup buku tahunan.
- Semua nomor counter (dokumen, jurnal paket, MJEN, TRINV) berlaku **per
  company**. Pindah company = dunia data baru; tidak ada fitur pindah
  dokumen antar company lewat layar.

## 9.9 Akun COA mana dipakai untuk apa (ringkas)

| Akun | Dipakai otomatis oleh |
|---|---|
| `1101` Kas / `1102` Bank | JPAY (TUNAI/BANK), disposisi, buku kas |
| `1103` Piutang Dagang | JINV (penjualan + PPN keluaran), JPAY penerimaan |
| `1104` Persediaan Barang | PINV (nilai pembelian), HPP JINV, OB item |
| `1201`/`1202` Aset & akumulasi | FAS / DEP / DSP |
| `2101` Hutang Dagang | PINV, JPAY pembayaran |
| `2102` Hutang Pajak PPN | PPN keluaran (K) di JINV, PPN masukan (D) di PINV |
| `3101` Modal Pemilik | OB item |
| `3102` Laba Ditahan | JCL tutup buku |
| `4101` Pendapatan | JINV |
| `5101` HPP | JINV |
| `6102` Beban Operasional | jurnal manual; `6103` Beban Penyusutan dari DEP |

## 9.10 Batas yang disengaja (ketahui, jangan dikira bug)

1. **Retur (sales/purchase) tidak membuat jurnal otomatis** — hanya stok;
   nilai piutang/utang dikoreksi manual (credit note / jurnal).
2. **Adjustment/transfer stok tidak menjurnal** — nilai Neraca perlu jurnal
   manual bila material.
3. **RI/PR tidak menjurnal** — nilai persediaan lewat invoice (pembelian
   bertahap).
4. **Recon ≠ rekonsiliasi bank statement** — Recon bekerja dari dokumen
   aplikasi; pencocokan mutasi bank manusia yang lakukan lewat Buku Kas
   ([Bab 6 §6.5](./06-transaksi-keuangan.md)).
5. **Budget tidak memblokir** belanja; dia pembanding laporan analitik.
6. **Hari libur tidak menolak transaksi** — hanya kalender informasi.

## 9.11 Latihan menelusuri satu angka

Kasus: Laba Rugi menampilkan Pendapatan 10.000.000 lebih besar dari total
faktur yang Anda ingat. Cara menelusuri:

1. Laporan Laba Rugi → klik akun 4101 (drill-down ke posting,
   [Bab 8](./08-laporan-keuangan.md)).
2. Lihat kolom `no_register` posting mencurigakan → buka halaman dokumen
   sesuai jenis di Riwayat Transaksi.
3. Cek `status_otorisasi` dokumen; kalau memang salah, unauthorize
   (urut mundur kalau ada pembayaran).

Prinsip yang sama dipakai untuk selisih Neraca, Buku Kas, atau piutang:
**laporan → posting → no_register → dokumen**.
