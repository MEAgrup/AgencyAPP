-- Fase-1 DB invariant check: Supabase Auth custom claims (plain psql; -v ON_ERROR_STOP=1).
--
-- Verifies that the Access Token Hook resolver (`employee_claims` +
-- `custom_access_token_hook`) produces app_metadata claims IDENTICAL to
-- backend/internal/auth/actor.go `ResolveActor` — the source that RLS
-- (20260723064438) reads via `auth.jwt()->'app_metadata'`. If this drifts, RLS
-- silently mis-scopes every request, so it is gated in CI.
--
-- Depends on the Alpha Digital seed (applied before this script in CI):
--   EMP-0001 Sales/staff · EMP-0006 Sales/lead · EMP-0007 Finance/staff ·
--   EMP-0008/0009/0010 layered Director (no division/level mapping).
--
-- Runs read-only (no writes) — no transaction/rollback needed.

-- 1. employee_claims mirrors ResolveActor for each role shape.
DO $$
DECLARE c jsonb;
BEGIN
  c := public.employee_claims('EMP-0001');
  ASSERT c->>'division' = 'Sales' AND c->>'level' = 'staff'
     AND (c->>'od')::boolean = false AND (c->>'director')::boolean = false,
     format('EMP-0001 (Sales/staff) claims wrong: %s', c);

  c := public.employee_claims('EMP-0006');
  ASSERT c->>'division' = 'Sales' AND c->>'level' = 'lead',
     format('EMP-0006 (Sales/lead) claims wrong: %s', c);

  c := public.employee_claims('EMP-0007');
  ASSERT c->>'division' = 'Finance' AND c->>'level' = 'staff',
     format('EMP-0007 (Finance/staff) claims wrong: %s', c);

  -- Pure Director: no role_mapping ⇒ empty division/level (mirror Go), director=true.
  c := public.employee_claims('EMP-0008');
  ASSERT c->>'division' = '' AND c->>'level' = '' AND (c->>'director')::boolean = true,
     format('EMP-0008 (Director) claims wrong: %s', c);
END $$;

-- 2. custom_access_token_hook injects those claims under app_metadata, keeping
--    pre-existing app_metadata keys (provider/providers) intact.
DO $$
DECLARE ev jsonb; meta jsonb;
BEGIN
  ev := public.custom_access_token_hook(jsonb_build_object(
          'user_id', gen_random_uuid(),
          'claims', jsonb_build_object(
             'app_metadata', jsonb_build_object('provider','email','employee_id','EMP-0006'))));
  meta := ev -> 'claims' -> 'app_metadata';
  ASSERT meta->>'employee_id' = 'EMP-0006'
     AND meta->>'division' = 'Sales' AND meta->>'level' = 'lead'
     AND meta->>'provider' = 'email',  -- bawaan app_metadata terjaga
     format('hook did not inject lead claims correctly: %s', meta);

  ev := public.custom_access_token_hook(jsonb_build_object(
          'user_id', gen_random_uuid(),
          'claims', jsonb_build_object(
             'app_metadata', jsonb_build_object('employee_id','EMP-0008'))));
  meta := ev -> 'claims' -> 'app_metadata';
  ASSERT (meta->>'director')::boolean = true AND meta->>'division' = '',
     format('hook did not inject director claims correctly: %s', meta);
END $$;

-- 3. Unknown / unlinked employee ⇒ event returned unchanged (no injection).
DO $$
DECLARE ev jsonb;
BEGIN
  ev := public.custom_access_token_hook(jsonb_build_object(
          'user_id', gen_random_uuid(),
          'claims', jsonb_build_object('app_metadata', jsonb_build_object('employee_id','EMP-NOPE'))));
  ASSERT (ev -> 'claims' -> 'app_metadata' ->> 'division') IS NULL,
     'hook must not inject claims for an unknown employee_id';
END $$;

