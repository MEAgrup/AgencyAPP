-- Fase-1 DB invariant check: Row Level Security (plain psql; run with -v ON_ERROR_STOP=1).
--
-- Verifies that the RLS policies in 20260723064438_rls_baseline.sql enforce the
-- SAME predicate as packages/core/src/permission.ts (the two implementations must
-- never diverge — Tech Appendix §B.4/§D). Exercised by switching to the real
-- `authenticated` Postgres role and injecting JWT claims via the GUC that the
-- portable `auth.jwt()` shim reads (`request.jwt.claims`), so the policies run
-- exactly as they will under Supabase Auth.
--
-- Runs in a transaction and ROLLBACKs — leaves no rows behind. Seed-independent
-- (inserts its own fixture with a unique id, isolated by `WHERE id = ...`).
--
-- See ident_checks.sql for why these are plain-SQL (not pgTAP) at this stage.

BEGIN;

-- Fixture inserted as the owning superuser (RLS does not apply here): one demo
-- task owned by EMP-RLS-OWNER in division 'Sales'.
INSERT INTO demo_tasks (id, title, division, status, created_at, created_by)
VALUES ('RLS-TEST-0001', 'rls fixture', 'Sales', 'To Do', now(), 'EMP-RLS-OWNER');

-- Drop to the RLS-bearing role for the remainder of the transaction.
SET LOCAL ROLE authenticated;

-- Helper: assert how many fixture rows are visible under a given claim set.
-- (Inline DO blocks run as `authenticated` → RLS applies; auth.jwt() reads the
--  claims GUC set immediately before each.)

-- 1. Owner staff sees own row.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-OWNER","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_tasks WHERE id='RLS-TEST-0001') <> 1
  THEN RAISE EXCEPTION 'RLS demo_tasks: owner staff must see own row'; END IF;
END $$;

-- 2. A different staff (not owner, different division) sees nothing.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-OTHER","division":"Ops","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_tasks WHERE id='RLS-TEST-0001') <> 0
  THEN RAISE EXCEPTION 'RLS demo_tasks: unrelated staff must see nothing'; END IF;
END $$;

-- 3. Lead of the row's division sees it (division-wide read).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-LEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_tasks WHERE id='RLS-TEST-0001') <> 1
  THEN RAISE EXCEPTION 'RLS demo_tasks: same-division lead must see the row'; END IF;
END $$;

-- 4. Lead of a DIFFERENT division does not.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-LEAD2","division":"Ops","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_tasks WHERE id='RLS-TEST-0001') <> 0
  THEN RAISE EXCEPTION 'RLS demo_tasks: other-division lead must NOT see the row'; END IF;
END $$;

-- 5. Director reads everything (layered full-access).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_tasks WHERE id='RLS-TEST-0001') <> 1
  THEN RAISE EXCEPTION 'RLS demo_tasks: director must read all'; END IF;
END $$;

-- 6. OD reads everything (read-only-everywhere).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-OD","od":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_tasks WHERE id='RLS-TEST-0001') <> 1
  THEN RAISE EXCEPTION 'RLS demo_tasks: OD must read all'; END IF;
END $$;

-- 7. No/empty claims → default deny.
SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_tasks WHERE id='RLS-TEST-0001') <> 0
  THEN RAISE EXCEPTION 'RLS demo_tasks: empty claims must see nothing'; END IF;
END $$;

-- 8. Master Service List is a shared catalogue — any authenticated user reads it
--    (policy USING (true)); assert the policy path is reachable without error.
DO $$ BEGIN
  PERFORM count(*) FROM master_services;
END $$;

-- 9. Internal tables are locked to `authenticated` entirely (no grant, no policy):
--    even a director claim cannot read sessions / employee_credentials.
--
--    `pdt_benchmark`/`pdt_usulan_katalog` (PDT G1-01, 20261011010000) masuk
--    daftar ini — RLS variant A (nol GRANT SELECT sama sekali, bukan cuma nol
--    policy): kalibrasi skor dan katalog aksi dibaca/ditulis HANYA lewat
--    service-role, gerbang Director ada di domain (`pdt.canKelolaBenchmark`),
--    persis preseden `adsscanner_benchmark`/`px_eligibility_policy` yang juga
--    tidak diberi `GRANT SELECT TO authenticated` sama sekali.
--
--    `page_views` (Adopsi Sistem, 20261003010000) masuk daftar ini dan alasannya
--    BUKAN kerahasiaan skema: barisnya adalah jejak pemakaian PER-ORANG. Tabel
--    yang terbuka untuk `authenticated` berarti setiap karyawan bisa membaca jam
--    pemakaian rekannya lewat PostgREST, dan pemilik justru menyatakan angka ini
--    "indikator adaptasi tim, BUKAN komponen reward". Director pun ditolak DI
--    SINI — ia membacanya lewat `adopsi.adopsiReport`, yang menegakkan
--    `canViewAdopsi` lebih dulu.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","director":true}}', true);
DO $$
DECLARE t text; denied boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY['sessions','employee_credentials','id_sequences','sm_edges','role_mappings','strategi_share_token','strategi_share_access_log','page_views','pdt_benchmark','pdt_usulan_katalog','px_sku_volume','px_coverage_push'] LOOP
    denied := false;
    BEGIN
      EXECUTE format('SELECT 1 FROM public.%I LIMIT 1', t);
    EXCEPTION WHEN insufficient_privilege THEN denied := true;
    END;
    IF NOT denied THEN
      RAISE EXCEPTION 'internal table % must be denied to authenticated', t;
    END IF;
  END LOOP;
END $$;

-- 9b. …and yet the transition engine must still be INTROSPECTABLE by a logged-in
--     caller. QA live 2026-08-03: `sales.getAttempt` (the attempt-detail page)
--     read `sm_edges` directly under `readAsActor`, hit 42501 from check 9's very
--     invariant, and the page rendered a bare "internal server error" (an
--     unmapped Postgres error → 500). The fix keeps the TABLE denied above and
--     exposes only the ANSWER through `private.sm_allowed_transitions`
--     (SECURITY DEFINER, migration 20260803123327). Both halves are asserted
--     here: the call must succeed AND return the real edges, because a function
--     that silently returned {} would render an action-less page instead of an
--     error — the harder failure to notice.
DO $$
DECLARE moves text[];
BEGIN
  moves := private.sm_allowed_transitions('prospect_attempt', 'New Lead');
  IF NOT ('Contacted' = ANY (moves)) THEN
    RAISE EXCEPTION 'sm_allowed_transitions must reach Contacted from New Lead as authenticated (got %)', moves;
  END IF;
  -- Unknown machine / terminal state → EMPTY array, never NULL: the client
  -- iterates the result to decide which buttons exist at all.
  IF private.sm_allowed_transitions('mesin_yang_tidak_ada', 'Apapun') <> '{}'::text[] THEN
    RAISE EXCEPTION 'sm_allowed_transitions must return {} for an unknown machine';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 10-13. O37 — `leads` read scope. These are the cases the API read path got
--        wrong before O37: it queried as the service role, so RLS never ran and
--        ANY authenticated caller could read every lead. `readAsActor`
--        (apps/api/src/lib/db.ts) now reproduces exactly the role switch + claim
--        injection used here, so these assertions cover the real request path.
-- ---------------------------------------------------------------------------
RESET ROLE;

-- Fixture (as superuser): a Marketing-origin lead created by EMP-RLS-MKT1 whose
-- origin campaign is owned by a DIFFERENT marketing staffer, EMP-RLS-MKT2.
INSERT INTO campaigns (id, name, channel, start_date, owner_employee_id, status, created_by)
VALUES ('CMP-RLS-0001', 'rls fixture campaign', 'TikTok Ads', current_date, 'EMP-RLS-MKT2', 'Active', 'EMP-RLS-MKT2');
INSERT INTO leads (id, lead_name, phone_number, phone_norm, source, origin_division,
                   origin_campaign_id, record_status, created_by)
VALUES ('LEAD-RLS-0001', 'rls fixture lead', '0811000111', '62811000111', 'Leads - Iklan',
        'Marketing', 'CMP-RLS-0001', 'active', 'EMP-RLS-MKT1');
INSERT INTO prospect_attempts (id, lead_id, owner_employee_id, status, created_by)
VALUES ('PRSP-RLS-0001', 'LEAD-RLS-0001', 'EMP-RLS-SLS1', 'New Lead', 'EMP-RLS-SLS1');

SET LOCAL ROLE authenticated;

-- 10. An unrelated staff member (different division, no attempt, not creator)
--     must NOT see the lead. This is the core O37 leak.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-NOBODY","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM leads WHERE id='LEAD-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS leads: unrelated staff must not see the lead (O37)'; END IF;
END $$;

-- 11. A Sales staffer who does NOT hold an attempt sees nothing either — being
--     in Sales is not by itself a licence to read every lead.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS9","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM leads WHERE id='LEAD-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS leads: sales staff without an attempt must not see the lead'; END IF;
END $$;

-- 12. The Sales staffer holding the attempt DOES see it (co-pursuit, M1-OA-1).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS1","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM leads WHERE id='LEAD-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS leads: attempt holder must see the lead'; END IF;
END $$;

-- 13. Marketing staff who own the ORIGIN CAMPAIGN see the lead even though they
--     did not create it — the arm added by 20260729031525 for parity with Go
--     `canReadLead`. Without that migration this check fails.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-MKT2","division":"Marketing","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM leads WHERE id='LEAD-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS leads: own-campaign origin must be readable (Go canReadLead parity)'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 13b. Picker campaign intake (M1 §9.3 Origin Campaign, migrasi 20260805022245).
--      Sales HARUS bisa memilih campaign asal lead, padahal ia tidak memiliki
--      campaign apa pun — sedangkan `campaigns_select` sengaja hanya membuka
--      baris milik/ciptaan aktor. Kedua sisinya ditegakkan di sini: TABEL-nya
--      tetap tertutup untuk Sales, TAPI `private.campaign_selectable()` menjawab.
--      Kalau assertion pertama merah, row-scope M3 §5 sudah dilebarkan diam-diam;
--      kalau yang kedua merah, dropdown registrasi lead tampil KOSONG di produksi
--      dan field campaign kembali dilewati — persis bug yang diperbaiki.
-- ---------------------------------------------------------------------------

-- Fixture tambahan (superuser): campaign Closed dan Draft. Keduanya WAJIB ikut
-- ditawarkan (arahan pemilik 2026-08-04): campaign yang tidak ada di dropdown
-- tidak bisa diatribusikan sama sekali, jadi performanya permanen nol — dan nol
-- itu tak bisa dibedakan dari campaign yang benar-benar gagal.
INSERT INTO campaigns (id, name, channel, start_date, owner_employee_id, status, created_by)
VALUES ('CMP-RLS-0002', 'rls fixture closed campaign', 'IG', current_date, 'EMP-RLS-MKT2', 'Closed', 'EMP-RLS-MKT2'),
       ('CMP-RLS-0003', 'rls fixture draft campaign', 'IG', current_date, 'EMP-RLS-MKT2', 'Draft', 'EMP-RLS-MKT2');

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS9","division":"Sales","level":"staff"}}', true);
DO $$
DECLARE ids text[]; funnel record;
BEGIN
  IF (SELECT count(*) FROM campaigns WHERE id LIKE 'CMP-RLS-%') <> 0 THEN
    RAISE EXCEPTION 'RLS campaigns: Sales staff must NOT read the campaigns table (M3 §5 owner scope)';
  END IF;
  SELECT coalesce(array_agg(id), '{}'::text[]) INTO ids
    FROM private.campaign_selectable() WHERE id LIKE 'CMP-RLS-%';
  IF NOT ('CMP-RLS-0001' = ANY (ids)          -- Active
      AND 'CMP-RLS-0002' = ANY (ids)          -- Closed
      AND 'CMP-RLS-0003' = ANY (ids)) THEN    -- Draft
    RAISE EXCEPTION 'campaign_selectable: EVERY status must be pickable by Sales (got %)', ids;
  END IF;

  -- …dan funnel turunannya ikut terbaca. Fixture LEAD-RLS-0001 ber-Origin
  -- CMP-RLS-0001 dan attempt-nya belum pernah mencapai Qualified, jadi angkanya
  -- 1 lead masuk / 0 lead asli / 0 not qualified. Nol di ketiganya akan lolos
  -- assertion yang cuma memeriksa "ada barisnya" — makanya dicek nilainya.
  SELECT lead_by_dashboard, lead_real_by_sales, lead_not_qualified INTO funnel
    FROM private.campaign_selectable() WHERE id = 'CMP-RLS-0001';
  IF funnel.lead_by_dashboard <> 1 OR funnel.lead_real_by_sales <> 0 OR funnel.lead_not_qualified <> 0 THEN
    RAISE EXCEPTION 'campaign_selectable: funnel must read 1/0/0 for the fixture (got %/%/%)',
      funnel.lead_by_dashboard, funnel.lead_real_by_sales, funnel.lead_not_qualified;
  END IF;
END $$;

-- Kontrol negatif: belum login tidak punya urusan dengan daftar campaign.
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    PERFORM * FROM private.campaign_selectable();
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'campaign_selectable: EXECUTE must be denied to anon';
  END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 14-17. O41 — M5 verification-queue read scope. The baseline policies gave
--        Finance read access only through `jwt_is_lead() AND jwt_division() =
--        'Finance'`, i.e. LEAD ONLY, while Go `trxVisibility` grants Finance
--        "(staff/lead) -> all (they own the queue)" and `canVerifyPayment`
--        (M5 §8.1) lets Finance STAFF set Payment Status. Under the lead-only
--        policy, porting the read path to `readAsActor` hands Finance staff an
--        EMPTY queue with no error — and a Finance staffer could verify a
--        payment they cannot read (writes go through SECURITY DEFINER RPCs).
--        20260729032805 restores parity; without it, check 15 fails.
-- ---------------------------------------------------------------------------

-- Fixture (as superuser): one client + a transaction awaiting verification,
-- created by Sales, on a client no Finance actor owns.
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline,
                     target_gmv, sales_pic_id, commission_payment_pic_id, created_by)
VALUES ('CLI-RLS-0001', 'rls fixture pic', 'Toko RLS', 'Jakarta', 'https://shopee/rls', 'Fashion',
        1000000, 2000000, 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-RLS-SLS1');
INSERT INTO transactions (id, client_id, payment_intent_scheme, total_agreed_value, payment_status, created_by)
VALUES ('TRX-RLS-0001', 'CLI-RLS-0001', 'Termin', 9000000, '[Menunggu Verifikasi]', 'EMP-RLS-SLS1');

SET LOCAL ROLE authenticated;

-- 14. A foreign-division staffer must not see the transaction at all.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-NOBODY","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE id='TRX-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS transactions: foreign division must not see the transaction'; END IF;
END $$;

-- 15. Finance STAFF sees it — they are the verification queue's primary user
--     (Go trxVisibility: Finance staff/lead -> all). Fails without …0010.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-FIN1","division":"Finance","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE id='TRX-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS transactions: Finance STAFF must see the queue (Go trxVisibility parity, O41)'; END IF;
END $$;

-- 16. Finance lead keeps its access (the arm that already existed).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-FINLEAD","division":"Finance","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE id='TRX-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS transactions: Finance lead must see the queue'; END IF;
END $$;

-- 17. Widening Finance must not widen anyone else: an Account staffer who is not
--     the assigned AM of this client still sees nothing.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-AM9","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE id='TRX-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS transactions: non-owning Account staff must not see the transaction'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 17b-17e. M5-OA-7 (keputusan pemilik 2026-08-04) — pengajuan perubahan
--          transaksi. Antrian ACC ini memuat rencana uang (skema + jadwal
--          pengganti) sebuah deal, jadi lingkupnya sengaja SAMA SEMPITNYA dengan
--          jalur baca M5: Finance (worklist-nya), pihak yang terlibat, dan
--          Director/OD. Sales & Account TIDAK dapat arm — mereka membaca Payment
--          Status, bukan proses persetujuan internal Finance.
-- ---------------------------------------------------------------------------
INSERT INTO transaction_change_requests
  (id, transaction_id, from_scheme, to_scheme, schedule_json, amount_outstanding,
   reason, status, requested_by, created_by)
VALUES
  ('TCR-RLS-0001', 'TRX-RLS-0001', '[Bayar Penuh (Lunas)]', '[Termin]',
   '[{"amount":"9000000","due_date":"2026-09-01"}]'::jsonb, 9000000,
   'klien pindah metode bayar', 'pending', 'EMP-RLS-FINLEAD', 'EMP-RLS-FINLEAD');

SET LOCAL ROLE authenticated;

-- 17b. Finance melihat antrian ACC-nya (staff sekalipun — halaman transaksi M5
--      menampilkan panel ini, dan nol di sini berarti panelnya kosong senyap).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-FIN1","division":"Finance","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transaction_change_requests WHERE id='TCR-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS transaction_change_requests: Finance must see the ACC queue (M5-OA-7)'; END IF;
END $$;

-- 17c. Director membaca semuanya — dialah yang harus memutuskan. Kalau check ini
--      merah, tombol ACC-nya tidak pernah punya baris untuk ditindak.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","division":"Management","level":"staff","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transaction_change_requests WHERE id='TCR-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS transaction_change_requests: Director must see every filing (M5-OA-7)'; END IF;
END $$;

-- 17d. Sales — termasuk PIC klien-nya sendiri — TIDAK melihat antrian ini.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS1","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transaction_change_requests WHERE id='TCR-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS transaction_change_requests: Sales PIC must NOT see the Finance approval queue (M5-OA-7)'; END IF;
END $$;

-- 17e. Fail-closed: klaim kosong membaca NOL.
SELECT set_config('request.jwt.claims', '{"app_metadata":{}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transaction_change_requests WHERE id='TCR-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS transaction_change_requests: empty claims must read NOTHING'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 18-23. O46 — arm "Lead/SPV = division-wide" (PRD Role Matrix §6), ditambahkan
--        20260730091540. Dua policy sebelumnya lebih SEMPIT dari Go DAN dari PRD:
--        `transactions_select` tak punya arm Sales-Lead (Go `trxVisibility` memberi
--        Sales Lead seluruh transaksi klien sales-nya), dan `audit_log_select`
--        tak punya arm lead sama sekali sehingga seorang lead tidak bisa membaca
--        jejak audit divisinya sendiri.
--
--        Berbeda dari check 1-17, blok ini butuh baris `employees` NYATA: kedua
--        helper baru (`private.jwt_same_division`,
--        `private.jwt_division_owns_client`) me-resolve divisi karyawan LAIN, dan
--        divisi itu tidak ada di JWT si pembaca. Tanpa fixture ini kedua arm akan
--        selalu false — hijau karena hampa, bukan karena benar.
-- ---------------------------------------------------------------------------

-- Fixture (superuser): karyawan riil untuk resolusi divisi.
--
-- 🔴 BENTUKNYA PENTING, DAN PERNAH SALAH. `employees.divisi` menyimpan
-- **departemen HRIS** (`SALES`, huruf besar), BUKAN divisi CDPS (`Sales`).
-- Jembatannya `role_mappings`, dan fungsi kanonik yang menyeberanginya adalah
-- `public.employee_claims()` — fungsi yang sama yang mengisi klaim JWT.
--
-- Versi pertama fixture ini memakai `divisi='Sales'` (bentuk CDPS). Itu
-- meng-encode asumsi penulisnya, mencocokkan `jwt_division()` secara KEBETULAN,
-- dan membuat keenam check 18-23 hijau **sementara arm-nya mati di produksi**.
-- Probe terhadap live yang menemukannya, bukan test ini. Pelajaran yang harus
-- dibawa: fixture yang meng-encode asumsi penulis tentang bentuk data produksi
-- BUKAN bukti — kalau predikatnya bergantung pada bentuk data riil, fixture-nya
-- wajib memakai bentuk riil itu.
--
-- EMP-RLS-SLS1 adalah sales_pic klien CLI-RLS-0001 yang dibuat blok 14-17.
INSERT INTO employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
  ('EMP-RLS-SLS1',    'rls sales staff',   'rls.sls1@example.test',    'SALES',    'SALES JASA',       true, 'SYSTEM'),
  ('EMP-RLS-SLSLEAD', 'rls sales lead',    'rls.slslead@example.test', 'SALES',    'HEAD OF SALES RLS', true, 'SYSTEM'),
  ('EMP-RLS-CRELEAD', 'rls creative lead', 'rls.crelead@example.test', 'CREATIVE', 'LEAD CREATIVE RLS', true, 'SYSTEM');

-- Jembatan HRIS -> CDPS. Tanpa baris ini `employee_claims()` mengembalikan
-- division '' dan seluruh check 18-23 gagal — yaitu tepat perilaku yang benar,
-- karena karyawan tanpa role mapping memang tidak punya divisi CDPS.
INSERT INTO role_mappings (divisi, jabatan, division, level, created_by) VALUES
  ('SALES',    'SALES JASA',        'Sales',    'staff', 'SYSTEM'),
  ('SALES',    'HEAD OF SALES RLS', 'Sales',    'lead',  'SYSTEM'),
  ('CREATIVE', 'LEAD CREATIVE RLS', 'Creative', 'lead',  'SYSTEM');

-- Jejak audit milik EMP-RLS-SLS1 (divisi Sales) — objek uji arm audit.
INSERT INTO audit_log (entity_type, entity_id, actor_employee_id, action, created_by)
VALUES ('transaction', 'TRX-RLS-0001', 'EMP-RLS-SLS1', 'transition:->[Menunggu Verifikasi]', 'EMP-RLS-SLS1');

SET LOCAL ROLE authenticated;

-- 18. O46 (a) — Sales LEAD melihat transaksi klien yang PIC-nya sedivisi
--     dengannya, walau ia sendiri bukan PIC mana pun. GAGAL tanpa …073000.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE id='TRX-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS transactions: Sales LEAD must see division transactions (O46 a, PRD Role Matrix)'; END IF;
END $$;

-- 19. Arm lead TIDAK boleh melebar ke divisi lain: lead Creative tetap nol.
--     Ini yang membedakan "division-wide" dari "lead-wide".
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRELEAD","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE id='TRX-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS transactions: foreign-division lead must NOT see the transaction (O46 a)'; END IF;
END $$;

-- 20. Arm lead TIDAK boleh melebar ke staff sedivisi yang bukan PIC. Kalau check
--     ini merah, `jwt_is_lead()` hilang dari arm dan seluruh divisi ikut terbuka.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS9","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE id='TRX-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS transactions: same-division STAFF who is not PIC must NOT see it (O46 a guard)'; END IF;
END $$;

-- 21. O46 (b) — Sales LEAD membaca entri audit yang ditulis anggota divisinya.
--     GAGAL tanpa …073000.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM audit_log WHERE entity_id='TRX-RLS-0001' AND actor_employee_id='EMP-RLS-SLS1') <> 1
  THEN RAISE EXCEPTION 'RLS audit_log: Sales LEAD must read division audit trail (O46 b, PRD Role Matrix)'; END IF;
END $$;

-- 22. Arm audit TIDAK boleh melebar lintas divisi: lead Creative tetap nol.
--     Tabel audit adalah yang paling mahal kalau melebar, jadi ia diuji dua arah.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRELEAD","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM audit_log WHERE entity_id='TRX-RLS-0001' AND actor_employee_id='EMP-RLS-SLS1') <> 0
  THEN RAISE EXCEPTION 'RLS audit_log: foreign-division lead must NOT read the trail (O46 b)'; END IF;
