-- ============================================================================
-- SPV MULTI-DIVISI — satu karyawan menjadi SPV untuk LEBIH DARI SATU divisi.
--
-- Keputusan: `docs/decisions/2026-12-16-spv-multi-divisi.md`. Kasus pemicu:
-- seorang SPV Account juga butuh visibilitas + wewenang SPV di AI Optimizer,
-- KOL, Store Operation, dan Ads. Datanya TIDAK ada di migrasi ini — lihat
-- `supabase/scripts/2026-12-16_spv_multi_divisi_yulianti.sql` (manual).
--
-- ----------------------------------------------------------------------------
-- MODEL
--
--   Divisi UTAMA tetap satu: `employee_claims.division` (role_mappings), tidak
--   berubah. Divisi SPV TAMBAHAN = baris aktif di tabel baru
--   `spv_divisi_tambahan`, dan HANYA berlaku bila level efektif = `spv`.
--
--   Aturannya satu kalimat: SPV dengan divisi tambahan D diperlakukan PERSIS
--   seperti SPV asli divisi D (dengan employee_id yang sama), untuk setiap D.
--   Divisi tambahan tidak memberi apa pun yang tidak dimiliki SPV asli D.
--
--   JWT: kunci baru `spv_divisi_tambahan` (array) HANYA muncul bila ada divisi
--   tambahan aktif ⇒ klaim semua akun lain BYTE-IDENTIK dengan sebelumnya.
--
-- ISI MIGRASI (urut)
--   1. Tabel `spv_divisi_tambahan` + validasi nama divisi + RLS default-deny.
--   2. `employee_claims` — kunci `spv_divisi_tambahan` (salinan persis
--      20261231180000 + satu lapis pembungkus).
--   3. Accessor `public.jwt_spv_divisi_tambahan()` dan `public.jwt_divisions()`.
--   4. PENULISAN ULANG MEKANIS helper SQL (public/private) yang membandingkan
--      `= jwt_division()`: kesamaan → keanggotaan `= ANY (jwt_divisions())`.
--   5. PENULISAN ULANG MEKANIS policy (public & storage) yang memakai
--      `jwt_division()`: P  →  P OR (spv AND EXISTS divisi tambahan d: P[d]).
--      P asli dibiarkan UTUH, jadi tanpa divisi tambahan hasilnya identik.
--   6. View `interview_verdict` — lengan SPV Account/Sales → keanggotaan.
--   7. Pagar: tidak ada sisa kesamaan `jwt_division()` di helper/policy/view.
--
-- PERILAKU YANG TIDAK BERUBAH (dibuktikan tes): staff, Lead, OD, Director,
-- sales_admin, dan SPV satu divisi — untuk mereka `jwt_spv_divisi_tambahan()`
-- = '{}' dan `jwt_divisions()` = ARRAY[jwt_division()], sehingga setiap
-- ekspresi yang ditulis ulang bernilai sama dengan aslinya (termasuk NULL).
--
-- YANG TIDAK DISENTUH: data apa pun; `sm_edges.require_division` (hanya
-- dipakai tutup buku Finance); resolver notifikasi `notify_emit`.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. spv_divisi_tambahan
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spv_divisi_tambahan (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id  varchar(64) NOT NULL REFERENCES public.employees(employee_id),
  divisi       varchar(64) NOT NULL,
  aktif        boolean     NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   varchar(64) NOT NULL,
  CONSTRAINT uq_spv_divisi_tambahan UNIQUE (employee_id, divisi),
  CONSTRAINT ck_spv_divisi_tambahan_nama CHECK (length(btrim(divisi)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_spv_divisi_tambahan_emp
  ON public.spv_divisi_tambahan (employee_id) WHERE aktif;

COMMENT ON TABLE public.spv_divisi_tambahan IS
  'Divisi SPV TAMBAHAN per karyawan (keputusan 2026-12-16). Berlaku hanya bila level efektif = spv; '
  'divisi utama tetap employee_claims.division. Nama divisi = nama CDPS persis (role_mappings.division '
  'atau division_registry.nama). Dinonaktifkan (aktif=false), tidak pernah dihapus; setiap perubahan '
  'beraudit (audit_log entity_type=spv_divisi_tambahan). Ditulis hanya lewat skrip operasional.';

-- Nama divisi harus nama CDPS yang dikenal — salah eja = divisi hantu yang
-- tidak pernah cocok dengan apa pun, dan diam-diam tidak memberi akses.
CREATE OR REPLACE FUNCTION private.spv_divisi_tambahan_valid()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS
$$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.role_mappings WHERE division = NEW.divisi)
     AND NOT EXISTS (SELECT 1 FROM public.division_registry WHERE nama = NEW.divisi) THEN
    RAISE EXCEPTION '[divisi % tidak dikenal — pakai nama divisi CDPS persis seperti di role_mappings.division / division_registry.nama]', NEW.divisi;
  END IF;
  RETURN NEW;
END
$$;

REVOKE EXECUTE ON FUNCTION private.spv_divisi_tambahan_valid() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS trg_spv_divisi_tambahan_valid ON public.spv_divisi_tambahan;
CREATE TRIGGER trg_spv_divisi_tambahan_valid
  BEFORE INSERT OR UPDATE OF divisi ON public.spv_divisi_tambahan
  FOR EACH ROW EXECUTE FUNCTION private.spv_divisi_tambahan_valid();

ALTER TABLE public.spv_divisi_tambahan ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.spv_divisi_tambahan FROM anon, authenticated;
GRANT SELECT ON public.spv_divisi_tambahan TO authenticated;
GRANT ALL ON public.spv_divisi_tambahan TO service_role;

-- Policy SELECT sengaja tanpa jwt_division() (dibuat SESUDAH penulisan ulang §5).

-- ---------------------------------------------------------------------------
-- 2. employee_claims — salinan PERSIS 20261231180000, dibungkus satu lapis
--    yang menambahkan `spv_divisi_tambahan` HANYA bila level = spv, divisi
--    utama terisi, dan ada >=1 divisi tambahan aktif yang berbeda dari divisi
--    utama. Selain itu objek klaim identik dengan sebelumnya.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.employee_claims(p_employee_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT c.claims
         || CASE WHEN c.claims ->> 'level' = 'spv'
                  AND c.claims ->> 'division' <> ''
                  AND x.arr IS NOT NULL
                 THEN jsonb_build_object('spv_divisi_tambahan', x.arr)
                 ELSE '{}'::jsonb END
    FROM (
      SELECT e.employee_id,
        jsonb_build_object(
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
        ) AS claims
      FROM public.employees e
      LEFT JOIN public.role_mappings rm ON rm.divisi = e.divisi AND rm.jabatan = e.jabatan
      WHERE e.employee_id = p_employee_id
    ) c
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(DISTINCT t.divisi ORDER BY t.divisi) AS arr
        FROM public.spv_divisi_tambahan t
       WHERE t.employee_id = c.employee_id
         AND t.aktif
         AND t.divisi <> (c.claims ->> 'division')
    ) x ON true;
$$;

REVOKE EXECUTE ON FUNCTION public.employee_claims(text) FROM public, anon, authenticated;

COMMENT ON FUNCTION public.employee_claims(text) IS
  'Resolver klaim kanonik (division/level/od/director/sales_admin [+ spv_divisi_tambahan]). level: layered spv '
  '(se-divisi) > layered lead (cakupan tim) > role_mappings.level — keputusan 2026-12-15. spv_divisi_tambahan '
  '(2026-12-16) = array divisi SPV tambahan, hadir HANYA untuk SPV yang memilikinya. sales_admin (2026-11-24) '
  '= layered role per-orang yang SEMPIT, bukan level.';

-- ---------------------------------------------------------------------------
-- 3. Accessor. Pola jwt_is_spv() (bukan SECURITY DEFINER, hanya membaca JWT).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jwt_spv_divisi_tambahan() RETURNS text[]
LANGUAGE sql STABLE SET search_path = public, pg_temp AS
$$
  SELECT CASE
           WHEN public.jwt_is_spv()
            AND coalesce(public.jwt_division(), '') <> ''
            AND jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'spv_divisi_tambahan') = 'array'
           THEN coalesce(ARRAY(
                  SELECT d FROM jsonb_array_elements_text(auth.jwt() -> 'app_metadata' -> 'spv_divisi_tambahan') AS a(d)
                   WHERE d <> '' AND d <> public.jwt_division()), '{}'::text[])
           ELSE '{}'::text[]
         END
$$;

COMMENT ON FUNCTION public.jwt_spv_divisi_tambahan() IS
  '2026-12-16: divisi SPV TAMBAHAN aktor JWT (klaim spv_divisi_tambahan), HANYA bila level=spv; selain itu '
  'array kosong. Tidak pernah memuat divisi utama.';

CREATE OR REPLACE FUNCTION public.jwt_divisions() RETURNS text[]
LANGUAGE sql STABLE SET search_path = public, pg_temp AS
$$ SELECT ARRAY[public.jwt_division()] || public.jwt_spv_divisi_tambahan() $$;

COMMENT ON FUNCTION public.jwt_divisions() IS
  '2026-12-16: divisi utama + divisi SPV tambahan. Untuk aktor tanpa divisi tambahan = ARRAY[jwt_division()], '
  'sehingga `x = ANY (jwt_divisions())` bernilai sama persis dengan `x = jwt_division()` (termasuk NULL).';

-- ---------------------------------------------------------------------------
-- 4. Helper SQL: `<x> = jwt_division()` / `jwt_division() = '<lit>'`
--    → keanggotaan. Dibaca dari pg_get_functiondef (versi TERAKHIR masing-
--    masing), ditulis ulang, dipasang kembali dengan CREATE OR REPLACE (hak
--    akses & pemilik terjaga). `jwt_division() <> ''` (penjaga divisi utama)
--    sengaja tidak disentuh.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r      record;
  v_def  text;
  v_n    int := 0;
BEGIN
  FOR r IN
    SELECT p.oid, p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'private')
       AND p.proname NOT IN ('jwt_division', 'jwt_divisions', 'jwt_spv_divisi_tambahan')
       AND (p.prosrc ~ '(public\.)?jwt_division\(\)\s*=\s*'''
         OR p.prosrc ~ '=\s*(public\.)?jwt_division\(\)')
     ORDER BY 2::text
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_def := regexp_replace(v_def, '(public\.)?jwt_division\(\)\s*=\s*(''[^'']*'')',
                            '\2 = ANY (public.jwt_divisions())', 'g');
    v_def := regexp_replace(v_def, '=\s*(public\.)?jwt_division\(\)',
                            '= ANY (public.jwt_divisions())', 'g');
    EXECUTE v_def;
    v_n := v_n + 1;
    RAISE NOTICE 'spv_multi_divisi: helper % → keanggotaan', r.sig;
  END LOOP;
  RAISE NOTICE 'spv_multi_divisi: % helper ditulis ulang', v_n;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Policy: P → P OR (jwt_is_spv() AND EXISTS (divisi tambahan d: P[d])).
