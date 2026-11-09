-- CDPS — M21 TUGAS GROK BOT (`GBT-`): penghubung task + chat ke Grok Bot MEA.
--
-- Spesifikasi: docs/prd/CDPS_Module21_Tugas_Grok_Bot.md (plan v4
-- docs/plan/PLAN_TUGAS_GROK_BOT.md §7–§9), keputusan
-- docs/decisions/2026-11-09-tugas-grok-bot.md. Pola templat:
-- 20260814110000_penugasan_internal.sql (prefix, mesin, tabel ber-divisi beku,
-- trigger beku, RLS 3-arm + GRANT, katalog notifikasi).
--
-- ---------------------------------------------------------------------------
-- KEPUTUSAN YANG DITEGAKKAN DI DB (bukan hanya di TS)
-- ---------------------------------------------------------------------------
--  * STATUS HANYA LEWAT sm_transition (mesin #37 `grok_task`). Edge SISTEM
--    (tool call Bot / sweeper) dan edge user sama-sama `require_lead=false`:
--    "pembuat" dan "kolaborator" bukan role, jadi gerbang SIAPA ada di domain
--    `packages/domain/src/grokbot.ts`, dicerminkan 1:1 oleh RLS di bawah.
--  * RIWAYAT IMMUTABLE. `grok_messages`, `grok_results`, `grok_task_links`,
--    `grok_tool_calls` memakai forbid_mutation() untuk UPDATE dan DELETE.
--    `grok_task_drafts` SATU-SATUNYA tabel mutable — catatan yang belum dikirim
--    bukan riwayat; "Kirim feedback" memindahkannya ke `grok_messages` dan
--    menghapus drafnya dalam satu transaksi.
--  * SATU RUN AKTIF PER TUGAS: partial UNIQUE `grok_runs(task_id) WHERE status
--    IN ('antre','dikirim','berjalan')`. Slot global (`GROKBOT_MAX_INFLIGHT`)
--    adalah konfigurasi, jadi ditegakkan domain di bawah advisory lock.
--  * DIVISI DIBEKUKAN DI BARIS (`grok_tasks.division` = divisi pembuat saat
--    dibuat) — pola `internal_tasks.assignee_division`, pelajaran O52.

-- ===========================================================================
-- 1. Registry prefix (GBT) — house rule #1.
-- ===========================================================================
INSERT INTO entity_prefix (prefix, entity_name, module) VALUES
    ('GBT', 'Tugas Grok Bot (grok task)', 'M21');

-- ===========================================================================
-- 2. Mesin #37 `grok_task` (plan §8, 10 edge; edge 8 dan 10 punya beberapa
--    state asal).
-- ===========================================================================
INSERT INTO sm_machines (name, initial_state, auto_computed, flags) VALUES
    ('grok_task', '[Antre]', false, '{}');

INSERT INTO sm_terminal_states (machine, state) VALUES
    ('grok_task', '[Selesai]'),
    ('grok_task', '[Dibatalkan]');

