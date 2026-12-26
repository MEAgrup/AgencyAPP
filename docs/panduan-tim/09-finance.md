# Tutorial CDPS: Finance

> Berlaku per 23 Desember 2026. Waktu baca 4 menit. Semua gambar memakai data contoh.

**Tugas Anda di CDPS:** memverifikasi uang masuk. **Klien baru dikerjakan tim setelah Anda memverifikasi pembayaran pertamanya**, jadi ini pekerjaan nomor satu setiap hari.

## Yang wajib dikerjakan

| Kapan | Kerjakan | Menu | Kalau dilewati |
|---|---|---|---|
| Tiap hari | Verifikasi pembayaran | Keuangan → Finance | Klien tidak masuk ke Account, omzet dan komisi Sales tertahan |
| Tiap hari | **Scan Sekarang** (SPV) | Keuangan → Reminder Pembayaran | Pengingat jatuh tempo tidak terkirim ke siapa pun |
| Maksimal 1 hari kerja | Permintaan ke Finance (bayar kreator, top-up saldo) | Keuangan → Finance | Kreator dan iklan tertahan |
| Saat ada pengajuan | Verifikasi refund | Keuangan → Antrean Refund | Layanan klien menggantung |
| Tiap bulan | Rekap selisih, lalu Tutup Buku (SPV) | Keuangan | Angka bulan lalu masih bisa berubah |

## 1. Verifikasi pembayaran

![Antrean Finance](https://app.meagency.co.id/panduan/finance/01-antrean.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/finance/01-antrean.png)

1. Klik ID transaksi. Dahulukan yang berstatus **[Menunggu Verifikasi]**.

![Form Verifikasi](https://app.meagency.co.id/panduan/finance/02-verifikasi.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/finance/02-verifikasi.png)

1. Pilih **Termin** yang dibayar.
2. Isi **Jumlah Diterima** sesuai mutasi bank.
3. Klik **Simpan Verifikasi**.

Uang masuk kurang dari tagihan? Sistem menanyakan apakah sisanya ditagih lagi. Pilih **Ya** kalau masih ditagih. Pilih **Tidak** kalau selisihnya direlakan, dan nilainya masuk Rekap Selisih.

Link kontrak diisi Sales, bukan Finance. Label **Belum SPK** tidak menghalangi verifikasi.

## 2. Scan reminder tiap pagi (SPV)

![Scan Sekarang](https://app.meagency.co.id/panduan/finance/03-scan.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/finance/03-scan.png)

1. Klik **Scan Sekarang**.

Tombol ini **tidak berjalan sendiri**. Tanpa diklik, Sales tidak menerima pengingat termin H-3, termin lewat tempo, dan SPK yang belum lengkap.

## 3. Bayar kreator, top-up, dan refund

- **Permintaan ke Finance:** klik **Proses**, lakukan pembayaran, lalu klik **Selesai**. Menolak wajib isi alasan.
- **Refund:** klik **Verifikasi**, isi nilai, tanggal, dan rekening klien, lalu **Setujui & Proses Refund**. Setelah disetujui, layanan klien otomatis batal.

## Hasil kerja Anda mengalir ke mana

- **Account:** klien muncul di antrean begitu pembayaran pertama diverifikasi, walau baru sebagian
- **Sales:** omzet dan komisi diakui sesuai uang yang terverifikasi
- **Marketing:** ROAS dari uang yang benar-benar diterima ikut terisi
- Finance **tidak punya skor otomatis** di Team Performance

## Khusus SPV Finance

- **Scan Sekarang** tiap pagi
- **Ubah Transaksi** untuk mengganti skema bayar. Butuh ACC Direktur
- **Tutup Buku** setelah bulan selesai. Hanya Direktur yang bisa membukanya lagi

## Kalau macet

| Pesan | Solusi |
|---|---|
| `[data tidak lengkap …]` | Termin belum dipilih, atau pertanyaan "tagihkan kembali" belum dijawab |
| `[jumlah melebihi total transaksi, periksa kembali]` | Cek nominal dan verifikasi ganda. Kalau transaksinya ber-PPN dan nominalnya benar, laporkan ke tim CDPS |
| `[pengajuan refund harus diputus oleh Finance lain …]` | Minta rekan Finance yang memutus |
| `[buku bulan … sudah ditutup …]` | SPV mencatat jurnal koreksi di bulan berjalan |

## Checklist harian

- Tidak ada transaksi **[Menunggu Verifikasi]** yang uangnya sudah masuk
- Permintaan ke Finance selesai dalam 1 hari kerja
- Scan reminder sudah diklik SPV

## 4 aturan wajib

1. **Aktivitas Harian diisi tiap hari** sebelum pulang, di **Beranda → Aktivitas Harian**. Cukup 1 menit.
2. **Pembayaran diverifikasi di hari yang sama** saat uangnya masuk.
3. **Rekap Mingguan ditutup AM tiap minggu.** Kalau AM meminta data dari Anda, jawab sebelum rekapnya ditutup.
4. **Pekerjaan di luar CDPS tidak dihitung.** Contoh: konfirmasi "sudah transfer" di WhatsApp belum dihitung sampai diverifikasi di CDPS.
