-- ============================================================================
-- REFUND LAYANAN — Ajukan Refund (Delivery Klien) → Antrean Refund (Finance)
-- → Payment History, Kinerja Sales, status layanan.
--
-- Permintaan Yulianti (Head of Account), email "[CDPS] Penambahan Feature Refund
-- dan Integrasi dengan Payment History" 2026-12-06; disetujui Yohan 2026-12-11.
-- Keputusan: docs/decisions/2026-12-11-refund-layanan.md
--
-- Refund adalah alur TERPISAH dari Void. Void = batal tanpa pengembalian dana
-- (uang tetap diterima). Refund = dana dikembalikan ke klien setelah Finance
-- memverifikasi pengajuan dari Account.
--
-- 1. Pengajuan `RFD-` (tabel `service_refund_requests`, mesin #41
--    `service_refund`): diajukan AM pemilik / Account lead / Director dari
--    Delivery Klien, lahir `[Menunggu Verifikasi]`, diputus `[Disetujui]` /
--    `[Ditolak]` oleh Finance (staff/lead) atau Director yang BUKAN pengajunya.
--    Status HANYA lewat sm_transition.
-- 2. Status layanan baru `[Cancelled — Service Refunded]` — TERMINAL, sejajar
--    `[Cancelled — Service Voided]`. Edge dari lima state yang boleh direfund
--    (tiga pra-eksekusi + `[In Execution]` + `[On Hold]`); `require_lead=false`
--    karena pemutusnya Finance (gerbang peran ditegakkan domain `refund.ts`).
--    Tidak ada edge keluar — terminal (konsisten aturan void terminal).
-- 3. Persetujuan menulis SATU baris `client_payment_adjustments` jenis
--    `refund` yang langsung `[Terverifikasi]` — memakai model Payment History
--    yang SUDAH ada (PAD-, mesin #40), bukan tabel transaksi paralel. Empat
--    mata PAD tetap utuh: `created_by` = pengaju RFD, `diputus_oleh` = Finance.
--    `payment_adjustment_id` di RFD menunjuk baris itu.
--
-- Gate: +1 tabel (210→211), +1 prefix RFD (49→50), +1 mesin (40→41),
--       +3 event katalog v31 (106→109). (Direnomor dari 20261231150000/v30
--       setelah LSEB-28 memakai 20261231150000 + katalog v30.)
-- ============================================================================

-- 1. Registry prefix — house rule #1.
INSERT INTO entity_prefix (prefix, entity_name, module) VALUES
    ('RFD', 'Pengajuan Refund Layanan — Delivery Klien → Antrean Refund Finance', 'M5 (Refund)');

-- 2. Mesin #41 `service_refund`.
INSERT INTO sm_machines (name, initial_state, auto_computed, flags) VALUES
    ('service_refund', '[Menunggu Verifikasi]', false, '{}');
INSERT INTO sm_terminal_states (machine, state) VALUES
    ('service_refund', '[Disetujui]'),
    ('service_refund', '[Ditolak]');
-- require_lead=false: gerbangnya peran (Finance staff/lead atau Director) +
-- empat mata, ditegakkan domain (refund.approveRefund / rejectRefund).
INSERT INTO sm_edges (machine, from_state, to_state, require_lead) VALUES
    ('service_refund', '[Menunggu Verifikasi]', '[Disetujui]', false),
    ('service_refund', '[Menunggu Verifikasi]', '[Ditolak]',   false);

-- 3. Status layanan baru — terminal, lima origin.
INSERT INTO sm_terminal_states (machine, state) VALUES
    ('service', '[Cancelled — Service Refunded]');
INSERT INTO sm_edges (machine, from_state, to_state, require_lead) VALUES
    ('service', '[Awaiting Onboarding]', '[Cancelled — Service Refunded]', false),
    ('service', '[Strategy Approved]',   '[Cancelled — Service Refunded]', false),
    ('service', '[Briefed]',             '[Cancelled — Service Refunded]', false),
    ('service', '[In Execution]',        '[Cancelled — Service Refunded]', false),
    ('service', '[On Hold]',             '[Cancelled — Service Refunded]', false);

-- 4. Tabel.
CREATE TABLE service_refund_requests (
    id                     varchar(32)   NOT NULL PRIMARY KEY,         -- RFD-YYYYMM-NNNN
    client_id              varchar(32)   NOT NULL,
    service_id             varchar(32)   NOT NULL,
    transaction_id         varchar(32)   NULL,                         -- TRX- asal layanan (predikat finance.dealServiceRows)
    sales_pic_id           varchar(64)   NULL,                         -- snapshot transactions.created_by (Sales PIC Payment History)
    service_status_awal    varchar(48)   NOT NULL,                     -- status layanan saat diajukan
    alasan                 varchar(1000) NOT NULL,
    requested_amount       numeric(15,2) NOT NULL,
    requested_by           varchar(64)   NOT NULL,
    requested_at           timestamptz   NOT NULL DEFAULT now(),
    status                 varchar(32)   NOT NULL DEFAULT '[Menunggu Verifikasi]',
    approved_amount        numeric(15,2) NULL,
    refund_date            date          NULL,
    client_bank_account    varchar(255)  NULL,
    transfer_proof_url     varchar(500)  NULL,
    finance_note           varchar(1000) NULL,
    decided_by             varchar(64)   NULL,
    decided_at             timestamptz   NULL,
    payment_adjustment_id  varchar(32)   NULL,
    CONSTRAINT fk_srr_client  FOREIGN KEY (client_id)  REFERENCES clients (id),
    CONSTRAINT fk_srr_service FOREIGN KEY (service_id) REFERENCES services (id),
    CONSTRAINT fk_srr_trx     FOREIGN KEY (transaction_id) REFERENCES transactions (id),
    CONSTRAINT fk_srr_pad     FOREIGN KEY (payment_adjustment_id) REFERENCES client_payment_adjustments (id),
    CONSTRAINT ck_srr_status CHECK (status IN ('[Menunggu Verifikasi]', '[Disetujui]', '[Ditolak]')),
    CONSTRAINT ck_srr_alasan CHECK (btrim(alasan) <> ''),
    CONSTRAINT ck_srr_requested CHECK (requested_amount > 0),
    CONSTRAINT ck_srr_approved CHECK (approved_amount IS NULL OR approved_amount > 0),
    -- Disetujui ⇒ semua isian Finance + baris Payment History lengkap.
    CONSTRAINT ck_srr_disetujui CHECK (status <> '[Disetujui]' OR (
        approved_amount IS NOT NULL AND refund_date IS NOT NULL
        AND btrim(coalesce(client_bank_account, '')) <> '' AND payment_adjustment_id IS NOT NULL)),
    -- Ditolak ⇒ Catatan Finance wajib.
    CONSTRAINT ck_srr_ditolak CHECK (status <> '[Ditolak]' OR btrim(coalesce(finance_note, '')) <> ''),
    CONSTRAINT ck_srr_empat_mata CHECK (decided_by IS NULL OR decided_by <> requested_by)
);
-- Maksimal SATU pengajuan menunggu per layanan (tidak boleh dobel).
CREATE UNIQUE INDEX uq_srr_satu_menunggu_per_layanan
    ON service_refund_requests (service_id) WHERE status = '[Menunggu Verifikasi]';
-- Satu layanan paling banyak satu refund disetujui (layanan langsung terminal).
CREATE UNIQUE INDEX uq_srr_satu_disetujui_per_layanan
    ON service_refund_requests (service_id) WHERE status = '[Disetujui]';
CREATE UNIQUE INDEX uq_srr_pad ON service_refund_requests (payment_adjustment_id)
    WHERE payment_adjustment_id IS NOT NULL;
CREATE INDEX idx_srr_client ON service_refund_requests (client_id);
CREATE INDEX idx_srr_status ON service_refund_requests (status, requested_at);
CREATE INDEX idx_srr_trx ON service_refund_requests (transaction_id);

COMMENT ON TABLE service_refund_requests IS
  'Refund layanan (Yulianti 2026-12-06): pengajuan RFD- dari Delivery Klien, diverifikasi Finance '
  'lewat mesin #41 service_refund. Disetujui ⇒ layanan [Cancelled — Service Refunded] + baris '
  'Payment History refund (client_payment_adjustments, PAD-) terverifikasi, dalam satu transaksi.';

-- 5. RLS — Finance/Director/OD baca semua; pengaju; pemilik klien (AM / Sales
--    PIC / PIC komisi); lead divisi pemilik klien; Head/SPV Sales. Tulis hanya
--    lewat domain (koneksi privileged): authenticated SELECT saja.
REVOKE ALL ON public.service_refund_requests FROM anon;
REVOKE ALL ON public.service_refund_requests FROM authenticated;
GRANT SELECT ON public.service_refund_requests TO authenticated;
ALTER TABLE public.service_refund_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_refund_requests_select ON public.service_refund_requests
    FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR requested_by = jwt_employee_id()
       OR jwt_division() = 'Finance'
       OR private.jwt_owns_client(client_id)
       OR (jwt_is_lead() AND private.jwt_division_owns_client(client_id))
       OR (jwt_is_lead() AND jwt_division() = 'Sales'));

