-- LSEB-53 — Penanda "Toko Baru" pada sesi Interview / Kelola Klien (feedback tim
-- CRO via pemilik Yohan, 2026-12-18).
--
-- Masalah: toko baru belum punya baseline 3 bulan, sehingga AOV (B2-9) dan Omzet
-- 3 bulan terakhir (B1-5) sah bernilai 0. Skoring memperlakukan 0 seperti kosong,
-- jadi skor & verdict tidak pernah keluar. Pemilik memilih: angka 0 diterima
-- sebagai isian sah (perhitungan skor standar), DITAMBAH satu centang "Toko Baru"
-- supaya sistem bisa membedakan
--   * Toko Baru  — 0 karena belum ada histori 3 bulan, dan
--   * Toko Lama  — omzet memang 0 / tidak ada penjualan.
--
-- Satu kolom boolean di `interview` (tingkat sesi Kelola Klien, sama seperti
-- Riset Awal yang menaungi semua layanan klien). Default false = semua data lama
-- tetap "bukan toko baru". Setiap perubahan dicatat di audit_log oleh domain
-- (interview.setTokoBaru).
--
-- ⚠️ JANGAN diterapkan ke produksi tanpa instruksi eksplisit pemilik.
-- Idempoten (IF NOT EXISTS).

ALTER TABLE interview ADD COLUMN IF NOT EXISTS toko_baru boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN interview.toko_baru IS
  'LSEB-53: centang "Toko baru (belum ada baseline 3 bulan)" oleh CRO/AM. true = AOV/Omzet 0 karena toko belum punya histori; false + 0 = toko lama yang memang tanpa penjualan. Bulan baseline yang tidak ada dianggap 0 bila true.';
