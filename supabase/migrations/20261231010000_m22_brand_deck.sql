-- ============================================================================
-- M22 — Brand Analysis & Roadmap 90 Hari ("Brand Deck").
--
-- PRD: docs/prd/CDPS_Module22_Brand_Deck.md §6.3–§6.5, §2.10, §6.1 (K17).
-- Keputusan: docs/decisions/2026-11-26-m22-*.md (K1–K19, OA, dan empat keputusan
-- Fase 3: pohon TikTok per kanal, efisiensi lepas F-1, CVR ikut Laporan PDT,
-- tanggal potong seragam).
--
-- Isi:
--   1. Prefix `BDK` (K12).
--   2. Mesin #39 `brand_deck`: [Draf] → [Diajukan] → [Terbit] → [Dicabut] → [Draf],
--      [Diajukan] → [Draf]; nol terminal state (§2.10.1).
--   3. Enam tabel: brand_deck, brand_deck_konfig (+ seed v1), brand_deck_kiriman
--      (beku), brand_deck_narasi (append-only), brand_deck_isian (append-only),
--      brand_deck_publikasi (status, ditulis sm_transition).
--   4. Helper RLS + policy SELECT keenam tabel (§6.4). Tulis hanya lewat domain
--      (service role) — nol policy INSERT/UPDATE/DELETE.
--   5. Katalog notifikasi v27: tiga event `branddeck.*` (§6.5).
--   6. K17: `ck_strdiag_bottleneck` ditulis ulang (+ efisiensi_iklan, creator).
--
-- Hitungan: tabel public 202 → 208; entity_prefix 47 → 48 (BDK); sm_machines
-- 38 → 39 (`brand_deck`); notif_events 98 → 101 (katalog v27).
--
-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan. Fase 3 menulis berkas
-- ini saja; penerapan ke proyek live adalah keputusan pemilik.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Prefix
-- ---------------------------------------------------------------------------
INSERT INTO entity_prefix (prefix, entity_name, module) VALUES
    ('BDK', 'Brand Deck — Brand Analysis & Roadmap 90 Hari (per kontrak per siklus)', 'M22');

-- ---------------------------------------------------------------------------
-- 2. Mesin #39 `brand_deck` (§2.10.1)
--    require_lead pada [Diajukan] → [Terbit] dan [Diajukan] → [Draf]: AM tidak
--    menyetujui deck sendiri. Gerbang yang lebih sempit (Lead DIVISI Account atau
--    Director) adalah predikat domain `canTerbitkanDeck`, dievaluasi sebelum
--    sm_transition. Alasan wajib (kembali, cabut) ditegakkan domain + CHECK.
-- ---------------------------------------------------------------------------
INSERT INTO sm_machines (name, initial_state, auto_computed, flags) VALUES
    ('brand_deck', '[Draf]', false, '{}');

INSERT INTO sm_edges (machine, from_state, to_state, require_lead) VALUES
    ('brand_deck', '[Draf]',     '[Diajukan]', false),
    ('brand_deck', '[Diajukan]', '[Terbit]',   true),
    ('brand_deck', '[Diajukan]', '[Draf]',     true),
    ('brand_deck', '[Terbit]',   '[Dicabut]',  false),
    ('brand_deck', '[Dicabut]',  '[Draf]',     false);

-- ---------------------------------------------------------------------------
-- 3a. brand_deck — satu per (kontrak, siklus 90 hari) (§2.1.1). Tidak ada
--     kolom status: status hidup per kiriman di brand_deck_publikasi.
-- ---------------------------------------------------------------------------
CREATE TABLE brand_deck (
    id             varchar(32)  NOT NULL PRIMARY KEY,
    client_id      varchar(32)  NOT NULL REFERENCES clients (id),
    contract_id    varchar(32)  NOT NULL REFERENCES contracts (id),
    periode_mulai  date         NOT NULL,
    periode_akhir  date         NOT NULL,
    created_by     varchar(64)  NOT NULL REFERENCES employees (employee_id),
    created_at     timestamptz  NOT NULL DEFAULT now(),
    updated_at     timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT ck_brand_deck_periode CHECK (periode_akhir > periode_mulai),
    CONSTRAINT uq_brand_deck_kontrak_periode UNIQUE (contract_id, periode_mulai)
);
CREATE INDEX idx_brand_deck_client ON brand_deck (client_id, periode_mulai DESC);