END $$;

-- 23. Batas yang DINYATAKAN (bukan cacat): staff sedivisi tetap TIDAK membaca
--     entri audit orang lain — "Staff = own data only" (PRD §6). Panel riwayat
--     Asset Creative karenanya tetap parsial bagi staff, dan itu perilaku PRD.
--     Kalau check ini merah, seseorang memperluas audit ke seluruh divisi tanpa
--     entri DECISIONS.md.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS9","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM audit_log WHERE entity_id='TRX-RLS-0001' AND actor_employee_id='EMP-RLS-SLS1') <> 0
  THEN RAISE EXCEPTION 'RLS audit_log: same-division STAFF must NOT read other actors entries (PRD staff=own-only)'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 24-32. O48 GRUP C + D — arm "Lead/SPV = division-wide" untuk 6 policy,
--        ditambahkan 20260730160000. Keputusan pemilik 2026-07-30; analisis di
--        `docs/handoff/O48_ANALISIS_KEPUTUSAN.md`.
--
--        Fixture di bawah memakai bentuk HRIS (`divisi='CREATIVE'`) + baris
--        `role_mappings` penjembatan, bukan bentuk CDPS — aturan yang lahir dari
--        O46: fixture yang meng-encode asumsi penulis tentang bentuk data
--        produksi BUKAN bukti.
-- ---------------------------------------------------------------------------

-- Fixture (superuser). Rantai: client (blok 14) -> service -> brief -> asset.
INSERT INTO employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
  ('EMP-RLS-CRE1', 'rls creative staff', 'rls.cre1@example.test', 'CREATIVE', 'VIDEOGRAPHER RLS', true, 'SYSTEM');
INSERT INTO role_mappings (divisi, jabatan, division, level, created_by) VALUES
  ('CREATIVE', 'VIDEOGRAPHER RLS', 'Creative', 'staff', 'SYSTEM');

INSERT INTO services (id, client_id, master_service_id, master_version_no, name, standard_price,
                      commission_rule, status, created_by)
VALUES ('SVC-RLS-0001', 'CLI-RLS-0001', 'MSV-RLS-0001', 1, 'rls service', 9000000,
        '10% of standard price', 'Ongoing', 'EMP-RLS-SLS1');

-- Brief milik divisi CREATIVE. `assigned_division` inilah yang diresolusi helper.
INSERT INTO briefs (id, service_id, title, status, assigned_division, created_by)
VALUES ('BRF-RLS-0001', 'SVC-RLS-0001', 'rls brief', '[Draft]', 'Creative', 'EMP-RLS-CRE1');

-- Asset: PIC dan pembuatnya STAF, BUKAN lead. Ini disengaja — check 25 bertumpu
-- pada kenyataan bahwa lead Creative TIDAK bisa melihat baris `assets` ini.
INSERT INTO assets (id, brief_id, asset_type, sequence_no, assigned_pic, status, created_by)
VALUES ('AST-RLS-0001', 'BRF-RLS-0001', 'Video', 1, 'EMP-RLS-CRE1', '[To Do]', 'EMP-RLS-CRE1');

INSERT INTO demo_tasks (id, title, division, status, created_at, created_by)
VALUES ('DTK-RLS-C001', 'rls creative task', 'Creative', 'To Do', now(), 'EMP-RLS-CRE1');

-- Tiga block request, semuanya diajukan STAF (bukan lead, bukan resolver).
INSERT INTO brief_block_requests (id, brief_id, reason, requested_by, created_by)
VALUES ('BBR-RLS-0001', 'BRF-RLS-0001', 'rls reason', 'EMP-RLS-CRE1', 'EMP-RLS-CRE1');
INSERT INTO asset_block_requests (id, asset_id, reason, requested_by, created_by)
VALUES ('ABR-RLS-0001', 'AST-RLS-0001', 'rls reason', 'EMP-RLS-CRE1', 'EMP-RLS-CRE1');
INSERT INTO demo_task_block_requests (id, task_id, reason, requested_by, created_by)
VALUES ('DBR-RLS-0001', 'DTK-RLS-C001', 'rls reason', 'EMP-RLS-CRE1', 'EMP-RLS-CRE1');

-- Grup D: snapshot performa milik anggota divisi SALES + dua baris config.
INSERT INTO performance_snapshots (id, staff_id, role_type, period_start, period_end,
                                   profile_score, final_score, components_json, computed_by)
VALUES ('PRF-RLS-0001', 'EMP-RLS-SLS1', 'AM', DATE '2026-07-01', DATE '2026-07-31',
        86.4, 88.4, '{}'::jsonb, 'SYSTEM');
INSERT INTO perf_kpi_weights (role_type, component, weight, updated_by)
VALUES ('RLSROLE', 'rls_component', 100, 'SYSTEM');
INSERT INTO perf_period_targets (role_type, component, period_start, target_value, updated_by)
VALUES ('RLSROLE', 'rls_component', DATE '2026-07-01', 42, 'SYSTEM');

SET LOCAL ROLE authenticated;

-- 24. Grup C — lead Creative melihat block request BRIEF divisinya, walau ia
--     bukan requester/resolver/pembuat. Nol tanpa 20260730160000.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRELEAD","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM brief_block_requests WHERE id='BBR-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS brief_block_requests: Creative LEAD must see own-division queue (O48 Grup C)'; END IF;
END $$;

-- 25. Lead Creative melihat block request ASSET divisinya.
--
--     ⚠️ CHECK INI DULU PUNYA DAYA BEDA YANG SEKARANG HILANG, dan itu ditulis
--     di sini alih-alih didiamkan. Sampai `20260807160000` (O48 Grup B) premisnya
--     adalah "lead Creative TIDAK bisa melihat baris `assets`", sehingga check
--     ini membuktikan `private.jwt_division_owns_asset` WAJIB SECURITY DEFINER:
--     kalau seseorang menggantinya dengan `EXISTS (SELECT 1 FROM assets …)`
--     inline, subquery-nya ikut disaring RLS, hasilnya false, dan check ini
--     merah — tepat kelas cacat O46.
--
--     O48 Grup B memberi `assets_select` arm lead/divisi (dibutuhkan O52: tanpa
--     itu `GET /assets/{id}` tetap 404 untuk divisi eksekusinya sendiri), jadi
--     baris `assets`-nya kini TERLIHAT dan `EXISTS` inline pun akan lolos.
--     Konsekuensinya: penjaga anti-O46 untuk helper ini sekarang hidup di
--     definisi fungsinya + review, bukan di sini. Dicatat di DECISIONS 2026-08-07.
--     Yang MASIH dijaga check ini: arm Grup C-nya sendiri (queue divisi terlihat
--     oleh lead) — dan check 27/28 tetap menjaga ia tidak melebar.
DO $$ BEGIN
  IF (SELECT count(*) FROM assets WHERE id='AST-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS assets: Creative LEAD must see own-division asset (O48 Grup B, migrasi 20260807160000)'; END IF;
  IF (SELECT count(*) FROM asset_block_requests WHERE id='ABR-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS asset_block_requests: Creative LEAD must see own-division queue (O48 Grup C)'; END IF;
END $$;

-- 26. Grup C — block request DEMO TASK divisinya.
DO $$ BEGIN
  IF (SELECT count(*) FROM demo_task_block_requests WHERE id='DBR-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS demo_task_block_requests: Creative LEAD must see own-division queue (O48 Grup C)'; END IF;
END $$;

-- 27. Grup C — arm TIDAK melebar lintas divisi: lead Sales nol di ketiganya.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM brief_block_requests    WHERE id='BBR-RLS-0001') <> 0
  OR (SELECT count(*) FROM asset_block_requests    WHERE id='ABR-RLS-0001') <> 0
  OR (SELECT count(*) FROM demo_task_block_requests WHERE id='DBR-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS *_block_requests: foreign-division lead must see NOTHING (O48 Grup C)'; END IF;
END $$;

-- 28. Grup C — arm TIDAK melebar ke staff sedivisi. Kalau check ini merah,
--     `jwt_is_lead()` hilang dari arm dan seluruh divisi ikut terbuka.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE9","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM brief_block_requests WHERE id='BBR-RLS-0001') <> 0
  OR (SELECT count(*) FROM asset_block_requests WHERE id='ABR-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS *_block_requests: same-division STAFF must NOT see the queue (O48 Grup C guard)'; END IF;
END $$;

-- 29. Grup D — lead Sales melihat snapshot performa anggota divisinya (M14
--     Rule 7 "Leader/SPV: team"). Nol tanpa 20260730160000, dan itulah sebabnya
--     `teamRollup` merata-rata satu orang lalu menampilkannya sebagai rata-rata
--     TIM — angka salah yang terlihat benar.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM performance_snapshots WHERE id='PRF-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS performance_snapshots: Sales LEAD must see division member snapshot (O48 Grup D, M14 Rule 7)'; END IF;
END $$;

-- 30. Grup D — skor performa TIDAK bocor lintas divisi.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRELEAD","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM performance_snapshots WHERE id='PRF-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS performance_snapshots: foreign-division lead must NOT see the snapshot (O48 Grup D)'; END IF;
END $$;

-- 31. Grup D — STAF biasa membaca tabel config KPI. Ini menegakkan entri Decided
--     W3-M14-C1 ("BACA = semua aktor ber-scope") dan mencerminkan
--     `performance.canScope()`. Nol tanpa 20260730160000 — dan nol di sini
--     berarti halaman config tampil KOSONG bagi semua orang selain Director/OD.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE9","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM perf_kpi_weights   WHERE role_type='RLSROLE') <> 1
  OR (SELECT count(*) FROM perf_period_targets WHERE role_type='RLSROLE') <> 1
  THEN RAISE EXCEPTION 'RLS perf config: any scoped actor must READ weights/targets (O48 Grup D, Decided W3-M14-C1)'; END IF;
END $$;

-- 32. Grup D — pelebaran itu tetap FAIL-CLOSED: klaim kosong membaca NOL.
--     Kontrol negatif; kalau merah, `canScope` diterjemahkan jadi `true`.
SELECT set_config('request.jwt.claims', '{"app_metadata":{}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM perf_kpi_weights    WHERE role_type='RLSROLE') <> 0
  OR (SELECT count(*) FROM perf_period_targets WHERE role_type='RLSROLE') <> 0
  THEN RAISE EXCEPTION 'RLS perf config: empty claims must read NOTHING (O48 Grup D fail-closed)'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 33. Picker KARYAWAN untuk pintu penugasan (migrasi 20260805030000).
--     Seorang SPV/Head Account adalah SATU-SATUNYA role yang boleh menunjuk AM
--     (M6 §3 Rule 2), tapi ia BUKAN Director/OD — jadi `employees_select` hanya
--     membuka barisnya sendiri, dan `role_mappings` default-deny. Kedua sisinya
--     ditegakkan di sini: TABEL-nya tetap tertutup, TAPI
--     `private.employee_assignable()` menjawab. Kalau assertion pertama merah,
--     row-scope `employees` sudah dilebarkan diam-diam; kalau yang kedua merah,
--     SEMUA dropdown penugasan tampil KOSONG di produksi dan orang kembali
--     mengetik Employee ID dari hafalan — persis bug yang diperbaiki.
-- ---------------------------------------------------------------------------

-- Fixture (superuser): satu AM aktif, satu lead Account, satu AM nonaktif, dan
-- satu karyawan tanpa role mapping. Yang boleh ditawarkan HANYA yang aktif +
-- ter-mapping — sama dengan yang diterima `account.validateAMCandidate`.
INSERT INTO role_mappings (divisi, jabatan, division, level, created_by)
VALUES ('RLSDIV', 'RLSAM', 'Account', 'staff', 'EMP-RLS-DIR'),
       ('RLSDIV', 'RLSHEAD', 'Account', 'lead', 'EMP-RLS-DIR');
INSERT INTO employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
VALUES ('EMP-RLS-AM1', 'rls am aktif',    'rlsam1@mea.id',  'RLSDIV', 'RLSAM',   true,  'EMP-RLS-DIR'),
       ('EMP-RLS-AM2', 'rls am nonaktif', 'rlsam2@mea.id',  'RLSDIV', 'RLSAM',   false, 'EMP-RLS-DIR'),
       ('EMP-RLS-AH1', 'rls head account','rlsah1@mea.id',  'RLSDIV', 'RLSHEAD', true,  'EMP-RLS-DIR'),
       ('EMP-RLS-NOM', 'rls tanpa map',   'rlsnom@mea.id',  'RLSDIV', 'RLSNOMAP',true,  'EMP-RLS-DIR');

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-AH1","division":"Account","level":"spv"}}', true);
DO $$
DECLARE offered text[];
BEGIN
  -- Tabelnya: hanya baris sendiri (arm `employee_id = jwt_employee_id()`).
  IF (SELECT count(*) FROM employees WHERE employee_id LIKE 'EMP-RLS-A%') <> 1 THEN
    RAISE EXCEPTION 'RLS employees: Account lead must read ONLY their own row (got %)',
      (SELECT count(*) FROM employees WHERE employee_id LIKE 'EMP-RLS-A%');
  END IF;

  -- …dan yet picker-nya menjawab, dengan isi yang PERSIS = kandidat yang sah.
  SELECT coalesce(array_agg(employee_id ORDER BY employee_id), '{}'::text[]) INTO offered
    FROM private.employee_assignable()
   WHERE employee_id LIKE 'EMP-RLS-%' AND division = 'Account' AND level = 'staff';
  IF offered <> ARRAY['EMP-RLS-AM1'] THEN
    RAISE EXCEPTION 'employee_assignable: Account/staff harus tepat {EMP-RLS-AM1} (got %) — nonaktif & tanpa-mapping wajib absen', offered;
  END IF;
END $$;

-- Kontrol negatif: belum login tidak punya urusan dengan daftar karyawan.
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    PERFORM * FROM private.employee_assignable();
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'employee_assignable: EXECUTE must be denied to anon';
  END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 34. Antrean Intake Account (M6 §3 Rule 1, migrasi 20260805030100). Klien yang
--     SUDAH dirilis tapi BELUM punya AM tidak dimiliki siapa pun secara
--     perorangan, jadi tanpa arm divisi seorang SPV/Head Account membaca NOL
--     baris — antrean penunjukan AM kosong tanpa error, dan penunjukan AM tidak
--     bisa dilakukan lewat UI sama sekali. Empat arah diuji: lead Account LIHAT,
--     staff Account (bukan AM klien itu) TIDAK, divisi lain TIDAK, Director LIHAT.
-- ---------------------------------------------------------------------------

-- Klien BARU (bukan `CLI-RLS-0009` milik blok 14-17, yang sudah punya sales_pic
-- sendiri): dirilis ke Account dan SENGAJA tanpa AM — itulah bentuk baris yang
-- antrean intake baca, dan bentuk yang tidak dimiliki siapa pun secara perorangan.
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                     total_sales, sales_pic_id, commission_payment_pic_id,
                     released_to_account_at, created_by)
VALUES ('CLI-RLS-0009', 'PIC rls', 'rls fixture intake', 'Bandung', 'link', 'Fashion', 0, 0, 0,
        'EMP-RLS-SLS9', 'EMP-RLS-SLS9', now(), 'EMP-RLS-SLS9');

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-AH1","division":"Account","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id='CLI-RLS-0009') <> 1
  THEN RAISE EXCEPTION 'RLS clients: Account lead/SPV must SEE the released-unassigned client (M6 §3 Rule 1 intake queue)'; END IF;
END $$;

-- Kontrol negatif 1: AM staff yang bukan pemegang klien itu tetap tidak melihat
-- (M4 §6 "own clients"; `canReadIntake` juga menolak staff di app-layer).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-AM1","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id='CLI-RLS-0009') <> 0
  THEN RAISE EXCEPTION 'RLS clients: Account STAFF must NOT read a client they do not own'; END IF;
END $$;

-- Kontrol negatif 2: divisi eksekusi tidak membaca tabel klien lewat arm ini.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE9","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id='CLI-RLS-0009') <> 0
  THEN RAISE EXCEPTION 'RLS clients: Creative lead must NOT read clients (arm is Account-only)'; END IF;
END $$;

-- Kontrol positif: Director (oversight) selalu melihat.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id='CLI-RLS-0009') <> 1
  THEN RAISE EXCEPTION 'RLS clients: Director must read all'; END IF;
END $$;


RESET ROLE;

-- ---------------------------------------------------------------------------
-- 35. Log aktivitas prospek (`prospect_activities`, migrasi 20260806050000).
--     Predikatnya dibuat kembar `prospect_attempts_select`: siapa pun yang boleh
--     melihat attempt HARUS boleh melihat effort-nya, kalau tidak panel "Log
--     Aktivitas" kosong tanpa error — persis kelas cacat yang 20260805060000
--     tambal untuk rantai Account. Lima arah diuji: pemilik attempt LIHAT,
--     penulis LIHAT, lead sedivisi LIHAT, sales lain TIDAK, Director LIHAT.
-- ---------------------------------------------------------------------------

INSERT INTO leads (id, lead_name, phone_number, phone_norm, source, origin_division,
                   record_status, created_by)
VALUES ('LEAD-RLS-ACT1', 'rls fixture aktivitas', '08120000001', '8120000001', 'Scouting',
        'Sales', 'active', 'EMP-RLS-SLS9');
INSERT INTO prospect_attempts (id, lead_id, owner_employee_id, status, created_by)
VALUES ('PRSP-RLS-ACT1', 'LEAD-RLS-ACT1', 'EMP-RLS-SLS9', 'Qualified', 'EMP-RLS-SLS9');
INSERT INTO prospect_activities (id, attempt_id, lead_id, activity_type, occurred_at,
                                 summary, created_by)
VALUES ('ACT-RLS-0001', 'PRSP-RLS-ACT1', 'LEAD-RLS-ACT1', 'Visit', now(),
        'visit fixture rls', 'EMP-RLS-SLS9');

SET LOCAL ROLE authenticated;

-- Pemilik attempt (yang juga penulisnya) melihat effort-nya sendiri.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS9","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM prospect_activities WHERE id='ACT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS prospect_activities: attempt owner must see own activity'; END IF;
END $$;

-- Head Sales membaca effort seluruh divisinya — justru alasan fitur ini diminta.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLD9","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM prospect_activities WHERE id='ACT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS prospect_activities: Sales lead must read division effort'; END IF;
END $$;

-- Kontrol negatif 1: sales lain (bukan pemilik attempt, bukan penulis) tidak.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS8","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM prospect_activities WHERE id='ACT-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS prospect_activities: another salesperson must NOT read it'; END IF;
END $$;

-- Kontrol negatif 2: lead divisi lain tidak — arm divisi memakai origin lead-nya.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE9","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM prospect_activities WHERE id='ACT-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS prospect_activities: a lead of another division must NOT read it'; END IF;
END $$;

-- Kontrol positif: Director (oversight) selalu melihat.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM prospect_activities WHERE id='ACT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS prospect_activities: Director must read all'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- O57 — `contracts` + `strategi` scoped through `private.jwt_is_am_of_contract`.
--
-- The Strategi row-scope moved from Service to Contract in 20260807120000. The
-- predicate is supposed to be UNCHANGED — the owning AM of the client — with
-- only the entry point different, and this is what proves it, because "the
-- policy compiles" and "the policy still scopes" are different claims. The one
-- that would have gone unnoticed: `jwt_is_am_of_contract` returning false for
-- everyone, which reads as a locked page rather than an error.
-- ---------------------------------------------------------------------------

INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                     total_sales, sales_pic_id, commission_payment_pic_id, assigned_am_id,
                     payment_intent, created_by)
VALUES ('CLI-RLS-CTR1', 'Rani', 'RLS Contract Fixture', 'Bandung', 'https://shopee/rlsctr',
        'Home Living', 0, 0, 0, 'EMP-RLS-SLS9', 'EMP-RLS-SLS9', 'EMP-RLS-AM1',
        '[Termin]', 'EMP-RLS-AM1');
INSERT INTO contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, created_by)
VALUES ('CTR-RLS-0001', 'CLI-RLS-CTR1', 6, DATE '2026-08-12', DATE '2027-02-11', 'EMP-RLS-AM1');
INSERT INTO strategi (id, contract_id, client_id, versi_no, status, created_by)
VALUES ('STRG-RLS-0001', 'CTR-RLS-0001', 'CLI-RLS-CTR1', 1, 'Draft', 'EMP-RLS-AM1');

SET LOCAL ROLE authenticated;

