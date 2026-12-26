-- ============================================================================
-- PDT-LEAD-TIM-BACA — Lead Account MEMBACA Laporan PDT klien milik anggota
--                     timnya (read-only).
--
-- Gejala (2026-12-18): Lead Account (mis. Siti Rohmah, Sofie Ratna Artanti)
-- melihat klien anggota timnya di dropdown Klien → Laporan PDT karena
-- clients_select / client_platforms_select sudah punya lengan tim Lead
-- (private.jwt_team_owns_client, migrasi 20261231180000), tetapi memilih
-- klien berujung "[anda tidak memiliki akses ke data ini]". Migrasi
-- 20261231180000 §7 sengaja melewatkan pdt_* dengan asumsi laporan dibaca
-- lewat clients/client_platforms — keliru untuk tiga tabel laporan ini.
--
-- Sifat: MEMPERLUAS SELECT saja, dengan pola yang SAMA seperti §7 migrasi
-- 20261231180000: satu policy permissive `<tabel>_lead_tim` per tabel,
-- `FOR SELECT TO authenticated USING (jwt_is_lead() AND <predikat tim>)`,
-- di-OR-kan Postgres dengan policy SELECT yang sudah ada. Policy lama
-- (pdt_laporan_*_sel dari 20270101120000) TIDAK disentuh — semua arm-nya
-- tetap persis. Nol tabel, nol data, nol fungsi baru, nol policy tulis.
--
-- Cakupan:
--   * Hanya klaim divisi Account ('Account' = ANY (jwt_divisions()), cermin TS
--     permission.inDivision; pagar T53 rls_checks) — Lead divisi
--     lain tidak mendapat akses baru.
--   * Hanya tiga tabel laporan: pdt_laporan_kiriman, pdt_laporan_insight,
--     pdt_laporan_publikasi. Fakta mentah pdt_fact_* TETAP tertutup.
--   * Unggah/kirim/sunting narasi/terbit/cabut tetap tertutup bagi Lead atas
--     klien anggota timnya (default deny + gerbang domain canUploadBatch/
--     canKirimLaporan/canTerbitkanLaporan).
--   * Predikat RLS selebar lengan tim clients_select (private.
--     jwt_team_owns_client); gerbang domain canBacaLaporanPdt menyempitkan
--     lagi ke klien yang assigned_am_id-nya anggota tim aktif.
--
-- Undo: DROP POLICY tiga *_lead_tim di bawah.
-- ============================================================================

DROP POLICY IF EXISTS pdt_laporan_kiriman_lead_tim ON public.pdt_laporan_kiriman;
CREATE POLICY pdt_laporan_kiriman_lead_tim ON public.pdt_laporan_kiriman FOR SELECT TO authenticated
  USING (public.jwt_is_lead() AND 'Account' = ANY (public.jwt_divisions()) AND EXISTS (
           SELECT 1 FROM public.client_platforms lt_cp
            WHERE lt_cp.id = pdt_laporan_kiriman.client_platform_id
              AND private.jwt_team_owns_client((lt_cp.client_id)::text)));

COMMENT ON POLICY pdt_laporan_kiriman_lead_tim ON public.pdt_laporan_kiriman IS
  'PDT-LEAD-TIM-BACA (2026-12-18): Lead Account membaca kiriman laporan klien milik anggota timnya (lead_team_members), read-only.';

DROP POLICY IF EXISTS pdt_laporan_insight_lead_tim ON public.pdt_laporan_insight;
CREATE POLICY pdt_laporan_insight_lead_tim ON public.pdt_laporan_insight FOR SELECT TO authenticated
  USING (public.jwt_is_lead() AND 'Account' = ANY (public.jwt_divisions()) AND EXISTS (
           SELECT 1 FROM public.pdt_laporan_kiriman lt_k
             JOIN public.client_platforms lt_cp ON lt_cp.id = lt_k.client_platform_id
            WHERE lt_k.id = pdt_laporan_insight.kiriman_id
              AND private.jwt_team_owns_client((lt_cp.client_id)::text)));

COMMENT ON POLICY pdt_laporan_insight_lead_tim ON public.pdt_laporan_insight IS
  'PDT-LEAD-TIM-BACA (2026-12-18): Lead Account membaca narasi laporan klien milik anggota timnya (lead_team_members), read-only.';

DROP POLICY IF EXISTS pdt_laporan_publikasi_lead_tim ON public.pdt_laporan_publikasi;
CREATE POLICY pdt_laporan_publikasi_lead_tim ON public.pdt_laporan_publikasi FOR SELECT TO authenticated
  USING (public.jwt_is_lead() AND 'Account' = ANY (public.jwt_divisions()) AND EXISTS (
           SELECT 1 FROM public.pdt_laporan_kiriman lt_k
             JOIN public.client_platforms lt_cp ON lt_cp.id = lt_k.client_platform_id
            WHERE lt_k.id = pdt_laporan_publikasi.kiriman_id
              AND private.jwt_team_owns_client((lt_cp.client_id)::text)));

COMMENT ON POLICY pdt_laporan_publikasi_lead_tim ON public.pdt_laporan_publikasi IS
  'PDT-LEAD-TIM-BACA (2026-12-18): Lead Account membaca status publikasi laporan klien milik anggota timnya (lead_team_members), read-only.';
