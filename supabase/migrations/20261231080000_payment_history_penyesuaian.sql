-- ============================================================================
-- PAYMENT HISTORY per klien — penyesuaian pembayaran (refund & alih jasa).
-- Permintaan Yulianti (Head of Account), email 25 Nov 2026.
--
-- "Payment Intent" diganti "Payment History": daftar transaksi per klien dengan
-- 7 jenis — awal, komisi, perpanjangan, cross-sell, termin, alih jasa, refund.
--
-- LIMA JENIS PERTAMA TIDAK BUTUH TABEL. Semuanya sudah tercatat:
--   transactions (TRX-, payment_intent_scheme = Payment Intent lama),
--   payment_verifications (log verifikasi Finance, immutable),
--   installments (termin), renewal_requests.jenis (perpanjangan / cross_sell /
--   bayar_komisi). `paymenthistory.paymentHistory` MENURUNKAN riwayatnya dari
--   situ saat dibaca (house rule #4) — nol salin, nol backfill, jadi data lama
--   tampil apa adanya dan tidak ada angka kedua yang bisa menyimpang.
--
-- REFUND & ALIH JASA TIDAK PUNYA SUMBER DATA SAMA SEKALI. Itu satu-satunya
-- alasan tabel ini ada. Bukan kolom di `transactions`: refund/alih jasa bukan
-- tagihan baru, dan menyisipkannya ke tabel uang akan ikut terhitung di omzet
-- Kinerja Sales, komisi (dealServiceRows), tutup buku, dan pengingat Finance —
-- semuanya membaca `transactions` tanpa mengenal "uang keluar".
--
-- Default yang diimplementasikan (keputusan terbuka di PR):
--   * diinput Finance (staff/lead) atau Director lewat form di Payment History;
--   * lahir `[Menunggu Verifikasi]`, diputus `[Terverifikasi]` / `[Ditolak]`
--     oleh Finance/Director YANG BUKAN penginputnya (empat mata) — status HANYA
--     lewat sm_transition (mesin #40 `payment_adjustment`);
--   * refund MENGURANGI Total Bersih; alih jasa dicatat sebagai riwayat dengan
--     nominalnya tetapi NETRAL terhadap total (uang pindah layanan, bukan
--     masuk/keluar).
--
-- Gate: +1 tabel (208→209), +1 prefix PAD (48→49), +1 mesin (39→40), nol event.
-- ============================================================================

-- 1. Registry prefix — house rule #1.
INSERT INTO entity_prefix (prefix, entity_name, module) VALUES
    ('PAD', 'Penyesuaian Pembayaran (refund / alih jasa) — Payment History', 'M5 (Payment History)');

-- 2. Mesin #40 `payment_adjustment`.
INSERT INTO sm_machines (name, initial_state, auto_computed, flags) VALUES
    ('payment_adjustment', '[Menunggu Verifikasi]', false, '{}');
INSERT INTO sm_terminal_states (machine, state) VALUES
    ('payment_adjustment', '[Terverifikasi]'),
    ('payment_adjustment', '[Ditolak]');
-- require_lead=false: gerbangnya peran (Finance/Director) + empat mata,
-- ditegakkan domain (paymenthistory.verifikasiPenyesuaian), bukan level.
INSERT INTO sm_edges (machine, from_state, to_state, require_lead) VALUES
    ('payment_adjustment', '[Menunggu Verifikasi]', '[Terverifikasi]', false),
    ('payment_adjustment', '[Menunggu Verifikasi]', '[Ditolak]',       false);

-- 3. Tabel.
CREATE TABLE client_payment_adjustments (
    id                varchar(32)   NOT NULL PRIMARY KEY,          -- PAD-YYYYMM-NNNN
    client_id         varchar(32)   NOT NULL,
    jenis             varchar(16)   NOT NULL,                      -- 'refund' | 'alih_jasa'
    tanggal           date          NOT NULL,
    nominal           numeric(15,2) NOT NULL,
    sales_pic_id      varchar(64)   NULL,                          -- snapshot clients.sales_pic_id saat input
    catatan           varchar(500)  NOT NULL,
    bukti             varchar(255)  NULL,
    status            varchar(32)   NOT NULL DEFAULT '[Menunggu Verifikasi]',
    alasan_tolak      varchar(500)  NULL,
    diputus_oleh      varchar(64)   NULL,
    diputus_pada      timestamptz   NULL,
    created_at        timestamptz   NOT NULL DEFAULT now(),
    created_by        varchar(64)   NOT NULL,
    CONSTRAINT fk_cpa_client FOREIGN KEY (client_id) REFERENCES clients (id),
    CONSTRAINT ck_cpa_jenis CHECK (jenis IN ('refund', 'alih_jasa')),
    CONSTRAINT ck_cpa_nominal CHECK (nominal > 0),
    CONSTRAINT ck_cpa_catatan CHECK (btrim(catatan) <> ''),
    CONSTRAINT ck_cpa_status CHECK (status IN ('[Menunggu Verifikasi]', '[Terverifikasi]', '[Ditolak]')),
    CONSTRAINT ck_cpa_tolak CHECK (status <> '[Ditolak]' OR btrim(coalesce(alasan_tolak, '')) <> ''),
    CONSTRAINT ck_cpa_empat_mata CHECK (diputus_oleh IS NULL OR diputus_oleh <> created_by)
);
CREATE INDEX idx_cpa_client ON client_payment_adjustments (client_id);

COMMENT ON TABLE client_payment_adjustments IS
  'Payment History (Yulianti 2026-11-25): refund & alih jasa per klien — satu-satunya jenis '
  'pembayaran tanpa sumber data lain. Input Finance/Director, verifikasi empat mata lewat '
  'mesin #40 payment_adjustment. Jenis lain diturunkan dari transactions/payment_verifications/'
  'installments/renewal_requests saat dibaca (paymenthistory.ts).';

-- 4. RLS — cermin `transactions_select` (akses role yang SUDAH ada untuk uang
--    klien): read-all, divisi Finance, pemilik klien (Sales PIC / AM / PIC
--    komisi), Lead divisi pemilik klien, Head/SPV Sales. Tulis hanya lewat
--    domain (service-role): authenticated SELECT saja.
REVOKE ALL ON public.client_payment_adjustments FROM anon;
REVOKE ALL ON public.client_payment_adjustments FROM authenticated;
GRANT SELECT ON public.client_payment_adjustments TO authenticated;
ALTER TABLE public.client_payment_adjustments ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_payment_adjustments_select ON public.client_payment_adjustments
    FOR SELECT TO authenticated
USING (jwt_can_read_all()
       OR created_by = jwt_employee_id()
       OR jwt_division() = 'Finance'
       OR private.jwt_owns_client(client_id)
       OR (jwt_is_lead() AND private.jwt_division_owns_client(client_id))
       OR (jwt_is_lead() AND jwt_division() = 'Sales'));
