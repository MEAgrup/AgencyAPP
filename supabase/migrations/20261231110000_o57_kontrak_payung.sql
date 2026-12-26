-- CDPS — Amandemen O57: KONTRAK PAYUNG — satu Strategi (STRG-), satu rantai
-- Plan, satu Brand Deck per siklus dan satu Interview (ITV-) per KLIEN.
--
-- Keputusan pemilik (Yohan) 2026-12-11 —
-- docs/decisions/2026-12-11-o57-kontrak-payung.md
-- ---------------------------------------------------------------------------
-- MASALAH. `strategi`, `plan` dan `brand_deck` berkunci `contract_id` (O57).
-- Tiap deal (sales.close / renewal.eksekusi / bridge.accept) mencetak `CTR-`
-- sendiri, dan `contract.ensureContractForService` mencetak `CTR-` 1:1 untuk
-- Service tanpa kontrak. Klien dengan dua Service di dua kontrak (mis. Shopee +
-- TikTok Shop) jadi dipaksa mengisi dua STRG dan dua rantai Plan — kasus nyata
-- `CLI-202608-0010` (CTR-202609-0008 + STRG-202609-0010 Aktif, dan
-- CTR-202609-0009 + STRG-202609-0006 Draft kosong; GMV Max nyangkut di
-- `[Awaiting Onboarding]`).
--
-- RANCANGAN. `contracts` TIDAK digabung: satu `CTR-` per deal tetap utuh, jadi
-- `salesperf.ts` (jenis/rantai) dan `renewal_requests` tidak berubah sama
-- sekali. Yang ditambah adalah penunjuk `contracts.payung_contract_id`: kontrak
-- anak menunjuk ke kontrak JANGKAR klien, dan seluruh resolusi Strategi/Plan/
-- Brand Deck berjalan lewat `payung_contract_of(id) = coalesce(payung, id)`.
-- `strategi.contract_id`, `plan.contract_id` dan `brand_deck.contract_id`
-- SELALU berisi kontrak payung (akar) — tidak ada perubahan skema di sana.
--
-- Bentuknya datar (satu tingkat): payung selalu akar (`payung_contract_id IS
-- NULL`), dan kontrak yang sudah memayungi tidak bisa menjadi anak. Ditegakkan
-- trigger di bawah, bukan hanya di TS.
--
-- Additive + idempoten. Nol prefix baru, nol mesin baru, nol edge baru.