-- The owning AM reads both the agreement and the Strategi hanging off it.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-AM1","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM contracts WHERE id='CTR-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS contracts: owning AM must see the agreement'; END IF;
  IF (SELECT count(*) FROM strategi WHERE id='STRG-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS strategi: owning AM must see the Strategi via jwt_is_am_of_contract'; END IF;
END $$;

-- Negative control: another Account staff member, who owns a different client.
-- If `jwt_is_am_of_contract` were written as `true` this is the check that fails.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-AM2","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM contracts WHERE id='CTR-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS contracts: an unrelated AM must NOT see the agreement'; END IF;
  IF (SELECT count(*) FROM strategi WHERE id='STRG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS strategi: an unrelated AM must NOT see the Strategi'; END IF;
END $$;

-- Negative control 2: a lead of an execution division. Section E/F reach into
-- `strategi_pillar` / `strategi_resource` for their own pillar (§7), but the
-- header itself is not theirs.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE9","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM strategi WHERE id='STRG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS strategi: a Creative lead must NOT read the Strategi header'; END IF;
END $$;

-- Positive control: the Account lead (division-wide) and the Director.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-ACL9","division":"Account","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM strategi WHERE id='STRG-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS strategi: the Account lead must read division-wide'; END IF;
END $$;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM contracts WHERE id='CTR-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS contracts: Director must read all'; END IF;
END $$;

RESET ROLE;
-- ---------------------------------------------------------------------------
-- 40-41. O51 + O52 — dua instans dari SATU kelas cacat: sebuah jalur BACA
--        menabrak tabel yang sengaja tertutup (atau yang policy-nya tidak punya
--        arm untuk aktor itu), lalu gagal dengan gejala yang TIDAK terlihat
--        seperti izin: 500 opaque (O51) dan 404 "tidak ada" (O52).
--
--        Keduanya diperbaiki dengan pola yang sama seperti `sm_edges`
--        (20260803123327): tabelnya tetap tertutup, yang dibuka hanya
--        JAWABANNYA lewat SECURITY DEFINER di schema `private`.
--
--        Check 9 di atas kini ikut meng-assert `role_mappings` tertutup — itu
--        yang HILANG saat O51 lolos: invariannya hanya menyebut 4 tabel, jadi
--        tidak ada yang bisa merah karena temuan itu.
-- ---------------------------------------------------------------------------

-- Fixture (superuser). Klien blok 14 belum punya AM; O52 justru tentang kolom
-- itu, jadi ia diberikan di sini — sesudah seluruh check finance/account
-- berjalan, sehingga tidak ada check lain yang berubah artinya.
UPDATE clients SET assigned_am_id = 'EMP-RLS-AM52' WHERE id = 'CLI-RLS-0001';

SET LOCAL ROLE authenticated;

-- 40. O51 — `private.employee_role` bisa dipanggil `authenticated` DAN
--     mengembalikan pemetaan yang benar. Dua-duanya di-assert: fungsi yang
--     mengembalikan nol baris diam-diam akan membuat `/portal` menjawab 404
--     alih-alih 500 — tetap salah, tapi lebih sulit dilihat.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE1","division":"Creative","level":"staff"}}', true);
DO $$
DECLARE d text; l text;
BEGIN
  SELECT division, level INTO d, l FROM private.employee_role('EMP-RLS-CRE1');
  IF d IS DISTINCT FROM 'Creative' OR l IS DISTINCT FROM 'staff' THEN
    RAISE EXCEPTION 'private.employee_role must resolve EMP-RLS-CRE1 to Creative/staff (got %/%)', d, l;
  END IF;
  -- Karyawan tanpa mapping ⇒ NOL BARIS, bukan ('',''). `staffRoleType`
  -- memetakan nol baris ke null ⇒ NotFoundError; baris kosong akan membuat
  -- `roleTypeFor` memutuskan atas divisi kosong.
  IF EXISTS (SELECT 1 FROM private.employee_role('EMP-TIDAK-ADA')) THEN
    RAISE EXCEPTION 'private.employee_role must return zero rows for an unknown employee';
  END IF;
END $$;

-- 41. O52 — lead Creative membaca Brief divisinya BESERTA AM pemiliknya, tanpa
--     bisa membaca `services` maupun `clients`. Premisnya di-assert lebih dulu:
--     kalau salah satu dari kedua tabel itu suatu hari terbuka untuk divisi
--     eksekusi, check ini kehilangan daya bedanya dan harus diketahui.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRELEAD","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM services WHERE id='SVC-RLS-0001') <> 0
  OR (SELECT count(*) FROM clients  WHERE id='CLI-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'premis check 41 rusak: divisi eksekusi TIDAK boleh membaca services/clients (kalau bisa, O52 sudah jadi keputusan (a) tanpa entri Decided)'; END IF;

  -- Barisnya sendiri memang selamat — `briefs` punya arm divisi. Inilah yang
  -- membuat 404-nya membingungkan: yang hilang cuma hasil JOIN-nya.
  IF (SELECT count(*) FROM briefs WHERE id='BRF-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS briefs: Creative lead must read own-division brief'; END IF;

  IF private.brief_owner_am('BRF-RLS-0001') IS DISTINCT FROM 'EMP-RLS-AM52'
  THEN RAISE EXCEPTION 'private.brief_owner_am must return the owning AM for the execution division (O52)'; END IF;

  IF private.service_owner_am('SVC-RLS-0001') IS DISTINCT FROM 'EMP-RLS-AM52'
  THEN RAISE EXCEPTION 'private.service_owner_am must return the owning AM for the execution division (O52)'; END IF;

  -- Entitas tak dikenal ⇒ NULL, bukan error: pemanggil membedakan
  -- "tidak ditemukan" lewat keberadaan baris induknya, bukan lewat exception.
  IF private.brief_owner_am('BRF-TIDAK-ADA') IS NOT NULL
  THEN RAISE EXCEPTION 'private.brief_owner_am must be NULL for an unknown brief'; END IF;

  -- METRIK-TASK-TANPA-JOIN-SERVICES (2026-12-23): pintu log transisi hanya untuk
  -- Brief/Asset. Entity lain ⇒ nol baris, supaya fungsi ini tidak menjadi jalan
  -- pintas membaca seluruh `audit_log`.
  IF EXISTS (SELECT 1 FROM private.task_transisi('client', ARRAY['CLI-RLS-0001']))
  THEN RAISE EXCEPTION 'private.task_transisi must only serve brief/asset'; END IF;
  IF private.brief_durasi_bulan('BRF-TIDAK-ADA') IS NOT NULL
  THEN RAISE EXCEPTION 'private.brief_durasi_bulan must be NULL for an unknown brief'; END IF;
END $$;

-- 41b. Kedua pintu itu terbuka untuk `authenticated` dan tertutup untuk `anon`.
DO $$ BEGIN
  IF has_function_privilege('anon', 'private.task_transisi(text, text[])', 'EXECUTE')
  OR has_function_privilege('anon', 'private.brief_durasi_bulan(text)', 'EXECUTE')
  THEN RAISE EXCEPTION 'pintu O52 task_transisi/brief_durasi_bulan bocor ke anon'; END IF;
  IF NOT has_function_privilege('authenticated', 'private.task_transisi(text, text[])', 'EXECUTE')
  OR NOT has_function_privilege('authenticated', 'private.brief_durasi_bulan(text)', 'EXECUTE')
  THEN RAISE EXCEPTION 'pintu O52 task_transisi/brief_durasi_bulan harus terbuka untuk authenticated'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 43. Penugasan Internal (`internal_tasks`, migrasi 20260814110000).
--
--     Policy `internal_tasks_select` punya EMPAT arm, dan ketiga arm sempitnya
--     harus dibuktikan TERPISAH — sebuah policy yang "jalan" karena satu arm
--     kelewat lebar terlihat persis sama dengan yang benar dari sisi pemakai
--     yang berhak. Yang dicek di sini:
--
--       (a) PIC membaca tugasnya sendiri;
--       (b) pemberi tugas tetap membacanya walau ia BUKAN PIC dan BUKAN lead
--           divisi tujuan — arm `created_by`, satu-satunya yang menjaga tugas
--           tidak hilang dari mata pembuatnya saat ia pindah divisi;
--       (c) lead divisi membaca tugas divisinya;
--       (d) KONTROL NEGATIF: staff divisi lain, dan lead divisi lain, membaca
--           NOL. Tanpa (d) ketiga check di atas juga lolos pada policy
--           `USING (true)`.
--
--     Arm divisi memakai kolom beku `assignee_division`, bukan join ke
--     `role_mappings` — pelajaran O52: policy yang men-join tabel lain membuang
--     barisnya, dan di sini artinya SPV kehilangan tugas timnya sendiri.
-- ---------------------------------------------------------------------------

-- Fixture (superuser). Pemberi tugas = lead SALES, penerima = staff CREATIVE:
-- sengaja lintas divisi supaya arm `created_by` dan arm divisi tidak bisa
-- saling menutupi kegagalan.
INSERT INTO internal_tasks (id, judul, assignee_id, assignee_division, due_date, status, created_by)
VALUES ('TSK-RLS-0001', 'rls penugasan', 'EMP-RLS-CRE1', 'Creative', current_date, '[Ditugaskan]', 'EMP-RLS-SLSLEAD');

SET LOCAL ROLE authenticated;

-- (a) PIC.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE1","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM internal_tasks WHERE id='TSK-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS internal_tasks: PIC must read their own assignment'; END IF;
END $$;

-- (b) Pemberi tugas — lead SALES, sedangkan tugasnya milik divisi CREATIVE.
--     Kalau arm `created_by` dicabut, check ini merah dan tidak ada arm lain
--     yang menyelamatkannya.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM internal_tasks WHERE id='TSK-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS internal_tasks: the assigner must keep reading what they assigned'; END IF;
END $$;

-- (c) Lead divisi tujuan.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRELEAD","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM internal_tasks WHERE id='TSK-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS internal_tasks: division lead must read their team assignment'; END IF;
END $$;

-- (d) KONTROL NEGATIF — staff divisi lain, lalu lead divisi lain yang juga
--     bukan pemberi tugas. Keduanya harus NOL.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS1","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM internal_tasks WHERE id='TSK-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS internal_tasks: an unrelated staff member must read ZERO'; END IF;
END $$;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD2","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM internal_tasks WHERE id='TSK-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS internal_tasks: a lead of ANOTHER division must read ZERO'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 42. O48 — LEDGER policy SELECT yang BELUM punya arm lead/divisi.
--
--     Keputusan pemilik 2026-08-07: pilihan **(b)** — perbaiki per tabel sesuai
--     kebutuhan halaman, bukan menyapu semuanya dalam satu migrasi. Yang
--     membuat (b) aman adalah daftar ini: tanpa ledger, "per tabel sesuai
--     kebutuhan" berarti setiap halaman baru berpotensi menemukan ulang cacat
--     yang sama, dan itulah yang terjadi pada O46 (ia menyebut 3 arm; survei
--     kemudian menemukan 36 — angkanya bukan hasil hitungan).
--
--     ATURAN: daftar ini hanya boleh MENYUSUT. Menghapus satu baris = sebuah
--     migrasi memberi tabel itu arm lead/divisi (bagus, catat di DECISIONS).
--     MENAMBAH baris = sebuah tabel baru lahir tanpa arm, dan itu keputusan
--     visibility yang butuh entri Decided — bukan sesuatu yang boleh mendarat
--     karena tesnya diperbarui agar cocok.
--
--     Deteksinya sintaktik (`jwt_is_lead`/`jwt_division` di predikat langsung),
--     sama seperti survei O48, PLUS (sejak O60, 2026-09-16) satu tingkat
--     indireksi: kalau predikat memanggil helper `private.*` dan SUMBER helper
--     itu (`pg_proc.prosrc` — bukan `pg_get_functiondef`, lihat catatan di
--     bawah) memuat KEDUA `jwt_is_lead` dan `jwt_division`, policy itu dihitung
--     sudah punya arm. Itu masih bisa memberi false-negative kalau seseorang
--     menulis arm divisi tanpa memakai kedua helper LANGSUNG DI PREDIKAT, atau
--     lewat helper yang badannya cuma memuat SATU dari keduanya (mis.
--     `jwt_division_owns_client`/`jwt_same_division` — dicek, TIDAK lolos
--     syarat "kedua helper" O60 dan karena itu tetap dianggap tanpa arm kalau
--     predikat luarnya juga kosong) — dan itu justru alasan tambahan untuk
--     memakai helper yang ada.
--
--     ⚠️ **`pg_get_functiondef(oid)` TIDAK dipakai untuk membaca badan helper.**
--     Diverifikasi langsung (2026-09-16): memanggilnya berulang dalam SATU query
--     atas seluruh fungsi skema `private` (41 baris) membuat Postgres gagal
--     dengan `ERROR: "array_agg" is an aggregate function`
--     (`LOCATION: pg_get_functiondef, ruleutils.c:2889`) — deparse SQL-body
--     function yang dipanggil berulang dalam satu statement, bukan sesuatu yang
--     kita tulis salah (setiap fungsi lolos SATU-SATU atau dalam subset kecil,
--     hanya gagal pada himpunan penuh). `pg_proc.prosrc` (kolom teks sumber
--     mentah, bukan hasil deparse) menghindarinya sama sekali dan cukup untuk
--     regex tekstual yang kita butuhkan di sini.
--
--     Sebagian besar isi daftar ini adalah TABEL ANAK yang visibilitasnya
--     mengalir dari induknya lewat `jwt_owns_*`/`EXISTS`. Mereka BUKAN gap
--     independen — memperbaiki induknya memperbaiki mereka. Daftar ini
--     mengukur permukaan, bukan jumlah bug.
--
--     ✅ **O60 SELESAI 2026-09-16 — dua puluh enam baris di bawah ini DIHAPUS
--     dari `expected` (bukan gap, false-negative yang sudah terverifikasi
--     sekarang benar-benar terlihat lolos):** sebelas `strategi_*`, empat
--     `plan_*` (target/actual/review/flag), empat `wrr_*`
--     (divisi/metrik/catatan/catatan_divisi), dan `ads_weekly_reports_select`.
--     Keempat kelas memanggil helper SECURITY DEFINER yang badannya cermin
--     persis policy induknya — `private.jwt_can_read_strategi()` (cermin
--     `strategi_select`), `private.jwt_can_read_plan()` (cermin `plan_select`),
--     `private.jwt_can_read_recap()` (cermin `weekly_result_recap_select`), dan
--     `private.jwt_can_read_brief()` (cermin `briefs_select`) — masing-masing
--     TERMASUK arm `jwt_is_lead() AND jwt_division() = 'Account'` (atau
--     `assigned_division = jwt_division()` untuk brief). Arm-nya SELALU sudah
--     ada; O48 hanya tidak bisa melihatnya karena satu tingkat di balik
--     SECURITY DEFINER. Riwayat kemunculan (untuk audit, bukan lagi status
--     terkini): lima `strategi_*` dari A-09b (DECISIONS 2026-08-08), satu dari
--     A-10 bagian 2 (DECISIONS 2026-08-09), empat `plan_*` dari B-01 (DECISIONS
--     2026-08-10), empat `wrr_*` dari M6D D-01 (DECISIONS 2026-08-13),
--     `ads_weekly_reports_select` dari follow-up PR #172 (20260819020000).
--     `plan_row`/`plan_row_week`/`weekly_result_recap_select`/`briefs_select`
--     itu sendiri TIDAK pernah di sini — masing-masing membawa arm-nya inline,
--     jadi sudah lolos detektor level nol sejak awal.
--     Baris `stage_pipeline_select`/`stage_definition_select` (M16 Akun A Fase 2,
--     20260830010000) BUKAN false-negative dan bukan tabel anak — keduanya
--     genuinely `USING (true)`, kelas yang sama dengan `master_services_select`/
--     `employees_select`/`notifications_select` yang sudah di ledger ini:
--     definisi PROSES (nama tahap, urutan, target hari kerja per pipeline), nol
--     data klien/karyawan sensitif, dibaca siapa pun yang terautentikasi supaya
--     FE panel tahapan (LT-28) tidak butuh join lewat helper SECURITY DEFINER
--     untuk menampilkan sekadar daftar tahapan. Kandidat baris DECISIONS.md baru
--     (dipindahkan Akun A ke `docs/handoff/HANDOFF_M16_AKUN_A.md`, bukan ditulis
--     langsung — aturan emas §0.3 `PARALEL_M16_DUA_AKUN.md`).
--     Membuat detektor menembus satu tingkat indireksi akan MENGHAPUS
--     kesebelasnya sekaligus — diusulkan sebagai **O60**, sengaja tidak
--     dikerjakan di dalam tiket fitur: mengubah semantik invariant bersama
--     supaya tiket sendiri hijau adalah cara paling mudah kehilangan gerbang.
--
--     Kinerja Sales (S-01, DECISIONS 2026-08-29 #1): `prospect_attempts_select`
--     DIHAPUS dari daftar — migrasi `20260901010000` memberinya arm
--     `jwt_is_lead() AND EXISTS(... origin_division = jwt_division())`, jadi ia
--     lulus detektor sekarang (menyusut, seperti yang diharapkan §ATURAN).
--     `sales_level_labels_select` (§3a, migrasi `20260901030000`) DITAMBAHKAN —
--     `USING (true)`, kelas yang sama dengan `master_services_select`: katalog
--     murni jabatan→label level (nol PII, nol data klien), dibaca siapa pun yang
--     terautentikasi. Keputusan visibility dicatat DECISIONS 2026-08-29 #3.
--
--     Client Portal (C1 insight/publikasi, DECISIONS 2026-09-08):
--     `client_reports_sel_portal`, `client_report_publikasi_sel_portal`, dan
--     `client_report_insight_sel_portal` DITAMBAHKAN. Ketiganya melayani realm
--     KONTAK KLIEN, bukan karyawan — arm lead/divisi di sana bukan cuma tak
--     berguna, tapi salah: kontak klien tidak punya divisi, dan menambahkan
--     `jwt_is_lead() AND jwt_division()='Account'` akan memberi setiap lead MEA
--     jalur baca KEDUA yang melewati gerbang `[Terbit]` — persis kebocoran yang
--     policy ini ada untuk menutup. Yang menggantikan arm itu adalah tiga
--     syarat yang lebih sempit dari arm divisi mana pun: `client_id =
--     jwt_client_id()` (klaim realm klien; NULL untuk karyawan, jadi policy ini
--     mati total bagi mereka), status laporan `[Terbit]`, dan — untuk baris
--     insight — revisi harus yang DIPAKU di `insight_revisi`. Kebalikan dari
--     "tanpa arm ⇒ lebih longgar": ini permukaan baca paling sempit di skema.
--     Sisi karyawan tabel yang sama (`client_report_insight_sel`,
--     `client_report_publikasi_sel`) tetap memakai arm inline seperti
--     `client_report_berkas_sel`, jadi tidak masuk daftar ini.
-- ---------------------------------------------------------------------------
RESET ROLE;
DO $$
DECLARE
  actual text[];
  expected text[] := ARRAY[
    -- `ad_campaigns_select` DIKELUARKAN dari daftar ini 2026-10-05 (migrasi
    -- `20261217010000`, ADS-REVISI-UI R4): ia sekarang punya lengan
    -- `jwt_is_lead() AND jwt_division() = 'Ads'` — cermin `ads.canViewCampaign`,
    -- supaya daftar kampanye `GET /campaigns` tidak kosong untuk SPV Ads.
    -- `ad_campaign_assets_select` TETAP di sini: daftar itu tidak membaca tabelnya.
    'ad_campaign_assets_select','campaigns_select',
    -- `client_platforms_select` DIKELUARKAN dari daftar ini 2026-10-01
    -- (migrasi `20261215010000`, PDT-ADS-BANTU-AM). Sejak `20261218010000`
    -- (PDT-ADS-SEMUA-KLIEN) ia cermin penuh `clients_select` — arm lead
    -- Account/lead Sales/Finance/Ads — dan invariannya diuji di §45.
    'client_report_insight_sel_portal',
    -- Draft Kontrak Otomatis: `kontrak_draft_versi_select` dan
    -- `kontrak_penyimpangan_select` sempat masuk daftar ini (follow-up 2) dan
    -- DIKELUARKAN lagi di follow-up 3 (16 Des 2026): `private.jwt_can_read_kontrak_draft`
    -- kini punya lengan SPV Sales (`jwt_is_spv() AND jwt_division() = 'Sales'`) dan
    -- lengan tim Lead (`private.jwt_team_kontrak_pihak_sales`), pola #615.
    'client_report_publikasi_sel_portal','client_reports_sel_portal',
    -- `client_sales_allocations_select` DIKELUARKAN dari daftar ini 2026-09-10
    -- (migrasi `20261001010000`): ia sekarang punya lengan
    -- `jwt_is_lead() AND jwt_division() = 'Sales'` plus `jwt_division() =
    -- 'Finance'`. Bukan pelonggaran diam-diam — lengan Sales-lead MEMPERBAIKI
    -- BUG: ketiga lengan baseline semuanya per-orang (`created_by`,
    -- `jwt_owns_client`), sehingga Head Sales melihat kolom klien & omzet
    -- SELURUH TIM-nya berisi 0.00 di Kinerja Sales — tanpa galat, dan tidak
    -- terlihat dari atas karena Director/OD lolos lewat `jwt_can_read_all()`.
    -- `salesperf.scopeFor` sudah lama menyatakan "Sales lead/SPV = seluruh
    -- divisi"; policy-nya lah yang membantah gerbang domainnya.
    'complaints_select',
    -- `creator_payment_requests_select` DIKELUARKAN dari daftar ini 2026-09-07
    -- (A-2, migrasi `20260922100300`): ia sekarang punya lengan
    -- `public.jwt_division() = 'Finance'`. Bukan pelonggaran diam-diam —
    -- `kol.canProcessPaymentRequest` sudah mengizinkan seluruh divisi Finance
    -- sejak dulu, jadi policy-nya lah yang membantah gerbang domainnya, dan
    -- akibatnya staf DAN lead Finance tidak bisa membuka CPR yang belum pernah
    -- mereka sentuh (probe: 0 baris). `creator_bookings_select` TETAP di daftar
    -- ini dengan sengaja: Finance tidak perlu membaca papan booking KOL.
    'creator_bookings_select','creator_lists_select',
    -- `employees_select` KELUAR dari daftar ini 2026-09-10 (migrasi
    -- `20260929010000_resign_permanen`): ia sekarang punya lengan
    -- `jwt_is_lead() AND jwt_division() = 'HR'`. Ledger MENYUSUT, dan itu arah
    -- yang benar. Alasannya bukan kenyamanan: `canManageEmployeeAssignment`
    -- sudah mengizinkan Lead HR MEMUTASI karyawan sejak 2026-08-10, sementara
    -- policy ini hanya memberinya baris dirinya sendiri — jadi satu-satunya
    -- peran yang lengan mutasi itu dibuat untuk melayani tidak pernah bisa
    -- menemukan subjeknya. Lengannya sengaja SELURUH tabel, bukan per-divisi
    -- seperti lengan Sales/Account, karena HR memang mengelola roster semua
    -- divisi. Read-only: nol write policy ditambahkan.
    'dependencies_select','live_stream_sessions_select',
    'marketing_performance_records_select',
    -- `master_service_duration_options_select` (FS-6, migrasi 20260925040000)
    -- masuk daftar ini DENGAN SENGAJA, dan keputusannya dicatat di
    -- `docs/DECISIONS.md` 2026-09-08 — bukan ditambahkan agar tes hijau.
    -- Ia cermin `master_service_versions_select` tepat di bawahnya: baris opsi
    -- tenor adalah HARGA KATALOG, dan harga katalog memang dibaca seluruh staff
    -- untuk menyusun penawaran. Tidak ada satu pun kolom di sana yang lebih
    -- sensitif daripada `standard_price` di baris induknya, yang sudah terbuka.
    'master_service_duration_options_select',
    'master_service_versions_select',
    'master_services_select','metric_entries_select','metric_entry_assets_select',
    -- `external_service_map_select` (Bridge MSDPS→CDPS Fase 1, migrasi
    -- 20261007010000) masuk daftar ini DENGAN SENGAJA, dicatat di
    -- `docs/DECISIONS.md` 2026-09-10 — bukan ditambahkan agar tes hijau. Ia
    -- cermin `master_services_select`/`studios_select` tepat di sekitarnya:
    -- isinya nama tipe layanan MSDPS + ID Master Service List, tidak lebih
    -- sensitif daripada `standard_price` yang sudah terbuka bagi seluruh
    -- staff, dan layar accept `/bridge/inbox` butuh daftarnya untuk
    -- memvalidasi baris bridge — termasuk pada hari nol baris (tabel ini
    -- LAHIR KOSONG). Baris KERJA-nya (`external_orders`) TETAP ber-lengan
    -- lead/divisi dan karena itu tidak ada di daftar ini.
    'external_service_map_select',
    -- Feedback lapangan 2026-09-16 (`docs/DECISIONS.md` 2026-09-17, migrasi
    -- `20261110010000`): `negotiation_proposals_select`,
    -- `negotiation_proposal_lines_select`, `qualified_forms_select`,
    -- `qualified_form_services_select` dan `prospect_attempt_nq_reasons_select`
    -- DIHAPUS dari daftar ini. Kelimanya kini memanggil
    -- `private.jwt_can_read_attempt()` — cermin `prospect_attempts_select`,
    -- `prosrc`-nya memuat KEDUA `jwt_is_lead` dan `jwt_division` — jadi detektor
    -- O60 melihat arm-nya. Ledger MENYUSUT, arah yang benar (§ATURAN), dan ini
    -- BUKAN false-negative yang akhirnya terlihat seperti kelas O60: arm-nya
    -- memang BELUM ADA sebelum migrasi itu. Akibat nyatanya: Head Sales membuka
    -- `/persetujuan`, melihat kartu negosiasi timnya, dan `proposals: []` +
    -- `qualified_form: null` — nominal dan `alasan_nego` tidak pernah muncul,
    -- 200 tanpa error, sementara tombol Setujui/Tolak (lewat `sm_transition`,
    -- SECURITY DEFINER — tidak lewat RLS) tetap bekerja.
    'notifications_select',
    'optimization_logs_select',
    -- `pdt_parser_modul_sel`/`pdt_kolom_alias_sel` (PDT G1-01, migrasi
    -- 20261011010000) masuk daftar ini DENGAN SENGAJA, dicatat di
    -- `docs/DECISIONS.md` 2026-09-13 — bukan ditambahkan agar tes hijau.
    -- Keduanya cermin `studios_select`/`scs_kategori_select`/
    -- `master_service_duration_options_select`: registry TANDA TANGAN KOLOM
    -- dan ALIAS per modul export, bukan data klien — tidak ada satu kolom pun
    -- yang lebih sensitif daripada `standard_price` yang sudah terbuka bagi
    -- seluruh staff, dan layar upload G1-09 butuh dropdown "SELURUH modul"
    -- (Rule G1-09) untuk override AM, termasuk pada hari nol baris. Baris
    -- KERJA-nya (`pdt_upload_batch`, `pdt_fact_*`, dst.) TETAP ber-lengan
    -- AM-pemilik/lead-Account dan karena itu tidak ada di daftar ini.
    'pdt_kolom_alias_sel','pdt_parser_modul_sel',
    'plan_gate_config_select',
    -- `px_coverage_snapshot_sel` (Product Exchange M3-B, migrasi 20261101010000)
    -- masuk daftar ini DENGAN SENGAJA, dicatat `docs/DECISIONS.md` 2026-09-15
    -- (PX-M3-…) — bukan ditambahkan agar tes hijau. Baris ini adalah AGREGAT
    -- lintas (level2_category, price_segment) yang berasal dari MCN (D-20):
    -- nol data klien, nol identitas kreator (K-2) — tidak ada satu kolom pun
    -- yang bisa ditelusuri balik ke satu klien atau satu kreator. Halaman
    -- Kandidat PX butuh dropdown kategori (Rule 10 PRD M3) dari sini pada hari
    -- nol kandidat sekalipun. Baris KERJA-nya (`px_sku_eligibility`,
    -- `px_sku_kategori`) TETAP ber-lengan AM-pemilik/lead-Account dan karena
    -- itu tidak ada di daftar ini; `px_coverage_push` (payload mentah) default-
    -- deny total, juga tidak di sini.
    'px_coverage_snapshot_sel',
    'sales_level_labels_select',
    -- `scs_kategori_select` (M19 separuh SCS, migrasi 20260928010000) masuk
    -- daftar ini DENGAN SENGAJA, dicatat di `docs/DECISIONS.md` 2026-09-09 —
    -- bukan ditambahkan agar tes hijau. Ia cermin `studios_select` tepat di
    -- bawah: isinya nama-nama Kategori pekerjaan (Script, Brief, Upload &
    -- Checklist, Koordinasi) dan SLA jam-nya, tidak lebih sensitif daripada
    -- `standard_price` yang sudah terbuka bagi seluruh staff, dan setiap
    -- pembuka layar antrean butuh daftarnya untuk merender filter — termasuk
    -- pada hari yang nol baris. Baris KERJA-nya (`scs_tasks`) TETAP ber-lengan
    -- lead/divisi dan karena itu tidak ada di daftar ini.
    'scs_kategori_select',
    'stage_definition_select','stage_pipeline_select',
    -- Sebelas `strategi_*`, empat `plan_*`, empat `wrr_*`, dan
    -- `ads_weekly_reports_select` DIHAPUS dari daftar ini 2026-09-16 (O60,
    -- `docs/DECISIONS.md`) — detektor sekarang menembus satu tingkat
    -- indireksi (helper `private.*` SECURITY DEFINER) dan melihat arm yang
    -- SELALU sudah ada di sana. Bukan gap yang baru ditutup, false-negative
    -- yang akhirnya terlihat lolos. Rincian riwayat kelas ini ada di catatan
    -- §42 di atas.
    -- `studios_select` (M19, migrasi 20260927010000) masuk daftar ini DENGAN
    -- SENGAJA, dan keputusannya dicatat di `docs/DECISIONS.md` 2026-09-09 —
    -- bukan ditambahkan agar tes hijau. Ia cermin
    -- `master_service_versions_select` / `master_service_duration_options_select`
    -- tepat di atas: isinya EMPAT NAMA RUANGAN (Kasuari, Rajawali, Cempaka,
    -- Luar Kantor), tidak ada satu pun kolom yang lebih sensitif daripada
    -- `standard_price` di `master_services` yang sudah terbuka bagi seluruh
    -- staff, dan SETIAP orang yang membuka layar jadwal butuh daftarnya untuk
    -- merender kolom grid — termasuk pada hari yang nol slot. Lengan
    -- lead/divisi di sini hanya akan mengosongkan grid bagi orang yang berhak
    -- melihatnya. Baris KERJA-nya (`prod_slots`, `pic_unavailability`) TETAP
    -- ber-lengan lead/divisi dan karena itu tidak ada di daftar ini.
    'studios_select',
    'vendors_select',
    -- `website_lead_inbox_select` (WEBSITE-LEAD, migrasi 20261221010000) masuk
    -- daftar ini DENGAN SENGAJA, dicatat di `docs/DECISIONS.md` 2026-10-27
    -- (`2026-10-27-website-lead-intake.md`) — bukan ditambahkan agar tes hijau.
    -- Predikatnya `EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id)`: baris
    -- inbox terbaca tepat oleh siapa pun yang boleh membaca lead-nya, karena
    -- subquery itu dievaluasi di bawah `leads_select` milik pemanggil. Arm
    -- lead/divisi-nya ADA, satu tingkat lebih dalam di `leads_select`; menyalin
    -- arm itu ke sini justru melahirkan aturan kedua yang bisa berselisih.
    'website_lead_inbox_select',
    -- M21 Tugas Grok Bot (20261224010000) — enam policy tabel anak, DENGAN
    -- SENGAJA, dicatat di `docs/decisions/2026-11-09-grokbot-tabel-anak-rls.md`
    -- (pola sama `website_lead_inbox_select`): `EXISTS` ke `grok_tasks`
    -- dievaluasi di bawah `grok_tasks_select` pemanggil, yang memegang arm
    -- lead/divisi beku. Dibuktikan §50 (lead divisi lain membaca nol pesan).
    'grok_messages_select', 'grok_results_select', 'grok_runs_select',
    'grok_task_drafts_select', 'grok_task_links_select', 'grok_task_members_select',
    -- M22 Brand Deck (20261231010000): `brand_deck_konfig` hanya berisi ambang
    -- angka (nol data klien) dan dibaca SEMUA authenticated — PRD M22 §6.4,
    -- disetujui pemilik 2026-11-26 (docs/decisions/2026-11-26-m22-k12-modul-m22-prefix-bdk.md
    -- mencakup model data §6.3–§6.4). Kelima policy brand_deck* lain memegang
    -- arm `jwt_is_lead() AND jwt_division() = 'Account'` sendiri.
    'brand_deck_konfig_sel'
  ];
  gained text[];
  lost   text[];
BEGIN
  SELECT coalesce(array_agg(p.polname ORDER BY p.polname), '{}')
    INTO actual
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND p.polcmd IN ('r','*')
     -- 2026-12-15: lengan se-divisi kini `jwt_is_spv()`; lengan tim `jwt_is_lead()`.
     AND coalesce(pg_get_expr(p.polqual, p.polrelid), '') !~ 'jwt_is_lead|jwt_is_spv|jwt_division'
     -- O60: satu tingkat indireksi — predikat yang memanggil helper `private.*`
     -- yang SUMBERNYA (prosrc, bukan pg_get_functiondef — lihat catatan di
     -- atas §42) memuat KEDUA `jwt_is_lead` dan `jwt_division` dihitung sudah
     -- punya arm, walau helper-nya SECURITY DEFINER dan predikat luar tidak
     -- menyebut kedua nama itu langsung.
     AND NOT EXISTS (
       SELECT 1
         FROM pg_proc helper
         JOIN pg_namespace hn ON hn.oid = helper.pronamespace
        WHERE hn.nspname = 'private'
          AND pg_get_expr(p.polqual, p.polrelid) ~ ('\m' || helper.proname || '\(')
          AND helper.prosrc ~ 'jwt_is_lead|jwt_is_spv'
          AND helper.prosrc ~ 'jwt_division'
     );

  SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO gained
    FROM unnest(actual) x WHERE x <> ALL (expected);
  SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO lost
    FROM unnest(expected) x WHERE x <> ALL (actual);

  IF cardinality(gained) > 0 THEN
    RAISE EXCEPTION 'O48 ledger GREW: % has no lead/division arm. A new table without one is a visibility decision — write a DECISIONS entry, do not extend this list to make the test pass.', gained;
  END IF;
  IF cardinality(lost) > 0 THEN
    RAISE EXCEPTION 'O48 ledger SHRANK (good) — % now has a lead/division arm. Remove it from `expected` in this check, in the same commit as the migration.', lost;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 44. PERMUKAAN EXECUTE fungsi SECURITY DEFINER.
--
--     Kelas cacat yang ini menutup (DECISIONS 2026-08-14): sebuah migrasi
--     menulis `REVOKE EXECUTE ... FROM PUBLIC`, yang TERLIHAT benar, tapi
--     Supabase memasang `ALTER DEFAULT PRIVILEGES ... GRANT EXECUTE ON
--     FUNCTIONS TO anon, authenticated` — hibah EKSPLISIT per-role yang tidak
--     tersentuh oleh pencabutan PUBLIC. Akibatnya tiga fungsi job SECURITY
--     DEFINER yang MENULIS bisa dipanggil `anon` di produksi, termasuk
--     `wrr_monday_job` yang menyalakan `pernah_ditutup_otomatis` permanen dan
--     karenanya MENURUNKAN skor M14 seseorang.
--
--     Gerbang ini hanya bergigi kalau lingkungannya setia: `scripts/db-rebuild.sh`
--     dan `.github/workflows/ci.yml` kini MENIRU default privileges itu sebelum
--     menerapkan migrasi. Tanpa tiruan itu check di bawah lolos dengan sendirinya
--     dan tidak membuktikan apa pun — itulah sebabnya keduanya berpasangan.
--
--     Aturannya:
--       * NOL fungsi SECURITY DEFINER boleh dieksekusi `anon`. Tanpa kecuali:
--         `anon` tidak pernah mengevaluasi policy `TO authenticated`, jadi tidak
--         ada helper predikat pun yang membutuhkannya.
--       * `authenticated` hanya boleh mengeksekusi HELPER PREDIKAT RLS, yang
--         didaftar eksplisit di bawah. Menambah nama ke daftar itu = keputusan
--         visibility dan butuh entri DECISIONS, bukan suntingan diam-diam.
-- ---------------------------------------------------------------------------
RESET ROLE;
DO $$
DECLARE
  bocor_anon text;
  bocor_auth text;
  -- Helper predikat yang DIPANGGIL DARI DALAM ekspresi policy `TO authenticated`.
  -- Mencabut EXECUTE-nya akan membuat setiap baca yang bergantung pada policy
  -- itu gagal — jadi mereka WAJIB terbuka, dan didaftar supaya "wajib" itu
  -- terbaca sebagai keputusan, bukan kelalaian.
  helper_policy text[] := ARRAY[
    'jwt_owns_client',      -- 20260723064438 §9 / 20260723064826
    'jwt_owns_transaction',
    'jwt_owns_lead',
    'jwt_owns_client_am',   -- 20260811030000 (Interview) — 2 policy
    'jwt_owns_interview_am', -- 20260811030000 (Interview) — 8 policy
    -- PDT G1-01 (20261011010000) — tiga helper baru, pola sama
    -- jwt_owns_client_am/jwt_owns_interview_am: dipanggil LANGSUNG dari
    -- ekspresi policy `TO authenticated` tabel anak PDT yang tidak membawa
    -- client_id langsung (client_platform_id/sku_id/batch_id).
    'jwt_owns_pdt_batch_am', 'jwt_owns_client_platform_am', 'jwt_owns_pdt_sku_am',
    -- M20 Gelombang C-01 (20261130010000) — pdt_laporan_insight/pdt_laporan_publikasi
    -- membawa kiriman_id, bukan client_platform_id langsung; menumpang
    -- jwt_owns_client_platform_am, pola sama jwt_owns_pdt_batch_am.
    'jwt_owns_pdt_kiriman_am',
    -- PDT-SALES-BACA (20261228010000) — arm Sales PIC read-only di
    -- pdt_laporan_kiriman_sel/pdt_laporan_insight_sel/pdt_laporan_publikasi_sel.
    'jwt_is_sales_pic_client_platform', 'jwt_is_sales_pic_pdt_kiriman',
    -- SALES-PIC-DELIVERY-BACA (20261231040000) — arm Sales PIC read-only di
    -- briefs_select (Unified Board klien yang ia closing).
    'jwt_is_sales_pic_service',
    -- KATEGORI KEDUA (ditambahkan 2026-09-04) — bukan predikat policy, tapi
    -- HELPER HITUNG SEMPIT yang dipanggil route di bawah `readAsActor`.
    -- Dibedakan di komentar, bukan di array terpisah, karena ketiga assert di
    -- bawah memperlakukan keduanya sama: wajib terbuka untuk `authenticated`,
    -- terlarang untuk `anon`.
    --
    -- `working_days_between(date,date)` (20260907020000) — SECURITY DEFINER
    -- JUSTRU supaya pemanggil ber-RLS bisa menghitung hari kerja TANPA diberi
    -- akses ke `hari_libur` (tabel itu sengaja default-deny total: RLS nyala,
    -- nol policy, nol GRANT). Ia mengembalikan integer, tidak pernah satu baris
    -- pun kalender. Mencabutnya = `GET /briefs/{id}/stage` 500 untuk setiap
    -- pembaca divisi/AM, persis regresi yang migrasi itu perbaiki.
    'working_days_between',
    -- M21 Tugas Grok Bot (20261224010000) — arm kolaborator `grok_tasks_select`.
    -- SECURITY DEFINER karena `grok_task_members_select` merujuk balik
    -- `grok_tasks`; sub-query langsung akan membentuk rekursi policy.
    'jwt_is_grok_member',
    -- M22 Brand Deck (20261231010000) — arm Sales PIC per client_id di
    -- brand_deck_sel, dan dua helper tabel anak (deck_id / kiriman_id) yang
    -- dipanggil langsung dari policy `TO authenticated` brand_deck_*.
    'jwt_is_sales_pic_client', 'jwt_can_read_brand_deck', 'jwt_can_read_brand_deck_kiriman'
  ];
BEGIN
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO bocor_anon
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef
     AND has_function_privilege('anon', p.oid, 'EXECUTE');
  IF bocor_anon IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY DEFINER dapat dieksekusi anon: %. `REVOKE ... FROM PUBLIC` TIDAK cukup di Supabase — sebut rolenya: FROM public, anon, authenticated.', bocor_anon;
  END IF;

  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO bocor_auth
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND p.proname <> ALL (helper_policy);
  IF bocor_auth IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY DEFINER dapat dieksekusi authenticated di luar daftar helper policy: %. Kunci ke service_role, atau daftarkan + tulis entri DECISIONS.', bocor_auth;
  END IF;

  -- Arah sebaliknya: kelima helper policy HARUS tetap bisa dieksekusi
  -- authenticated. Tanpa assert ini, sebuah sweep yang kelewat bersemangat bisa
  -- mematikan baca Interview/Klien sambil membuat check di atas tetap hijau.
  SELECT string_agg(h, ', ' ORDER BY h) INTO bocor_auth
    FROM unnest(helper_policy) h
    JOIN pg_proc p ON p.proname = h
    JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
   WHERE NOT has_function_privilege('authenticated', p.oid, 'EXECUTE');
  IF bocor_auth IS NOT NULL THEN
    RAISE EXCEPTION 'Helper predikat RLS KEHILANGAN EXECUTE untuk authenticated (baca yang bergantung padanya akan mati): %', bocor_auth;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 45. Arm Ads di `clients_select` + cermin `client_platforms_select`.
--
--     Riwayat: SCR-UI-1 (migrasi 20260913010000, keputusan pemilik 2026-09-06)
--     membatasi divisi Ads ke klien yang punya brief Ads. PDT-ADS-SEMUA-KLIEN
--     (migrasi 20261218010000, keputusan pemilik 2026-10-19) MENCABUT batas
--     itu: divisi Ads — staff maupun lead — membaca SELURUH klien, sama dengan
--     Lead Account. Pemicunya klien yang tercatat dua kali (brief Ads di satu
--     record, toko Shopee aktif di record lain).
--
--     Migrasi yang sama menutup butir 6 feedback: `client_platforms_select`
--     kehilangan arm lead Account/lead Sales/Finance yang dimiliki
--     `clients_select`, sehingga Head Account melihat klien tetapi NOL toko.
--     Invariannya diuji per peran: toko terlihat ⇔ kliennya terlihat.
-- ---------------------------------------------------------------------------
RESET ROLE;

-- Empat klien, semuanya dimiliki orang lain (sales_pic/commission/created_by =
-- EMP-RLS-OWNER, bukan aktor uji) — supaya satu-satunya jalan aktor Ads bisa
-- melihatnya adalah arm divisi, bukan arm kepemilikan.
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline,
                     target_gmv, sales_pic_id, commission_payment_pic_id, created_by)
VALUES
  ('CLI-RLS-ADS-AKTIF','PIC A', 'Toko Ads Aktif','Jakarta', 'http://x/a', 'Fashion', 0, 0, 'EMP-RLS-OWNER', 'EMP-RLS-OWNER', 'EMP-RLS-OWNER'),
  ('CLI-RLS-ADS-LAIN', 'PIC C', 'Toko Brief Lain','Jakarta','http://x/c', 'Fashion', 0, 0, 'EMP-RLS-OWNER', 'EMP-RLS-OWNER', 'EMP-RLS-OWNER'),
  ('CLI-RLS-ADS-NOL',  'PIC D', 'Toko Tanpa Brief','Jakarta','http://x/d','Fashion', 0, 0, 'EMP-RLS-OWNER', 'EMP-RLS-OWNER', 'EMP-RLS-OWNER');

INSERT INTO services (id, client_id, master_service_id, master_version_no, name,
                      standard_price, commission_rule, status, created_by)
VALUES
  ('SVC-RLS-AKTIF', 'CLI-RLS-ADS-AKTIF', 'MS-RLS', 1, 'Jasa Iklan', 0, 'none', '[In Execution]', 'EMP-RLS-OWNER'),
  ('SVC-RLS-LAIN',  'CLI-RLS-ADS-LAIN',  'MS-RLS', 1, 'Jasa Konten',0, 'none', '[In Execution]', 'EMP-RLS-OWNER');

INSERT INTO briefs (id, service_id, title, status, assigned_division, created_by)
VALUES
  ('BRF-RLS-ADS1', 'SVC-RLS-AKTIF', 'brief ads',      '[Draft]', 'Ads',      'EMP-RLS-OWNER'),
  ('BRF-RLS-CRE',  'SVC-RLS-LAIN',  'brief creative', '[Draft]', 'Creative', 'EMP-RLS-OWNER');

INSERT INTO client_platforms (client_id, platform, active, created_by)
VALUES ('CLI-RLS-ADS-AKTIF', 'TikTok Shop', true, 'EMP-RLS-OWNER'),
       ('CLI-RLS-ADS-LAIN',  'TikTok Shop', true, 'EMP-RLS-OWNER'),
       ('CLI-RLS-ADS-NOL',   'Shopee',      true, 'EMP-RLS-OWNER');

SET LOCAL ROLE authenticated;

-- Staff Ads melihat ketiganya — brief Ads, brief divisi lain, maupun nol brief.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-ADS","division":"Ads","level":"staff"}}', true);
DO $$
DECLARE terlihat text;
BEGIN
  SELECT string_agg(id, ', ' ORDER BY id) INTO terlihat
    FROM clients WHERE id LIKE 'CLI-RLS-ADS-%';
  IF terlihat IS DISTINCT FROM 'CLI-RLS-ADS-AKTIF, CLI-RLS-ADS-LAIN, CLI-RLS-ADS-NOL' THEN
    RAISE EXCEPTION
      'PDT-ADS-SEMUA-KLIEN clients_select arm Ads: staff Ads harus melihat SELURUH klien — terlihat: %', coalesce(terlihat, '(nol)');
  END IF;
END $$;

-- Divisi lain TIDAK ikut kebagian arm ini, staff maupun lead.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id LIKE 'CLI-RLS-ADS-%') <> 0
  THEN RAISE EXCEPTION 'PDT-ADS-SEMUA-KLIEN: staff non-Ads tidak boleh ikut melihat klien lewat arm Ads'; END IF;
END $$;
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE2","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id LIKE 'CLI-RLS-ADS-%') <> 0
  THEN RAISE EXCEPTION 'PDT-ADS-SEMUA-KLIEN: lead non-Ads tidak boleh ikut melihat klien lewat arm Ads'; END IF;
END $$;

-- Cermin: untuk setiap peran, klien yang tokonya terlihat = klien yang terlihat.
DO $$
DECLARE
  klaim text;
  k text;
  t text;
BEGIN
  FOREACH klaim IN ARRAY ARRAY[
    '{"app_metadata":{"employee_id":"EMP-RLS-ADS","division":"Ads","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-ACCL","division":"Account","level":"spv"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-SLSL","division":"Sales","level":"spv"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-FIN","division":"Finance","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-OWNER","division":"Account","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-CRE","division":"Creative","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-ACC","division":"Account","level":"staff"}}'
  ] LOOP
    PERFORM set_config('request.jwt.claims', klaim, true);
    SELECT string_agg(id, ', ' ORDER BY id) INTO k FROM clients WHERE id LIKE 'CLI-RLS-ADS-%';
    SELECT string_agg(DISTINCT client_id, ', ' ORDER BY client_id) INTO t
      FROM client_platforms WHERE client_id LIKE 'CLI-RLS-ADS-%';
    IF k IS DISTINCT FROM t THEN
      RAISE EXCEPTION
        'PDT-ADS-SEMUA-KLIEN: client_platforms_select harus cermin clients_select — klaim %: klien [%] vs toko [%]',
        klaim, coalesce(k, '(nol)'), coalesce(t, '(nol)');
    END IF;
  END LOOP;
END $$;

-- Butir 6 secara eksplisit: Head Account BENAR-BENAR melihat toko.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-ACCL","division":"Account","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(DISTINCT client_id) FROM client_platforms WHERE client_id LIKE 'CLI-RLS-ADS-%') <> 3
  THEN RAISE EXCEPTION 'PDT-ADS-SEMUA-KLIEN: Head Account harus melihat toko seluruh klien (butir 6 — picker toko PDT terkunci)'; END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 46. PDT G1-01 — RLS variant A (default-deny, zero policy) vs variant B
