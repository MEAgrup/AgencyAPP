# Tutorial User CDPS — Lanjutan 15 Des 2026

> Bahan untuk ditambahkan ke Google Doc "Tutorial & Changelog CDPS (Agency App) MEA"
> (append, bukan menimpa). Ditulis dari kode PR *Lead = cakupan tim, SPV = cakupan se-divisi*.
> Keputusan: `docs/decisions/2026-12-15-lead-cakupan-tim-spv-divisi.md` (Yohan, 15 Des 2026).
> Bagian 8 ditulis dari PR *PIC Brief KOL terisi dari Coordinator booking* (`docs/decisions/2026-12-15-pic-brief-kol-dari-coordinator.md`).

---

## Changelog — Update 15 Des 2026

| Perubahan | Pelapor | Role terdampak | Status |
|---|---|---|---|
| Level akses baru **SPV** (melihat data SE-DIVISI — sama dengan "Lead" sebelum hari ini) | Tim OD, 14 Des | Semua yang sekarang Lead | Menunggu review |
| **Lead** kini hanya melihat data dirinya + **anggota tim yang ditugaskan kepadanya** (boleh lintas divisi) | Tim OD, 14 Des | Lead, Client Operation Lead | Menunggu review |
| Tombol **Aktifkan/Nonaktifkan SPV** dan **Aktifkan/Nonaktifkan Lead** di Admin › Role Mapping | Tim OD, 14 Des | Direktur | Menunggu review |
| Halaman baru **Tim & Kinerja › Tim Lead** untuk mengatur anggota tim seorang Lead | Tim OD, 14 Des | Direktur, SPV | Menunggu review |
| Kolom **Level Akses** di Direktori Karyawan | Tim OD, 14 Des | Direktur, OD, HR | Menunggu review |
| **PIC Brief** KOL otomatis terisi dari **Coordinator** booking pertama (sebelumnya tetap "—") | Yulianti (Head of Account), 14 Des | Lead KOL, staff KOL, AM, Head of Account, OD, Director | Menunggu review |

---

## 1. Apa bedanya Lead dan SPV?

| | Staff | **Lead** | **SPV** |
|---|---|---|---|
| Data sendiri | ✅ | ✅ | ✅ |
| Data anggota tim yang ditugaskan (lintas divisi) | ❌ | ✅ | — |
| Data seluruh divisi | ❌ | ❌ | ✅ |

- **SPV (Supervisor)** melihat dan bertindak atas **seluruh divisinya** — persis seperti "Lead" sebelum 15 Des 2026. SPV Account juga melihat Aktivitas Harian divisi Ads, KOL, AI Optimizer, dan Store Operation.
- **Lead** melihat datanya sendiri seperti staff, **ditambah** klien, aktivitas harian, tugas, brief/aset, Health, dan skor Performance milik **anggota timnya**. Anggota tim boleh dari divisi mana pun (contoh: Lead Account dengan anggota AM, KOL, dan Store Operation).
- Lead **tidak** lagi melihat seluruh divisi. AM lain di divisi yang sama yang bukan anggota timnya tidak terlihat.
- Bila seseorang punya SPV dan Lead sekaligus, yang berlaku **SPV**.

**Yang bisa dilakukan Lead atas anggota timnya:** memberi & membatalkan Penugasan, memutuskan block request yang diajukan anggota tim, mengajukan Hold/Void/Penutupan layanan klien anggota tim, mengelola komplain dan Plan/Rekap Mingguan klien anggota tim, melihat My Tasks anggota tim.
**Yang tetap khusus SPV:** menyetujui Hold/Void/Penutupan layanan (Penutupan sejak 29 Des 2026), membuka ulang Rekap yang tertutup otomatis, reset password, jadwal studio Creative, gerbang Sales/Finance.

---

## 2. Direktur: mengaktifkan SPV atau Lead

**Role:** Direktur saja.

1. Buka **Admin › Role Mapping**, gulir ke **Layered Roles (OD / Direktur / SPV / Lead)**.
2. Pilih karyawan di kotak **Karyawan**. Di bawahnya tampil **Level Akses sekarang**.
3. Klik **Aktifkan SPV** (melihat se-divisi) atau **Aktifkan Lead** (melihat anggota timnya saja).
4. Untuk mencabut: **Nonaktifkan SPV** / **Nonaktifkan Lead**. Tidak ada yang dihapus — riwayatnya tercatat.
5. Perubahan berlaku saat karyawan itu login ulang / token disegarkan (biasanya dalam satu jam).

> Divisi SPV/Lead mengikuti pemetaan jabatannya di Role Mapping. Pastikan jabatan karyawan sudah dipetakan ke divisi yang benar.

---

## 3. Direktur / SPV: mengatur anggota tim seorang Lead

