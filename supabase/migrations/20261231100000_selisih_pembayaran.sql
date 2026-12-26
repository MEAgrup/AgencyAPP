-- ============================================================================
-- SELISIH PEMBAYARAN — "Apakah transaksi ini perlu ditagihkan kembali?"
-- (Permintaan Syifa, Finance, email 1 Des 2026;
--  keputusan docs/decisions/2026-12-02-selisih-pembayaran-tidak-ditagih.md)
--
-- Masalah: setiap selisih kecil (transfer kurang Rp 1.000, potongan biaya
-- admin bank, pembulatan) membuat transaksi tidak pernah mencapai [Lunas] dan
-- tinggal selamanya di Antrean Transaksi Belum Lunas (`finance.financeQueue`).
--
-- Solusi: Finance menjawab pertanyaan WAJIB di setiap verifikasi yang
-- nominalnya KURANG dari tagihan (sisa termin yang diverifikasi, atau sisa
-- transaksi bila tanpa termin):
--   * Ya    → perilaku lama (tetap di antrean, sisa tetap Amount Outstanding).
--   * Tidak → sisa tagihan itu dihapus-tagih: dicatat sebagai selisih
--             pembayaran, termin ditutup, dan transaksi mencapai [Lunas] bila
--             tidak ada lagi yang tersisa untuk ditagih.
--
-- KENAPA DUA KOLOM DI `payment_verifications`, BUKAN TABEL BARU.
-- Keputusan "tidak ditagih" lahir di event verifikasi itu sendiri, oleh orang
-- yang sama, pada detik yang sama. Log verifikasi sudah memuat ketiga hal yang
-- diminta dicatat: SIAPA (`verified_by`), KAPAN (`created_at`), dan — dengan
-- kolom baru — BERAPA (`selisih_tidak_ditagih`). Tabel terpisah hanya akan
-- menyalin `verified_by`/`created_at` ke tempat kedua yang bisa menyimpang.
-- Log ini append-only (tidak ada jalur UPDATE/DELETE di kode, RLS tidak punya
-- policy UPDATE/DELETE, dan trigger D-3 memagari bulan tertutup), jadi
-- keputusan ini otomatis ikut imutabel. Nol tabel, nol prefix, nol mesin.
--
-- Uang yang benar-benar diterima TIDAK berubah: `amount` tetap nominal yang
-- masuk, jadi Σ amount (Amount Verified, Total Pembayaran di Payment History,
-- komisi pro-rata, tutup buku) tetap angka kas yang sebenarnya.
-- ============================================================================

ALTER TABLE payment_verifications
    ADD COLUMN perlu_ditagih_kembali boolean NULL,
    ADD COLUMN selisih_tidak_ditagih numeric(15,2) NULL;

COMMENT ON COLUMN payment_verifications.perlu_ditagih_kembali IS
  'Jawaban Finance atas "Apakah transaksi ini perlu ditagihkan kembali?". NULL = '
  'pertanyaan tidak relevan (nominal >= tagihan) atau verifikasi sebelum fitur ini. '
  'true = tetap ditagih (perilaku lama). false = sisa tagihan tidak ditagih ulang.';
COMMENT ON COLUMN payment_verifications.selisih_tidak_ditagih IS
  'Selisih (tagihan - nominal diterima) yang diputuskan TIDAK ditagih ulang. Hanya '
  'terisi bila perlu_ditagih_kembali = false. Diputuskan oleh verified_by pada created_at.';

-- Selisih ada PERSIS ketika jawabannya "Tidak" — tidak ada baris "Tidak" tanpa
-- nominal, dan tidak ada nominal selisih yang menempel pada jawaban lain.
-- Ditulis tanpa perbandingan yang bisa bernilai NULL: CHECK yang hasilnya NULL
-- dianggap LULUS oleh Postgres, jadi `selisih > 0` saja akan meloloskan
-- ("Tidak", NULL).
ALTER TABLE payment_verifications
    ADD CONSTRAINT ck_payver_selisih CHECK (
        CASE
            WHEN perlu_ditagih_kembali IS NOT DISTINCT FROM false
                THEN selisih_tidak_ditagih IS NOT NULL AND selisih_tidak_ditagih > 0
            ELSE selisih_tidak_ditagih IS NULL
        END
    );

-- Rekap Selisih Pembayaran (per bulan TANGGAL DITERIMA — sumbu bulan yang sama
-- dengan tutup buku D-3) hanya membaca baris ber-selisih.
CREATE INDEX idx_payver_selisih_received_date
    ON payment_verifications (received_date)
    WHERE selisih_tidak_ditagih IS NOT NULL;