-- ===========================================================================
-- 1. Kolom + integritas
-- ===========================================================================
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS payung_contract_id varchar(32) NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_contracts_payung') THEN
        -- Komposit dengan client_id (pola `fk_services_contract`): payung
        -- klien lain mustahil disimpan.
        ALTER TABLE contracts ADD CONSTRAINT fk_contracts_payung
            FOREIGN KEY (payung_contract_id, client_id) REFERENCES contracts (id, client_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_contracts_payung_bukan_diri') THEN
        ALTER TABLE contracts ADD CONSTRAINT ck_contracts_payung_bukan_diri
            CHECK (payung_contract_id IS NULL OR payung_contract_id <> id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_contracts_payung ON contracts (payung_contract_id)
    WHERE payung_contract_id IS NOT NULL;

COMMENT ON COLUMN contracts.payung_contract_id IS
  'Amandemen O57 (2026-12-11) — kontrak payung (akar) klien yang sama. NULL = '
  'kontrak ini sendiri payung. Strategi/Plan/Brand Deck selalu menggantung di '
  'payung_contract_of(id). Tidak dibaca salesperf/renewal (kontrak deal utuh).';

-- ===========================================================================
-- 2. payung_contract_of — satu definisi untuk TS, RLS dan fungsi SQL
-- ===========================================================================
-- `language sql STABLE` supaya bisa di-inline planner di dalam JOIN.
CREATE OR REPLACE FUNCTION public.payung_contract_of(p_contract_id text)
RETURNS text
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
    SELECT coalesce(ct.payung_contract_id, ct.id)::text
      FROM public.contracts ct
     WHERE ct.id = p_contract_id
$$;
COMMENT ON FUNCTION public.payung_contract_of(text) IS
  'Amandemen O57 — kontrak payung (akar) sebuah kontrak: coalesce(payung_contract_id, id). '
  'NULL bila kontraknya tidak ada / argumen NULL.';
GRANT EXECUTE ON FUNCTION public.payung_contract_of(text) TO authenticated, service_role;

-- Kontrak jangkar AKTIF klien: akar (bukan anak), jendelanya belum berakhir
-- (WIB), didahulukan yang sudah punya Strategi hidup, lalu yang tertua.
CREATE OR REPLACE FUNCTION public.kontrak_jangkar_aktif(p_client_id text, p_kecuali text DEFAULT NULL)
RETURNS text
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
    SELECT ct.id::text
      FROM public.contracts ct
     WHERE ct.client_id = p_client_id
       AND ct.payung_contract_id IS NULL
       AND (p_kecuali IS NULL OR ct.id <> p_kecuali)
       AND ct.tanggal_akhir >= (now() AT TIME ZONE 'Asia/Jakarta')::date
     ORDER BY (EXISTS (SELECT 1 FROM public.strategi s
                        WHERE s.contract_id = ct.id
                          AND s.status NOT IN ('Diarsipkan', 'Kedaluwarsa'))) DESC,
              ct.tanggal_mulai ASC, ct.created_at ASC, ct.id ASC
     LIMIT 1
$$;
COMMENT ON FUNCTION public.kontrak_jangkar_aktif(text, text) IS
  'Amandemen O57 — kontrak payung aktif klien (akar, tanggal_akhir >= hari ini WIB; '
  'yang sudah punya Strategi hidup didahulukan, lalu tertua). NULL = belum ada.';
GRANT EXECUTE ON FUNCTION public.kontrak_jangkar_aktif(text, text) TO authenticated, service_role;

-- ===========================================================================
-- 3. Trigger: payung otomatis saat kontrak lahir + bentuk datar
-- ===========================================================================
-- Satu trigger menutup SEMUA titik lahir kontrak sekaligus — sales.close,
-- renewal.eksekusi, bridge.accept, createContract — tanpa lima salinan aturan
-- di TS. Pengecualian: perpanjangan yang menyambung kontrak jangkar itu
-- sendiri adalah PENERUS siklus, bukan layanan paralel; ia menjadi akar baru
-- (kalau tidak, periode Plan-nya berhenti di jendela pendahulunya).
CREATE OR REPLACE FUNCTION public.trg_contracts_payung()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_jangkar text;
BEGIN
    IF TG_OP = 'INSERT' AND NEW.payung_contract_id IS NULL THEN
        v_jangkar := public.kontrak_jangkar_aktif(NEW.client_id, NEW.id);
        IF v_jangkar IS NOT NULL
           AND NOT (NEW.jenis = 'perpanjangan' AND NEW.contract_sebelumnya_id = v_jangkar) THEN
            NEW.payung_contract_id := v_jangkar;
        END IF;
    END IF;

    IF NEW.payung_contract_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM public.contracts p
                    WHERE p.id = NEW.payung_contract_id AND p.payung_contract_id IS NOT NULL) THEN
            RAISE EXCEPTION '[kontrak payung harus kontrak akar, bukan kontrak anak]';
        END IF;
        IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM public.contracts c
                                          WHERE c.payung_contract_id = NEW.id) THEN
            RAISE EXCEPTION '[kontrak ini sudah memayungi kontrak lain, tidak dapat menjadi kontrak anak]';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contracts_payung ON contracts;
CREATE TRIGGER trg_contracts_payung
    BEFORE INSERT OR UPDATE OF payung_contract_id ON contracts
    FOR EACH ROW EXECUTE FUNCTION public.trg_contracts_payung();

-- ===========================================================================
-- 4. Fungsi SQL yang menyelesaikan Service → Strategi lewat payung
-- ===========================================================================

-- 4a. M6C §4(b) — service dalam kontrak Full-Management (payungnya punya
--     Strategi) tidak boleh masuk Plan Satuan. Isi identik dengan
--     20260811010000 kecuali resolusi kontraknya.
CREATE OR REPLACE FUNCTION check_spg_service_single_plan()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_lingkup    text;
    v_contract   text;