COMMENT ON TABLE brand_deck IS
  'M22 §2.1 — satu Brand Deck per (kontrak, siklus 90 hari). ID BDK-YYYYMM-NNNN lewat ident_next. '
  'Tanpa status: publikasi hidup per kiriman (brand_deck_publikasi).';

-- ---------------------------------------------------------------------------
-- 3b. brand_deck_konfig — append-only, yang berlaku = versi terbesar (§5).
-- ---------------------------------------------------------------------------
CREATE TABLE brand_deck_konfig (
    versi        integer      NOT NULL PRIMARY KEY,
    nilai        jsonb        NOT NULL,
    catatan      text         NULL,
    dibuat_oleh  varchar(64)  NOT NULL DEFAULT 'SYSTEM',
    dibuat_pada  timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT ck_brand_deck_konfig_versi CHECK (versi >= 1),
    CONSTRAINT ck_brand_deck_konfig_objek CHECK (jsonb_typeof(nilai) = 'object')
);
CREATE TRIGGER trg_brand_deck_konfig_no_update BEFORE UPDATE ON brand_deck_konfig
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_brand_deck_konfig_no_delete BEFORE DELETE ON brand_deck_konfig
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Seed v1 = PRD §5 (sama persis dengan `KONFIG_V1` di packages/core/src/branddeck/konfig.ts;
-- tes `branddeck.db.test.ts` memeriksa kesamaannya).
INSERT INTO brand_deck_konfig (versi, nilai, catatan) VALUES
    (1, '{
        "status_aman": 0.95,
        "status_berisiko": 0.80,
        "pertumbuhan_dasar": 0.10,
        "pertumbuhan_target_usulan": 0.20,
        "qc_toleransi_pendorong": 0.01,
        "qc_umur_data_maks_hari": 7,
        "qc_stok_kontribusi_min": 0.01,
        "peran_pahlawan_min": 0.15,
        "peran_pahlawan_maks": 3,
        "a3_sku_maks": 6,
        "kategori_wajib_klaim": ["wellness", "kesehatan", "kecantikan", "makanan", "minuman"]
     }'::jsonb,
     'Seed v1 — PRD M22 §5 dan OA-1..OA-10 (docs/decisions/2026-11-26-m22-oa-nilai-bawaan.md).');

-- ---------------------------------------------------------------------------
-- 3c. brand_deck_kiriman — snapshot BEKU. UPDATE dan DELETE ditolak (lebih ketat
--     dari pdt_laporan_kiriman, disengaja §6.3): mengubah angka = kiriman baru
--     dengan menggantikan_kiriman_id.
-- ---------------------------------------------------------------------------
CREATE TABLE brand_deck_kiriman (
    id                       bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    deck_id                  varchar(32)  NOT NULL REFERENCES brand_deck (id),
    jenis                    varchar(12)  NOT NULL,
    strategi_id              varchar(32)  NOT NULL REFERENCES strategi (id),
    strategi_versi_no        integer      NOT NULL,
    payload                  jsonb        NOT NULL,
    payload_schema           varchar(32)  NOT NULL,
    mesin_versi              varchar(32)  NOT NULL,
    konfig_versi             integer      NOT NULL REFERENCES brand_deck_konfig (versi),
    tanggal_potong           jsonb        NOT NULL,
    qc                       jsonb        NOT NULL,
    qc_gagal                 integer      NOT NULL,
    dirakit_oleh             varchar(64)  NOT NULL REFERENCES employees (employee_id),
    dirakit_pada             timestamptz  NOT NULL DEFAULT now(),
    menggantikan_kiriman_id  bigint       NULL REFERENCES brand_deck_kiriman (id),

    CONSTRAINT ck_brand_deck_kiriman_jenis   CHECK (jenis IN ('penuh', 'evaluasi')),
    CONSTRAINT ck_brand_deck_kiriman_payload CHECK (jsonb_typeof(payload) = 'object'
                                                    AND payload ->> 'schema' = payload_schema),
    CONSTRAINT ck_brand_deck_kiriman_schema  CHECK (payload_schema = 'cdps.branddeck.v1'),
    CONSTRAINT ck_brand_deck_kiriman_potong  CHECK (jsonb_typeof(tanggal_potong) = 'object'),
    CONSTRAINT ck_brand_deck_kiriman_qc      CHECK (jsonb_typeof(qc) = 'array'),
    CONSTRAINT ck_brand_deck_kiriman_qc_gagal CHECK (qc_gagal >= 0),
    CONSTRAINT ck_brand_deck_kiriman_versi   CHECK (strategi_versi_no >= 1)
);
CREATE INDEX idx_brand_deck_kiriman_deck ON brand_deck_kiriman (deck_id, id DESC);

