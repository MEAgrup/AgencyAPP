-- ============================================================================
-- PDT-SALES-BACA — Sales PIC klien MEMBACA Laporan PDT kliennya sendiri
--                  (read-only).
--
-- Permintaan Cena (Sales), disetujui pemilik (Yohan) 2026-11-19. Keputusan:
--   * akses BACA saja — tidak ada unggah, sunting narasi, kirim, terbitkan,
--     cabut, atau aksi batch bagi Sales;
--   * HANYA untuk klien yang `clients.sales_pic_id` = karyawan yang login,
--     dan karyawan itu berdivisi Sales;
--   * ditegakkan di UI/menu, di domain (`pdt.canBacaLaporanPdt`), DAN di DB
--     (policy ini) — mengganti `client_platform_id`/id kiriman di URL tidak
--     membuka laporan klien lain.
-- Entri keputusan: `docs/decisions/2026-11-19-pdt-laporan-sales-pic-baca.md`.
--
-- CAKUPAN. Permukaan LAPORAN saja — tiga tabel yang menyimpan laporan yang
-- sudah dirakit: `pdt_laporan_kiriman` (snapshot beku), `pdt_laporan_insight`
-- (narasi per revisi), `pdt_laporan_publikasi` (status terbit). Tabel fakta
-- mentah (`pdt_fact_*`), batch unggahan (`pdt_upload_batch`/`pdt_file`) dan
-- bucket `pdt-raw` SENGAJA TIDAK dibuka untuk Sales: laporan langsung dirakit
-- di server (service-role) sesudah gerbang domain `canBacaLaporanPdt` lolos,
-- jadi Sales tidak butuh — dan tidak diberi — akses baris ke data mentah.
--
-- Sifat: MEMPERLUAS SELECT saja (satu arm tambahan per policy). Policy tulis
-- tidak ada dan tidak dibuat (default-deny; tulis lewat domain). Nol tabel
-- baru, nol prefix, nol mesin state, nol event notifikasi.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Helper — pola sama `jwt_owns_client_platform_am`/`jwt_owns_pdt_kiriman_am`
--    (20261011010000 / 20261130010000): SECURITY DEFINER supaya join ke
--    `clients`/`client_platforms` tidak ikut ter-filter RLS pemanggil.
--    Divisi Sales dicek DI SINI (bukan cukup sales_pic_id), cermin persis
--    `pdt.canBacaLaporanPdt` di domain.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jwt_is_sales_pic_client_platform(p_client_platform_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT public.jwt_division() = 'Sales'
     AND EXISTS (
       SELECT 1
         FROM public.client_platforms cp
         JOIN public.clients c ON c.id = cp.client_id
        WHERE cp.id = p_client_platform_id
          AND c.sales_pic_id IS NOT NULL
          AND c.sales_pic_id = public.jwt_employee_id())
$$;
REVOKE EXECUTE ON FUNCTION public.jwt_is_sales_pic_client_platform(bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jwt_is_sales_pic_client_platform(bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.jwt_is_sales_pic_pdt_kiriman(p_kiriman_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.pdt_laporan_kiriman k
     WHERE k.id = p_kiriman_id
       AND public.jwt_is_sales_pic_client_platform(k.client_platform_id))
$$;
REVOKE EXECUTE ON FUNCTION public.jwt_is_sales_pic_pdt_kiriman(bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jwt_is_sales_pic_pdt_kiriman(bigint) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Policy SELECT — arm lama dipertahankan huruf per huruf, arm Sales PIC
--    ditambahkan di ujung.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS pdt_laporan_kiriman_sel ON public.pdt_laporan_kiriman;
CREATE POLICY pdt_laporan_kiriman_sel ON public.pdt_laporan_kiriman FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_client_platform_am(client_platform_id)
         OR public.jwt_is_sales_pic_client_platform(client_platform_id));

COMMENT ON POLICY pdt_laporan_kiriman_sel ON public.pdt_laporan_kiriman IS
  'PDT-SALES-BACA (2026-11-19): + arm Sales PIC klien (read-only), cermin pdt.canBacaLaporanPdt.';

DROP POLICY IF EXISTS pdt_laporan_insight_sel ON public.pdt_laporan_insight;
CREATE POLICY pdt_laporan_insight_sel ON public.pdt_laporan_insight FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_pdt_kiriman_am(kiriman_id)
         OR public.jwt_is_sales_pic_pdt_kiriman(kiriman_id));

COMMENT ON POLICY pdt_laporan_insight_sel ON public.pdt_laporan_insight IS
  'PDT-SALES-BACA (2026-11-19): + arm Sales PIC klien (read-only), cermin pdt.canBacaLaporanPdt.';

DROP POLICY IF EXISTS pdt_laporan_publikasi_sel ON public.pdt_laporan_publikasi;
CREATE POLICY pdt_laporan_publikasi_sel ON public.pdt_laporan_publikasi FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_pdt_kiriman_am(kiriman_id)
         OR public.jwt_is_sales_pic_pdt_kiriman(kiriman_id));

COMMENT ON POLICY pdt_laporan_publikasi_sel ON public.pdt_laporan_publikasi IS
  'PDT-SALES-BACA (2026-11-19): + arm Sales PIC klien (read-only), cermin pdt.canBacaLaporanPdt.';
