-- ============================================================================
-- PAYMENT HISTORY — notifikasi refund / alih jasa menunggu verifikasi
-- (keputusan Yohan butir f, revisi PR #606, 2026-11-28).
--
-- Satu event katalog v29 `m5.penyesuaian.menunggu_verifikasi`, dipancarkan
-- `paymenthistory.createPenyesuaian` dalam transaksi yang sama dengan INSERT
-- baris `PAD-` (atomik, lewat `notify_emit` — mekanisme bell in-app yang sama
-- dengan fitur lain, bukan channel baru).
--
-- Penerima: resolver `explicit` — domain menghitung daftarnya (semua karyawan
-- aktif divisi Finance staff/lead + Director layered), `notify_emit`
-- mengeluarkan penginputnya (`p_notify_actor = false`). `leadsOfDivision`
-- tidak cukup: Finance STAFF juga verifikator sah, dan Director tidak
-- tercapai lewat divisi (preseden `finance.directorIds`).
--
-- "Selesai" saat diputus: `verifikasiPenyesuaian` menandai terbaca SEMUA
-- notifikasi event ini untuk PAD- tersebut lewat `mark_notification_read` —
-- satu-satunya jalur UPDATE `notifications` (hanya `read_at`). Tidak ada
-- penghapusan (aturan rumah #8).
--
-- Gate: notif_events 103 → 104. Nol tabel/prefix/mesin.
-- ============================================================================

INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (29,
     'Payment History — 1 event (m5.penyesuaian.menunggu_verifikasi → Finance + Director, bukan penginput; ditandai terbaca saat diputus).',
     1,
     'docs/DECISIONS.md 2026-11-28 (Payment History — docs/decisions/2026-11-28-payment-history.md, keputusan Yohan butir f)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m5.penyesuaian.menunggu_verifikasi',
     'Refund / alih jasa baru menunggu verifikasi — ke Finance dan Director (bukan penginput)',
     'explicit', 29);
