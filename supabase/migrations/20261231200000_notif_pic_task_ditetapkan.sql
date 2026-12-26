-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan.
-- ============================================================================
-- Katalog notifikasi v32 (+1 event): 109 → 110.
--
-- Keluhan (c) Meryntan (Lead AI Optimizer), email 15 Des 2026 21:02 WIB
-- "[CDPS] Penyesuaian Workflow AI Task Execution Berdasarkan Assignment PIC":
-- Lead menetapkan PIC lewat Detail Brief › Kelola Task › Tetapkan PIC, tetapi
-- staff yang ditunjuk tidak menerima apa pun di lonceng. Akar: `assign()` di
-- packages/domain/src/task.ts hanya `update ... set assigned_pic` + audit
-- `pic_assigned`, tanpa emisi; katalog tidak punya event untuk itu.
--
-- Event `m12.task.pic_ditugaskan` (resolver `explicit`) dipakai untuk
-- entity_type `brief` (Brief-as-task) dan `asset`. Emitter:
-- task.ts `notifyPicDitugaskan`, dalam transaksi `assign`, hanya ke PIC BARU.
--
-- Keputusan: docs/decisions/2026-12-16-notifikasi-pic-task-ditetapkan.md.
-- Description/resolver WAJIB sama persis dengan packages/core/src/notification.ts.
--
-- Urutan deploy: kode aman dideploy SEBELUM migrasi ini (emitter melewati emisi
-- bila event belum ada di notif_events), tetapi notifikasi baru terkirim
-- SESUDAH migrasi ini diterapkan. Nol tabel/prefix/mesin baru.
-- ============================================================================

INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (32,
     'PIC Task M12 ditetapkan — 1 event (m12.task.pic_ditugaskan → PIC baru Brief-as-task / Asset lewat Kelola Task › Tetapkan PIC).',
     1,
     'docs/DECISIONS.md 2026-12-16 (Notifikasi PIC Task ditetapkan — docs/decisions/2026-12-16-notifikasi-pic-task-ditetapkan.md, keluhan Meryntan 15-12)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m12.task.pic_ditugaskan',
     'PIC Task (Brief/Asset) ditetapkan atau diganti lewat Kelola Task — ke PIC baru',
     'explicit', 32);
