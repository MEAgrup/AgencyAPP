# Tutorial CDPS: HR dan OD

> Berlaku per 23 Desember 2026. Waktu baca 3 menit. Semua gambar memakai data contoh.

**Tugas Anda di CDPS:** memastikan setiap orang punya akses yang benar, dan memantau apakah tim benar-benar memakai sistemnya.

**Bedanya:** divisi HR bisa mengubah data karyawan. OD bisa membaca semua halaman, tapi tidak menyetujui apa pun.

## Yang wajib dikerjakan

| Kapan | Siapa | Kerjakan | Menu | Kalau dilewati |
|---|---|---|---|---|
| Karyawan masuk | HR | Tambah Karyawan | Admin → Karyawan | Tidak bisa login dan tidak bisa diberi tugas |
| Pindah posisi | HR | Mutasi | Admin → Karyawan | Hak akses dan skornya salah |
| Karyawan keluar | HR | Resign, **sesudah** serah terima | Admin → Karyawan | Akses masih terbuka |
| Tiap minggu | OD | Pantau pemakaian | Tim & Kinerja → Adopsi Sistem | Tim yang berhenti memakai CDPS tidak ketahuan |

## 1. Tambah karyawan

![Halaman Karyawan](https://app.meagency.co.id/panduan/hr-od/01-tambah.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/hr-od/01-tambah.png)

1. Klik **+ Tambah Karyawan**, pilih orangnya dari HRIS, lalu pilih **Divisi + Jabatan**.

Loginnya memakai password HRIS. Posisi tidak ada di daftar? Minta Direktur menambahkannya di **Role Mapping**.

Karyawan baru selalu mulai sebagai Staff. Yang menjadikan Lead atau SPV adalah Direktur.

## 2. Mutasi, resign, dan reset password

- **Mutasi:** klik **Mutasi**, pilih posisi baru, **Simpan**. Berlaku setelah ia login ulang.
- **Resign:** baca daftar **Yang masih menunjuk namanya**, pindahkan dulu klien dan tugasnya, baru klik **Cabut akses permanen**. **Tidak bisa dibatalkan.**
- **Lupa password:** akun HRIS direset lewat HRIS. Akun lain lewat **Setel Password Sementara**.

## 3. Pantau Adopsi Sistem (OD)

![Adopsi Sistem](https://app.meagency.co.id/panduan/hr-od/02-adopsi.png)

[Perbesar gambar](https://app.meagency.co.id/panduan/hr-od/02-adopsi.png)

Lihat kolom **Cakupan Fitur**: berapa bagian menu yang benar-benar dibuka orang itu.

- Yang rendah **didampingi**, bukan dihukum. Halaman ini bukan komponen penilaian
- Tanyakan langkah mana yang membuat mereka berhenti, lalu kirim halaman tutorial divisinya
- Laporkan kendala sistem yang berulang ke tim CDPS

## Hasil kerja Anda mengalir ke mana

- **Semua divisi:** jabatan yang benar menentukan menu yang tampil dan siapa yang bisa diberi tugas
- **Team Performance:** skor dihitung sesuai divisi yang Anda pasang
- HR dan OD tidak punya skor otomatis

## Kalau macet

| Pesan | Solusi |
|---|---|
| `[divisi/jabatan tidak dikenali …]` | Minta Direktur menambah posisinya di Role Mapping |
| `[karyawan dengan ID atau email itu sudah terdaftar]` | Cari namanya di daftar. Mungkin tinggal Mutasi |
| `[akun terhubung ke HRIS, ganti password lewat HRIS]` | Reset di HRIS |
| Karyawan login tapi menunya kosong | Jabatannya belum dipetakan. Minta Direktur |

## Checklist

**Harian**

- Karyawan masuk, pindah, dan keluar sudah diperbarui

**Mingguan (OD)**

- Adopsi Sistem dicek per divisi
- Tim dengan cakupan rendah sudah didampingi

## 4 aturan wajib

1. **Aktivitas Harian diisi tiap hari** sebelum pulang, di **Beranda → Aktivitas Harian**. Cukup 1 menit.
2. **Perubahan karyawan dicatat di hari yang sama.**
3. **Rekap Mingguan ditutup AM tiap minggu.** OD ikut memantau klien yang rekapnya belum ditutup.
4. **Pekerjaan di luar CDPS tidak dihitung.**
