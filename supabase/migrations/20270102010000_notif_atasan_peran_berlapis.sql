-- ============================================================================
-- NOTIFIKASI ATASAN DIHITUNG DARI PERAN BERLAPIS, BUKAN DARI JABATAN
--
-- Keputusan: docs/decisions/2026-12-23-notif-atasan-peran-berlapis.md
-- (pemilik, 23 Des 2026).
--
-- MASALAH. `notify_emit` mencari atasan lewat `role_mappings.level = 'lead'`.
-- Sejak perapihan role mapping 14 Sep 2026 baris jabatan ber-level lead praktis
-- habis (sisa satu: Live Stream); lead/SPV menjadi peran per ORANG di
-- `employee_layered_roles`. Akibatnya setiap event `leadsOfDivision` nol
-- penerima, dan `explicitOrLeads` kehilangan salinan atasannya, tanpa galat.
--
-- ATURAN BARU (berlaku untuk kedua resolver, hanya bila `p_division` terisi)
--   1. SPV: level efektif `spv` yang mencakup divisi itu — divisi utama ATAU
--      `spv_divisi_tambahan` aktif.
--   2. Lead tim: level efektif `lead` yang punya anggota tim AKTIF di antara
--      orang yang terlibat = penerima eksplisit + aktor. Lintas divisi.
--   3. Divisi tanpa satu pun SPV aktif: Lead di divisi itu (cadangan).
--   4. Tiga pengingat massal (`notif_events.salin_spv = false`) melewati
--      langkah 1. Langkah 2 dan 3 tetap berlaku.
--   `p_division` kosong tetap berarti "jangan naik ke atasan" (dipakai
--   pengingat interview harian sebelum eskalasi).
--
-- Level, divisi, dan divisi tambahan dibaca dari `employee_claims`, resolver
-- yang sama dengan JWT, supaya penerima notifikasi dan hak akses tidak bisa
-- berselisih.
--
-- TIDAK DISENTUH: resolver dan versi katalog, jumlah event, data karyawan,
-- notifikasi lama (nol kirim susulan).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Penanda per event: apakah SPV divisi menerima salinan.
--    DEFAULT true = nol UPDATE atas baris v1 yang beku.
-- ---------------------------------------------------------------------------
ALTER TABLE public.notif_events
  ADD COLUMN salin_spv boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.notif_events.salin_spv IS
  'false = pengingat massal yang TIDAK disalin ke SPV divisi (keputusan 2026-12-23); PIC/AM, Lead tim, dan Lead '
  'cadangan divisi tanpa SPV tetap menerima. Hanya bermakna untuk resolver leadsOfDivision/explicitOrLeads. '
  'Cermin: CATALOG[...].salinSpv di packages/core/src/notification.ts.';

DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.notif_events SET salin_spv = false
   WHERE event_type IN ('rekap_mingguan_belum_dikonfirmasi',
                        'catatan_divisi_belum_diisi',
                        'm9.booking.jatuh_tempo');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'notif_atasan: harusnya 3 event pengingat, ketemu %', v_n;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Lead yang timnya memuat salah satu dari p_subjek.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.lead_tim_dari(p_subjek text[])
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT DISTINCT m.lead_employee_id::text
    FROM public.lead_team_members m
    JOIN public.employees e ON e.employee_id = m.lead_employee_id AND e.status_aktif
   WHERE m.aktif
     AND m.member_employee_id::text = ANY (coalesce(p_subjek, ARRAY[]::text[]))
     -- SPV yang masih punya baris tim bukan Lead (cermin jwt_team_member_ids).
     AND public.employee_claims(m.lead_employee_id::text) ->> 'level' = 'lead'
$$;

COMMENT ON FUNCTION private.lead_tim_dari(text[]) IS
  '2026-12-23: employee_id Lead aktif (level efektif lead) yang punya anggota tim aktif di antara p_subjek.';

