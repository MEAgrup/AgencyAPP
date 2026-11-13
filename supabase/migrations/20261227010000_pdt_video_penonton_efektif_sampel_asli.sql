-- ============================================================================
-- ALIAS `shopee_video_ringkasan`: 'Penonton Efektif' ← 'Penonton Efektif (Menonton >3 detik)'
-- docs/decisions/2026-11-13-pdt-video-penonton-efektif-sampel-asli.md
--
-- KENAPA: modul ini lahir 2026-11-12 (`20261226010000_pdt_video_shopee_meta_afiliasi.sql`) dengan
-- ejaan kolom tebakan dari fixture mesin laporan lama. Berkas ASLI "Video Overview" (sampel tim
-- assessment, 2026-11-12) menulis sel `Penonton Efektif (Menonton >3 detik)`. Karena
-- `validasiKolomOpsional` membandingkan PER SEL, setiap berkas asli turun ke
-- `parse_status='sebagian'` ("kolom opsional 'Penonton Efektif' tidak ditemukan") walau nilainya
-- terbaca benar. Baris fakta TIDAK berubah — hanya label status unggahan.
--
-- MURNI ADITIF (syarat pemilik 2026-11-12): satu baris `pdt_kolom_alias` (Rule 9, append-only).
-- `pdt_parser_modul` TIDAK disentuh — kanonik tetap 'Penonton Efektif', pola sama alias CTR
-- `meta_ads` (`20261122010000_g1_02_koreksi_kolom_dipanen_dan_alias.sql`). Dijaga set-equal
-- dengan `PDT_KOLOM_ALIAS` TS oleh `packages/db/src/pdt.registry.test.ts`.
-- ============================================================================

INSERT INTO pdt_kolom_alias (modul_kode, kolom_kanonik, alias, versi_pertama) VALUES
('shopee_video_ringkasan', 'Penonton Efektif', 'Penonton Efektif (Menonton >3 detik)', 1)
ON CONFLICT DO NOTHING;
