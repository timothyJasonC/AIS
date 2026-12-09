# Bab 4 — Pembelian

Rantai pembelian adalah cermin penjualan: **Purchase Quotation → Purchase
Order → Receive Item → Purchase Invoice**, plus **Purchase Return**. Bedanya
arah uang dan barang: Receive Item memasukkan barang ke gudang, Purchase
Invoice mencatat **utang** ke vendor dan (saat diotorisasi) membukukan
persediaan/barang + PPN + utang.

Halaman: menu **Pembelian** — Purchase Quotation, Purchase Order, Receive
Item, Purchase Invoice, Purchase Return. Hak akses modul `purchase`
(read/write/authorize — [Bab 0](./00-mulai-cepat.md)). Master yang harus siap:
vendor, item, gudang, terms ([Bab 1](./01-setup-akuntansi.md),
[Bab 2](./02-master-data-operasional.md)). Tanggal dokumen wajib berada dalam
jendela periode terbuka — di luar itu ditolak:
`Cant modify this document: date ... is outside the open accounting period ...`

## Nomor dokumen

Per company, counter otomatis per jenis (5 digit, mis. `00042`): quotation
`PRQUO`, order `PRORD`, receive item `RITEM`, return `PRRET`; invoice memakai
counter `TRINV` yang **sama dengan Sales Invoice** — tidak akan pernah ada dua
faktur bernomor sama, penjualan maupun pembelian.

## 4.1 Purchase Quotation (PQ)

Penawaran dari vendor. Header: tanggal, vendor (wajib), terms; baris: item,
qty, harga. Boleh dilewati. Begitu sebuah PO memakai PQ, PQ terkunci dari
pilihan PO lain (satu PQ satu PO).

## 4.2 Purchase Order (PO)

Pesanan resmi ke vendor. Buat baru, atau tarik dari PQ (baris & harga ikut).

| Field | Wajib | Arti & isi |
|---|---|---|
| Tanggal PO | Ya | dalam periode terbuka |
| Vendor | Ya | master vendor |
| Purchase Quotation | Tidak | sumber baris |
| Shipment Date / FOB / Terms | Tidak | info pengiriman & pembayaran |
| Baris item | Ya | item, qty, harga satuan, diskon per baris |
| Other Fees | Tidak | biaya tambahan di luar baris (ongkir, asuransi) — tab lain-fees di halaman dokumen |

Poin penting PO:

- PO **tidak** menggerakkan apa pun (bukan stok, bukan jurnal). PO = komitmen.
- Saat Receive Item diotorisasi, sistem menghitung qty yang sudah diterima:
  PO jadi *Sebagian Diproses* (5) atau *Telah Digunakan* (4) kalau penuh.
- **Analytic Account per baris** (opsional): tag proyek/divisi; jadi dasar
  laporan Commitment vs Aktual ([Bab 8 §Analitik](./08-laporan-keuangan.md)).

## 4.3 Receive Item (RI) — barang masuk gudang

Berita acara penerimaan barang. Header: tanggal, vendor (wajib), referensi
**Purchase Order** (baris ikut), `receipt_no`, gudang per baris.

**Efek otorisasi RI (level authorize):**

- Stok item inventory **masuk** ke gudang yang dipilih, dengan **harga dari
  baris PO/RI** — harga pokok item bergerak ke rata-rata bergerak (moving
  average). Item service/non-inventory tidak masuk gudang.
  Pesan: `Mutasi stok dicatat: N baris.`
- RI **tidak membuat jurnal GL sendiri**. Nilai persediaan dibukukan lewat
  Purchase Invoice (4.4). Ini disengaja: gudang mengurus jumlah, faktur
  mengurus nilai (peta lengkap di [Bab 09](./09-korelasi-antar-modul.md)).
- Unauthorize RI membalikkan mutasi; bisa ditolak kalau barang sudah
  "dipakai" dokumen keluar yang lebih baru — batalkan duluan dokumen itu.

## 4.4 Purchase Invoice (PI) — utang + jurnal

Tagihan vendor. Counter `TRINV`. Header: tanggal, vendor, terms,
`po_and_invoice_number` (nomor faktur vendor — dicari lewat ini), referensi
**PO atau RI** (harga baris ikut; baris RI hanya menyimpan harga dasar, harga
final ditarik dari baris PO / harga vendor di master item). Tab **Other Fees**
untuk biaya lain-lain pada faktur.

**Efek otorisasi PI** — jurnal GL otomatis kode `PINV` (paket `JPU-00001`,
dst.), pasangan balance:

| Jurnal | Debit | Kredit | Nominal |
|---|---|---|---|
| Pembelian barang | `1104 Persediaan Barang` | `2101 Hutang Dagang` | nilai netto (total − PPN) |
| PPN masukan | `2102 Hutang Pajak PPN` | `2101 Hutang Dagang` | PPN faktur |

Pesan sukses: `Jurnal GL PINV otomatis diposting.` Re-authorize tidak
membuat jurnal kedua; unauthorize membatalkan leg
(`N baris jurnal PINV dibatalkan`). Kolom `total_paid` di daftar = berapa
sudah dibayar (diisi otomatis oleh Pembayaran tab Pembelian — lihat 4.6).

## 4.5 Purchase Return (PR)

Retur barang ke vendor (cacat, salah kirim). Header: tanggal, vendor,
referensi invoice kalau ada. Otorisasi = stok **keluar** dari gudang
(`Mutasi stok dicatat: N baris.`). Sama seperti RI: PR **tidak membuat jurnal
otomatis**. Koreksi nilai utang biasanya lewat credit note dari vendor
(faktur negatif manual) atau jurnal manual ([Bab 6](./06-transaksi-keuangan.md)).

## 4.6 Pembayaran ke vendor

Setelah PI diotorisasi, bayar lewat **Transaksi > Pembayaran** tab Pembelian:
pilih vendor, metode (TUNAI → Kas `1101`, BANK → Bank `1102`, atau akun COA
rincian lain), tanggal, lalu **alokasikan ke faktur** (satu pembayaran boleh
ke beberapa faktur, tapi tidak boleh lebih besar dari sisa tiap faktur).
Jurnal: `2101 Hutang Dagang` (D) lawan Kas/Bank (K), kode `JPAY`. Detail di
[Bab 6 §Pembayaran](./06-transaksi-keuangan.md).

## Status & aksi (seragam di semua halaman Pembelian)

| Keadaan | Aksi |
|---|---|
| Draft | Edit header/baris, tambah baris & other fees, **Otorisasi**, Hapus (soft) |
| Authorized | **Unauthorize** dulu; edit baris diblok: `document is authorized; un-authorize it first` |
| Sumber terkunci | PQ/PO yang sudah dipakai dokumen hidup tidak muncul di picker baru |

## Dampak ke modul lain

- **Inventory**: stok masuk per RI, keluar per PR — moving average berubah di
  RI masuk ([Bab 5](./05-inventory.md)).
- **Jurnal/Laporan**: `PINV` mengalir ke Neraca (utang, persediaan, PPN),
  Neraca Saldo, Buku Kas lewat JPAY ([Bab 6](./06-transaksi-keuangan.md),
  [Bab 8](./08-laporan-keuangan.md)).
- **Analitik**: baris PO/PI ber-tag analytic → laporan Commitment vs Aktual
  ([Bab 8](./08-laporan-keuangan.md)).

## Kesalahan umum

| Pesan | Sebab | Solusi |
|---|---|---|
| `Cant modify this document: date ... is outside the open accounting period ...` | Tanggal di luar window periode | Pakai tanggal dalam window; atur window di Parameter Sistem ([Bab 1 §1.11](./01-setup-akuntansi.md)) |
| `document is authorized; un-authorize it first` | Edit/hapus dokumen sah | Unauthorize dulu |
| `data not found` | Nomor dokumen company lain / sudah dihapus | Cek company aktif |
| `field 'id_vendor' is required`, `field '..._date' is required` | Header kurang | Lengkapi |
| ID already exists. | Nomor manual bentrok | Kosongkan, pakai otomatis |
| Stok tidak bertambah padahal RI diotorisasi | Item bertipe service/non-inventory (tidak menyentuh gudang) | Ubah tipe item di master, atau memang begitulah desainnya |
| Unauthorize RI/PI ditolak | Barang sudah dipakai dokumen keluar / pembayaran jalan | Urut mundur: unauthorize pembayaran → PI → RI |

## FAQ & tips

- **Barang datang sebelum faktur?** Normal: otorisasi RI dulu (stok masuk),
  PI belakangan. Nilai persediaan baru masuk GL saat PI — jadi neraca
  "selisah" sementara sebesar harga RI yang belum difakturkan; ini dipahami
  sistem pembelian bertahap.
- **Faktur tanpa baris?** Akan muncul `Invoice tanpa nilai — tidak ada jurnal
  yang diposting.` — isi baris atau other fee.
- **Ongkir?** Other Fees di PO/PI; atau item jasa "Ongkir" tanpa stok.
- **Bayar sebagian?** Alokasi pembayaran boleh sebagian; sisa tetap muncul di
  Recon/aging.
- **Pencarian cepat**: `receipt_no`, `po_and_invoice_number`, atau
  `no_register` dari Riwayat Transaksi.