BEGIN
    IF NEW.plan_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT lingkup INTO v_lingkup FROM plan WHERE id = NEW.plan_id;
    IF v_lingkup IS NULL OR v_lingkup <> 'klien' THEN
        RAISE EXCEPTION
          '[Plan yang ditautkan bukan Plan Satuan klien]';
    END IF;

    SELECT public.payung_contract_of(contract_id) INTO v_contract
      FROM services WHERE id = NEW.service_id;
    IF v_contract IS NOT NULL
       AND EXISTS (SELECT 1 FROM strategi WHERE contract_id = v_contract) THEN
        RAISE EXCEPTION
          '[layanan dalam kontrak full management tidak masuk Plan Satuan, sudah tercakup Plan kontraknya]';
    END IF;

    RETURN NEW;
END;
$$;

-- 4b. SLA Kelola Klien langkah 3. Interview tingkat klien (service_id dan
--     contract_id NULL — bentuk default sejak amandemen ini) menyelesaikan ke
--     Strategi milik kliennya; selain itu lewat payung kontraknya.
CREATE OR REPLACE FUNCTION public.kelola_klien_strategi_diajukan_pada(p_interview_id text)
RETURNS timestamptz
LANGUAGE sql STABLE
SET search_path = public
AS $$
    SELECT least(
        (SELECT min(st.diajukan_pada)
           FROM interview i
           LEFT JOIN services svc ON svc.id = i.service_id
           JOIN strategi st
             ON CASE WHEN coalesce(i.contract_id, svc.contract_id) IS NOT NULL
                     THEN st.contract_id = public.payung_contract_of(coalesce(i.contract_id, svc.contract_id))
                     ELSE st.client_id = i.client_id
                END
          WHERE i.id = p_interview_id AND st.diajukan_pada IS NOT NULL),
        (SELECT min(sp.diajukan_pada)
           FROM interview i
           JOIN strategy_plans sp ON sp.service_id = i.service_id
          WHERE i.id = p_interview_id AND sp.diajukan_pada IS NOT NULL))
$$;

