-- CDPS — Template pertanyaan Interview per jenis jasa (Master Service List).
--
-- Permintaan Tim Account, disetujui pemilik (Yohan), 2026-11-19:
--   "Pertanyaan interview/intake klien berbeda per jenis jasa. Head of Account /
--    Director bisa menambah, mengubah, mengurutkan, dan menonaktifkan pertanyaan
--    per jenis jasa. Form interview menampilkan pertanyaan layanan klien,
--    dikelompokkan per layanan. Jawaban lama tetap terbaca."
--   Keputusan: docs/decisions/2026-11-19-template-pertanyaan-interview-per-jasa.md
--
-- ---------------------------------------------------------------------------
-- BENTUK
-- ---------------------------------------------------------------------------
--  * Satu baris = satu pertanyaan untuk satu jenis jasa (`master_service_id`).
--    `field_key` adalah kunci jawaban di `interview_answer (section, field_key)`
--    — TIDAK ADA perubahan pada `interview_answer`. Jawaban yang sudah tersimpan
--    tetap di tempatnya; pertanyaan yang dinonaktifkan hanya berhenti DITANYAKAN,
--    jawabannya tetap terbaca (FE menampilkannya sebagai "jawaban tersimpan di
--    luar template").
--  * `field_key` & `section` & `tipe` IMMUTABLE sesudah baris lahir (trigger) —
--    PK jawaban memuat `section`, jadi memindah section berarti menelantarkan
--    jawaban lama. Yang boleh berubah: label, hint, urutan, aktif.
--  * Pertanyaan bawaan memakai kunci katalog yang ada (B1-4, B2-7, …). Pertanyaan
--    tambahan admin memakai kunci `Q-<n>` dari sequence sendiri, unik global,
--    muat di `interview_answer.field_key varchar(16)`.
--  * `terkunci` = 15 field SKOR (cermin SCORED_FIELD_KEYS packages/core +
--    ck_answer_scored_not_blank). Blok C butuh semuanya, jadi baris terkunci
--    TIDAK BOLEH nonaktif (CHECK). Label/hint/urutan tetap boleh diubah.
--
-- ---------------------------------------------------------------------------
-- SEED
-- ---------------------------------------------------------------------------
--  Default = katalog form yang berlaku hari ini (web-internal/src/lib/
--  interview-fields.ts INTERVIEW_FIELDS, 24 pertanyaan), ditanam ke SETIAP
--  jenis jasa yang ada, dan otomatis ke jenis jasa baru (trigger AFTER INSERT
--  pada master_services). Idempoten (ON CONFLICT DO NOTHING).
--
-- ---------------------------------------------------------------------------
-- RLS — pola tabel config (kualifikasi_config / margin_deduksi_config)
-- ---------------------------------------------------------------------------
--  REVOKE anon + authenticated, ENABLE RLS, NOL policy (default-deny). Dibaca
--  dan ditulis hanya lewat route handler (service-role) sesudah gerbang TS
--  `interview-template.ts` (Head of Account / Director menulis; Account + OD
--  membaca). Tidak menambah baris ke ledger O48 (rls_checks.sql §42).
--
-- File ini HANYA berkas migrasi — tidak diterapkan ke produksi oleh PR ini.

-- ===========================================================================
-- 1. Tabel
-- ===========================================================================
CREATE SEQUENCE interview_pertanyaan_kustom_seq START 1;

CREATE TABLE interview_pertanyaan_template (
    id                 bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    master_service_id  varchar(32)  NOT NULL REFERENCES master_services (id) ON DELETE CASCADE,
    section            varchar(8)   NOT NULL,
    field_key          varchar(16)  NOT NULL,
    label              varchar(500) NOT NULL,
    tipe               varchar(8)   NOT NULL,
    hint               text         NULL,
    urutan             integer      NOT NULL,
    aktif              boolean      NOT NULL DEFAULT true,
    terkunci           boolean      NOT NULL DEFAULT false,
    created_at         timestamptz  NOT NULL DEFAULT now(),
    created_by         varchar(64)  NOT NULL,
    updated_at         timestamptz  NOT NULL DEFAULT now(),
    updated_by         varchar(64)  NOT NULL,

    CONSTRAINT uq_itv_tpl_service_key UNIQUE (master_service_id, field_key),
    CONSTRAINT ck_itv_tpl_section CHECK (section IN
        ('B0','B1','B2','B3','B4','B5','B6','B7','B8','B9','B10','B11')),
    CONSTRAINT ck_itv_tpl_tipe CHECK (tipe IN ('enum','money','persen','angka','teks')),
    CONSTRAINT ck_itv_tpl_field_key CHECK (field_key ~ '^(B([0-9]|1[01])-[0-9]+[a-z]?|Q-[0-9]+)$'),
    CONSTRAINT ck_itv_tpl_label CHECK (length(btrim(label)) > 0),
    -- Pertanyaan kustom (Q-n) tidak boleh enum: opsi enum adalah kode kanonik
    -- yang hanya dikenal katalog/scorer, bukan data bebas.
    CONSTRAINT ck_itv_tpl_kustom_tipe CHECK (field_key NOT LIKE 'Q-%' OR tipe <> 'enum'),
    -- Field skor tidak pernah nonaktif — Blok C butuh semuanya.
    CONSTRAINT ck_itv_tpl_terkunci_aktif CHECK (NOT terkunci OR aktif),
    CONSTRAINT ck_itv_tpl_urutan CHECK (urutan >= 0)
);

CREATE INDEX idx_itv_tpl_service ON interview_pertanyaan_template (master_service_id, urutan);

COMMENT ON TABLE interview_pertanyaan_template IS
  'Template pertanyaan Interview per jenis jasa (master_service_id). field_key = kunci '
  'interview_answer; section/field_key/tipe immutable. terkunci = field skor Blok C '
  '(tidak bisa nonaktif). Tulis hanya lewat domain interview-template (Head of '
  'Account / Director), RLS default-deny.';

-- ===========================================================================
-- 2. Immutability kolom identitas (field_key/section/tipe/master_service_id/
--    terkunci) + larangan DELETE — riwayat pertanyaan tetap utuh supaya jawaban
--    lama selalu punya label. Menonaktifkan = UPDATE aktif=false. Pengecualian
--    tunggal: cascade dari penghapusan jenis jasa (lihat badan fungsi).
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.itv_tpl_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS
$$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Satu-satunya jalur hapus: jenis jasanya sendiri dihapus (msl.deleteService,
    -- hanya untuk jasa tanpa referensi — berarti belum pernah ada interview
    -- yang bisa menjawab template ini). Cascade FK berjalan SESUDAH baris
    -- induk hilang, jadi induk yang masih ada = DELETE langsung → ditolak.
    IF EXISTS (SELECT 1 FROM public.master_services m WHERE m.id = OLD.master_service_id) THEN
      RAISE EXCEPTION '[pertanyaan template tidak dapat dihapus, nonaktifkan saja]';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.master_service_id IS DISTINCT FROM OLD.master_service_id
     OR NEW.field_key IS DISTINCT FROM OLD.field_key
     OR NEW.section   IS DISTINCT FROM OLD.section
     OR NEW.tipe      IS DISTINCT FROM OLD.tipe
     OR NEW.terkunci  IS DISTINCT FROM OLD.terkunci THEN
    RAISE EXCEPTION '[kunci, bagian, dan tipe pertanyaan tidak dapat diubah]';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER itv_tpl_guard_upd BEFORE UPDATE ON interview_pertanyaan_template
FOR EACH ROW EXECUTE FUNCTION public.itv_tpl_guard();
CREATE TRIGGER itv_tpl_guard_del BEFORE DELETE ON interview_pertanyaan_template
FOR EACH ROW EXECUTE FUNCTION public.itv_tpl_guard();

-- ===========================================================================
-- 3. Seed default — cermin INTERVIEW_FIELDS (web-internal/src/lib/
--    interview-fields.ts) pada 2026-11-19, urutan katalog dipertahankan.
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.itv_tpl_seed_default(p_master_service_id varchar)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  INSERT INTO public.interview_pertanyaan_template
      (master_service_id, section, field_key, label, tipe, hint, urutan, terkunci, created_by, updated_by)
  SELECT p_master_service_id, d.section, d.field_key, d.label, d.tipe, d.hint, d.urutan, d.terkunci, 'SYSTEM', 'SYSTEM'
    FROM (VALUES
      ('B1','B1-4',  'Model bisnis / sumber stok', 'enum', NULL, 10, true),
      ('B1','B1-5',  'Omzet 3 bulan terakhir', 'money', NULL, 20, true),
      ('B2','B2-7',  'Margin bersih (%)', 'persen', 'Pilih "diturunkan dari margin kotor" untuk menghitung dari B2-8 saat margin bersih belum tersedia.', 30, true),
      ('B2','B2-7a', 'Komisi platform (%)', 'persen', 'Dipakai saat margin bersih diturunkan dari margin kotor. Kosong = pakai default config.', 40, false),
      ('B2','B2-7b', 'Ongkir ditanggung (%)', 'persen', 'Dipakai saat margin bersih diturunkan dari margin kotor. Kosong = pakai default config.', 50, false),
      ('B2','B2-8',  'Margin kotor (%)', 'persen', NULL, 60, true),
      ('B2','B2-9',  'AOV (nilai order rata-rata)', 'money', NULL, 70, true),
      ('B2','B2-3',  'Jumlah SKU siap jual', 'angka', NULL, 80, true),
      ('B2','B2-10', 'Pembeda produk', 'enum', NULL, 90, true),
      ('B2','B2-11', 'Siklus beli ulang', 'enum', NULL, 100, true),
      ('B2','B2-13', 'Kesanggupan lonjakan 3x / 30 hari', 'enum', NULL, 110, true),
      ('B3','B3-3',  'Ruang harga', 'enum', NULL, 120, true),
      ('B4','B4-9',  'Penanganan chat', 'enum', NULL, 130, true),
      ('B6','B6-3',  'Target omzet 3 bulan', 'money', NULL, 140, true),
      ('B6','B6-5',  'Daya tahan budget iklan', 'enum', NULL, 150, true),
      ('B7','B7-3',  'Kesiapan akses (toko, iklan, dashboard)', 'enum', NULL, 160, true),
      ('B7','B7-6',  'Kecepatan approval', 'enum', NULL, 170, true),
      ('B7','B7-9',  'Prasyarat dari klien (mis. data, aset, akses)', 'teks', NULL, 180, false),
      ('B1','B1-8',  'Titik kirim / origin pengiriman (kota gudang) — A-8', 'teks', 'Dasar hitung ongkir & subsidi platform. Ditarik ke Strategi Section A.', 190, false),
      ('B1','B1-9',  'Riwayat agensi sebelumnya — apa yang gagal & kenapa (A-10)', 'teks', 'Hard-internal — tidak pernah dibagikan ke klien.', 200, false),
      ('B2','B2-1',  'Nama brand (A-1)', 'teks', 'Kategori otomatis dari data klien (sales) — cukup isi nama brand di sini.', 210, false),
      ('B3','B3-1',  'USP produk — alasan orang beli, bukan kompetitor (A-5)', 'teks', 'Tulis minimal 3 alasan (satu per baris).', 220, false),
      ('B7','B7-1',  'Aset dari klien — foto, video, sampel, katalog, budget iklan, host live (A-14)', 'teks', NULL, 230, false),
      ('B7','B7-5',  'Decision maker — nama, jabatan PIC, siapa yang berhak approve, jalur eskalasi (A-12)', 'teks', NULL, 240, false)
    ) AS d(section, field_key, label, tipe, hint, urutan, terkunci)
  ON CONFLICT (master_service_id, field_key) DO NOTHING;
$$;

REVOKE ALL ON FUNCTION public.itv_tpl_seed_default(varchar) FROM PUBLIC, anon, authenticated;

-- Jenis jasa yang sudah ada.
SELECT public.itv_tpl_seed_default(id) FROM master_services;

-- Jenis jasa baru lahir dengan template default.
CREATE OR REPLACE FUNCTION public.itv_tpl_seed_on_master_service() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS
$$
BEGIN
  PERFORM public.itv_tpl_seed_default(NEW.id);
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.itv_tpl_seed_on_master_service() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER master_services_seed_itv_tpl AFTER INSERT ON master_services
FOR EACH ROW EXECUTE FUNCTION public.itv_tpl_seed_on_master_service();

-- ===========================================================================
-- 4. RLS — default-deny (pola kualifikasi_config).
-- ===========================================================================
REVOKE ALL ON public.interview_pertanyaan_template FROM anon;
REVOKE ALL ON public.interview_pertanyaan_template FROM authenticated;
ALTER TABLE public.interview_pertanyaan_template ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SEQUENCE public.interview_pertanyaan_kustom_seq FROM anon, authenticated;
