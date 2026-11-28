-- ============================================================================
-- Pembayaran KOMISI tidak lagi masuk Antrean Intake sebagai "layanan baru"
-- (permintaan Yulianti, Head of Account, email 25 Nov 2026).
--
-- KELUHANNYA. Setiap kali Sales menagih komisi bulanan (`renewal_requests`
-- jenis `bayar_komisi`, FS-4), `renewal.executeRenewal` melahirkan satu `SVC-`
-- berstatus `[Awaiting Onboarding]`. SVC itu WAJIB tetap ada — tutup buku
-- (D-KOM, `pengakuan = 'bulan_berikutnya'`) dan pemetaan komisi membacanya —
-- tetapi ia bukan pekerjaan yang harus di-onboard AM. Karena `account.intakeQueue`
-- (Layanan Dibeli) dan `account.serviceQueue` (Antrean Layanan Klien) membaca
-- SEMUA `services` klien, tagihan komisi muncul di antrean Account setiap bulan
-- sebagai layanan baru.
--
-- KENAPA PERLU KOLOM. Hari ini tidak ada fakta pada `services` yang
-- membedakan SVC tagihan komisi. `contract_id IS NULL` tidak cukup: SVC hasil
-- closing biasa juga lahir tanpa kontrak (sampai AM mengelompokkannya, O57).
-- Penanda katalog (`pengakuan`) juga tidak cukup: baris Komisi di dalam
-- CLOSING AWAL bukan "pembayaran komisi", dan permintaan ini eksplisit hanya
-- untuk JENIS pembayaran komisi — jenis lain tetap seperti sekarang.
--
-- Kenapa boolean di `services`, bukan tautan ke `renewal_requests` + join:
-- antrean Account dibaca lewat `readAsActor` (RLS), dan `renewal_requests_select`
-- TIDAK memberi baca ke SPV/AM Account. Subquery ke RNW- akan diam-diam kosong
-- untuk persis peran yang memakai antrean ini, sehingga pengecualiannya tidak
-- pernah terjadi. Fakta yang dibutuhkan ditaruh di baris yang memang sudah
-- terbaca — satu kolom, ditulis sekali saat lahir, tidak pernah diubah.
--
-- BACKFILL — deterministik, bukan tebakan. `executeRenewal` menyisipkan SVC
-- dan TRX tagihan di SATU transaksi DB, keduanya `created_at DEFAULT now()` —
-- dan `now()` Postgres adalah waktu MULAI transaksi, jadi nilainya identik
-- persis. Pasangan (client_id, created_at, contract_id IS NULL) menunjuk tepat
-- SVC milik TRX `bayar_komisi` itu.
--
-- Nol tabel, nol prefix, nol mesin, nol event ⇒ gate CI tetap. Aditif & aman
-- mendahului deploy kode (DEFAULT false = perilaku hari ini).
-- ============================================================================

ALTER TABLE services ADD COLUMN tagihan_komisi boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN services.tagihan_komisi IS
  'true = SVC lahir dari penagihan komisi (renewal_requests jenis bayar_komisi, FS-4), '
  'bukan layanan yang di-onboard. Dikecualikan dari Antrean Intake & Antrean Layanan '
  'Account (permintaan Yulianti 2026-11-25). Ditulis sekali oleh renewal.executeRenewal.';

UPDATE services s
   SET tagihan_komisi = true
  FROM renewal_requests r
  JOIN transactions t ON t.id = r.transaction_id
 WHERE r.jenis = 'bayar_komisi'
   AND s.client_id = r.client_id
   AND s.contract_id IS NULL
   AND s.created_at = t.created_at;