--    P[d] = P dengan setiap `jwt_division()` diganti d. Nama kolom alias
--    sengaja unik supaya tidak menangkap kolom tabel (mis. `divisi`).
--    Idempoten: policy yang sudah memuat jwt_spv_divisi_tambahan dilewati.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r      record;
  v_sql  text;
  v_n    int := 0;
  v_pre  constant text := ' OR (public.jwt_is_spv() AND EXISTS (SELECT 1 FROM unnest(public.jwt_spv_divisi_tambahan()) '
                          'AS spv_x(spv_divisi_tambahan_x) WHERE (';
  v_re   constant text := '(^|[^A-Za-z0-9_.])(public\.)?jwt_division\(\)';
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
       AND (coalesce(pg_get_expr(p.polqual, p.polrelid), '')      ~ v_re
         OR coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~ v_re)
       AND coalesce(pg_get_expr(p.polqual, p.polrelid), '')
           || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') !~ 'jwt_spv_divisi_tambahan'
     ORDER BY n.nspname, c.relname, p.polname
  LOOP
    v_sql := format('ALTER POLICY %I ON %I.%I', r.polname, r.nspname, r.relname);
    IF r.q IS NOT NULL THEN
      v_sql := v_sql || ' USING ((' || r.q || ')'
            || CASE WHEN r.q ~ v_re
                    THEN v_pre || regexp_replace(r.q, v_re, '\1spv_x.spv_divisi_tambahan_x', 'g') || ')))'
                    ELSE '' END
            || ')';
    END IF;
    IF r.w IS NOT NULL THEN
      v_sql := v_sql || ' WITH CHECK ((' || r.w || ')'
            || CASE WHEN r.w ~ v_re
                    THEN v_pre || regexp_replace(r.w, v_re, '\1spv_x.spv_divisi_tambahan_x', 'g') || ')))'
                    ELSE '' END
            || ')';
    END IF;
    EXECUTE v_sql;
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'spv_multi_divisi: % policy diberi lengan divisi SPV tambahan', v_n;
END $$;