INSERT INTO sm_edges (machine, from_state, to_state, require_lead) VALUES
    ('grok_task', '[Antre]',         '[Diproses]',      false),  -- 1  SISTEM: tool call pertama
    ('grok_task', '[Revisi]',        '[Diproses]',      false),  -- 2  SISTEM: idem
    ('grok_task', '[Diproses]',      '[Menunggu User]', false),  -- 3  SISTEM: pertanyaan/kendala
    ('grok_task', '[Menunggu User]', '[Antre]',         false),  -- 4  Kirim feedback
    ('grok_task', '[Diproses]',      '[Hasil Siap]',    false),  -- 5  SISTEM: submit_result
    ('grok_task', '[Hasil Siap]',    '[Selesai]',       false),  -- 6  pembuat terima
    ('grok_task', '[Hasil Siap]',    '[Revisi]',        false),  -- 7  Kirim feedback (revisi)
    ('grok_task', '[Antre]',         '[Gagal]',         false),  -- 8  SISTEM: percobaan habis / 401-403
    ('grok_task', '[Revisi]',        '[Gagal]',         false),  -- 8
    ('grok_task', '[Diproses]',      '[Gagal]',         false),  -- 8
    ('grok_task', '[Gagal]',         '[Antre]',         false),  -- 9  Kirim feedback (coba ulang)
    ('grok_task', '[Antre]',         '[Dibatalkan]',    false),  -- 10 pembuat / lead divisi / Director
    ('grok_task', '[Diproses]',      '[Dibatalkan]',    false),  -- 10
    ('grok_task', '[Menunggu User]', '[Dibatalkan]',    false),  -- 10
    ('grok_task', '[Hasil Siap]',    '[Dibatalkan]',    false),  -- 10
    ('grok_task', '[Revisi]',        '[Dibatalkan]',    false),  -- 10
    ('grok_task', '[Gagal]',         '[Dibatalkan]',    false);  -- 10

-- ===========================================================================
-- 3. Tabel.
-- ===========================================================================
CREATE TABLE grok_tasks (
    id                   varchar(32)  NOT NULL PRIMARY KEY,           -- GBT-YYYYMM-NNNN
    judul                text         NOT NULL,
    instruksi            text         NOT NULL,
    status               varchar(24)  NOT NULL DEFAULT '[Antre]',
    created_by           varchar(64)  NOT NULL,
    division             varchar(32)  NOT NULL DEFAULT '',             -- BEKU: divisi pembuat saat dibuat

    -- Counter monoton. `pesan_seq` dinaikkan di bawah row lock tugas ini, jadi
    -- `grok_messages.seq` tidak pernah bolong atau ganda.
    run_seq              integer      NOT NULL DEFAULT 0,
    pesan_seq            integer      NOT NULL DEFAULT 0,
    batch_seq            integer      NOT NULL DEFAULT 0,
    revisi_ke            integer      NOT NULL DEFAULT 0,
    hasil_versi          integer      NOT NULL DEFAULT 0,
    hasil_diterima_versi integer      NULL,

    -- Jangkar. `dimulai_pada`/`selesai_pada`/`dibatalkan_pada` sekali isi.
    -- `hasil_siap_pada`/`gagal_pada` = kejadian TERAKHIR (bisa berulang: revisi,
    -- gagal → coba ulang → gagal lagi); riwayat lengkapnya di audit_log.
    dimulai_pada         timestamptz  NULL,
    hasil_siap_pada      timestamptz  NULL,
    selesai_pada         timestamptz  NULL,
    dibatalkan_pada      timestamptz  NULL,
    gagal_pada           timestamptz  NULL,
    alasan_pembatalan    text         NOT NULL DEFAULT '',
    alasan_gagal         text         NOT NULL DEFAULT '',

    created_at           timestamptz  NOT NULL DEFAULT now(),
    updated_at           timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT fk_grok_tasks_creator FOREIGN KEY (created_by) REFERENCES employees (employee_id),
    CONSTRAINT ck_grok_tasks_status CHECK (status IN (
        '[Antre]', '[Diproses]', '[Menunggu User]', '[Hasil Siap]', '[Revisi]',
        '[Gagal]', '[Selesai]', '[Dibatalkan]')),
    CONSTRAINT ck_grok_tasks_wajib CHECK (btrim(judul) <> '' AND btrim(instruksi) <> ''),
    CONSTRAINT ck_grok_tasks_counter CHECK (
        run_seq >= 0 AND pesan_seq >= 0 AND batch_seq >= 0 AND revisi_ke >= 0 AND hasil_versi >= 0),
    -- Status ↔ jangkar. Domain menulis jangkar SEBELUM sm_transition di
    -- transaksi yang sama, jadi CHECK non-deferrable cukup.
    CONSTRAINT ck_grok_tasks_diproses CHECK (
        status NOT IN ('[Diproses]', '[Menunggu User]', '[Hasil Siap]', '[Revisi]', '[Selesai]')
        OR dimulai_pada IS NOT NULL),
    CONSTRAINT ck_grok_tasks_hasil_siap CHECK (
        status NOT IN ('[Hasil Siap]', '[Selesai]') OR (hasil_siap_pada IS NOT NULL AND hasil_versi > 0)),
    CONSTRAINT ck_grok_tasks_selesai CHECK (
        status <> '[Selesai]' OR (selesai_pada IS NOT NULL AND hasil_diterima_versi IS NOT NULL)),
    CONSTRAINT ck_grok_tasks_batal CHECK (
        status <> '[Dibatalkan]' OR (dibatalkan_pada IS NOT NULL AND btrim(alasan_pembatalan) <> '')),
    CONSTRAINT ck_grok_tasks_gagal CHECK (
        status <> '[Gagal]' OR (gagal_pada IS NOT NULL AND btrim(alasan_gagal) <> '')),
    CONSTRAINT ck_grok_tasks_diterima CHECK (
        hasil_diterima_versi IS NULL OR (hasil_diterima_versi BETWEEN 1 AND hasil_versi))
);