--     (GRANT SELECT + Account-scoped policy) vs kelas ketiga (reference table
--     lintas-divisi, `USING (true)`).
--
--     Dua kelas diuji di sini: (a) `pdt_upload_batch`/`pdt_fact_shop_daily` —
--     AM pemilik klien, lead Account, Director/OD lihat; staf divisi lain
--     nol; (b) `pdt_parser_modul` — SIAPA PUN authenticated membaca (dropdown
--     "seluruh modul" G1-09), termasuk staf divisi yang tidak punya urusan
--     dengan klien mana pun. Kelas ketiga, `pdt_benchmark`/`pdt_usulan_katalog`
--     (variant A, nol GRANT sama sekali — bukan cuma nol policy), diuji di
--     §9 di atas bersama tabel internal lain: SELECT sebagai `authenticated`
--     gagal dengan `insufficient_privilege` SEBELUM RLS sempat dievaluasi,
--     bukan mengembalikan nol baris — dua kegagalan yang berbeda, dan §9
--     sudah punya pola yang benar untuk yang pertama.
-- ---------------------------------------------------------------------------
RESET ROLE;

INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                      sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
VALUES ('ZPDT-RLS-0001', 'PIC PDT RLS', 'Toko PDT RLS', 'Jakarta', 'https://example.test/pdt-rls',
        'Fashion', 0, 0, 'EMP-0001', 'EMP-0001', 'EMP-0002', 'SYSTEM');

