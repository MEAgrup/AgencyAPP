-- ============================================================================
-- SKRIP OPERASIONAL — BUKAN MIGRASI, TIDAK DIJALANKAN OTOMATIS.
--
-- Berikan Yulianti Handayani (2305100275, SPV Account) visibilitas + wewenang
-- SPV tambahan di AI Optimizer, KOL, Store Operation, dan Ads
-- (keputusan `docs/decisions/2026-12-16-spv-multi-divisi.md`).
--
-- Jalankan SESUDAH migrasi 20270101100000_spv_multi_divisi.sql, oleh operator,
-- di SQL editor Supabase (service role / postgres). Idempoten.
--
-- Prasyarat yang DIPERIKSA (skrip menolak berjalan bila gagal):
--   * karyawan aktif & belum resign;
--   * level efektif `spv` dan divisi utama `Account` (employee_claims);
--   * setiap nama divisi persis ada di role_mappings.division atau
--     division_registry.nama (trigger tabel juga menolak salah eja).
--   Bila nama divisi di produksi berbeda (mis. "Advertiser" bukan "Ads"),
--   jalankan dulu kueri DIAGNOSA di bawah lalu sesuaikan v_divisi.
--
-- Efek berlaku pada token berikutnya (refresh token otomatis), bukan seketika.
-- Ganti v_aktor dengan employee_id Direktur penyetuju.
-- ============================================================================

-- DIAGNOSA (aman, baca saja): nama divisi CDPS yang dikenal.
SELECT 'role_mappings' AS sumber, division AS nama FROM role_mappings GROUP BY division
UNION ALL
SELECT 'division_registry', nama FROM division_registry WHERE aktif
ORDER BY 2, 1;

BEGIN;

DO $$
DECLARE
  v_aktor    text   := '200000001';
  v_karyawan text   := '2305100275';  -- Yulianti Handayani (SPV Account)
  v_divisi   text[] := ARRAY['AI Optimizer', 'KOL', 'Store Operation', 'Ads'];
  v_claims   jsonb;
  d          text;
  v_before   boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM employees
                  WHERE employee_id = v_karyawan AND status_aktif AND resigned_at IS NULL) THEN
    RAISE EXCEPTION 'Prasyarat gagal: karyawan % tidak ditemukan / tidak aktif', v_karyawan;
  END IF;

  v_claims := public.employee_claims(v_karyawan);
  IF coalesce(v_claims->>'level', '') <> 'spv' THEN
    RAISE EXCEPTION 'Prasyarat gagal: % berlevel efektif %, bukan spv', v_karyawan,
      coalesce(v_claims->>'level', '(tidak ada)');
  END IF;
  IF coalesce(v_claims->>'division', '') <> 'Account' THEN
    RAISE EXCEPTION 'Prasyarat gagal: divisi utama % = %, bukan Account', v_karyawan,
      coalesce(v_claims->>'division', '(tidak ada)');
  END IF;

  FOREACH d IN ARRAY v_divisi LOOP
    IF NOT EXISTS (SELECT 1 FROM role_mappings WHERE division = d)
       AND NOT EXISTS (SELECT 1 FROM division_registry WHERE nama = d) THEN
      RAISE EXCEPTION 'Nama divisi "%" tidak dikenal — cek kueri DIAGNOSA lalu sesuaikan v_divisi', d;
    END IF;

    SELECT aktif INTO v_before FROM spv_divisi_tambahan
     WHERE employee_id = v_karyawan AND divisi = d;
    CONTINUE WHEN v_before IS TRUE;

    INSERT INTO spv_divisi_tambahan (employee_id, divisi, aktif, created_by)
    VALUES (v_karyawan, d, true, v_aktor)
    ON CONFLICT (employee_id, divisi) DO UPDATE SET aktif = true;

    INSERT INTO audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
    VALUES ('spv_divisi_tambahan', v_karyawan, v_aktor, 'add_divisi',
            CASE WHEN v_before IS NULL THEN NULL
                 ELSE jsonb_build_object('divisi', d, 'aktif', v_before) END,
            jsonb_build_object('divisi', d, 'aktif', true, 'sumber', 'permintaan_ceo_2026-12-16'),
            v_aktor);
  END LOOP;
END $$;

-- Verifikasi sebelum COMMIT: klaim harus memuat spv_divisi_tambahan berisi
-- keempat divisi (urut abjad), division tetap Account, level tetap spv.
SELECT public.employee_claims('2305100275') AS klaim;
SELECT employee_id, divisi, aktif, created_at, created_by
  FROM spv_divisi_tambahan WHERE employee_id = '2305100275' ORDER BY divisi;

COMMIT;

-- PENCABUTAN (bila perlu, jangan DELETE — nonaktifkan + audit):
--   UPDATE spv_divisi_tambahan SET aktif = false
--    WHERE employee_id = '2305100275' AND divisi = '<divisi>';
--   INSERT INTO audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
--   VALUES ('spv_divisi_tambahan', '2305100275', '<aktor>', 'remove_divisi',
--           jsonb_build_object('divisi','<divisi>','aktif',true), jsonb_build_object('divisi','<divisi>','aktif',false), '<aktor>');
