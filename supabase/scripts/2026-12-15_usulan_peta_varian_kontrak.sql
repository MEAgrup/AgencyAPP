-- ============================================================================
-- Peta Master Service → varian SPK (Draft Kontrak Otomatis, 2026-12-15)
--
-- BUKAN migrasi. Migrasi 20270101090000 sengaja TIDAK mengisi
-- `kontrak_varian_map` (brief §2.2 "Migrasi tidak mengisi data produksi").
-- Cara yang dianjurkan tetap lewat UI "Peta Layanan Kontrak" (/kontrak/peta):
-- setiap perubahan di UI tercatat di audit log; skrip ini TIDAK menulis audit.
--
-- Isi = §2a keputusan pemilik 15 Des 2026 ("Coba petakan dl kalau ada yg
-- bingung kita bahas"): HANYA 6 layanan yang namanya SAMA dengan nama paket
-- di docs/legal/templates/01-matriks-varian.md §2. ID di bawah adalah ID
-- katalog PRODUKSI (dibaca 15 Des 2026).
--
-- Pengaman ganda: baris hanya masuk bila master_service_id ADA dan nama versi
-- terbarunya SAMA (tanpa beda huruf besar/kecil & spasi tepi) dengan nama yang
-- tertulis di sini. ID yang tidak ada / namanya berubah ⇒ dilewati dan tampil
-- "TIDAK COCOK" di SELECT pemeriksa.
--
-- Layanan ambigu (§2b: GMV MAX PREMIUM/PRO/Event, SHOPEE BOOSTER PREMIUM/PRO/
-- Event, Buka Toko Online Premium/Pro, Content Service Premium+, META ADS/
-- TIKTOK ADS/GOOGLE ADS, Jasa Iklan Shopee 10 SKU, traffic seo, Awareness &
-- Consideration Ads Spending, Massive/Shopee Video Affiliate, KOL, Traffic
-- Tiktok Shop 360, Store Management, dll.) SENGAJA tidak ada di sini —
-- menunggu pembahasan pemilik, lalu diatur Director / Sales Admin di UI.
-- Tebakan versi pertama skrip ini ("GMV Max%" → 2F, "Awareness & Consideration
-- Ads Spending%" → 2A) DIHAPUS.
--
-- Idempoten: ON CONFLICT (master_service_id) DO NOTHING — tidak menimpa peta
-- yang sudah diatur lewat UI. Diakhiri ROLLBACK: ganti ke COMMIT hanya setelah
-- pemilik ACC dan hasil SELECT diperiksa. JANGAN dijalankan tanpa ACC.
-- ============================================================================

BEGIN;

WITH usulan(master_service_id, nama, varian) AS (
    VALUES
        ('MSV-202608-0014', 'Jasa Iklan Traffic Marketplace Basic', '2B'),  -- 20-SPK-2B Traffic Marketplace Basic
        ('MSV-202608-0005', 'Jasa Pengajuan Shopee Mall',           '2D'),  -- 20-SPK-2D Pengajuan Shopee Mall
        ('MSV-202608-0008', 'GMV MAX MEA BASIC',                    '2F'),  -- 20-SPK-2F GMV Max Basic
        ('MSV-202608-0002', 'Jasa Buka Toko Online Basic',          '2G'),  -- 20-SPK-2G Buka Toko Online Basic
        ('MSV-202608-0037', 'Content Service Premium',              '2H'),  -- 20-SPK-2H Content Service Premium
        ('MSV-202608-0011', 'SHOPEE BOOSTER BASIC',                 '2I')   -- 20-SPK-2I Shopee Booster Basic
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
        ('MSV-202608-0014', 'Jasa Iklan Traffic Marketplace Basic', '2B'),
        ('MSV-202608-0005', 'Jasa Pengajuan Shopee Mall',           '2D'),
        ('MSV-202608-0008', 'GMV MAX MEA BASIC',                    '2F'),
        ('MSV-202608-0002', 'Jasa Buka Toko Online Basic',          '2G'),
        ('MSV-202608-0037', 'Content Service Premium',              '2H'),
        ('MSV-202608-0011', 'SHOPEE BOOSTER BASIC',                 '2I')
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