INSERT INTO client_platforms (client_id, platform, active, created_by)
VALUES ('ZPDT-RLS-0001', 'TikTok Shop', true, 'SYSTEM');

-- id `client_platforms`/`pdt_upload_batch` bigint identity — diambil lewat subquery kunci
-- alami (client_id), bukan ditebak/di-hardcode (OVERRIDING SYSTEM VALUE tidak dipakai).
INSERT INTO pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai,
                               periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
SELECT 'ZPDT-RLS-0001', cp.id, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2026-11-30', 'EMP-0002'
  FROM client_platforms cp WHERE cp.client_id = 'ZPDT-RLS-0001';

INSERT INTO pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan)
SELECT b.client_platform_id, '2026-07-15', 'net', 'tiktok', b.id, 1, 1000000, 3
  FROM pdt_upload_batch b WHERE b.client_id = 'ZPDT-RLS-0001';

INSERT INTO pdt_parser_modul (kode, platform, nama_tampilan, tanda_tangan_kolom, baris_header_hint)
VALUES ('zpdt_rls_test_modul', 'tiktok', 'Modul Tes RLS PDT', '{}'::jsonb, 1);

SET LOCAL ROLE authenticated;

-- (a) AM pemilik toko (EMP-0002) melihat batch + fakta kliennya.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0002","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_upload_batch WHERE client_id = 'ZPDT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'pdt_upload_batch: AM pemilik klien harus melihat batch kliennya'; END IF;
  IF (SELECT count(*) FROM pdt_fact_shop_daily WHERE tanggal = '2026-07-15' AND gmv = 1000000) <> 1
  THEN RAISE EXCEPTION 'pdt_fact_shop_daily: AM pemilik klien harus melihat fakta kliennya'; END IF;
END $$;

-- Staf divisi LAIN, bukan pemilik, TIDAK melihat.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0004","division":"Ads","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_upload_batch WHERE client_id = 'ZPDT-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'pdt_upload_batch: staf divisi lain yang bukan pemilik tidak boleh melihat'; END IF;
  IF (SELECT count(*) FROM pdt_fact_shop_daily WHERE tanggal = '2026-07-15' AND gmv = 1000000) <> 0
  THEN RAISE EXCEPTION 'pdt_fact_shop_daily: staf divisi lain yang bukan pemilik tidak boleh melihat'; END IF;
END $$;

-- Lead Account (bukan pemilik baris) tetap melihat — divisi-wide.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-ACCLEAD","division":"Account","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_upload_batch WHERE client_id = 'ZPDT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'pdt_upload_batch: lead Account harus melihat seluruh batch divisinya'; END IF;
END $$;

-- Director membaca lintas-divisi.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0008","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_upload_batch WHERE client_id = 'ZPDT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'pdt_upload_batch: Director harus membaca lintas-divisi'; END IF;
END $$;

-- Klaim kosong ⇒ default deny.
SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_upload_batch WHERE client_id = 'ZPDT-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'pdt_upload_batch: klaim kosong harus melihat nol baris'; END IF;
END $$;

-- (b) pdt_parser_modul — reference table lintas-divisi, SIAPA PUN authenticated membaca.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0004","division":"Ads","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_parser_modul WHERE kode = 'zpdt_rls_test_modul') <> 1
  THEN RAISE EXCEPTION 'pdt_parser_modul: SIAPA PUN authenticated harus bisa membaca katalog modul (dropdown G1-09)'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 47. PDT G1-04 — RLS `storage.objects` bucket `pdt-raw` (migrasi
--     20261013010000). Ownership dari segmen path PERTAMA (client_id) lewat
--     `(storage.foldername(name))[1]` + `jwt_owns_client_am` yang SUDAH ADA
--     (bukan helper baru) — cermin persis `pdt_upload_batch_sel` §46. Fixture
--     memakai klien + batch ZPDT-RLS-0001 yang sudah diinsert di §46 di atas.
--     Baris `storage.objects` di sini murni METADATA (nol byte sungguhan
--     diunggah) — cukup untuk menguji predikat policy, bukan isi bucket.
-- ---------------------------------------------------------------------------
INSERT INTO storage.objects (bucket_id, name)
SELECT 'pdt-raw', b.client_id || '/' || b.client_platform_id || '/' || b.periode_selesai || '/' || b.id || '.zip'
  FROM pdt_upload_batch b WHERE b.client_id = 'ZPDT-RLS-0001';

SET LOCAL ROLE authenticated;

-- AM pemilik toko (EMP-0002) melihat objek kliennya.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0002","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'pdt-raw' AND name LIKE 'ZPDT-RLS-0001/%') <> 1
  THEN RAISE EXCEPTION 'storage.objects pdt-raw: AM pemilik klien harus melihat objek kliennya'; END IF;
END $$;

-- Staf divisi LAIN, bukan pemilik, TIDAK melihat.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0004","division":"Ads","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'pdt-raw' AND name LIKE 'ZPDT-RLS-0001/%') <> 0
  THEN RAISE EXCEPTION 'storage.objects pdt-raw: staf divisi lain yang bukan pemilik tidak boleh melihat'; END IF;
END $$;

-- Lead Account (bukan pemilik baris) tetap melihat — divisi-wide.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-ACCLEAD","division":"Account","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'pdt-raw' AND name LIKE 'ZPDT-RLS-0001/%') <> 1
  THEN RAISE EXCEPTION 'storage.objects pdt-raw: lead Account harus melihat objek divisinya'; END IF;
END $$;

-- Director membaca lintas-divisi.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0008","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'pdt-raw' AND name LIKE 'ZPDT-RLS-0001/%') <> 1
  THEN RAISE EXCEPTION 'storage.objects pdt-raw: Director harus membaca lintas-divisi'; END IF;
END $$;

-- Klaim kosong ⇒ default deny.
SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'pdt-raw' AND name LIKE 'ZPDT-RLS-0001/%') <> 0
  THEN RAISE EXCEPTION 'storage.objects pdt-raw: klaim kosong harus melihat nol baris'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 48. Product Exchange M3-B (migrasi 20261101010000) — RLS variant B untuk
--     px_sku_kategori/px_sku_eligibility (AM pemilik/lead Account/Director/OD),
--     dan justifikasi `USING(true)` di px_coverage_snapshot: agregat lintas
--     kategori/segmen TANPA data klien atau kreator — tidak ada baris di sini
--     yang identifiable ke satu klien, jadi membuka SELECT ke `authenticated`
--     bukan pelebaran akses (bukan "biar tes hijau" — lihat komentar migrasi).
-- ---------------------------------------------------------------------------
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                      sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
VALUES ('ZPX-RLS-0001', 'PIC PX RLS', 'Toko PX RLS', 'Jakarta', 'https://example.test/px-rls',
        'Fashion', 0, 0, 'EMP-0001', 'EMP-0001', 'EMP-0002', 'SYSTEM');
INSERT INTO client_platforms (client_id, platform, active, shop_id, created_by)
VALUES ('ZPX-RLS-0001', 'TikTok Shop', true, 'shop-zpx-rls', 'SYSTEM');
INSERT INTO px_sku_kategori (client_platform_id, platform_product_id, level2_category, dikonfirmasi_oleh)
SELECT cp.id, 'ZPX-PRODUK-0001', 'Sepatu Wanita', 'EMP-0002'
  FROM client_platforms cp WHERE cp.client_id = 'ZPX-RLS-0001';
INSERT INTO px_sku_eligibility (client_platform_id, platform_product_id, versi_policy, verdict, lapis_gagal)
SELECT cp.id, 'ZPX-PRODUK-0001', 1, 'volume_kurang', 2
  FROM client_platforms cp WHERE cp.client_id = 'ZPX-RLS-0001';
INSERT INTO px_coverage_snapshot (batch_key, snapshot_at, level2_category, price_segment,
                                   creator_count, total_slots_available, total_proven_gmv, status)
VALUES ('zpx-rls-batch-0001', now(), 'Sepatu Wanita', 'mid', 7, 19, 1284000000.00, 'covered');

-- Tabel-tabel ini BARU (migrasi 20261101010000) dan hanya diisi di §48 —
-- `count(*)` TANPA WHERE aman menyimpulkan "baris fixture ini terlihat atau
-- tidak" untuk seluruh transaksi tes. WHERE client_platform_id=<id> DIHINDARI
-- SENGAJA: `client_platforms_select` (baseline RLS) sendiri TIDAK punya
-- lengan lead (`jwt_can_read_all() OR created_by=jwt_employee_id() OR
-- jwt_owns_client(client_id)`), jadi sub-select id lewat tabel itu di bawah
-- klaim lead Account balik nol baris — bukan px_sku_kategori/px_sku_eligibility
-- yang salah, tapi lookup id-nya sendiri kena RLS induk lebih dulu.
SET LOCAL ROLE authenticated;

-- AM pemilik toko melihat kategori/eligibility kliennya.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0002","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM px_sku_kategori) <> 1
  THEN RAISE EXCEPTION 'px_sku_kategori: AM pemilik klien harus melihat kategori kliennya'; END IF;
  IF (SELECT count(*) FROM px_sku_eligibility) <> 1
  THEN RAISE EXCEPTION 'px_sku_eligibility: AM pemilik klien harus melihat verdict kliennya'; END IF;
END $$;

-- Staf divisi lain, bukan pemilik, TIDAK melihat.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0004","division":"Ads","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM px_sku_kategori) <> 0
  THEN RAISE EXCEPTION 'px_sku_kategori: staf divisi lain yang bukan pemilik tidak boleh melihat'; END IF;
  IF (SELECT count(*) FROM px_sku_eligibility) <> 0
  THEN RAISE EXCEPTION 'px_sku_eligibility: staf divisi lain yang bukan pemilik tidak boleh melihat'; END IF;
END $$;

-- Lead Account (divisi-wide) dan Director (lintas-divisi) tetap melihat.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-ACCLEAD","division":"Account","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM px_sku_kategori) <> 1
  THEN RAISE EXCEPTION 'px_sku_kategori: lead Account harus melihat divisinya'; END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0008","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM px_sku_eligibility) <> 1
  THEN RAISE EXCEPTION 'px_sku_eligibility: Director harus membaca lintas-divisi'; END IF;
END $$;

-- Klaim kosong ⇒ default deny untuk keduanya.
SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM px_sku_kategori) <> 0
  THEN RAISE EXCEPTION 'px_sku_kategori: klaim kosong harus melihat nol baris'; END IF;
  IF (SELECT count(*) FROM px_sku_eligibility) <> 0
  THEN RAISE EXCEPTION 'px_sku_eligibility: klaim kosong harus melihat nol baris'; END IF;
END $$;

-- px_coverage_snapshot: `USING(true)` — SIAPA PUN authenticated membaca, TERMASUK
-- staf divisi yang sama sekali tidak berhubungan dengan klien manapun di atas
-- (agregat lintas kategori/segmen, nol data klien/kreator).
DO $$ BEGIN
  IF (SELECT count(*) FROM px_coverage_snapshot WHERE batch_key = 'zpx-rls-batch-0001') <> 1
  THEN RAISE EXCEPTION 'px_coverage_snapshot: siapa pun authenticated harus membaca snapshot agregat (USING(true), justifikasi komentar migrasi)'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 49. Angka & alasan NEGOSIASI untuk Head Sales (migrasi 20261110010000,
--     feedback lapangan pemilik 2026-09-16).
--
--     Yang dijaga di sini adalah satu invarian, bukan lima policy: SIAPA PUN
--     YANG BOLEH MELIHAT ATTEMPT HARUS BOLEH MELIHAT ANGKA DAN ALASAN YANG
--     MENEMPEL PADANYA. Kalau kelima policy anak tidak dikembarkan dengan
--     `prospect_attempts_select`, Head Sales melihat KARTU negosiasi timnya di
--     `/persetujuan` tapi `proposals: []` dan `qualified_form: null` — 200,
--     hijau, tanpa error, dan ia menekan Setujui/Tolak tanpa satu angka pun.
--     Itulah persis bug yang dilaporkan pemilik, dan alasan tes ini ada.
--
--     Dicek EKSPLISIT sampai ke KOLOM (bukan sekadar count baris): nominal
--     (`proposed_price`, `harga_standar`) dan alasan (`alasan_nego`) harus
--     benar-benar terbaca oleh Head — baris yang terlihat tapi kolomnya NULL
--     tetap layar kosong bagi yang memutuskan.
--
--     Enam arah per tabel: pemilik attempt LIHAT, Head sedivisi LIHAT, sales
--     lain TIDAK, lead divisi lain TIDAK, Director LIHAT, klaim kosong TIDAK.
-- ---------------------------------------------------------------------------

INSERT INTO leads (id, lead_name, phone_number, phone_norm, source, origin_division,
                   record_status, created_by)
VALUES ('LEAD-RLS-NEG1', 'rls fixture negosiasi', '08120000002', '8120000002', 'Leads - Socmed',
        'Sales', 'active', 'EMP-RLS-SLSN');
INSERT INTO prospect_attempts (id, lead_id, owner_employee_id, status, created_by)
VALUES ('PRSP-RLS-NEG1', 'LEAD-RLS-NEG1', 'EMP-RLS-SLSN',
        'Negotiation - Pending Approval', 'EMP-RLS-SLSN');
INSERT INTO qualified_forms (attempt_id, lead_id, nama_pic, toko, kota, link_toko, kategori,
                             gmv_baseline, target_gmv, platform, created_by)
VALUES ('PRSP-RLS-NEG1', 'LEAD-RLS-NEG1', 'rls pic', 'Toko RLS', 'Bandung',
        'https://shopee.co.id/tokorls', 'Fashion', 10000000, 25000000, 'Shopee',
        'EMP-RLS-SLSN');
INSERT INTO qualified_form_services (attempt_id, master_service_id, master_version_no, name,
                                     standard_price, subtotal, commission_rule, platform,
                                     created_by)
VALUES ('PRSP-RLS-NEG1', 'MSV-RLS-0001', 1, 'Shopee Rating Optimization',
        750000, 750000, '0% of standard price', 'Shopee', 'EMP-RLS-SLSN');
INSERT INTO negotiation_proposals (id, attempt_id, version_no, proposed_by, alasan_nego, created_by)
VALUES ('NEG-RLS-0001', 'PRSP-RLS-NEG1', 1, 'EMP-RLS-SLSN',
        'karena harga yg tertera berbeda 100x co rp 1.500.000', 'EMP-RLS-SLSN');
INSERT INTO negotiation_proposal_lines (proposal_id, master_service_id, proposed_price,
                                        harga_standar, commission_rule, platform, created_by)
VALUES ('NEG-RLS-0001', 'MSV-RLS-0001', 1500000, 750000, '0% of standard price', 'Shopee',
        'EMP-RLS-SLSN');
INSERT INTO prospect_attempt_nq_reasons (attempt_id, reason, created_by)
VALUES ('PRSP-RLS-NEG1', 'Budget tidak cukup', 'EMP-RLS-SLSN');

SET LOCAL ROLE authenticated;

