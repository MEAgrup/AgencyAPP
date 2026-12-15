-- ============================================================================
-- SKRIP OPERASIONAL — BUKAN MIGRASI. Jangan taruh di supabase/migrations/.
-- Pemetaan Lead lama → SPV (keputusan 2026-12-15, Lead = tim / SPV = divisi).
--
-- Konteks: sesudah migrasi 20261231180000_lead_tim_spv_divisi.sql, setiap Lead
-- yang ada menyempit ke cakupan tim (tim kosong ≈ staff) kecuali diberi SPV.
--
-- KEPUTUSAN DIREKTUR 15 DES 2026: semua Lead DIBIARKAN APA ADANYA — tidak ada
-- yang dijadikan SPV. Karena itu default skrip ini TANPA AKSI (`v_opsi` =
-- 'TIDAK'): menjalankannya apa adanya hanya mencetak verifikasi level efektif
-- dan tidak menulis apa pun.
--
-- !!! JANGAN DIJALANKAN dengan opsi lain tanpa keputusan Direktur baru !!!
--
--   'TIDAK' — default. Tanpa aksi.
--   'B'     — hanya employee_id di `v_daftar_b` yang diberi SPV (per orang,
--             atas keputusan Direktur yang tercatat). Lead lain tetap Lead tim.
-- Opsi A lama ("semua Lead aktif → SPV kecuali Siti & Sofie") DIHAPUS sesuai
-- keputusan 15 Des. SPV per orang juga bisa diberikan lewat Admin › Role
-- Mapping (layered `spv`, khusus Direktur) — itu jalur yang disarankan.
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
  v_opsi     text   := 'TIDAK';                   -- 'TIDAK' (default, tanpa aksi) atau 'B'
  v_aktor    text   := '200000001';               -- Direktur penyetuju (ganti bila perlu)
  v_daftar_b text[] := ARRAY[]::text[];           -- Opsi B: isi employee_id calon SPV
  r          record;
  v_n        int    := 0;
BEGIN
  IF v_opsi = 'TIDAK' THEN
    RAISE NOTICE 'Tanpa aksi (keputusan Direktur 15 Des 2026: semua Lead dibiarkan apa adanya).';
    RETURN;
  END IF;
  IF v_opsi <> 'B' THEN
    RAISE EXCEPTION 'v_opsi harus TIDAK atau B (Opsi A sudah dihapus)';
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
       AND l.employee_id = ANY (v_daftar_b)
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
