# Tutorial CDPS: Ads (Advertiser)

> Berlaku per 23 Desember 2026. Waktu baca 7 menit. Semua gambar memakai data contoh.

**Tugas Anda di CDPS:** memilih SKU dan video yang layak diiklankan, menjalankan kampanye, lalu mengunggah hasilnya ke PDT. Data yang Anda unggah dipakai oleh Account, Sales, klien, dan MCN MEA.

**Urutan kerja:** Terima penugasan → Riset SKU dan video → Budget dan kampanye → Optimasi → Upload PDT

## Yang wajib dikerjakan

| Kapan | Kerjakan | Menu | Kalau dilewati |
|---|---|---|---|
| Tiap minggu | Upload PDT minggu yang baru selesai | Klien → Upload Data Toko (PDT) | AM tidak bisa mengirim laporan mingguan |
| Awal bulan | Upload PDT satu bulan penuh, tanggal 1 sampai akhir bulan | Klien → Upload Data Toko (PDT) | AM tidak bisa menerbitkan laporan wajib sebelum tanggal 5. Showcase, PX, dan ROAS klien tidak bergerak |
| Klien baru, sebelum pasang iklan | Riset SKU dan video | MEA AI Tools → Shopee Screening SKU atau TikTok Ads Scanner | Budget habis di SKU yang belum layak |
| Brief baru masuk | Klik Mulai, buat kampanye, Submit | Delivery → Papan Divisi → Ads | Skor Anda kosong walau iklannya jalan |
| Setiap mengubah iklan | Catat Optimasi | Halaman kampanye | Optimasi dihitung nol |

## 1. Terima penugasan

Head of Account memilih Anda lewat **Assign Advertiser**. Brief Ads untuk layanan itu otomatis memakai nama Anda sebagai PIC.

- Brief muncul di **Delivery → Papan Divisi → Ads → Klien saya** setelah AM mengirimnya.
- Penunjukan saja belum mengirim notifikasi. Kalau sudah diberi tahu tetapi Brief belum ada, tanyakan ke AM.
- Riset (langkah 2) bisa dimulai sebelum Brief datang.

## 2. Riset SKU dan video

Keduanya ada di menu **MEA AI Tools**. Pilih kliennya dulu. Hasil tersimpan di riwayat klien.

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

**Memilih video winning:** lihat tabel **Angle konten** dan pilih angle berlabel **lolos benchmark**. Scanner belum menampilkan daftar videonya. Buka ekspor Video Kreator atau Video Toko, urutkan kolom **GPM (Rp)** dari yang tertinggi, lalu pilih video yang GMV-nya sudah ada.

**Catat pilihan Anda.** Shopee: klik **keputusan** di baris SKU-nya. TikTok: buka **Shopee Screening SKU → C · Decision Log**, ganti Platform ke TikTok, lalu ketik nama SKU-nya. Pilih **Loloskan ke iklan** atau **Tolak**, isi nilai dan target metriknya, lalu klik **Catat keputusan**.

## 3. Budget dan kampanye

Di **Papan Divisi → Ads**, cari Brief di **Antrean Brief Ads**. Brief yang belum punya PIC ada di tab **Semua klien**. Klik **Mulai**.

![Buat kampanye](https://app.meagency.co.id/panduan/ads/01-ads.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/ads/01-ads.png)

1. Pilih Brief-nya, lalu isi platform, budget harian, tanggal, dan tipe iklan.
2. Klik **Buat Kampanye**.

**Menentukan Budget Harian:**

- TikTok: pakai kolom **Budget/hari** dari hasil scan. SKU yang baru mulai tes disarankan Rp200.000 per hari.
- Shopee: mulai dari SKU rute SCALE dan KANDIDAT IKLAN, dengan CPC tidak melewati **CPC maks**.
- Total semua kampanye tidak boleh melewati budget yang disepakati AM dengan klien. Kalau angkanya tidak tertulis di Brief, tanyakan ke AM.

Tulis target dengan angka, contoh **ROAS 4**. Target tanpa angka tidak bisa dinilai.

Setelah itu buka Brief, isi **Link hasil pengerjaan**, klik **Submit**, dan tunggu AM menyetujui. Setelah disetujui, buka kampanye dan klik **Mulai Iklan**. **Tanpa Mulai Iklan, ROAS tidak terhitung.**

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
| Diproses | Berkas kurang. Baca kotak "Berkas yang kurang", lengkapi, unggah lagi |
| Menunggu Konfirmasi Identitas | Klik **Konfirmasi Identitas**. Cukup sekali per toko |
| Ditolak | Baca alasannya, ekspor ulang, unggah lagi |
| Terverifikasi | Selesai. Kabari AM |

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

**Syarat ROAS terisi dari PDT:** laporan bulanan sudah diterbitkan AM, dan kampanye di platform yang sama berstatus **[Active]** saat itu. Kampanye yang masih [Setting] atau sudah [Ended] tidak mendapat angka.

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
| `[ekspor Analitik Produk wajib diunggah …]` | Tambahkan ekspor Analitik Produk, lalu scan ulang |
| `[berkas ini ekspor "Ringkasan data" …]` | Unduh ulang ekspor per SKU, bukan ringkasan |

## Checklist

**Harian**
- Setiap perubahan iklan tercatat di Optimization Log
- Status Brief sesuai kondisi sebenarnya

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