-- 4c. M22 kewajiban Brand Deck — hanya kontrak AKAR yang memikul kewajiban
--     (anak tidak punya Strategi sendiri), dan jendelanya membentang sampai
--     kontrak terakhir di bawah payungnya. Selain dua hal itu identik dengan
--     20261231020000.
CREATE OR REPLACE FUNCTION private.brand_deck_kewajiban_semua(p_hari_ini date)
RETURNS TABLE(
  contract_id text, client_id text, toko text, am_id text,
  siklus_ke integer, siklus_mulai date, siklus_akhir date,
  strategi_aktif_pada date, tenggat date,
  deck_id text, terbit_pertama timestamptz, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  WITH berlaku AS (
    SELECT (k.dibuat_pada AT TIME ZONE 'Asia/Jakarta')::date AS mulai
      FROM public.brand_deck_konfig k WHERE k.versi = 1
  ),
  kontrak AS (
    SELECT ct.id AS contract_id, ct.client_id, c.toko, c.assigned_am_id AS am_id,
           greatest(ct.tanggal_akhir,
                    coalesce((SELECT max(x.tanggal_akhir) FROM public.contracts x
                               WHERE x.payung_contract_id = ct.id), ct.tanggal_akhir)) AS tanggal_akhir,
           COALESCE(
             (SELECT p.tanggal_mulai FROM public.plan p WHERE p.contract_id = ct.id ORDER BY p.periode_no LIMIT 1),
             (SELECT s.tanggal_mulai_siklus FROM public.strategi s
               WHERE s.contract_id = ct.id AND s.tanggal_mulai_siklus IS NOT NULL
               ORDER BY s.versi_no DESC LIMIT 1)) AS jangkar,
           (SELECT (min(a.created_at) AT TIME ZONE 'Asia/Jakarta')::date
              FROM public.strategi s
              JOIN public.audit_log a ON a.entity_type = 'strategi' AND a.entity_id = s.id
                                     AND a.after_json ->> 'status' = 'Aktif'
                                     AND a.action LIKE 'transition:%'
             WHERE s.contract_id = ct.id) AS aktif_audit,
           (SELECT (min(s.disetujui_pada) AT TIME ZONE 'Asia/Jakarta')::date
              FROM public.strategi s WHERE s.contract_id = ct.id AND s.disetujui_pada IS NOT NULL) AS aktif_kolom
      FROM public.contracts ct
      JOIN public.clients c ON c.id = ct.client_id
     WHERE ct.payung_contract_id IS NULL
  ),
  siklus AS (
    SELECT k.*, COALESCE(k.aktif_audit, k.aktif_kolom) AS aktif_pada, g.n,
           (k.jangkar + make_interval(months => 3 * g.n))::date AS mulai
      FROM kontrak k
      CROSS JOIN LATERAL generate_series(0, 60) AS g(n)
     WHERE k.jangkar IS NOT NULL
       AND COALESCE(k.aktif_audit, k.aktif_kolom) IS NOT NULL
       AND (k.jangkar + make_interval(months => 3 * g.n))::date <= k.tanggal_akhir
       AND (k.jangkar + make_interval(months => 3 * g.n))::date <= p_hari_ini
  ),
  wajib AS (
    SELECT s.*, (greatest(s.mulai, s.aktif_pada) + 14) AS tenggat_
      FROM siklus s, berlaku b
     WHERE greatest(s.mulai, s.aktif_pada) >= b.mulai
  )
  SELECT w.contract_id, w.client_id, w.toko, w.am_id,
         w.n + 1, w.mulai, ((w.mulai + interval '3 months')::date - 1),
         w.aktif_pada, w.tenggat_,
         d.id, t.pertama,
         CASE
           WHEN t.pertama IS NOT NULL AND (t.pertama AT TIME ZONE 'Asia/Jakarta')::date <= w.tenggat_ THEN 'tepat_waktu'
           WHEN t.pertama IS NOT NULL THEN 'terlambat'
           WHEN p_hari_ini > w.tenggat_ THEN 'lewat_tenggat'
           ELSE 'berjalan'
         END
    FROM wajib w
    LEFT JOIN public.brand_deck d ON d.contract_id = w.contract_id AND d.periode_mulai = w.mulai
    LEFT JOIN LATERAL (
      SELECT min(a.created_at) AS pertama
        FROM public.brand_deck_kiriman k
        JOIN public.audit_log a ON a.entity_type = 'brand_deck_publikasi' AND a.entity_id = k.id::text
                               AND a.after_json ->> 'status' = '[Terbit]'
       WHERE k.deck_id = d.id AND k.jenis = 'penuh'
    ) t ON true
$$;
REVOKE EXECUTE ON FUNCTION private.brand_deck_kewajiban_semua(date) FROM public, anon, authenticated;

-- ===========================================================================
-- 5. Data eksisting (idempoten)
-- ===========================================================================

-- 5a. Kasus nyata lindahijab.id (CLI-202608-0010). Hanya berjalan bila kedua
--     kontrak ada, milik klien itu, dan STRG-202609-0006 masih Draft KOSONG
--     (tanpa target/pilar/channel/diagnosa/fase/Plan). Pengarsipan lewat
--     `sm_transition` (Draft → Diarsipkan, edge M6A yang sudah terdaftar),
--     aktor SISTEM — bukan UPDATE mentah (aturan rumah #2).
DO $$
DECLARE
    res      jsonb;
    v_kosong boolean;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM contracts WHERE id = 'CTR-202609-0008' AND client_id = 'CLI-202608-0010')
       OR NOT EXISTS (SELECT 1 FROM contracts WHERE id = 'CTR-202609-0009' AND client_id = 'CLI-202608-0010') THEN
        RAISE NOTICE 'O57 payung: kontrak lindahijab tidak ada di DB ini — dilewati';
        RETURN;
    END IF;

    SELECT NOT EXISTS (SELECT 1 FROM strategi_target   WHERE strategi_id = 'STRG-202609-0006')
       AND NOT EXISTS (SELECT 1 FROM strategi_pillar   WHERE strategi_id = 'STRG-202609-0006')
       AND NOT EXISTS (SELECT 1 FROM strategi_channel  WHERE strategi_id = 'STRG-202609-0006')
       AND NOT EXISTS (SELECT 1 FROM strategi_diagnosa WHERE strategi_id = 'STRG-202609-0006')
       AND NOT EXISTS (SELECT 1 FROM strategi_fase     WHERE strategi_id = 'STRG-202609-0006')
       AND NOT EXISTS (SELECT 1 FROM plan              WHERE strategi_id = 'STRG-202609-0006')
      INTO v_kosong;

    IF EXISTS (SELECT 1 FROM strategi WHERE id = 'STRG-202609-0006' AND contract_id = 'CTR-202609-0009'
                                       AND status = 'Draft') THEN
        IF NOT v_kosong THEN
            RAISE NOTICE 'O57 payung: STRG-202609-0006 sudah berisi — tidak diarsipkan, payung CTR-202609-0009 tidak dipasang';
            RETURN;
        END IF;
        res := sm_transition('strategi', 'strategi', 'strategi', 'id', 'status',
                             'STRG-202609-0006', 'Diarsipkan', 'SISTEM', true, false, NULL);
        IF NOT (res ->> 'ok')::boolean THEN
            RAISE EXCEPTION 'O57 payung: STRG-202609-0006 -> Diarsipkan gagal: %', res;
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM strategi WHERE contract_id = 'CTR-202609-0009'
                AND status NOT IN ('Diarsipkan', 'Kedaluwarsa')) THEN
        RAISE NOTICE 'O57 payung: CTR-202609-0009 masih punya Strategi hidup — payung tidak dipasang';
        RETURN;
    END IF;

    UPDATE contracts SET payung_contract_id = 'CTR-202609-0008'
     WHERE id = 'CTR-202609-0009' AND payung_contract_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.payung_contract_id = 'CTR-202609-0009');
