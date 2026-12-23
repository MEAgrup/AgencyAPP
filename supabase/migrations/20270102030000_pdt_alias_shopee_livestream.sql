-- ============================================================================
-- PDT — ekspor Shopee LIVE berjudul kolom "Informasi Livestream"
-- Keputusan: docs/decisions/2026-12-23-pdt-shopee-livestream.md
--
-- MURNI ADITIF (Rule 9, append-only). Dijaga set-equal dengan `PDT_KOLOM_ALIAS`
-- TS oleh `packages/db/src/pdt.registry.test.ts`.
-- ============================================================================

INSERT INTO pdt_kolom_alias (modul_kode, kolom_kanonik, alias, versi_pertama) VALUES
('shopee_live', 'Informasi Streaming', 'Informasi Livestream', 1)
ON CONFLICT DO NOTHING;
