-- ============================================================================
-- Katalog notifikasi v34 (+2 event): 114 → 116. Pengingat Laporan PDT wajib.
--
-- Permintaan pemilik 2026-12-23 ("buat notifikasi pengingatnya"). Keputusan:
-- docs/decisions/2026-12-23-laporan-pdt-wajib-jasa-lama-pengingat.md.
--
-- Emitter: packages/domain/src/pdt-wajib.ts `tickPengingat`, dipanggil job harian
-- Vercel Cron `/api/v1/internal/pdt/laporan-wajib/tick` (08:07 WIB). Idempoten
-- lewat `notifications.entity_id` (AM:bulan:tahap) — tanpa tabel/kolom penanda.
-- Description/resolver WAJIB sama persis dengan packages/core/src/notification.ts.
--
-- URUTAN: terapkan SEBELUM tick pertama yang punya tagihan (paling awal 1 Januari
-- 2027). Tanpa migrasi ini tick gagal utuh dan di-rollback; bagian lain aplikasi
-- tidak terpengaruh. Nol tabel/prefix/mesin baru.
-- ============================================================================

INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (34,
     'Pengingat Laporan PDT wajib — 2 event (pdt.laporan.wajib_pengingat → AM pemilik klien, SPV Account bila klien tanpa AM; pdt.laporan.wajib_terlambat → AM pemilik klien + Lead timnya + SPV Account).',
     2,
     'docs/DECISIONS.md 2026-12-23 (Laporan PDT wajib — docs/decisions/2026-12-23-laporan-pdt-wajib-jasa-lama-pengingat.md)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('pdt.laporan.wajib_pengingat',
     'Laporan PDT wajib bulan lalu belum terbit, sebelum tenggat — ke AM pemilik klien (SPV Account bila klien tanpa AM)',
     'explicitOrLeads', 34),
    ('pdt.laporan.wajib_terlambat',
     'Laporan PDT wajib lewat tenggat dan belum terbit — ke AM pemilik klien + Lead timnya + SPV Account',
     'explicitOrLeads', 34);