END $$;

-- 5b. Umum: kontrak aktif yang BELUM punya Strategi hidup / Plan / Brand Deck
--     dan kliennya sudah punya kontrak akar aktif lain → jadi anak payung itu.
--     Kontrak yang sudah memikul dokumen sendiri sengaja TIDAK dipindah —
--     menggabungkan dua Strategi berisi adalah keputusan AM, bukan migrasi.
DO $$
DECLARE r record; v_jangkar text; v_n integer := 0;
BEGIN
    FOR r IN
        SELECT ct.id, ct.client_id, ct.jenis, ct.contract_sebelumnya_id
          FROM contracts ct
         WHERE ct.payung_contract_id IS NULL
           AND ct.tanggal_akhir >= (now() AT TIME ZONE 'Asia/Jakarta')::date
           AND NOT EXISTS (SELECT 1 FROM strategi s WHERE s.contract_id = ct.id
                            AND s.status NOT IN ('Diarsipkan', 'Kedaluwarsa'))
           AND NOT EXISTS (SELECT 1 FROM plan p WHERE p.contract_id = ct.id)
           AND NOT EXISTS (SELECT 1 FROM brand_deck d WHERE d.contract_id = ct.id)
           AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.payung_contract_id = ct.id)
         ORDER BY ct.tanggal_mulai DESC, ct.created_at DESC, ct.id DESC
    LOOP
        v_jangkar := public.kontrak_jangkar_aktif(r.client_id, r.id);
        CONTINUE WHEN v_jangkar IS NULL;
        CONTINUE WHEN r.jenis = 'perpanjangan' AND r.contract_sebelumnya_id = v_jangkar;
        -- Jangkar harus lebih tua/berdokumen; jangan jadikan kontrak tanpa
        -- dokumen yang lebih tua anak dari kontrak yang lebih muda tanpa dokumen.
        CONTINUE WHEN NOT EXISTS (
            SELECT 1 FROM contracts j, contracts me
             WHERE j.id = v_jangkar AND me.id = r.id
               AND (EXISTS (SELECT 1 FROM strategi s WHERE s.contract_id = j.id
                             AND s.status NOT IN ('Diarsipkan', 'Kedaluwarsa'))
                    OR (j.tanggal_mulai, j.created_at, j.id) < (me.tanggal_mulai, me.created_at, me.id)));
        UPDATE contracts SET payung_contract_id = v_jangkar WHERE id = r.id;
        v_n := v_n + 1;
    END LOOP;
    RAISE NOTICE 'O57 payung: % kontrak dipasangi payung', v_n;
