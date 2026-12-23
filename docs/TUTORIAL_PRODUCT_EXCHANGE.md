# Tutorial CDPS: Product Exchange (Kandidat PX & Katalog PX)

> Berlaku per 23 Desember 2026. Semua nama toko, produk, kreator, dan angka di gambar adalah **data contoh**.

## 1. Apa itu Product Exchange (PX)?

Product Exchange mempertemukan **produk klien MEA Agency yang penjualannya sudah kuat** dengan **kreator MCN MEA yang terbukti bisa menjual kategori itu**.

CDPS menyaring produk secara otomatis dari data toko (PDT). Produk yang lolos masuk **Katalog PX**, lalu dikirim ke aplikasi MCN dan ikut muncul sebagai rekomendasi di menu **Creator Product Match**.

**Manfaatnya:**

| Untuk siapa | Manfaat |
|---|---|
| AM | Tahu produk klien mana yang layak didorong lewat kreator, tanpa merekap laporan sendiri |
| Klien | Produk terkuatnya dicocokkan dengan kreator yang punya riwayat jualan di kategori yang sama |
| CM / CPM | Punya daftar produk yang sudah terbukti laku untuk ditawarkan ke kreator |
| Head of Account & Director | Melihat semua produk siap tawar, dan kategori yang kekurangan kreator sebagai bahan rekrutmen |

## 2. Cara sistem memilih produk

Setiap produk melewati 4 lapis, berurutan. Kalau berhenti di satu lapis, lapis berikutnya belum diperiksa.

| Lapis | Syarat | Yang mengisi |
|---|---|---|
| 1. Toko ikut program | **Shop ID** toko sudah diisi, platform TikTok Shop atau Shopee | AM |
| 2. Penjualan cukup | GMV produk minimal **Rp200 juta** dalam **satu bulan kalender penuh** | Otomatis dari PDT |
| 3. Kategori jelas | Kategori produk sudah **dikonfirmasi**. Harga diambil otomatis | AM |
| 4. Kreator tersedia | Ada **slot kreator** untuk kategori dan segmen harga itu | CPM / CM Lead di aplikasi MCN |

Lolos keempatnya berarti **masuk Katalog PX**.

**Segmen harga** dihitung otomatis dari harga satuan produk:

| Segmen | Harga satuan |
|---|---|
| low | sampai Rp180.000 |
| entry | di atas Rp180.000 sampai Rp800.000 |
| sweet | di atas Rp800.000 sampai Rp3.600.000 |
| high | di atas Rp3.600.000 sampai Rp8.000.000 |
| premium | di atas Rp8.000.000 |

## 3. Siapa punya akses

**Di CDPS (app.meagency.co.id):**

| Peran | Isi Shop ID | Kandidat PX | Katalog PX | Kebijakan Kelayakan SKU |
|---|---|---|---|---|
| AM (staf Account) | Ya, klien sendiri | Ya, klien sendiri | Tidak | Tidak |
| Head of Account (SPV) | Ya, semua klien | Ya, semua klien | Ya | Tidak |
| Director | Ya | Ya, semua klien | Ya | Ya |
| OD | Tidak | Menu tidak tampil | Ya, lihat saja | Tidak |
| Sales, Ads, Creative, KOL, Finance | Tidak | Tidak | Tidak | Tidak |

**Di aplikasi MCN (app.meamcn.com), menu Kapasitas Kreator (PX):**

| Peran | Akses |
|---|---|
| CPM | Isi slot, hanya untuk kreator yang dipegang sendiri |
| CM Lead, SPV, Head, Director | Isi slot semua kreator |
| BizDev, Campaign Ops, BD Admin | Lihat saja |

## 4. Ringkasan: siapa mengerjakan apa

| Urutan | Siapa | Tugas | Kapan |
|---|---|---|---|
| 1 | Tim Ads | Upload data toko (PDT) satu bulan penuh, sampai Terverifikasi | Tiap awal bulan |
| 2 | AM | Isi Shop ID | Sekali per toko |
| 3 | AM | Konfirmasi kategori di Kandidat PX | Saat ada kandidat baru |
| 4 | CPM / CM Lead | Isi Slot Total kreator | Rutin, ikuti kapasitas kreator |
| 5 | Head of Account | Pantau Katalog PX dan kategori tanpa kreator | Mingguan |