-- 4. Layered role `lead` (20260730170000) — SEORANG karyawan jadi lead tanpa
--    menaikkan semua yang sejabatan dengannya. `role_mappings` berkunci
--    (divisi,jabatan), jadi tanpa mekanisme ini "jadikan X lead" berarti
--    "jadikan setiap X-sejabatan lead" — perluasan izin yang tidak diminta dan
--    tidak terlihat.
--
--    🔴 FIXTURE-NYA DISISIPKAN DI SINI, TIDAK DIWARISI DARI SEED. Versi pertama
--    check ini mencari rekan sejabatan di seed dan membungkus assertion-nya
--    dalam `IF peer IS NOT NULL` — seed tidak punya dua karyawan sejabatan,
--    jadi assertion terpentingnya DI-SKIP dan mutasi "lead kolektif" LOLOS.
--    Hijau karena hampa. Sekarang kedua karyawan dibuat eksplisit, sehingga
--    check ini tidak bisa lolos tanpa menguji apa pun.
DO $$
DECLARE lvl text;
BEGIN
  INSERT INTO public.role_mappings (divisi, jabatan, division, level, created_by)
  VALUES ('ZZ-DEPT', 'ZZ-JABATAN', 'Ads', 'staff', 'AUTH-CHECK');
  INSERT INTO public.employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
    ('ZZ-LEAD-A', 'auth check a', 'zz.a@example.test', 'ZZ-DEPT', 'ZZ-JABATAN', true, 'AUTH-CHECK'),
    ('ZZ-LEAD-B', 'auth check b', 'zz.b@example.test', 'ZZ-DEPT', 'ZZ-JABATAN', true, 'AUTH-CHECK');

  ASSERT public.employee_claims('ZZ-LEAD-A') ->> 'level' = 'staff', 'fixture A harus staff dulu';
  ASSERT public.employee_claims('ZZ-LEAD-B') ->> 'level' = 'staff', 'fixture B harus staff dulu';

  INSERT INTO public.employee_layered_roles (employee_id, role, created_by)
  VALUES ('ZZ-LEAD-A', 'lead', 'AUTH-CHECK');

  lvl := public.employee_claims('ZZ-LEAD-A') ->> 'level';
  ASSERT lvl = 'lead', format('layered lead harus MENANG atas role_mappings.level (dapat %s)', lvl);

  -- INTI CHECK INI. Kalau seseorang menurunkan level kembali ke role_mappings
  -- atau meresolusinya lewat (divisi,jabatan), B ikut jadi lead dan
  -- kepemimpinan berubah jadi kolektif tanpa ada yang memintanya.
  lvl := public.employee_claims('ZZ-LEAD-B') ->> 'level';
  ASSERT lvl = 'staff',
    format('rekan SEJABATAN tidak boleh ikut jadi lead (dapat %s)', lvl);

  -- division tidak boleh ikut bergeser: layered lead hanya menyentuh level.
  ASSERT public.employee_claims('ZZ-LEAD-A') ->> 'division' = 'Ads',
    'layered lead tidak boleh menggeser division';

  -- Bisa dicabut, bukan sekali jalan.
  UPDATE public.employee_layered_roles SET enabled = false
   WHERE employee_id = 'ZZ-LEAD-A' AND role = 'lead';
  ASSERT public.employee_claims('ZZ-LEAD-A') ->> 'level' = 'staff',
    'layered lead enabled=false harus jatuh kembali ke role_mappings.level';

  DELETE FROM public.employee_layered_roles WHERE employee_id IN ('ZZ-LEAD-A','ZZ-LEAD-B');
  DELETE FROM public.employees            WHERE employee_id IN ('ZZ-LEAD-A','ZZ-LEAD-B');
  DELETE FROM public.role_mappings        WHERE divisi = 'ZZ-DEPT' AND jabatan = 'ZZ-JABATAN';
END $$;

-- 4. Layered `sales_admin` (migrasi 20261230010000, DECISIONS 2026-11-24):
--    per-ORANG, rekan sejabatan TIDAK ikut, level/division tidak bergeser, dan
--    kunci `sales_admin` SELALU ada (false) supaya hook menimpa nilai basi.
DO $$
DECLARE c jsonb;
BEGIN
  INSERT INTO public.role_mappings (divisi, jabatan, division, level, created_by)
  VALUES ('ZZ-SDEPT', 'ZZ-SJAB', 'Sales', 'staff', 'AUTH-CHECK');
  INSERT INTO public.employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
    ('ZZ-SA-A', 'auth check sa a', 'zz.saa@example.test', 'ZZ-SDEPT', 'ZZ-SJAB', true, 'AUTH-CHECK'),
    ('ZZ-SA-B', 'auth check sa b', 'zz.sab@example.test', 'ZZ-SDEPT', 'ZZ-SJAB', true, 'AUTH-CHECK');

  ASSERT (public.employee_claims('ZZ-SA-A') -> 'sales_admin') = 'false'::jsonb,
    'sales_admin harus dikeluarkan sebagai false bagi yang tidak memegangnya';

  INSERT INTO public.employee_layered_roles (employee_id, role, created_by)
  VALUES ('ZZ-SA-A', 'sales_admin', 'AUTH-CHECK');

  c := public.employee_claims('ZZ-SA-A');
  ASSERT (c ->> 'sales_admin')::boolean = true, 'layered sales_admin harus muncul di klaim';
  ASSERT c ->> 'level' = 'staff' AND c ->> 'division' = 'Sales'
     AND (c ->> 'od')::boolean = false AND (c ->> 'director')::boolean = false,
    format('sales_admin tidak boleh menggeser level/division/od/director (dapat %s)', c);
  ASSERT (public.employee_claims('ZZ-SA-B') ->> 'sales_admin')::boolean = false,
    'rekan SEJABATAN tidak boleh ikut menjadi sales_admin';

  UPDATE public.employee_layered_roles SET enabled = false
   WHERE employee_id = 'ZZ-SA-A' AND role = 'sales_admin';
  ASSERT (public.employee_claims('ZZ-SA-A') ->> 'sales_admin')::boolean = false,
    'sales_admin enabled=false harus mencabut klaimnya';

  DELETE FROM public.employee_layered_roles WHERE employee_id IN ('ZZ-SA-A','ZZ-SA-B');
  DELETE FROM public.employees            WHERE employee_id IN ('ZZ-SA-A','ZZ-SA-B');
  DELETE FROM public.role_mappings        WHERE divisi = 'ZZ-SDEPT' AND jabatan = 'ZZ-SJAB';
