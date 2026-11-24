-- ============================================================================
-- PR-B "Workflow QC Creative & Penugasan per Tahap" — tugas tahap per output.
--
-- Sumber: email OD 20 Nov 2026; disetujui Yohan 24 Nov 2026. Keputusan:
-- docs/decisions/2026-11-24-creative-tahap-tugas.md. Bercabang dari PR-A
-- (20261230030000, rantai QC aset SMO → AM → Store Ops).
--
-- Model: satu Brief → banyak output (`assets`, sudah ada) → banyak TUGAS TAHAP
-- (Content Guideline, Content Idea, Script, Shooting, Editing, Posting) → PIC
-- berbeda per tahap. Leader Video menentukan PIC (sistem TIDAK memilih PIC);
-- sistem memindahkan pekerjaan antar antrean (auto-handover) — antrean adalah
-- BACAAN turunan, tidak disimpan.
--
--   * Editing = ASET. Tugas `editing` menaut ke `asset_id`; status efektifnya
--     DITURUNKAN saat baca dari status aset (`v_creative_tahap_tugas`), dan QC-nya
--     memakai rantai PR-A. Tidak ada QC aset kedua dan tidak ada sinkron diam-diam.
--   * Riwayat ganti PIC: `audit_log` action `tahap_tugas.reassign` (before→after,
--     status saat itu) — tidak perlu tabel kedua (aturan rumah #3 sudah dipenuhi
--     audit_log yang immutable).
--   * `briefs.production_stage` (9 tahap, #589) TIDAK disentuh (Q13).
--
-- Hitungan: tabel public 201 → 202; entity_prefix 46 → 47 (CTT); sm_machines
-- 37 → 38 (mesin #38 `creative_tahap_tugas`); notif_events 93 → 98 (katalog v26).
--
-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan.
-- ============================================================================

INSERT INTO entity_prefix (prefix, entity_name, module) VALUES
    ('CTT', 'Tugas tahap produksi Creative (per output/Brief)', 'M7');

-- ---------------------------------------------------------------------------
-- Mesin #38 `creative_tahap_tugas`
--   [Belum Dikerjakan] → [Sedang Dikerjakan] → [Menunggu QC] → [Menunggu Approval AM] → [Selesai]
--   [Menunggu QC] → [Revisi]; [Menunggu Approval AM] → [Revisi]; [Revisi] → [Sedang Dikerjakan]
--   Tahap tanpa QC (shooting, content_idea, posting): [Sedang Dikerjakan] → [Selesai]
--   content_guideline: [Menunggu QC] (= approval Leader) → [Selesai] tanpa AM
-- Tahap mana boleh edge mana = gerbang domain (`creative-tahap.ts`), seperti
-- divisi pada brief_task: sm_edges memikul legalitas edge, domain konteks baris.
-- ---------------------------------------------------------------------------
INSERT INTO sm_machines (name, initial_state, auto_computed, flags) VALUES
    ('creative_tahap_tugas', '[Belum Dikerjakan]', false, '{}');

INSERT INTO sm_terminal_states (machine, state) VALUES
    ('creative_tahap_tugas', '[Selesai]');

INSERT INTO sm_edges (machine, from_state, to_state, require_lead) VALUES
    ('creative_tahap_tugas', '[Belum Dikerjakan]',     '[Sedang Dikerjakan]',   false),
    ('creative_tahap_tugas', '[Sedang Dikerjakan]',    '[Menunggu QC]',         false),
    ('creative_tahap_tugas', '[Sedang Dikerjakan]',    '[Selesai]',             false),
    ('creative_tahap_tugas', '[Menunggu QC]',          '[Menunggu Approval AM]', false),
    ('creative_tahap_tugas', '[Menunggu QC]',          '[Selesai]',             false),
    ('creative_tahap_tugas', '[Menunggu QC]',          '[Revisi]',              false),
    ('creative_tahap_tugas', '[Menunggu Approval AM]', '[Selesai]',             false),
    ('creative_tahap_tugas', '[Menunggu Approval AM]', '[Revisi]',              false),
    ('creative_tahap_tugas', '[Revisi]',               '[Sedang Dikerjakan]',   false);

-- ---------------------------------------------------------------------------
-- Tabel
-- ---------------------------------------------------------------------------
CREATE TABLE creative_tahap_tugas (
    id                 varchar(32)  NOT NULL PRIMARY KEY,           -- CTT-YYYYMM-NNNN
    brief_id           varchar(32)  NOT NULL REFERENCES briefs (id),
    -- NULL untuk tugas level Brief (content_guideline / content_idea, Q12);
    -- WAJIB untuk script / shooting / editing / posting (per output).
    asset_id           varchar(32)  NULL REFERENCES assets (id),
    tahap              varchar(24)  NOT NULL,
    pic_employee_id    varchar(64)  NULL REFERENCES employees (employee_id),
    -- NULL ⇒ fallback brief_pic_instruksi.due_date ⇒ briefs.due_date (saat baca).
    due_date           date         NULL,
    instruksi          text         NULL,
    -- guideline / script / footage / link publikasi.
    output_link        text         NULL,
    -- mis. script → guideline; editing → shooting.
    referensi_tugas_id varchar(32)  NULL REFERENCES creative_tahap_tugas (id),
    -- Ditulis EKSKLUSIF oleh sm_transition (mesin #38). Untuk `editing` status
    -- efektif diturunkan dari aset (v_creative_tahap_tugas), kolom ini tetap
    -- status lahir.
    status             varchar(32)  NOT NULL DEFAULT '[Belum Dikerjakan]',
    created_by         varchar(64)  NOT NULL,
    created_at         timestamptz  NOT NULL DEFAULT now(),
    updated_at         timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_ctt_tahap CHECK (tahap IN
        ('content_guideline', 'content_idea', 'script', 'shooting', 'editing', 'posting')),
    CONSTRAINT ck_ctt_asset_per_output CHECK (
        tahap IN ('content_guideline', 'content_idea') OR asset_id IS NOT NULL),
    CONSTRAINT ck_ctt_instruksi CHECK (instruksi IS NULL OR length(btrim(instruksi)) > 0),
    CONSTRAINT ck_ctt_link_saat_selesai CHECK (
        status <> '[Selesai]' OR tahap = 'editing' OR (output_link IS NOT NULL AND btrim(output_link) <> ''))
);

-- Satu tugas per (Brief, output, tahap). Ganti PIC = ubah baris (riwayat di
-- audit_log), bukan baris baru.
CREATE UNIQUE INDEX uq_ctt_brief_asset_tahap
    ON creative_tahap_tugas (brief_id, coalesce(asset_id, ''), tahap);
CREATE INDEX idx_ctt_pic_status ON creative_tahap_tugas (pic_employee_id, status);
CREATE INDEX idx_ctt_tahap_status ON creative_tahap_tugas (tahap, status);
CREATE INDEX idx_ctt_asset ON creative_tahap_tugas (asset_id) WHERE asset_id IS NOT NULL;

CREATE TRIGGER trg_creative_tahap_tugas_updated_at BEFORE UPDATE ON creative_tahap_tugas
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE creative_tahap_tugas IS
  'PR-B (OD 20 Nov, 2026-11-24): tugas per TAHAP per output Brief Creative — '
  'Content Guideline/Idea (level Brief), Script/Shooting/Editing/Posting (per aset). '
  'PIC ditentukan Leader Video; mesin #38 creative_tahap_tugas. Editing = aset: '
  'status efektif diturunkan dari assets.status (v_creative_tahap_tugas). Riwayat '
  'ganti PIC: audit_log tahap_tugas.reassign.';

-- Status EFEKTIF (editing ikut aset) + due date efektif. security_invoker:
-- pembaca hanya melihat baris yang boleh ia baca.
CREATE VIEW v_creative_tahap_tugas WITH (security_invoker = true) AS
SELECT t.*,
       CASE
         WHEN t.tahap <> 'editing' OR a.id IS NULL THEN t.status
         WHEN a.status = '[Approved]' THEN '[Selesai]'
         WHEN a.status = '[In Review]' THEN '[Menunggu Approval AM]'
         WHEN a.status = '[Submitted]' THEN '[Menunggu QC]'
         WHEN a.status = '[Revision Requested]' THEN '[Revisi]'
         WHEN a.status IN ('[In Progress]', '[Blocked]') THEN '[Sedang Dikerjakan]'
         ELSE '[Belum Dikerjakan]'
       END AS status_efektif,
       coalesce(t.due_date, i.due_date, b.due_date) AS due_efektif,
       b.assigned_division
  FROM creative_tahap_tugas t
  JOIN briefs b ON b.id = t.brief_id
  LEFT JOIN assets a ON a.id = t.asset_id
  LEFT JOIN brief_pic_instruksi i ON i.brief_id = t.brief_id AND i.pic_employee_id = t.pic_employee_id;

COMMENT ON VIEW v_creative_tahap_tugas IS
  'PR-B: tugas tahap + status_efektif (editing mengikuti aset) + due_efektif '
  '(tugas → instruksi PIC → Brief). Turunan, tidak disimpan (aturan rumah #4).';

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.creative_tahap_tugas FROM anon;
REVOKE ALL ON public.creative_tahap_tugas FROM authenticated;
GRANT SELECT ON public.creative_tahap_tugas TO authenticated;
ALTER TABLE public.creative_tahap_tugas ENABLE ROW LEVEL SECURITY;

CREATE POLICY creative_tahap_tugas_select ON public.creative_tahap_tugas FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR public.jwt_employee_id() = pic_employee_id::text
  OR public.jwt_employee_id() = created_by::text
  -- Leader divisi Brief (Leader Video).
  OR (public.jwt_is_lead() AND private.jwt_division_owns_brief(brief_id::text))
  -- Content Strategist: QC script & content guideline Brief Creative.
  OR (tahap IN ('script', 'content_guideline')
      AND public.jwt_division() = 'Creative'
      AND 'content_strategist' = ANY (private.creative_peran_efektif(public.jwt_employee_id())))
  -- SMO: posting & content idea.
  OR (tahap IN ('posting', 'content_idea')
      AND public.jwt_division() = 'Creative'
      AND 'smo' = ANY (private.creative_peran_efektif(public.jwt_employee_id())))
  -- AM pemilik klien (approval script).
  OR public.jwt_employee_id() = private.brief_owner_am(brief_id::text)
  -- Account lead.
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
);

REVOKE ALL ON public.v_creative_tahap_tugas FROM anon;
GRANT SELECT ON public.v_creative_tahap_tugas TO authenticated;

-- ---------------------------------------------------------------------------
-- Katalog notifikasi v26 (+5 event). Description/resolver WAJIB sama persis
-- dengan packages/core/src/notification.ts.
-- ---------------------------------------------------------------------------
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (26,
     'Tugas tahap Creative — 5 event (m7.tahap.ditugaskan, m7.tahap.menunggu_qc, m7.tahap.menunggu_approval_am, m7.tahap.revisi, m7.tahap.selesai).',
     5,
     'docs/DECISIONS.md 2026-11-24 (Tugas tahap Creative — docs/decisions/2026-11-24-creative-tahap-tugas.md, disetujui Yohan)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m7.tahap.ditugaskan',          'Tugas tahap Creative ditugaskan / dialihkan — ke PIC',                       'explicit',        26),
    ('m7.tahap.menunggu_qc',         'Tugas tahap menunggu QC (script → Content Strategist, guideline → Leader)',  'explicitOrLeads', 26),
    ('m7.tahap.menunggu_approval_am','Script lolos QC dan menunggu approval — ke AM pemilik klien',                'explicit',        26),
    ('m7.tahap.revisi',              'Tugas tahap dikembalikan untuk revisi — ke PIC + Leader Creative',          'explicitOrLeads', 26),
    ('m7.tahap.selesai',             'Tugas tahap selesai, tahap berikutnya siap ditugaskan — ke Leader Creative', 'leadsOfDivision', 26);
