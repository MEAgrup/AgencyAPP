-- ============================================================================
-- PDT — alias header ekspor platform versi baru (2026-12-11)
-- Keputusan: docs/decisions/2026-12-11-pdt-identitas-tiktok-non-blocking.md §3
--
-- MURNI ADITIF: baris `pdt_kolom_alias` baru (Rule 9, append-only). Dijaga
-- set-equal dengan `PDT_KOLOM_ALIAS` TS oleh `packages/db/src/pdt.registry.test.ts`.
-- ============================================================================

INSERT INTO pdt_kolom_alias (modul_kode, kolom_kanonik, alias, versi_pertama) VALUES
('shopee_shop_stats', 'Total Penjualan (IDR)', 'Total Penjualan (Rp)', 1),
('shopee_shop_stats', 'Total Penjualan (IDR)', 'Total Penjualan (Rp.)', 1),
('shopee_shop_stats', 'Total Penjualan (IDR)', 'Penjualan (IDR)', 1),
('shopee_live', 'Informasi Streaming', 'Informasi Live Streaming', 1),
('shopee_live', 'Informasi Streaming', 'Info Streaming', 1),
('shopee_live', 'Informasi Streaming', 'Informasi Live', 1),
('shopee_live', 'Informasi Streaming', 'Judul Streaming', 1),
('shopee_live', 'Informasi Streaming', 'Nama Streaming', 1),
('tt_shop_analytics', 'Pesanan', 'Pesanan dibuat', 1),
('tt_shop_analytics', 'Pesanan', 'Jumlah pesanan', 1),
('tt_shop_analytics', 'Pesanan', 'Orders', 1),
('tt_shop_analytics', 'Pembeli', 'Pelanggan', 1),
('tt_shop_analytics', 'Pembeli', 'Jumlah pembeli', 1),
('tt_shop_analytics', 'Pembeli', 'Pembeli unik', 1),
('tt_shop_analytics', 'Pembeli', 'Buyers', 1),
('tt_shop_analytics', 'Pembeli', 'Customers', 1),
('tt_ads_product', 'ID Campaign', 'ID Kampanye', 1),
('tt_ads_product', 'ID Campaign', 'Campaign ID', 1),
('tt_ads_product', 'ID Campaign', 'ID kampanye iklan', 1),
('tt_ads_live', 'ID Campaign', 'ID Kampanye', 1),
('tt_ads_live', 'ID Campaign', 'Campaign ID', 1),
('tt_ads_live', 'ID Campaign', 'ID kampanye iklan', 1),
('tt_ads_product_kampanye', 'ID Campaign', 'ID Kampanye', 1),
('tt_ads_product_kampanye', 'ID Campaign', 'Campaign ID', 1),
('tt_ads_product_kampanye', 'ID Campaign', 'ID kampanye iklan', 1),
('tt_ads_live_kampanye', 'ID Campaign', 'ID Kampanye', 1),
('tt_ads_live_kampanye', 'ID Campaign', 'Campaign ID', 1),
('tt_ads_live_kampanye', 'ID Campaign', 'ID kampanye iklan', 1)
ON CONFLICT DO NOTHING;
