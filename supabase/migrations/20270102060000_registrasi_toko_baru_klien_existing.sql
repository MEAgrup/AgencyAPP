-- =============================================================================
-- Registrasi Toko Baru Klien Existing + sinkronisasi status [Closed-Success]
-- pada lead_record (ACC pemilik 2026-12-26, spesifikasi & mockup OD 2026-12-21).
--
-- 1) prospect_attempts.is_existing_client_store:
--    Menandai prospek yang lahir dari menu Akuisisi -> Registrasi Toko Baru
--    Klien Existing. Saat closing, prospek ini melahirkan Client ID,
--    Transaction ID, dan Service ID baru di bawah Lead ID yang sama tanpa
--    menimpa leads.winning_attempt_id ataupun menutup prospek toko lain.
--
-- 2) qualified_forms.informasi_pendukung:
--    Menyimpan catatan kualifikasi tambahan ("Informasi Pendukung") dari
--    Tahap 1 form Registrasi Toko Baru Klien Existing (mockup OD).
--
-- 3) lead_record -> [Closed-Success] + backfill:
--    Sebelumnya resolveWin hanya mengisi leads.winning_attempt_id tanpa
--    menggerakkan leads.record_status ke '[Closed-Success]', sehingga dedup
--    registrasi lead biasa meloloskan nomor HP klien lama hingga gagal di
--    ujung Closing ("lead win already resolved").
-- =============================================================================

ALTER TABLE prospect_attempts
  ADD COLUMN IF NOT EXISTS is_existing_client_store boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_prsp_existing_store
  ON prospect_attempts (lead_id)
  WHERE is_existing_client_store = true;

ALTER TABLE qualified_forms
  ADD COLUMN IF NOT EXISTS informasi_pendukung text NULL;

INSERT INTO sm_edges (machine, from_state, to_state, require_lead)
VALUES
  ('lead_record', 'active', '[Closed-Success]', false),
  ('lead_record', '[Pool]', '[Closed-Success]', false)
ON CONFLICT (machine, from_state, to_state) DO NOTHING;

INSERT INTO sm_terminal_states (machine, state)
VALUES
  ('lead_record', '[Closed-Success]')
ON CONFLICT (machine, state) DO NOTHING;

UPDATE leads
   SET record_status = '[Closed-Success]'
 WHERE winning_attempt_id IS NOT NULL
   AND record_status NOT IN ('[Closed-Success]', '[Deleted]');