END $$;

\echo 'auth_claims_checks: PASS'

-- 5. Level `spv` (migrasi 20261231180000, keputusan 2026-12-15): prioritas
--    resolver = layered spv > layered lead > role_mappings.level. Baris layered
--    `enabled=false` diabaikan (pola Niken 2504240539). Division tidak bergeser.
DO $$
DECLARE lvl text;
BEGIN
  INSERT INTO public.role_mappings (divisi, jabatan, division, level, created_by)
  VALUES ('ZZ-VDEPT', 'ZZ-VJAB', 'Account', 'staff', 'AUTH-CHECK');
  INSERT INTO public.employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
    ('ZZ-SPV-A', 'auth check spv a', 'zz.spva@example.test', 'ZZ-VDEPT', 'ZZ-VJAB', true, 'AUTH-CHECK'),
    ('ZZ-SPV-B', 'auth check spv b', 'zz.spvb@example.test', 'ZZ-VDEPT', 'ZZ-VJAB', true, 'AUTH-CHECK');

  INSERT INTO public.employee_layered_roles (employee_id, role, created_by)
  VALUES ('ZZ-SPV-A', 'lead', 'AUTH-CHECK');
  ASSERT public.employee_claims('ZZ-SPV-A') ->> 'level' = 'lead', 'layered lead saja ⇒ lead';

  INSERT INTO public.employee_layered_roles (employee_id, role, created_by)
  VALUES ('ZZ-SPV-A', 'spv', 'AUTH-CHECK');
  lvl := public.employee_claims('ZZ-SPV-A') ->> 'level';
  ASSERT lvl = 'spv', format('layered spv harus MENANG atas layered lead (dapat %s)', lvl);
  ASSERT public.employee_claims('ZZ-SPV-A') ->> 'division' = 'Account',
    'layered spv tidak boleh menggeser division';
  ASSERT public.employee_claims('ZZ-SPV-B') ->> 'level' = 'staff',
    'rekan SEJABATAN tidak boleh ikut jadi spv';

  UPDATE public.employee_layered_roles SET enabled = false
   WHERE employee_id = 'ZZ-SPV-A' AND role = 'spv';
  ASSERT public.employee_claims('ZZ-SPV-A') ->> 'level' = 'lead',
    'spv enabled=false harus jatuh ke layered lead';

  UPDATE public.employee_layered_roles SET enabled = false
   WHERE employee_id = 'ZZ-SPV-A' AND role = 'lead';
  ASSERT public.employee_claims('ZZ-SPV-A') ->> 'level' = 'staff',
    'spv+lead enabled=false harus jatuh ke role_mappings.level';

  -- spv saja (tanpa baris lead) juga cukup.
  INSERT INTO public.employee_layered_roles (employee_id, role, created_by)
  VALUES ('ZZ-SPV-B', 'spv', 'AUTH-CHECK');
  ASSERT public.employee_claims('ZZ-SPV-B') ->> 'level' = 'spv', 'layered spv saja ⇒ spv';

  DELETE FROM public.employee_layered_roles WHERE employee_id IN ('ZZ-SPV-A','ZZ-SPV-B');
  DELETE FROM public.employees            WHERE employee_id IN ('ZZ-SPV-A','ZZ-SPV-B');
  DELETE FROM public.role_mappings        WHERE divisi = 'ZZ-VDEPT' AND jabatan = 'ZZ-VJAB';