END $$;

-- ===========================================================================
-- 6. Interview — satu sesi terbuka per KLIEN
-- ===========================================================================
-- 6a. Rapikan duplikat lebih dulu. Yang DIPERTAHANKAN: paling banyak jawaban,
--     lalu status paling maju, lalu yang tertua (jam riset awalnya paling
--     jujur). Sisanya dibatalkan lewat `sm_transition` dengan alasan tercatat
--     (CHECK `ck_interview_batal_alasan`). `Dikembalikan` tidak punya edge
--     langsung ke `Dibatalkan`, jadi lewat `Draft Isian` dulu (edge terdaftar).
DO $$
DECLARE r record; res jsonb; v_n integer := 0;
BEGIN
    FOR r IN
        WITH terbuka AS (
            SELECT i.id, i.client_id, i.status, i.created_at,
                   (SELECT count(*) FROM interview_answer a WHERE a.interview_id = i.id) AS n_jawaban,
                   CASE i.status
                     WHEN 'Diajukan' THEN 7 WHEN 'Dikembalikan' THEN 6
                     WHEN 'Butuh Data Klien' THEN 5 WHEN 'Draft Isian' THEN 4
                     WHEN 'Sedang Berlangsung' THEN 3 WHEN 'Dijadwalkan Ulang' THEN 2
                     WHEN 'Terjadwal' THEN 2 ELSE 1 END AS peringkat
              FROM interview i
             WHERE i.status NOT IN ('Selesai', 'Selesai Dengan Catatan', 'Dibatalkan')
        ), berurut AS (
            SELECT t.*, row_number() OVER (PARTITION BY t.client_id
                     ORDER BY t.n_jawaban DESC, t.peringkat DESC, t.created_at ASC, t.id ASC) AS rn,
                   first_value(t.id) OVER (PARTITION BY t.client_id
                     ORDER BY t.n_jawaban DESC, t.peringkat DESC, t.created_at ASC, t.id ASC) AS dipertahankan
              FROM terbuka t
        )
        SELECT id, status, dipertahankan FROM berurut WHERE rn > 1 ORDER BY id
    LOOP
        UPDATE interview
           SET alasan_pembatalan = 'Dirapikan otomatis (amandemen O57, 2026-12-11): satu sesi interview terbuka per klien — digantikan ' || r.dipertahankan
         WHERE id = r.id;
        IF r.status = 'Dikembalikan' THEN
            res := sm_transition('interview', 'interview', 'interview', 'id', 'status',
                                 r.id, 'Draft Isian', 'SISTEM', true, false, NULL);
            IF NOT (res ->> 'ok')::boolean THEN
                RAISE EXCEPTION 'O57 payung: % -> Draft Isian gagal: %', r.id, res;
            END IF;
        END IF;
        res := sm_transition('interview', 'interview', 'interview', 'id', 'status',
                             r.id, 'Dibatalkan', 'SISTEM', true, false, NULL);
        IF NOT (res ->> 'ok')::boolean THEN
            RAISE EXCEPTION 'O57 payung: % -> Dibatalkan gagal: %', r.id, res;
        END IF;
        v_n := v_n + 1;
    END LOOP;
    RAISE NOTICE 'O57 payung: % sesi interview duplikat dibatalkan', v_n;
END $$;

-- 6b. Dinding: satu interview non-terminal per klien.
CREATE UNIQUE INDEX IF NOT EXISTS uq_interview_aktif_per_klien
    ON interview (client_id)
    WHERE status NOT IN ('Selesai', 'Selesai Dengan Catatan', 'Dibatalkan');

COMMENT ON INDEX uq_interview_aktif_per_klien IS
  'Amandemen O57 (2026-12-11) — satu sesi Interview (ITV-) terbuka per klien, '
  'lintas Service/kontrak. openKelolaKlien melanjutkan sesi ini, bukan mencetak baru.';
