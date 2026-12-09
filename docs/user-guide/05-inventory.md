# Bab 5 — Inventory

Semua pergerakan kuantitas & nilai stok (di luar penjualan/pembelian langsung)
ada di menu **Inventory**. Hak akses modul `inventory`. Prinsip penting:
hanya item bertipe **Inventory Part** yang punya stok — item jasa /
non-inventory tidak pernah menyentuh gudang.

## Cara stok dihitung (baca ini dulu)

Stok bukan angka yang diketik, tapi **buku harian (ledger)** yang direkonstruksi
dari dokumen ber-otorisasi:

- Barang **masuk**: Receive Item (pembelian), Sales Return, Stok Awal,
  Adjustment (+).
- Barang **keluar**: Delivery Order, Purchase Return, Adjustment (−).
- **Transfer**: keluar dari gudang asal, masuk ke gudang tujuan.

Kaidah kunci (dari kode):

1. **Otorisasi = mutasi; un-otorisasi = balik.** Satu dokumen tidak dihitung
   dua kali; membatalkan otorisasi mengembalikan stok — *kecuali* stoknya sudah
   terpakai dokumen berikutnya: muncul `stok item 'X' di gudang 'Y' tidak
   cukup: saldo ...` (harus urut mundur).
2. **Stok tidak boleh negatif.** Otorisasi pengeluaran ditolak dengan pesan
   `stok item 'X' ... tidak cukup: saldo global ...` — catat masuk dulu.
3. **Harga pokok rata-rata bergerak (moving average)**: stok masuk
   ( Receive Item/return/adjustment +) memakai harga dokumen dan
   menggeser rata-rata; stok keluar memakai rata-rata saat itu.
4. Stok & ledger per **company aktif**; rincian per gudang per hari.

## 5.1 Stok Sekarang

**Inventory > Stok Sekarang** — daftar kuantitas + nilai per item (dan
rincian per gudang). Klik baris item → **kartu mutasi** (ledger harian:
tanggal, dokumen, masuk/keluar, saldo). Ini alat cek "kenapa saldo segini".

Kolor stok per-item juga tampil di halaman Item (kolom show stock).

## 5.2 Item Order (permintaan barang internal)

**Inventory > Item Order** (kode dokumen `ITMOR`). Formulir permintaan
barang antar bagian — untuk alu internal (mis. produksi minta ke gudang).
Sama seperti quotation: dokumen kerja, **tidak** menggerakkan stok dan tidak
membuat jurnal. Titik akhirnya: penuhi lewat DO penjualan atau Item Transfer.

## 5.3 Item Transfer (pindah gudang)

**Inventory > Item Transfer** (kode `ITMTR`). Header: tanggal + gudang asal +
gudang tujuan. Baris: item + qty.

- Otorisasi: stok keluar dari gudang asal & masuk ke tujuan di hari yang
  sama — **tidak membuat jurnal GL** (nilai ikut pindah antar gudang).
- Guard stok gudang asal berlaku (stok tidak boleh negatif).
- Unauthorize mengembalikan posisi kedua gudang.

## 5.4 Item Adjustment (koreksi stok)

**Inventory > Item Adjustment** (kode `ITMAJ`). Untuk selisih stocktake,
barang rusak/hilang, penemuan stok.

| Field | Wajib | Arti & isi |
|---|---|---|
| Tanggal | Ya | dalam periode terbuka |
| Gudang | Ya | gudang yang dikoreksi |
| Akun GL | Ya | akun penampung koreksi; bawaan `1104 Persediaan Barang` |
| Baris: Item | Ya | item inventory |
| Baris: Adjustment Type | Ya | masuk (+) atau keluar (−) |
| Baris: Qty / keterangan | Ya | jumlah & alasan (mis. "selisih stocktake") |

Otorisasi menggerakkan stok sesuai arah baris (harga pokok ikut bergerak
menyesuaikan rata-rata). Koreksi besar-besaran? Adjustment manual lebih
terkendali daripada edit angka.

## 5.5 Item Grouping

**Inventory > Item Grouping** — mengelompokkan item untuk keperluan tampilan
& ringkasan (grup custom Anda). Tidak ada stok/jurnal dari sini.

## Koreksi massal kalau ledger kacau

Kalau hasil rekonsiliasi fisik vs sistem perlu dibangun ulang, teknisi Anda
bisa menjalankan script **recalc_stock** di server (`be/app/scripts/`) —
ledger stok dihitung ulang dari Stok Awal + seluruh dokumen terotorisasi.
Ini pekerjaan admin/developer, bukan tombol di layar.

## Kesalahan umum

| Pesan | Sebab | Solusi |
|---|---|---|
| `stok item 'X' tidak cukup: saldo global ...` | Keluarkan barang > stok | Catat masuk dulu (RI/adjustment), atau perbaiki saldo awal; cek kartu mutasi Stok Sekarang |
| `stok item 'X' di gudang 'Y' tidak cukup: saldo ...` | Unauthorize/pengeluaran di gudang tertentu | Batalkan dokumen yang memakai stok itu lebih dulu (urut mundur) |
| `field 'id_warehouse' is required` / `field 'gl_account' is required` | Adjustment tanpa gudang/akun | Lengkapi header |
| Item tidak muncul di daftar stok | Tipe item = service/non-inventory | Ubah tipe di master bila perlu ([Bab 2](./02-master-data-operasional.md)) |
| `Anda tidak punya akses modul 'inventory' (butuh level 'write', hubungi admin)` | Level kurang | Admin menaikkan level |

## FAQ & tips

- **Bedanya Item Order vs Item Transfer?** Order = surat permintaan internal
  (tidak menggerakkan apa pun); Transfer = eksekusi pindah gudang.
- **Transfer bikin jurnal?** Tidak — hanya posisi gudang berpindah. Nilai
  persediaan di GL tidak berubah.
- **Stocktake rutin?** Buat Adjustment massal per gudang (bisa via Import
  xlsx, lalu otorisasi manual per dokumen — import tidak mengautorisasi).
- **Saldo beda terus dengan fisik?** Cek kartu mutasi per item+gudang: biasanya
  ada dokumen DO/RI belum diotorisasi atau item salah gudang.
