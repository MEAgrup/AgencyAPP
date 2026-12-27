# 2026-12-26 — Registrasi Toko Baru Klien Existing (1 nomor HP untuk banyak toko)

**Keputusan.**
1. Menambahkan sub-menu **Registrasi Toko Baru Klien Existing** di bawah grup menu Sales/Akuisisi (`/sales/klien-existing`), terbuka untuk **seluruh tim Sales** (staff, Lead, SPV, Sales Admin) lintas Sales PIC, serta Director dan OD (read-only).
2. Daftar menampilkan seluruh lead yang sudah berhasil di-closing (`[Closed-Success]` / memiliki `winning_attempt_id`), lengkap dengan daftar seluruh toko terdaftar (dari Direktori Klien) beserta Sales PIC masing-masing. Lead yang belum `Closed-Success` tidak ditampilkan.
3. Registrasi toko baru memakai alur form 2 tahap sesuai spesifikasi dan 3 mockup OD (21 Des 2026):
   - **Tahap 1 — Informasi Klien & Negosiasi:** mengisi info toko baru + jasa yang ditawarkan + memilih skema negosiasi (`Negotiation Required` atau `No Negotiation Required`).
   - **Tahap 2 — Closing Form:** melahirkan **Client ID baru**, **Transaction ID baru**, dan **Service ID baru** di bawah **Lead ID yang sama**, dengan Sales pemroses sebagai Sales PIC baru, tanpa menimpa atau mengubah data toko/klien/PIC lama. Setelah closing, alur Finance dan Antrean Intake Account berjalan seperti biasa.
4. Memperbaiki celah dedup nomor HP pada pendaftaran lead biasa: `resolveWin` kini ikut memindahkan `leads.record_status` ke `[Closed-Success]` (disertai backfill data lama), dan pendaftaran lead biasa dengan nomor HP klien existing langsung ditolak sejak awal dengan arahan jelas ke menu **Registrasi Toko Baru Klien Existing** (untuk toko baru) atau **Perpanjangan/Cross Sell** (untuk toko yang sama).

**Alasan.** Sebelumnya 1 nomor HP terkunci ke 1 `winning_attempt_id`. Sales yang mencoba mendaftarkan toko kedua milik klien lama lolos sampai tahap Negosiasi lalu mentok error `lead win already resolved` di Closing, sehingga terpaksa membuat nomor HP palsu dan merusak konsistensi data kontak.

**Batasan.**
- Pendaftaran toko baru klien existing menggunakan `prospect_attempts.is_existing_client_store = true`. Closing pada attempt jenis ini tidak menimpa `leads.winning_attempt_id` awal dan tidak menutup attempt toko lain yang sedang dikerjakan Sales lain pada Lead ID yang sama.
- Untuk transaksi lanjutan pada **toko yang sama** (perpanjangan/cross-sell), tetap melalui halaman detail klien di Direktori Klien.

**Disetujui:** Yohan Agustian (2026-12-26).