-- Pemilik attempt (pengaju) melihat pengajuannya sendiri — kontrol dasar.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSN","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM negotiation_proposals WHERE id='NEG-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS negotiation_proposals: pengaju harus melihat proposalnya sendiri'; END IF;
  IF (SELECT count(*) FROM negotiation_proposal_lines WHERE proposal_id='NEG-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS negotiation_proposal_lines: pengaju harus melihat baris harganya sendiri'; END IF;
END $$;

-- ★ REGRESI UTAMA: Head Sales sedivisi membaca SELURUH paket keputusan.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLDN","division":"Sales","level":"spv"}}', true);
DO $$
DECLARE
  v_proposed numeric;
  v_standar  numeric;
  v_alasan   text;
BEGIN
  -- Nominal: baris harganya harus ada DAN kolom angkanya harus terbaca.
  SELECT npl.proposed_price, npl.harga_standar
    INTO v_proposed, v_standar
    FROM negotiation_proposal_lines npl WHERE npl.proposal_id='NEG-RLS-0001';
  IF v_proposed IS DISTINCT FROM 1500000.00 OR v_standar IS DISTINCT FROM 750000.00
  THEN RAISE EXCEPTION
    'RLS negotiation_proposal_lines: Head Sales harus membaca NOMINAL negosiasi timnya (proposed=%, standar=%) — ini yang dipakai menerima/menolak',
    v_proposed, v_standar; END IF;

  -- Alasan: pengaju WAJIB mengisinya (F-4), jadi Head tidak boleh melihat NULL.
  SELECT np.alasan_nego INTO v_alasan
    FROM negotiation_proposals np WHERE np.id='NEG-RLS-0001';
  IF v_alasan IS NULL OR v_alasan = ''
  THEN RAISE EXCEPTION
    'RLS negotiation_proposals: Head Sales harus membaca ALASAN negosiasi (alasan_nego), bukan NULL'; END IF;

  -- Konteks keputusan: snapshot Qualified + baris layanannya.
  IF (SELECT count(*) FROM qualified_forms WHERE attempt_id='PRSP-RLS-NEG1') <> 1
  THEN RAISE EXCEPTION 'RLS qualified_forms: Head Sales harus membaca snapshot Qualified timnya'; END IF;
  IF (SELECT count(*) FROM qualified_form_services WHERE attempt_id='PRSP-RLS-NEG1') <> 1
  THEN RAISE EXCEPTION 'RLS qualified_form_services: Head Sales harus membaca baris layanan snapshot Qualified timnya'; END IF;
  IF (SELECT count(*) FROM prospect_attempt_nq_reasons WHERE attempt_id='PRSP-RLS-NEG1') <> 1
  THEN RAISE EXCEPTION 'RLS prospect_attempt_nq_reasons: Head Sales harus membaca alasan Not Qualified timnya'; END IF;
END $$;

-- Kontrol negatif 1: sales LAIN (bukan pengaju, bukan pemilik attempt) tetap buta.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS8","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM negotiation_proposals WHERE id='NEG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS negotiation_proposals: sales lain TIDAK boleh melihat negosiasi rekannya'; END IF;
  IF (SELECT count(*) FROM negotiation_proposal_lines WHERE proposal_id='NEG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS negotiation_proposal_lines: sales lain TIDAK boleh melihat nominal rekannya'; END IF;
  IF (SELECT count(*) FROM qualified_forms WHERE attempt_id='PRSP-RLS-NEG1') <> 0
  THEN RAISE EXCEPTION 'RLS qualified_forms: sales lain TIDAK boleh melihat snapshot rekannya'; END IF;
  IF (SELECT count(*) FROM qualified_form_services WHERE attempt_id='PRSP-RLS-NEG1') <> 0
  THEN RAISE EXCEPTION 'RLS qualified_form_services: sales lain TIDAK boleh melihat layanan rekannya'; END IF;
  IF (SELECT count(*) FROM prospect_attempt_nq_reasons WHERE attempt_id='PRSP-RLS-NEG1') <> 0
  THEN RAISE EXCEPTION 'RLS prospect_attempt_nq_reasons: sales lain TIDAK boleh melihat alasan NQ rekannya'; END IF;
END $$;

-- Kontrol negatif 2: lead divisi LAIN tidak — arm divisi memakai origin lead-nya,
-- jadi pelebaran ini tidak pernah menjadi "semua lead melihat semua harga".
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE9","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM negotiation_proposals WHERE id='NEG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS negotiation_proposals: lead divisi lain TIDAK boleh melihat negosiasi Sales'; END IF;
  IF (SELECT count(*) FROM negotiation_proposal_lines WHERE proposal_id='NEG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS negotiation_proposal_lines: lead divisi lain TIDAK boleh melihat nominal Sales'; END IF;
  IF (SELECT count(*) FROM qualified_forms WHERE attempt_id='PRSP-RLS-NEG1') <> 0
  THEN RAISE EXCEPTION 'RLS qualified_forms: lead divisi lain TIDAK boleh melihat snapshot Sales'; END IF;
END $$;

-- Kontrol positif: Director (oversight) selalu melihat.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM negotiation_proposals WHERE id='NEG-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS negotiation_proposals: Director harus membaca semua'; END IF;
  IF (SELECT count(*) FROM negotiation_proposal_lines WHERE proposal_id='NEG-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS negotiation_proposal_lines: Director harus membaca semua'; END IF;
END $$;

-- Klaim kosong ⇒ default deny (helper mengembalikan NULL, bukan true).
SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM negotiation_proposals WHERE id='NEG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS negotiation_proposals: klaim kosong harus melihat nol baris'; END IF;
  IF (SELECT count(*) FROM negotiation_proposal_lines WHERE proposal_id='NEG-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS negotiation_proposal_lines: klaim kosong harus melihat nol baris'; END IF;
  IF (SELECT count(*) FROM qualified_forms WHERE attempt_id='PRSP-RLS-NEG1') <> 0
  THEN RAISE EXCEPTION 'RLS qualified_forms: klaim kosong harus melihat nol baris'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 50. M21 Tugas Grok Bot (`grok_tasks` + 7 tabel anak, migrasi 20261224010000).
--
--     Policy `grok_tasks_select` punya EMPAT arm (read-all | lead divisi beku |
--     pembuat | kolaborator via helper `jwt_is_grok_member`). Setiap arm sempit
--     dibuktikan terpisah, plus KONTROL NEGATIF (staff lain, lead divisi lain,
--     klaim kosong) — tanpa itu policy `USING (true)` juga lolos. Tabel anak
--     menumpang lewat EXISTS; satu anak (`grok_messages`) dicek mewakili pola.
--     `anon` tidak punya hak apa pun; `authenticated` hanya SELECT.
-- ---------------------------------------------------------------------------
INSERT INTO grok_tasks (id, judul, instruksi, status, created_by, division)
VALUES ('GBT-RLS-0001', 'rls grok', 'rls', '[Antre]', 'EMP-RLS-SLS1', 'Sales');
INSERT INTO grok_task_members (task_id, employee_id, added_by)
VALUES ('GBT-RLS-0001', 'EMP-RLS-CRE1', 'EMP-RLS-SLS1');
INSERT INTO grok_messages (task_id, seq, peran, jenis, isi, created_by)
VALUES ('GBT-RLS-0001', 1, 'sistem', 'sistem', 'rls', 'SISTEM');

DO $$ BEGIN
  IF has_table_privilege('anon', 'grok_tasks', 'SELECT') OR has_table_privilege('anon', 'grok_messages', 'SELECT')
  THEN RAISE EXCEPTION 'RLS grok_*: anon must hold NO privilege'; END IF;
  IF NOT has_table_privilege('authenticated', 'grok_tasks', 'SELECT')
  THEN RAISE EXCEPTION 'RLS grok_tasks: authenticated needs GRANT SELECT (readAsActor)'; END IF;
  IF has_table_privilege('authenticated', 'grok_tasks', 'INSERT') OR has_table_privilege('authenticated', 'grok_messages', 'UPDATE')
  THEN RAISE EXCEPTION 'RLS grok_*: authenticated must not write (service-role only)'; END IF;
END $$;

SET LOCAL ROLE authenticated;

-- (a) pembuat (staff Sales).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLS1","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM grok_tasks WHERE id='GBT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS grok_tasks: creator must read their task'; END IF;
  IF (SELECT count(*) FROM grok_messages WHERE task_id='GBT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS grok_messages: child rows follow the parent'; END IF;
END $$;

-- (b) kolaborator — staff CREATIVE, bukan pembuat, bukan lead.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE1","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM grok_tasks WHERE id='GBT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS grok_tasks: collaborator must read the task'; END IF;
END $$;

-- (c) lead divisi beku (Sales).
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM grok_tasks WHERE id='GBT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS grok_tasks: division lead must read their division task'; END IF;
END $$;

-- (d) KONTROL NEGATIF — lead divisi lain, lalu klaim kosong.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRELEAD","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM grok_tasks WHERE id='GBT-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS grok_tasks: a lead of ANOTHER division must read ZERO'; END IF;
  IF (SELECT count(*) FROM grok_messages WHERE task_id='GBT-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS grok_messages: hidden parent ⇒ hidden children'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM grok_tasks WHERE id='GBT-RLS-0001') <> 0
  THEN RAISE EXCEPTION 'RLS grok_tasks: empty claims must read zero'; END IF;
END $$;

-- (e) Director membaca semua.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-DIR","director":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM grok_tasks WHERE id='GBT-RLS-0001') <> 1
  THEN RAISE EXCEPTION 'RLS grok_tasks: Director must read all'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 51. PDT-SALES-BACA (migrasi 20261228010000, permintaan Cena/Sales disetujui
--     pemilik 2026-11-19) — Sales PIC klien MEMBACA laporan PDT kliennya
--     sendiri (kiriman + narasi + status publikasi), read-only. Sales yang
--     bukan PIC klien itu, Sales PIC dengan klaim divisi lain, lead Sales
--     tanpa ikatan PIC, dan klaim kosong melihat NOL baris. Tabel fakta
--     mentah tetap tertutup bagi Sales (kontrol: pdt_fact_shop_daily).
-- ---------------------------------------------------------------------------
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                      sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
VALUES ('ZPDT-RLS-SLS1', 'PIC Sales 1', 'Toko Sales 1', 'Bandung', 'https://example.test/sls1',
        'Fashion', 0, 0, 'EMP-0001', 'EMP-0001', 'EMP-0002', 'SYSTEM'),
       ('ZPDT-RLS-SLS2', 'PIC Sales 2', 'Toko Sales 2', 'Bandung', 'https://example.test/sls2',
        'Fashion', 0, 0, 'EMP-0003', 'EMP-0003', 'EMP-0002', 'SYSTEM');

INSERT INTO client_platforms (client_id, platform, active, created_by)
VALUES ('ZPDT-RLS-SLS1', 'Shopee', true, 'SYSTEM'),
       ('ZPDT-RLS-SLS2', 'Shopee', true, 'SYSTEM');

INSERT INTO pdt_laporan_kiriman (client_platform_id, periode_mulai, periode_selesai, payload, parser_versi, dikirim_oleh)
SELECT cp.id, '2026-07-01', '2026-07-31', '{"schema":"zpdt-rls-sales"}'::jsonb, 1, 'EMP-0002'
  FROM client_platforms cp WHERE cp.client_id IN ('ZPDT-RLS-SLS1', 'ZPDT-RLS-SLS2');

INSERT INTO pdt_laporan_insight (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi,
                                 rekomendasi_sedang, outlook, indikator, tahap_narasi, ditulis_oleh)
SELECT k.id, 0, 'mesin', 'ringkasan', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'outlook', '[]'::jsonb, NULL, 'EMP-0002'
  FROM pdt_laporan_kiriman k JOIN client_platforms cp ON cp.id = k.client_platform_id
 WHERE cp.client_id IN ('ZPDT-RLS-SLS1', 'ZPDT-RLS-SLS2');

INSERT INTO pdt_laporan_publikasi (kiriman_id, status, insight_revisi)
SELECT k.id, '[Draf]', 0
  FROM pdt_laporan_kiriman k JOIN client_platforms cp ON cp.id = k.client_platform_id
 WHERE cp.client_id IN ('ZPDT-RLS-SLS1', 'ZPDT-RLS-SLS2');

SET LOCAL ROLE authenticated;

-- (a) Sales PIC (EMP-0001) melihat laporan klien MILIKNYA saja — bukan klien Sales lain.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0001","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman k JOIN client_platforms cp ON cp.id = k.client_platform_id
       WHERE cp.client_id = 'ZPDT-RLS-SLS1') <> 1
  THEN RAISE EXCEPTION 'PDT-SALES-BACA pdt_laporan_kiriman: Sales PIC harus melihat laporan kliennya sendiri'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 1
  THEN RAISE EXCEPTION 'PDT-SALES-BACA pdt_laporan_kiriman: Sales PIC TIDAK boleh melihat laporan klien Sales lain'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_insight i JOIN pdt_laporan_kiriman k ON k.id = i.kiriman_id
       WHERE k.payload->>'schema' = 'zpdt-rls-sales') <> 1
  THEN RAISE EXCEPTION 'PDT-SALES-BACA pdt_laporan_insight: Sales PIC harus melihat narasi kliennya saja (tepat 1)'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_publikasi p JOIN pdt_laporan_kiriman k ON k.id = p.kiriman_id
       WHERE k.payload->>'schema' = 'zpdt-rls-sales') <> 1
  THEN RAISE EXCEPTION 'PDT-SALES-BACA pdt_laporan_publikasi: Sales PIC harus melihat status kliennya saja (tepat 1)'; END IF;
  -- Fakta mentah TETAP tertutup bagi Sales (laporan dirakit di server sesudah gerbang domain).
  IF (SELECT count(*) FROM pdt_fact_shop_daily) <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA: Sales tidak boleh membaca fakta mentah pdt_fact_shop_daily'; END IF;
END $$;

-- (b) Sales PIC klien KEDUA (EMP-0003 berklaim Sales) hanya melihat klien kedua.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0003","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman k JOIN client_platforms cp ON cp.id = k.client_platform_id
       WHERE cp.client_id = 'ZPDT-RLS-SLS2') <> 1
     OR (SELECT count(*) FROM pdt_laporan_kiriman k JOIN client_platforms cp ON cp.id = k.client_platform_id
       WHERE cp.client_id = 'ZPDT-RLS-SLS1') <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA: isolasi antar Sales PIC bocor'; END IF;
END $$;

-- (c) Kontrol negatif: Sales yang bukan PIC, employee_id PIC tapi klaim divisi lain,
--     lead Sales tanpa ikatan PIC.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SLS-LAIN","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 0
     OR (SELECT count(*) FROM pdt_laporan_insight) <> 0
     OR (SELECT count(*) FROM pdt_laporan_publikasi) <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA: Sales yang BUKAN Sales PIC harus melihat nol laporan'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0001","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA: arm Sales PIC hanya berlaku untuk klaim divisi Sales'; END IF;
END $$;

-- Sejak 2026-12-17 (PDT-SALES-BACA-SPV) SPV Sales membaca semua klien (lihat 51b);
-- yang tetap NOL adalah Lead Sales (cakupan TIM, bukan se-divisi) tanpa ikatan PIC.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SLSLEAD","division":"Sales","level":"lead"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA: lead Sales tanpa ikatan PIC tidak mendapat arm divisi-wide'; END IF;
END $$;

-- (d) AM pemilik tetap melihat keduanya (regresi arm lama), klaim kosong nol.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0002","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 2
  THEN RAISE EXCEPTION 'PDT-SALES-BACA: arm AM pemilik pdt_laporan_kiriman_sel tidak boleh hilang'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA: klaim kosong harus melihat nol laporan'; END IF;
END $$;

-- (e) PDT-SALES-BACA-SPV (migrasi 20270101120000, keputusan pemilik 2026-12-17) —
--     SPV Sales dan Sales Admin membaca laporan SEMUA klien (kiriman + narasi +
--     status publikasi), read-only. Staf Sales biasa tetap hanya klien PIC-nya;
--     SPV divisi lain tetap nol; tidak ada policy tulis.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPVSLS","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 2
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV pdt_laporan_kiriman: SPV Sales (bukan PIC) harus melihat laporan semua klien (2)'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_insight i JOIN pdt_laporan_kiriman k ON k.id = i.kiriman_id
       WHERE k.payload->>'schema' = 'zpdt-rls-sales') <> 2
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV pdt_laporan_insight: SPV Sales harus melihat narasi semua klien (2)'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_publikasi p JOIN pdt_laporan_kiriman k ON k.id = p.kiriman_id
       WHERE k.payload->>'schema' = 'zpdt-rls-sales') <> 2
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV pdt_laporan_publikasi: SPV Sales harus melihat status semua klien (2)'; END IF;
  IF (SELECT count(*) FROM pdt_fact_shop_daily) <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: SPV Sales tidak boleh membaca fakta mentah pdt_fact_shop_daily'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SLSADM","division":"Sales","level":"staff","sales_admin":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 2
     OR (SELECT count(*) FROM pdt_laporan_insight i JOIN pdt_laporan_kiriman k ON k.id = i.kiriman_id
          WHERE k.payload->>'schema' = 'zpdt-rls-sales') <> 2
     OR (SELECT count(*) FROM pdt_laporan_publikasi p JOIN pdt_laporan_kiriman k ON k.id = p.kiriman_id
          WHERE k.payload->>'schema' = 'zpdt-rls-sales') <> 2
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: Sales Admin (bukan PIC) harus melihat laporan semua klien'; END IF;
  IF (SELECT count(*) FROM pdt_fact_shop_daily) <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: Sales Admin tidak boleh membaca fakta mentah pdt_fact_shop_daily'; END IF;
END $$;

-- SPV multi-divisi (utama KOL + tambahan Sales) = SPV Sales asli; SPV Creative murni = nol.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPVMULTI","division":"KOL","level":"spv","spv_divisi_tambahan":["Sales"]}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 2
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: SPV multi-divisi yang membawa Sales harus melihat laporan semua klien'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPVCRE","division":"Creative","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 0
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: SPV Creative tidak boleh melihat laporan PDT klien'; END IF;
END $$;

-- Staf Sales biasa: klien PIC sendiri ya (1), klien Sales lain tidak.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-0001","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 1
  THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: staf Sales biasa tetap hanya klien PIC-nya (1)'; END IF;
END $$;

-- Tetap read-only: SPV Sales dan Sales Admin tidak bisa menulis/mengubah laporan.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPVSLS","division":"Sales","level":"spv"}}', true);
DO $$
DECLARE v_baris int;
BEGIN
  BEGIN
    UPDATE pdt_laporan_publikasi SET status = '[Terbit]'
     WHERE kiriman_id IN (SELECT id FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales');
    GET DIAGNOSTICS v_baris = ROW_COUNT;
    IF v_baris <> 0 THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: SPV Sales TIDAK boleh mengubah status publikasi'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO pdt_laporan_kiriman (client_platform_id, periode_mulai, periode_selesai, payload, parser_versi, dikirim_oleh)
    SELECT cp.id, '2026-08-01', '2026-08-31', '{"schema":"zpdt-rls-sales-tulis"}'::jsonb, 1, 'EMP-RLS-SPVSLS'
      FROM client_platforms cp WHERE cp.client_id = 'ZPDT-RLS-SLS1';
    RAISE EXCEPTION 'PDT-SALES-BACA-SPV: SPV Sales TIDAK boleh menulis kiriman laporan';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SLSADM","division":"Sales","level":"staff","sales_admin":true}}', true);
DO $$
DECLARE v_baris int;
BEGIN
  BEGIN
    UPDATE pdt_laporan_publikasi SET status = '[Terbit]'
     WHERE kiriman_id IN (SELECT id FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales');
    GET DIAGNOSTICS v_baris = ROW_COUNT;
    IF v_baris <> 0 THEN RAISE EXCEPTION 'PDT-SALES-BACA-SPV: Sales Admin TIDAK boleh mengubah status publikasi'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

RESET ROLE;

-- (f) PDT-LEAD-TIM-BACA (migrasi 20270101160000, policy *_lead_tim) — Lead Account
--     (level lead, cakupan TIM lead_team_members) MEMBACA laporan klien yang
--     dipegang anggota timnya (kiriman + narasi + status publikasi),
--     read-only. Klien luar tim = 0, fakta mentah = 0, Lead divisi lain = 0,
--     tulis/ubah publikasi ditolak.
INSERT INTO employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
  ('EMP-P51-LEAD', 'p51 lead acc', 'p51.lead@example.test', 'ACCOUNT', 'P51 ACC', true, 'SYSTEM'),
  ('EMP-P51-AM',   'p51 am tim',   'p51.am@example.test',   'ACCOUNT', 'P51 ACC', true, 'SYSTEM'),
  ('EMP-P51-AMX',  'p51 am lain',  'p51.amx@example.test',  'ACCOUNT', 'P51 ACC', true, 'SYSTEM');
INSERT INTO lead_team_members (lead_employee_id, member_employee_id, aktif, created_by) VALUES
  ('EMP-P51-LEAD', 'EMP-P51-AM', true, 'SYSTEM');
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                     sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
VALUES ('ZPDT-RLS-LT1', 'PIC LT 1', 'Toko Tim Lead', 'Bandung', 'https://example.test/lt1',
        'Fashion', 0, 0, 'EMP-P51-SLS', 'EMP-P51-SLS', 'EMP-P51-AM', 'SYSTEM'),
       ('ZPDT-RLS-LT2', 'PIC LT 2', 'Toko Luar Tim', 'Bandung', 'https://example.test/lt2',
        'Fashion', 0, 0, 'EMP-P51-SLS', 'EMP-P51-SLS', 'EMP-P51-AMX', 'SYSTEM');
INSERT INTO client_platforms (client_id, platform, active, created_by)
VALUES ('ZPDT-RLS-LT1', 'Shopee', true, 'SYSTEM'),
       ('ZPDT-RLS-LT2', 'Shopee', true, 'SYSTEM');
INSERT INTO pdt_laporan_kiriman (client_platform_id, periode_mulai, periode_selesai, payload, parser_versi, dikirim_oleh)
SELECT cp.id, '2026-07-01', '2026-07-31', '{"schema":"zpdt-rls-leadtim"}'::jsonb, 1, 'EMP-0002'
  FROM client_platforms cp WHERE cp.client_id IN ('ZPDT-RLS-LT1', 'ZPDT-RLS-LT2');
INSERT INTO pdt_laporan_insight (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi,
                                 rekomendasi_sedang, outlook, indikator, tahap_narasi, ditulis_oleh)
SELECT k.id, 0, 'mesin', 'ringkasan', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'outlook', '[]'::jsonb, NULL, 'EMP-0002'
  FROM pdt_laporan_kiriman k WHERE k.payload->>'schema' = 'zpdt-rls-leadtim';
INSERT INTO pdt_laporan_publikasi (kiriman_id, status, insight_revisi)
SELECT k.id, '[Draf]', 0 FROM pdt_laporan_kiriman k WHERE k.payload->>'schema' = 'zpdt-rls-leadtim';

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-P51-LEAD","division":"Account","level":"lead"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman k JOIN client_platforms cp ON cp.id = k.client_platform_id
       WHERE cp.client_id = 'ZPDT-RLS-LT1') <> 1
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA pdt_laporan_kiriman: Lead Account harus melihat laporan klien anggota timnya'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-leadtim') <> 1
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA pdt_laporan_kiriman: Lead Account TIDAK boleh melihat laporan klien luar timnya'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-sales') <> 0
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA pdt_laporan_kiriman: Lead Account tidak mendapat arm se-divisi'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_insight i JOIN pdt_laporan_kiriman k ON k.id = i.kiriman_id
       WHERE k.payload->>'schema' = 'zpdt-rls-leadtim') <> 1
     OR (SELECT count(*) FROM pdt_laporan_insight) <> 1
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA pdt_laporan_insight: Lead Account harus melihat narasi klien timnya saja (tepat 1)'; END IF;
  IF (SELECT count(*) FROM pdt_laporan_publikasi p JOIN pdt_laporan_kiriman k ON k.id = p.kiriman_id
       WHERE k.payload->>'schema' = 'zpdt-rls-leadtim') <> 1
     OR (SELECT count(*) FROM pdt_laporan_publikasi) <> 1
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA pdt_laporan_publikasi: Lead Account harus melihat status klien timnya saja (tepat 1)'; END IF;
  IF (SELECT count(*) FROM pdt_fact_shop_daily) <> 0
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA: Lead Account tidak boleh membaca fakta mentah pdt_fact_shop_daily'; END IF;
END $$;

-- Tetap read-only: Lead Account tidak bisa mengubah publikasi atau menulis kiriman/narasi.
DO $$
DECLARE v_baris int;
BEGIN
  BEGIN
    UPDATE pdt_laporan_publikasi SET status = '[Terbit]'
     WHERE kiriman_id IN (SELECT id FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-leadtim');
    GET DIAGNOSTICS v_baris = ROW_COUNT;
    IF v_baris <> 0 THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA: Lead Account TIDAK boleh mengubah status publikasi'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO pdt_laporan_kiriman (client_platform_id, periode_mulai, periode_selesai, payload, parser_versi, dikirim_oleh)
    SELECT cp.id, '2026-08-01', '2026-08-31', '{"schema":"zpdt-rls-leadtim-tulis"}'::jsonb, 1, 'EMP-P51-LEAD'
      FROM client_platforms cp WHERE cp.client_id = 'ZPDT-RLS-LT1';
    RAISE EXCEPTION 'PDT-LEAD-TIM-BACA: Lead Account TIDAK boleh menulis kiriman laporan';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO pdt_laporan_insight (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi,
                                     rekomendasi_sedang, outlook, indikator, tahap_narasi, ditulis_oleh)
    SELECT k.id, 1, 'am', 'x', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'o', '[]'::jsonb, NULL, 'EMP-P51-LEAD'
      FROM pdt_laporan_kiriman k WHERE k.payload->>'schema' = 'zpdt-rls-leadtim';
    RAISE EXCEPTION 'PDT-LEAD-TIM-BACA: Lead Account TIDAK boleh menulis narasi';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- Lead divisi lain (Creative) dengan employee_id & tim yang sama: nol.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-P51-LEAD","division":"Creative","level":"lead"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-leadtim') <> 0
     OR (SELECT count(*) FROM pdt_laporan_insight) <> 0
     OR (SELECT count(*) FROM pdt_laporan_publikasi) <> 0
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA: arm tim Lead hanya untuk klaim divisi Account'; END IF;
END $$;

-- Staff Account ber-employee_id sama (bukan lead) tidak mendapat arm tim.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-P51-LEAD","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pdt_laporan_kiriman WHERE payload->>'schema' = 'zpdt-rls-leadtim') <> 0
  THEN RAISE EXCEPTION 'PDT-LEAD-TIM-BACA: arm tim hanya untuk level lead'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 52. BRIDGE-DP (migrasi 20261229010000, keputusan pemilik 2026-11-04 opsi b)
