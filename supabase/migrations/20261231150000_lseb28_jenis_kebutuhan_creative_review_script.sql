-- ============================================================================
-- LSEB-28 "Perbaikan Workflow Scripting (Assign → QC) + Jenis Kebutuhan Creative"
--
-- Sumber: email OD 6 Des 2026 ([CDPS] Perbaikan Workflow Scripting dari Assign
-- hingga QC), Tracker Feedback MEA No 74 (P1). Keputusan:
-- docs/decisions/2026-12-11-lseb28-jenis-kebutuhan-creative-review-script.md
--
-- Isi:
--   1. `briefs.creative_need_type` — "Jenis Kebutuhan Creative" (script |
--      content_idea), wajib di form Buat Brief bila Divisi Tujuan = Creative.
--      NULL = Brief lama: perilaku antrean LAMA dipertahankan (muncul di antrean
--      Content Guideline DAN Content Idea). Nol pengisian massal data produksi.
--   2. `script_review_langkah` — log append-only keputusan review Account atas
--      script yang lolos QC Content Strategist (pola `asset_qc_langkah` PR-A):
--
--        [Menunggu Approval AM] am_review    --AM/CRO loloskan-->        [Selesai]
--        [Menunggu Approval AM] am_review    --AM/CRO revisi-->          [Revisi]
--        [Menunggu Approval AM] am_review    --teruskan ke Store Ops-->  (posisi store_ops_qc)
--        [Menunggu Approval AM] store_ops_qc --Store Ops loloskan-->     (posisi am_final)
--        [Menunggu Approval AM] store_ops_qc --Store Ops revisi-->       [Revisi]
--        [Menunggu Approval AM] am_final     --AM/CRO loloskan/revisi--> seperti am_review
--
--      Status tugas TETAP mesin #38 (nol state/edge baru — aturan rumah #2).
--      "Posisi" di dalam [Menunggu Approval AM] diturunkan saat baca dari baris
--      TERAKHIR log (`v_script_review_posisi`), tidak pernah disimpan (#3/#4).
--   3. RLS: tabel log baru + arm Store Operation pada `creative_tahap_tugas_select`
--      (HANYA tugas script yang pernah diteruskan ke Store Ops).
--   4. Katalog notifikasi v30 (+2 event m7.script.*).
--
-- Hitungan: tabel public 209 → 210; entity_prefix TETAP (PK bigserial);
-- sm_machines TETAP 40; notif_events 104 → 106 (katalog v30).
--
-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Jenis Kebutuhan Creative
-- ---------------------------------------------------------------------------
ALTER TABLE briefs ADD COLUMN creative_need_type varchar(16) NULL;

ALTER TABLE briefs ADD CONSTRAINT ck_briefs_creative_need_type CHECK (
    creative_need_type IS NULL
    OR (creative_need_type IN ('script', 'content_idea') AND assigned_division = 'Creative'));

COMMENT ON COLUMN briefs.creative_need_type IS
  'LSEB-28 (2026-12-11): Jenis Kebutuhan Creative — script (→ antrean Content Guideline, '
  'lalu output otomatis dibuat saat CG lolos QC → "Output yang Belum Punya Penulis Script") '
  'atau content_idea (→ antrean Content Idea SMO). Hanya untuk Brief divisi Creative. '
  'NULL = Brief lama, perilaku antrean lama.';

-- ---------------------------------------------------------------------------
-- 2. script_review_langkah — log keputusan review Account (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE script_review_langkah (
    id                   bigserial    PRIMARY KEY,
    -- SENGAJA tanpa FK (pola audit_log / asset_qc_langkah): baris riwayat
    -- append-only; satu-satunya jalur tulis (creative-tahap.ts) mengunci baris
    -- tugas di transaksi yang sama sebelum menulis di sini.
    tugas_id             varchar(32)  NOT NULL,
    langkah              varchar(24)  NOT NULL,
    keputusan            varchar(24)  NOT NULL,
    -- Opsional saat lolos/teruskan; WAJIB saat revisi.
    catatan              text         NULL,
    -- Link script yang ditinjau saat keputusan diambil (riwayat versi).
    output_link_snapshot text         NULL,
    actor_id             varchar(64)  NOT NULL,
    created_at           timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_srl_langkah   CHECK (langkah IN ('am_review', 'store_ops_qc')),
    CONSTRAINT ck_srl_keputusan CHECK (keputusan IN ('approve', 'revisi', 'teruskan_store_ops', 'lolos')),
    CONSTRAINT ck_srl_catatan   CHECK (catatan IS NULL OR length(btrim(catatan)) > 0),
    CONSTRAINT ck_srl_revisi_wajib_catatan CHECK (keputusan <> 'revisi' OR catatan IS NOT NULL),
    CONSTRAINT ck_srl_pasangan CHECK (
           (langkah = 'am_review'    AND keputusan IN ('approve', 'revisi', 'teruskan_store_ops'))
        OR (langkah = 'store_ops_qc' AND keputusan IN ('lolos', 'revisi'))
    )
);

CREATE INDEX idx_srl_tugas ON script_review_langkah (tugas_id, created_at DESC, id DESC);

COMMENT ON TABLE script_review_langkah IS
  'LSEB-28 (2026-12-11): log append-only keputusan review Account atas script yang lolos '
  'QC Content Strategist — am_review (approve/revisi/teruskan_store_ops), store_ops_qc '
  '(lolos/revisi). Posisi di dalam [Menunggu Approval AM] diturunkan dari baris terakhir '
  '(v_script_review_posisi), tidak pernah disimpan. Revisi wajib catatan.';

CREATE OR REPLACE FUNCTION script_review_langkah_frozen()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    RAISE EXCEPTION 'script_review_langkah: append-only (aturan rumah #3) — tulis langkah baru, bukan UPDATE/DELETE';
END;
$$;
CREATE TRIGGER trg_script_review_langkah_frozen BEFORE UPDATE OR DELETE ON script_review_langkah
    FOR EACH ROW EXECUTE FUNCTION script_review_langkah_frozen();

-- Posisi review tugas script [Menunggu Approval AM]:
--   am_review    — menunggu putusan AM/CRO (default, termasuk tugas lama tanpa langkah)
--   store_ops_qc — diteruskan AM/CRO, menunggu QC Store Operation
--   am_final     — lolos QC Store Ops, kembali ke AM/CRO untuk putusan akhir
CREATE VIEW v_script_review_posisi WITH (security_invoker = true) AS
SELECT t.id AS tugas_id,
       CASE
         WHEN t.tahap <> 'script' OR t.status <> '[Menunggu Approval AM]' THEN NULL
         WHEN l.langkah = 'am_review'    AND l.keputusan = 'teruskan_store_ops' THEN 'store_ops_qc'
         WHEN l.langkah = 'store_ops_qc' AND l.keputusan = 'lolos'              THEN 'am_final'
         ELSE 'am_review'
       END AS posisi,
       l.id         AS langkah_terakhir_id,
       l.created_at AS langkah_terakhir_at
  FROM creative_tahap_tugas t
  LEFT JOIN LATERAL (
        SELECT q.id, q.langkah, q.keputusan, q.created_at
          FROM script_review_langkah q
         WHERE q.tugas_id = t.id
         ORDER BY q.created_at DESC, q.id DESC
         LIMIT 1) l ON true;

COMMENT ON VIEW v_script_review_posisi IS
  'LSEB-28: posisi review script [Menunggu Approval AM] (am_review | store_ops_qc | am_final), '
  'turunan baris terakhir script_review_langkah. NULL bila bukan script menunggu review.';

-- ---------------------------------------------------------------------------
-- 3. RLS
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.tahap_tugas_pernah_ke_store_ops(p_tugas_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.script_review_langkah q
                  WHERE (q.tugas_id)::text = p_tugas_id AND q.keputusan = 'teruskan_store_ops')
$$;

COMMENT ON FUNCTION private.tahap_tugas_pernah_ke_store_ops(text) IS
  'LSEB-28: true bila tugas script pernah diteruskan AM/CRO ke QC Store Operation.';

REVOKE ALL ON FUNCTION private.tahap_tugas_pernah_ke_store_ops(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.tahap_tugas_pernah_ke_store_ops(text) TO authenticated, service_role;

DROP POLICY IF EXISTS creative_tahap_tugas_select ON public.creative_tahap_tugas;
CREATE POLICY creative_tahap_tugas_select ON public.creative_tahap_tugas FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR public.jwt_employee_id() = pic_employee_id::text
  OR public.jwt_employee_id() = created_by::text
  OR (public.jwt_is_lead() AND private.jwt_division_owns_brief(brief_id::text))
  OR (tahap IN ('script', 'content_guideline')
      AND public.jwt_division() = 'Creative'
      AND 'content_strategist' = ANY (private.creative_peran_efektif(public.jwt_employee_id())))
  OR (tahap IN ('posting', 'content_idea')
      AND public.jwt_division() = 'Creative'
      AND 'smo' = ANY (private.creative_peran_efektif(public.jwt_employee_id())))
  OR public.jwt_employee_id() = private.brief_owner_am(brief_id::text)
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
  -- LSEB-28: Store Operation membaca HANYA tugas script yang pernah diteruskan
  -- AM/CRO kepadanya — bukan seluruh tugas Creative.
  OR (tahap = 'script'
      AND public.jwt_division() = 'Store Operation'
      AND private.tahap_tugas_pernah_ke_store_ops(id::text))
);

REVOKE ALL ON public.script_review_langkah FROM anon;
REVOKE ALL ON public.script_review_langkah FROM authenticated;
GRANT SELECT ON public.script_review_langkah TO authenticated;
ALTER TABLE public.script_review_langkah ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SEQUENCE public.script_review_langkah_id_seq FROM anon, authenticated;

-- Siapa pun yang boleh membaca tugasnya boleh membaca riwayat review-nya
-- (EXISTS berjalan di bawah RLS creative_tahap_tugas milik pembaca). Arm
-- Account lead inline supaya arm lead/divisi terlihat sintaktik.
CREATE POLICY script_review_langkah_select ON public.script_review_langkah FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
  OR EXISTS (SELECT 1 FROM public.creative_tahap_tugas t WHERE t.id = script_review_langkah.tugas_id)
);

REVOKE ALL ON public.v_script_review_posisi FROM anon;
GRANT SELECT ON public.v_script_review_posisi TO authenticated;

-- Ringkasan tugas tahap satu Brief untuk Unified Board (M11): `tahap|status_efektif`.
-- SECURITY DEFINER (pola O52): board dibaca di bawah RLS pembaca (`readAsActor`),
-- dan kolom kartu tidak boleh berbeda menurut siapa yang membuka board — gerbang
-- bacanya tetap `board.canSeeClient`.
CREATE OR REPLACE FUNCTION private.brief_tahap_ringkas(p_brief_id text)
RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT coalesce(array_agg((v.tahap)::text || '|' || v.status_efektif ORDER BY v.id), ARRAY[]::text[])
    FROM public.v_creative_tahap_tugas v
   WHERE (v.brief_id)::text = p_brief_id
$$;

COMMENT ON FUNCTION private.brief_tahap_ringkas(text) IS
  'LSEB-28: tugas tahap Creative satu Brief sebagai tahap|status_efektif — sumber kolom Unified Board '
  'untuk Brief Creative (script menunggu review Account ⇒ Awaiting Review).';

REVOKE ALL ON FUNCTION private.brief_tahap_ringkas(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.brief_tahap_ringkas(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Katalog notifikasi v30 (+2 event). Description/resolver WAJIB sama persis
--    dengan packages/core/src/notification.ts.
-- ---------------------------------------------------------------------------
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (30,
     'Review script Account — 2 event (m7.script.diteruskan_store_ops → Store Operation; m7.script.lolos_qc_store_ops → AM/CRO pemilik klien).',
     2,
     'docs/DECISIONS.md 2026-12-11 (LSEB-28 — docs/decisions/2026-12-11-lseb28-jenis-kebutuhan-creative-review-script.md)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m7.script.diteruskan_store_ops', 'Script diteruskan AM/CRO ke QC Store Operation — ke Store Operation', 'explicit', 30),
    ('m7.script.lolos_qc_store_ops',   'Script lolos QC Store Operation, siap diputus — ke AM/CRO pemilik klien', 'explicit', 30);
