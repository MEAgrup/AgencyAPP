-- ============================================================================
-- Nomor awal SPK (Draft Kontrak Otomatis, 2026-12-15) — BUKAN migrasi.
--
-- Nomor SPK: `{urut}/JS/ADM-MEA/SPK/{bulan romawi}/{tahun}` (WIB), urut
-- dialokasikan atomik saat draft di-[Final]-kan lewat
-- `kontrak_nomor_spk_berikut('YYYY00')`. Baris `id_sequences` dengan
-- prefix 'SPK-NOMOR' menyimpan nomor TERAKHIR yang sudah terpakai pada periode
-- itu: nomor berikutnya = next_n + 1 (baris belum ada ⇒ nomor berikutnya 1).
--
-- Pakai skrip ini SEKALI sebelum fitur dipakai, untuk melanjutkan penomoran
-- manual tahun berjalan (mis. SPK manual terakhir tahun 2026 bernomor 37 ⇒
-- isi 37, maka SPK otomatis pertama bernomor 38). Nilai ditentukan pemilik
-- (lihat "Hal yang menunggu keputusan pemilik" di PR).
--
-- Aman diulang: tidak pernah MENURUNKAN nomor (GREATEST), jadi tidak bisa
-- menghasilkan nomor ganda dengan SPK otomatis yang sudah terbit.
--
-- Contoh (psql):
--   psql "$DATABASE_URL" -v tahun=2026 -v nomor_terakhir=37 \
--        -f supabase/scripts/2026-12-15_nomor_awal_spk.sql
-- Jalankan HANYA atas persetujuan pemilik.
-- ============================================================================

\if :{?tahun}
\else
  \echo 'set -v tahun=YYYY'
  \quit
\endif
\if :{?nomor_terakhir}
\else
  \echo 'set -v nomor_terakhir=N (nomor SPK manual terakhir yang sudah terpakai tahun itu)'
  \quit
\endif

BEGIN;

INSERT INTO id_sequences (prefix, period, next_n, created_by)
VALUES ('SPK-NOMOR', (:'tahun' || '00')::char(6), (:'nomor_terakhir')::int, 'SKRIP-NOMOR-AWAL-SPK')
ON CONFLICT (prefix, period)
DO UPDATE SET next_n = GREATEST(id_sequences.next_n, EXCLUDED.next_n);

SELECT prefix, period, next_n AS nomor_terakhir_terpakai, next_n + 1 AS nomor_berikutnya
  FROM id_sequences
 WHERE prefix = 'SPK-NOMOR' AND period = (:'tahun' || '00')::char(6);

COMMIT;