CREATE INDEX idx_grok_tasks_creator  ON grok_tasks (created_by, created_at DESC);
CREATE INDEX idx_grok_tasks_division ON grok_tasks (division, status, created_at DESC);
CREATE INDEX idx_grok_tasks_status   ON grok_tasks (status, created_at DESC);

-- Link referensi — immutable (link tambahan = catatan feedback, plan §7).
CREATE TABLE grok_task_links (
    id          bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     varchar(32)  NOT NULL REFERENCES grok_tasks (id),
    urutan      integer      NOT NULL,
    url         text         NOT NULL,
    label       text         NOT NULL DEFAULT '',
    created_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_grok_task_links_urutan UNIQUE (task_id, urutan),
    CONSTRAINT ck_grok_task_links_url CHECK (url ~* '^https?://[^[:space:]]+$')
);

-- Kolaborator eksplisit. Dikelola pembuat; setiap perubahan ter-audit.
CREATE TABLE grok_task_members (
    task_id     varchar(32)  NOT NULL REFERENCES grok_tasks (id),
    employee_id varchar(64)  NOT NULL REFERENCES employees (employee_id),
    peran       varchar(16)  NOT NULL DEFAULT 'kolaborator',
    added_by    varchar(64)  NOT NULL,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (task_id, employee_id),
    CONSTRAINT ck_grok_task_members_peran CHECK (peran = 'kolaborator')
);
CREATE INDEX idx_grok_task_members_employee ON grok_task_members (employee_id);

-- Catatan feedback DRAFT — mutable sampai "Kirim feedback".
CREATE TABLE grok_task_drafts (
    id          bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     varchar(32)  NOT NULL REFERENCES grok_tasks (id),
    isi         text         NOT NULL,
    created_by  varchar(64)  NOT NULL,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    updated_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_grok_task_drafts_isi CHECK (btrim(isi) <> '' AND char_length(isi) <= 8000)
);
CREATE INDEX idx_grok_task_drafts_task ON grok_task_drafts (task_id, id);