-- Policy tabel baru (sesudah §5; lengan SPV lewat helper yang sudah berbasis
-- keanggotaan): Director/OD, karyawan atas barisnya sendiri, SPV atas baris
-- karyawan sedivisi (pola lead_team_members_select). Tulis: default-deny
-- (skrip service role).
DROP POLICY IF EXISTS spv_divisi_tambahan_select ON public.spv_divisi_tambahan;
CREATE POLICY spv_divisi_tambahan_select ON public.spv_divisi_tambahan
FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR employee_id = jwt_employee_id()
       OR (jwt_is_spv() AND private.jwt_same_division((employee_id)::text)));

-- ---------------------------------------------------------------------------
-- 6. View interview_verdict — salinan persis 20261231180000 §9, lengan SPV
--    Account/Sales → keanggotaan jwt_divisions(). Kolom identik.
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
    OR (public.jwt_is_spv() AND 'Account' = ANY (public.jwt_divisions()))
    OR public.jwt_owns_interview_am(k.interview_id::text)
    OR (public.jwt_is_spv() AND 'Sales' = ANY (public.jwt_divisions()))
    OR (i.sales_closing_id IS NOT NULL AND i.sales_closing_id::text = public.jwt_employee_id())
    OR private.jwt_team_owns_client(i.client_id::text);

