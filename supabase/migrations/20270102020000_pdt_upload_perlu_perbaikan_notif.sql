-- ============================================================================
-- Katalog notifikasi v35 (+1 event): 115 → 116. Upload PDT perlu diperbaiki.
--
-- Permintaan pemilik 2026-12-23: tim diberi tahu saat salah unggah data Laporan
-- PDT, beserta apa yang harus diperbaiki. Keputusan:
-- docs/decisions/2026-12-23-pdt-notif-upload-perlu-perbaikan.md.
--
-- Emitter: packages/domain/src/pdt.ts `beritahuPerbaikanUpload`, dijalankan
-- SESUDAH batch tersimpan. Tanpa migrasi ini unggahan tetap berhasil, hanya
-- notifikasinya yang tidak terkirim. Description/resolver WAJIB sama persis
-- dengan packages/core/src/notification.ts. Nol tabel/kolom/prefix/mesin baru.
-- ============================================================================

INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (35,
     'Upload PDT perlu diperbaiki — 1 event (pdt.upload.perlu_perbaikan → pengunggah + AM pemilik klien + Lead Account).',
     1,
     'docs/DECISIONS.md 2026-12-23 (docs/decisions/2026-12-23-pdt-notif-upload-perlu-perbaikan.md)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('pdt.upload.perlu_perbaikan',
     'Batch Upload PDT berhenti atau memuat berkas yang salah — ke pengunggah + AM pemilik klien + Lead Account',
     'explicit', 35);
