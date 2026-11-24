-- ============================================================================
-- SALES ADMIN — kapabilitas per-ORANG `sales_admin` (layered role).
--
-- Feedback email 2026-11-18 dari Sales Admin (role Sales Admin, akun divisi
-- SALES / jabatan SALES): ia harus (1) melihat SELURUH klien di Klien >
-- Direktori Klien, (2) membuka Client Record dan MENAMBAH / MENGUBAH kontrak
-- (SPK) untuk klien mana pun, (3) menambah klien. Keputusan & batasnya:
-- `docs/decisions/2026-11-24-sales-admin-capability.md`. Butir (3) TIDAK
-- dikerjakan di sini — lihat `docs/decisions/open/sales-admin-tambah-klien.md`.
--
-- ----------------------------------------------------------------------------
-- KENAPA BUKAN `role_mappings`, BUKAN `employees.jabatan`, BUKAN layered `lead`
--
-- * `role_mappings` berkunci (divisi, jabatan). Jabatan orangnya = `SALES`,
--   sama dengan Sales staff biasa — memetakannya akan menaikkan SELURUH tim.
-- * `employees.jabatan` ditimpa sinkron HRIS berikutnya (kelas cacat O46/O48).
-- * Layered `lead` di divisi Sales DITOLAK: ia juga membuka approval negosiasi,
--   reassign Sales/Commission PIC, dan Kinerja Sales se-divisi
--   (prospect_attempts/transactions/installments/sales_targets) — jauh melebihi
--   permintaan. Dan ia TETAP tidak memberi tulis kontrak (`canWriteContract`
--   hanya Account lead / Director / AM pemilik).
--
-- Pola yang dipakai sama dengan `od`/`director`/`lead`
-- (`20260730154210_layered_lead_role.sql`): baris di `employee_layered_roles`
-- (CDPS-lokal, kebal sinkron HRIS, kolom `role` tanpa CHECK), dirambatkan ke
-- klaim JWT oleh `trg_sync_claims_layered` → `sync_employee_claims`.
--
-- ----------------------------------------------------------------------------
-- YANG DIBUKA (dan HANYA ini)
--
--   1. `employee_claims` mengeluarkan kunci baru `sales_admin` (boolean,
--      SELALU dikeluarkan — `false` bagi semua orang lain — supaya hook
--      `meta || employee_claims(...)` menimpa nilai basi saat dicabut).
--   2. `public.jwt_is_sales_admin()` — accessor klaim, pola `jwt_is_od()`.
--   3. Satu arm `OR jwt_is_sales_admin()` di TIGA policy SELECT:
--        clients_select, client_platforms_select (invarian §45: toko terlihat
--        ⇔ kliennya terlihat), contracts_select.
--
-- Tulis kontrak TIDAK lewat RLS (default-deny; tulis lewat domain dengan
-- service-role): gerbangnya `contract.canManageContractWindow`, cermin TS.
--
-- YANG TIDAK DISENTUH: policy tulis apa pun; services, transactions,
-- installments, client_sales_allocations, prospect_attempts, sales_targets,
-- tabel Finance, tabel divisi lain. Nol tabel, nol kolom, nol prefix, nol
-- mesin state, nol event.
--
-- Arah: MEMPERLUAS SELECT untuk pemegang flag saja. Tanpa baris layered
-- `sales_admin`, setiap predikat identik dengan sebelumnya. Idempoten.
-- ============================================================================