CREATE TRIGGER trg_brand_deck_kiriman_no_update BEFORE UPDATE ON brand_deck_kiriman
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_brand_deck_kiriman_no_delete BEFORE DELETE ON brand_deck_kiriman
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

COMMENT ON TABLE brand_deck_kiriman IS
  'M22 §2.1.2 — snapshot beku payload cdps.branddeck.v1 + QC saat rakit. Tidak pernah diubah; '
  'mode klien dirender hanya dari payload ini (proyeksiKlien).';

-- ---------------------------------------------------------------------------
-- 3d. brand_deck_narasi — append-only. Revisi 0 = mesin, revisi > 0 = AM.
-- ---------------------------------------------------------------------------
CREATE TABLE brand_deck_narasi (
    id            bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kiriman_id    bigint       NOT NULL REFERENCES brand_deck_kiriman (id),
    revisi        integer      NOT NULL,
    sumber        varchar(8)   NOT NULL,
    slot          jsonb        NOT NULL,
    ditulis_oleh  varchar(64)  NOT NULL REFERENCES employees (employee_id),
    ditulis_pada  timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT ck_brand_deck_narasi_revisi        CHECK (revisi >= 0),
    CONSTRAINT ck_brand_deck_narasi_sumber        CHECK (sumber IN ('mesin', 'am')),
    CONSTRAINT ck_brand_deck_narasi_revisi_sumber CHECK ((revisi = 0) = (sumber = 'mesin')),
    CONSTRAINT ck_brand_deck_narasi_slot          CHECK (jsonb_typeof(slot) = 'object'),
    CONSTRAINT uq_brand_deck_narasi_kiriman_revisi UNIQUE (kiriman_id, revisi)
);
CREATE TRIGGER trg_brand_deck_narasi_no_update BEFORE UPDATE ON brand_deck_narasi
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_brand_deck_narasi_no_delete BEFORE DELETE ON brand_deck_narasi
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- 3e. brand_deck_isian — append-only (§2.7). Yang dipakai = baris terbaru per
--     (deck_id, kunci, channel).
-- ---------------------------------------------------------------------------
CREATE TABLE brand_deck_isian (
    id          bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    deck_id     varchar(32)  NOT NULL REFERENCES brand_deck (id),
    kunci       varchar(32)  NOT NULL,
    channel     varchar(8)   NULL,
    nilai       jsonb        NOT NULL,
    diisi_oleh  varchar(64)  NOT NULL REFERENCES employees (employee_id),
    diisi_pada  timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT ck_brand_deck_isian_kunci CHECK (kunci IN (
        'persona', 'lini_produk', 'kutipan_ulasan', 'pesan_utama', 'klaim_boleh', 'klaim_tidak_boleh',
        'listing_grup', 'posisi_gmv_kategori', 'volume_kata_kunci', 'tindakan_b6', 'langkah_berikutnya',
        'tanggal_kewajiban', 'wawasan_penjualan_iklan', 'wawasan_affiliate')),
    CONSTRAINT ck_brand_deck_isian_channel CHECK (channel IS NULL OR channel IN ('shopee', 'tiktok'))
);
CREATE INDEX idx_brand_deck_isian_terbaru ON brand_deck_isian (deck_id, kunci, channel, id DESC);