END $$;

-- 6. SPV multi-divisi (migrasi 20270101100000, keputusan 2026-12-16):
--    `spv_divisi_tambahan` hadir HANYA untuk level spv yang punya baris aktif;
--    klaim SPV satu divisi & staff byte-identik dengan sebelumnya.
DO $$
DECLARE c jsonb; before_a jsonb; before_b jsonb;
BEGIN
  INSERT INTO public.role_mappings (divisi, jabatan, division, level, created_by)
  VALUES ('ZZ-MDEPT', 'ZZ-MJAB', 'Account', 'staff', 'AUTH-CHECK');
  INSERT INTO public.employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
    ('ZZ-MD-A', 'auth check md a', 'zz.mda@example.test', 'ZZ-MDEPT', 'ZZ-MJAB', true, 'AUTH-CHECK'),
    ('ZZ-MD-B', 'auth check md b', 'zz.mdb@example.test', 'ZZ-MDEPT', 'ZZ-MJAB', true, 'AUTH-CHECK');
  INSERT INTO public.employee_layered_roles (employee_id, role, created_by)
  VALUES ('ZZ-MD-A', 'spv', 'AUTH-CHECK');
  before_a := public.employee_claims('ZZ-MD-A');
  before_b := public.employee_claims('ZZ-MD-B');
  ASSERT NOT before_a ? 'spv_divisi_tambahan', 'SPV satu divisi tidak boleh membawa kunci spv_divisi_tambahan';
  ASSERT before_a = jsonb_build_object('employee_id','ZZ-MD-A','division','Account','level','spv',
                                       'od',false,'director',false,'sales_admin',false),
    format('klaim SPV satu divisi berubah bentuk: %s', before_a);

  -- Dua divisi tambahan + satu nonaktif + satu = divisi utama (diabaikan).
  INSERT INTO public.spv_divisi_tambahan (employee_id, divisi, aktif, created_by) VALUES
    ('ZZ-MD-A', 'KOL',             true,  'AUTH-CHECK'),
    ('ZZ-MD-A', 'Store Operation', true,  'AUTH-CHECK'),
    ('ZZ-MD-A', 'Ads',             false, 'AUTH-CHECK'),
    ('ZZ-MD-A', 'Account',         true,  'AUTH-CHECK'),
    ('ZZ-MD-B', 'KOL',             true,  'AUTH-CHECK');
  c := public.employee_claims('ZZ-MD-A');
  ASSERT c -> 'spv_divisi_tambahan' = '["KOL", "Store Operation"]'::jsonb,
    format('spv_divisi_tambahan salah: %s', c -> 'spv_divisi_tambahan');
  ASSERT c - 'spv_divisi_tambahan' = before_a, 'kunci lain tidak boleh berubah karena divisi tambahan';
  ASSERT c ->> 'division' = 'Account', 'divisi utama tidak boleh bergeser';

  -- Staff dengan baris tambahan: diabaikan (klaim identik).
  ASSERT public.employee_claims('ZZ-MD-B') = before_b, 'staff dengan baris tambahan tidak boleh berubah klaimnya';

  -- spv dicabut → kunci hilang; baris nonaktif → kunci hilang.
  UPDATE public.employee_layered_roles SET enabled = false WHERE employee_id = 'ZZ-MD-A' AND role = 'spv';
  ASSERT NOT public.employee_claims('ZZ-MD-A') ? 'spv_divisi_tambahan', 'level bukan spv ⇒ tanpa divisi tambahan';
  UPDATE public.employee_layered_roles SET enabled = true WHERE employee_id = 'ZZ-MD-A' AND role = 'spv';
  UPDATE public.spv_divisi_tambahan SET aktif = false WHERE employee_id = 'ZZ-MD-A';
  ASSERT public.employee_claims('ZZ-MD-A') = before_a, 'semua baris nonaktif ⇒ klaim kembali identik';

  DELETE FROM public.spv_divisi_tambahan    WHERE employee_id IN ('ZZ-MD-A','ZZ-MD-B');
  DELETE FROM public.employee_layered_roles WHERE employee_id IN ('ZZ-MD-A','ZZ-MD-B');
  DELETE FROM public.employees            WHERE employee_id IN ('ZZ-MD-A','ZZ-MD-B');
  DELETE FROM public.role_mappings        WHERE divisi = 'ZZ-MDEPT' AND jabatan = 'ZZ-MJAB';
END $$;
