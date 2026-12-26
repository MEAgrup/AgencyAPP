# Tutorial CDPS: Marketing

> Berlaku per 23 Desember 2026. Waktu baca 3 menit. Semua gambar memakai data contoh.

**Tugas Anda di CDPS:** mencatat campaign, budget, dan lead, supaya terlihat campaign mana yang benar-benar menghasilkan klien.

## Yang wajib dikerjakan

| Kapan | Kerjakan | Menu | Kalau dilewati |
|---|---|---|---|
| Sebelum campaign jalan | Buat Campaign | Sales & Marketing → Campaign Marketing | Lead dan closing tidak bisa dikaitkan ke campaign |
| Budget ditetapkan | Isi Budget | Klik ID campaign | CPL dan ROAS tampil "—" |
| Tiap hari ada lead | Import lead **dengan Campaign ID** | Sales & Marketing → Leads → tab Import | Sales tidak menerima lead |
| Tiap minggu | Cek hasil | Tim & Kinerja → Performa Marketing | Budget jalan tanpa evaluasi |

## 1. Buat campaign

![Buat campaign](https://app.meagency.co.id/panduan/marketing/01-campaign.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/marketing/01-campaign.png)

1. Isi nama, channel, Online/Offline, dan tanggal mulai, lalu klik **Buat Campaign**.

Klik ID campaign, lalu **Ubah ke Active**. Di **Performance Record**, isi Budget. Salin **Campaign ID** (contoh CMP-202612-0001) untuk langkah berikutnya.

## 2. Import lead

![Import lead](https://app.meagency.co.id/panduan/marketing/02-import.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/marketing/02-import.png)

1. Buka tab **Import**.
2. Satu lead: isi data dan **Campaign ID**, lalu klik **Import**.
3. Banyak lead: isi **Campaign ID**, tempel data dengan format `lead_name,phone_number,email,source`, lalu klik **Import Bulk**.

Layar menulis Campaign ID "opsional". **Tetap wajib Anda isi.** Tanpa itu, hasilnya tidak masuk ke campaign mana pun.

Setelah import, **kabari Sales**. Sistem tidak mengirim notifikasi untuk lead hasil import.

## 3. Baca hasilnya

| Angka | Datang dari |
|---|---|
| Leads | Import Anda |
| Real Leads | Sales mengisi Qualified Form |
| Attributed Sales | Sales melakukan closing |
| Collected-ROAS | Finance memverifikasi pembayaran |

Real Leads rendah bisa berarti lead kurang cocok, atau Sales belum memperbarui statusnya. Cek ke Sales dulu sebelum mengganti campaign.

## Hasil kerja Anda mengalir ke mana

- **Sales:** lead masuk Pool dan siap diklaim
- **Director:** ROAS per campaign menjadi dasar pembagian budget
- Marketing **tidak punya skor otomatis** di Team Performance. Ukurannya CPL, CPRL, dan ROAS

## Kalau macet

| Pesan | Solusi |
|---|---|
| `[data tidak lengkap, baris tidak diimport]` | Nama atau nomor kosong, atau nomornya tidak valid |
| `[campaign belum/tidak aktif, lead tidak bisa diimport]` | Campaign sudah Closed. Pakai campaign lain |
| `[lead sudah ada & sedang diproses, tidak diimport]` | Lead sudah ada, tidak perlu diulang |
| `[data tidak ditemukan]` | Campaign ID salah ketik |

## Checklist

**Harian**

- Lead hari ini sudah diimport dengan Campaign ID
- Sales sudah dikabari

**Mingguan**

- Budget semua campaign aktif sudah diperbarui
- Performa Marketing sudah dicek

## 4 aturan wajib

1. **Aktivitas Harian diisi tiap hari** sebelum pulang, di **Beranda → Aktivitas Harian**. Cukup 1 menit.
2. **Lead dan budget diperbarui di hari yang sama.**
3. **Rekap Mingguan ditutup AM tiap minggu.** Kalau AM meminta data dari Anda, jawab sebelum rekapnya ditutup.
4. **Pekerjaan di luar CDPS tidak dihitung.** Contoh: lead yang hanya dikirim lewat WhatsApp ke Sales tidak dihitung sebagai hasil campaign.
