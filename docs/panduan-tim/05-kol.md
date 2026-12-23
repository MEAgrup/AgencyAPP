# Tutorial CDPS: KOL

> Berlaku per 23 Desember 2026. Waktu baca 4 menit. Semua gambar memakai data contoh.

**Tugas Anda di CDPS:** mencatat setiap kreator dari booking sampai konten lolos QC dan dibayar.

## Yang wajib dikerjakan

| Kapan | Kerjakan | Menu | Kalau dilewati |
|---|---|---|---|
| Brief masuk | Terima & Proses | Delivery → Papan Divisi → KOL | AM tidak tahu Brief diterima |
| Kreator deal | Buat Booking | Halaman Brief | Kreator tidak masuk hitungan klien |
| Status kreator berubah | Klik tombol di Aksi Lifecycle | Halaman Booking | Rekap AM menampilkan 0 kreator |
| Konten lolos QC | Buat Payment Request, lalu **Ajukan ke Finance** | Halaman Booking | Kreator tidak dibayar |

## 1. Buat booking

![Buat booking](https://app.meagency.co.id/panduan/kol/01-booking.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/kol/01-booking.png)

1. Isi **Platform** dan pilih **Source Pool**. Utamakan MCN MEA Roster.
2. Banyak kreator? Pakai **Unggah Excel/CSV**. Maksimal 50 baris.
3. Klik **Buat Booking**.

Nama Creator dan Agreed Rate wajib. Barter diisi **0**.

## 2. Perbarui status kreator

![Aksi Lifecycle](https://app.meagency.co.id/panduan/kol/02-lifecycle.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/kol/02-lifecycle.png)

Klik ID booking. Tombolnya berganti sesuai tahap:

| Yang terjadi | Klik |
|---|---|
| Kreator setuju | **Book Creator** |
| Kreator mulai membuat konten | **Mulai Konten** |
| Konten tayang | Isi Content Link → **Submit Content** → **Kirim ke QC** |
| Konten sesuai | **Pass QC** |
| Perlu perbaikan | Isi QC Notes → **Fail QC (Minta Revisi)**. Hanya bisa 1 kali |
| Kreator tidak merespons | Isi QC Notes → **Eskalasi Booking** |

QC dilakukan tim KOL sendiri, bukan AM.

## 3. Bayar kreator: dua klik, jangan berhenti di satu

1. Di halaman booking, isi rekening lalu klik **Buat Payment Request**.
2. Buka Payment Request itu dan klik **Ajukan ke Finance**.

![Ajukan ke Finance](https://app.meagency.co.id/panduan/kol/03-ajukan-finance.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/kol/03-ajukan-finance.png)

Tanpa klik kedua, Finance tidak melihat permintaannya. Setelah diajukan, tenggat Finance 1 hari kerja.

## 4. Catat GMV kreator

Setelah konten lolos QC, isi **Record Attributed GMV**. Catat sebelum AM menutup Rekap Mingguan. Sesudah ditutup, angkanya tidak ikut.

## Hasil kerja Anda mengalir ke mana

- **AM:** jumlah kreator lolos QC dan GMV-nya masuk Rekap Mingguan klien
- **Finance:** Payment Request menjadi antrean pembayaran
- **Brief selesai** kalau jumlah booking sesuai target dan semuanya lolos QC atau di-drop
- **Skor Anda:** jumlah kreator lolos QC 28,5%, tingkat lolos QC 23,75%, sedikit eskalasi 23,75%, kecepatan 19%, catatan mingguan 5%

## Khusus SPV

- **Simpan Coordinator** dan **Simpan SLA** di halaman booking. Tanpa SLA, kecepatan tidak dinilai
- Putuskan eskalasi di **Beranda → Persetujuan**: **Lanjutkan** atau **Drop booking**
- Tiap minggu, isi **Catatan Divisi** di **Delivery → Rekap Mingguan**

## Kalau macet

| Pesan | Solusi |
|---|---|
| `[batas revisi kreator tercapai …]` | Pakai **Eskalasi Booking** |
| `[permintaan pembayaran hanya dapat dibuat setelah booking QC Passed]` | Selesaikan QC dulu |
| `[anda tidak memiliki akses untuk mengerjakan booking ini]` | Anda bukan Coordinator-nya. Minta SPV mengalihkan |

## Checklist harian

- Status semua booking sesuai kondisi kreator hari ini
- Payment Request sudah diajukan ke Finance, bukan hanya dibuat

## 4 aturan wajib

1. **Aktivitas Harian diisi tiap hari** sebelum pulang, di **Beranda → Aktivitas Harian**. Cukup 1 menit.
2. **Status booking diperbarui di hari yang sama** saat kondisi kreator berubah.
3. **Rekap Mingguan ditutup AM tiap minggu.** Perbarui status Anda sebelum ditutup, supaya hasilnya ikut terhitung.
4. **Pekerjaan di luar CDPS tidak dihitung.** Contoh: kreator yang hanya tercatat di spreadsheet atau WhatsApp belum dihitung.
