-- ============================================================================
-- PDT — alias header ekspor "Analitik toko" berbahasa Inggris (2026-12-22)
-- Keputusan: docs/decisions/2026-12-22-pdt-analitik-toko-inggris-dan-gerbang-mingguan.md
--
-- ADITIF: baris `pdt_kolom_alias` baru (Rule 9, append-only) + satu penyangkal
-- tambahan di tanda tangan `tt_shop_analytics_tokopedia` supaya berkas Analitik
-- toko TikTok berbahasa Inggris tidak cocok ke dua modul. Dijaga set-equal dengan
-- `PDT_KOLOM_ALIAS`/`PDT_MODULES` TS oleh `packages/db/src/pdt.registry.test.ts`.
-- ============================================================================

INSERT INTO pdt_kolom_alias (modul_kode, kolom_kanonik, alias, versi_pertama) VALUES
('tt_shop_analytics', 'Pesanan SKU', 'SKU orders', 1),
('tt_shop_analytics', 'Pengunjung', 'Visitors', 1),
('tt_shop_analytics', 'Persentase konversi', 'Conversion rate', 1),
('tt_shop_analytics', 'Pendapatan bruto', 'Gross revenue', 1),
('tt_shop_analytics', 'Pengembalian dana', 'Refunds', 1),
('tt_shop_analytics', 'GMV dari LIVE kreator', 'Creator LIVE-attributed GMV', 1),
('tt_shop_analytics', 'GMV dari LIVE akun tertaut', 'Linked account LIVE-attributed GMV', 1),
('tt_shop_analytics', 'GMV dari video afiliasi', 'Creator video-attributed GMV', 1),
('tt_shop_analytics', 'GMV dari video akun tertaut', 'Linked account video-attributed GMV', 1),
('tt_shop_analytics_tokopedia', 'Pesanan', 'Orders', 1),
('tt_shop_analytics_tokopedia', 'Pembeli', 'Customers', 1),
('tt_shop_analytics_tokopedia', 'Produk terjual', 'Items sold', 1),
('tt_shop_analytics_tokopedia', 'Pengembalian dana', 'Refunds', 1),
('tt_shop_analytics_tokopedia', 'Pengunjung', 'Visitors', 1),
('tt_shop_analytics_tokopedia', 'Persentase konversi', 'Conversion rate', 1),
('tt_shop_analytics_tokopedia', 'Pendapatan bruto', 'Gross revenue', 1)
ON CONFLICT DO NOTHING;

UPDATE pdt_parser_modul
   SET tanda_tangan_kolom = jsonb_set(
         tanda_tangan_kolom, '{mustNot}',
         '["GMV dari LIVE kreator", "Creator LIVE-attributed GMV", "ID Produk"]'::jsonb)
 WHERE kode = 'tt_shop_analytics_tokopedia';