-- Run = satu giliran kerja Bot (brief / satu batch feedback / retry).
CREATE TABLE grok_runs (
    id                   uuid         NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,  -- = run_id
    task_id              varchar(32)  NOT NULL REFERENCES grok_tasks (id),
    run_no               integer      NOT NULL,
    event                varchar(16)  NOT NULL,
    batch_no             integer      NULL,
    attempt              integer      NOT NULL DEFAULT 1,
    status               varchar(16)  NOT NULL DEFAULT 'antre',
    lease_until          timestamptz  NULL,
    dispatched_at        timestamptz  NULL,
    dispatch_http_status integer      NULL,
    dispatch_error       text         NULL,     -- diredaksi, tanpa secret/body
    started_at           timestamptz  NULL,
    last_heartbeat_at    timestamptz  NULL,
    tool_calls           integer      NOT NULL DEFAULT 0,
    finished_at          timestamptz  NULL,
    finish_reason        text         NULL,
    created_at           timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_grok_runs_no UNIQUE (task_id, run_no),
    CONSTRAINT ck_grok_runs_event CHECK (event IN ('brief', 'feedback')),
    CONSTRAINT ck_grok_runs_status CHECK (status IN (
        'antre', 'dikirim', 'berjalan', 'selesai', 'stuck', 'gagal_kirim', 'gagal', 'dibatalkan')),
    CONSTRAINT ck_grok_runs_attempt CHECK (attempt >= 1 AND tool_calls >= 0),
    CONSTRAINT ck_grok_runs_lease CHECK (status NOT IN ('dikirim', 'berjalan') OR lease_until IS NOT NULL)
);
-- Maksimal SATU run aktif per tugas (R-5).
CREATE UNIQUE INDEX uq_grok_runs_aktif ON grok_runs (task_id)
    WHERE status IN ('antre', 'dikirim', 'berjalan');
CREATE INDEX idx_grok_runs_status ON grok_runs (status, created_at);

-- Pesan chat — immutable. `seq` per tugas, `client_message_id` dedupe.
CREATE TABLE grok_messages (
    id                bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id           varchar(32)  NOT NULL REFERENCES grok_tasks (id),
    seq               integer      NOT NULL,
    run_id            uuid         NULL REFERENCES grok_runs (id),
    batch_no          integer      NULL,
    peran             varchar(8)   NOT NULL,
    jenis             varchar(16)  NOT NULL,
    isi               text         NOT NULL,
    client_message_id varchar(64)  NULL,
    created_by        varchar(64)  NOT NULL,
    created_at        timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_grok_messages_seq UNIQUE (task_id, seq),
    CONSTRAINT uq_grok_messages_cmid UNIQUE (task_id, client_message_id),
    CONSTRAINT ck_grok_messages_peran CHECK (peran IN ('user', 'bot', 'sistem')),
    CONSTRAINT ck_grok_messages_jenis CHECK (jenis IN (
        'progres', 'pertanyaan', 'kendala', 'jawaban', 'revisi', 'hasil', 'sistem')),
    CONSTRAINT ck_grok_messages_batch CHECK ((peran = 'user') = (batch_no IS NOT NULL))
);

-- Hasil berversi — immutable. Satu hasil per run.
CREATE TABLE grok_results (
    id            bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id       varchar(32)  NOT NULL REFERENCES grok_tasks (id),
    versi         integer      NOT NULL,
    run_id        uuid         NOT NULL REFERENCES grok_runs (id),
    ringkasan     text         NOT NULL DEFAULT '',
    markdown      text         NOT NULL,
    link_artefak  text         NULL,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_grok_results_versi UNIQUE (task_id, versi),
    CONSTRAINT uq_grok_results_run UNIQUE (run_id),
    CONSTRAINT ck_grok_results_link CHECK (link_artefak IS NULL OR link_artefak ~* '^https?://[^[:space:]]+$')
);

