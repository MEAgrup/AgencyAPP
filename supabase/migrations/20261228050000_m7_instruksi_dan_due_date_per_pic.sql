-- ============================================================================
-- M7 — Instruksi + Due Date PER PIC pada Brief Creative.
--
-- Permintaan Boy (Creative), disetujui pemilik (Yohan) 2026-11-19. Keputusan:
-- `docs/decisions/2026-11-19-instruksi-due-date-per-pic.md`.
--
-- Sampai hari ini sebuah Brief Creative hanya punya SATU teks brief dan SATU
-- `briefs.due_date`. Saat Leader membagi Brief ke beberapa PIC ("10 video ke
-- Rian, 10 ke Dita"), semua PIC membaca instruksi dan tenggat yang sama —
-- padahal di lapangan Rian mengerjakan hook A dengan tenggat Senin, Dita hook
-- B dengan tenggat Rabu. Instruksinya pindah ke WhatsApp.
--
-- ## BENTUK: satu baris per (brief, PIC) — BUKAN kolom di `assets`
--
-- Satu PIC bisa menerima unitnya dalam beberapa batch (assign 3 hari ini, 2
-- besok). Instruksi dan tenggat adalah milik PENUGASAN orang itu pada Brief
-- itu, bukan milik tiap unit Asset. Menaruhnya di `assets` berarti N salinan
-- yang bisa saling berbeda, dan "instruksi Rian yang mana?" tidak punya
-- jawaban tunggal.
--
-- ## FALLBACK
--
-- Kedua kolom NULLABLE. Brief lama tidak punya baris di sini sama sekali, dan
-- baris dengan `due_date` NULL berarti "ikut Due Date Brief". Due date efektif
-- seorang PIC = `coalesce(brief_pic_instruksi.due_date, briefs.due_date)`,
-- dihitung saat baca — tidak pernah disalin (aturan rumah #4).
--
-- ## RIWAYAT
--
-- Tabel ini MUTABLE (Leader boleh merevisi instruksi). Setiap tulisan
-- menambah baris `audit_log` (entity `brief`, action `pic_instruksi.set`)
-- dengan before→after — itulah riwayat immutable-nya (aturan rumah #3),
-- pola yang sama dengan `prod_slots`.
--
-- ## GATE
--
--   tabel public   197 → 198   `brief_pic_instruksi`
--   entity_prefix   46 → 46    TETAP — berkunci alami (brief_id, pic)
--   sm_machines     37 → 37    TETAP — bukan lifecycle
--   notif_events    88 → 88    TETAP — nol event baru
-- ============================================================================

CREATE TABLE brief_pic_instruksi (
    brief_id        varchar(32)  NOT NULL,
    pic_employee_id varchar(64)  NOT NULL,
    instruksi       text         NULL,
    due_date        date         NULL,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now(),
    created_by      varchar(64)  NOT NULL,
    updated_by      varchar(64)  NOT NULL,
    CONSTRAINT pk_brief_pic_instruksi PRIMARY KEY (brief_id, pic_employee_id),
    CONSTRAINT fk_bpi_brief FOREIGN KEY (brief_id) REFERENCES briefs (id),
    CONSTRAINT fk_bpi_pic FOREIGN KEY (pic_employee_id) REFERENCES employees (employee_id),
    -- Teks kosong disimpan sebagai NULL oleh domain; DB menolak spasi saja.
    CONSTRAINT ck_bpi_instruksi CHECK (instruksi IS NULL OR length(btrim(instruksi)) > 0)
);

CREATE INDEX idx_bpi_pic ON brief_pic_instruksi (pic_employee_id);

CREATE TRIGGER trg_brief_pic_instruksi_updated_at BEFORE UPDATE ON brief_pic_instruksi
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE brief_pic_instruksi IS
  'M7 (permintaan Creative 2026-11-19) — instruksi + due date milik SATU PIC pada '
  'SATU Brief. Ditulis Leader Creative / Director. due_date NULL ⇒ ikut '
  'briefs.due_date (fallback dihitung saat baca). Riwayat di audit_log '
  '(entity brief, action pic_instruksi.set).';

-- ---------------------------------------------------------------------------
-- RLS — cermin `assets_select`, dipersempit ke penugasan:
--   OD/Director di mana pun · PIC baris itu sendiri · penulisnya · lead/SPV
--   divisi pemilik Brief (Leader Creative melihat semua PIC) · AM pemilik
--   klien · Account lead.
-- Staff Creative LAIN sengaja TIDAK melihat instruksi rekannya.
-- Punya lengan `jwt_is_lead()`, jadi TIDAK masuk ledger O48.
-- Nol write policy: jalur tulis CDPS berjalan service-role.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.brief_pic_instruksi FROM anon;
REVOKE ALL ON public.brief_pic_instruksi FROM authenticated;
GRANT SELECT ON public.brief_pic_instruksi TO authenticated;
ALTER TABLE public.brief_pic_instruksi ENABLE ROW LEVEL SECURITY;

CREATE POLICY brief_pic_instruksi_select ON public.brief_pic_instruksi FOR SELECT TO authenticated
USING (
  public.jwt_can_read_all()
  OR public.jwt_employee_id() = pic_employee_id::text
  OR public.jwt_employee_id() = created_by::text
  OR (public.jwt_is_lead() AND private.jwt_division_owns_brief(brief_id::text))
  OR public.jwt_employee_id() = private.brief_owner_am(brief_id::text)
  OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
);
