-- CDPS M22 Fase 5 — portal klien, catatan "dibuka klien", kepatuhan Brand
-- Analysis, dan komponen skor AM `brand_deck_discipline`.
--
-- Keputusan pemilik 2026-11-26:
--   docs/decisions/2026-11-26-m22-portal-penuh-dan-catat-buka.md
--   docs/decisions/2026-11-26-m22-kepatuhan-brand-analysis.md
--   docs/decisions/2026-11-26-m22-skor-am-brand-deck-discipline.md
--
-- Nol tabel / prefix / mesin / event baru. Tiga fungsi baca + penyesuaian bobot
-- `perf_kpi_weights` role AM.

-- ---------------------------------------------------------------------------
-- 1. "Dibuka klien" — TIDAK butuh objek SQL baru. Domain membaca agregat log
--    akses portal (audit_log, entity_type 'client_contact', aksi
--    'view:brand_deck', after_json.objek = id kiriman) SETELAH lolos
--    `canBacaDeck`. Tidak ada fungsi SECURITY DEFINER publik baru
--    (rls_checks §44: daftar helper authenticated tidak bertambah).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 2. Kewajiban Brand Analysis per siklus 90 hari (keputusan kepatuhan).
--
--    Wajib: setiap siklus 90 hari kontrak yang Strategi-nya PERNAH Aktif.
--    - Siklus pertama = `tanggal_mulai` Plan periode 1, atau
--      `strategi.tanggal_mulai_siklus` bila Plan belum ada (sama dengan
--      `branddeck.buatDeck`, PRD M22 §2.1.1); siklus berikutnya +3 bulan,
--      selama mulai ≤ `contracts.tanggal_akhir` dan ≤ hari ini.
--    - Tenggat = 14 hari setelah yang LEBIH AKHIR dari mulai siklus dan
--      tanggal Strategi pertama kali Aktif (PRD §10: "≤ 14 hari setelah
--      Strategi Aktif") — deck tidak bisa terbit sebelum Strategi Aktif (QC-14).
--    - Dipenuhi oleh kiriman `penuh` deck siklus itu yang pernah `[Terbit]`;
--      waktunya = transisi `[Terbit]` PERTAMA di audit_log (permanen —
--      `diterbitkan_pada` ditimpa bila terbit ulang).
--    - Tidak berlaku surut: hanya siklus yang tenggatnya ≥ tanggal fitur
--      berlaku + 14 hari (tanggal berlaku = `brand_deck_konfig` versi 1
--      dibuat, yaitu saat migrasi M22 diterapkan). AM selalu mendapat 14 hari
--      penuh sejak fitur tersedia.
--    - AM = `clients.assigned_am_id` saat ini (pola X-12 / D-14).
--    Semua tanggal dalam WIB (Asia/Jakarta).
-- ---------------------------------------------------------------------------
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
    SELECT ct.id AS contract_id, ct.client_id, c.toko, c.assigned_am_id AS am_id, ct.tanggal_akhir,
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
     -- tenggat ≥ tanggal berlaku + 14 ⇔ titik awal hitung ≥ tanggal berlaku.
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
COMMENT ON FUNCTION private.brand_deck_kewajiban_semua(date) IS
  'M22 Fase 5 — kewajiban Brand Analysis per (kontrak, siklus 90 hari) dan statusnya '
  '(tepat_waktu/terlambat/lewat_tenggat/berjalan). Tanpa gerbang baris dan tanpa GRANT '
  'authenticated: dipanggil domain (koneksi server, disaring canLihatKepatuhan) dan '
  'am_brand_deck_discipline (agregat).';

-- Daftar untuk layar: domain (`branddeck.daftarKepatuhan`) memanggil fungsi di
-- atas lewat koneksi server dan menyaring baris dengan `canLihatKepatuhan`
-- (Director/OD, Lead Account: semua; AM: klien yang ia pegang). Fungsi ini
-- TIDAK di-GRANT ke authenticated/anon, jadi tidak bisa dipanggil langsung
-- dari klien PostgREST.

-- ---------------------------------------------------------------------------
-- 3. Komponen skor AM — mirror PERSIS `private.am_periode_discipline` (X-12).
--    total = kewajiban AM yang TENGGATNYA jatuh dalam rentang skoring dan sudah
--    lewat (tenggat < hari ini WIB — pratinjau di tengah bulan tidak menghitung
--    tenggat yang belum tiba); ontime = yang terbit ≤ tenggat. AM tanpa kewajiban
--    jatuh tempo ⇒ total 0 ⇒ komponen dikecualikan (Rule 6), skor tidak turun.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.am_brand_deck_discipline(p_staff text, p_start date, p_end date)
RETURNS TABLE(total bigint, ontime bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT count(*)::bigint,
         count(*) FILTER (WHERE w.status = 'tepat_waktu')::bigint
    FROM private.brand_deck_kewajiban_semua((now() AT TIME ZONE 'Asia/Jakarta')::date) w
   WHERE w.am_id = p_staff
     AND w.tenggat >= p_start AND w.tenggat <= p_end
     AND w.tenggat < (now() AT TIME ZONE 'Asia/Jakarta')::date
$$;
REVOKE EXECUTE ON FUNCTION private.am_brand_deck_discipline(text, date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION private.am_brand_deck_discipline(text, date, date) TO authenticated;
COMMENT ON FUNCTION private.am_brand_deck_discipline(text, date, date) IS
  'M22 Fase 5 — (total kewajiban Brand Analysis AM bertenggat dalam rentang dan sudah lewat, '
  'yang terbit tepat waktu). SECURITY DEFINER: batch & preview identik lintas-RLS; agregat saja.';

-- ---------------------------------------------------------------------------
-- 4. Bobot — carve PROPORSIONAL ×0,90 dari bobot AM yang ADA + komponen baru 10
--    (pola X-12 / D-14 / RM-9a). Ditulis sebagai UPDATE, bukan DELETE+INSERT:
--    bobot yang sudah disetel Director lewat menu bobot KPI tetap dihormati
--    proporsinya. Σ sebelum = 100 ⇒ Σ sesudah = 90 + 10 = 100.
-- ---------------------------------------------------------------------------
UPDATE perf_kpi_weights
   SET weight = round(weight * 0.9, 3), updated_by = 'SYSTEM'
 WHERE role_type = 'AM' AND component <> 'brand_deck_discipline';

INSERT INTO perf_kpi_weights (role_type, component, weight, updated_by)
VALUES ('AM', 'brand_deck_discipline', 10, 'SYSTEM')
ON CONFLICT (role_type, component) DO NOTHING;

-- Sisa pembulatan (numeric(6,3)) diserap komponen terbesar supaya Σ tepat 100.
UPDATE perf_kpi_weights w
   SET weight = w.weight + (100 - (SELECT sum(weight) FROM perf_kpi_weights WHERE role_type = 'AM'))
 WHERE w.role_type = 'AM'
   AND w.component = (SELECT component FROM perf_kpi_weights
                       WHERE role_type = 'AM' AND component <> 'brand_deck_discipline'
                       ORDER BY weight DESC, component LIMIT 1)
   AND (SELECT sum(weight) FROM perf_kpi_weights WHERE role_type = 'AM') <> 100;
