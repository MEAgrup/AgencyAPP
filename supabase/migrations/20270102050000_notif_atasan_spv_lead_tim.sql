-- ============================================================================
-- NOTIF-ATASAN — notifikasi untuk atasan divisi kembali sampai ke orangnya.
--
-- Keputusan pemilik 2026-12-25: docs/decisions/2026-12-25-notif-atasan-spv-lead-tim.md.
--
-- `notify_emit` mencari "lead divisi" lewat JABATAN (`role_mappings.level =
-- 'lead'`). Sejak jabatan dirapikan (2026-09-14) hampir tidak ada jabatan
-- ber-level lead, dan sejak 2026-12-15 SPV/Lead adalah peran PER ORANG
-- (`employee_layered_roles`). Akibatnya permintaan persetujuan tidak sampai ke
-- siapa pun. Mulai berkas ini penerimanya:
--
--   * SPV divisi itu, termasuk SPV yang merangkap (`spv_divisi_tambahan`);
--   * Lead yang timnya (`lead_team_members`) memuat aktor atau penerima eksplisit;
--   * pemegang jabatan ber-level lead, seperti sebelumnya.
--
-- Pengingat rutin (`ke_atasan = false`) TIDAK diperluas: penerimanya persis sama
-- dengan sebelum berkas ini. Divisi tanpa atasan tidak menghasilkan penerima.
--
-- Nol tabel/prefix/mesin/event baru (+1 kolom `notif_events.ke_atasan`); tanda
-- tangan `notify_emit` tidak berubah, jadi aman diterapkan sebelum deploy.
-- ============================================================================

ALTER TABLE public.notif_events ADD COLUMN ke_atasan boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.notif_events.ke_atasan IS
  'false = pengingat rutin: resolver divisi tidak diperluas ke SPV / Lead tim. '
  'Cermin CATALOG[..].rutin di packages/core/src/notification.ts.';

UPDATE public.notif_events SET ke_atasan = false
 WHERE event_type IN ('rekap_mingguan_belum_dikonfirmasi', 'catatan_divisi_belum_diisi',
                      'm9.booking.jatuh_tempo', 'm9.campaign.mendekati_akhir',
                      'plan_baris_belum_dieksekusi', 'plan_realisasi_belum_lengkap');

CREATE FUNCTION private.atasan_divisi(p_divisi text, p_staf text[])
RETURNS SETOF text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    -- Jabatan ber-level lead.
    SELECT e.employee_id::text
      FROM employees e
      JOIN role_mappings rm ON rm.divisi = e.divisi AND rm.jabatan = e.jabatan
     WHERE rm.division = p_divisi AND rm.level = 'lead' AND e.status_aktif
    UNION
    -- SPV divisi: divisi utamanya, atau divisi yang dirangkapnya.
    SELECT e.employee_id::text
      FROM employee_layered_roles l
      JOIN employees e ON e.employee_id = l.employee_id AND e.status_aktif
     WHERE l.role = 'spv' AND l.enabled
       AND (EXISTS (SELECT 1 FROM role_mappings rm
                     WHERE rm.divisi = e.divisi AND rm.jabatan = e.jabatan AND rm.division = p_divisi)
            OR EXISTS (SELECT 1 FROM spv_divisi_tambahan t
                        WHERE t.employee_id = l.employee_id AND t.aktif AND t.divisi = p_divisi))
    UNION
    -- Lead yang anggota timnya terlibat (lintas divisi, sesuai cakupan tim).
    SELECT e.employee_id::text
      FROM employee_layered_roles l
      JOIN employees e ON e.employee_id = l.employee_id AND e.status_aktif
      JOIN lead_team_members m ON m.lead_employee_id = l.employee_id AND m.aktif
     WHERE l.role = 'lead' AND l.enabled
       AND m.member_employee_id = ANY (COALESCE(p_staf, ARRAY[]::text[]))
$$;

COMMENT ON FUNCTION private.atasan_divisi(text, text[]) IS
  'NOTIF-ATASAN 2026-12-25: SPV divisi (termasuk yang merangkap), Lead yang timnya memuat salah satu '
  'p_staf, dan jabatan ber-level lead. Satu-satunya definisi "atasan" untuk notifikasi.';

REVOKE EXECUTE ON FUNCTION private.atasan_divisi(text, text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.atasan_divisi(text, text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_emit(
    p_event text, p_entity_type text, p_entity_id text, p_actor text,
    p_deep_link text, p_division text, p_explicit text[], p_notify_actor boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_resolver  text;
    v_ke_atasan boolean;
    v_deep_link text := COALESCE(NULLIF(p_deep_link, ''), '/' || p_entity_type || '/' || p_entity_id);
    v_notified  text[];
BEGIN
    SELECT resolver, ke_atasan INTO v_resolver, v_ke_atasan FROM notif_events WHERE event_type = p_event;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'notification: unknown event %', p_event;
    END IF;

    WITH candidates AS (
        SELECT unnest(COALESCE(p_explicit, ARRAY[]::text[])) AS rid
        UNION ALL
        SELECT a.rid
          FROM private.atasan_divisi(p_division, p_explicit || p_actor) AS a(rid)
         WHERE v_resolver IN ('leadsOfDivision', 'explicitOrLeads')
           AND v_ke_atasan
           AND COALESCE(p_division, '') <> ''
        UNION ALL
        -- Pengingat rutin: hanya jabatan ber-level lead, seperti sebelumnya.
        SELECT e.employee_id
          FROM employees e
          JOIN role_mappings rm ON rm.divisi = e.divisi AND rm.jabatan = e.jabatan
         WHERE v_resolver IN ('leadsOfDivision', 'explicitOrLeads')
           AND NOT v_ke_atasan
           AND COALESCE(p_division, '') <> ''
           AND rm.division = p_division
           AND rm.level = 'lead'
           AND e.status_aktif = true
    ),
    filtered AS (
        SELECT DISTINCT rid FROM candidates
         WHERE rid IS NOT NULL AND rid <> ''
           AND (p_notify_actor OR rid <> p_actor)
    ),
    ins AS (
        INSERT INTO notifications (recipient_employee_id, event_type, entity_type, entity_id, actor_employee_id, deep_link, created_by)
        SELECT rid, p_event, p_entity_type, p_entity_id, p_actor, v_deep_link, p_actor FROM filtered
        RETURNING recipient_employee_id
    )
    SELECT array_agg(recipient_employee_id ORDER BY recipient_employee_id) INTO v_notified FROM ins;

    RETURN jsonb_build_object('ok', true, 'notified', COALESCE(to_jsonb(v_notified), '[]'::jsonb));
END;
$$;