-- Log tool call MCP — append-only, TANPA body (plan §11).
CREATE TABLE grok_tool_calls (
    id          bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id      varchar(64)  NULL,     -- teks: run_id tak sah juga dicatat
    task_id     varchar(32)  NULL,
    tool        varchar(64)  NOT NULL,
    ok          boolean      NOT NULL,
    kode        varchar(64)  NOT NULL DEFAULT '',
    ukuran_arg  integer      NOT NULL DEFAULT 0,
    durasi_ms   integer      NOT NULL DEFAULT 0,
    created_at  timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_grok_tool_calls_run ON grok_tool_calls (run_id, created_at);

-- ===========================================================================
-- 4. Trigger beku `grok_tasks_beku` + riwayat immutable.
-- ===========================================================================
CREATE OR REPLACE FUNCTION grok_tasks_beku()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'grok_tasks: id beku';
    END IF;
    IF NEW.judul IS DISTINCT FROM OLD.judul OR NEW.instruksi IS DISTINCT FROM OLD.instruksi THEN
        RAISE EXCEPTION 'grok_tasks: brief beku — perubahan dikirim sebagai catatan feedback';
    END IF;
    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'grok_tasks: created_by beku';
    END IF;
    IF NEW.division IS DISTINCT FROM OLD.division THEN
        RAISE EXCEPTION 'grok_tasks: division beku';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'grok_tasks: created_at beku';
    END IF;
    IF NEW.run_seq < OLD.run_seq OR NEW.pesan_seq < OLD.pesan_seq OR NEW.batch_seq < OLD.batch_seq
       OR NEW.revisi_ke < OLD.revisi_ke OR NEW.hasil_versi < OLD.hasil_versi THEN
        RAISE EXCEPTION 'grok_tasks: counter tidak boleh mundur';
    END IF;
    IF OLD.dimulai_pada IS NOT NULL AND NEW.dimulai_pada IS DISTINCT FROM OLD.dimulai_pada THEN
        RAISE EXCEPTION 'grok_tasks: dimulai_pada beku';
    END IF;
    IF OLD.selesai_pada IS NOT NULL AND NEW.selesai_pada IS DISTINCT FROM OLD.selesai_pada THEN
        RAISE EXCEPTION 'grok_tasks: selesai_pada beku';
    END IF;
    IF OLD.dibatalkan_pada IS NOT NULL AND NEW.dibatalkan_pada IS DISTINCT FROM OLD.dibatalkan_pada THEN
        RAISE EXCEPTION 'grok_tasks: dibatalkan_pada beku';
    END IF;
    IF OLD.hasil_diterima_versi IS NOT NULL
       AND NEW.hasil_diterima_versi IS DISTINCT FROM OLD.hasil_diterima_versi THEN
        RAISE EXCEPTION 'grok_tasks: hasil_diterima_versi beku';
    END IF;
    IF OLD.status IN ('[Selesai]', '[Dibatalkan]') THEN
        RAISE EXCEPTION 'grok_tasks: % adalah state terminal', OLD.status;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_grok_tasks_beku
    BEFORE UPDATE ON grok_tasks
    FOR EACH ROW EXECUTE FUNCTION grok_tasks_beku();

CREATE TRIGGER trg_grok_task_links_no_update BEFORE UPDATE ON grok_task_links
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_grok_task_links_no_delete BEFORE DELETE ON grok_task_links
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_grok_messages_no_update BEFORE UPDATE ON grok_messages
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_grok_messages_no_delete BEFORE DELETE ON grok_messages
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_grok_results_no_update BEFORE UPDATE ON grok_results
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_grok_results_no_delete BEFORE DELETE ON grok_results
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_grok_tool_calls_no_update BEFORE UPDATE ON grok_tool_calls
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_grok_tool_calls_no_delete BEFORE DELETE ON grok_tool_calls
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ===========================================================================
-- 5. RLS — 4 arm (plan §7, F18), cermin 1:1 gerbang domain `canView`.
--
--    Arm kolaborator membaca `grok_task_members` lewat helper SECURITY DEFINER:
--    policy `grok_task_members_select` sendiri merujuk `grok_tasks`, sehingga
--    sub-query langsung akan membentuk rekursi policy. Helper ini hanya
--    mengembalikan boolean untuk (tugas, pemegang JWT) — nol baris bocor.
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.jwt_is_grok_member(p_task_id varchar) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.grok_task_members m
     WHERE m.task_id = p_task_id AND m.employee_id = public.jwt_employee_id())
