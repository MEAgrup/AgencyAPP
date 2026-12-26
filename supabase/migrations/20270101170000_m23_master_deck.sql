-- ============================================================================
-- M23 — Master Deck Account Manager ("Master Deck AM").
--
-- PRD: docs/prd/CDPS_Module23_Master_Deck_AM.md §4 (data), §5 (izin).
-- Keputusan: docs/decisions/2026-12-18-m23-master-deck-am.md.
--
-- Deck 16:9 "3 in 1" (Onboarding / Weekly / Monthly) dengan bentuk yang
-- ditetapkan tim Client Operation. Satu deck per (toko, mode, periode); isinya
-- diisi awal dari Laporan PDT + Strategi, lalu SEMUA teksnya bisa disunting AM.
--
-- Isi:
--   1. Prefix `MDK`.
--   2. Dua tabel:
--        master_deck         — keadaan terkini dokumen `cdps.masterdeck.v1`.
--                              TANPA kolom status: deck ini alat kerja AM, tidak
--                              punya siklus hidup (nol mesin status).
--        master_deck_revisi  — riwayat append-only: revisi 0 = dokumen awal,
--                              `sunting` = daftar operasi, `segarkan` = dokumen
--                              sesudah data ditarik ulang. `master_deck.isi`
--                              selalu bisa dihitung ulang dari riwayat ini.
--   3. RLS: policy SELECT cermin `canBacaLaporanPdt` (yang boleh membaca Laporan
--      PDT toko itu boleh membaca deck-nya). Tulis hanya lewat domain (service
--      role) — nol policy INSERT/UPDATE/DELETE.
--      Lengan tim Lead Account (`*_lead_tim`) mengikuti PDT-LEAD-TIM-BACA
--      (migrasi 20270101160000): Lead Account membaca deck klien anggota
--      timnya, read-only.
--
-- Hitungan: tabel public 222 → 224; entity_prefix 51 → 52 (MDK). Nol mesin,
-- nol event notifikasi baru.
--
-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan. PR ini menulis berkas
-- ini saja; penerapan ke proyek live adalah keputusan pemilik.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Prefix
-- ---------------------------------------------------------------------------
INSERT INTO entity_prefix (prefix, entity_name, module) VALUES
    ('MDK', 'Master Deck AM — deck Onboarding / Weekly / Monthly (per toko per periode)', 'M23');

-- ---------------------------------------------------------------------------
-- 2a. master_deck
-- ---------------------------------------------------------------------------
CREATE TABLE master_deck (
    id                    varchar(32)  NOT NULL PRIMARY KEY,
    client_id             varchar(32)  NOT NULL REFERENCES clients (id),
    client_platform_id    bigint       NOT NULL REFERENCES client_platforms (id),
    mode                  varchar(12)  NOT NULL,
    periode_mulai         date         NOT NULL,
    periode_selesai       date         NOT NULL,
    isi                   jsonb        NOT NULL,
    revisi                integer      NOT NULL DEFAULT 0,
    data_disegarkan_pada  timestamptz  NOT NULL DEFAULT now(),
    created_by            varchar(64)  NOT NULL REFERENCES employees (employee_id),
    created_at            timestamptz  NOT NULL DEFAULT now(),
    updated_by            varchar(64)  NOT NULL REFERENCES employees (employee_id),
    updated_at            timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT ck_master_deck_mode    CHECK (mode IN ('onboarding', 'weekly', 'monthly')),
    CONSTRAINT ck_master_deck_periode CHECK (periode_selesai >= periode_mulai),
    CONSTRAINT ck_master_deck_revisi  CHECK (revisi >= 0),
    CONSTRAINT ck_master_deck_isi     CHECK (jsonb_typeof(isi) = 'object' AND isi ->> 'schema' = 'cdps.masterdeck.v1'),
    CONSTRAINT uq_master_deck_toko_mode_periode UNIQUE (client_platform_id, mode, periode_mulai)
);
CREATE INDEX idx_master_deck_client ON master_deck (client_id, periode_mulai DESC);

COMMENT ON TABLE master_deck IS
  'M23 §4 — Master Deck AM: satu per (toko, mode, periode). ID MDK-YYYYMM-NNNN lewat ident_next. '
  'isi = dokumen cdps.masterdeck.v1 terkini (ditulis domain bersama satu baris master_deck_revisi). Tanpa status.';
COMMENT ON COLUMN master_deck.revisi IS
  'Nomor revisi terkini = max(master_deck_revisi.revisi). Dipakai kunci optimistik saat menyunting.';

-- ---------------------------------------------------------------------------
-- 2b. master_deck_revisi — append-only.
-- ---------------------------------------------------------------------------
CREATE TABLE master_deck_revisi (
    id            bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    deck_id       varchar(32)  NOT NULL REFERENCES master_deck (id),
    revisi        integer      NOT NULL,
    jenis         varchar(12)  NOT NULL,
    ops           jsonb        NOT NULL DEFAULT '[]'::jsonb,
    isi           jsonb        NULL,
    ditulis_oleh  varchar(64)  NOT NULL REFERENCES employees (employee_id),
    ditulis_pada  timestamptz  NOT NULL DEFAULT now(),

    CONSTRAINT ck_master_deck_revisi_no     CHECK (revisi >= 0),
    CONSTRAINT ck_master_deck_revisi_jenis  CHECK (jenis IN ('buat', 'sunting', 'segarkan')),
    CONSTRAINT ck_master_deck_revisi_awal   CHECK ((revisi = 0) = (jenis = 'buat')),
    CONSTRAINT ck_master_deck_revisi_ops    CHECK (jsonb_typeof(ops) = 'array'),
    -- `sunting` menyimpan operasi saja; `buat` dan `segarkan` menyimpan dokumen utuh
    -- (hasilnya bergantung pada data luar saat itu, jadi tidak bisa diulang dari operasi).
    CONSTRAINT ck_master_deck_revisi_bentuk CHECK (
        (jenis = 'sunting' AND isi IS NULL AND jsonb_array_length(ops) > 0)
        OR (jenis <> 'sunting' AND isi IS NOT NULL AND jsonb_typeof(isi) = 'object' AND jsonb_array_length(ops) = 0)),
    CONSTRAINT uq_master_deck_revisi UNIQUE (deck_id, revisi)
);
CREATE TRIGGER trg_master_deck_revisi_no_update BEFORE UPDATE ON master_deck_revisi
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_master_deck_revisi_no_delete BEFORE DELETE ON master_deck_revisi
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

