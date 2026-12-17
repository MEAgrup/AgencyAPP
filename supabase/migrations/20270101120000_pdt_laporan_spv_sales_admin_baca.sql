-- ============================================================================
-- PDT-SALES-BACA-SPV — SPV Sales dan Sales Admin MEMBACA Laporan PDT SEMUA
--                      klien (read-only).
--
-- Feedback Bu Cucu (SPV Sales) & tim Sales 2026-12-17; keputusan pemilik
-- (Yohan) 2026-12-17: "SPV Sales & Sales Admin semua klien, staff tetap PIC
-- sendiri". Latar: PDT-SALES-BACA (20261228010000) hanya membuka laporan bagi
-- Sales PIC klien, sedangkan policy clients_select sudah menampilkan SEMUA
-- klien kepada SPV Sales dan Sales Admin — memilih klien lalu berujung
-- "[anda tidak memiliki akses ke data ini]".
--
-- Sifat: MEMPERLUAS SELECT saja — satu arm tambahan (di ujung) pada tiga
-- policy SELECT laporan. Arm lama dipertahankan persis seperti yang hidup di
-- produksi (termasuk arm SPV multi-divisi 20270101100000). Nol tabel, nol
-- data, nol policy tulis. Staf Sales biasa tetap hanya klien PIC-nya.
-- Unggah/kirim/sunting narasi/terbit/cabut tetap tertutup bagi Sales (default
-- deny + gerbang domain canKirimLaporan/canTerbitkanLaporan).
--
-- Arm baru:  (jwt_is_spv() AND 'Sales' = ANY(jwt_divisions()))  OR  jwt_is_sales_admin()
-- Undo: pulihkan tiga policy ke definisi sebelumnya (tanpa dua arm itu).
-- ============================================================================

DROP POLICY IF EXISTS pdt_laporan_kiriman_sel ON public.pdt_laporan_kiriman;
CREATE POLICY pdt_laporan_kiriman_sel ON public.pdt_laporan_kiriman FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_client_platform_am(client_platform_id)
         OR public.jwt_is_sales_pic_client_platform(client_platform_id)
         OR (public.jwt_is_spv() AND EXISTS (
               SELECT 1 FROM unnest(public.jwt_spv_divisi_tambahan()) AS spv_x(spv_divisi_tambahan_x)
                WHERE spv_x.spv_divisi_tambahan_x = 'Account'
                   OR public.jwt_owns_client_platform_am(pdt_laporan_kiriman.client_platform_id)
                   OR public.jwt_is_sales_pic_client_platform(pdt_laporan_kiriman.client_platform_id)))
         OR (public.jwt_is_spv() AND 'Sales' = ANY(public.jwt_divisions()))
         OR public.jwt_is_sales_admin());

COMMENT ON POLICY pdt_laporan_kiriman_sel ON public.pdt_laporan_kiriman IS
  'PDT-SALES-BACA (2026-11-19): arm Sales PIC. PDT-SALES-BACA-SPV (2026-12-17): + SPV Sales dan Sales Admin membaca semua klien (read-only).';

DROP POLICY IF EXISTS pdt_laporan_insight_sel ON public.pdt_laporan_insight;
CREATE POLICY pdt_laporan_insight_sel ON public.pdt_laporan_insight FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_pdt_kiriman_am(kiriman_id)
         OR public.jwt_is_sales_pic_pdt_kiriman(kiriman_id)
         OR (public.jwt_is_spv() AND EXISTS (
               SELECT 1 FROM unnest(public.jwt_spv_divisi_tambahan()) AS spv_x(spv_divisi_tambahan_x)
                WHERE spv_x.spv_divisi_tambahan_x = 'Account'
                   OR public.jwt_owns_pdt_kiriman_am(pdt_laporan_insight.kiriman_id)
                   OR public.jwt_is_sales_pic_pdt_kiriman(pdt_laporan_insight.kiriman_id)))
         OR (public.jwt_is_spv() AND 'Sales' = ANY(public.jwt_divisions()))
         OR public.jwt_is_sales_admin());

COMMENT ON POLICY pdt_laporan_insight_sel ON public.pdt_laporan_insight IS
  'PDT-SALES-BACA (2026-11-19): arm Sales PIC. PDT-SALES-BACA-SPV (2026-12-17): + SPV Sales dan Sales Admin membaca semua klien (read-only).';

DROP POLICY IF EXISTS pdt_laporan_publikasi_sel ON public.pdt_laporan_publikasi;
CREATE POLICY pdt_laporan_publikasi_sel ON public.pdt_laporan_publikasi FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_pdt_kiriman_am(kiriman_id)
         OR public.jwt_is_sales_pic_pdt_kiriman(kiriman_id)
         OR (public.jwt_is_spv() AND EXISTS (
               SELECT 1 FROM unnest(public.jwt_spv_divisi_tambahan()) AS spv_x(spv_divisi_tambahan_x)
                WHERE spv_x.spv_divisi_tambahan_x = 'Account'
                   OR public.jwt_owns_pdt_kiriman_am(pdt_laporan_publikasi.kiriman_id)
                   OR public.jwt_is_sales_pic_pdt_kiriman(pdt_laporan_publikasi.kiriman_id)))
         OR (public.jwt_is_spv() AND 'Sales' = ANY(public.jwt_divisions()))
         OR public.jwt_is_sales_admin());

COMMENT ON POLICY pdt_laporan_publikasi_sel ON public.pdt_laporan_publikasi IS
  'PDT-SALES-BACA (2026-11-19): arm Sales PIC. PDT-SALES-BACA-SPV (2026-12-17): + SPV Sales dan Sales Admin membaca semua klien (read-only).';