$$;
REVOKE EXECUTE ON FUNCTION public.jwt_is_grok_member(varchar) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jwt_is_grok_member(varchar) TO authenticated;

ALTER TABLE public.grok_tasks        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grok_task_links   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grok_task_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grok_task_drafts  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grok_runs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grok_messages     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grok_results      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grok_tool_calls   ENABLE ROW LEVEL SECURITY;

CREATE POLICY grok_tasks_select ON public.grok_tasks FOR SELECT TO authenticated
USING (public.jwt_can_read_all()                                     -- OD / Director
       OR (public.jwt_is_lead() AND public.jwt_division() = division) -- Lead/SPV: divisinya (kolom beku)
       OR created_by = public.jwt_employee_id()                       -- pembuat
       OR public.jwt_is_grok_member(id));                             -- kolaborator

CREATE POLICY grok_task_links_select ON public.grok_task_links FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.grok_tasks t WHERE t.id = grok_task_links.task_id));
CREATE POLICY grok_task_members_select ON public.grok_task_members FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.grok_tasks t WHERE t.id = grok_task_members.task_id));
CREATE POLICY grok_task_drafts_select ON public.grok_task_drafts FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.grok_tasks t WHERE t.id = grok_task_drafts.task_id));
CREATE POLICY grok_runs_select ON public.grok_runs FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.grok_tasks t WHERE t.id = grok_runs.task_id));
CREATE POLICY grok_messages_select ON public.grok_messages FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.grok_tasks t WHERE t.id = grok_messages.task_id));
CREATE POLICY grok_results_select ON public.grok_results FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.grok_tasks t WHERE t.id = grok_results.task_id));
-- grok_tool_calls: log operasional, default-deny total untuk pembaca ber-RLS
-- (nol policy) — dibaca hanya endpoint status lewat service-role.

-- ⚠️ GRANT SELECT wajib (lihat 20260814110000 §5): `readAsActor` berpindah ke
-- `authenticated`; tanpa GRANT, policy tidak pernah sempat dievaluasi. Tulis
-- hanya lewat service-role di domain — nol policy INSERT/UPDATE/DELETE.
GRANT SELECT ON public.grok_tasks, public.grok_task_links, public.grok_task_members,
                public.grok_task_drafts, public.grok_runs, public.grok_messages,
                public.grok_results, public.grok_tool_calls TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.grok_tasks, public.grok_task_links,
                public.grok_task_members, public.grok_task_drafts, public.grok_runs,
                public.grok_messages, public.grok_results, public.grok_tool_calls FROM authenticated;
REVOKE ALL ON public.grok_tasks, public.grok_task_links, public.grok_task_members,
              public.grok_task_drafts, public.grok_runs, public.grok_messages,
              public.grok_results, public.grok_tool_calls FROM anon;

-- ===========================================================================
-- 6. Katalog notifikasi v24 (+3 event). Description/resolver WAJIB sama persis
--    dengan packages/core/src/notification.ts. Audiens = pembuat + kolaborator
--    (explicit), dipasok domain.
-- ===========================================================================
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (24,
     'M21 Tugas Grok Bot — 3 event (grok.pertanyaan, grok.hasil_siap, grok.gagal): Bot bertanya/melapor kendala, hasil siap ditinjau, atau tugas gagal — ke pembuat + kolaborator tugas.',
     3,
     'docs/DECISIONS.md 2026-11-09 (M21 Tugas Grok Bot — docs/decisions/2026-11-09-tugas-grok-bot.md, disetujui Yohan)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('grok.pertanyaan', 'Grok Bot bertanya / melapor kendala pada tugas — ke pembuat + kolaborator', 'explicit', 24),
    ('grok.hasil_siap', 'Hasil Grok Bot siap ditinjau — ke pembuat + kolaborator',                   'explicit', 24),
    ('grok.gagal',      'Tugas Grok Bot gagal — ke pembuat + kolaborator',                          'explicit', 24);
