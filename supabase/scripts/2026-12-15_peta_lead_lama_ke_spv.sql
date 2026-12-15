-- ============================================================================
-- SKRIP OPERASIONAL — BUKAN MIGRASI. Jangan taruh di supabase/migrations/.
-- Pemetaan Lead lama → SPV (keputusan 2026-12-15, Lead = tim / SPV = divisi).
--
-- KAPAN DIJALANKAN: di jendela rilis yang SAMA dengan migrasi
-- 20261231170000_lead_tim_spv_divisi.sql, SESUDAH pemilik memilih siapa SPV.
-- Tanpa skrip ini, setiap Lead yang ada menyempit ke cakupan tim (tim kosong
-- ≈ staff) begitu migrasi diterapkan.
--
-- OPSI (pilih SATU dengan mengedit `v_opsi` di bawah):
--   'A' — semua Lead aktif (layered `lead` enabled, karyawan aktif) → SPV,
--         KECUALI Siti Rohmah (2201280064) & Sofie Ratna Artanti (2612140766)
--         yang memang dibuat Lead TIM. Perilaku semua orang lain tidak berubah.
--   'B' — hanya employee_id di `v_daftar_b` yang diberi SPV (pilihan per orang
--         oleh Yohan). Lead lain menjadi Lead tim.
-- Opsi C (role_mappings LIVE STREAMING LEADER → level 'lead'/'spv') TIDAK
-- disentuh skrip ini — itu keputusan terpisah lewat Admin › Role Mapping.
--
-- Baris layered `lead` TIDAK dimatikan: SPV menang atas Lead di
-- employee_claims, dan bila SPV dicabut orangnya jatuh ke Lead tim, bukan ke
-- staff. Semua tulisan beraudit (entity_type='layered_role', pola
-- admin.setLayeredRole). Idempoten: baris spv yang sudah enabled dilewati.
--
-- JALANKAN DENGAN: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <berkas>
--   (service role / postgres). Ganti v_aktor dengan employee_id Direktur
--   yang menyetujui.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_opsi     text   := 'A';                       -- 'A' atau 'B'
  v_aktor    text   := '200000001';               -- Direktur penyetuju (ganti bila perlu)
  v_kecuali  text[] := ARRAY['2201280064', '2612140766'];  -- Siti, Sofie (Opsi A)
  v_daftar_b text[] := ARRAY[]::text[];           -- Opsi B: isi employee_id calon SPV
  r          record;
  v_n        int    := 0;
BEGIN
  IF v_opsi NOT IN ('A', 'B') THEN
    RAISE EXCEPTION 'v_opsi harus A atau B';
  END IF;
  IF v_opsi = 'B' AND cardinality(v_daftar_b) = 0 THEN
    RAISE EXCEPTION 'Opsi B: v_daftar_b masih kosong';
  END IF;

  FOR r IN
    SELECT l.employee_id,
           (SELECT s.enabled FROM employee_layered_roles s
             WHERE s.employee_id = l.employee_id AND s.role = 'spv') AS spv_before
      FROM employee_layered_roles l
      JOIN employees e ON e.employee_id = l.employee_id
     WHERE l.role = 'lead' AND l.enabled
       AND e.status_aktif AND e.resigned_at IS NULL
       AND CASE v_opsi
             WHEN 'A' THEN l.employee_id <> ALL (v_kecuali)
             ELSE l.employee_id = ANY (v_daftar_b)
           END
     ORDER BY l.employee_id
  LOOP
    CONTINUE WHEN r.spv_before IS TRUE;
    INSERT INTO employee_layered_roles (employee_id, role, enabled, created_by)
    VALUES (r.employee_id, 'spv', true, v_aktor)
    ON CONFLICT (employee_id, role) DO UPDATE SET enabled = true;
    INSERT INTO audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
    VALUES ('layered_role', r.employee_id, v_aktor, 'set',
            CASE WHEN r.spv_before IS NULL THEN NULL
                 ELSE jsonb_build_object('role', 'spv', 'enabled', r.spv_before) END,
            jsonb_build_object('role', 'spv', 'enabled', true, 'sumber', 'peta_lead_lama_ke_spv_2026-12-15_opsi_' || v_opsi),
            v_aktor);
    v_n := v_n + 1;
    RAISE NOTICE 'SPV diaktifkan: %', r.employee_id;
  END LOOP;
  RAISE NOTICE 'Total SPV baru: %', v_n;
END $$;

-- Verifikasi (tampil sebelum COMMIT): level efektif semua yang punya layered lead/spv.
SELECT e.employee_id, e.nama, public.employee_claims(e.employee_id)->>'division' AS division,
       public.employee_claims(e.employee_id)->>'level' AS level
  FROM employees e
 WHERE EXISTS (SELECT 1 FROM employee_layered_roles l
                WHERE l.employee_id = e.employee_id AND l.role IN ('lead', 'spv') AND l.enabled)
 ORDER BY 3, 2;

COMMIT;