--     — Finance (staff maupun lead) membaca `client_external_billing` untuk
--     follow-up klien MEAGO yang diteruskan saat baru DP. Preseden O41: arm
--     lead-saja memberi Finance staff daftar KOSONG tanpa error. Kontrol
--     negatif: staff divisi lain yang tidak memiliki klien tetap nol baris.
-- ---------------------------------------------------------------------------
RESET ROLE;

INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline,
                     target_gmv, sales_pic_id, commission_payment_pic_id, created_by)
VALUES ('CLI-RLS-DP', 'PIC DP', 'Toko DP', 'Bandung', 'http://x/dp', 'Dining', 0, 0,
        'EMP-RLS-OWNER', 'EMP-RLS-OWNER', 'EMP-RLS-OWNER');

INSERT INTO client_external_billing
  (client_id, sumber, external_deal_code, external_trx_ref, bentuk_kerjasama, nilai,
   diverifikasi_pada, dilaporkan_oleh, persen_terbayar_saat_diteruskan, nominal_terbayar_saat_diteruskan)
VALUES ('CLI-RLS-DP', 'meago', 'DEAL-RLS-DP', 'TRX-RLS-DP', 'Berbayar', 15000000,
        now(), 'EMP-RLS-SLS1', 30.0, 4500000);

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-FIN1","division":"Finance","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM client_external_billing WHERE client_id='CLI-RLS-DP') <> 1
  THEN RAISE EXCEPTION 'RLS client_external_billing: Finance STAFF harus membaca baris follow-up DP (BRIDGE-DP, preseden O41)'; END IF;
  IF (SELECT count(*) FROM clients WHERE id='CLI-RLS-DP') <> 1
  THEN RAISE EXCEPTION 'RLS clients: Finance harus membaca klien yang ia follow-up (nama toko di daftar belum lunas)'; END IF;
END $$;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-CRE9","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM client_external_billing WHERE client_id='CLI-RLS-DP') <> 0
  THEN RAISE EXCEPTION 'RLS client_external_billing: staff divisi lain yang tidak memiliki klien TIDAK boleh membaca atestasi pembayaran'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 53. SALES-ADMIN (migrasi 20261230010000, DECISIONS 2026-11-24) — layered
--     `sales_admin` membaca SELURUH clients / client_platforms / contracts,
--     dan TIDAK lebih. Kontrol negatif: Sales staff biasa & Sales lead tanpa
--     flag tidak berubah; flag tidak menular ke transactions/services.
-- ---------------------------------------------------------------------------
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline,
                     target_gmv, sales_pic_id, commission_payment_pic_id, created_by)
VALUES ('CLI-RLS-SA', 'PIC SA', 'Toko SA', 'Bandung', 'http://x/sa', 'Fashion', 0, 0,
        'EMP-RLS-OWNER', 'EMP-RLS-OWNER', 'EMP-RLS-OWNER');
INSERT INTO client_platforms (client_id, platform, active, created_by)
VALUES ('CLI-RLS-SA', 'Shopee', true, 'EMP-RLS-OWNER');
INSERT INTO contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, created_by)
VALUES ('CTR-RLS-SA', 'CLI-RLS-SA', 6, '2026-11-01', '2027-04-30', 'EMP-RLS-OWNER');
INSERT INTO services (id, client_id, master_service_id, master_version_no, name,
                      standard_price, commission_rule, status, created_by)
VALUES ('SVC-RLS-SA', 'CLI-RLS-SA', 'MS-RLS', 1, 'Jasa SA', 0, 'none', '[In Execution]', 'EMP-RLS-OWNER');

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SADM","division":"Sales","level":"staff","sales_admin":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id = 'CLI-RLS-SA') <> 1
  THEN RAISE EXCEPTION 'SALES-ADMIN clients_select: sales_admin harus melihat klien yang bukan miliknya'; END IF;
  IF (SELECT count(*) FROM client_platforms WHERE client_id = 'CLI-RLS-SA') <> 1
  THEN RAISE EXCEPTION 'SALES-ADMIN client_platforms_select: toko harus terlihat bila kliennya terlihat (§45)'; END IF;
  IF (SELECT count(*) FROM contracts WHERE id = 'CTR-RLS-SA') <> 1
  THEN RAISE EXCEPTION 'SALES-ADMIN contracts_select: sales_admin harus melihat kontrak klien mana pun'; END IF;
  -- Flag TIDAK menular ke tabel lain.
  IF (SELECT count(*) FROM services WHERE id = 'SVC-RLS-SA') <> 0
  THEN RAISE EXCEPTION 'SALES-ADMIN: flag tidak boleh membuka services (di luar cakupan keputusan)'; END IF;
END $$;

-- sales_admin:false eksplisit (bentuk yang dikeluarkan employee_claims bagi
-- semua orang lain) dan absen — keduanya Sales staff biasa: NOL.
DO $$
DECLARE klaim text;
BEGIN
  FOREACH klaim IN ARRAY ARRAY[
    '{"app_metadata":{"employee_id":"EMP-RLS-SBIASA","division":"Sales","level":"staff","sales_admin":false}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-SBIASA","division":"Sales","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-CRE","division":"Creative","level":"staff","sales_admin":false}}'
  ] LOOP
    PERFORM set_config('request.jwt.claims', klaim, true);
    IF (SELECT count(*) FROM clients WHERE id = 'CLI-RLS-SA') <> 0
       OR (SELECT count(*) FROM client_platforms WHERE client_id = 'CLI-RLS-SA') <> 0
       OR (SELECT count(*) FROM contracts WHERE id = 'CTR-RLS-SA') <> 0
    THEN RAISE EXCEPTION 'SALES-ADMIN: tanpa flag tidak boleh ada yang berubah — klaim %', klaim; END IF;
  END LOOP;
END $$;

-- Sales lead TANPA flag: tetap melihat (S-01/FS-5), tidak berubah.
SELECT set_config('request.jwt.claims',
  '{"app_metadata":{"employee_id":"EMP-RLS-SLSL","division":"Sales","level":"spv","sales_admin":false}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id = 'CLI-RLS-SA') <> 1
     OR (SELECT count(*) FROM contracts WHERE id = 'CTR-RLS-SA') <> 1
  THEN RAISE EXCEPTION 'SALES-ADMIN: arm Sales lead (S-01/FS-5) tidak boleh hilang'; END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 54. SALES-PIC-DELIVERY-BACA (migrasi 20261231040000, permintaan Cena/Sales
--     email 23–24 Nov 2026, disetujui pemilik) — Sales PIC klien MEMBACA
--     brief (Unified Board) kliennya sendiri, read-only. Sales bukan PIC,
--     id PIC dengan klaim divisi lain, lead Sales tanpa ikatan PIC, dan klaim
--     kosong melihat NOL baris. Arm lama (lead divisi pelaksana) tetap utuh.
-- ---------------------------------------------------------------------------
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                      sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
VALUES ('CLI-RLS-SPD1', 'PIC SPD 1', 'Toko SPD 1', 'Bandung', 'https://example.test/spd1',
        'Fashion', 0, 0, 'EMP-RLS-SPD1', 'EMP-RLS-SPD1', 'EMP-RLS-SPD-AM', 'SYSTEM'),
       ('CLI-RLS-SPD2', 'PIC SPD 2', 'Toko SPD 2', 'Bandung', 'https://example.test/spd2',
        'Fashion', 0, 0, 'EMP-RLS-SPD2', 'EMP-RLS-SPD2', 'EMP-RLS-SPD-AM', 'SYSTEM');

INSERT INTO services (id, client_id, master_service_id, master_version_no, name,
                      standard_price, commission_rule, status, created_by)
VALUES ('SVC-RLS-SPD1', 'CLI-RLS-SPD1', 'MS-RLS', 1, 'Jasa Iklan', 0, 'none', '[In Execution]', 'SYSTEM'),
       ('SVC-RLS-SPD2', 'CLI-RLS-SPD2', 'MS-RLS', 1, 'Jasa Iklan', 0, 'none', '[In Execution]', 'SYSTEM');

INSERT INTO briefs (id, service_id, title, status, assigned_division, created_by)
VALUES ('BRF-RLS-SPD1', 'SVC-RLS-SPD1', 'brief spd 1', '[Draft]', 'Ads', 'SYSTEM'),
       ('BRF-RLS-SPD2', 'SVC-RLS-SPD2', 'brief spd 2', '[Draft]', 'Ads', 'SYSTEM');

SET LOCAL ROLE authenticated;

-- (a) Sales PIC klien 1 melihat brief kliennya saja.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPD1","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM briefs WHERE id = 'BRF-RLS-SPD1') <> 1
  THEN RAISE EXCEPTION 'SALES-PIC-DELIVERY-BACA briefs: Sales PIC harus melihat brief kliennya sendiri'; END IF;
  IF (SELECT count(*) FROM briefs WHERE id = 'BRF-RLS-SPD2') <> 0
  THEN RAISE EXCEPTION 'SALES-PIC-DELIVERY-BACA briefs: Sales PIC TIDAK boleh melihat brief klien Sales lain'; END IF;
END $$;

-- (b) Kontrol negatif.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPD-LAIN","division":"Sales","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM briefs WHERE id IN ('BRF-RLS-SPD1','BRF-RLS-SPD2')) <> 0
  THEN RAISE EXCEPTION 'SALES-PIC-DELIVERY-BACA: Sales yang BUKAN Sales PIC harus melihat nol brief'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPD1","division":"Creative","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM briefs WHERE id = 'BRF-RLS-SPD1') <> 0
  THEN RAISE EXCEPTION 'SALES-PIC-DELIVERY-BACA: arm Sales PIC hanya berlaku untuk klaim divisi Sales'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPD-LEAD","division":"Sales","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM briefs WHERE id IN ('BRF-RLS-SPD1','BRF-RLS-SPD2')) <> 0
  THEN RAISE EXCEPTION 'SALES-PIC-DELIVERY-BACA: lead Sales tanpa ikatan PIC tidak mendapat arm divisi-wide'; END IF;
END $$;

-- (c) Arm lama utuh: lead divisi pelaksana (Ads) melihat keduanya; klaim kosong nol.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-SPD-ADSL","division":"Ads","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM briefs WHERE id IN ('BRF-RLS-SPD1','BRF-RLS-SPD2')) <> 2
  THEN RAISE EXCEPTION 'SALES-PIC-DELIVERY-BACA: arm lead divisi pelaksana briefs_select tidak boleh hilang'; END IF;
END $$;

SELECT set_config('request.jwt.claims', '{}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM briefs WHERE id IN ('BRF-RLS-SPD1','BRF-RLS-SPD2')) <> 0
  THEN RAISE EXCEPTION 'SALES-PIC-DELIVERY-BACA: klaim kosong harus melihat nol brief'; END IF;
END $$;


-- ---------------------------------------------------------------------------
-- 52. LEAD = cakupan TIM, SPV = cakupan SE-DIVISI (migrasi 20261231180000,
--     keputusan 2026-12-15). Fixture lintas divisi meniru kasus Tim OD:
--     Lead Account (Siti) dengan anggota Account (AM), KOL, Store Operation.
-- ---------------------------------------------------------------------------
RESET ROLE;
INSERT INTO employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) VALUES
  ('EMP-T52-LEAD', 't52 lead',      't52.lead@example.test',  'ACCOUNT', 'T52 ACC', true, 'SYSTEM'),
  ('EMP-T52-AM',   't52 am tim',    't52.am@example.test',    'ACCOUNT', 'T52 ACC', true, 'SYSTEM'),
  ('EMP-T52-AMX',  't52 am lain',   't52.amx@example.test',   'ACCOUNT', 'T52 ACC', true, 'SYSTEM'),
  ('EMP-T52-KOL',  't52 kol tim',   't52.kol@example.test',   'T52KOL',  'T52 KOL', true, 'SYSTEM'),
  ('EMP-T52-KOLX', 't52 kol lain',  't52.kolx@example.test',  'T52KOL',  'T52 KOL', true, 'SYSTEM'),
  ('EMP-T52-SO',   't52 so tim',    't52.so@example.test',    'T52SO',   'T52 SO',  true, 'SYSTEM'),
  ('EMP-T52-SOX',  't52 so lain',   't52.sox@example.test',   'T52SO',   'T52 SO',  true, 'SYSTEM'),
  ('EMP-T52-OFF',  't52 nonaktif',  't52.off@example.test',   'ACCOUNT', 'T52 ACC', true, 'SYSTEM');
INSERT INTO role_mappings (divisi, jabatan, division, level, created_by) VALUES
  ('ACCOUNT', 'T52 ACC', 'Account',         'staff', 'SYSTEM'),
  ('T52KOL',  'T52 KOL', 'KOL',             'staff', 'SYSTEM'),
  ('T52SO',   'T52 SO',  'Store Operation', 'staff', 'SYSTEM')
ON CONFLICT (divisi, jabatan) DO NOTHING;
INSERT INTO lead_team_members (lead_employee_id, member_employee_id, aktif, created_by) VALUES
  ('EMP-T52-LEAD', 'EMP-T52-AM',  true,  'SYSTEM'),
  ('EMP-T52-LEAD', 'EMP-T52-KOL', true,  'SYSTEM'),
  ('EMP-T52-LEAD', 'EMP-T52-SO',  true,  'SYSTEM'),
  ('EMP-T52-LEAD', 'EMP-T52-OFF', false, 'SYSTEM');
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                     sales_pic_id, commission_payment_pic_id, created_by, assigned_am_id) VALUES
  ('CLI-T52-OWN',  'p', 'Toko Lead',   'Bdg', 'https://s/1', 'Fashion', 1, 2, 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-T52-LEAD'),
  ('CLI-T52-TIM',  'p', 'Toko Tim',    'Bdg', 'https://s/2', 'Fashion', 1, 2, 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-T52-AM'),
  ('CLI-T52-LAIN', 'p', 'Toko Lain',   'Bdg', 'https://s/3', 'Fashion', 1, 2, 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-T52-AMX'),
  ('CLI-T52-OFF',  'p', 'Toko Off',    'Bdg', 'https://s/4', 'Fashion', 1, 2, 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-RLS-SLS1', 'EMP-T52-OFF');
INSERT INTO daily_activities (id, employee_id, divisi, activity_type, activity_date, jam_mulai, keterangan, created_by) VALUES
  ('DACT-T52-AM',   'EMP-T52-AM',   'Account',         'Lainnya', current_date, '09:00', 'x', 'EMP-T52-AM'),
  ('DACT-T52-AMX',  'EMP-T52-AMX',  'Account',         'Lainnya', current_date, '09:00', 'x', 'EMP-T52-AMX'),
  ('DACT-T52-KOL',  'EMP-T52-KOL',  'KOL',             'Lainnya', current_date, '09:00', 'x', 'EMP-T52-KOL'),
  ('DACT-T52-KOLX', 'EMP-T52-KOLX', 'KOL',             'Lainnya', current_date, '09:00', 'x', 'EMP-T52-KOLX'),
  ('DACT-T52-SO',   'EMP-T52-SO',   'Store Operation', 'Lainnya', current_date, '09:00', 'x', 'EMP-T52-SO'),
  ('DACT-T52-SOX',  'EMP-T52-SOX',  'Store Operation', 'Lainnya', current_date, '09:00', 'x', 'EMP-T52-SOX'),
  ('DACT-T52-OFF',  'EMP-T52-OFF',  'Account',         'Lainnya', current_date, '09:00', 'x', 'EMP-T52-OFF');
INSERT INTO internal_tasks (id, judul, assignee_id, assignee_division, due_date, created_by) VALUES
  ('ITK-T52-KOL',  'x', 'EMP-T52-KOL',  'KOL',             current_date, 'EMP-T52-AMX'),
  ('ITK-T52-KOLX', 'x', 'EMP-T52-KOLX', 'KOL',             current_date, 'EMP-T52-AMX'),
  ('ITK-T52-SO',   'x', 'EMP-T52-SO',   'Store Operation', current_date, 'EMP-T52-AMX'),
  ('ITK-T52-SOX',  'x', 'EMP-T52-SOX',  'Store Operation', current_date, 'EMP-T52-AMX');
SET LOCAL ROLE authenticated;

-- (a) Lead (tim): klien sendiri + klien anggota tim; TIDAK klien AM lain di Account.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-LEAD","division":"Account","level":"lead"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id IN ('CLI-T52-OWN','CLI-T52-TIM')) <> 2
  THEN RAISE EXCEPTION 'T52 clients: Lead harus melihat klien sendiri + klien AM anggota tim'; END IF;
  IF (SELECT count(*) FROM clients WHERE id = 'CLI-T52-LAIN') <> 0
  THEN RAISE EXCEPTION 'T52 clients: Lead TIDAK boleh melihat klien AM lain di Account (bukan se-divisi lagi)'; END IF;
  IF (SELECT count(*) FROM clients WHERE id = 'CLI-T52-OFF') <> 0
  THEN RAISE EXCEPTION 'T52 clients: anggota yang dinonaktifkan dari tim tidak boleh lagi terlihat'; END IF;
  -- Invarian §45: toko terlihat <=> klien terlihat — predikat sama (cek arm ada).
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'client_platforms' AND policyname = 'client_platforms_lead_tim')
  THEN RAISE EXCEPTION 'T52 §45: client_platforms_lead_tim wajib ada (cermin clients_lead_tim)'; END IF;
  -- daily_activities: anggota tim lintas divisi (Account/KOL/Store Op) terlihat; non-anggota tidak.
  IF (SELECT count(*) FROM daily_activities WHERE id IN ('DACT-T52-AM','DACT-T52-KOL','DACT-T52-SO')) <> 3
  THEN RAISE EXCEPTION 'T52 daily_activities: Lead harus melihat aktivitas anggota tim (Account+KOL+Store Op)'; END IF;
  IF (SELECT count(*) FROM daily_activities WHERE id IN ('DACT-T52-AMX','DACT-T52-KOLX','DACT-T52-SOX','DACT-T52-OFF')) <> 0
  THEN RAISE EXCEPTION 'T52 daily_activities: Lead TIDAK boleh melihat aktivitas non-anggota / anggota nonaktif (F-6c pindah ke SPV)'; END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id IN ('ITK-T52-KOL','ITK-T52-SO')) <> 2
  THEN RAISE EXCEPTION 'T52 internal_tasks: Lead harus melihat tugas anggota tim KOL & Store Op'; END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id IN ('ITK-T52-KOLX','ITK-T52-SOX')) <> 0
  THEN RAISE EXCEPTION 'T52 internal_tasks: Lead TIDAK boleh melihat tugas KOL/Store Op di luar timnya'; END IF;
  IF (SELECT count(*) FROM employees WHERE employee_id IN ('EMP-T52-AM','EMP-T52-KOL','EMP-T52-SO')) <> 3
  THEN RAISE EXCEPTION 'T52 employees: Lead harus melihat baris karyawan anggota timnya'; END IF;
  IF (SELECT count(*) FROM employees WHERE employee_id IN ('EMP-T52-AMX','EMP-T52-KOLX','EMP-T52-OFF')) <> 0
  THEN RAISE EXCEPTION 'T52 employees: Lead TIDAK boleh melihat karyawan non-anggota'; END IF;
  IF (SELECT count(*) FROM lead_team_members WHERE lead_employee_id = 'EMP-T52-LEAD') <> 4
  THEN RAISE EXCEPTION 'T52 lead_team_members: Lead harus membaca baris timnya sendiri'; END IF;
END $$;

-- (a2) Lead TIDAK bisa mengubah timnya sendiri (RLS default-deny tulis).
DO $$ BEGIN
  BEGIN
    INSERT INTO lead_team_members (lead_employee_id, member_employee_id, created_by)
    VALUES ('EMP-T52-LEAD', 'EMP-T52-AMX', 'EMP-T52-LEAD');
    RAISE EXCEPTION 'T52 lead_team_members: INSERT oleh authenticated harus ditolak';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- (b) Anggota dinonaktifkan → hilang seketika (tanpa refresh token).
RESET ROLE;
UPDATE lead_team_members SET aktif = false WHERE lead_employee_id = 'EMP-T52-LEAD' AND member_employee_id = 'EMP-T52-KOL';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-LEAD","division":"Account","level":"lead"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM daily_activities WHERE id = 'DACT-T52-KOL') <> 0
  THEN RAISE EXCEPTION 'T52: anggota yang dinonaktifkan dari tim tidak boleh lagi terlihat'; END IF;
END $$;
RESET ROLE;
UPDATE lead_team_members SET aktif = true WHERE lead_employee_id = 'EMP-T52-LEAD' AND member_employee_id = 'EMP-T52-KOL';
SET LOCAL ROLE authenticated;

-- (c) SPV Account: seluruh klien Account + lengan F-6c (Ads/KOL/AIO/Store Op).
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-SPV","division":"Account","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id IN ('CLI-T52-OWN','CLI-T52-TIM','CLI-T52-LAIN','CLI-T52-OFF')) <> 4
  THEN RAISE EXCEPTION 'T52 clients: SPV Account harus melihat seluruh klien'; END IF;
  IF (SELECT count(*) FROM daily_activities WHERE id IN ('DACT-T52-AM','DACT-T52-AMX','DACT-T52-KOL','DACT-T52-KOLX','DACT-T52-SO','DACT-T52-SOX','DACT-T52-OFF')) <> 7
  THEN RAISE EXCEPTION 'T52 daily_activities: SPV Account harus melihat divisinya + lengan F-6c'; END IF;
  IF (SELECT count(*) FROM lead_team_members WHERE lead_employee_id = 'EMP-T52-LEAD') <> 4
  THEN RAISE EXCEPTION 'T52 lead_team_members: SPV Account harus membaca tim Lead sedivisi'; END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-SPVK","division":"KOL","level":"spv"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM lead_team_members WHERE lead_employee_id = 'EMP-T52-LEAD') <> 0
  THEN RAISE EXCEPTION 'T52 lead_team_members: SPV beda divisi TIDAK boleh membaca tim Lead Account'; END IF;
END $$;

-- (d) Staff tetap own-only; staff yang kebetulan tercatat sebagai Lead di tabel tim
--     TIDAK mendapat apa-apa (helper menuntut level=lead).
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-LEAD","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM clients WHERE id IN ('CLI-T52-TIM','CLI-T52-LAIN')) <> 0
  THEN RAISE EXCEPTION 'T52: staff tidak boleh ikut mendapat lengan tim'; END IF;
  IF (SELECT count(*) FROM daily_activities WHERE id LIKE 'DACT-T52-%') <> 0
  THEN RAISE EXCEPTION 'T52: staff own-only pada daily_activities'; END IF;
END $$;

-- (e) OD read-all tidak berubah.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-OD","division":"","level":"","od":true}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM daily_activities WHERE id LIKE 'DACT-T52-%') <> 7
  THEN RAISE EXCEPTION 'T52: OD tetap read-all'; END IF;
END $$;

