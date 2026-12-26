-- LSEB-52 — Assign Advertiser (per layanan) & Assign KOL (per klien) langsung
-- dari Account & Service › Antrean Intake (request Yulianti Handayani, Head of
-- Account, email 2026-12-14; instruksi pemilik Yohan 2026-12-17).
-- Keputusan: docs/decisions/2026-12-17-intake-assign-advertiser-kol.md
--
-- ⚠️ JANGAN diterapkan ke produksi tanpa instruksi eksplisit pemilik.
--
-- Dua KOLOM penunjuk relasi (bukan status, bukan tabel baru) — pola yang sama
-- dengan clients.assigned_am_id (20260722055400): ditulis oleh UPDATE terjaga
-- di domain (account.assignIntakeAdvertisers / account.assignIntakeKol), setiap
-- perubahan menulis baris audit_log immutable sebelum→sesudah.
--
--   services.assigned_advertiser_id  PIC Advertiser DEFAULT per layanan. Brief
--                                    divisi Ads yang lahir untuk layanan ini
--                                    otomatis ber-PIC orang ini (bila masih
--                                    staff Ads aktif), dan Brief Ads terbuka
--                                    yang belum ber-PIC ikut terisi saat
--                                    ditugaskan.
--   clients.assigned_kol_id          PIC KOL DEFAULT per klien — sama untuk
--                                    Brief divisi KOL di semua layanan klien.
--
-- Penggantian PIC per Brief tetap lewat Kelola Task (task.assignPic); PIC Brief
-- yang SUDAH terisi tidak pernah ditimpa oleh default ini.
--
-- Idempoten (IF NOT EXISTS). Gerbang CI: nol tabel baru, nol mesin/event/prefix baru.

ALTER TABLE services ADD COLUMN IF NOT EXISTS assigned_advertiser_id varchar(64) NULL;
ALTER TABLE clients  ADD COLUMN IF NOT EXISTS assigned_kol_id        varchar(64) NULL;

CREATE INDEX IF NOT EXISTS idx_services_assigned_advertiser ON services (assigned_advertiser_id);
CREATE INDEX IF NOT EXISTS idx_clients_assigned_kol ON clients (assigned_kol_id);

COMMENT ON COLUMN services.assigned_advertiser_id IS
  'LSEB-52: PIC Advertiser default layanan (employee_id staff divisi Ads), ditetapkan '
  'dari Antrean Intake. Dipakai sebagai PIC awal Brief divisi Ads layanan ini.';
COMMENT ON COLUMN clients.assigned_kol_id IS
  'LSEB-52: PIC KOL default klien (employee_id staff divisi KOL), ditetapkan dari '
  'Antrean Intake. Dipakai sebagai PIC awal Brief divisi KOL semua layanan klien.';
