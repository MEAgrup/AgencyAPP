-- ============================================================================
-- M22 Fase 6 — notifikasi tenggat Brand Analysis (katalog v28, 2 event) +
--              job harian `brand_deck_tenggat_tick`.
--
-- Keputusan pemilik 2026-11-26 (docs/decisions/2026-11-26-m22-notif-tenggat-
-- brand-analysis.md), jawaban atas pertanyaan laporan Fase 5:
--   (2) "Buat notif"  — pengingat ke AM SEBELUM tenggat;
--   (3) "Ya"          — pemberitahuan ke Lead Account bila AM melewati tenggat.
--
-- Kewajibannya sudah ada: `private.brand_deck_kewajiban_semua(date)` (migrasi
-- 20261231020000) menghitung per (kontrak, siklus 90 hari) tenggat dan status
-- `tepat_waktu | terlambat | lewat_tenggat | berjalan`. Job ini MEMBACA fungsi
-- itu — satu definisi kewajiban untuk layar Kepatuhan, skor AM, dan notifikasi.
-- Menyalin aturannya ke sini (atau ke TS) adalah aturan kedua yang bisa berbeda.
--
-- DUA CABANG
--   (a) branddeck.tenggat_mendekat  status `berjalan` dan tenggat dalam 0..3
--       hari (H-3 s.d. hari-H) → AM pemilik klien. Tiga hari: cukup untuk
--       merakit, mengisi isian wajib (QC-17), mengajukan, dan menunggu Lead
--       menerbitkan; H-1 terlalu sempit karena penerbitan butuh pihak kedua.
--   (b) branddeck.lewat_tenggat     status `lewat_tenggat` (belum ada kiriman
--       penuh [Terbit] dan hari ini > tenggat) → AM pemilik + Lead Account
--       (resolver explicitOrLeads, divisi 'Account').
--
-- SEKALI PER KEWAJIBAN PER CABANG — penandanya baris `notifications` itu sendiri
-- Pola penugasan/KOL memakai kolom penanda boolean di tabel entitasnya. Di sini
-- kewajiban BUKAN baris tabel (ia diturunkan), jadi tidak ada tempat untuk
-- kolom itu, dan tabel penanda baru akan menjadi salinan kedua dari fakta yang
-- sudah tercatat: notifikasi yang terkirim. `notifications` tidak bisa dihapus
-- (trigger BEFORE DELETE) dan hanya `read_at` yang bisa berubah, jadi penanda
-- ini tidak bisa di-reset — sifat yang sama yang dijaga trigger "hanya maju"
-- di B-3. Kunci entitasnya `brand_deck_kewajiban` / '<contract_id>:<siklus_ke>'.
-- Konsekuensi yang DITERIMA (sama dengan B-3): pemberitahuan lewat tenggat
-- hanya SEKALI; eskalasi berulang butuh keputusan tersendiri.
--
-- Kewajiban yang sudah lewat tenggat saat job pertama kali melihatnya (mis. job
-- sempat mati beberapa hari) langsung dapat (b) tanpa (a): tidak ada yang perlu
-- diingatkan tentang tenggat yang sudah kemarin.
--
-- Gerbang: +2 event katalog v28 (101→103). Nol tabel / prefix / mesin baru.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Katalog notifikasi v28.
-- ---------------------------------------------------------------------------
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (28,
     'Brand Deck M22 Fase 6 — 2 event tenggat Brand Analysis (branddeck.tenggat_mendekat H-3 → AM; branddeck.lewat_tenggat → AM + Lead Account). Emitter: job harian brand_deck_tenggat_tick.',
     2,
     'docs/DECISIONS.md 2026-11-26 (M22 Fase 6 — docs/decisions/2026-11-26-m22-notif-tenggat-brand-analysis.md, jawaban pemilik atas pertanyaan 2 & 3 laporan Fase 5)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('branddeck.tenggat_mendekat', 'Tenggat Brand Analysis tinggal ≤ 3 hari dan deck penuh belum terbit — ke AM pemilik klien', 'explicit',        28),
    ('branddeck.lewat_tenggat',    'Tenggat Brand Analysis terlewat tanpa deck penuh terbit — ke AM pemilik klien dan Lead Account', 'explicitOrLeads', 28);

-- Pencarian penanda "sudah dikirim?" per (event, entitas). Indeks parsial:
-- hanya baris kedua event ini, jadi biayanya nol untuk notifikasi lain.
CREATE INDEX IF NOT EXISTS idx_notif_branddeck_kewajiban
    ON notifications (event_type, entity_id)
 WHERE entity_type = 'brand_deck_kewajiban';

-- ---------------------------------------------------------------------------
-- 2. Job-nya.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.brand_deck_tenggat_tick(p_now timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today   date    := wib_date(p_now);
  v_dekat   integer := 0;
  v_lewat   integer := 0;
  r         record;
  v_entitas text;
BEGIN
  FOR r IN
    SELECT w.contract_id, w.siklus_ke, w.am_id, w.tenggat, w.status
      FROM private.brand_deck_kewajiban_semua(v_today) w
     WHERE (w.status = 'berjalan' AND w.tenggat - v_today BETWEEN 0 AND 3)
        OR  w.status = 'lewat_tenggat'
     ORDER BY w.tenggat, w.contract_id, w.siklus_ke
  LOOP
    v_entitas := r.contract_id || ':' || r.siklus_ke;

    IF r.status = 'berjalan' THEN
      CONTINUE WHEN r.am_id IS NULL OR r.am_id = '';
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM notifications n
         WHERE n.entity_type = 'brand_deck_kewajiban' AND n.entity_id = v_entitas
           AND n.event_type = 'branddeck.tenggat_mendekat');
      PERFORM notify_emit('branddeck.tenggat_mendekat', 'brand_deck_kewajiban', v_entitas, 'SISTEM',
                          '/account/brand-deck/kepatuhan', 'Account', ARRAY[r.am_id], false);
      v_dekat := v_dekat + 1;
    ELSE
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM notifications n
         WHERE n.entity_type = 'brand_deck_kewajiban' AND n.entity_id = v_entitas
           AND n.event_type = 'branddeck.lewat_tenggat');
      PERFORM notify_emit('branddeck.lewat_tenggat', 'brand_deck_kewajiban', v_entitas, 'SISTEM',
                          '/account/brand-deck/kepatuhan', 'Account',
                          ARRAY(SELECT x FROM unnest(ARRAY[r.am_id]) AS x WHERE x IS NOT NULL AND x <> ''),
                          false);
      v_lewat := v_lewat + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('tenggat_mendekat', v_dekat, 'lewat_tenggat', v_lewat);
