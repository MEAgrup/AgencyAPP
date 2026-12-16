-- ============================================================================
-- DRAFT KONTRAK (SPK) OTOMATIS — Data Kontrak → draft SPK dari template standar
-- Project Legal Council (docs/legal/templates/).
--
-- Permintaan Yohan (Direksi) 2026-12-15: "setelah team isi semua data klien dan
-- akan masuk pembayaran, otomatis buatkan draft kontrak berdasarkan data semua
-- klien dengan template standar dari project legal council."
-- Keputusan: docs/decisions/2026-12-15-draft-kontrak-otomatis.md
--
-- 1. `kontrak_data` — Lembar Data per attempt (diisi pra-closing; client_id
--    diisi saat closing). NIK/NPWP/NIB = data sensitif: RLS ketat, tidak pernah
--    ke portal, tidak di-log mentah di audit (domain menyamarkan).
-- 2. Paket kontrak (follow-up 3, keputusan Yohan 16 Des 2026 — MENGGANTIKAN
--    `kontrak_varian_map` dan peta follow-up 1/2): `kontrak_paket` (master paket
--    per keluarga template 2A…2T / 40-MEAGO, modul A/B/C, durasi, status),
--    `kontrak_paket_isian` (definisi kolom isian per paket: tipe, default,
--    arah pelindung), `kontrak_paket_peta_jasa` (nama jasa master service CDPS
--    → kode_paket; lebih dari satu baris per nama = dropdown pilihan paket),
--    `kontrak_paket_pilihan` (pilihan manual tim untuk jasa yang namanya tidak
--    cocok / berpilihan, atau jalur MSA+SOW). Isinya di migrasi seed terpisah
--    20270101110100_kontrak_paket_seed.sql (data master, bukan data klien).
-- 3. `kontrak_draft` (KTR-, mesin #42 `kontrak_draft`) — satu draft aktif per
--    (attempt, varian = kode template); kode_paket + isian_paket (qty manual per
--    kontrak, prefill dari default paket); [Draft] → [Direview] → [Final]; [Direview] → [Draft];
--    [Draft]/[Direview] → [Dibatalkan]. Status HANYA lewat sm_transition.
-- 4. `kontrak_draft_versi` — APPEND-ONLY (forbid_mutation): path docx di bucket
--    privat `kontrak-draft`, snapshot isian, daftar kurung siku tersisa, sha
--    template yang dipakai.
-- 5. `kontrak_penyimpangan` — baris bagian F (HIJAU/KUNING; MERAH ditolak
--    CHECK); jenis `isian_paket` = KUNING otomatis dari validasi isian paket. KUNING memblokir [Final] sampai Director menyetujui (domain).
-- 6. Penomoran SPK `{urut}/JS/ADM-MEA/SPK/{romawi}/{tahun}` — urut dialokasikan
--    atomik saat transisi ke [Final] lewat `kontrak_nomor_spk_berikut`
--    (id_sequences, kunci 'SPK-NOMOR', periode KONSTAN 'GLOBAL': satu urutan
--    tanpa reset tahunan/bulanan — keputusan pemilik 15 Des 2026 "tidak ada
--    reset, jalan terus"; bulan/tahun di nomor = tanggal Final WIB).
--
-- 7. `kontrak_pengaturan` — konfigurasi kecil (kunci → nilai). Satu kunci:
--    `sales_head_employee_id` = Sales Head yang boleh memfinalkan draft
--    (keputusan pemilik 15 Des 2026 20:01 WIB: "Sales head memang Cena");
--    Director juga boleh memfinalkan (keputusan pemilik 16 Des 2026).
--    Sales Head dikenali lewat employee id ini — BUKAN level/role/klaim JWT —
--    jadi tetap benar sebelum maupun sesudah PR #615 (Lead tim / SPV divisi).
--    Migrasi TIDAK mengisi nilainya; skrip terpisah
--    supabase/scripts/2026-12-15_set_sales_head.sql.
--
-- Gate: +9 tabel (213→222, sesudah spv_divisi_tambahan #623), +1 prefix KTR (50→51), +1 mesin #42 (41→42),
--       +4 event katalog v33 m0.kontrak.* (110→114; v32 dipakai m12.task.pic_ditugaskan #622).
--
-- ⚠️ BELUM diterapkan ke produksi. Jangan `psql -f` — lewat apply_migration.
-- ============================================================================

-- 1. Registry prefix — house rule #1.
INSERT INTO entity_prefix (prefix, entity_name, module) VALUES
    ('KTR', 'Draft Kontrak (SPK) otomatis — satu per attempt per varian', 'M0 (Kontrak)');

-- 2. Mesin #42 `kontrak_draft`.
INSERT INTO sm_machines (name, initial_state, auto_computed, flags) VALUES
    ('kontrak_draft', '[Draft]', false, '{}');
INSERT INTO sm_terminal_states (machine, state) VALUES
    ('kontrak_draft', '[Final]'),
    ('kontrak_draft', '[Dibatalkan]');
-- [Direview] → [Final]: Sales Head yang dikonfigurasi (`kontrak_pengaturan`) atau Director
-- — gerbangnya di domain (`kontrak.canFinalkan`), bukan di edge: sm_transition
-- hanya mengenal divisi/level/Director, sedangkan Sales Head dikenali lewat
-- employee id. Karena itu SEMUA edge di sini tanpa gerbang peran; transisi
-- hanya ditulis domain lewat koneksi privileged setelah cek peran.
INSERT INTO sm_edges (machine, from_state, to_state, require_lead, require_division) VALUES
    ('kontrak_draft', '[Draft]',    '[Direview]',   false, NULL),
    ('kontrak_draft', '[Direview]', '[Draft]',      false, NULL),
    ('kontrak_draft', '[Direview]', '[Final]',      false, NULL),
    ('kontrak_draft', '[Draft]',    '[Dibatalkan]', false, NULL),
    ('kontrak_draft', '[Direview]', '[Dibatalkan]', false, NULL);

-- 3. Tabel.
CREATE TABLE kontrak_data (
    attempt_id                  varchar(32)   NOT NULL PRIMARY KEY,
    client_id                   varchar(32)   NULL,
    nama_klien_legal            varchar(255)  NULL,
    bentuk_usaha                varchar(16)   NULL,
    nama_usaha                  varchar(255)  NULL,
    alamat                      varchar(500)  NULL,
    nib                         varchar(32)   NULL,
    npwp                        varchar(32)   NULL,
    nik                         varchar(32)   NULL,
    wakil_nama                  varchar(255)  NULL,
    wakil_jabatan               varchar(255)  NULL,
    kanal_email                 varchar(255)  NULL,
    kanal_whatsapp              varchar(32)   NULL,
    narahubung_nama             varchar(255)  NULL,
    narahubung_jabatan          varchar(255)  NULL,
    skema_bayar                 varchar(8)    NULL,
    -- [{"nominal": "10800000.00" | null, "persen": "60" | null, "jatuh_tempo": "YYYY-MM-DD" | null}]
    termin                      jsonb         NOT NULL DEFAULT '[]'::jsonb,
    skema_komisi                varchar(16)   NULL,
    komisi_persen               numeric(5,2)  NULL,
    baseline_nominal            numeric(15,2) NULL,
    baseline_periode            varchar(64)   NULL,
    tanpa_binding               boolean       NOT NULL DEFAULT false,
    durasi_paket_hari           smallint      NULL,
    talangan_persen             numeric(5,2)  NULL,
    penanda_tangan_direksi      boolean       NOT NULL DEFAULT true,
    penanda_tangan_mea_nama     varchar(255)  NOT NULL DEFAULT 'Yohan Agustian',
    penanda_tangan_mea_jabatan  varchar(255)  NOT NULL DEFAULT 'Direktur Utama',
    surat_kuasa_nomor           varchar(64)   NULL,
    surat_kuasa_tanggal         date          NULL,
    tanggal_ttd                 date          NULL,
    created_by                  varchar(64)   NOT NULL,
    created_at                  timestamptz   NOT NULL DEFAULT now(),
    updated_by                  varchar(64)   NOT NULL,
    updated_at                  timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT fk_kd_attempt FOREIGN KEY (attempt_id) REFERENCES prospect_attempts (id),
    CONSTRAINT fk_kd_client  FOREIGN KEY (client_id)  REFERENCES clients (id),
    CONSTRAINT ck_kd_bentuk  CHECK (bentuk_usaha IS NULL OR bentuk_usaha IN ('PT', 'CV', 'perorangan')),
    -- NIK hanya untuk Klien perorangan (PT/CV → "tidak berlaku").
    CONSTRAINT ck_kd_nik     CHECK (nik IS NULL OR bentuk_usaha = 'perorangan'),
    CONSTRAINT ck_kd_bayar   CHECK (skema_bayar IS NULL OR skema_bayar IN ('lunas', 'termin')),
    CONSTRAINT ck_kd_termin  CHECK (jsonb_typeof(termin) = 'array'),
    CONSTRAINT ck_kd_komisi  CHECK (skema_komisi IS NULL OR skema_komisi IN ('skema1', 'skema2', 'tanpa_komisi')),
    CONSTRAINT ck_kd_persen  CHECK (komisi_persen IS NULL OR (komisi_persen > 0 AND komisi_persen <= 100)),
    CONSTRAINT ck_kd_baseline CHECK (baseline_nominal IS NULL OR baseline_nominal > 0),
    CONSTRAINT ck_kd_paket   CHECK (durasi_paket_hari IS NULL OR durasi_paket_hari IN (30, 45, 60)),
    CONSTRAINT ck_kd_talangan CHECK (talangan_persen IS NULL OR (talangan_persen > 0 AND talangan_persen <= 100))
);
CREATE INDEX idx_kd_client ON kontrak_data (client_id);
COMMENT ON TABLE kontrak_data IS
  'Draft Kontrak Otomatis (2026-12-15): Lembar Data Komersial per attempt. NIK/NPWP/NIB sensitif — '
  'tidak pernah ke portal klien, audit menyamarkan nilainya.';

CREATE TABLE kontrak_paket (
    kode_paket           varchar(64)  NOT NULL PRIMARY KEY,           -- mis. 2F-PREMIUM
    kode_template        varchar(16)  NOT NULL,
    nama_paket           varchar(200) NOT NULL,
    modul_a              varchar(8)   NOT NULL,
    modul_b              varchar(8)   NOT NULL,
    modul_c              varchar(8)   NOT NULL,
    durasi_default_hari  integer      NULL,
    status               varchar(32)  NOT NULL,
    aktif                boolean      NOT NULL DEFAULT true,
    urutan               integer      NOT NULL DEFAULT 0,
    created_at           timestamptz  NOT NULL DEFAULT now(),
    updated_at           timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_kpk_kode CHECK (kode_paket ~ '^[0-9A-Z][0-9A-Z+-]*$'),
    CONSTRAINT ck_kpk_template CHECK (kode_template IN ('2A', '2B', '2C', '2D', '2E', '2F', '2G', '2H', '2I', '2J', '2K', '2L', '2M', '2N', '2O', '2P', '2Q', '2R', '2S', '2T', '40-MEAGO')),
    CONSTRAINT ck_kpk_modul CHECK (modul_a IN ('ya', 'tidak', 'opsional') AND modul_b IN ('ya', 'tidak', 'opsional')
                                   AND modul_c IN ('ya', 'tidak', 'opsional')),
    CONSTRAINT ck_kpk_durasi CHECK (durasi_default_hari IS NULL OR durasi_default_hari > 0),
    CONSTRAINT ck_kpk_status CHECK (status IN ('siap', 'default_perlu_konfirmasi', 'bukan_kontrak_agency')),
    -- Paket kontrak Agency selalu punya durasi; MEAGO (bukan Agency) tidak.
    CONSTRAINT ck_kpk_agency CHECK (status = 'bukan_kontrak_agency' OR durasi_default_hari IS NOT NULL)
);
COMMENT ON TABLE kontrak_paket IS
  'Follow-up 3 (16 Des 2026): master paket kontrak per keluarga template (05-PETA-JASA-KE-SPK v2.2). '
  'Satu SPK per keluarga jasa dengan pilihan paket. 2E dibekukan & 2C tidak dijual ke klien baru (tidak punya paket).';

CREATE TABLE kontrak_paket_isian (
    kode_paket      varchar(64)  NOT NULL,
    key             varchar(64)  NOT NULL,
    urutan          integer      NOT NULL,
    label           varchar(200) NOT NULL,
    tipe            varchar(16)  NOT NULL,
    nilai_default   varchar(500) NULL,                                -- NULL = "tanpa standar", wajib diisi manual
    opsi            text[]       NULL,                                -- pilihan dropdown (tipe pilihan)
    arah_pelindung  varchar(16)  NOT NULL DEFAULT 'tidak_ada',
    satuan          varchar(200) NULL,
    petunjuk        varchar(500) NULL,
    wajib_jika      varchar(200) NULL,                                -- "kunci=nilai"
    lembar_data     varchar(32)  NULL,                                -- baris Lembar Data C yang ikut diisi
    PRIMARY KEY (kode_paket, key),
    CONSTRAINT fk_kpi_paket FOREIGN KEY (kode_paket) REFERENCES kontrak_paket (kode_paket) ON DELETE CASCADE,
    CONSTRAINT ck_kpi_key CHECK (key ~ '^[a-z][a-z0-9_]*$'),
    CONSTRAINT ck_kpi_tipe CHECK (tipe IN ('angka', 'teks', 'pilihan', 'uang_idr', 'uang_usd', 'persen', 'ya_tidak')),
    -- naik_kuning: memperbesar angka melonggarkan pelindung MEA (batas Free Ads).
    CONSTRAINT ck_kpi_arah CHECK (arah_pelindung IN ('naik_bebas', 'turun_kuning', 'naik_kuning', 'tidak_ada')),
    CONSTRAINT ck_kpi_lembar CHECK (lembar_data IS NULL OR lembar_data IN ('jangka_waktu', 'anggaran_iklan_minimum'))
);

CREATE TABLE kontrak_paket_peta_jasa (
    nama_jasa_norm  varchar(200) NOT NULL,                            -- nama jasa, spasi dirapikan (trim + spasi tunggal)
    kode_paket      varchar(64)  NOT NULL,
    nama_jasa       varchar(200) NOT NULL,
    PRIMARY KEY (nama_jasa_norm, kode_paket),
    CONSTRAINT fk_kpj_paket FOREIGN KEY (kode_paket) REFERENCES kontrak_paket (kode_paket) ON DELETE CASCADE,
    CONSTRAINT ck_kpj_norm CHECK (nama_jasa_norm = btrim(regexp_replace(nama_jasa_norm, '\s+', ' ', 'g')) AND nama_jasa_norm <> '')
);
COMMENT ON TABLE kontrak_paket_peta_jasa IS
  'Nama jasa master service CDPS (persis, setelah spasi dirapikan) → kode_paket. Satu nama dengan beberapa '
  'kode = dropdown pilihan paket (Ads Pro, KOL). Nama yang tidak cocok ⇒ tim memilih paket manual / MSA+SOW.';

CREATE TABLE kontrak_paket_pilihan (
    attempt_id         varchar(32)  NOT NULL,
    master_service_id  varchar(32)  NOT NULL,
    kode_paket         varchar(64)  NULL,
    msa_sow            boolean      NOT NULL DEFAULT false,
    dipilih_oleh       varchar(64)  NOT NULL,
    dipilih_pada       timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (attempt_id, master_service_id),
    CONSTRAINT fk_kpp_attempt FOREIGN KEY (attempt_id) REFERENCES prospect_attempts (id),
    CONSTRAINT fk_kpp_ms FOREIGN KEY (master_service_id) REFERENCES master_services (id),
    CONSTRAINT fk_kpp_paket FOREIGN KEY (kode_paket) REFERENCES kontrak_paket (kode_paket),
    -- Tepat satu: paket ATAU jalur MSA+SOW (KUNING, dibuat manual).
    CONSTRAINT ck_kpp_satu CHECK ((kode_paket IS NOT NULL) <> msa_sow)
);
COMMENT ON TABLE kontrak_paket_pilihan IS
  'Pilihan paket manual per layanan attempt (jasa tanpa peta / berpilihan) atau jalur MSA+SOW (KUNING). Audit di audit_log.';

CREATE TABLE kontrak_draft (
    id                 varchar(32)   NOT NULL PRIMARY KEY,           -- KTR-YYYYMM-NNNN
    attempt_id         varchar(32)   NOT NULL,
    client_id          varchar(32)   NULL,                           -- diisi saat closing
    varian             varchar(2)    NOT NULL,                       -- kode template 2A…2T
    kode_paket         varchar(64)   NULL,                           -- NULL = belum dipilih (atau draft lama 2C/2E)
    isian_paket        jsonb         NOT NULL DEFAULT '{}'::jsonb,   -- {key: nilai} tervalidasi domain
    -- baris layanan yang dicakup: [{"master_service_id","nama","platform","harga"}]
    cakupan            jsonb         NOT NULL DEFAULT '[]'::jsonb,
    status             varchar(16)   NOT NULL DEFAULT '[Draft]',
    nomor_spk          varchar(64)   NULL,
    nomor_urut         integer       NULL,
    nomor_periode      char(6)       NULL,
    versi_aktif        integer       NOT NULL DEFAULT 0,
    flag_kuning        boolean       NOT NULL DEFAULT false,
    nilai_biaya_jasa   numeric(15,2) NULL,
    sumber             varchar(16)   NOT NULL DEFAULT 'pra_closing',
    gagal_pesan        varchar(500)  NULL,                           -- kegagalan generator terakhir (tombol Coba Lagi)
    gagal_pada         timestamptz   NULL,
    final_oleh         varchar(64)   NULL,
    final_pada         timestamptz   NULL,
    created_by         varchar(64)   NOT NULL,
    created_at         timestamptz   NOT NULL DEFAULT now(),
    updated_at         timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT fk_ktr_attempt FOREIGN KEY (attempt_id) REFERENCES prospect_attempts (id),
    CONSTRAINT fk_ktr_client  FOREIGN KEY (client_id)  REFERENCES clients (id),
    CONSTRAINT fk_ktr_paket   FOREIGN KEY (kode_paket) REFERENCES kontrak_paket (kode_paket),
    CONSTRAINT ck_ktr_varian  CHECK (varian IN ('2A', '2B', '2C', '2D', '2E', '2F', '2G', '2H', '2I', '2J', '2K', '2L', '2M', '2N', '2O', '2P', '2Q', '2R', '2S', '2T')),
    CONSTRAINT ck_ktr_isian   CHECK (jsonb_typeof(isian_paket) = 'object'),
    CONSTRAINT ck_ktr_status  CHECK (status IN ('[Draft]', '[Direview]', '[Final]', '[Dibatalkan]')),
    CONSTRAINT ck_ktr_cakupan CHECK (jsonb_typeof(cakupan) = 'array'),
    CONSTRAINT ck_ktr_sumber  CHECK (sumber IN ('pra_closing', 'cadangan_closing')),
    -- [Final] ⇒ nomor SPK sudah dialokasikan.
    CONSTRAINT ck_ktr_final   CHECK (status <> '[Final]' OR (nomor_spk IS NOT NULL AND final_oleh IS NOT NULL)),
    CONSTRAINT uq_ktr_nomor   UNIQUE (nomor_spk),
    CONSTRAINT uq_ktr_urut    UNIQUE (nomor_periode, nomor_urut)
);
-- Idempotensi pemicu: satu draft aktif per (attempt, varian). Generator memakai
-- INSERT … ON CONFLICT DO NOTHING terhadap indeks ini.
CREATE UNIQUE INDEX uq_ktr_aktif_per_varian ON kontrak_draft (attempt_id, varian) WHERE status <> '[Dibatalkan]';
CREATE INDEX idx_ktr_client ON kontrak_draft (client_id);
CREATE INDEX idx_ktr_status ON kontrak_draft (status, updated_at);

CREATE TABLE kontrak_draft_versi (
    id            bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kontrak_id    varchar(32)   NOT NULL,
    no_versi      integer       NOT NULL,
    path_docx     varchar(500)  NOT NULL,
    ukuran_bytes  integer       NOT NULL,
    sha256_docx   char(64)      NOT NULL,
    snapshot      jsonb         NOT NULL,
    field_kosong  jsonb         NOT NULL DEFAULT '[]'::jsonb,
    ringkasan     jsonb         NOT NULL DEFAULT '{}'::jsonb,
    -- [{"file": "20-spk-2b-….md", "sha256": "…"}] — template persis yang dipakai.
    template      jsonb         NOT NULL,
    final         boolean       NOT NULL DEFAULT false,
    alasan        varchar(16)   NOT NULL,
    dibuat_oleh   varchar(64)   NOT NULL,
    dibuat_pada   timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT fk_ktrv_ktr FOREIGN KEY (kontrak_id) REFERENCES kontrak_draft (id),
    CONSTRAINT uq_ktrv_no UNIQUE (kontrak_id, no_versi),
    CONSTRAINT ck_ktrv_alasan CHECK (alasan IN ('otomatis', 'buat_ulang', 'final')),
    CONSTRAINT ck_ktrv_no CHECK (no_versi >= 1)
);
CREATE TRIGGER trg_kontrak_draft_versi_no_update BEFORE UPDATE ON kontrak_draft_versi
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_kontrak_draft_versi_no_delete BEFORE DELETE ON kontrak_draft_versi
    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TABLE kontrak_penyimpangan (
    id              bigint         GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kontrak_id      varchar(32)    NOT NULL,
    jenis           varchar(16)    NOT NULL DEFAULT 'manual',
    kategori        varchar(8)     NOT NULL,
    teks            varchar(2000)  NOT NULL,
    dibuat_oleh     varchar(64)    NOT NULL,
    dibuat_pada     timestamptz    NOT NULL DEFAULT now(),
    disetujui_oleh  varchar(64)    NULL,
    disetujui_pada  timestamptz    NULL,
    dicabut_oleh    varchar(64)    NULL,
    dicabut_pada    timestamptz    NULL,
    CONSTRAINT fk_kp_ktr FOREIGN KEY (kontrak_id) REFERENCES kontrak_draft (id),
    -- MERAH tidak pernah masuk draft (03 §6) — kategori hanya HIJAU/KUNING.
    CONSTRAINT ck_kp_kategori CHECK (kategori IN ('HIJAU', 'KUNING')),
    CONSTRAINT ck_kp_jenis CHECK (jenis IN ('manual', 'tanpa_binding', 'isian_paket')),
    CONSTRAINT ck_kp_teks CHECK (btrim(teks) <> ''),
    -- Hanya KUNING yang butuh persetujuan Director.
    CONSTRAINT ck_kp_setuju CHECK (kategori = 'KUNING' OR disetujui_oleh IS NULL)
);
CREATE INDEX idx_kp_ktr ON kontrak_penyimpangan (kontrak_id);
-- Satu baris "tanpa binding" aktif per draft.
CREATE UNIQUE INDEX uq_kp_tanpa_binding ON kontrak_penyimpangan (kontrak_id)
    WHERE jenis = 'tanpa_binding' AND dicabut_oleh IS NULL;

-- 4. Penomoran SPK — atomik, gap-free, rollback-safe (pola `ident_next`):
--    upsert id_sequences mengunci baris (prefix, periode) sampai commit.
--    Dipanggil SEKALI, dalam transaksi yang sama dengan transisi ke [Final].
CREATE OR REPLACE FUNCTION kontrak_nomor_spk_berikut(p_periode char(6))
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
    v_n integer;
BEGIN
    INSERT INTO id_sequences (prefix, period, next_n, created_by)
    VALUES ('SPK-NOMOR', p_periode, 1, 'SYSTEM')
    ON CONFLICT (prefix, period)
    DO UPDATE SET next_n = id_sequences.next_n + 1
    RETURNING next_n INTO v_n;
    RETURN v_n;
END;
$$;
REVOKE EXECUTE ON FUNCTION kontrak_nomor_spk_berikut(char) FROM public, anon, authenticated;
COMMENT ON FUNCTION kontrak_nomor_spk_berikut(char) IS
  'Nomor urut SPK berikutnya. Satu urutan tanpa reset: domain selalu memanggil dengan kunci konstan "GLOBAL". Nomor awal (lanjutan nomor manual) disetel '
  'skrip terpisah, bukan migrasi. Hanya koneksi server (domain kontrak.finalkan).';

-- 5. Bucket privat `kontrak-draft` (skema storage sudah distub 20261013010000
--    untuk rebuild lokal). Tulis/baca HANYA lewat server (service_role) +
--    signed URL berumur pendek setelah cek izin domain — sengaja NOL policy
--    storage.objects untuk authenticated.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kontrak-draft', 'kontrak-draft', false, 10 * 1024 * 1024,
        ARRAY['application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
ON CONFLICT (id) DO NOTHING;

-- 5b. Konfigurasi Draft Kontrak (lihat butir 7 di kepala berkas).
CREATE TABLE kontrak_pengaturan (
    kunci       varchar(64)  NOT NULL PRIMARY KEY,
    nilai       varchar(64)  NOT NULL,
    created_by  varchar(64)  NOT NULL,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    updated_by  varchar(64)  NOT NULL,
    updated_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_kpg_kunci CHECK (kunci IN ('sales_head_employee_id'))
);
COMMENT ON TABLE kontrak_pengaturan IS
  'Draft Kontrak Otomatis: konfigurasi. sales_head_employee_id = satu-satunya pemfinal draft SPK '
  '(keputusan pemilik 2026-12-15). Diisi lewat skrip terpisah, bukan migrasi. Tanpa policy: '
  'dibaca domain (privileged) dan helper private.jwt_is_sales_head_kontrak saja.';
REVOKE ALL ON public.kontrak_pengaturan FROM anon;
REVOKE ALL ON public.kontrak_pengaturan FROM authenticated;
ALTER TABLE public.kontrak_pengaturan ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.jwt_is_sales_head_kontrak() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (SELECT 1 FROM public.kontrak_pengaturan k
                   JOIN public.employees e ON e.employee_id = k.nilai
                  WHERE k.kunci = 'sales_head_employee_id'
                    AND k.nilai = public.jwt_employee_id()
                    AND e.status_aktif)
$$;
REVOKE EXECUTE ON FUNCTION private.jwt_is_sales_head_kontrak() FROM public, anon;
GRANT  EXECUTE ON FUNCTION private.jwt_is_sales_head_kontrak() TO authenticated;
COMMENT ON FUNCTION private.jwt_is_sales_head_kontrak() IS
  'Draft Kontrak Otomatis: pemanggil = Sales Head yang dikonfigurasi (kontrak_pengaturan) dan aktif. '
  'Menggantikan arm (jwt_is_lead() AND jwt_division()=''Sales'') — Lead Sales lain tidak membaca semua kontrak.';

-- 6. RLS. Tulis hanya lewat domain (koneksi privileged): authenticated SELECT saja.
--    Predikat baca (cermin `kontrak.canReadKontrak` di TS):
--      OD/Director (read-all) · Finance (baca) · Sales Head (dikonfigurasi) · sales_admin ·
--      SPV divisi Sales (semua kontrak Sales, keputusan #615) · Lead (kontrak milik
--      anggota timnya — policy `*_lead_tim`, pola #615) · pemilik/pembuat attempt ·
--      Sales PIC / anggota alokasi klien (pasca-closing).
--    Draft [Final] juga terbaca AM klien. Portal klien: TIDAK ADA arm.
-- Klien hasil closing attempt (clients.winning_attempt_id) — dipakai tabel yang
-- hanya menyimpan attempt_id (kontrak_paket_pilihan).
CREATE OR REPLACE FUNCTION private.kontrak_client_attempt(p_attempt_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT c.id::text FROM public.clients c WHERE c.winning_attempt_id = p_attempt_id LIMIT 1 $$;
REVOKE EXECUTE ON FUNCTION private.kontrak_client_attempt(text) FROM public, anon;
GRANT  EXECUTE ON FUNCTION private.kontrak_client_attempt(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.jwt_kontrak_pihak_sales(p_attempt_id text, p_client_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (SELECT 1 FROM public.prospect_attempts pa
                  WHERE pa.id = p_attempt_id
                    AND public.jwt_employee_id() IN (pa.owner_employee_id, pa.created_by))
      OR EXISTS (SELECT 1 FROM public.clients c
                  WHERE c.id = coalesce(p_client_id, private.kontrak_client_attempt(p_attempt_id))
                    AND (c.sales_pic_id = public.jwt_employee_id()
                         OR EXISTS (SELECT 1 FROM public.client_sales_allocations a
                                     WHERE a.client_id = c.id AND a.salesperson_id = public.jwt_employee_id())))
$$;
REVOKE EXECUTE ON FUNCTION private.jwt_kontrak_pihak_sales(text, text) FROM public, anon;
GRANT  EXECUTE ON FUNCTION private.jwt_kontrak_pihak_sales(text, text) TO authenticated;

-- Lengan TIM (#615): pihak Sales kontrak (pemilik/pembuat attempt, Sales PIC,
-- anggota alokasi) adalah anggota tim aktif Lead aktor JWT.
CREATE OR REPLACE FUNCTION private.jwt_team_kontrak_pihak_sales(p_attempt_id text, p_client_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT public.jwt_is_lead() AND (
       EXISTS (SELECT 1 FROM public.prospect_attempts pa
                WHERE pa.id = p_attempt_id
                  AND (private.jwt_in_team(pa.owner_employee_id::text) OR private.jwt_in_team(pa.created_by::text)))
    OR EXISTS (SELECT 1 FROM public.clients c
                WHERE c.id = coalesce(p_client_id, private.kontrak_client_attempt(p_attempt_id))
                  AND (private.jwt_in_team(c.sales_pic_id::text)
                       OR EXISTS (SELECT 1 FROM public.client_sales_allocations a
                                   WHERE a.client_id = c.id AND private.jwt_in_team(a.salesperson_id::text)))))
$$;
REVOKE EXECUTE ON FUNCTION private.jwt_team_kontrak_pihak_sales(text, text) FROM public, anon;
GRANT  EXECUTE ON FUNCTION private.jwt_team_kontrak_pihak_sales(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION private.jwt_can_read_kontrak_draft(p_kontrak_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT EXISTS (
    SELECT 1 FROM public.kontrak_draft d
     WHERE d.id = p_kontrak_id
       AND (public.jwt_can_read_all()
            OR 'Finance' = ANY (public.jwt_divisions())
            OR (public.jwt_is_spv() AND 'Sales' = ANY (public.jwt_divisions()))
            OR private.jwt_is_sales_head_kontrak()
            OR public.jwt_is_sales_admin()
            OR private.jwt_kontrak_pihak_sales(d.attempt_id, d.client_id)
            OR private.jwt_team_kontrak_pihak_sales(d.attempt_id, d.client_id)
            OR (d.status = '[Final]' AND d.client_id IS NOT NULL AND public.jwt_owns_client_am(d.client_id))))
$$;
REVOKE EXECUTE ON FUNCTION private.jwt_can_read_kontrak_draft(text) FROM public, anon;
GRANT  EXECUTE ON FUNCTION private.jwt_can_read_kontrak_draft(text) TO authenticated;
COMMENT ON FUNCTION private.jwt_can_read_kontrak_draft(text) IS
  'Draft Kontrak Otomatis (2026-12-15/16): satu-satunya predikat "boleh baca draft kontrak ini" — cermin '
  'kontrak.canReadKontrak (TS). Tabel anak (versi, penyimpangan) memanggil ini, jangan disalin.';

REVOKE ALL ON public.kontrak_data FROM anon;
REVOKE ALL ON public.kontrak_data FROM authenticated;
GRANT SELECT ON public.kontrak_data TO authenticated;
ALTER TABLE public.kontrak_data ENABLE ROW LEVEL SECURITY;
CREATE POLICY kontrak_data_select ON public.kontrak_data FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR 'Finance' = ANY (jwt_divisions())
       OR (jwt_is_spv() AND 'Sales' = ANY (jwt_divisions()))
       OR private.jwt_is_sales_head_kontrak()
       OR jwt_is_sales_admin()
       OR private.jwt_kontrak_pihak_sales(attempt_id, client_id));
CREATE POLICY kontrak_data_lead_tim ON public.kontrak_data FOR SELECT TO authenticated
USING (jwt_is_lead() AND private.jwt_team_kontrak_pihak_sales(attempt_id, client_id));

-- Katalog paket (nol data klien): dibaca Sales, Finance, read-all, sales_admin.
REVOKE ALL ON public.kontrak_paket, public.kontrak_paket_isian, public.kontrak_paket_peta_jasa FROM anon;
REVOKE ALL ON public.kontrak_paket, public.kontrak_paket_isian, public.kontrak_paket_peta_jasa FROM authenticated;
GRANT SELECT ON public.kontrak_paket, public.kontrak_paket_isian, public.kontrak_paket_peta_jasa TO authenticated;
ALTER TABLE public.kontrak_paket ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kontrak_paket_isian ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kontrak_paket_peta_jasa ENABLE ROW LEVEL SECURITY;
CREATE POLICY kontrak_paket_select ON public.kontrak_paket FOR SELECT TO authenticated
USING (jwt_can_read_all() OR jwt_is_sales_admin() OR jwt_divisions() && ARRAY['Sales', 'Finance']::text[]);
CREATE POLICY kontrak_paket_isian_select ON public.kontrak_paket_isian FOR SELECT TO authenticated
USING (jwt_can_read_all() OR jwt_is_sales_admin() OR jwt_divisions() && ARRAY['Sales', 'Finance']::text[]);
CREATE POLICY kontrak_paket_peta_jasa_select ON public.kontrak_paket_peta_jasa FOR SELECT TO authenticated
USING (jwt_can_read_all() OR jwt_is_sales_admin() OR jwt_divisions() && ARRAY['Sales', 'Finance']::text[]);

-- Pilihan paket per attempt: sama dengan pembaca Data Kontrak (tanpa data sensitif).
REVOKE ALL ON public.kontrak_paket_pilihan FROM anon;
REVOKE ALL ON public.kontrak_paket_pilihan FROM authenticated;
GRANT SELECT ON public.kontrak_paket_pilihan TO authenticated;
ALTER TABLE public.kontrak_paket_pilihan ENABLE ROW LEVEL SECURITY;
CREATE POLICY kontrak_paket_pilihan_select ON public.kontrak_paket_pilihan FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR 'Finance' = ANY (jwt_divisions())
       OR (jwt_is_spv() AND 'Sales' = ANY (jwt_divisions()))
       OR private.jwt_is_sales_head_kontrak()
       OR jwt_is_sales_admin()
       OR private.jwt_kontrak_pihak_sales(attempt_id, NULL));
CREATE POLICY kontrak_paket_pilihan_lead_tim ON public.kontrak_paket_pilihan FOR SELECT TO authenticated
USING (jwt_is_lead() AND private.jwt_team_kontrak_pihak_sales(attempt_id, NULL));

REVOKE ALL ON public.kontrak_draft FROM anon;
REVOKE ALL ON public.kontrak_draft FROM authenticated;
GRANT SELECT ON public.kontrak_draft TO authenticated;
ALTER TABLE public.kontrak_draft ENABLE ROW LEVEL SECURITY;
CREATE POLICY kontrak_draft_select ON public.kontrak_draft FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR 'Finance' = ANY (jwt_divisions())
       OR (jwt_is_spv() AND 'Sales' = ANY (jwt_divisions()))
       OR private.jwt_is_sales_head_kontrak()
       OR jwt_is_sales_admin()
       OR private.jwt_kontrak_pihak_sales(attempt_id, client_id)
       OR (status = '[Final]' AND client_id IS NOT NULL AND jwt_owns_client_am(client_id)));
CREATE POLICY kontrak_draft_lead_tim ON public.kontrak_draft FOR SELECT TO authenticated
USING (jwt_is_lead() AND private.jwt_team_kontrak_pihak_sales(attempt_id, client_id));

REVOKE ALL ON public.kontrak_draft_versi FROM anon;
REVOKE ALL ON public.kontrak_draft_versi FROM authenticated;
GRANT SELECT ON public.kontrak_draft_versi TO authenticated;
ALTER TABLE public.kontrak_draft_versi ENABLE ROW LEVEL SECURITY;
CREATE POLICY kontrak_draft_versi_select ON public.kontrak_draft_versi FOR SELECT TO authenticated
USING (private.jwt_can_read_kontrak_draft(kontrak_id));

REVOKE ALL ON public.kontrak_penyimpangan FROM anon;
REVOKE ALL ON public.kontrak_penyimpangan FROM authenticated;
GRANT SELECT ON public.kontrak_penyimpangan TO authenticated;
ALTER TABLE public.kontrak_penyimpangan ENABLE ROW LEVEL SECURITY;
CREATE POLICY kontrak_penyimpangan_select ON public.kontrak_penyimpangan FOR SELECT TO authenticated
USING (private.jwt_can_read_kontrak_draft(kontrak_id));

-- 7. Katalog notifikasi v33 (+4 event): 110 → 114 (v32 = m12.task.pic_ditugaskan, #622). Isi notifikasi tidak memuat
--    NIK/NPWP/nominal — hanya id draft + varian.
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (33,
     'Draft Kontrak Otomatis — 4 event (m0.kontrak.draft_dibuat → pemilik attempt/Sales PIC + alokasi; '
     'm0.kontrak.perlu_review → Sales Head yang dikonfigurasi (Director bila belum diatur); m0.kontrak.perlu_paraf_direksi → Director; '
     'm0.kontrak.final → pemilik attempt/Sales PIC).',
     4,
     'docs/DECISIONS.md 2026-12-15 (Draft Kontrak Otomatis — docs/decisions/2026-12-15-draft-kontrak-otomatis.md)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m0.kontrak.draft_dibuat',
     'Draft kontrak (SPK) dibuat otomatis — ke pemilik attempt / Sales PIC dan anggota alokasi',
     'explicit', 33),
    ('m0.kontrak.perlu_review',
     'Draft kontrak diajukan untuk direview sebelum Final — ke Sales Head yang dikonfigurasi (Director bila belum diatur)',
     'explicit', 33),
    ('m0.kontrak.perlu_paraf_direksi',
     'Draft kontrak memuat penyimpangan KUNING yang menunggu persetujuan Direksi — ke Director',
     'explicit', 33),
    ('m0.kontrak.final',
     'Draft kontrak difinalkan dan diberi nomor SPK — ke pemilik attempt / Sales PIC',
     'explicit', 33);
