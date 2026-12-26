# 2026-12-17 — Assign Advertiser (per layanan) & Assign KOL (per klien) dari Antrean Intake

- **Tanggal:** 2026-12-17
- **Disetujui:** Yohan Agustian (pemilik) — instruksi "Buat jg di halaman intake sesuai req", 17-12-2026
- **Peminta:** Yulianti Handayani (Head of Account; sejak 16-12-2026 juga SPV Ads & KOL), email feedback 14-12-2026 "[CDPS] Penambahan Fitur Assign KOL & Advertiser pada CDPS milik Head of Account"
- **Tiket:** LSEB-52

## Keputusan

1. **Antrean Intake (Belum Ditugaskan)** di `/account` mendapat dua tombol baru di samping **Assign AM**:
   **Assign Advertiser** dan **Assign KOL**. Ketiganya memakai satu panel (seperti Assign AM).
2. **Advertiser ditetapkan PER LAYANAN** (`services.assigned_advertiser_id`). Panel punya dua mode:
   *Satu PIC untuk semua layanan* (level klien — advertiser yang sama dikirim untuk setiap layanan)
   dan *Per layanan* (advertiser boleh berbeda per layanan; layanan yang dibiarkan kosong tidak diubah).
   Layanan tagihan komisi tidak ikut (sama dengan daftar "Layanan Dibeli" di intake).
3. **KOL ditetapkan SATU KALI per klien** (`clients.assigned_kol_id`), seperti AM/CRO.
4. Penugasan ini adalah **relasi (penunjuk PIC default), bukan status** — pola `clients.assigned_am_id`:
   UPDATE terjaga di domain + satu baris `audit_log` immutable per perubahan
   (`advertiser_assigned` pada entity `service`, `kol_assigned` pada entity `client`, `via: antrean_intake`).
   Boleh diganti kapan saja (sebelum→sesudah tercatat), juga sesudah AM ditunjuk.
   **Tidak** mengeluarkan klien dari Antrean Intake — yang mengeluarkan tetap hanya Assign AM.
5. **"Diteruskan ke akun PIC" tanpa jalur baca kedua.** PIC default dipakai di satu-satunya titik lahir Brief
   (`account.insertBrief`): Brief divisi **Ads** lahir ber-PIC advertiser layanan itu, Brief divisi **KOL** lahir
   ber-PIC KOL klien itu — lewat primitif yang sudah ada `task.isiPicBriefBilaKosong` (diaudit `pic_assigned`,
   `via: default_antrean_intake`). Saat penugasan dilakukan, Brief Ads/KOL **terbuka** yang belum ber-PIC
   ikut terisi (`via: antrean_intake`). Dengan begitu Brief muncul di antrean PIC lewat `assigned_pic`,
   sama persis dengan Brief yang ditetapkan dari Kelola Task.
   - PIC Brief yang sudah terisi **tidak pernah ditimpa**. Penggantian per Brief tetap lewat
     **Kelola Task › Tetapkan PIC** (alur lama tidak berubah).
   - PIC default yang sudah tidak lolos validator (nonaktif / pindah divisi) diabaikan: Brief lahir tanpa PIC
     seperti sebelum LSEB-52 — AM tidak boleh terhalang membuat Brief karena data PIC default basi.
   - K-1 (AM tidak boleh mengirim `assigned_pic` di form Buat Brief) tetap berlaku; default ini diisi server.
6. **Kandidat** = validator Kelola Task (`task.validatePicForDivision`, kini diekspor): karyawan **aktif** dengan
   role mapping divisi **Ads** (Advertiser) / **KOL** dan level **staff**. Picker memakai direktori yang sama
   (`useAssignableEmployees(division, 'staff')`), jadi yang ditawarkan = yang diterima.
7. **Hak akses = gerbang Tetapkan PIC Kelola Task** (`task.canAssignPic`), satu jawaban di mana pun tombolnya:
   - Assign Advertiser: Director, SPV yang mencakup divisi Ads (utama/tambahan), dan SPV/Head of Account
     (keputusan 2026-11-27 pic-ads-head-of-account).
   - Assign KOL: Director dan SPV yang mencakup divisi KOL (utama/tambahan, keputusan 2026-12-16 SPV multi-divisi).
   - OD, staff, dan Lead (tim) tidak.
   - Di UI tombol dihitung dari **cakupan SPV penuh** (`divisiCakupan` + `spv_divisi_tambahan`), bukan dari
     "Divisi aktif" di header — Yulianti (SPV Account + Ads + KOL) langsung melihat ketiga tombol tanpa
     mengganti divisi aktif. Server tetap memeriksa keanggotaan dari JWT.

## Skema

Migrasi `20270101140000_lseb52_intake_assign_advertiser_kol.sql` (idempoten): dua kolom nullable
`services.assigned_advertiser_id`, `clients.assigned_kol_id` + indeks. Nol tabel/mesin/event/prefix baru.
**Wajib diterapkan ke produksi SEBELUM kode ini di-deploy** (query intake & Buat Brief membaca kolomnya).

## API

- `POST /api/v1/clients/{id}/assign-advertiser` — body `{ assignments: [{ service_id, advertiser_id }] }`
- `POST /api/v1/clients/{id}/assign-kol` — body `{ kol_id }`
- `GET /api/v1/account/intake` — tiap layanan membawa `assigned_advertiser_id/_nama`, tiap klien `assigned_kol_id/_nama`.

## Di luar cakupan

- Notifikasi lonceng khusus "Anda ditugaskan sebagai Advertiser/KOL klien X" (butuh event katalog baru);
  PIC melihat pekerjaannya saat Brief-nya dibuat/terisi.
- Booking KOL: Coordinator booking tetap ditentukan saat Buat Booking (`kol.createBooking`); bila Brief sudah
  ber-PIC dari default KOL, PIC Brief tidak ditimpa oleh Coordinator (aturan lama `isiPicBriefBilaKosong`).