-- (f) Lead tanpa tim / divisi kosong: 0 baris orang lain.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-AMX","division":"","level":"lead"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM daily_activities WHERE id LIKE 'DACT-T52-%' AND employee_id <> 'EMP-T52-AMX') <> 0
  THEN RAISE EXCEPTION 'T52: Lead tanpa tim/divisi kosong harus membaca 0 baris orang lain'; END IF;
  IF (SELECT count(*) FROM clients WHERE id IN ('CLI-T52-OWN','CLI-T52-TIM','CLI-T52-OFF')) <> 0
  THEN RAISE EXCEPTION 'T52: Lead tanpa tim tidak boleh melihat klien orang lain'; END IF;
END $$;

-- (g) Lead KOL lama (kini lead tim tanpa tim) TIDAK lagi membaca se-divisi KOL.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T52-KOLX","division":"KOL","level":"lead"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM daily_activities WHERE id = 'DACT-T52-KOL') <> 0
  THEN RAISE EXCEPTION 'T52: Lead KOL (tim) tidak lagi membaca aktivitas se-divisi KOL'; END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id = 'ITK-T52-KOL') <> 0
  THEN RAISE EXCEPTION 'T52: Lead KOL (tim) tidak lagi membaca internal_tasks se-divisi'; END IF;
END $$;

-- (h) Tidak ada lagi lengan se-divisi yang memakai jwt_is_lead() (semua pindah ke SPV);
--     jwt_is_lead() hanya boleh muncul di policy *_lead_tim dan lead_team_members_select.
RESET ROLE;
DO $$
DECLARE sisa text;
BEGIN
  SELECT string_agg(schemaname || '.' || policyname, ', ') INTO sisa
    FROM pg_policies
   WHERE schemaname IN ('public','storage')
     AND (coalesce(qual,'') || coalesce(with_check,'')) ~ 'jwt_is_lead\('
     AND policyname !~ '_lead_tim$'
     AND policyname <> 'lead_team_members_select';
  IF sisa IS NOT NULL THEN
    RAISE EXCEPTION 'T52: lengan jwt_is_lead() se-divisi masih tersisa (harus jwt_is_spv): %', sisa;
  END IF;
END $$;
SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- 53. SPV MULTI-DIVISI (migrasi 20270101100000, keputusan 2026-12-16).
--     Memakai fixture §52 (tugas KOL & Store Operation, tim Lead Account) +
--     satu tugas Creative. Klaim `spv_divisi_tambahan` disuntik langsung,
--     persis bentuk yang dikeluarkan employee_claims.
-- ---------------------------------------------------------------------------
RESET ROLE;
INSERT INTO internal_tasks (id, judul, assignee_id, assignee_division, due_date, created_by) VALUES
  ('ITK-T53-CRE', 'x', 'EMP-T52-AMX', 'Creative', current_date, 'EMP-T52-AMX');
SET LOCAL ROLE authenticated;

-- (a) SPV SATU divisi (KOL, tanpa klaim tambahan) — TIDAK BERUBAH: KOL saja.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T53-SPV1","division":"KOL","level":"spv"}}', true);
DO $$ BEGIN
  IF public.jwt_divisions() IS DISTINCT FROM ARRAY['KOL']
  THEN RAISE EXCEPTION 'T53: jwt_divisions() SPV satu divisi harus ARRAY[KOL], dapat %', public.jwt_divisions(); END IF;
  IF cardinality(public.jwt_spv_divisi_tambahan()) <> 0
  THEN RAISE EXCEPTION 'T53: SPV satu divisi tidak punya divisi tambahan'; END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id IN ('ITK-T52-KOL','ITK-T52-KOLX')) <> 2
  THEN RAISE EXCEPTION 'T53: SPV KOL harus melihat seluruh tugas KOL'; END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id IN ('ITK-T52-SO','ITK-T52-SOX','ITK-T53-CRE')) <> 0
  THEN RAISE EXCEPTION 'T53: SPV KOL satu divisi TIDAK boleh melihat tugas Store Op/Creative'; END IF;
  -- Helper (jwt_same_division): tim Lead Account tidak terlihat oleh SPV KOL.
  IF (SELECT count(*) FROM lead_team_members WHERE lead_employee_id = 'EMP-T52-LEAD') <> 0
  THEN RAISE EXCEPTION 'T53: SPV KOL satu divisi tidak boleh membaca tim Lead Account'; END IF;
END $$;

-- (b) SPV DUA divisi: utama KOL + tambahan Store Operation (+ Account untuk
--     menguji jalur helper). Creative tetap tertutup.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T53-SPV2","division":"KOL","level":"spv","spv_divisi_tambahan":["Store Operation","Account"]}}', true);
DO $$ BEGIN
  IF NOT (public.jwt_divisions() @> ARRAY['KOL','Store Operation','Account'] AND cardinality(public.jwt_divisions()) = 3)
  THEN RAISE EXCEPTION 'T53: jwt_divisions() SPV multi-divisi salah: %', public.jwt_divisions(); END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id IN ('ITK-T52-KOL','ITK-T52-KOLX','ITK-T52-SO','ITK-T52-SOX')) <> 4
  THEN RAISE EXCEPTION 'T53: SPV KOL+Store Op harus melihat tugas KEDUA divisi'; END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id = 'ITK-T53-CRE') <> 0
  THEN RAISE EXCEPTION 'T53: divisi yang TIDAK dicakup (Creative) harus tetap tertutup'; END IF;
  -- Lewat helper SECURITY DEFINER (jwt_same_division → keanggotaan): Lead Account terlihat.
  IF (SELECT count(*) FROM lead_team_members WHERE lead_employee_id = 'EMP-T52-LEAD') <> 4
  THEN RAISE EXCEPTION 'T53: SPV dengan divisi tambahan Account harus membaca tim Lead Account (helper)'; END IF;
  -- Lengan inline SPV Account (clients_select): seluruh klien Account terlihat.
  IF (SELECT count(*) FROM clients WHERE id IN ('CLI-T52-OWN','CLI-T52-TIM','CLI-T52-LAIN','CLI-T52-OFF')) <> 4
  THEN RAISE EXCEPTION 'T53: SPV dengan divisi tambahan Account harus melihat seluruh klien (lengan SPV Account)'; END IF;
END $$;

-- (c) Klaim tambahan pada level BUKAN spv diabaikan (staff/lead tidak pernah
--     melebar walau token membawa kunci itu).
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T53-STF","division":"KOL","level":"staff","spv_divisi_tambahan":["Store Operation"]}}', true);
DO $$ BEGIN
  IF public.jwt_divisions() IS DISTINCT FROM ARRAY['KOL']
  THEN RAISE EXCEPTION 'T53: staff tidak boleh punya divisi tambahan, dapat %', public.jwt_divisions(); END IF;
  IF (SELECT count(*) FROM internal_tasks WHERE id LIKE 'ITK-T5%') <> 0
  THEN RAISE EXCEPTION 'T53: staff dengan klaim tambahan tetap own-only'; END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T53-LD","division":"KOL","level":"lead","spv_divisi_tambahan":["Store Operation"]}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM internal_tasks WHERE id IN ('ITK-T52-SO','ITK-T52-SOX')) <> 0
  THEN RAISE EXCEPTION 'T53: lead dengan klaim tambahan tidak boleh melihat Store Op'; END IF;
END $$;

-- (d) Klaim cacat (bukan array) → diabaikan, tidak error.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-T53-SPV3","division":"KOL","level":"spv","spv_divisi_tambahan":"Store Operation"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM internal_tasks WHERE id IN ('ITK-T52-SO','ITK-T52-SOX')) <> 0
  THEN RAISE EXCEPTION 'T53: klaim spv_divisi_tambahan non-array harus diabaikan'; END IF;
END $$;

-- (e) Tabel spv_divisi_tambahan: tulis default-deny untuk authenticated.
DO $$ BEGIN
  BEGIN
    INSERT INTO spv_divisi_tambahan (employee_id, divisi, created_by) VALUES ('EMP-T52-AMX', 'KOL', 'EMP-T52-AMX');
    RAISE EXCEPTION 'T53: INSERT spv_divisi_tambahan oleh authenticated harus ditolak';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- (f) Validasi nama divisi (service role / postgres).
RESET ROLE;
DO $$ BEGIN
  BEGIN
    INSERT INTO spv_divisi_tambahan (employee_id, divisi, created_by) VALUES ('EMP-T52-AMX', 'Advertiser', 'SYSTEM');
    RAISE EXCEPTION 'T53: nama divisi tak dikenal harus ditolak';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '[divisi Advertiser tidak dikenal%' THEN RAISE; END IF;
  END;
END $$;

-- (g) Pagar: setiap policy yang memakai jwt_division() membawa lengan tambahan.
DO $$
DECLARE sisa text;
BEGIN
  SELECT string_agg(schemaname || '.' || policyname, ', ') INTO sisa
    FROM pg_policies
   WHERE schemaname IN ('public','storage')
     AND (coalesce(qual,'') || coalesce(with_check,'')) ~ '(^|[^A-Za-z0-9_.])jwt_division\(\)'
     AND (coalesce(qual,'') || coalesce(with_check,'')) !~ 'jwt_spv_divisi_tambahan';
  IF sisa IS NOT NULL THEN
    RAISE EXCEPTION 'T53: policy dengan jwt_division() tanpa lengan divisi SPV tambahan: %', sisa;
  END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 55. DRAFT KONTRAK OTOMATIS (migrasi 20270101110000, keputusan 2026-12-15).
--     kontrak_data memuat NIK/NPWP/NIB: terbaca HANYA pemilik attempt, Sales
--     PIC/anggota alokasi, Sales Head yang DIKONFIGURASI (kontrak_pengaturan,
--     keputusan pemilik 15 Des 2026 20:01 WIB), sales_admin, Finance, OD/Director.
--     Lead Sales LAIN (bukan Sales Head) tidak membaca kontrak orang lain.
--     Follow-up 3 (16 Des 2026, pola #615): SPV divisi Sales membaca semua
--     kontrak Sales; Lead membaca kontrak yang pihak Sales-nya anggota timnya.
--     Katalog paket terbaca Sales/Finance; pilihan paket ikut pembaca kontrak.
--     AM klien membaca draft [Final] saja (bukan Lembar Data, bukan [Draft]).
--     Sales lain, divisi lain, kontak portal klien, dan klaim kosong: NOL.
-- ---------------------------------------------------------------------------
INSERT INTO leads (id, lead_name, phone_number, phone_norm, source, origin_division,
                   record_status, created_by)
VALUES ('LEAD-RLS-KTR1', 'rls fixture kontrak', '08120000991', '8120000991', 'Scouting',
        'Sales', 'active', 'EMP-RLS-KTR-OWN');
INSERT INTO prospect_attempts (id, lead_id, owner_employee_id, status, created_by)
VALUES ('PRSP-RLS-KTR1', 'LEAD-RLS-KTR1', 'EMP-RLS-KTR-OWN', 'Closed-Success', 'EMP-RLS-KTR-OWN');
INSERT INTO clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                     sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by, winning_attempt_id)
VALUES ('CLI-RLS-KTR1', 'PIC KTR', 'Toko KTR', 'Bandung', 'https://example.test/ktr',
        'Fashion', 0, 0, 'EMP-RLS-KTR-OWN', 'EMP-RLS-KTR-OWN', 'EMP-RLS-KTR-AM', 'SYSTEM', 'PRSP-RLS-KTR1');
INSERT INTO client_sales_allocations (client_id, salesperson_id, basis_points, created_by)
VALUES ('CLI-RLS-KTR1', 'EMP-RLS-KTR-ALOK', 10000, 'SYSTEM');
INSERT INTO kontrak_data (attempt_id, client_id, nama_klien_legal, bentuk_usaha, nik, created_by, updated_by)
VALUES ('PRSP-RLS-KTR1', 'CLI-RLS-KTR1', 'Budi Fiktif', 'perorangan', '3200000000000001', 'SYSTEM', 'SYSTEM');
INSERT INTO kontrak_draft (id, attempt_id, client_id, varian, status, created_by)
VALUES ('KTR-RLS-DRAFT', 'PRSP-RLS-KTR1', 'CLI-RLS-KTR1', '2A', '[Draft]', 'SYSTEM');
INSERT INTO kontrak_draft (id, attempt_id, client_id, varian, status, nomor_spk, nomor_urut, nomor_periode,
                           final_oleh, final_pada, created_by)
VALUES ('KTR-RLS-FINAL', 'PRSP-RLS-KTR1', 'CLI-RLS-KTR1', '2B', '[Final]', '1/JS/ADM-MEA/SPK/XII/2026', 1, '202600',
        'SYSTEM', now(), 'SYSTEM');
INSERT INTO kontrak_draft_versi (kontrak_id, no_versi, path_docx, ukuran_bytes, sha256_docx, snapshot, template, alasan, dibuat_oleh)
VALUES ('KTR-RLS-DRAFT', 1, 'x/KTR-RLS-DRAFT/v1/a.docx', 1, repeat('0', 64), '{}', '[]', 'otomatis', 'SYSTEM'),
       ('KTR-RLS-FINAL', 1, 'x/KTR-RLS-FINAL/v1/a.docx', 1, repeat('0', 64), '{}', '[]', 'final', 'SYSTEM');
INSERT INTO employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
VALUES ('EMP-RLS-KTR-HEAD', 'Sales Head Fiktif', 'head.ktr@contoh.invalid', 'Sales', 'Sales Executive', true, 'SYSTEM'),
       ('EMP-RLS-KTR-HEAD2', 'Mantan Head Fiktif', 'head2.ktr@contoh.invalid', 'Sales', 'Sales Executive', false, 'SYSTEM');
INSERT INTO kontrak_pengaturan (kunci, nilai, created_by, updated_by)
VALUES ('sales_head_employee_id', 'EMP-RLS-KTR-HEAD', 'SYSTEM', 'SYSTEM');
INSERT INTO employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
VALUES ('EMP-RLS-KTR-OWN', 'Pemilik KTR Fiktif', 'own.ktr@contoh.invalid', 'Sales', 'Sales Executive', true, 'SYSTEM'),
       ('EMP-RLS-KTR-LTIM', 'Lead Tim KTR Fiktif', 'ltim.ktr@contoh.invalid', 'Sales', 'Sales Executive', true, 'SYSTEM'),
       ('EMP-RLS-KTR-LTIM2', 'Lead Tim Lain Fiktif', 'ltim2.ktr@contoh.invalid', 'Sales', 'Sales Executive', true, 'SYSTEM'),
       ('EMP-RLS-KTR-LAIN', 'Sales Lain Fiktif', 'lain.ktr@contoh.invalid', 'Sales', 'Sales Executive', true, 'SYSTEM')
ON CONFLICT (employee_id) DO NOTHING;
-- Tim: LTIM memimpin pemilik attempt; LTIM2 memimpin Sales lain (bukan pihak kontrak).
INSERT INTO lead_team_members (lead_employee_id, member_employee_id, created_by)
VALUES ('EMP-RLS-KTR-LTIM', 'EMP-RLS-KTR-OWN', 'SYSTEM'),
       ('EMP-RLS-KTR-LTIM2', 'EMP-RLS-KTR-LAIN', 'SYSTEM');
INSERT INTO master_services (id, created_by) VALUES ('MSV-RLS-KTR1', 'SYSTEM') ON CONFLICT DO NOTHING;
INSERT INTO kontrak_paket_pilihan (attempt_id, master_service_id, kode_paket, dipilih_oleh)
VALUES ('PRSP-RLS-KTR1', 'MSV-RLS-KTR1', '2G-BASIC', 'EMP-RLS-KTR-OWN');

SET LOCAL ROLE authenticated;

-- (a) Pihak sales (pemilik attempt, anggota alokasi), Sales Head, sales_admin,
--     Finance, OD: membaca Lembar Data + kedua draft + versinya.
DO $$
DECLARE c text;
BEGIN
  FOREACH c IN ARRAY ARRAY[
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-OWN","division":"Sales","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-ALOK","division":"Sales","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-HEAD","division":"Sales","level":"lead"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-SPV","division":"Sales","level":"spv"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-LTIM","division":"Sales","level":"lead"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-SADM","division":"Marketing","level":"staff","sales_admin":true}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-FIN","division":"Finance","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-OD","division":"","level":"","od":true}}'
  ] LOOP
    PERFORM set_config('request.jwt.claims', c, true);
    IF (SELECT count(*) FROM kontrak_data WHERE attempt_id = 'PRSP-RLS-KTR1') <> 1
    THEN RAISE EXCEPTION 'KONTRAK RLS: % harus membaca kontrak_data', c; END IF;
    IF (SELECT count(*) FROM kontrak_draft WHERE attempt_id = 'PRSP-RLS-KTR1') <> 2
    THEN RAISE EXCEPTION 'KONTRAK RLS: % harus membaca kedua draft', c; END IF;
    IF (SELECT count(*) FROM kontrak_draft_versi WHERE kontrak_id IN ('KTR-RLS-DRAFT','KTR-RLS-FINAL')) <> 2
    THEN RAISE EXCEPTION 'KONTRAK RLS: % harus membaca versi kedua draft', c; END IF;
    IF (SELECT count(*) FROM kontrak_paket_pilihan WHERE attempt_id = 'PRSP-RLS-KTR1') <> 1
    THEN RAISE EXCEPTION 'KONTRAK RLS: % harus membaca pilihan paket', c; END IF;
  END LOOP;
END $$;

-- (b) AM klien: draft [Final] + versinya saja; Lembar Data (NIK) & [Draft] NOL.
SELECT set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-KTR-AM","division":"Account","level":"staff"}}', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM kontrak_draft WHERE attempt_id = 'PRSP-RLS-KTR1') <> 1
     OR (SELECT status FROM kontrak_draft WHERE attempt_id = 'PRSP-RLS-KTR1') <> '[Final]'
  THEN RAISE EXCEPTION 'KONTRAK RLS: AM klien hanya membaca draft [Final]'; END IF;
  IF (SELECT count(*) FROM kontrak_draft_versi WHERE kontrak_id = 'KTR-RLS-DRAFT') <> 0
  THEN RAISE EXCEPTION 'KONTRAK RLS: AM klien tidak boleh membaca versi draft yang belum Final'; END IF;
  IF (SELECT count(*) FROM kontrak_data) <> 0
  THEN RAISE EXCEPTION 'KONTRAK RLS: AM klien tidak boleh membaca Lembar Data (NIK/NPWP/NIB)'; END IF;
END $$;

-- (c) Kontrol negatif: Sales lain, Lead Sales yang BUKAN Sales Head, lead divisi
--     lain, kontak portal klien, klaim kosong.
DO $$
DECLARE c text;
BEGIN
  FOREACH c IN ARRAY ARRAY[
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-LAIN","division":"Sales","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-LEAD","division":"Sales","level":"lead"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-LTIM2","division":"Sales","level":"lead"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-SPVX","division":"Account","level":"spv"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-CRE","division":"Creative","level":"lead"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-ACC","division":"Account","level":"lead"}}',
    '{"app_metadata":{"client_contact_id":"KONTAK-RLS-KTR","client_id":"CLI-RLS-KTR1"}}',
    '{}'
  ] LOOP
    PERFORM set_config('request.jwt.claims', c, true);
    IF (SELECT count(*) FROM kontrak_data) + (SELECT count(*) FROM kontrak_draft)
       + (SELECT count(*) FROM kontrak_draft_versi) + (SELECT count(*) FROM kontrak_penyimpangan)
       + (SELECT count(*) FROM kontrak_paket_pilihan) <> 0
    THEN RAISE EXCEPTION 'KONTRAK RLS: % harus membaca NOL baris kontrak', c; END IF;
  END LOOP;
END $$;

-- (c1) Katalog paket: Sales & Finance membaca; divisi lain dan portal NOL.
DO $$
DECLARE c text;
BEGIN
  FOREACH c IN ARRAY ARRAY[
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-LAIN","division":"Sales","level":"staff"}}',
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-FIN","division":"Finance","level":"staff"}}'
  ] LOOP
    PERFORM set_config('request.jwt.claims', c, true);
    IF (SELECT count(*) FROM kontrak_paket) = 0 OR (SELECT count(*) FROM kontrak_paket_isian) = 0
       OR (SELECT count(*) FROM kontrak_paket_peta_jasa) = 0
    THEN RAISE EXCEPTION 'KONTRAK RLS: % harus membaca katalog paket', c; END IF;
  END LOOP;
  FOREACH c IN ARRAY ARRAY[
    '{"app_metadata":{"employee_id":"EMP-RLS-KTR-CRE","division":"Creative","level":"lead"}}',
    '{"app_metadata":{"client_contact_id":"KONTAK-RLS-KTR","client_id":"CLI-RLS-KTR1"}}'
  ] LOOP
    PERFORM set_config('request.jwt.claims', c, true);
    IF (SELECT count(*) FROM kontrak_paket) + (SELECT count(*) FROM kontrak_paket_isian)
       + (SELECT count(*) FROM kontrak_paket_peta_jasa) <> 0
    THEN RAISE EXCEPTION 'KONTRAK RLS: % tidak boleh membaca katalog paket', c; END IF;
  END LOOP;
END $$;

-- (c2) Sales Head yang dikonfigurasi tetapi NONAKTIF tidak membaca apa pun;
--      kontrak_pengaturan tidak terbaca authenticated sama sekali.
RESET ROLE;
UPDATE kontrak_pengaturan SET nilai = 'EMP-RLS-KTR-HEAD2' WHERE kunci = 'sales_head_employee_id';
SET LOCAL ROLE authenticated;
DO $$
DECLARE ok boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-KTR-HEAD2","division":"Sales","level":"lead"}}', true);
  IF (SELECT count(*) FROM kontrak_data) + (SELECT count(*) FROM kontrak_draft) <> 0
  THEN RAISE EXCEPTION 'KONTRAK RLS: Sales Head nonaktif tidak boleh membaca kontrak'; END IF;
  BEGIN
    PERFORM count(*) FROM kontrak_pengaturan;
  EXCEPTION WHEN insufficient_privilege THEN ok := true;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'KONTRAK RLS: authenticated tidak boleh membaca kontrak_pengaturan'; END IF;
END $$;

-- (d) authenticated tidak punya jalur tulis.
DO $$
DECLARE ok boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"app_metadata":{"employee_id":"EMP-RLS-KTR-HEAD","division":"Sales","level":"lead"}}', true);
  BEGIN
    UPDATE kontrak_draft SET status = '[Final]' WHERE id = 'KTR-RLS-DRAFT';
  EXCEPTION WHEN insufficient_privilege THEN ok := true;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'KONTRAK RLS: authenticated tidak boleh UPDATE kontrak_draft'; END IF;
END $$;

RESET ROLE;

ROLLBACK;

\echo 'rls_checks: PASS'
