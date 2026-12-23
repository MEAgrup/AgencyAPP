# Tutorial CDPS: Ads (Advertiser)

> Berlaku per 23 Desember 2026. Waktu baca 7 menit. Semua gambar memakai data contoh.

**Tugas Anda di CDPS:** memilih SKU dan video yang layak diiklankan, menjalankan kampanye, lalu mengunggah hasilnya ke PDT. Data yang Anda unggah dipakai oleh Account, Sales, klien, dan MCN MEA.

**Urutan kerja:** Terima penugasan → Riset SKU dan video → Budget dan kampanye → Optimasi → Upload PDT

## Yang wajib dikerjakan

| Kapan | Kerjakan | Menu | Kalau dilewati |
|---|---|---|---|
| Tiap minggu | Upload PDT minggu yang baru selesai | Laporan Klien → Upload Data Toko (PDT) | AM tidak bisa mengirim laporan mingguan |
| Awal bulan | Upload PDT satu bulan penuh, tanggal 1 sampai akhir bulan | Laporan Klien → Upload Data Toko (PDT) | AM tidak bisa menerbitkan laporan wajib sebelum tanggal 5. Showcase, PX, dan ROAS klien tidak bergerak |
| Klien baru, sebelum pasang iklan | Riset SKU dan video | Alat & Referensi → Shopee Screening SKU atau TikTok Ads Scanner | Budget habis di SKU yang belum layak |
| Brief baru masuk | Klik Mulai, buat kampanye, Submit | Delivery → Ads | Skor Anda kosong walau iklannya jalan |
| Saldo iklan menipis | Ajukan Top-up Saldo | Delivery → Ads | Iklan berhenti karena saldo habis |
| Setiap mengubah iklan | Catat Optimasi | Halaman kampanye | Optimasi dihitung nol |

## 1. Terima penugasan

Head of Account atau SPV Ads memilih Anda lewat **Assign Advertiser**. Anda langsung mendapat notifikasi.

1. Buka **Delivery → Ads**. Kliennya ada di tabel **Klien yang Ditugaskan ke Saya**.
2. Klik **Riset Shopee** atau **Riset TikTok** di baris klien itu. Tidak perlu menunggu Brief.
3. Setelah AM mengirim Brief, Brief-nya otomatis memakai nama Anda sebagai PIC.

## 2. Riset SKU dan video

Buka lewat tombol **Riset** di halaman Ads atau di Brief, supaya kliennya sudah terpilih. Menunya juga ada di **Alat & Referensi**. Hasil tersimpan dan muncul lagi di form kampanye.

**Toko Shopee: Shopee Screening SKU**

1. Di tab **A · Screening**, unggah ekspor **Bisnis Saya → Performa Produk**. Ekspor Laporan Iklan Produk boleh ditambahkan.
2. Isi **Target ROAS**, lalu klik **Jalankan screening**.
3. Baca kolom **Rute**:

| Rute | Artinya |
|---|---|
| SCALE | Layak diiklankan, trafik sudah tinggi |
| KANDIDAT IKLAN | Layak diiklankan, trafik masih rendah |
| OPTIMASI GAMBAR/JUDUL | Perbaiki gambar atau judul dulu |
| OPTIMASI DESKRIPSI/HARGA | Perbaiki deskripsi atau harga dulu |
| PARKIR atau ANTI-RULE | Jangan diiklankan |
| TAHAN | CPC maks terlalu rendah. Naikkan konversi atau nilai pesanan dulu |

Kolom **CPC maks** adalah batas biaya per klik untuk SKU itu.

**Toko TikTok Shop: TikTok Ads Scanner**

1. Di tab **Scan baru**, pilih kategori. Untuk klien baru, pilih mode **Audit klien baru**.
2. Unggah ekspor **Analitik Produk** (wajib), lalu Ads Produk, Video Kreator, Video Toko, dan Ads Live kalau ada.
3. Klik **Jalankan scan**, lalu baca kelompok SKU-nya:

| Kelompok | Yang dilakukan |
|---|---|
| STOK VIDEO CUKUP | Belum diiklankan dan videonya cukup. Mulai tes |
| SCALE UP | ROI sesuai benchmark. Naikkan budget bertahap |
| PERLU OPTIMASI | ROI di bawah benchmark. Ikuti kolom Aksi |
| BANGUN KONTEN | Video kurang dari 50. Minta konten dulu |
| BOROS | Sudah diiklankan padahal video kurang. Turunkan atau hentikan |
| DIBLOKIR | Jangan pasang budget |