CREATE TRIGGER trg_brand_deck_isian_no_update BEFORE UPDATE ON brand_deck_isian
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_brand_deck_isian_no_delete BEFORE DELETE ON brand_deck_isian
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- 3f. brand_deck_publikasi — satu baris per kiriman. `status` ditulis EKSKLUSIF
--     oleh sm_transition (mesin brand_deck). Kolom lain ditulis domain dalam
--     transaksi yang sama, SEBELUM sm_transition (pola M20 pdt_laporan_publikasi),
--     sehingga CHECK di bawah terpenuhi saat status berganti.
-- ---------------------------------------------------------------------------
CREATE TABLE brand_deck_publikasi (
    kiriman_id        bigint       NOT NULL PRIMARY KEY REFERENCES brand_deck_kiriman (id),
    status            varchar(16)  NOT NULL DEFAULT '[Draf]',
    narasi_revisi     integer      NULL,
    diajukan_oleh     varchar(64)  NULL REFERENCES employees (employee_id),
    diajukan_pada     timestamptz  NULL,
    diterbitkan_oleh  varchar(64)  NULL REFERENCES employees (employee_id),
    diterbitkan_pada  timestamptz  NULL,
    alasan_kembali    text         NULL,
    alasan_cabut      text         NULL,
    created_at        timestamptz  NOT NULL DEFAULT now(),
    created_by        varchar(64)  NOT NULL,

    CONSTRAINT ck_brand_deck_publikasi_status CHECK (status IN ('[Draf]', '[Diajukan]', '[Terbit]', '[Dicabut]')),
    -- Paku revisi narasi wajib begitu deck diajukan (§2.10.1); FK komposit menjamin
    -- paku tidak pernah menunjuk revisi yang tidak ada.
    CONSTRAINT ck_brand_deck_publikasi_paku   CHECK (status = '[Draf]' OR narasi_revisi IS NOT NULL),
    CONSTRAINT ck_brand_deck_publikasi_cabut  CHECK (status <> '[Dicabut]'
                                                     OR (alasan_cabut IS NOT NULL AND btrim(alasan_cabut) <> '')),
    CONSTRAINT fk_brand_deck_publikasi_narasi
        FOREIGN KEY (kiriman_id, narasi_revisi) REFERENCES brand_deck_narasi (kiriman_id, revisi)
);

COMMENT ON TABLE brand_deck_publikasi IS
  'M22 §2.10 — status publikasi + paku revisi narasi per kiriman. status ditulis eksklusif sm_transition '
  '(mesin brand_deck). Jalur ke klien = PDF unduh dari render klien kiriman [Terbit] (K1).';