---

## Langkah 1. Upload data toko (PDT)

**Siapa:** Tim Ads yang wajib mengunggah. AM memeriksa hasilnya. **Menu:** Laporan Klien → Upload Data Toko (PDT)

![Halaman Upload Data Toko PDT](https://app.meagency.co.id/panduan/px/01-upload-pdt.png)

[Buka gambar langkah 1](https://app.meagency.co.id/panduan/px/01-upload-pdt.png)

1. Pilih **Klien**.
2. Pilih **Toko / Platform**.
3. Pilih berkas **ZIP** berisi ekspor data toko, klik **Unggah & Pratinjau**, periksa hasilnya, lalu klik **Simpan Batch**.

**Yang wajib diperhatikan:**

- Periodenya harus **tanggal 1 sampai akhir bulan**, misalnya 1–30 November. Data mingguan tidak dipakai untuk PX.
- Sertakan laporan penjualan **per produk**. Shopee: performa produk (Parent SKU). TikTok: Analitik Produk.
- Status di **Riwayat Batch Toko Ini** harus **Terverifikasi**.

---

## Langkah 2. Isi Shop ID

**Siapa:** AM pemilik klien, Head of Account, atau Director. **Menu:** Klien → Direktori Klien → klik kliennya → bagian **Platform**

![Kolom Shop ID di detail klien](https://app.meagency.co.id/panduan/px/02-shop-id.png)

[Buka gambar langkah 2](https://app.meagency.co.id/panduan/px/02-shop-id.png)

1. Isi kolom **Shop ID (Product Exchange)** pada baris toko yang benar.
2. Klik **Simpan**.

**Yang wajib diperhatikan:**

- Isi **hanya kalau agency plan TAP/SAP toko itu sudah dibuat**. Mengisi Shop ID berarti menyatakan toko ini boleh diproses PX.
- Gunakan **ID toko** (angka), bukan username atau link toko. Sumbernya Seller Center, atau kolom Shop ID di ekspor TAP.
- Shop ID TikTok yang salah membuat data video afiliasi toko itu terlewat di laporan PDT.
- Kalau ada dua baris platform yang sama, isi baris aktif yang dipakai untuk upload PDT.
- Mau mengeluarkan toko dari program? Kosongkan kolomnya, lalu klik Simpan.

Produknya muncul di Kandidat PX setelah **evaluasi otomatis harian pukul 06.15 WIB**, atau langsung setelah upload PDT berikutnya terverifikasi.

---

## Langkah 3. Konfirmasi kategori di Kandidat PX

**Siapa:** AM pemilik klien, Head of Account, atau Director. **Menu:** Delivery → Kandidat PX

![Daftar Kandidat PX](https://app.meagency.co.id/panduan/px/03-kandidat-daftar.png)

[Buka gambar daftar kandidat](https://app.meagency.co.id/panduan/px/03-kandidat-daftar.png)

1. Buka menu **Kandidat PX**.
2. Semua produk di tabel ini sudah lolos Shop ID dan penjualan Rp200 juta. Produk yang belum mencapai angka itu tidak ditampilkan.

Arti kolomnya:

| Kolom | Arti |
|---|---|
| Kategori Platform | Kategori dari data toko, sebagai petunjuk saat memilih |
| Harga Satuan | Diambil otomatis dari PDT |
| GMV 30 Hari | GMV produk di bulan penuh terbaru yang terverifikasi |
| Status | Posisi produk saat ini |

**Cara konfirmasi:**

![Memilih kategori lalu Konfirmasi](https://app.meagency.co.id/panduan/px/04-kandidat-konfirmasi.png)

[Buka gambar konfirmasi kategori](https://app.meagency.co.id/panduan/px/04-kandidat-konfirmasi.png)

1. Pilih kategori yang paling tepat, contoh: pashmina → **Hijabs**.
2. Klik **Konfirmasi**. Statusnya langsung berubah.

Nama kategori memakai istilah TikTok berbahasa Inggris. Pilih sesuai **produknya**, bukan kategori yang slotnya sedang tersedia. Kategori yang keliru membuat produk dicocokkan ke kreator yang salah.

**Arti status setelah konfirmasi:**

![Tiga status di Kandidat PX](https://app.meagency.co.id/panduan/px/05-kandidat-status.png)

[Buka gambar status kandidat](https://app.meagency.co.id/panduan/px/05-kandidat-status.png)

| No. di gambar | Status | Artinya | Tindakan |
|---|---|---|---|
| 1 | Nol Kreator (MCN) | Kategori sudah benar, tapi belum ada slot kreator | Minta CM Lead mengisi slot (Langkah 4) |
| 2 | Lolos — Masuk Katalog | Semua syarat terpenuhi | Tidak ada, produk sudah siap ditawarkan |
| 3 | Menunggu Konfirmasi Kategori | Kategori belum dipilih | Pilih kategori dan klik Konfirmasi |

---

## Langkah 4. Isi slot kreator di aplikasi MCN

**Siapa:** CPM (kreator sendiri) atau CM Lead / Management (semua kreator). **Aplikasi:** app.meamcn.com. **Menu:** Creator Management → Kapasitas Kreator (PX) → tab **Registry**

![Mengisi Slot Total di Registry](https://app.meagency.co.id/panduan/px/08-mcn-slot.png)

[Buka gambar slot kreator](https://app.meagency.co.id/panduan/px/08-mcn-slot.png)

1. Isi **Slot Total**: berapa produk yang sanggup dikerjakan kreator itu **secara bersamaan** untuk kategori dan segmen harga di barisnya. Beberapa baris bisa diisi sekaligus. Baris yang berubah berwarna kuning.
2. Klik **Simpan … perubahan**.

**Tips mengisi:**

- Pakai filter **Kategori** dan **Segmen**, lalu mulai dari kategori yang diminta tim Account.
- Lihat **Proven GMV** dan **Proven Orders** untuk menilai kreator yang benar-benar kuat di kategori itu.
- Isi angka yang realistis. Slot adalah kesanggupan, bukan target.
- Kreator yang tidak muncul berarti belum punya riwayat penjualan di kategori itu.

**Cek hasilnya di tab Coverage:**

![Tab Coverage di aplikasi MCN](https://app.meagency.co.id/panduan/px/09-mcn-coverage.png)

[Buka gambar Coverage](https://app.meagency.co.id/panduan/px/09-mcn-coverage.png)

1. Buka tab **Coverage**.
2. Lihat kolom **Status**. **Covered** berarti ada slot. **Kosong** berarti ada kreatornya, tapi slotnya belum diisi.

**Kapan sampai ke CDPS?** Slot baru terkirim saat **upload Data Platform Mingguan TikTok berikutnya berhasil** di aplikasi MCN. Setelah itu status produk di CDPS langsung dihitung ulang.

---

## Langkah 5. Pantau Katalog PX

**Siapa:** Head of Account, Director, OD. **Menu:** Delivery → Katalog PX

![Halaman Katalog PX](https://app.meagency.co.id/panduan/px/06-katalog.png)

[Buka gambar Katalog PX](https://app.meagency.co.id/panduan/px/06-katalog.png)

1. Buka menu **Katalog PX**.
2. **Katalog** berisi produk yang siap ditawarkan ke kreator. Kolom **Sudah Afiliasi** menunjukkan apakah produk itu pernah menghasilkan GMV dari kreator.
3. **Kategori Ber-Demand Tanpa Kreator** berisi kategori yang produknya ada, tapi slot kreatornya kosong. Pakai daftar ini untuk meminta slot atau menentukan prioritas rekrutmen kreator.

Katalog dikirim ke aplikasi MCN setiap pagi setelah evaluasi pukul 06.15 WIB. Kreator dan tim MCN tidak menerima angka GMV klien.

Kalau muncul banner kuning, data slot dari MCN sudah lebih dari 10 hari. Minta tim MCN melakukan upload Data Platform Mingguan.

---

## 5. Khusus Director: Kebijakan Kelayakan SKU

**Menu:** Admin → Kebijakan Kelayakan SKU

![Halaman Kebijakan Kelayakan SKU](https://app.meagency.co.id/panduan/px/07-kebijakan.png)

[Buka gambar Kebijakan](https://app.meagency.co.id/panduan/px/07-kebijakan.png)

Halaman ini menampilkan aturan yang sedang berlaku, termasuk batas Rp200 juta. Tampilan terbarunya juga memuat batas tiap segmen harga, yang belum ada di gambar.

Form "Buat versi baru" sudah terisi dari versi yang sedang aktif, termasuk platform dan batas segmen harga. Ubah bagian yang perlu saja, tulis alasannya di Catatan, lalu klik **Buat Versi Baru**.

Kalau "Aktifkan versi ini" dicentang, aturan baru langsung berlaku dan semua produk dinilai ulang saat itu juga. Versi lama tidak bisa diedit atau dihapus. Untuk kembali ke aturan lama, buat versi baru dengan isian yang sama seperti versi lama itu.

Nama segmen harga (low, entry, sweet, high, premium) harus sama dengan aplikasi MCN, jadi tidak bisa diubah di sini. Kalau batas harganya diubah, minta tim MCN menyamakan batas di aplikasinya.

---

## 6. Kalau ada masalah

| Gejala | Kemungkinan penyebab | Solusi |
|---|---|---|
| Produk tidak muncul di Kandidat PX | Shop ID belum diisi | Langkah 2 |
| Shop ID sudah diisi, produk belum muncul | Menunggu evaluasi harian | Cek lagi setelah pukul 06.15 WIB besok |
| Tetap tidak muncul | GMV di bawah Rp200 juta, atau PDT belum satu bulan penuh dan terverifikasi | Cek Riwayat Batch di Langkah 1. Kalau belum Terverifikasi, minta tim Ads mengunggah ulang |
| Pilihan kategori kosong | Data dari MCN belum pernah masuk | Minta tim MCN melakukan upload Data Platform Mingguan |
| Kategori yang dicari tidak ada | MCN belum punya kreator dengan riwayat penjualan di kategori itu | Hubungi Hans untuk master kategori |
| Sudah konfirmasi, statusnya Nol Kreator | Slot kreator belum diisi atau belum terkirim | Langkah 4 |
| Tombol Konfirmasi tidak bisa diklik | Kategori belum dipilih | Pilih kategori dulu |
| Muncul "[anda tidak memiliki akses untuk melakukan aksi ini]" | Bukan AM pemilik klien itu | Minta AM pemiliknya atau Head of Account |
| Produk hilang dari katalog | GMV bulan terbaru turun di bawah batas, slot habis, atau produk tidak ada di data terbaru | Cek data PDT dan Coverage terbaru |
| Upload TAP di aplikasi MCN gagal karena header | File ekspor berbahasa Indonesia tidak punya kolom yang dikenali | Ekspor ulang dalam bahasa Inggris |

## 7. Checklist

**Tim Ads, tiap awal bulan**

- Upload PDT bulan lalu, tanggal 1 sampai akhir bulan, sampai Terverifikasi
- AM sudah dikabari

**AM, tiap awal bulan**

- PDT bulan lalu sudah Terverifikasi. Kalau belum, ingatkan tim Ads
- Shop ID terisi untuk toko yang punya agency plan
- Semua kandidat sudah dikonfirmasi kategorinya
- Produk berstatus Nol Kreator sudah dilaporkan ke CM Lead

**CPM / CM Lead, tiap minggu**

- Slot Total diperbarui, mulai dari kategori yang diminta tim Account
- Upload Data Platform Mingguan TikTok berhasil

**Head of Account, tiap minggu**

- Cek jumlah produk di Katalog PX
- Teruskan daftar Kategori Ber-Demand Tanpa Kreator ke tim MCN
