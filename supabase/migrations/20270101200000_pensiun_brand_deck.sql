-- ============================================================================
-- PENSIUN BRAND DECK (M22) — digantikan Master Deck AM (M23).
-- Keputusan pemilik 2026-12-22: docs/decisions/2026-12-22-pensiun-brand-deck.md
--
-- YANG BERHENTI
--   1. Job harian `brand_deck_tenggat_tick` (pengingat tenggat Brand Analysis).
--   2. Hitungan kewajiban per siklus 90 hari dan komponen skor AM
--      `brand_deck_discipline` (M14); bobotnya kembali PROPORSIONAL ke komponen
--      AM lain.
--
-- YANG SENGAJA TETAP (aturan rumah #3 — riwayat tidak dihapus)
--   * Keenam tabel `brand_deck*` beserta isinya, RLS SELECT, trigger append-only,
--     mesin `brand_deck`, prefix `BDK` (tidak pernah dipakai ulang), dan lima
--     event `branddeck.*` (baris `notifications` lama merujuknya).
--   Tidak ada kode yang menulis ke sana lagi. Gate hitungan TIDAK berubah: tabel
--   public 224, entity_prefix 52, sm_machines 42, notif_events 114.
--
-- ⚠️ URUTAN PENERAPAN: SESUDAH apps/api versi pensiun ter-deploy. Kode lama
--   memanggil `private.am_brand_deck_discipline` saat menghitung skor AM. Kode
--   baru aman di atas skema lama: komponen tanpa kandidat diabaikan Rule 6.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Job pengingat
-- ---------------------------------------------------------------------------
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'brand_deck_tenggat_tick';
  END IF;
END;
$cron$;

DROP FUNCTION IF EXISTS public.brand_deck_tenggat_tick(timestamptz);
DROP INDEX IF EXISTS public.idx_notif_branddeck_kewajiban;

-- ---------------------------------------------------------------------------
-- 2. Kewajiban + komponen skor AM
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS private.am_brand_deck_discipline(text, date, date);
DROP FUNCTION IF EXISTS private.brand_deck_kewajiban_semua(date);

-- Kebalikan carve 20261231020000: bobot komponen AM lain dibagi (1 − w/100),
-- jadi proporsi antar komponen — termasuk yang sudah disetel Director — tidak
-- berubah dan Σ tetap 100. Snapshot skor lama tidak disentuh (beku).
DO $bobot$
DECLARE
  v_bobot numeric;
  v_sisa  numeric;
BEGIN
  SELECT weight INTO v_bobot FROM perf_kpi_weights
   WHERE role_type = 'AM' AND component = 'brand_deck_discipline';
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT sum(weight) INTO v_sisa FROM perf_kpi_weights
   WHERE role_type = 'AM' AND component <> 'brand_deck_discipline';
  -- Seluruh bobot AM ada di komponen ini: tidak ada proporsi yang bisa
  -- dipulihkan. Berhenti keras, jangan mengarang profil.
  IF COALESCE(v_sisa, 0) = 0 THEN
    RAISE EXCEPTION 'bobot AM selain brand_deck_discipline nol — setel profil AM dulu lewat menu bobot KPI';
  END IF;

  DELETE FROM perf_kpi_weights
   WHERE role_type = 'AM' AND component = 'brand_deck_discipline';

  UPDATE perf_kpi_weights
     SET weight = round(weight * 100 / v_sisa, 3), updated_by = 'SYSTEM'
   WHERE role_type = 'AM' AND v_bobot <> 0;

  -- Sisa pembulatan (numeric(6,3)) diserap komponen terbesar supaya Σ tepat 100.
  UPDATE perf_kpi_weights w
     SET weight = w.weight + (100 - (SELECT sum(weight) FROM perf_kpi_weights WHERE role_type = 'AM'))
   WHERE w.role_type = 'AM' AND v_bobot <> 0
     AND w.component = (SELECT component FROM perf_kpi_weights
                         WHERE role_type = 'AM' ORDER BY weight DESC, component LIMIT 1);
END;
$bobot$;

-- ---------------------------------------------------------------------------
-- 3. Penanda arsip
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.brand_deck IS
  'ARSIP READ-ONLY sejak 2026-12-22 (M22 pensiun, digantikan master_deck / M23). '
  'Satu Brand Deck per (kontrak, siklus 90 hari). Tidak ada kode yang menulis ke sini lagi.';
