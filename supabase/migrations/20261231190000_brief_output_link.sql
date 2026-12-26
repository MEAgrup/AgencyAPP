-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan.
-- ============================================================================
-- LINK HASIL PENGERJAAN pada Brief-as-task (M12 §3, edge [In Progress] → [Submitted])
--
-- Keputusan: `docs/decisions/2026-12-16-link-hasil-brief-task.md`.
-- Pemicu: email Meryntan (Lead AI Optimizer) 15 Des 2026 21:02 WIB,
-- "[CDPS] Penyesuaian Workflow AI Task Execution Berdasarkan Assignment PIC",
-- keluhan (b): staff AI Optimizer tidak punya tempat melampirkan link hasil saat
-- Submit Brief, jadi Lead dan AM tidak bisa memeriksa output di CDPS.
--
-- Satu kolom, cermin persis `assets.output_link` (M7 §4 Rule 3,
-- `20260722055609_assets.sql`): `text NULL`, tanpa CHECK — tetangganya juga
-- tanpa CHECK; kewajiban dan trim ditegakkan di gerbang link engine M12
-- (`TaskSource.submitLinkCol`, `packages/domain/src/task.ts`), ditulis dalam
-- transaksi yang sama dengan transisi.
--
--   NULL  = belum pernah disubmit dengan link (Brief lama, atau divisi yang
--           link-nya opsional dan dikosongkan).
--
-- Kewajiban per divisi TIDAK di DB: daftarnya satu konstanta domain
-- (`BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS`, awalnya hanya 'AI Optimizer'), jadi
-- menambah divisi wajib tidak butuh migrasi.
--
-- Tidak dibekukan sebelum [Approved]: submit ulang sesudah rework boleh
-- mengganti link (sama seperti Asset). Riwayat link tidak hilang — setiap
-- penggantian terjadi pada edge yang ditulis `sm_transition` ke audit_log.
--
-- Portal klien TIDAK membaca kolom ini (data layer allow-list portal tidak
-- memilih kolom Brief apa pun selain status untuk roll-up layanan).
--
-- Tidak ada gate hitungan di `scripts/db-rebuild.sh` / CI yang berubah:
-- gate-gate itu menghitung tabel/baris katalog, bukan kolom.
-- ============================================================================

ALTER TABLE public.briefs
  ADD COLUMN IF NOT EXISTS output_link text NULL;

COMMENT ON COLUMN public.briefs.output_link IS
  'Link hasil pengerjaan Brief-as-task, ditulis atomik oleh engine M12 saat [In Progress]→[Submitted]. Wajib untuk divisi di BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS (domain), opsional selainnya. Keputusan 2026-12-16-link-hasil-brief-task.';