**Role:** Direktur (semua Lead), atau SPV (hanya Lead yang **sedivisi** dengannya). OD dan HR hanya bisa melihat; Lead sendiri hanya bisa melihat timnya.

1. Buka **Tim & Kinerja › Tim Lead** (atau dari **Admin › Karyawan**, klik tautan **Atur Anggota Tim** di kolom Level Akses seorang Lead).
2. Pilih Lead di kotak **Lead**.
3. Di **Tambah Anggota (lintas divisi)**, pilih karyawan → **Tambah Anggota**.
4. Untuk mengeluarkan anggota: klik **Nonaktifkan** pada barisnya. Klik **Aktifkan Lagi** bila ia kembali.
5. Perubahan tim berlaku **seketika** (tanpa perlu login ulang).

**Pesan yang mungkin muncul:**
- `[karyawan ini belum berlevel Lead — aktifkan Lead di Admin › Role Mapping lebih dulu]` — aktifkan Lead dulu (langkah 2).
- `[hanya Direktur atau SPV sedivisi yang dapat mengatur anggota tim Lead ini]` — Anda bukan Direktur atau bukan SPV di divisi Lead itu.
- `[Lead tidak dapat menjadi anggota timnya sendiri]`.

---

## 4. Membaca kolom Level Akses di Direktori Karyawan

**Role:** Direktur, OD, HR.

Buka **Admin › Karyawan**. Kolom **Level Akses** menunjukkan:
- **SPV** — melihat se-divisi.
- **Lead** — melihat anggota timnya; di sebelahnya tertulis jumlah anggota aktif dan tautan **Atur Anggota Tim**.
- **Staff** — data sendiri.
- **—** — jabatannya belum dipetakan di Role Mapping (belum punya akses divisi).
- Lencana tambahan: **OD**, **Direktur**, **Sales Admin**.

Nilainya dihitung server dari aturan yang sama dengan login, jadi selalu sama dengan akses sebenarnya.

---

## 5. Form Tambah Karyawan memang tidak punya Level Akses

Ini disengaja. Karyawan baru masuk sebagai **Staff** mengikuti pemetaan divisi/jabatannya. Bila perlu SPV atau Lead, Direktur mengaktifkannya **sesudah** karyawan ditambahkan (bagian 2), lalu Direktur/SPV mengisi anggota timnya (bagian 3).

---

## 6. Yang dilihat Lead di layar sehari-hari

- **Riwayat Aktivitas Harian**: aktivitas dirinya + anggota timnya (filter Nama Karyawan/Jabatan tetap bisa dipakai).
- **Penugasan**: kotak **Ditugaskan Kepada (anggota tim Anda)** berisi anggota tim aktif, lintas divisi.
- **Persetujuan › Block Request** / **Tasks › Block Requests**: permintaan yang diajukan anggota timnya.
- **My Tasks**: bisa membuka tugas anggota tim (isi Employee ID anggota).
- **Health**, **Kinerja Divisi / Team Performance**, **Antrean Layanan Klien**, **Strategi**: klien dan skor anggota timnya.
- **Tim & Kinerja › Tim Lead**: melihat daftar anggota timnya sendiri.

---

## 7. Task Saya untuk staff divisi eksekusi (perbaikan 16 Des 2026)

Task Saya menampilkan semua Brief/Asset/Booking yang PIC-nya Anda. Kalau kosong padahal Lead sudah menetapkan PIC, laporkan; sementara itu buka Antrian Divisi dan cari nama Anda di kolom PIC.

---

## 8. Delivery › KOL: PIC Brief otomatis = Coordinator booking pertama

**Role:** Lead KOL, staff KOL (Coordinator), Director; yang membaca: AM, Head of Account, OD.

PIC Brief KOL kini otomatis diisi dengan **Coordinator booking pertama**: saat Lead KOL membuka Brief di **Delivery › KOL** lalu **Buat Booking Baru** dan memilih **Coordinator** (atau staff KOL membuat booking sendiri tanpa memilih Coordinator — ia otomatis jadi Coordinator), dan Brief itu **belum punya PIC**, nama Coordinator langsung tampil sebagai **PIC Brief** di detail brief, kolom **PIC** Papan KOL, halaman Task, dan halaman klien. Hal yang sama berlaku bila Coordinator baru ditetapkan belakangan pada booking yang sudah ada. Booking berikutnya dengan Coordinator lain **tidak mengganti** PIC yang sudah terisi, dan booking yang dibuat tanpa Coordinator tidak mengubah PIC. Untuk **mengganti PIC Brief**, Lead KOL memakai **Kelola Task** (Tetapkan/Ganti PIC) di halaman Task seperti biasa. Brief lama yang terlanjur tanpa PIC tidak diisi otomatis — tetapkan lewat Kelola Task bila perlu.
