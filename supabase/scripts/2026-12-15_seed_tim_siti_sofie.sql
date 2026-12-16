-- ============================================================================
-- SKRIP OPERASIONAL — BUKAN MIGRASI. Isi tim Lead Siti & Sofie sesuai email
-- Tim OD 14 Des 2026 "[CDPS] Penyesuaian Role Leader dengan Akses Monitoring
-- Khusus Tim". Jalankan SESUDAH migrasi 20261231180000 (tabel
-- lead_team_members harus ada) dan di jendela rilis yang sama.
--
-- Prasyarat: Siti (2201280064) & Sofie (2612140766) berlevel efektif `lead`
-- (layered lead id 23 & 24 sudah ada di produksi 15 Des 2026) dan TIDAK
-- dijadikan SPV. Skrip menolak berjalan bila prasyarat tidak terpenuhi.
-- Idempoten (ON CONFLICT → aktif). Setiap baris beraudit
-- (entity_type='lead_team_member', pola admin.setLeadTeamMember).
-- Ganti v_aktor dengan employee_id Direktur penyetuju.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_aktor text := '200000001';
  v_tim   text[][] := ARRAY[
    -- Tim Siti Rohmah (2201280064)
    ARRAY['2201280064', '2401050339'],  -- M. RIZQI AKMAL HUDA (Account/CRO)
    ARRAY['2201280064', '2304030267'],  -- NURUL MAULANI (Account/CRO)
    ARRAY['2201280064', '2607270693'],  -- HENDRI AGUSTIAN (Account/AM)
    ARRAY['2201280064', '2603260639'],  -- KRESNAWAN PRAMUDYA (KOL)
    ARRAY['2201280064', '2407020393'],  -- DINAR PERMATA SARI (Store Operation)
    -- Tim Sofie Ratna Artanti (2612140766)
    ARRAY['2612140766', '2305290280'],  -- LELA MENTARI (Account/AM)
    ARRAY['2612140766', '2611020751'],  -- ZAKIATUL FITRIANI AULIYAH (Account/CRO)
    ARRAY['2612140766', '2609010726'],  -- ALMASYAH AINUN (Account/CRO)
    ARRAY['2612140766', '2307030290'],  -- JAKA JAGAT RAYA PERMONO (Account/AM)
    ARRAY['2612140766', '2602190630'],  -- FATIYA HUSNU AL MAULIDA (KOL)
    ARRAY['2612140766', '2407260404']   -- ANAK AGUNG AYU NADIA KUSUMA SARASWATI (Store Operation)
  ];
  i int;
  v_lead text;
  v_member text;
  v_before boolean;
BEGIN
  FOREACH v_lead IN ARRAY ARRAY['2201280064', '2612140766'] LOOP
    IF coalesce(public.employee_claims(v_lead)->>'level', '') <> 'lead' THEN
      RAISE EXCEPTION 'Prasyarat gagal: % berlevel efektif %, bukan lead', v_lead,
        coalesce(public.employee_claims(v_lead)->>'level', '(tidak ada)');
    END IF;
  END LOOP;

  FOR i IN 1 .. array_length(v_tim, 1) LOOP
    v_lead := v_tim[i][1];
    v_member := v_tim[i][2];
    IF NOT EXISTS (SELECT 1 FROM employees WHERE employee_id = v_member AND status_aktif AND resigned_at IS NULL) THEN
      RAISE EXCEPTION 'Anggota % tidak ditemukan / tidak aktif', v_member;
    END IF;
    SELECT aktif INTO v_before FROM lead_team_members
     WHERE lead_employee_id = v_lead AND member_employee_id = v_member;
    CONTINUE WHEN v_before IS TRUE;
    INSERT INTO lead_team_members (lead_employee_id, member_employee_id, aktif, created_by)
    VALUES (v_lead, v_member, true, v_aktor)
    ON CONFLICT (lead_employee_id, member_employee_id) DO UPDATE SET aktif = true;
    INSERT INTO audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
    VALUES ('lead_team_member', v_lead, v_aktor, 'add_member',
            CASE WHEN v_before IS NULL THEN NULL
                 ELSE jsonb_build_object('member_employee_id', v_member, 'aktif', v_before) END,
            jsonb_build_object('member_employee_id', v_member, 'aktif', true, 'sumber', 'email_od_2026-12-14'),
            v_aktor);
  END LOOP;
END $$;

-- Verifikasi sebelum COMMIT.
SELECT m.lead_employee_id, l.nama AS lead, m.member_employee_id, e.nama AS anggota,
       public.employee_claims(m.member_employee_id)->>'division' AS divisi_cdps, m.aktif
  FROM lead_team_members m
  JOIN employees l ON l.employee_id = m.lead_employee_id
  JOIN employees e ON e.employee_id = m.member_employee_id
 WHERE m.lead_employee_id IN ('2201280064', '2612140766')
 ORDER BY 2, 4;

COMMIT;
