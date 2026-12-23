-- ============================================================================
-- Alur kerja advertiser tersambung (M8) — instruksi pemilik 2026-12-23
-- "Buat semua kampanye otomatis jalan / jalankan semua usulan perbaikan sistem".
-- Keputusan: docs/decisions/2026-12-23-alur-advertiser-dan-kampanye-otomatis.md
--
-- 1. Hasil riset yang DIPAKAI sebuah kampanye (SKU, video winning, saran budget)
--    disimpan sebagai snapshot di `ad_campaigns`. Isinya disusun SERVER dari
--    payload `screening_run` / `adsscanner_run` yang beku, bukan kiriman peramban.
-- 2. Katalog notifikasi v34 (+1 event): lonceng ke advertiser saat ditugaskan.
--
-- Nol tabel, nol prefix ID, nol mesin/edge status baru. Mulai otomatis memakai
-- edge `[Setting] -> [Active]` yang sudah ada.
--
-- URUTAN DEPLOY: migrasi ini DULU, baru kode (`createCampaign` menulis dan
-- `getCampaign` membaca tiga kolom di bawah). Kode lama aman sesudah migrasi:
-- ketiganya nullable / ber-default.
-- ============================================================================

ALTER TABLE ad_campaigns
    ADD COLUMN IF NOT EXISTS riset_run_id varchar(32) NULL,
    ADD COLUMN IF NOT EXISTS riset_sku    jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS riset_video  jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE ad_campaigns
    ADD CONSTRAINT ck_adc_riset_sku_shape   CHECK (jsonb_typeof(riset_sku) = 'array'),
    ADD CONSTRAINT ck_adc_riset_video_shape CHECK (jsonb_typeof(riset_video) = 'array'),
    -- Snapshot tanpa sumber tidak bisa ditelusuri balik.
    ADD CONSTRAINT ck_adc_riset_sumber CHECK (
        riset_run_id IS NOT NULL OR (riset_sku = '[]'::jsonb AND riset_video = '[]'::jsonb));

COMMENT ON COLUMN ad_campaigns.riset_run_id IS
  'Run riset yang dipakai kampanye ini: SCR- (Shopee Screening SKU) atau ASR- (TikTok Ads Scanner). NULL = dibuat tanpa riset.';
COMMENT ON COLUMN ad_campaigns.riset_sku IS
  'Snapshot SKU terpilih dari run riset: [{kode, nama, label, budget_harian, cpc_maks}]. Disusun server dari payload run.';
COMMENT ON COLUMN ad_campaigns.riset_video IS
  'Snapshot video winning terpilih dari ASR-: [{url, kreator, caption, sku, gpm, gmv}]. Disusun server dari payload run.';

INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (34,
     'Advertiser ditugaskan — 1 event (m8.advertiser.ditugaskan → advertiser yang baru ditetapkan untuk layanan klien).',
     1,
     'docs/DECISIONS.md 2026-12-23 (Advertiser ditugaskan — docs/decisions/2026-12-23-alur-advertiser-dan-kampanye-otomatis.md)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m8.advertiser.ditugaskan',
     'Advertiser ditetapkan untuk layanan klien (Assign Advertiser) — ke advertiser baru',
     'explicit', 34);
