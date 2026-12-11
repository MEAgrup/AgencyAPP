# Tutorial User CDPS — Lanjutan 11 Des 2026

> Bahan untuk ditambahkan ke Google Doc "Tutorial & Changelog CDPS (Agency App) MEA"
> (append, bukan menimpa). Ditulis dari kode PR *search + pagination antrean Account*.

---

## Changelog — Update 11 Des 2026

| Perubahan | Pelapor | Role terdampak | Status |
|---|---|---|---|
| **Cari** + **Tampilkan 10/50/100** + navigasi halaman di **Antrean Intake (Belum Ditugaskan)** | Yulianti (Head of Account), 6 Des | Head of Account, OD (lihat saja), Director | Menunggu review |
| **Cari** + **Tampilkan 10/50/100** + navigasi halaman di **Antrean Layanan Klien** | Yulianti (Head of Account), 6 Des | Head of Account, AM, CRO, OD, Director | Menunggu review |

---

## 1. Antrean Intake (Belum Ditugaskan): Cari & Pagination

**Role:** Head of Account (lead divisi Account), OD (lihat saja), Director.

**Tujuan:** Menemukan klien yang mau ditugaskan ke AM/CRO tanpa menelusuri daftar satu per satu.

**Langkah:**
1. Buka menu **Delivery → Papan Divisi → Account & Service**.
2. Gulir ke bagian **Antrean Intake (Belum Ditugaskan)**.
3. Ketik di kotak **Cari nama klien / toko / PIC...**. Daftar tersaring otomatis sesaat setelah Anda berhenti mengetik (atau tekan **Enter**).
   - Yang dicari: **nama toko/klien** dan **nama PIC**. Huruf besar/kecil tidak berpengaruh, sebagian kata pun cukup (mis. `kerbau` menemukan *Kerbau Gold & Jewelry*).
   - Bisa juga menempel **Client ID** (CLI-…) atau **Service ID** (SVC-…).
   - Klik **×** di samping kotak untuk menghapus kata kunci.
4. Di bawah tabel, pilih **Tampilkan 10 / 50 / 100** per halaman (bawaan 10), lalu pindah halaman dengan **Sebelumnya / Berikutnya**. Teks **Menampilkan 1–10 dari 37 klien** menunjukkan posisi Anda (angkanya dihitung dari hasil pencarian).
5. Klik **Assign AM** pada baris klien → pilih AM/CRO → **Tugaskan** seperti biasa.

**Tips:**
- Sesudah **Tugaskan**, kata kunci dan pilihan jumlah per halaman **tetap**. Bila halaman yang sedang dibuka jadi kosong (klien terakhirnya baru ditugaskan), tampilan mundur ke halaman terakhir yang masih ada.
- Pesan **Tidak ada klien yang cocok dengan "…"** berarti kata kunci tidak ketemu — beda dengan **Tidak ada klien yang menunggu penunjukan AM.** yang berarti antrean memang kosong.
- Pilihan 10/50/100 diingat di browser Anda untuk kunjungan berikutnya.

---

## 2. Antrean Layanan Klien: Cari & Pagination

**Role:** Head of Account, **AM**, **CRO**, OD, Director — semua yang melihat kartu ini. AM/CRO tetap hanya melihat klien yang mereka pegang; Head of Account/OD/Director melihat semua.

**Tujuan:** Langsung menemukan klien tertentu untuk dikelola atau dipantau, tanpa scroll manual.

**Langkah:**
1. Buka **Delivery → Papan Divisi → Account & Service**. Kartu **Antrean Layanan Klien** ada paling atas.
2. Pilih dulu **Perlu Dikelola** atau **Semua** seperti biasa.
3. Ketik di kotak **Cari nama klien / toko / PIC...** (bisa juga Client ID, Service ID, atau nama layanan seperti `GMV Max`).
4. Atur **Tampilkan 10 / 50 / 100** dan pindah halaman di bawah tabel.
5. Klik **Kelola** / **Buka** pada layanan yang dituju.

**Penting dipahami:**
- **Pencarian berlaku bersama toggle.** Di **Perlu Dikelola**, pencarian hanya menyaring layanan yang masih perlu dikelola. Klien yang layanannya sudah berjalan/dibatalkan baru muncul bila Anda pindah ke **Semua** — kata kunci tetap terisi saat Anda pindah toggle, dan tampilan kembali ke halaman 1.
- **Pagination dihitung per klien, bukan per layanan.** "10" berarti 10 klien. Klien dengan beberapa layanan (mis. *lindahijab.id · 2 layanan dalam 1 order*) selalu tampil utuh di satu halaman — tidak pernah terpotong ke halaman berikutnya.
- Bila satu layanan klien cocok dengan kata kunci, **semua layanan klien itu** (yang lolos toggle) ikut ditampilkan supaya konteks "N layanan dalam 1 order" tetap benar.
- Mengganti kata kunci atau jumlah per halaman juga mengembalikan tampilan ke halaman 1.
