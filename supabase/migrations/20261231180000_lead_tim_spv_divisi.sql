-- ============================================================================
-- LEAD = cakupan TIM, SPV = cakupan SE-DIVISI
--
-- Keputusan pemilik (Yohan, CEO) 15 Des 2026: "Lead hanya bisa melihat timnya
-- sendiri; SPV baru bisa melihat satu divisi." Menggantikan bagian level di
-- `docs/decisions/2026-09-14-perapihan-role-mapping.md` dan lengan lead di
-- `docs/decisions/2026-11-06-aktivitas-head-of-account.md` (F-6c). Keputusan
-- penggantinya: `docs/decisions/2026-12-15-lead-cakupan-tim-spv-divisi.md`.
--
-- Pemicu: email Tim OD 14 Des 2026 "[CDPS] Penyesuaian Role Leader dengan
-- Akses Monitoring Khusus Tim" — Client Operation Lead (Siti, Sofie) butuh
-- fitur Lead, tetapi HANYA atas klien/aktivitas anggota timnya, dan tim itu
-- LINTAS divisi CDPS (Account + KOL + Store Operation).
--
-- ----------------------------------------------------------------------------
-- MODEL BARU
--
--   level `spv`  = perilaku Lead LAMA, tanpa perubahan apa pun: se-divisi CDPS
--                  (termasuk lengan F-6c untuk SPV Account). Diberikan per
--                  ORANG lewat layered role `spv` di `employee_layered_roles`.
--   level `lead` = data sendiri (seperti staff) + data ANGGOTA TIM yang
--                  ditugaskan kepadanya di `lead_team_members` (lintas divisi).
--                  TIDAK lagi se-divisi.
--
--   Prioritas `employee_claims.level`: layered spv > layered lead >
--   role_mappings.level. Klaim JWT tetap SATU kunci `level`.
--
--   Anggota tim TIDAK masuk JWT. Dibaca dari tabel lewat helper SECURITY
--   DEFINER di setiap evaluasi policy, jadi menambah/menonaktifkan anggota
--   berlaku seketika tanpa refresh token.
--
-- ----------------------------------------------------------------------------
-- ISI MIGRASI (urut)
--
--   1. Tabel `lead_team_members` + RLS default-deny + grant SELECT.
--   2. `employee_claims` — level `spv`.
--   3. Accessor `public.jwt_is_spv()`.
--   4. Helper tim di skema `private` (SECURITY DEFINER, STABLE, search_path
--      dikunci): jwt_team_member_ids, jwt_in_team, jwt_team_owns_client,
--      jwt_team_owns_brief, jwt_team_owns_interview.
--   5. PENULISAN ULANG MEKANIS: setiap policy di skema public & storage yang
--      memanggil `jwt_is_lead()` kini memanggil `jwt_is_spv()` (107 policy
--      public + 1 policy storage `pdt_raw_objects_select` di DB yang dibangun
--      dari repo). Ini persis "lengan se-divisi pindah ke SPV".
--   6. Delapan fungsi helper yang memakai `jwt_is_lead()` ditulis ulang
--      eksplisit: lengan se-divisi → SPV, plus lengan tim Lead.
--   7. Policy SELECT TAMBAHAN `<tabel>_lead_tim` (permissive, OR dengan policy
--      yang ada) untuk tabel monitoring tim.
--   8. Policy `lead_team_members_select`.
--
-- YANG TIDAK DISENTUH: data apa pun (nol INSERT/UPDATE ke
-- `employee_layered_roles`, nol seed anggota tim, nol perubahan
-- `role_mappings`); staff, OD, Director, sales_admin; policy tulis selain
-- penggantian mekanis lead→spv; `notify_emit` (resolver `leadsOfDivision`
-- tetap membaca `role_mappings.level='lead'`, perilaku lama dipertahankan).
--
-- ⚠ PERINGATAN RILIS: begitu migrasi ini diterapkan, setiap Lead yang ada
-- langsung menyempit ke cakupan tim — dan timnya masih kosong, jadi praktis
-- seperti staff. Keputusan Direktur 15 Des 2026: semua Lead dibiarkan apa
-- adanya (tidak ada yang dijadikan SPV); `supabase/scripts/2026-12-15_peta_
-- lead_lama_ke_spv.sql` kini default TANPA AKSI. Isi tim lewat Admin › Tim
-- Lead atau `supabase/scripts/2026-12-15_seed_tim_siti_sofie.sql` di jendela
-- yang sama.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. lead_team_members
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lead_team_members (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_employee_id    varchar(64) NOT NULL REFERENCES public.employees(employee_id),
  member_employee_id  varchar(64) NOT NULL REFERENCES public.employees(employee_id),
  aktif               boolean     NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          varchar(64) NOT NULL,
  CONSTRAINT uq_lead_team_member UNIQUE (lead_employee_id, member_employee_id),
  CONSTRAINT ck_lead_team_member_beda CHECK (lead_employee_id <> member_employee_id)
);

