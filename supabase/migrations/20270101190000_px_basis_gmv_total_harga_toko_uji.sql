-- ============================================================================
-- PX-BASIS-TOTAL — Product Exchange membaca GMV TOTAL per produk, membawa
-- harga satuan + nama produk, dan mengecualikan toko uji.
-- Keputusan: docs/decisions/2026-12-22-px-basis-gmv-total-dan-aktivasi.md
--
--  1. `pdt_fact_sku_period.harga_satuan` — "Harga(Rp)" dari `shopee_ams_produk`
--     (kolom ini ADA di ekspor asli, belum pernah dipanen). Level PRODUK INDUK,
--     maka tinggal di fakta level produk, BUKAN disalin ke `pdt_sku_master`
--     yang berkunci per varian (itu mengarang atribusi).
--  2. `px_sku_volume.harga_satuan`/`nama_produk` — hasil pilihan sumber saat
--     recompute, supaya evaluasi dan halaman Kandidat membaca angka yang sama.
--  3. `clients.px_dikecualikan` — toko uji tidak boleh ikut ke katalog MCN.
--  4. View katalog: nama produk jatuh ke fakta bila master tidak punya nama
--     (Shopee: master SKU selalu tanpa nama).
--
-- Semua kolom baru aditif; kode lama tetap berjalan sesudah migrasi ini.
-- ============================================================================

ALTER TABLE public.pdt_fact_sku_period
    ADD COLUMN harga_satuan numeric(15,2) NULL;
COMMENT ON COLUMN public.pdt_fact_sku_period.harga_satuan IS
  'Shopee AMS "Harga(Rp)" — harga listing level produk induk. Konsumen: Product Exchange (price_segment).';

UPDATE public.pdt_parser_modul
   SET kolom_dipanen  = kolom_dipanen || ARRAY['Harga(Rp)']::varchar[],
       kolom_opsional = coalesce(kolom_opsional, '{}') || ARRAY['Harga(Rp)']::varchar[]
 WHERE kode = 'shopee_ams_produk';

ALTER TABLE public.px_sku_volume
    ALTER COLUMN basis DROP DEFAULT,
    ADD COLUMN harga_satuan numeric(15,2) NULL,
    ADD COLUMN nama_produk  varchar(255)  NULL;
COMMENT ON TABLE public.px_sku_volume IS
  'Volume satu bulan kalender per produk (PX-M3-07: kunci platform_product_id, bukan varian) — sumber '
  'pdt_fact_sku_period batch verified, basis GMV TOTAL per platform: Shopee siap_dikirim, TikTok net '
  '(PX-BASIS-TOTAL 2026-12-22). Bukan append-only: UPSERT per recompute (Flow A), riwayat verdict ada '
  'di px_sku_eligibility. Default-deny — gerbang di domain productexchange-m3.ts.';
COMMENT ON COLUMN public.px_sku_volume.harga_satuan IS
  'Urutan sumber: pdt_sku_master.harga_satuan_terakhir → harga listing AMS → harga jual rata-rata (GMV ÷ produk terjual).';

ALTER TABLE public.clients
    ADD COLUMN px_dikecualikan boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.clients.px_dikecualikan IS
  'true = toko uji/dummy; tidak pernah dievaluasi maupun ditampilkan di Product Exchange. Tidak memengaruhi modul lain.';

-- Toko uji yang ada di produksi per 2026-12-22 (nol baris di DB lokal/CI).
UPDATE public.clients SET px_dikecualikan = true
 WHERE id IN ('CLI-202609-0020', 'CLI-202609-0021', 'CLI-202609-0022', 'CLI-202609-0025',
              'CLI-202609-0027', 'CLI-202609-0030', 'CLI-202609-0043', 'CLI-202610-0001',
              'CLI-202611-0017', 'CLI-202611-0018', 'CLI-202611-0028', 'CLI-202611-0034',
              'CLI-202611-0035');

-- Sekaligus menutup bug laten: versi lama menyaring 'lolos' SEBELUM memilih baris terbaru, jadi
-- produk yang verdict terbarunya sudah turun tetap tampil dari baris 'lolos' lamanya.
CREATE OR REPLACE VIEW public.px_catalog_item_v
    WITH (security_invoker = true) AS
WITH terbaru AS (
    SELECT e.*,
           row_number() OVER (
             PARTITION BY e.client_platform_id, e.platform_product_id
             ORDER BY e.dihitung_pada DESC
           ) AS rn
      FROM public.px_sku_eligibility e
     WHERE e.versi_policy = (SELECT max(versi) FROM public.px_eligibility_policy WHERE aktif = true)
),
nama_produk AS (
    SELECT DISTINCT ON (s.client_platform_id, s.platform_product_id)
           s.client_platform_id, s.platform_product_id, s.nama_produk
      FROM public.pdt_sku_master s
     ORDER BY s.client_platform_id, s.platform_product_id, s.id
)
SELECT
    t.client_platform_id,
    t.platform_product_id,
    COALESCE(n.nama_produk, (
        SELECT f.nama_produk FROM public.pdt_fact_sku_period f
         WHERE f.client_platform_id = t.client_platform_id
           AND f.platform_product_id = t.platform_product_id
           AND f.nama_produk IS NOT NULL
         ORDER BY f.periode DESC LIMIT 1
    ))::varchar(255) AS nama_produk,
    cp.platform,
    cl.id AS client_id,
    cl.toko AS nama_toko,
    t.level2_category,
    t.price_segment,
    EXISTS (
        SELECT 1 FROM public.pdt_fact_sku_period f
         WHERE f.client_platform_id = t.client_platform_id
           AND f.platform_product_id = t.platform_product_id
           AND f.gmv_dari_kreator > 0
    ) AS sudah_afiliasi,
    t.dihitung_pada
FROM terbaru t
JOIN public.client_platforms cp ON cp.id = t.client_platform_id
JOIN public.clients cl ON cl.id = cp.client_id
LEFT JOIN nama_produk n ON n.client_platform_id = t.client_platform_id AND n.platform_product_id = t.platform_product_id
WHERE t.rn = 1 AND t.verdict = 'lolos' AND NOT cl.px_dikecualikan;

