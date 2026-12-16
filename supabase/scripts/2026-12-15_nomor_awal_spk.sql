-- ============================================================================
-- Nomor awal SPK (Draft Kontrak Otomatis, 2026-12-15) — BUKAN migrasi.
--
-- Nomor SPK: `{urut}/JS/ADM-MEA/SPK/{bulan romawi}/{tahun}` — bulan & tahun =
-- tanggal Final (WIB). Keputusan pemilik 15 Des 2026: "tidak ada reset, jalan
-- terus" ⇒ SATU urutan yang berlanjut selamanya, kunci konstan
-- `id_sequences (prefix 'SPK-NOMOR', period 'GLOBAL')`. Baris itu menyimpan
-- nomor urut TERAKHIR yang sudah terpakai: nomor berikutnya = next_n + 1
-- (baris belum ada ⇒ nomor berikutnya 1).
--
-- Pakai skrip ini SEKALI sebelum fitur dipakai, untuk melanjutkan penomoran
-- manual (mis. SPK manual terakhir bernomor 37 ⇒ isi 37, maka SPK otomatis
-- pertama bernomor 38). Nilai nomor terakhir BELUM diberikan pemilik
-- (pertanyaan terbuka di PR #616).
--
-- Aman diulang: tidak pernah MENURUNKAN nomor (GREATEST), jadi tidak bisa
-- menghasilkan nomor ganda dengan SPK otomatis yang sudah terbit.
--
-- Contoh (psql):
--   psql "$DATABASE_URL" -v nomor_terakhir=37 \
--        -f supabase/scripts/2026-12-15_nomor_awal_spk.sql
-- Jalankan HANYA atas persetujuan pemilik.
-- ============================================================================

\if :{?nomor_terakhir}
\else
  \echo 'set -v nomor_terakhir=N (nomor urut SPK manual terakhir yang sudah terpakai)'
  \quit
\endif

BEGIN;

INSERT INTO id_sequences (prefix, period, next_n, created_by)
VALUES ('SPK-NOMOR', 'GLOBAL', (:'nomor_terakhir')::int, 'SKRIP-NOMOR-AWAL-SPK')
ON CONFLICT (prefix, period)
DO UPDATE SET next_n = GREATEST(id_sequences.next_n, EXCLUDED.next_n);

SELECT prefix, period, next_n AS nomor_terakhir_terpakai, next_n + 1 AS nomor_berikutnya
  FROM id_sequences
 WHERE prefix = 'SPK-NOMOR' AND period = 'GLOBAL';

COMMIT;