-- 6. Katalog notifikasi v31 (+3 event): 106 → 109.
INSERT INTO notif_catalog_versions (version, description, event_count, decision_ref) VALUES
    (31,
     'Refund layanan — 3 event (m5.refund.diajukan → Finance + Director; m5.refund.disetujui / m5.refund.ditolak → pengaju + Sales PIC).',
     3,
     'docs/DECISIONS.md 2026-12-11 (Refund layanan — docs/decisions/2026-12-11-refund-layanan.md)');

INSERT INTO notif_events (event_type, description, resolver, catalog_version) VALUES
    ('m5.refund.diajukan',
     'Pengajuan refund layanan baru menunggu verifikasi — ke Finance dan Director (bukan pengaju)',
     'explicit', 31),
    ('m5.refund.disetujui',
     'Refund layanan disetujui dan diproses Finance — ke pengaju (AM/CRO) dan Sales PIC',
     'explicit', 31),
    ('m5.refund.ditolak',
     'Pengajuan refund layanan ditolak Finance (dengan Catatan Finance) — ke pengaju dan Sales PIC',
     'explicit', 31);

-- 7. Job rekap mingguan (WRR) — layanan refunded TIDAK dihitung aktif, sama
--    seperti Voided/Done. Definisi disalin utuh dari versi terakhir
--    (20260925010000_d3_gerbang_edge_bertingkat.sql); satu-satunya perubahan
--    adalah daftar NOT IN pada pemilihan klien aktif. CREATE OR REPLACE
--    mempertahankan GRANT/REVOKE yang sudah ada.
CREATE OR REPLACE FUNCTION public.wrr_monday_job(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today    date    := wib_date(p_now);
  v_dow      integer := extract(isodow FROM wib_date(p_now))::int;  -- 1=Sen..7=Min
  v_monday   date;
  v_sunday   date;
  v_iso_year integer;
  v_iso_week integer;
  v_opened   integer := 0;
  v_forced   integer := 0;
  v_am       text;
  v_div      text;
  r          record;
  res        jsonb;
BEGIN
  v_monday   := v_today - (v_dow - 1);          -- Senin minggu ISO berjalan (WIB)
  v_sunday   := v_monday + 6;                    -- Minggu
  v_iso_year := extract(isoyear FROM v_monday)::int;
  v_iso_week := extract(week    FROM v_monday)::int;

  -- -----------------------------------------------------------------------
  -- FORCE-CLOSE lebih dulu (rekap minggu LALU masih Terbuka lewat grace 2 hk).
  -- -----------------------------------------------------------------------
  FOR r IN
    SELECT w.id, w.client_id
      FROM weekly_result_recap w
     WHERE w.status = 'Terbuka'
       AND w.minggu_akhir < v_monday
       AND working_days_between(w.minggu_akhir, v_today) > 2
  LOOP
    res := sm_transition('weekly_result_recap','weekly_result_recap','weekly_result_recap',
                         'id','status', r.id, 'Ditutup Otomatis', 'SISTEM', false, false, '');
    IF NOT (res ->> 'ok')::boolean THEN
      RAISE WARNING 'wrr_monday_job: force-close % gagal: %', r.id, res;
      CONTINUE;
    END IF;
    -- Tanda non-performa AM permanen + jejak penutupan (RM-5/RM-F).
    UPDATE weekly_result_recap
       SET pernah_ditutup_otomatis = true, ditutup_pada = p_now, ditutup_oleh = 'SISTEM'
     WHERE id = r.id;

    -- Job (c): saat tutup, divisi yang berutang catatan wajib (RM-8) tapi belum
    -- mengisi → catatan_divisi_belum_diisi (lead divisi + AM). "Berutang" =
    -- punya baris produksi (menyentuh klien) tanpa baris catatan divisi.
    SELECT assigned_am_id INTO v_am FROM clients WHERE id = r.client_id;
    FOR v_div IN
      SELECT d.divisi FROM wrr_divisi d
       WHERE d.recap_id = r.id
         AND NOT EXISTS (SELECT 1 FROM wrr_catatan_divisi cd
                          WHERE cd.recap_id = r.id AND cd.divisi = d.divisi)
    LOOP
      PERFORM notify_emit('catatan_divisi_belum_diisi', 'weekly_result_recap', r.id, 'SISTEM',
                          '/account/rekap/' || r.id, v_div,
                          CASE WHEN v_am IS NULL THEN ARRAY[]::text[] ELSE ARRAY[v_am] END, false);
    END LOOP;
    v_forced := v_forced + 1;
  END LOOP;

  -- -----------------------------------------------------------------------
  -- BUKA rekap minggu berjalan per klien aktif (idempoten: NOT EXISTS).
  -- plan_id = periode Plan 'Aktif' yang mencakup minggu ini (else NULL).
  -- RM-2: klien yang SEMUA service-nya '[On Hold]' (atau terminal) tak dibuka.
  -- Refund (2026-12-11): '[Cancelled — Service Refunded]' terminal, sama seperti Voided.
  -- -----------------------------------------------------------------------
  INSERT INTO weekly_result_recap
    (id, client_id, plan_id, iso_year, iso_week, minggu_mulai, minggu_akhir, created_by)
  SELECT ident_next('WRR', p_now), c.id,
         (SELECT p.id FROM plan p
           WHERE p.client_id = c.id AND p.status = 'Aktif'
             AND p.tanggal_mulai <= v_sunday AND p.tanggal_akhir >= v_monday
           ORDER BY p.tanggal_mulai DESC LIMIT 1),
         v_iso_year, v_iso_week, v_monday, v_sunday, 'SISTEM'
    FROM clients c
   WHERE EXISTS (SELECT 1 FROM services s
                  WHERE s.client_id = c.id
                    AND s.status NOT IN ('Done', '[Cancelled — Service Voided]', '[Cancelled — Service Refunded]', '[On Hold]'))
     AND NOT EXISTS (SELECT 1 FROM weekly_result_recap w
                      WHERE w.client_id = c.id
                        AND w.iso_year = v_iso_year AND w.iso_week = v_iso_week);

  -- Transisi Terjadwal→Terbuka + agregasi awal + notif buka, per rekap baru.
  FOR r IN
    SELECT w.id, w.client_id FROM weekly_result_recap w
     WHERE w.iso_year = v_iso_year AND w.iso_week = v_iso_week AND w.status = 'Terjadwal'
  LOOP
    res := sm_transition('weekly_result_recap','weekly_result_recap','weekly_result_recap',
                         'id','status', r.id, 'Terbuka', 'SISTEM', false, false, '');
    IF NOT (res ->> 'ok')::boolean THEN
      RAISE WARNING 'wrr_monday_job: buka % gagal: %', r.id, res;
      CONTINUE;
    END IF;
    PERFORM wrr_aggregate(r.id);
    SELECT assigned_am_id INTO v_am FROM clients WHERE id = r.client_id;
    PERFORM notify_emit('rekap_mingguan_terbuka', 'weekly_result_recap', r.id, 'SISTEM',
                        '/account/rekap/' || r.id, 'Account',
                        CASE WHEN v_am IS NULL THEN ARRAY[]::text[] ELSE ARRAY[v_am] END, false);
    v_opened := v_opened + 1;
  END LOOP;

  RETURN jsonb_build_object('iso_year', v_iso_year, 'iso_week', v_iso_week,
                            'dibuka', v_opened, 'ditutup_otomatis', v_forced);
END;
$function$;