-- ---------------------------------------------------------------------------
-- 3. Atasan sebuah divisi untuk satu kejadian.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.penerima_atasan(
  p_division  text,
  p_subjek    text[]  DEFAULT ARRAY[]::text[],
  p_salin_spv boolean DEFAULT true
)
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  WITH kandidat AS (
    SELECT e.employee_id::text                       AS employee_id,
           c.j ->> 'level'                           AS level,
           c.j ->> 'division'                        AS division,
           coalesce(c.j -> 'spv_divisi_tambahan', '[]'::jsonb) AS tambahan
      FROM public.employees e
     CROSS JOIN LATERAL (SELECT public.employee_claims(e.employee_id::text) AS j) c
     WHERE coalesce(p_division, '') <> ''
       AND e.status_aktif
       -- Saring dulu ke pemegang peran, supaya klaim tidak dihitung untuk semua karyawan.
       AND (EXISTS (SELECT 1 FROM public.employee_layered_roles l
                     WHERE l.employee_id = e.employee_id AND l.enabled AND l.role IN ('spv', 'lead'))
         OR EXISTS (SELECT 1 FROM public.role_mappings rm
                     WHERE rm.divisi = e.divisi AND rm.jabatan = e.jabatan AND rm.level IN ('spv', 'lead')))
  ),
  spv AS (
    SELECT k.employee_id FROM kandidat k
     WHERE k.level = 'spv' AND (k.division = p_division OR k.tambahan ? p_division)
  )
  SELECT s.employee_id FROM spv s WHERE coalesce(p_salin_spv, true)
  UNION
  SELECT k.employee_id FROM kandidat k
   WHERE k.level = 'lead' AND k.division = p_division AND NOT EXISTS (SELECT 1 FROM spv)
  UNION
  SELECT t.id FROM private.lead_tim_dari(p_subjek) t(id)
   WHERE coalesce(p_division, '') <> ''
$$;

COMMENT ON FUNCTION private.penerima_atasan(text, text[], boolean) IS
  '2026-12-23: penerima notifikasi level atasan untuk divisi CDPS p_division = SPV yang mencakupnya (utama + '
  'spv_divisi_tambahan, kecuali p_salin_spv=false) + Lead yang anggota timnya ada di p_subjek + Lead divisi itu '
  'bila divisinya tidak punya SPV aktif. Divisi kosong = tidak ada.';

REVOKE EXECUTE ON FUNCTION private.lead_tim_dari(text[]) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.penerima_atasan(text, text[], boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.lead_tim_dari(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION private.penerima_atasan(text, text[], boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. notify_emit — salinan definisi live; yang berubah hanya sumber atasan.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_emit(
    p_event       text,
    p_entity_type text,
    p_entity_id   text,
    p_actor       text,
    p_deep_link   text,
    p_division    text,
    p_explicit    text[],
    p_notify_actor boolean
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_resolver  text;
    v_salin_spv boolean;
    v_deep_link text := COALESCE(NULLIF(p_deep_link, ''), '/' || p_entity_type || '/' || p_entity_id);
    v_notified  text[];
BEGIN
    SELECT resolver, salin_spv INTO v_resolver, v_salin_spv FROM notif_events WHERE event_type = p_event;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'notification: unknown event %', p_event;
    END IF;

    WITH candidates AS (
        SELECT unnest(COALESCE(p_explicit, ARRAY[]::text[])) AS rid
        UNION ALL
        SELECT a.rid
          FROM private.penerima_atasan(
                 p_division,
                 array_append(COALESCE(p_explicit, ARRAY[]::text[]), p_actor),
                 v_salin_spv) AS a(rid)
         WHERE v_resolver IN ('leadsOfDivision', 'explicitOrLeads')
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

REVOKE EXECUTE ON FUNCTION public.notify_emit(text, text, text, text, text, text, text[], boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_emit(text, text, text, text, text, text, text[], boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. interview_daily_tick — dua eskalasi dikirim aktor SYSTEM tanpa penerima
--    eksplisit, jadi langkah "Lead tim" tidak punya orang untuk dicocokkan.
--    Lead dari AM yang dieskalasi dipasok langsung; AM-nya sendiri tetap tidak
--    menerima salinan eskalasi, seperti sebelumnya. Penggantian teks berpagar,
--    bukan salinan 170 baris, supaya sisa fungsinya terbukti tidak berubah.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_def  text := pg_get_functiondef('public.interview_daily_tick(timestamptz)'::regprocedure);
  v_baru text;
BEGIN
  v_baru := regexp_replace(v_def,
    '(notify_emit\(''interview_terlewat'', ''interview'', r\.id, ''SYSTEM'',\s+'''', ''Account'', )ARRAY\[\]::text\[\]',
    '\1ARRAY(SELECT private.lead_tim_dari(ARRAY[r.am_pengisi_id]::text[]))');
  IF v_baru = v_def THEN
    RAISE EXCEPTION 'notif_atasan: eskalasi interview_terlewat tidak ditemukan di interview_daily_tick';
  END IF;
  v_def := v_baru;
  v_baru := regexp_replace(v_def,
    '(notify_emit\(''kualifikasi_prasyarat_menggantung'', ''employee'', r\.am, ''SYSTEM'',\s+'''', ''Account'', )ARRAY\[\]::text\[\]',
    '\1ARRAY(SELECT private.lead_tim_dari(ARRAY[r.am]::text[]))');
  IF v_baru = v_def THEN
    RAISE EXCEPTION 'notif_atasan: eskalasi kualifikasi_prasyarat_menggantung tidak ditemukan di interview_daily_tick';
  END IF;
  EXECUTE v_baru;
END $$;