-- ---------------------------------------------------------------------------
-- 4. RLS (§6.4). Helper SECURITY DEFINER supaya join ke clients/brand_deck tidak
--    ikut ter-filter RLS pemanggil (pola 20261228010000).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.jwt_is_sales_pic_client(p_client_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT public.jwt_division() = 'Sales'
     AND EXISTS (
       SELECT 1 FROM public.clients c
        WHERE c.id = p_client_id
          AND c.sales_pic_id IS NOT NULL
          AND c.sales_pic_id = public.jwt_employee_id())
$$;
REVOKE EXECUTE ON FUNCTION public.jwt_is_sales_pic_client(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jwt_is_sales_pic_client(text) TO authenticated;

-- Cermin `canBacaDeck` (packages/domain/src/branddeck.ts): Director/OD, Lead
-- Account, AM pemilik klien, Sales PIC klien.
CREATE OR REPLACE FUNCTION public.jwt_can_read_brand_deck(p_deck_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.brand_deck d
     WHERE d.id = p_deck_id
       AND (public.jwt_can_read_all()
            OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
            OR public.jwt_owns_client_am(d.client_id)
            OR public.jwt_is_sales_pic_client(d.client_id)))
$$;
REVOKE EXECUTE ON FUNCTION public.jwt_can_read_brand_deck(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jwt_can_read_brand_deck(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.jwt_can_read_brand_deck_kiriman(p_kiriman_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.brand_deck_kiriman k
     WHERE k.id = p_kiriman_id
       AND public.jwt_can_read_brand_deck(k.deck_id))
$$;
REVOKE EXECUTE ON FUNCTION public.jwt_can_read_brand_deck_kiriman(bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.jwt_can_read_brand_deck_kiriman(bigint) TO authenticated;

REVOKE ALL ON public.brand_deck FROM anon, authenticated;
GRANT SELECT ON public.brand_deck TO authenticated;
ALTER TABLE public.brand_deck ENABLE ROW LEVEL SECURITY;
CREATE POLICY brand_deck_sel ON public.brand_deck FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_client_am(client_id)
         OR public.jwt_is_sales_pic_client(client_id));

REVOKE ALL ON public.brand_deck_konfig FROM anon, authenticated;
GRANT SELECT ON public.brand_deck_konfig TO authenticated;
ALTER TABLE public.brand_deck_konfig ENABLE ROW LEVEL SECURITY;
-- Konfigurasi ambang (angka saja, nol data klien) dibaca semua authenticated —
-- PRD M22 §6.4, disetujui pemilik 2026-11-26. Tercatat di ledger O48
-- (supabase/tests/rls_checks.sql) sebagai keputusan visibilitas, bukan kelalaian.
CREATE POLICY brand_deck_konfig_sel ON public.brand_deck_konfig FOR SELECT TO authenticated
  USING (true);

REVOKE ALL ON public.brand_deck_kiriman FROM anon, authenticated;
GRANT SELECT ON public.brand_deck_kiriman TO authenticated;
ALTER TABLE public.brand_deck_kiriman ENABLE ROW LEVEL SECURITY;
CREATE POLICY brand_deck_kiriman_sel ON public.brand_deck_kiriman FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_can_read_brand_deck(deck_id));

REVOKE ALL ON public.brand_deck_narasi FROM anon, authenticated;
GRANT SELECT ON public.brand_deck_narasi TO authenticated;
ALTER TABLE public.brand_deck_narasi ENABLE ROW LEVEL SECURITY;
CREATE POLICY brand_deck_narasi_sel ON public.brand_deck_narasi FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_can_read_brand_deck_kiriman(kiriman_id));

REVOKE ALL ON public.brand_deck_isian FROM anon, authenticated;
GRANT SELECT ON public.brand_deck_isian TO authenticated;
ALTER TABLE public.brand_deck_isian ENABLE ROW LEVEL SECURITY;
CREATE POLICY brand_deck_isian_sel ON public.brand_deck_isian FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_can_read_brand_deck(deck_id));

REVOKE ALL ON public.brand_deck_publikasi FROM anon, authenticated;
GRANT SELECT ON public.brand_deck_publikasi TO authenticated;
ALTER TABLE public.brand_deck_publikasi ENABLE ROW LEVEL SECURITY;
CREATE POLICY brand_deck_publikasi_sel ON public.brand_deck_publikasi FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_lead() AND public.jwt_division() = 'Account')
         OR public.jwt_can_read_brand_deck_kiriman(kiriman_id));

-- ---------------------------------------------------------------------------
-- 5. Katalog notifikasi v27 (§6.5). Dipancarkan domain dalam transaksi yang sama
--    dengan sm_transition + baris audit_log-nya.
-- ---------------------------------------------------------------------------
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (27,
     'Brand Deck M22 — 3 event (branddeck.diajukan, branddeck.dikembalikan, branddeck.terbit).',
     3,
     'docs/DECISIONS.md 2026-11-26 (Brand Deck M22 — docs/decisions/2026-11-26-m22-k12-modul-m22-prefix-bdk.md, PRD M22 §6.5, disetujui Yohan)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('branddeck.diajukan',     'Brand Deck diajukan untuk ditinjau — ke Lead Account',          'leadsOfDivision', 27),
    ('branddeck.dikembalikan', 'Brand Deck dikembalikan ke Draf dengan alasan — ke pengaju',    'explicit',        27),
    ('branddeck.terbit',       'Brand Deck diterbitkan — ke pengaju dan AM pemilik klien',      'explicit',        27);

-- ---------------------------------------------------------------------------
-- 6. K17 — enum hambatan Strategi C-1 diperluas (§6.1.2). Nilai lama tetap sah.
-- ---------------------------------------------------------------------------
ALTER TABLE strategi_diagnosa DROP CONSTRAINT ck_strdiag_bottleneck;
ALTER TABLE strategi_diagnosa ADD CONSTRAINT ck_strdiag_bottleneck CHECK (bottleneck IN (
    'trafik', 'konversi', 'aov', 'repeat_order', 'margin',
    'operasional', 'konten', 'harga', 'listing',
    'efisiensi_iklan', 'creator'
));