-- 1. Resolver klaim — salinan PERSIS 20260730154210 + satu kunci.
CREATE OR REPLACE FUNCTION public.employee_claims(p_employee_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT jsonb_build_object(
    'employee_id', e.employee_id,
    'division',    coalesce(rm.division, ''),
    'level',       coalesce(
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
  'Resolver klaim kanonik (division/level/od/director/sales_admin). level menghormati layered `lead` (2026-07-30). '
  'sales_admin (2026-11-24) = layered role per-orang yang SEMPIT: baca clients/client_platforms/contracts '
  'seluruhnya + tulis jendela kontrak (domain). Bukan level; tidak dibaca isLead/canReadAll.';

-- 2. Accessor klaim — pola jwt_is_od()/jwt_is_director() (rls_baseline §1).
CREATE OR REPLACE FUNCTION public.jwt_is_sales_admin() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS
$$ SELECT coalesce((auth.jwt() -> 'app_metadata' ->> 'sales_admin')::boolean, false) $$;

COMMENT ON FUNCTION public.jwt_is_sales_admin() IS
  'Klaim layered sales_admin (DECISIONS 2026-11-24). Dipakai HANYA oleh clients_select, '
  'client_platforms_select, contracts_select. Menambah pemakai = keputusan visibility baru.';

-- 3a. clients_select — salinan PERSIS 20261218010000 + arm sales_admin.
DROP POLICY IF EXISTS clients_select ON public.clients;
CREATE POLICY clients_select ON public.clients FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR jwt_employee_id() = sales_pic_id
       OR jwt_employee_id() = assigned_am_id
       OR jwt_employee_id() = commission_payment_pic_id
       OR jwt_employee_id() = created_by
       OR jwt_division() = 'Finance'
       OR (jwt_is_lead() AND jwt_division() = 'Account')
       OR (jwt_is_lead() AND jwt_division() = 'Sales')
       OR jwt_division() = 'Ads'
       OR jwt_is_sales_admin());

COMMENT ON POLICY clients_select ON public.clients IS
  'S-01 (Kinerja Sales): Head/SPV Sales membaca klien seluruh divisinya, sejajar arm Account. '
  'PDT-ADS-SEMUA-KLIEN (2026-10-19): divisi Ads (staff maupun lead) membaca seluruh klien — '
  'daftar klien Ads sama dengan Lead Account. Menggantikan arm brief-Ads SCR-UI-1. '
  'SALES-ADMIN (2026-11-24): layered sales_admin membaca seluruh klien. '
  'client_platforms_select WAJIB memuat arm yang sama.';

-- 3b. client_platforms_select — cermin penuh clients_select (§45).
DROP POLICY IF EXISTS client_platforms_select ON public.client_platforms;
CREATE POLICY client_platforms_select ON public.client_platforms FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR created_by = jwt_employee_id()
       OR private.jwt_owns_client(client_id)
       OR jwt_division() = 'Finance'
       OR (jwt_is_lead() AND jwt_division() = 'Account')
       OR (jwt_is_lead() AND jwt_division() = 'Sales')
       OR jwt_division() = 'Ads'
       OR jwt_is_sales_admin());

COMMENT ON POLICY client_platforms_select ON public.client_platforms IS
  'PDT-ADS-SEMUA-KLIEN (2026-10-19): cermin penuh clients_select (toko terlihat <=> kliennya '
  'terlihat) plus arm created_by. SALES-ADMIN (2026-11-24): arm jwt_is_sales_admin() ikut dicerminkan.';

-- 3c. contracts_select — salinan PERSIS 20261001010000 (versi TERAKHIR: arm
--     Finance untuk laporan penjualan) + arm sales_admin.
DROP POLICY IF EXISTS contracts_select ON public.contracts;
CREATE POLICY contracts_select ON public.contracts FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR created_by = jwt_employee_id()
       OR private.jwt_owns_client(client_id)
       OR (jwt_is_lead() AND jwt_division() = 'Account')
       OR (jwt_is_lead() AND jwt_division() = 'Sales')
       OR jwt_division() = 'Finance'
       -- SALES-ADMIN (2026-11-24): cermin contract.canReadContract.
       OR jwt_is_sales_admin());

COMMENT ON POLICY contracts_select ON public.contracts IS
  'Baseline + lengan Account-lead + Sales-lead (FS-5) + Finance (2026-09-10, '
  'laporan penjualan). Finance semua level, cermin lengan Finance pada '
  'transactions_select/installments_select. SALES-ADMIN (2026-11-24): layered sales_admin membaca seluruh kontrak.';
