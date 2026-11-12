-- =============================================================================
-- PDT · Video Shopee + Meta CPAS + Affiliate Performance (2026-11-12)
--
-- Permintaan tim assessment (Ibnu), ACC Yohan 2026-11-12 — lihat
-- docs/decisions/2026-11-12-pdt-video-shopee-meta-cpas-afiliasi.md.
--
-- MURNI ADITIF (syarat pemilik): satu tabel baru, satu kolom NULLABLE baru, satu
-- baris registry BARU. Nol UPDATE/DELETE atas baris yang sudah ada, nol DROP,
-- nol perubahan tipe/constraint kolom lama. Aman diterapkan dua kali
-- (IF NOT EXISTS / ON CONFLICT DO NOTHING).
--
-- 1. `pdt_fact_video_periode` — ringkasan Video Shopee SATU baris per
--    (toko, bulan). Berkas "Video Overview" Shopee TERBUKTI tidak punya baris
--    per video (docs/decisions/2026-09-14-pdt-g1-09-sub-langkah-2b-ii-sesi-
--    lanjutan-pr-379-sudah-merge.md), jadi ia tidak bisa masuk
--    `pdt_fact_content` (butir per video, `platform_content_id` NOT NULL) —
--    tabel ini memberinya butir yang memang ia punya. RLS SAMA PERSIS tabel
--    fakta PDT lain (pdt_fact_promo/pdt_fact_layanan_chat): SELECT untuk
--    read-all, Lead Account, atau AM pemilik client_platform; nol jalur tulis
--    untuk `authenticated` (penulisnya domain TS lewat koneksi server).
--
-- 2. `pdt_fact_creator_period.komisi` — `Estimasi Komisi(Rp)` AMS Shopee untuk
--    bagian Affiliate Performance (Total Komisi, ROI komisi = GMV ÷ komisi
--    DITURUNKAN di laporan, aturan rumah #4). NULL untuk baris lama dan untuk
--    TikTok (berkasnya tidak membawa kolom ini) — "tidak diketahui", bukan 0.
--
-- 3. `pdt_parser_modul` baris BARU `shopee_video_ringkasan` — cermin
--    `packages/core/src/pdt/modules.ts` (gerbang `packages/db/src/
--    pdt.registry.test.ts`). Baris `shopee_video` lama SENGAJA tidak disentuh.
--
-- Meta CPAS (`meta_ads`) TIDAK butuh skema: `pdt_fact_ads.sumber` sejak G1-01
-- sudah mendaftarkan `meta_ads`.
-- =============================================================================

CREATE TABLE IF NOT EXISTS pdt_fact_video_periode (
    id                     bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_platform_id     bigint        NOT NULL REFERENCES client_platforms (id),
    periode                date          NOT NULL, -- awal bulan (Q-3), pola sama pdt_fact_promo
    batch_id               bigint        NOT NULL REFERENCES pdt_upload_batch (id),
    parser_versi           integer       NOT NULL,

    gmv_dibuat             numeric(15,2) NULL, -- 'Penjualan(Pesanan Dibuat)' — konsumen: kanal Shopee (basis dibuat), laporan Video
    gmv_siap_dikirim       numeric(15,2) NULL, -- 'Penjualan(Pesanan Siap Dikirim)'
    pesanan_dibuat         integer       NULL,
    pesanan_siap_dikirim   integer       NULL,
    produk_terjual         integer       NULL,
    pembeli                integer       NULL,
    penonton               bigint        NULL,
    ditonton               bigint        NULL,
    penonton_efektif       bigint        NULL,
    ctr                    numeric(9,6)  NULL, -- 'Persentase Klik' apa adanya (rasio 0..1, milik platform)
    atc                    integer       NULL,
    klik_produk            integer       NULL,
    suka                   integer       NULL,
    dibagikan              integer       NULL,
    komentar               integer       NULL,
    pengikut_baru          integer       NULL,
    tingkat_selesai        numeric(9,6)  NULL, -- 'Tingkat Video Selesai Ditonton' apa adanya (rasio 0..1)
    -- Blok "Kunjungan - Sumber Penonton - …": [{label, ditonton, penonton, penonton_efektif}].
    -- Tampilan saja (bukan dimensi skor/kunci join), jumlah sumbernya ditentukan platform.
    sumber_penonton        jsonb         NOT NULL DEFAULT '[]'::jsonb,

    CONSTRAINT ck_pdt_fvp_sumber_array CHECK (jsonb_typeof(sumber_penonton) = 'array'),
    CONSTRAINT ck_pdt_fvp_nonneg CHECK (
        coalesce(gmv_dibuat, 0) >= 0 AND coalesce(gmv_siap_dikirim, 0) >= 0
        AND coalesce(ditonton, 0) >= 0 AND coalesce(penonton, 0) >= 0
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pdt_fact_video_periode ON pdt_fact_video_periode (client_platform_id, periode);
CREATE INDEX IF NOT EXISTS idx_pdt_fact_video_periode_batch ON pdt_fact_video_periode (batch_id);

REVOKE ALL ON public.pdt_fact_video_periode FROM anon;
REVOKE ALL ON public.pdt_fact_video_periode FROM authenticated;
GRANT SELECT ON public.pdt_fact_video_periode TO authenticated;
ALTER TABLE public.pdt_fact_video_periode ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pdt_fact_video_periode_sel ON public.pdt_fact_video_periode;
CREATE POLICY pdt_fact_video_periode_sel ON public.pdt_fact_video_periode FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_client_platform_am(client_platform_id));

COMMENT ON TABLE pdt_fact_video_periode IS
  'Ringkasan Video Shopee per (toko, bulan) dari modul shopee_video_ringkasan (berkas "Video Overview", '
  'satu baris agregat akun — BUKAN per video). Replace-on-recommit per (client_platform_id, periode). '
  'docs/decisions/2026-11-12-pdt-video-shopee-meta-cpas-afiliasi.md';

ALTER TABLE pdt_fact_creator_period ADD COLUMN IF NOT EXISTS komisi numeric(15,2) NULL;
COMMENT ON COLUMN pdt_fact_creator_period.komisi IS
  'Estimasi Komisi(Rp) AMS Shopee (shopee_ams_afiliasi), 2026-11-12. NULL = tidak diketahui '
  '(baris sebelum kolom ini ada, atau TikTok). ROI komisi DITURUNKAN gmv ÷ komisi di laporan.';

INSERT INTO pdt_parser_modul (kode, platform, nama_tampilan, tanda_tangan_kolom, baris_header_hint, kolom_dipanen, kolom_opsional, wajib, versi) VALUES
('shopee_video_ringkasan', 'shopee', 'Shopee — Video (Ringkasan Akun)',
 '{"must": ["Periode Data", "Penonton Efektif"]}'::jsonb,
 1,
 ARRAY['Periode Data','Penjualan(Pesanan Dibuat)','Penjualan(Pesanan Siap Dikirim)','Pesanan(Pesanan Dibuat)',
       'Pesanan(Pesanan Siap Dikirim)','Produk Terjual(Pesanan Dibuat)','Penonton','Ditonton','Penonton Efektif',
       'Persentase Klik','Pembeli(Pesanan Dibuat)','Tambah ke Keranjang','Klik Produk','Suka','Share',
       'Komentar','Pengikut Baru dari Video','Tingkat Video Selesai Ditonton'],
 ARRAY['Penjualan(Pesanan Dibuat)','Penjualan(Pesanan Siap Dikirim)','Pesanan(Pesanan Dibuat)',
       'Pesanan(Pesanan Siap Dikirim)','Produk Terjual(Pesanan Dibuat)','Penonton','Ditonton','Penonton Efektif',
       'Persentase Klik','Pembeli(Pesanan Dibuat)','Tambah ke Keranjang','Klik Produk','Suka','Share',
       'Komentar','Pengikut Baru dari Video','Tingkat Video Selesai Ditonton'],
 false, 1)
ON CONFLICT (kode) DO NOTHING;
