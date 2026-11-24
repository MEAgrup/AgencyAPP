-- ============================================================================
-- PR-A "Workflow QC Creative" — rantai QC aset SMO → AM → (opsional) Store Ops.
--
-- Sumber: feedback Boy (18 Nov 2026), OD (22 Nov 2026); disetujui Yohan
-- 24 Nov 2026. Keputusan: docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md
--
-- Rantai (status aset TETAP mesin `brief_task`, nol state baru — aturan rumah #2):
--
--   [Submitted]  --QC SMO lolos-->  [In Review] (posisi am_review)
--   [Submitted]  --QC SMO revisi--> [Revision Requested]
--   [In Review]  am_review    --AM approve-->            [Approved]
--   [In Review]  am_review    --AM revisi-->             [Revision Requested]
--   [In Review]  am_review    --AM teruskan Store Ops--> [In Review] (posisi store_ops_qc)
--   [In Review]  store_ops_qc --Store Ops lolos-->       [In Review] (posisi am_final)
--   [In Review]  store_ops_qc --Store Ops revisi-->      [Revision Requested]
--   [In Review]  am_final     --AM approve / revisi-->   seperti am_review
--
-- "Posisi QC" di dalam [In Review] BUKAN kolom mutable: ia diturunkan saat baca
-- dari baris TERAKHIR `asset_qc_langkah` (log append-only) — lihat view
-- `v_asset_qc_posisi`. Aturan rumah #3/#4.
--
-- Isi:
--   1. `asset_qc_langkah`  — log keputusan QC per aset (append-only, frozen).
--   2. `creative_peran_pic` — peran fungsi Creative per karyawan (smo /
--      content_strategist / content_creator). HRIS menggabungkan CS & SMO dalam
--      SATU jabatan, jadi peran dipegang per orang dan diatur Leader/Director.
--      + seed idempoten dari jabatan (JOIN, nol ID karyawan di-hardcode)
--      + fallback `private.creative_peran_efektif` untuk karyawan tanpa baris.
--   3. Edge `brief_task [Submitted]→[Revision Requested]` require_lead → false
--      (SMO adalah staff; gerbang halus pindah ke domain `canDriveReviewEdge`).
--   4. RLS: `assets_select` + arm SMO (aset Brief Creative) + arm Store
--      Operation (HANYA aset yang pernah diteruskan ke Store Ops). Policy baca
--      dua tabel baru. Nol write policy (jalur tulis service-role).
--   5. Katalog notifikasi v25 (+5 event).
--
-- Hitungan: tabel public 199 → 201; sm_machines TETAP 37; notif_events 88 → 93;
-- prefix TETAP (nol ID baru — baris log ber-PK bigserial).
--
-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. asset_qc_langkah — log keputusan QC (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE asset_qc_langkah (
    id                   bigserial    PRIMARY KEY,
    -- SENGAJA tanpa FK (pola audit_log): baris riwayat append-only tidak boleh
    -- menahan siapa pun, dan satu-satunya jalur tulis (domain creative.ts)
    -- mengunci baris aset di transaksi yang sama sebelum menulis di sini.
    asset_id             varchar(32)  NOT NULL,
    -- Langkah rantai tempat keputusan diambil.
    langkah              varchar(24)  NOT NULL,
    keputusan            varchar(24)  NOT NULL,
    -- Catatan per aset. Opsional saat lolos/teruskan; WAJIB saat revisi
    -- (M7 §6 Rule 1 + OD 20 Nov §8: setiap pengembalian disertai catatan).
    catatan              text         NULL,
    -- Link output yang diperiksa saat keputusan diambil (riwayat versi).
    output_link_snapshot text         NULL,
    -- Opsional: PIC Store Ops tertentu yang dipilih AM saat meneruskan.
    -- Tanpa FK, alasan sama; divalidasi domain (karyawan aktif Store Operation).
    ditugaskan_ke        varchar(64)  NULL,
    actor_id             varchar(64)  NOT NULL,
    created_at           timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_aql_langkah   CHECK (langkah IN ('smo_qc', 'am_review', 'store_ops_qc')),
    CONSTRAINT ck_aql_keputusan CHECK (keputusan IN ('lolos', 'revisi', 'teruskan_store_ops', 'approve')),
    CONSTRAINT ck_aql_catatan   CHECK (catatan IS NULL OR length(btrim(catatan)) > 0),
    CONSTRAINT ck_revisi_wajib_catatan CHECK (keputusan <> 'revisi' OR catatan IS NOT NULL),
    -- Pasangan langkah×keputusan yang sah (pintu domain yang sama, ditegakkan DB).
    CONSTRAINT ck_aql_pasangan CHECK (
           (langkah = 'smo_qc'       AND keputusan IN ('lolos', 'revisi'))
        OR (langkah = 'am_review'    AND keputusan IN ('approve', 'revisi', 'teruskan_store_ops'))
        OR (langkah = 'store_ops_qc' AND keputusan IN ('lolos', 'revisi'))
    ),
    CONSTRAINT ck_aql_ditugaskan CHECK (ditugaskan_ke IS NULL OR keputusan = 'teruskan_store_ops')
);

CREATE INDEX idx_aql_asset ON asset_qc_langkah (asset_id, created_at DESC, id DESC);

COMMENT ON TABLE asset_qc_langkah IS
  'PR-A QC Creative (2026-11-24): log append-only keputusan QC per aset — smo_qc '
  '(lolos/revisi), am_review (approve/revisi/teruskan_store_ops), store_ops_qc '
  '(lolos/revisi). Posisi QC di dalam [In Review] diturunkan dari baris terakhir '
  '(v_asset_qc_posisi), tidak pernah disimpan. Revisi wajib catatan.';

CREATE OR REPLACE FUNCTION asset_qc_langkah_frozen()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    RAISE EXCEPTION 'asset_qc_langkah: append-only (aturan rumah #3) — tulis langkah baru, bukan UPDATE/DELETE';
END;
$$;
CREATE TRIGGER trg_asset_qc_langkah_frozen BEFORE UPDATE OR DELETE ON asset_qc_langkah
    FOR EACH ROW EXECUTE FUNCTION asset_qc_langkah_frozen();

-- Posisi QC aset [In Review], diturunkan dari langkah terakhir. security_invoker:
-- pembaca hanya melihat aset yang memang boleh ia baca (RLS assets + langkah).
--   am_review    — menunggu putusan AM (default, termasuk aset lama tanpa langkah)
--   store_ops_qc — diteruskan AM, menunggu QC Store Operation
--   am_final     — lolos QC Store Ops, siap Approve AM
CREATE VIEW v_asset_qc_posisi WITH (security_invoker = true) AS
SELECT a.id AS asset_id,
       CASE
         WHEN a.status <> '[In Review]' THEN NULL
         WHEN l.langkah = 'am_review'    AND l.keputusan = 'teruskan_store_ops' THEN 'store_ops_qc'
         WHEN l.langkah = 'store_ops_qc' AND l.keputusan = 'lolos'              THEN 'am_final'
         ELSE 'am_review'
       END AS posisi,
       l.id         AS langkah_terakhir_id,
       l.created_at AS langkah_terakhir_at
  FROM assets a
  LEFT JOIN LATERAL (
        SELECT q.id, q.langkah, q.keputusan, q.created_at
          FROM asset_qc_langkah q
         WHERE q.asset_id = a.id
         ORDER BY q.created_at DESC, q.id DESC
         LIMIT 1) l ON true;

COMMENT ON VIEW v_asset_qc_posisi IS
  'PR-A QC Creative: posisi QC aset [In Review] (am_review | store_ops_qc | am_final), '
  'turunan baris terakhir asset_qc_langkah. NULL bila aset tidak [In Review].';

-- ---------------------------------------------------------------------------
-- 2. creative_peran_pic — peran fungsi Creative per karyawan
-- ---------------------------------------------------------------------------
CREATE TABLE creative_peran_pic (
    employee_id varchar(64)  NOT NULL REFERENCES employees (employee_id),
    peran       varchar(24)  NOT NULL,
    aktif       boolean      NOT NULL DEFAULT true,
    created_by  varchar(64)  NOT NULL,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    updated_by  varchar(64)  NOT NULL,
    updated_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT pk_creative_peran_pic PRIMARY KEY (employee_id, peran),
    CONSTRAINT ck_cpp_peran CHECK (peran IN ('smo', 'content_strategist', 'content_creator'))
);

CREATE TRIGGER trg_creative_peran_pic_updated_at BEFORE UPDATE ON creative_peran_pic
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE creative_peran_pic IS
  'PR-A QC Creative (2026-11-24): peran fungsi Creative per karyawan (smo / '
  'content_strategist / content_creator). HRIS menggabungkan Content Strategist & '
  'SMO dalam satu jabatan, jadi peran diatur Leader Creative/Director. Karyawan '
  'TANPA baris sama sekali memakai peran bawaan dari jabatannya '
  '(private.creative_peran_efektif). Riwayat: audit_log entity employee, action '
  'creative_peran.set.';

-- Peran bawaan dari jabatan HRIS — dipakai seed DAN fallback (satu sumber).
CREATE OR REPLACE FUNCTION private.creative_peran_dari_jabatan(p_jabatan text)
RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT array_remove(ARRAY[
           CASE WHEN upper(coalesce(p_jabatan, '')) LIKE '%SOCIAL MEDIA%' THEN 'smo' END,
           CASE WHEN upper(coalesce(p_jabatan, '')) LIKE '%CONTENT STRATEGIST%' THEN 'content_strategist' END,
           CASE WHEN upper(coalesce(p_jabatan, '')) LIKE '%CONTENT CREATOR%'
                  OR upper(coalesce(p_jabatan, '')) LIKE '%VIDEOGRAPHER%' THEN 'content_creator' END
         ], NULL)::text[]
$$;

-- Peran EFEKTIF seorang karyawan: kosong bila tidak aktif / bukan divisi
-- Creative; baris creative_peran_pic bila ada (termasuk aktif=false = sengaja
-- dicabut Leader); kalau tidak ada baris sama sekali, peran bawaan jabatannya.
-- SECURITY DEFINER: dipanggil dari policy RLS dan dari domain.
CREATE OR REPLACE FUNCTION private.creative_peran_efektif(p_employee_id text)
RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE
           WHEN e.employee_id IS NULL OR NOT e.status_aktif OR coalesce(rm.division, '') <> 'Creative'
             THEN ARRAY[]::text[]
           WHEN EXISTS (SELECT 1 FROM public.creative_peran_pic p WHERE p.employee_id = e.employee_id)
             THEN coalesce((SELECT array_agg(p.peran::text ORDER BY p.peran)
                              FROM public.creative_peran_pic p
                             WHERE p.employee_id = e.employee_id AND p.aktif), ARRAY[]::text[])
           ELSE private.creative_peran_dari_jabatan(e.jabatan)
         END
    FROM (SELECT p_employee_id AS id) x
    LEFT JOIN public.employees e ON e.employee_id = x.id
    LEFT JOIN public.role_mappings rm ON rm.divisi = e.divisi AND rm.jabatan = e.jabatan
$$;

COMMENT ON FUNCTION private.creative_peran_efektif(text) IS
  'PR-A QC Creative: peran efektif (smo/content_strategist/content_creator) karyawan '
  'Creative aktif — baris creative_peran_pic bila ada, kalau tidak peran bawaan jabatan.';

-- Seed idempoten: karyawan Creative aktif → peran bawaan jabatannya.
INSERT INTO creative_peran_pic (employee_id, peran, aktif, created_by, updated_by)
SELECT e.employee_id, p.peran, true, 'SEED-QC-CREATIVE', 'SEED-QC-CREATIVE'
  FROM employees e
  JOIN role_mappings rm ON rm.divisi = e.divisi AND rm.jabatan = e.jabatan
  CROSS JOIN LATERAL unnest(private.creative_peran_dari_jabatan(e.jabatan)) AS p(peran)
 WHERE e.status_aktif AND rm.division = 'Creative'
ON CONFLICT (employee_id, peran) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Edge QC SMO: [Submitted] → [Revision Requested] tidak lagi require_lead.
--    Gerbang halus (SMO/Leader/Director) ditegakkan domain `canDriveReviewEdge`
--    — pola yang sama dengan edge [Submitted]→[In Review] sejak awal.
-- ---------------------------------------------------------------------------
UPDATE sm_edges SET require_lead = false
 WHERE machine = 'brief_task' AND from_state = '[Submitted]' AND to_state = '[Revision Requested]';

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.jwt_smo_brief_creative(p_brief_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT public.jwt_employee_id() <> ''
     AND 'smo' = ANY (private.creative_peran_efektif(public.jwt_employee_id()))
     AND EXISTS (SELECT 1 FROM public.briefs b
                  WHERE (b.id)::text = p_brief_id AND (b.assigned_division)::text = 'Creative')
$$;

COMMENT ON FUNCTION private.jwt_smo_brief_creative(text) IS
  'PR-A QC Creative: true bila aktor JWT berperan SMO aktif dan Brief p_brief_id ber-divisi Creative.';

CREATE OR REPLACE FUNCTION private.asset_pernah_ke_store_ops(p_asset_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.asset_qc_langkah q
                  WHERE (q.asset_id)::text = p_asset_id AND q.keputusan = 'teruskan_store_ops')
$$;

COMMENT ON FUNCTION private.asset_pernah_ke_store_ops(text) IS
  'PR-A QC Creative: true bila aset pernah diteruskan AM ke QC Store Operation.';

REVOKE ALL ON FUNCTION private.creative_peran_dari_jabatan(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.creative_peran_efektif(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.jwt_smo_brief_creative(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.asset_pernah_ke_store_ops(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.creative_peran_dari_jabatan(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.creative_peran_efektif(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.jwt_smo_brief_creative(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.asset_pernah_ke_store_ops(text) TO authenticated, service_role;

DROP POLICY IF EXISTS assets_select ON public.assets;
CREATE POLICY assets_select ON public.assets FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR public.jwt_employee_id() = assigned_pic::text
  OR public.jwt_employee_id() = created_by::text
  OR (public.jwt_is_lead() AND private.jwt_division_owns_brief(brief_id::text))
  OR public.jwt_employee_id() = private.brief_owner_am(brief_id::text)
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
  OR (public.jwt_division() = 'Ads' AND public.jwt_employee_id() <> '')
  -- PR-A: SMO (peran aktif) membaca aset Brief Creative — QC internal pindah
  -- dari Leader ke SMO (Boy 18 Nov #4: SMO tidak bisa melihat aset disubmit).
  OR (public.jwt_division() = 'Creative' AND private.jwt_smo_brief_creative(brief_id::text))
  -- PR-A: Store Operation membaca HANYA aset yang pernah diteruskan AM ke QC
  -- Store Ops — bukan seluruh aset Creative.
  OR (public.jwt_division() = 'Store Operation' AND private.asset_pernah_ke_store_ops(id::text))
);

COMMENT ON POLICY assets_select ON public.assets IS
  'O48 Grup B + B-4/B-5 (lihat 20260922200100) + PR-A QC Creative (2026-11-24): '
  'arm SMO (peran aktif, Brief Creative) dan arm Store Operation (hanya aset yang '
  'pernah diteruskan ke QC Store Ops). Nol arm TULIS.';

REVOKE ALL ON public.asset_qc_langkah FROM anon;
REVOKE ALL ON public.asset_qc_langkah FROM authenticated;
GRANT SELECT ON public.asset_qc_langkah TO authenticated;
ALTER TABLE public.asset_qc_langkah ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SEQUENCE public.asset_qc_langkah_id_seq FROM anon, authenticated;

-- Siapa pun yang boleh membaca asetnya boleh membaca riwayat QC-nya: EXISTS di
-- bawah berjalan dengan RLS `assets_select` milik pembaca. Arm Account lead
-- inline (redundan dengan assets_select) supaya invariant ledger §42 melihat
-- arm lead/divisi secara sintaktik.
CREATE POLICY asset_qc_langkah_select ON public.asset_qc_langkah FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
  OR EXISTS (SELECT 1 FROM public.assets a WHERE a.id = asset_qc_langkah.asset_id)
);

REVOKE ALL ON public.creative_peran_pic FROM anon;
REVOKE ALL ON public.creative_peran_pic FROM authenticated;
GRANT SELECT ON public.creative_peran_pic TO authenticated;
ALTER TABLE public.creative_peran_pic ENABLE ROW LEVEL SECURITY;

CREATE POLICY creative_peran_pic_select ON public.creative_peran_pic FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR public.jwt_division() = 'Creative'
  OR public.jwt_division() = 'Account'
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
);

REVOKE ALL ON public.v_asset_qc_posisi FROM anon;
GRANT SELECT ON public.v_asset_qc_posisi TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Katalog notifikasi v25 (+5 event). Description/resolver WAJIB sama persis
--    dengan packages/core/src/notification.ts.
-- ---------------------------------------------------------------------------
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (25,
     'QC Creative rantai SMO → AM → Store Ops — 5 event (m7.aset.masuk_qc_smo, m7.aset.lolos_qc_smo, m7.aset.revisi_qc, m7.aset.diteruskan_store_ops, m7.aset.lolos_qc_store_ops).',
     5,
     'docs/DECISIONS.md 2026-11-24 (QC Creative rantai SMO/Store Ops — docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md, disetujui Yohan)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m7.aset.masuk_qc_smo',        'Aset disubmit dan masuk antrean QC SMO — ke SMO',                                'explicit',        25),
    ('m7.aset.lolos_qc_smo',        'Aset lolos QC SMO dan menunggu review AM — ke AM pemilik klien',                 'explicit',        25),
    ('m7.aset.revisi_qc',           'Aset dikembalikan untuk revisi (QC SMO / AM / Store Ops) — ke PIC + Leader Creative', 'explicitOrLeads', 25),
    ('m7.aset.diteruskan_store_ops','Aset diteruskan AM ke QC Store Operation — ke Store Operation',                  'explicit',        25),
    ('m7.aset.lolos_qc_store_ops',  'Aset lolos QC Store Operation, siap Approve — ke AM pemilik klien',              'explicit',        25);