GRANT SELECT ON public.interview_verdict TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Pagar.
-- ---------------------------------------------------------------------------
DO $$
DECLARE sisa text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO sisa
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'private')
     AND p.proname NOT IN ('jwt_division', 'jwt_divisions', 'jwt_spv_divisi_tambahan')
     AND (p.prosrc ~ '(public\.)?jwt_division\(\)\s*=' OR p.prosrc ~ '=\s*(public\.)?jwt_division\(\)');
  IF sisa IS NOT NULL THEN
    RAISE EXCEPTION 'spv_multi_divisi: helper masih membandingkan kesamaan jwt_division(): %', sisa;
  END IF;

  SELECT string_agg(n.nspname || '.' || c.relname || '.' || p.polname, ', ') INTO sisa
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')
         ~ '(^|[^A-Za-z0-9_.])(public\.)?jwt_division\(\)'
     AND coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')
         !~ 'jwt_spv_divisi_tambahan';
  IF sisa IS NOT NULL THEN
    RAISE EXCEPTION 'spv_multi_divisi: policy memakai jwt_division() tanpa lengan divisi tambahan: %', sisa;
  END IF;

  SELECT string_agg(schemaname || '.' || viewname, ', ') INTO sisa
    FROM pg_views WHERE schemaname IN ('public', 'private') AND definition ~ 'jwt_division\(\)';
  IF sisa IS NOT NULL THEN
    RAISE EXCEPTION 'spv_multi_divisi: view masih memakai jwt_division(): %', sisa;
  END IF;
END $$;
