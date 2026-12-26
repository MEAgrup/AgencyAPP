-- ============================================================================
-- M23 §2A — Master Deck Lite (24 slide, pertemuan pertama klien paket Basic).
--
-- PRD: docs/prd/CDPS_Module23_Master_Deck_AM.md §2A.
-- Keputusan: docs/decisions/2026-12-22-m23-master-deck-lite.md.
--
-- Isi:
--   1. `master_deck` menerima mode `lite` dan skema dokumen
--      `cdps.masterdeck.lite.v1` (pasangannya dikunci: mode lite ⇔ skema lite).
--   2. Tabel `master_deck_gambar` — gambar slot deck (screenshot toko, kartu
--      produk). Append-only: mengganti/menghapus gambar hanya mengubah id yang
--      ditunjuk dokumen; baris dan berkasnya tetap sebagai riwayat.
--   3. Bucket privat `master-deck-gambar`. Tulis/baca hanya lewat server
--      (service role) setelah cek izin domain — sengaja NOL policy storage.objects.
--
-- Hitungan: tabel public 224 → 225. Nol prefix, mesin, atau event baru.
--
-- URUTAN PENERAPAN: SEBELUM kode deck Lite ter-deploy (kebalikan dari
-- 20270101200000_pensiun_brand_deck). Aditif: kode lama tetap jalan di atasnya.
-- ⛔ JANGAN diterapkan ke produksi tanpa persetujuan Yohan.
-- ============================================================================

-- 1. Mode dan skema dokumen -------------------------------------------------
ALTER TABLE master_deck DROP CONSTRAINT ck_master_deck_mode;
ALTER TABLE master_deck ADD CONSTRAINT ck_master_deck_mode
    CHECK (mode IN ('onboarding', 'weekly', 'monthly', 'lite'));

ALTER TABLE master_deck DROP CONSTRAINT ck_master_deck_isi;
ALTER TABLE master_deck ADD CONSTRAINT ck_master_deck_isi
    CHECK (jsonb_typeof(isi) = 'object'
           AND isi ->> 'schema' = CASE WHEN mode = 'lite' THEN 'cdps.masterdeck.lite.v1' ELSE 'cdps.masterdeck.v1' END);

COMMENT ON TABLE master_deck IS
  'M23 §4 — Master Deck AM: satu per (toko, mode, periode). ID MDK-YYYYMM-NNNN lewat ident_next. '
  'isi = dokumen terkini (cdps.masterdeck.v1, atau cdps.masterdeck.lite.v1 untuk mode lite), ditulis domain bersama satu baris master_deck_revisi. Tanpa status.';

-- 2. Gambar -------------------------------------------------------------------
CREATE TABLE master_deck_gambar (
    id             bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    deck_id        varchar(32)   NOT NULL REFERENCES master_deck (id),
    slot           varchar(120)  NOT NULL,
    storage_path   varchar(255)  NOT NULL,
    mime           varchar(16)   NOT NULL,
    ukuran_byte    integer       NOT NULL,
    sha256         char(64)      NOT NULL,
    diunggah_oleh  varchar(64)   NOT NULL REFERENCES employees (employee_id),
    diunggah_pada  timestamptz   NOT NULL DEFAULT now(),

    CONSTRAINT ck_master_deck_gambar_mime    CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
    CONSTRAINT ck_master_deck_gambar_ukuran  CHECK (ukuran_byte BETWEEN 1 AND 3145728),
    CONSTRAINT uq_master_deck_gambar_path    UNIQUE (storage_path)
);
CREATE INDEX idx_master_deck_gambar_deck ON master_deck_gambar (deck_id);
CREATE TRIGGER trg_master_deck_gambar_no_update BEFORE UPDATE ON master_deck_gambar
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_master_deck_gambar_no_delete BEFORE DELETE ON master_deck_gambar
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

COMMENT ON TABLE master_deck_gambar IS
  'M23 §2A.4 — gambar slot Master Deck Lite, append-only. Yang tampil = id yang ditunjuk daun gid di master_deck.isi. '
  'Berkas di bucket privat master-deck-gambar; hanya keluar lewat rute API yang memeriksa izin baca deck.';

REVOKE ALL ON public.master_deck_gambar FROM anon, authenticated;
GRANT SELECT ON public.master_deck_gambar TO authenticated;
ALTER TABLE public.master_deck_gambar ENABLE ROW LEVEL SECURITY;
-- Cermin master_deck_revisi_sel / _lead_tim: arm ditulis eksplisit supaya lengan
-- SPV/divisi terbaca di policy ini sendiri (ledger O48, supabase/tests/rls_checks.sql).
CREATE POLICY master_deck_gambar_sel ON public.master_deck_gambar FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.master_deck d
     WHERE d.id = master_deck_gambar.deck_id
       AND (public.jwt_can_read_all()
            OR (public.jwt_is_spv() AND public.jwt_division() = 'Account')
            OR public.jwt_owns_client_platform_am(d.client_platform_id)
            OR public.jwt_is_sales_pic_client_platform(d.client_platform_id)
            OR (public.jwt_is_spv() AND 'Account' = ANY(public.jwt_spv_divisi_tambahan()))
            OR (public.jwt_is_spv() AND 'Sales' = ANY(public.jwt_divisions()))
            OR public.jwt_is_sales_admin())));
COMMENT ON POLICY master_deck_gambar_sel ON public.master_deck_gambar IS
  'M23 §5 — pembaca deck membaca metadata gambarnya (read-only). Berkasnya tetap lewat rute API.';

CREATE POLICY master_deck_gambar_lead_tim ON public.master_deck_gambar FOR SELECT TO authenticated
  USING (public.jwt_is_lead() AND 'Account' = ANY (public.jwt_divisions()) AND EXISTS (
           SELECT 1 FROM public.master_deck lt_d
            WHERE lt_d.id = master_deck_gambar.deck_id
              AND private.jwt_team_owns_client((lt_d.client_id)::text)));
COMMENT ON POLICY master_deck_gambar_lead_tim ON public.master_deck_gambar IS
  'M23 §5 — Lead Account membaca metadata gambar deck klien anggota timnya, read-only.';

-- 3. Bucket privat --------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('master-deck-gambar', 'master-deck-gambar', false, 3 * 1024 * 1024,
        ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