COMMENT ON TABLE master_deck_revisi IS
  'M23 §4 — riwayat Master Deck, append-only. master_deck.isi = dokumen revisi buat/segarkan terakhir '
  '+ operasi sunting sesudahnya (terapkanOp), diuji packages/domain/src/masterdeck.test.ts.';

-- ---------------------------------------------------------------------------
-- 3. RLS. Cermin `canBacaLaporanPdt` (packages/domain/src/pdt.ts) — arm disalin
--    dari `pdt_laporan_kiriman_sel` (20270101120000): Director/OD, SPV Account,
--    AM pemilik toko, Sales PIC klien, SPV multi-divisi, SPV Sales, Sales Admin.
--    Divisi Ads menyunting lewat domain (service role), sama seperti Laporan PDT.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.master_deck FROM anon, authenticated;
GRANT SELECT ON public.master_deck TO authenticated;
ALTER TABLE public.master_deck ENABLE ROW LEVEL SECURITY;
CREATE POLICY master_deck_sel ON public.master_deck FOR SELECT TO authenticated
  USING (public.jwt_can_read_all()
         OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
         OR public.jwt_owns_client_platform_am(client_platform_id)
         OR public.jwt_is_sales_pic_client_platform(client_platform_id)
         OR (public.jwt_is_spv() AND EXISTS (
               SELECT 1 FROM unnest(public.jwt_spv_divisi_tambahan()) AS spv_x(spv_divisi_tambahan_x)
                WHERE spv_x.spv_divisi_tambahan_x = 'Account'
                   OR public.jwt_owns_client_platform_am(master_deck.client_platform_id)
                   OR public.jwt_is_sales_pic_client_platform(master_deck.client_platform_id)))
         OR (public.jwt_is_spv() AND 'Sales' = ANY(public.jwt_divisions()))
         OR public.jwt_is_sales_admin());

COMMENT ON POLICY master_deck_sel ON public.master_deck IS
  'M23 §5 — cermin canBacaLaporanPdt: pembaca Laporan PDT toko itu membaca Master Deck-nya (read-only).';

REVOKE ALL ON public.master_deck_revisi FROM anon, authenticated;
GRANT SELECT ON public.master_deck_revisi TO authenticated;
ALTER TABLE public.master_deck_revisi ENABLE ROW LEVEL SECURITY;
-- Riwayat mengikuti deck-nya. Arm ditulis eksplisit (bukan hanya menumpang
-- `master_deck_sel` lewat sub-query) supaya lengan SPV/divisi terbaca di
-- policy ini sendiri — ledger O48 (supabase/tests/rls_checks.sql).
CREATE POLICY master_deck_revisi_sel ON public.master_deck_revisi FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.master_deck d
     WHERE d.id = master_deck_revisi.deck_id
       AND (public.jwt_can_read_all()
            OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
            OR public.jwt_owns_client_platform_am(d.client_platform_id)
            OR public.jwt_is_sales_pic_client_platform(d.client_platform_id)
            OR (public.jwt_is_spv() AND 'Account' = ANY(public.jwt_spv_divisi_tambahan()))
            OR (public.jwt_is_spv() AND 'Sales' = ANY(public.jwt_divisions()))
            OR public.jwt_is_sales_admin())));

-- Lengan tim Lead Account — cermin pdt_laporan_kiriman_lead_tim (PDT-LEAD-TIM-BACA,
-- migrasi 20270101160000): policy permissive terpisah, di-OR-kan dengan *_sel.
CREATE POLICY master_deck_lead_tim ON public.master_deck FOR SELECT TO authenticated
  USING (public.jwt_is_lead() AND 'Account' = ANY (public.jwt_divisions())
         AND private.jwt_team_owns_client((master_deck.client_id)::text));

COMMENT ON POLICY master_deck_lead_tim ON public.master_deck IS
  'M23 §5 — Lead Account membaca Master Deck klien milik anggota timnya (lead_team_members), read-only.';

CREATE POLICY master_deck_revisi_lead_tim ON public.master_deck_revisi FOR SELECT TO authenticated
  USING (public.jwt_is_lead() AND 'Account' = ANY (public.jwt_divisions()) AND EXISTS (
           SELECT 1 FROM public.master_deck lt_d
            WHERE lt_d.id = master_deck_revisi.deck_id
              AND private.jwt_team_owns_client((lt_d.client_id)::text)));

COMMENT ON POLICY master_deck_revisi_lead_tim ON public.master_deck_revisi IS
  'M23 §5 — Lead Account membaca riwayat Master Deck klien milik anggota timnya, read-only.';