END;
$$;

COMMENT ON FUNCTION public.brand_deck_tenggat_tick(timestamptz) IS
  'M22 Fase 6 — job harian tenggat Brand Analysis: (a) kewajiban berjalan dengan tenggat '
  'dalam 0..3 hari => branddeck.tenggat_mendekat ke AM; (b) kewajiban lewat tenggat => '
  'branddeck.lewat_tenggat ke AM + Lead Account. Sumber kewajiban: '
  'private.brand_deck_kewajiban_semua. Idempoten: sekali per (event, kontrak:siklus), '
  'penandanya baris notifications (tidak dapat dihapus).';

-- Sama dengan kol_reminder_tick: `FROM public` saja tidak cukup di Supabase.
REVOKE EXECUTE ON FUNCTION public.brand_deck_tenggat_tick(timestamptz) FROM public, anon, authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.brand_deck_tenggat_tick(timestamptz) TO service_role;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Jadwal pg_cron (dibungkus guard — absen di Postgres polos CI).
--    07:10 WIB = 00:10 UTC: awal hari kerja, sepuluh menit sesudah
--    kol_reminder_tick supaya keduanya tidak berebut slot yang sama.
-- ---------------------------------------------------------------------------
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.schedule('brand_deck_tenggat_tick', '10 0 * * *',
                          $job$ SELECT public.brand_deck_tenggat_tick(now()); $job$);
  END IF;
END;
$cron$;