**Memilih video winning:** lihat tabel **Video winning** di hasil scan. Isinya video yang sudah menghasilkan penjualan dengan GPM di atas benchmark, lengkap dengan tombol **Buka video**. Tabel ini terisi kalau ekspor Video Kreator atau Video Toko ikut diunggah.

**Catat pilihan Anda.** Shopee: klik **keputusan** di baris SKU-nya. TikTok: buka **Shopee Screening SKU → C · Decision Log**, ganti Platform ke TikTok, lalu ketik nama SKU-nya. Pilih **Loloskan ke iklan** atau **Tolak**, isi nilai dan target metriknya, lalu klik **Catat keputusan**.

## 3. Budget dan kampanye

Di **Delivery → Ads**, cari Brief di **Antrean Brief Ads**. Brief yang belum punya PIC ada di tab **Semua klien**. Klik **Mulai**.

![Buat kampanye](https://app.meagency.co.id/panduan/ads/01-ads.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/ads/01-ads.png)

1. Pilih Brief-nya. **Budget dari AM** muncul di bawahnya.
2. Pilih platform. Di kotak **Hasil riset**, centang SKU dan video yang dipakai.
3. TikTok: klik **Pakai saran budget** untuk mengisi budget harian dari hasil riset.
4. Isi **Tanggal Mulai**, tipe iklan, dan kolom lain yang masih kosong.
5. Klik **Buat Kampanye**.

**Kampanye otomatis berjalan** begitu tanggal mulainya tiba. Isi tanggal mulai sesuai tanggal iklan tayang di platform. Kalau iklan dijeda atau dihentikan di platform, klik **Jeda** atau **Selesai Iklan** juga di CDPS.

**Menentukan Budget Harian:**

- TikTok: pakai kolom **Budget/hari** dari hasil scan. SKU yang baru mulai tes disarankan Rp200.000 per hari.
- Shopee: mulai dari SKU rute SCALE dan KANDIDAT IKLAN, dengan CPC tidak melewati **CPC maks**.
- Total semua kampanye tidak boleh melewati budget yang disepakati AM dengan klien. Kalau Brief menulis "Belum diisi AM", tanyakan ke AM.

Tulis target dengan angka, contoh **ROAS 4**. Target tanpa angka tidak bisa dinilai.

Setelah itu buka Brief, isi **Link hasil pengerjaan**, lalu klik **Submit** supaya AM bisa memeriksa.

**Saldo iklan habis:** di halaman Ads, isi **Ajukan Top-up Saldo Iklan**, lalu klik **Ajukan ke Finance**. Status pengajuannya tampil di bawah form.

## 4. Catat setiap optimasi

![Optimization Log](https://app.meagency.co.id/panduan/ads/02-kampanye.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/ads/02-kampanye.png)

1. Isi nilai sebelum, nilai sesudah, dan alasan, lalu klik **Catat Optimasi**.

Perubahan budget lebih dari 50% harus dicatat oleh AM atau SPV.

## 5. Upload PDT

**Ads wajib mengunggah, AM yang memeriksa dan menerbitkan.**

![Upload PDT](https://app.meagency.co.id/panduan/px/01-upload-pdt.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/px/01-upload-pdt.png)

1. Pilih **Klien**.
2. Pilih **Toko / Platform**.
3. Pilih berkas ZIP, klik **Unggah & Pratinjau**, periksa hasilnya, lalu klik **Simpan Batch**.

Isi ZIP-nya: satu toko, satu periode, maksimal 50 MB. Berkas yang wajib ada:

| Platform | Berkas wajib |
|---|---|
| Shopee | Bisnis Saya (Home) dan Parent SKU Detail |
| TikTok Shop | Shop Analytics (Key Metrics) dan Analitik Produk |

**Belum selesai sampai statusnya Terverifikasi:**

| Status | Yang harus dilakukan |
|---|---|
| Diproses | Ada berkas yang kurang atau salah. Baca "Yang harus diperbaiki", lengkapi, unggah lagi |
| Menunggu Konfirmasi Identitas | Klik **Konfirmasi Identitas**. Cukup sekali per toko |
| Ditolak | Baca "Yang harus diperbaiki", ekspor ulang, unggah lagi |
| Terverifikasi | Selesai. Kabari AM |

Kalau ada yang salah, Anda, AM pemilik klien, dan Lead Account mendapat notifikasi **Upload PDT perlu diperbaiki**. Klik notifikasinya untuk langsung membuka batch itu dan daftar perbaikannya.

## 6. Ke mana data PDT mengalir

| Data PDT Anda | Dipakai untuk | Yang memakai |
|---|---|---|
| Mingguan | Laporan mingguan ringkas | AM, klien |
| Bulanan | Laporan bulanan dan skor toko | AM, klien |
| Bulanan, 3 kali berturut | **Showcase Klien Terbaik** | Sales, untuk mencari klien baru |
| Bulanan, tanggal 1 s/d akhir bulan | **Product Exchange**, produk GMV Rp200 juta ke atas | Kreator MCN MEA |
| Bulanan | ROAS dan skor kesehatan klien | Skor Anda dan AM |
| Semua | Isi otomatis Master Deck dan Strategi | AM |

Satu upload yang terlewat menghentikan semua baris di atas.

**Syarat ROAS terisi dari PDT:** laporan bulanan sudah diterbitkan AM, dan ada kampanye di platform yang sama yang tayang di bulan itu. Kampanye yang sudah selesai tetap mendapat angka untuk bulan tayangnya. Kalau ada beberapa kampanye, angkanya dibagi rata.

## Skor Anda

ROAS terhadap target 28,5%. Kecepatan 23,75%. GMV dari iklan 23,75%. Jumlah optimasi 19% (target 20 per bulan). Catatan mingguan SPV 5%.

## Khusus SPV

- **Assign Advertiser** ada di halaman Ads untuk klien yang sudah punya AM. Centang "Hanya yang belum punya advertiser" untuk melihat yang tertinggal.
- **Tetapkan PIC** dan **Set SLA** di halaman Brief. Tanpa SLA, kecepatan tim tidak dinilai.
- Isi **Catatan Divisi** di Rekap Mingguan sebelum AM menutupnya.

## Kalau macet

| Pesan | Solusi |
|---|---|
| `[selisih rekonsiliasi … melebihi ambang 0.5%]` | Ekspor semua berkas dengan rentang tanggal yang sama persis |
| `[berkas … belum ikut diunggah …]` | Tambahkan berkas wajib yang disebut |
| `[berkas dalam batch berasal dari bulan kalender berbeda …]` | Satu ZIP hanya boleh berisi satu bulan |
| `[ID Toko di berkas … tidak sama …]` | Salah pilih toko, atau Shop ID di data klien salah |
| `[kampanye belum dapat diluncurkan …]` | Ada materi Creative yang ditautkan tetapi belum disetujui. Tunggu disetujui, atau lepas tautannya |
| `[ekspor Analitik Produk wajib diunggah …]` | Tambahkan ekspor Analitik Produk, lalu scan ulang |
| `[berkas ini ekspor "Ringkasan data" …]` | Unduh ulang ekspor per SKU, bukan ringkasan |

## Checklist

**Harian**

- Setiap perubahan iklan tercatat di Optimization Log
- Status Brief dan kampanye sama dengan kondisi di platform

**Mingguan**

- PDT semua klien Terverifikasi
- Laporan Mingguan Ads terkirim dari halaman Brief
- SKU baru yang diiklankan sudah lewat riset dan tercatat di Decision Log

**Awal bulan**

- PDT bulan penuh semua klien Terverifikasi, cukup awal supaya AM bisa menerbitkan laporan paling lambat tanggal 5

## 4 aturan wajib

1. **Aktivitas Harian diisi tiap hari** sebelum pulang, di **Beranda → Aktivitas Harian**. Cukup 1 menit.
2. **Status tugas diperbarui di hari yang sama.** Klik Mulai Kerjakan saat mulai, Submit dengan link saat selesai.
3. **Rekap Mingguan ditutup AM tiap minggu.** Perbarui status Anda sebelum ditutup, supaya hasilnya ikut terhitung.
4. **Pekerjaan di luar CDPS tidak dihitung.** Contoh: kirim data ke AM lewat WhatsApp bukan pengganti upload PDT.