CREATE INDEX IF NOT EXISTS idx_lead_team_members_lead
  ON public.lead_team_members (lead_employee_id) WHERE aktif;
CREATE INDEX IF NOT EXISTS idx_lead_team_members_member
  ON public.lead_team_members (member_employee_id) WHERE aktif;

COMMENT ON TABLE public.lead_team_members IS
  'Penugasan anggota tim ke seorang Lead (keputusan 2026-12-15). Anggota boleh dari divisi CDPS mana pun; '
  'satu anggota boleh punya >1 Lead. Dinonaktifkan (aktif=false), tidak pernah dihapus. Tulis HANYA lewat '
  'domain admin.setLeadTeamMember (Direktur, atau SPV sedivisi dengan Lead-nya) + audit_log '
  'entity_type=lead_team_member. RLS: default-deny, SELECT lewat lead_team_members_select.';

ALTER TABLE public.lead_team_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_team_members FROM anon, authenticated;
GRANT SELECT ON public.lead_team_members TO authenticated;
GRANT ALL ON public.lead_team_members TO service_role;

-- ---------------------------------------------------------------------------
-- 2. employee_claims — salinan PERSIS 20261230010000 + level `spv`.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.employee_claims(p_employee_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT jsonb_build_object(
    'employee_id', e.employee_id,
    'division',    coalesce(rm.division, ''),
    -- 2026-12-15: layered `spv` (se-divisi) > layered `lead` (tim) >
    -- role_mappings.level. Baris `enabled=false` diabaikan (Niken 2504240539).
    'level',       coalesce(
                     (SELECT 'spv' FROM public.employee_layered_roles l
                       WHERE l.employee_id = e.employee_id
                         AND l.role = 'spv' AND l.enabled LIMIT 1),
                     (SELECT 'lead' FROM public.employee_layered_roles l
                       WHERE l.employee_id = e.employee_id
                         AND l.role = 'lead' AND l.enabled LIMIT 1),
                     rm.level, ''),
    'od',          coalesce((SELECT bool_or(l.enabled) FROM public.employee_layered_roles l
                             WHERE l.employee_id = e.employee_id AND l.role = 'od'), false),
    'director',    coalesce((SELECT bool_or(l.enabled) FROM public.employee_layered_roles l
                             WHERE l.employee_id = e.employee_id AND l.role = 'director'), false),
    'sales_admin', coalesce((SELECT bool_or(l.enabled) FROM public.employee_layered_roles l
                             WHERE l.employee_id = e.employee_id AND l.role = 'sales_admin'), false)
  )
  FROM public.employees e
  LEFT JOIN public.role_mappings rm ON rm.divisi = e.divisi AND rm.jabatan = e.jabatan
  WHERE e.employee_id = p_employee_id;
$$;

REVOKE EXECUTE ON FUNCTION public.employee_claims(text) FROM public, anon, authenticated;

COMMENT ON FUNCTION public.employee_claims(text) IS
  'Resolver klaim kanonik (division/level/od/director/sales_admin). level: layered spv (se-divisi) > '
  'layered lead (cakupan tim, lead_team_members) > role_mappings.level — keputusan 2026-12-15. '
  'sales_admin (2026-11-24) = layered role per-orang yang SEMPIT, bukan level.';

-- ---------------------------------------------------------------------------
-- 3. Accessor SPV — pola jwt_is_lead() (rls_baseline §1).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jwt_is_spv() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS
$$ SELECT coalesce((auth.jwt() -> 'app_metadata' ->> 'level') = 'spv', false) $$;

COMMENT ON FUNCTION public.jwt_is_spv() IS
  'Klaim level=spv (2026-12-15): cakupan SE-DIVISI — perilaku jwt_is_lead() sebelum 2026-12-15. '
  'Selalu dipasangkan dengan jwt_division() = <divisi> (invarian jwt_division() <> '''').';

COMMENT ON FUNCTION public.jwt_is_lead() IS
  'Klaim level=lead. Sejak 2026-12-15 Lead = cakupan TIM (private.jwt_team_member_ids), BUKAN se-divisi. '
  'Lengan se-divisi memakai jwt_is_spv().';

-- ---------------------------------------------------------------------------
-- 4. Helper tim (private, SECURITY DEFINER — tidak ikut disaring RLS tabel
--    yang dibacanya; skema private = nol permukaan RPC publik, §44 tak berlaku).
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.jwt_team_member_ids()
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT m.member_employee_id::text
    FROM public.lead_team_members m
   WHERE public.jwt_is_lead()
     AND coalesce(public.jwt_employee_id(), '') <> ''
     AND m.lead_employee_id = public.jwt_employee_id()
     AND m.aktif
$$;

COMMENT ON FUNCTION private.jwt_team_member_ids() IS
  '2026-12-15: employee_id anggota tim AKTIF milik aktor JWT, HANYA bila level=lead. Kosong untuk staff/spv/OD/Director.';

CREATE OR REPLACE FUNCTION private.jwt_in_team(p_employee_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT p_employee_id IS NOT NULL AND p_employee_id <> ''
     AND p_employee_id IN (SELECT private.jwt_team_member_ids())
$$;

COMMENT ON FUNCTION private.jwt_in_team(text) IS
  '2026-12-15: true bila p_employee_id anggota tim aktif dari Lead aktor JWT.';

CREATE OR REPLACE FUNCTION private.jwt_team_owns_client(p_client_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT public.jwt_is_lead() AND EXISTS (
    SELECT 1 FROM public.clients c
     WHERE c.id = p_client_id
       AND EXISTS (
         SELECT 1 FROM private.jwt_team_member_ids() t(eid)
          WHERE t.eid IN (c.sales_pic_id, c.assigned_am_id,
                          c.commission_payment_pic_id, c.created_by)))
$$;

COMMENT ON FUNCTION private.jwt_team_owns_client(text) IS
  '2026-12-15: klien yang salah satu PIC-nya (sales_pic_id/assigned_am_id/commission_payment_pic_id/created_by — '
  'kolom yang sama dengan jwt_owns_client) adalah anggota tim Lead aktor JWT.';

CREATE OR REPLACE FUNCTION private.jwt_team_owns_brief(p_brief_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT public.jwt_is_lead() AND EXISTS (
    SELECT 1 FROM public.briefs b
      LEFT JOIN public.services s ON s.id = b.service_id
     WHERE b.id = p_brief_id
       AND (private.jwt_in_team(b.assigned_pic)
            OR private.jwt_in_team(b.created_by)
            OR (s.client_id IS NOT NULL AND private.jwt_team_owns_client(s.client_id))))
$$;

COMMENT ON FUNCTION private.jwt_team_owns_brief(text) IS
  '2026-12-15: Brief yang PIC/pembuatnya anggota tim, atau kliennya (lewat service) milik tim Lead aktor JWT.';

CREATE OR REPLACE FUNCTION private.jwt_team_owns_interview(p_interview_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT public.jwt_is_lead() AND EXISTS (
    SELECT 1 FROM public.interview i
     WHERE i.id = p_interview_id
       AND private.jwt_team_owns_client(i.client_id))
$$;

COMMENT ON FUNCTION private.jwt_team_owns_interview(text) IS
  '2026-12-15: Interview yang kliennya milik tim Lead aktor JWT (tabel anak interview_*).';

REVOKE EXECUTE ON FUNCTION private.jwt_team_member_ids() FROM public, anon;
REVOKE EXECUTE ON FUNCTION private.jwt_in_team(text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION private.jwt_team_owns_client(text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION private.jwt_team_owns_brief(text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION private.jwt_team_owns_interview(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION private.jwt_team_member_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.jwt_in_team(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.jwt_team_owns_client(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.jwt_team_owns_brief(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.jwt_team_owns_interview(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Penulisan ulang MEKANIS lengan se-divisi: jwt_is_lead( → jwt_is_spv(
--    di setiap policy public & storage. Ekspresi di-deparse dengan search_path
--    = public, lalu dipasang kembali lewat ALTER POLICY (USING / WITH CHECK).
--    Idempoten: sesudah dijalankan tidak ada lagi policy yang cocok (policy
--    `*_lead_tim` di §7 dibuat SESUDAH blok ini).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r      record;
  v_sql  text;
  v_n    int := 0;
BEGIN
  PERFORM set_config('search_path', 'public, pg_temp', true);
  FOR r IN
    SELECT n.nspname, c.relname, p.polname,
           pg_get_expr(p.polqual, p.polrelid)      AS q,
           pg_get_expr(p.polwithcheck, p.polrelid) AS w
      FROM pg_policy p
      JOIN pg_class c     ON c.oid = p.polrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'storage')
       AND (coalesce(pg_get_expr(p.polqual, p.polrelid), '')      ~ '\mjwt_is_lead\('
         OR coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~ '\mjwt_is_lead\(')
     ORDER BY n.nspname, c.relname, p.polname
  LOOP
    v_sql := format('ALTER POLICY %I ON %I.%I', r.polname, r.nspname, r.relname);
    IF r.q IS NOT NULL THEN
      v_sql := v_sql || ' USING (' || regexp_replace(r.q, '\mjwt_is_lead\(', 'jwt_is_spv(', 'g') || ')';
    END IF;
    IF r.w IS NOT NULL THEN
      v_sql := v_sql || ' WITH CHECK (' || regexp_replace(r.w, '\mjwt_is_lead\(', 'jwt_is_spv(', 'g') || ')';
    END IF;
    EXECUTE v_sql;
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'lead_tim_spv_divisi: % policy ditulis ulang jwt_is_lead -> jwt_is_spv', v_n;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Delapan helper yang memakai jwt_is_lead(): lengan se-divisi → SPV,
--    + lengan tim Lead. Salinan persis versi terakhir masing-masing kecuali
--    dua perubahan itu.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.jwt_can_read_strategi(p_strategi_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.strategi s
     WHERE s.id = p_strategi_id
       AND (public.jwt_can_read_all()
            OR public.jwt_employee_id() IN (s.created_by, s.disetujui_oleh)
            OR private.jwt_is_am_of_contract(s.contract_id)
            OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
            OR private.jwt_team_owns_client(s.client_id))
  )
$$;

CREATE OR REPLACE FUNCTION private.jwt_can_read_plan(p_plan_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.plan p
     WHERE p.id = p_plan_id
       AND (public.jwt_can_read_all()
            OR public.jwt_employee_id() = p.created_by
            OR private.jwt_owns_client(p.client_id)
            OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
            OR private.jwt_team_owns_client(p.client_id))
  )
$$;

CREATE OR REPLACE FUNCTION private.jwt_can_write_plan(p_plan_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1
      FROM public.plan p
      JOIN public.clients c ON c.id = p.client_id
     WHERE p.id = p_plan_id
       AND ( (public.jwt_is_spv() AND public.jwt_division() = 'Account')
             OR c.assigned_am_id = public.jwt_employee_id()
             OR private.jwt_in_team(c.assigned_am_id) )
  )
$$;

CREATE OR REPLACE FUNCTION private.jwt_can_write_recap(p_recap_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1
      FROM public.weekly_result_recap w
      JOIN public.clients c ON c.id = w.client_id
     WHERE w.id = p_recap_id
       AND ( (public.jwt_is_spv() AND public.jwt_division() = 'Account')
             OR c.assigned_am_id = public.jwt_employee_id()
             OR private.jwt_in_team(c.assigned_am_id) )
  )
$$;

CREATE OR REPLACE FUNCTION private.jwt_can_read_recap(p_recap_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.weekly_result_recap w
     WHERE w.id = p_recap_id
       AND (public.jwt_can_read_all()
            OR public.jwt_owns_client_am(w.client_id)
            OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
            OR (public.jwt_is_spv() AND EXISTS (
                  SELECT 1 FROM public.wrr_divisi d
                   WHERE d.recap_id = w.id AND d.divisi = public.jwt_division()))
            OR private.jwt_team_owns_client(w.client_id)))
$$;

CREATE OR REPLACE FUNCTION private.jwt_can_read_brief(p_brief_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.briefs b
     WHERE b.id = p_brief_id
       AND (public.jwt_can_read_all()
            OR public.jwt_employee_id() IN (b.assigned_pic, b.created_by)
            OR (public.jwt_is_spv() AND b.assigned_division = public.jwt_division())
            OR private.jwt_team_owns_brief(b.id)))
$$;

-- Prospek Sales: tidak relevan untuk monitoring tim → Lead = staff (hanya SPV).
CREATE OR REPLACE FUNCTION private.jwt_can_read_attempt(p_attempt_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1
      FROM public.prospect_attempts pa
     WHERE pa.id = p_attempt_id
       AND (public.jwt_can_read_all()
            OR public.jwt_employee_id() IN (pa.owner_employee_id, pa.created_by)
            OR private.jwt_owns_lead(pa.lead_id)
            -- SPV = division-wide (keputusan 2026-12-15; dulu Lead/SPV).
            OR (public.jwt_is_spv() AND EXISTS (
                  SELECT 1 FROM public.leads l
                   WHERE l.id = pa.lead_id
                     AND l.origin_division = public.jwt_division())))
  )
$$;

CREATE OR REPLACE FUNCTION public.jwt_can_read_brand_deck(p_deck_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.brand_deck d
     WHERE d.id = p_deck_id
       AND (public.jwt_can_read_all()
            OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
            OR public.jwt_owns_client_am(d.client_id)
            OR public.jwt_is_sales_pic_client(d.client_id)
            OR private.jwt_team_owns_client(d.client_id)))
$$;

-- ---------------------------------------------------------------------------
-- 7. Lengan TIM Lead — policy SELECT tambahan (permissive: di-OR-kan Postgres
--    dengan policy SELECT yang sudah ada). Satu policy per tabel, semuanya
--    berbentuk `jwt_is_lead() AND <predikat tim>`; helper sendiri sudah
--    fail-closed bila level bukan lead.
--
--    Tabel yang TIDAK diberi lengan tim (Lead = staff di sana): leads,
--    prospect_*, transactions, installments, client_sales_allocations,
--    sales_targets, book_period*, client_payment_adjustments,
--    service_refund_requests, renewal_*, external_orders/billing/ref,
--    pdt_* (laporan PDT dibaca lewat clients/client_platforms), px_*,
--    adsscanner_run, screening_run, grok_tasks, demo_tasks, permintaan,
--    prod_slots, pic_unavailability, creative_peran_pic, client_reports*,
--    client_pitch_consents, transaction_issue_approvals, lead_delete_requests.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  spec text[][] := ARRAY[
    -- tabel,                       predikat tim
    ARRAY['clients',                 'private.jwt_team_owns_client((id)::text)'],
    -- Invarian §45: toko terlihat <=> kliennya terlihat.
    ARRAY['client_platforms',        'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['services',                'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['contracts',               'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['client_health_snapshots', 'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['client_milestones',       'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['optimization_tracker',    'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['ad_campaigns',            'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['ads_decision_log',        'private.jwt_in_team((advertiser_id)::text) OR private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['strategi',                'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['plan',                    'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['plan_satuan',             'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['weekly_result_recap',     'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['brand_deck',              'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['interview',               'private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['interview_answer',        'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_flag',          'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_jadwal',        'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_jadwal_riwayat','private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_kualifikasi',   'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_outcome',       'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_riset_awal',    'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_riset_awal_isian','private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['interview_version',       'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['riset_awal_analisa',      'private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['riset_awal_sumber_berkas','private.jwt_team_owns_interview((interview_id)::text)'],
    ARRAY['briefs',                  'private.jwt_team_owns_brief((id)::text)'],
    ARRAY['brief_block_requests',    'private.jwt_in_team((requested_by)::text) OR private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['brief_pic_instruksi',     'private.jwt_in_team((pic_employee_id)::text) OR private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['brief_review',            'private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['brief_kirim_ulang',       'private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['brief_stage_sla',         'private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['assets',                  'private.jwt_in_team((assigned_pic)::text) OR private.jwt_in_team((created_by)::text) OR private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['asset_block_requests',    'private.jwt_in_team((requested_by)::text)'],
    ARRAY['creative_tahap_tugas',    'private.jwt_in_team((pic_employee_id)::text) OR private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['scs_tasks',               'private.jwt_in_team((assigned_pic)::text) OR private.jwt_in_team((created_by)::text) OR private.jwt_team_owns_client((client_id)::text)'],
    ARRAY['store_ops_skus',          'private.jwt_in_team((assigned_pic)::text) OR private.jwt_team_owns_brief((brief_id)::text)'],
    ARRAY['internal_tasks',          'private.jwt_in_team((assignee_id)::text) OR private.jwt_in_team((created_by)::text)'],
    ARRAY['daily_activities',        'private.jwt_in_team((employee_id)::text)'],
    ARRAY['performance_snapshots',   'private.jwt_in_team((staff_id)::text)'],
    ARRAY['audit_log',               'private.jwt_in_team((actor_employee_id)::text)'],
    ARRAY['employees',               'private.jwt_in_team((employee_id)::text)']
  ];
  i int;
  v_tbl text;
  v_pol text;
BEGIN
  FOR i IN 1 .. array_length(spec, 1) LOOP
    v_tbl := spec[i][1];
    v_pol := v_tbl || '_lead_tim';
    IF to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'lead_tim: tabel public.% tidak ada', v_tbl;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.jwt_is_lead() AND (%s))',
      v_pol, v_tbl, spec[i][2]);
    EXECUTE format(
      'COMMENT ON POLICY %I ON public.%I IS %L',
      v_pol, v_tbl,
      'Lengan TIM Lead (keputusan 2026-12-15): Lead membaca baris milik anggota tim aktif '
      || '(lead_team_members), lintas divisi. Lengan se-divisi ada di policy utama sebagai jwt_is_spv().');
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 8. lead_team_members_select
--    Director/OD (jwt_can_read_all), HR (pembaca admin, cermin canReadAdmin →
--    canManageHr = divisi HR), Lead (baris timnya sendiri), SPV (baris yang
--    lead-nya sedivisi dengannya). Tulis: default-deny (lewat domain).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS lead_team_members_select ON public.lead_team_members;
CREATE POLICY lead_team_members_select ON public.lead_team_members
FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR jwt_division() = 'HR'
       OR (jwt_is_lead() AND lead_employee_id = jwt_employee_id())
       OR (jwt_is_spv() AND private.jwt_same_division((lead_employee_id)::text)));

COMMENT ON POLICY lead_team_members_select ON public.lead_team_members IS
  '2026-12-15: Director/OD, HR (pembaca admin), Lead atas timnya sendiri, SPV atas tim Lead sedivisi. '
  'Tulis default-deny — hanya lewat domain admin.setLeadTeamMember (service role) + audit.';

-- ---------------------------------------------------------------------------
-- 9. View `interview_verdict` (20260811050000) memakai jwt_is_lead() di
--    WHERE-nya — view tidak tersentuh penulisan ulang policy §5, jadi ditulis
--    ulang di sini: lengan se-divisi → SPV, + lengan tim Lead. Kolom identik.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.interview_verdict
    WITH (security_barrier = true) AS
SELECT k.interview_id,
       i.client_id,
       i.contract_id,
       i.sales_closing_id,
       k.verdict_kualifikasi,
       k.prasyarat_status
  FROM public.interview_kualifikasi k
  JOIN public.interview i ON i.id::text = k.interview_id::text
 WHERE public.jwt_can_read_all()
    OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
    OR public.jwt_owns_interview_am(k.interview_id::text)
    OR (public.jwt_is_spv() AND public.jwt_division() = 'Sales')
    OR (i.sales_closing_id IS NOT NULL AND i.sales_closing_id::text = public.jwt_employee_id())
    OR private.jwt_team_owns_client(i.client_id::text);

GRANT SELECT ON public.interview_verdict TO authenticated;

-- Pagar: tidak boleh ada view yang masih memakai jwt_is_lead() sebagai lengan
-- se-divisi sesudah migrasi ini.
DO $$
DECLARE sisa text;
BEGIN
  SELECT string_agg(schemaname || '.' || viewname, ', ') INTO sisa
    FROM pg_views WHERE schemaname IN ('public','private') AND definition ~ 'jwt_is_lead\(';
  IF sisa IS NOT NULL THEN
    RAISE EXCEPTION 'lead_tim_spv_divisi: view masih memakai jwt_is_lead(): %', sisa;
  END IF;
END $$;
