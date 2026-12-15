-- ============================================================================
-- Peta Master Service → varian SPK (Draft Kontrak Otomatis, 2026-12-15)
--
-- BUKAN migrasi. Migrasi 20270101090000 sengaja TIDAK mengisi
-- `kontrak_varian_map` (brief §2.2 "Migrasi tidak mengisi data produksi").
-- Cara yang dianjurkan tetap lewat UI "Peta Layanan Kontrak" (/kontrak/peta):
-- setiap perubahan di UI tercatat di audit log; skrip ini TIDAK menulis audit.
--
-- Isi = keputusan pemilik 15 Des 2026 (dua tahap):
--   • 16:xx — §2a: 6 layanan yang namanya SAMA dengan nama paket di
--     docs/legal/templates/01-matriks-varian.md §2.
--   • 20:01 — keputusan 1: versi Premium/Pro/Event memakai template versi
--     Basic-nya (2F GMV Max, 2G Buka Toko, 2H Content Service, 2I Shopee
--     Booster); keputusan 3: layanan endorsement/affiliate (Massive Video
--     Affiliate, Shopee Video Affiliate, Nano/Micro/Macro & Mega KOL) → 2E.
--     Untuk 2E, paket 10/30/55 Kreator dan durasi 30/45/60 hari TETAP diisi
--     tim di Data Kontrak — skrip ini tidak menebaknya.
-- ID di bawah adalah ID katalog PRODUKSI (dibaca 15 Des 2026).
--
-- Pengaman ganda: baris hanya masuk bila master_service_id ADA dan nama versi
-- terbarunya SAMA (tanpa beda huruf besar/kecil & spasi tepi) dengan nama yang
-- tertulis di sini. ID yang tidak ada / namanya berubah ⇒ dilewati dan tampil
-- "TIDAK COCOK" di SELECT pemeriksa.
--
-- SENGAJA TIDAK DIPETAKAN (tetap tanpa peta → draft tidak dibuat untuk item
-- itu dan tim melihat pesan "belum dipetakan"):
--   • keputusan 2: MSV-202608-0017 META ADS/TIKTOK ADS/GOOGLE ADS;
--   • keputusan 4 (pemilik minta daftar layanan + satuan itemnya dulu):
--     MSV-202608-0018/0019/0020 Traffic Tiktok Shop 360 Service Basic/
--     Premium/PREMIUM+, MSV-202607-0001 Store Management (Paket),
--     MSV-202609-0007 Jasa Iklan Shopee 10 SKU, MSV-202608-0043/0044 traffic
--     seo awareness/consideration, MSV-202607-0002 Awareness & Consideration
--     Ads Spending;
--   • MSV-202608-0015 [JANGAN DIPAKAI] (duplikat lama) dan seluruh daftar §2c;
--   • MSV-202607-0020 Massive Video Production — DITANYAKAN di PR (2E atau
--     bukan), belum dipetakan.
-- Tebakan versi pertama skrip ini ("GMV Max%" → 2F, "Awareness & Consideration
-- Ads Spending%" → 2A) DIHAPUS; semua baris kini by ID + nama persis.
--
-- Idempoten: ON CONFLICT (master_service_id) DO NOTHING — tidak menimpa peta
-- yang sudah diatur lewat UI. Diakhiri ROLLBACK: ganti ke COMMIT hanya setelah
-- pemilik ACC dan hasil SELECT diperiksa. JANGAN dijalankan tanpa ACC.
-- ============================================================================

BEGIN;

WITH usulan(master_service_id, nama, varian) AS (
    VALUES
        ('MSV-202608-0014', 'Jasa Iklan Traffic Marketplace Basic'        , '2B'),  -- 20-SPK-2B Traffic Marketplace Basic
        ('MSV-202608-0005', 'Jasa Pengajuan Shopee Mall'                  , '2D'),  -- 20-SPK-2D Pengajuan Shopee Mall
        ('MSV-202608-0031', 'Massive Video Affiliate Basic'               , '2E'),  -- keputusan 3: endorsement/affiliate → 2E
        ('MSV-202608-0032', 'Massive Video Affiliate Premium'             , '2E'),  -- keputusan 3
        ('MSV-202608-0033', 'Massive Video Affiliate Premium+'            , '2E'),  -- keputusan 3
        ('MSV-202609-0001', 'Massive Video Basic 100 video'               , '2E'),  -- keputusan 3
        ('MSV-202608-0027', 'Shopee Video Affiliate 1 affiliate 3 video'  , '2E'),  -- keputusan 3
        ('MSV-202608-0028', 'Shopee Video Affiliate 1 affiliate 5 video'  , '2E'),  -- keputusan 3
        ('MSV-202608-0029', 'Shopee Video Affiliate 3 affiliate 3 video'  , '2E'),  -- keputusan 3
        ('MSV-202608-0030', 'Shopee Video Affiliate 3 affiliate 5 video'  , '2E'),  -- keputusan 3
        ('MSV-202607-0017', 'Nano KOL (1K–10K followers)'                 , '2E'),  -- keputusan 3
        ('MSV-202607-0018', 'Micro KOL (10K–50K followers)'               , '2E'),  -- keputusan 3
        ('MSV-202607-0019', 'Macro & Mega KOL (50K–500K followers)'       , '2E'),  -- keputusan 3
        ('MSV-202608-0008', 'GMV MAX MEA BASIC'                           , '2F'),  -- 20-SPK-2F GMV Max Basic
        ('MSV-202608-0009', 'GMV MAX PREMIUM'                             , '2F'),  -- keputusan 1: ikut Basic
        ('MSV-202608-0010', 'GMV MAX MEA PRO'                             , '2F'),  -- keputusan 1
        ('MSV-202612-0001', 'Jasa GMV MAX PAKET A Event'                  , '2F'),  -- keputusan 1
        ('MSV-202612-0002', 'Jasa GMV MAX PAKET B Event'                  , '2F'),  -- keputusan 1
        ('MSV-202608-0002', 'Jasa Buka Toko Online Basic'                 , '2G'),  -- 20-SPK-2G Buka Toko Online Basic
        ('MSV-202608-0003', 'Jasa Buka Toko Online Premium'               , '2G'),  -- keputusan 1
        ('MSV-202608-0004', 'Jasa Buka Toko Online Pro'                   , '2G'),  -- keputusan 1
        ('MSV-202608-0037', 'Content Service Premium'                     , '2H'),  -- 20-SPK-2H Content Service Premium
        ('MSV-202608-0038', 'Content Service Premium+'                    , '2H'),  -- keputusan 1
        ('MSV-202608-0011', 'SHOPEE BOOSTER BASIC'                        , '2I'),  -- 20-SPK-2I Shopee Booster Basic
        ('MSV-202608-0012', 'SHOPEE BOOSTER PREMIUM'                      , '2I'),  -- keputusan 1
        ('MSV-202608-0013', 'SHOPEE BOOSTER PRO'                          , '2I'),  -- keputusan 1
        ('MSV-202612-0003', 'Jasa SHOPEE BOOSTER Paket EVENT'             , '2I')   -- keputusan 1
), terbaru AS (
    SELECT DISTINCT ON (v.service_id) v.service_id, v.name
      FROM master_service_versions v
     ORDER BY v.service_id, v.version_no DESC
), cocok AS (
    SELECT u.master_service_id, u.varian
      FROM usulan u
      JOIN terbaru t ON t.service_id = u.master_service_id
     WHERE lower(btrim(t.name)) = lower(btrim(u.nama))
)
INSERT INTO kontrak_varian_map (master_service_id, varian, created_by, updated_by)
SELECT master_service_id, varian, 'SKRIP-PETA-2026-12-15', 'SKRIP-PETA-2026-12-15'
  FROM cocok
ON CONFLICT (master_service_id) DO NOTHING;

-- Pemeriksa: setiap baris usulan, nama di katalog, dan peta yang berlaku sekarang.
WITH usulan(master_service_id, nama, varian) AS (
    VALUES
        ('MSV-202608-0014', 'Jasa Iklan Traffic Marketplace Basic'        , '2B'),
        ('MSV-202608-0005', 'Jasa Pengajuan Shopee Mall'                  , '2D'),
        ('MSV-202608-0031', 'Massive Video Affiliate Basic'               , '2E'),
        ('MSV-202608-0032', 'Massive Video Affiliate Premium'             , '2E'),
        ('MSV-202608-0033', 'Massive Video Affiliate Premium+'            , '2E'),
        ('MSV-202609-0001', 'Massive Video Basic 100 video'               , '2E'),
        ('MSV-202608-0027', 'Shopee Video Affiliate 1 affiliate 3 video'  , '2E'),
        ('MSV-202608-0028', 'Shopee Video Affiliate 1 affiliate 5 video'  , '2E'),
        ('MSV-202608-0029', 'Shopee Video Affiliate 3 affiliate 3 video'  , '2E'),
        ('MSV-202608-0030', 'Shopee Video Affiliate 3 affiliate 5 video'  , '2E'),
        ('MSV-202607-0017', 'Nano KOL (1K–10K followers)'                 , '2E'),
        ('MSV-202607-0018', 'Micro KOL (10K–50K followers)'               , '2E'),
        ('MSV-202607-0019', 'Macro & Mega KOL (50K–500K followers)'       , '2E'),
        ('MSV-202608-0008', 'GMV MAX MEA BASIC'                           , '2F'),
        ('MSV-202608-0009', 'GMV MAX PREMIUM'                             , '2F'),
        ('MSV-202608-0010', 'GMV MAX MEA PRO'                             , '2F'),
        ('MSV-202612-0001', 'Jasa GMV MAX PAKET A Event'                  , '2F'),
        ('MSV-202612-0002', 'Jasa GMV MAX PAKET B Event'                  , '2F'),
        ('MSV-202608-0002', 'Jasa Buka Toko Online Basic'                 , '2G'),
        ('MSV-202608-0003', 'Jasa Buka Toko Online Premium'               , '2G'),
        ('MSV-202608-0004', 'Jasa Buka Toko Online Pro'                   , '2G'),
        ('MSV-202608-0037', 'Content Service Premium'                     , '2H'),
        ('MSV-202608-0038', 'Content Service Premium+'                    , '2H'),
        ('MSV-202608-0011', 'SHOPEE BOOSTER BASIC'                        , '2I'),
        ('MSV-202608-0012', 'SHOPEE BOOSTER PREMIUM'                      , '2I'),
        ('MSV-202608-0013', 'SHOPEE BOOSTER PRO'                          , '2I'),
        ('MSV-202612-0003', 'Jasa SHOPEE BOOSTER Paket EVENT'             , '2I') 
), terbaru AS (
    SELECT DISTINCT ON (v.service_id) v.service_id, v.name
      FROM master_service_versions v
     ORDER BY v.service_id, v.version_no DESC
)
SELECT u.master_service_id,
       u.nama                    AS nama_usulan,
       t.name                    AS nama_katalog,
       u.varian                  AS varian_usulan,
       m.varian                  AS varian_berlaku,
       CASE WHEN t.service_id IS NULL THEN 'TIDAK COCOK: ID tidak ada'
            WHEN lower(btrim(t.name)) <> lower(btrim(u.nama)) THEN 'TIDAK COCOK: nama berbeda'
            WHEN m.varian IS DISTINCT FROM u.varian THEN 'SUDAH DIPETAKAN LAIN (tidak ditimpa)'
            ELSE 'OK' END        AS hasil
  FROM usulan u
  LEFT JOIN terbaru t ON t.service_id = u.master_service_id
  LEFT JOIN kontrak_varian_map m ON m.master_service_id = u.master_service_id
 ORDER BY u.varian;

-- COMMIT;   -- ← aktifkan hanya setelah ACC pemilik dan hasil SELECT di atas "OK"
ROLLBACK;
