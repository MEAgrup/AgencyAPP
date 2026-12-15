-- ============================================================================
-- USULAN peta Master Service → varian SPK (Draft Kontrak Otomatis, 2026-12-15)
--
-- BUKAN migrasi. Migrasi 20270101090000 sengaja TIDAK mengisi
-- `kontrak_varian_map` (keputusan `docs/decisions/2026-12-15-draft-kontrak-otomatis.md`).
-- Skrip ini hanya USULAN untuk ditinjau Director / Sales Admin. Cara yang
-- dianjurkan tetap lewat UI: menu "Peta Layanan Kontrak" (/kontrak/peta) —
-- setiap perubahan di UI tercatat di audit log; skrip ini TIDAK menulis audit.
--
-- Dasar usulan: docs/legal/templates/01-matriks-varian.md §2 (9 varian paket)
-- dan nama layanan di supabase/seed/msl_kalkulator.csv. Katalog MSL memuat
-- layanan SATUAN (per output / per ad spend), sedangkan template SPK disusun
-- per PAKET. Karena itu sebagian besar baris di bawah ditandai
-- `-- PERLU KONFIRMASI` dan DIKOMENTARI: jalankan hanya setelah pemilik
-- memutuskan layanan satuan itu masuk paket SPK yang mana.
--
-- Pencocokan memakai nama versi aktif terbaru (ILIKE), tidak memakai ID,
-- karena ID MSV- di produksi berbeda dari DB lokal. Idempoten:
-- ON CONFLICT (master_service_id) DO NOTHING — tidak menimpa peta yang sudah
-- diatur lewat UI.
--
-- Jalankan HANYA atas persetujuan pemilik, di dalam transaksi, dan periksa
-- hasil SELECT di akhir sebelum COMMIT.
-- ============================================================================

BEGIN;

WITH layanan AS (
    SELECT DISTINCT ON (v.service_id) v.service_id, v.name
      FROM master_service_versions v
     ORDER BY v.service_id, v.version_no DESC
), usulan(pola, varian) AS (
    VALUES
        -- Baris PERLU KONFIRMASI ditaruh di atas supaya cukup menghapus `-- ` di
        -- depannya tanpa mengurus koma.
        -- ('Store Management (Paket)%',     '2B'),  -- PERLU KONFIRMASI: paket kelola toko + ads; 2B (Traffic Marketplace Basic) atau 2I (Shopee Booster Basic)?
        -- ('Live Streaming (education & selling)%', '2H'), -- PERLU KONFIRMASI: tidak ada varian live streaming di matriks; 2H Content Service Premium paling dekat
        -- ('Educational Videos%',           '2H'),  -- PERLU KONFIRMASI
        -- ('Short Video (Premium)%',        '2H'),  -- PERLU KONFIRMASI
        -- ('Short Video (UGC Style)%',      '2H'),  -- PERLU KONFIRMASI
        -- ('Nano KOL%',                     '2E'),  -- PERLU KONFIRMASI: 2E Endorsement Konten TikTok Basic (paket 10/30/55 Kreator)
        -- ('Micro KOL%',                    '2E'),  -- PERLU KONFIRMASI
        -- ('Macro & Mega KOL%',             '2E'),  -- PERLU KONFIRMASI
        -- ('Massive Video Production%',     '2E'),  -- PERLU KONFIRMASI
        -- ('Product Catalog Photo%',        '2G'),  -- PERLU KONFIRMASI: foto katalog biasanya bagian 2G Buka Toko Online Basic
        -- ('%Shopee Mall%',                 '2D'),  -- PERLU KONFIRMASI: belum ada layanan bernama Shopee Mall di seed
        -- ('%Meta Ads%CPAS%',               '2C'),  -- PERLU KONFIRMASI: belum ada di seed
        -- ('%Shopee Booster%',              '2I'),  -- PERLU KONFIRMASI: belum ada di seed
        -- ('%Traffic Marketplace%',         '2B'),  -- PERLU KONFIRMASI: belum ada di seed
        -- Cocok langsung dengan nama paket di matriks varian (yakin).
        ('GMV Max%',                         '2F'),  -- 20-SPK-2F GMV Max Basic
        ('Awareness & Consideration Ads%',   '2A')   -- 20-SPK-2A Riset & Awareness Ads
)
INSERT INTO kontrak_varian_map (master_service_id, varian, created_by, updated_by)
SELECT l.service_id, u.varian, 'SKRIP-USULAN-2026-12-15', 'SKRIP-USULAN-2026-12-15'
  FROM usulan u
  JOIN layanan l ON l.name ILIKE u.pola
ON CONFLICT (master_service_id) DO NOTHING;

-- Periksa sebelum COMMIT:
SELECT m.master_service_id, l.name, m.varian, m.updated_by
  FROM kontrak_varian_map m
  JOIN (SELECT DISTINCT ON (service_id) service_id, name FROM master_service_versions
         ORDER BY service_id, version_no DESC) l ON l.service_id = m.master_service_id
 ORDER BY m.varian, l.name;

-- COMMIT;   -- ← aktifkan setelah hasil SELECT di atas diperiksa
ROLLBACK;
