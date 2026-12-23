-- ============================================================================
-- METRIK-TASK-TANPA-JOIN-SERVICES (2026-12-23) — dua pintu baca O52 (b).
-- Rujukan: docs/decisions/2026-12-23-metrik-task-tanpa-join-services.md
--
-- (1) `private.task_transisi(entity_type, entity_ids[])` — transisi status Brief
--     dan Asset dari `audit_log` immutable. Panel "Metrik (read-only)" (M12 §5.1)
--     dan Daily Output (M7 §7) menurunkan angkanya dari log ini, tetapi
--     `audit_log_select` per-aktor: PIC tidak melihat [In Review] / [Revision
--     Requested] / [Approved] yang ditulis AM, dan AM tidak melihat
--     [In Progress] / [Submitted] yang ditulis PIC. Tanpa pintu ini panelnya
--     tampil dengan angka SALAH ("belum approved, nol revisi"), bukan galat.
--     Kembaran `private.ad_campaign_transisi` (20261217010000): hanya
--     (log_id, entity_id, action, created_at) — nol actor, nol JSON
--     before/after — dan hanya untuk entity_type 'brief'/'asset'. Pemanggilnya
--     sudah melewati gerbang baca domain (`canViewTask`, `canSeeDailyOutput`).
--
-- (2) `private.brief_durasi_bulan(brief_id)` — durasi paket (bulan) di balik satu
--     Brief: override per Service, lalu versi MSL yang ter-pin. Dipakai Ads
--     Management Date (M8); `join services` membuat durasinya 0 bagi Advertiser,
--     jadi tanggal selesainya mundur sepanjang durasi paket, tanpa galat.
--
-- Nol policy diubah: `services_select`, `clients_select`, `audit_log_select` tetap.
-- Nol tabel / prefix / mesin / event baru ⇒ gerbang hitungan TETAP.
--
-- URUTAN DEPLOY: terapkan SEBELUM kode yang memanggilnya naik. Murni aditif.
-- ============================================================================

CREATE OR REPLACE FUNCTION private.task_transisi(p_entity_type text, p_entity_ids text[])
RETURNS TABLE (log_id bigint, entity_id text, action text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT a.id, a.entity_id::text, a.action::text, a.created_at
    FROM public.audit_log a
   WHERE p_entity_type IN ('brief', 'asset')
     AND a.entity_type = p_entity_type
     AND a.entity_id = ANY (p_entity_ids)
     AND a.action LIKE 'transition:%'
   ORDER BY a.id ASC
$$;

COMMENT ON FUNCTION private.task_transisi(text, text[]) IS
  'O52 — (log_id, entity_id, action, created_at) transisi status Brief/Asset untuk '
  'metrik recompute-from-log, tanpa membuka audit_log_select. Tanpa actor & JSON '
  'before/after. Pemanggil WAJIB sudah melewati gerbang baca domain.';

CREATE OR REPLACE FUNCTION private.brief_durasi_bulan(p_brief_id text)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT coalesce(sv.durasi_bulan, msv.durasi_bulan)::integer
    FROM public.briefs b
    JOIN public.services sv ON sv.id = b.service_id
    LEFT JOIN public.master_service_versions msv
      ON msv.service_id = sv.master_service_id AND msv.version_no = sv.master_version_no
   WHERE b.id = p_brief_id
$$;

COMMENT ON FUNCTION private.brief_durasi_bulan(text) IS
  'O52 — durasi paket (bulan) di balik satu Brief: override Service, lalu versi MSL '
  'ter-pin. NULL bila tak ada. Tanpa membuka services_select ke divisi eksekusi.';

REVOKE EXECUTE ON FUNCTION private.task_transisi(text, text[]) FROM public;
REVOKE EXECUTE ON FUNCTION private.task_transisi(text, text[]) FROM anon;
GRANT  EXECUTE ON FUNCTION private.task_transisi(text, text[]) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.brief_durasi_bulan(text) FROM public;
REVOKE EXECUTE ON FUNCTION private.brief_durasi_bulan(text) FROM anon;
GRANT  EXECUTE ON FUNCTION private.brief_durasi_bulan(text) TO authenticated, service_role;
