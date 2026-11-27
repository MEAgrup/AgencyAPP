-- ============================================================================
-- SALES-PIC-DELIVERY-BACA — Sales PIC klien MEMBACA Unified Board + Riset &
--                           Interview kliennya sendiri (read-only).
--
-- Permintaan Cena (Sales), email 23–24 Nov 2026, disetujui pemilik (Yohan).
-- Lanjutan board "Progres Layanan Klien" di Portal Tim (2026-11-06): kini
-- dibuka untuk SEMUA Sales; tiap Sales hanya melihat klien yang ia closing
-- (`clients.sales_pic_id` = dirinya). Klik klien → halaman klien yang sama
-- dengan Head of Account: Unified Board, Delivery Klien, Riset & Interview.
-- Entri keputusan: `docs/decisions/2026-11-27-sales-pic-delivery-klien-baca.md`.
--
-- Yang SUDAH terbuka sebelum migrasi ini (tidak disentuh):
--   * `clients_select`      — arm `sales_pic_id = jwt_employee_id()`;
--   * `services_select`     — arm `private.jwt_owns_client(client_id)` (memuat sales_pic);
--   * `dependencies_select` — arm `jwt_owns_client(client_id)`.
-- Yang DIBUKA di sini (satu arm tambahan, arm lama huruf per huruf):
--   * `briefs_select` — kartu Unified Board (`GET /board` dibaca lewat
--     `readAsActor`, jadi RLS ikut membatasi).
-- Yang SENGAJA TIDAK dibuka:
--   * tabel interview (`interview`, `interview_riset_awal`,
--     `interview_kualifikasi`, …): log Riset & Interview dibaca route
--     `GET /interview?client_id=` di service-role SESUDAH gerbang domain
--     `interview.canReadInterviewLog` — pola PDT-SALES-BACA. Membuka RLS di sana
--     akan mengekspos baseline toko & skor Blok C ke Sales lewat PostgREST;
--     invarian `interview.rls.test.ts` ("Account-only, never Sales") tetap utuh.
--   * `creator_bookings`/`live_stream_sessions` — Head of Account pun tidak
--     punya arm di sana, jadi paritas "sama dengan Head of Account" terjaga.
--
-- Divisi Sales dicek DI HELPER (bukan cukup sales_pic_id), cermin domain
-- `board.canSeeClient`.
--
-- Sifat: MEMPERLUAS SELECT saja. Policy tulis tidak disentuh (default-deny;
-- tulis lewat domain). Nol tabel baru, nol prefix, nol mesin state, nol event.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Helper — pola sama `jwt_is_sales_pic_client_platform` (20261228010000):
--    SECURITY DEFINER supaya join ke `clients`/`services` tidak ikut
--    ter-filter RLS pemanggil (menghindari rekursi policy).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jwt_is_sales_pic_service(p_service_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT public.jwt_division() = 'Sales'
     AND EXISTS (
       SELECT 1
         FROM public.services s
         JOIN public.clients c ON c.id = s.client_id
        WHERE s.id = p_service_id
          AND c.sales_pic_id IS NOT NULL
          AND c.sales_pic_id = public.jwt_employee_id())
$$;
REVOKE EXECUTE ON FUNCTION public.jwt_is_sales_pic_service(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jwt_is_sales_pic_service(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. briefs_select — salinan persis 20260922200400 + arm Sales PIC di ujung.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS briefs_select ON public.briefs;
CREATE POLICY briefs_select ON public.briefs FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR public.jwt_employee_id() = (assigned_pic)::text
  OR public.jwt_employee_id() = (created_by)::text
  OR (public.jwt_is_lead() AND (assigned_division)::text = public.jwt_division())
  OR private.jwt_is_am_of_service((service_id)::text)
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
  OR ((assigned_division)::text = public.jwt_division() AND public.jwt_employee_id() <> '')
  -- SALES-PIC-DELIVERY-BACA (2026-11-27): Sales PIC klien, read-only.
  OR public.jwt_is_sales_pic_service((service_id)::text)
);

COMMENT ON POLICY briefs_select ON public.briefs IS
  'B-1/B-4 (2026-09-07): + arm STAFF divisi pelaksana, cermin account.canSeeBrief. '
  'SALES-PIC-DELIVERY-BACA (2026-11-27): + arm Sales PIC klien (read-only, Unified Board), '
  'cermin board.canSeeClient. Nol arm TULIS.';
