# Tutorial CDPS: Ads (Advertiser)

> Berlaku per 23 Desember 2026. Waktu baca 5 menit. Semua gambar memakai data contoh.

**Tugas Anda di CDPS:** mengunggah data toko (PDT) dan mencatat kampanye iklan. Data yang Anda unggah dipakai oleh Account, Sales, klien, dan MCN MEA.

## Yang wajib dikerjakan

| Kapan | Kerjakan | Menu | Kalau dilewati |
|---|---|---|---|
| Tiap minggu | Upload PDT minggu yang baru selesai | Laporan Klien → Upload Data Toko (PDT) | AM tidak bisa mengirim laporan mingguan |
| Awal bulan | Upload PDT satu bulan penuh, tanggal 1 sampai akhir bulan | Laporan Klien → Upload Data Toko (PDT) | AM tidak bisa menerbitkan laporan wajib sebelum tanggal 5. Showcase, PX, dan ROAS klien tidak bergerak |
| Brief baru masuk | Klik Mulai, buat kampanye, Submit | Delivery → Ads | Skor Anda kosong walau iklannya jalan |
| Setiap mengubah iklan | Catat Optimasi | Halaman kampanye | Optimasi dihitung nol |

## 1. Upload PDT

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

Kalau ada yang salah, Anda dan AM pemilik klien mendapat notifikasi **Upload PDT perlu diperbaiki**. Klik notifikasinya untuk langsung membuka batch itu dan daftar perbaikannya.

## 2. Ke mana data PDT mengalir

| Data PDT Anda | Dipakai untuk | Yang memakai |
|---|---|---|
| Mingguan | Laporan mingguan ringkas | AM, klien |
| Bulanan | Laporan bulanan dan skor toko | AM, klien |
| Bulanan, 3 kali berturut | **Showcase Klien Terbaik** | Sales, untuk mencari klien baru |
| Bulanan, tanggal 1 s/d akhir bulan | **Product Exchange**, produk GMV Rp200 juta ke atas | Kreator MCN MEA |
| Bulanan | ROAS dan skor kesehatan klien | Skor Anda dan AM |
| Semua | Isi otomatis Master Deck dan Strategi | AM |

Satu upload yang terlewat menghentikan semua baris di atas.

## 3. Kerjakan Brief dan buat kampanye

Di **Delivery → Ads**, cari Brief di **Antrean Brief Ads**. Brief klien baru ada di tab **Semua klien**. Klik **Mulai**.

![Buat kampanye](https://app.meagency.co.id/panduan/ads/01-ads.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/ads/01-ads.png)

1. Pilih Brief-nya, lalu isi platform, budget harian, tanggal, dan tipe iklan.
2. Klik **Buat Kampanye**.

Tulis target dengan angka, contoh **ROAS 4**. Target tanpa angka tidak bisa dinilai.

Setelah itu buka Brief, isi **Link hasil pengerjaan**, klik **Submit**, dan tunggu AM menyetujui. Setelah disetujui, buka kampanye dan klik **Mulai Iklan**. **Tanpa Mulai Iklan, ROAS tidak terhitung.**

## 4. Catat setiap optimasi

![Optimization Log](https://app.meagency.co.id/panduan/ads/02-kampanye.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/ads/02-kampanye.png)

1. Isi nilai sebelum, nilai sesudah, dan alasan, lalu klik **Catat Optimasi**.

Perubahan budget lebih dari 50% harus dicatat oleh AM atau SPV.

## Skor Anda

ROAS terhadap target 28,5%. Kecepatan 23,75%. GMV dari iklan 23,75%. Jumlah optimasi 19% (target 20 per bulan). Catatan mingguan SPV 5%.

## Khusus SPV

- **Tetapkan PIC** dan **Set SLA** di halaman Brief. Tanpa SLA, kecepatan tim tidak dinilai.
- Isi **Catatan Divisi** di Rekap Mingguan sebelum AM menutupnya.

## Kalau macet

| Pesan | Solusi |
|---|---|
| `[selisih rekonsiliasi … melebihi ambang 0.5%]` | Ekspor semua berkas dengan rentang tanggal yang sama persis |
| `[berkas … belum ikut diunggah …]` | Tambahkan berkas wajib yang disebut |
| `[berkas dalam batch berasal dari bulan kalender berbeda …]` | Satu ZIP hanya boleh berisi satu bulan |
| `[ID Toko di berkas … tidak sama …]` | Salah pilih toko, atau Shop ID di data klien salah |
| `[kampanye belum dapat diluncurkan …]` | Brief belum disetujui AM |

## Checklist

**Harian**
- Setiap perubahan iklan tercatat di Optimization Log
- Status Brief sesuai kondisi sebenarnya

**Mingguan**
- PDT semua klien Terverifikasi
- Laporan Mingguan Ads terkirim dari halaman Brief

**Awal bulan**
- PDT bulan penuh semua klien Terverifikasi, cukup awal supaya AM bisa menerbitkan laporan paling lambat tanggal 5

## 4 aturan wajib

1. **Aktivitas Harian diisi tiap hari** sebelum pulang, di **Beranda → Aktivitas Harian**. Cukup 1 menit.
2. **Status tugas diperbarui di hari yang sama.** Klik Mulai Kerjakan saat mulai, Submit dengan link saat selesai.
3. **Rekap Mingguan ditutup AM tiap minggu.** Perbarui status Anda sebelum ditutup, supaya hasilnya ikut terhitung.
4. **Pekerjaan di luar CDPS tidak dihitung.** Contoh: kirim data ke AM lewat WhatsApp bukan pengganti upload PDT.
