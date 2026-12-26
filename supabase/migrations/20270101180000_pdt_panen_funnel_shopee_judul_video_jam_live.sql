-- ============================================================================
-- PDT-PANEN-FUNNEL-JUDUL-JAM — kolom ekspor yang selama ini dibuang, dipanen
-- (keputusan `docs/decisions/2026-12-19-pdt-panen-funnel-shopee-judul-video-jam-live.md`,
-- arahan pemilik 2026-12-19).
--
-- KENAPA. Master Deck AM (M23) menampilkan `[perlu data]` untuk impresi produk
-- dan keranjang (slide 07), judul video terlaris (slide 16 / L4), jam LIVE
-- terbaik (slide 16 / L4) dan CTOR LIVE (L4). Pemeriksaan atas enam ekspor asli
-- yang pemilik kirim (Shopee `Produk dengan Performa Terbaik` Fim Motor Agu 2026;
-- TikTok Video/LIVE toko + afiliasi Avitaskin Agu 2026) membuktikan angka itu
-- ADA di berkas yang SUDAH diunggah AM tiap bulan — parser tidak memanennya.
--
-- Diverifikasi ke header ASLI, bukan ditebak dari nama:
--
--   shopee_parent_sku (baris parent, Kode Produk 22571212550)
--     'Produk Unik Dilihat'                                   = 197.314 → impresi_unik
--     'Produk Unik Diklik'                                    =  23.815 → klik_unik
--     'Pengunjung Produk (Menambahkan Produk ke Keranjang)'   =   4.910 → pengunjung_atc
--     'Dimasukkan ke Keranjang (Produk)'                      =  11.108 → atc (kolom lama, selalu NULL)
--
--   tt_live (bidanku.afita, 2026/08/31/ 08:00)
--     'Klik Produk' = 104 → klik_produk · 'Pesanan Dibayar' = 4 → pesanan
--     'CTOR' berkas = 3,85% = 4 ÷ 104 — CTOR = Pesanan Dibayar ÷ Klik Produk,
--     jadi yang disimpan dua penyusunnya (bisa dijumlah lintas sesi), bukan
--     persentase per sesi yang tidak bisa dirata-rata dengan benar.
--
-- `impresi_unik` BUKAN `impresi`: `impresi` memuat 'Jumlah Produk Dilihat'
-- (tayangan, 768.556 pada baris yang sama) — 3,9× lebih besar. `pengunjung_atc`
-- BUKAN `atc`: yang pertama ORANG, yang kedua UNIT. Kolom terpisah membuat
-- keduanya mustahil tertukar (alasan yang sama `20261128010000`).
--
-- `waktu_posting` sesi LIVE TikTok mulai terisi dengan anggapan jam di ekspor
-- Seller Center TikTok = WIB (disetujui pemilik 2026-12-19) — nol perubahan
-- skema untuk itu, kolomnya sudah ada.
--
-- Semua kolom baru NULLABLE dan OPSIONAL di registry: `shopee_parent_sku` dan
-- `tt_live` modul `wajib`, jadi ekspor lama yang tidak membawanya jatuh ke
-- `sebagian`, bukan `gagal` (alasan sama `20261123010000`).
--
-- Nol backfill di sini. `PDT_PARSER_VERSI` naik 10 → 11 (kode), jadi tick
-- reparse G1-11 memproses ulang batch lama yang paket mentahnya masih ada;
-- batch yang paketnya sudah dipurge tetap NULL sampai diunggah ulang.
-- ============================================================================

ALTER TABLE public.pdt_fact_sku_period
    ADD COLUMN impresi_unik   integer NULL,
    ADD COLUMN klik_unik      integer NULL,
    ADD COLUMN pengunjung_atc integer NULL;

COMMENT ON COLUMN public.pdt_fact_sku_period.impresi_unik IS
  'Shopee "Produk Unik Dilihat" — orang yang melihat produk ini. Konsumen: Master Deck slide 07 '
  '(langkah Impresi produk, dijumlah lintas produk). BUKAN impresi ("Jumlah Produk Dilihat", tayangan).';
COMMENT ON COLUMN public.pdt_fact_sku_period.klik_unik IS
  'Shopee "Produk Unik Diklik" — orang yang mengklik produk ini. Konsumen: Master Deck slide 07 '
  '(rasio klik produk = klik_unik ÷ impresi_unik).';
COMMENT ON COLUMN public.pdt_fact_sku_period.pengunjung_atc IS
  'Shopee "Pengunjung Produk (Menambahkan Produk ke Keranjang)" — ORANG yang memasukkan produk ini '
  'ke keranjang. Konsumen: Master Deck slide 07 (langkah Tambah ke keranjang). BUKAN atc, yang '
  'memuat "Dimasukkan ke Keranjang (Produk)" (UNIT).';

ALTER TABLE public.pdt_fact_content
    ADD COLUMN judul   text    NULL,
    ADD COLUMN pesanan integer NULL;

COMMENT ON COLUMN public.pdt_fact_content.judul IS
  'Judul/caption konten: TikTok "Informasi Video" (tt_video), "Video name" (tt_affiliate_video). '
  'Konsumen: Master Deck slide 16 & L4 (video terlaris / perlu dievaluasi). Tampilan saja, bukan kunci.';
COMMENT ON COLUMN public.pdt_fact_content.pesanan IS
  'Sesi LIVE TikTok: "Pesanan Dibayar". Konsumen: Master Deck L4 (CTOR LIVE = Σ pesanan ÷ Σ klik_produk).';

UPDATE pdt_parser_modul
   SET kolom_dipanen = ARRAY[
         'Kode Produk','Kode Variasi','SKU Induk',
         'Total Penjualan (Pesanan Dibuat) (IDR)','Penjualan (Pesanan Siap Dikirim) (IDR)',
         'Jumlah Produk Dilihat','Produk Diklik',
         'Tingkat Konversi (Pesanan yang Dibuat)','Tingkat Pesanan Berulang (Pesanan Dibuat)',
         'Pengunjung Produk (Kunjungan)',
         'Produk','Produk (Pesanan Dibuat)','Produk (Pesanan Siap Dikirim)',
         'Pesanan Dibuat','Pesanan Siap Dikirim',
         'Produk Unik Dilihat','Produk Unik Diklik',
         'Pengunjung Produk (Menambahkan Produk ke Keranjang)','Dimasukkan ke Keranjang (Produk)'
       ],
       kolom_opsional = ARRAY[
         'Pengunjung Produk (Kunjungan)',
         'Produk','Produk (Pesanan Dibuat)','Produk (Pesanan Siap Dikirim)',
         'Pesanan Dibuat','Pesanan Siap Dikirim',
         'Produk Unik Dilihat','Produk Unik Diklik',
         'Pengunjung Produk (Menambahkan Produk ke Keranjang)','Dimasukkan ke Keranjang (Produk)'
       ]
 WHERE kode = 'shopee_parent_sku';

UPDATE pdt_parser_modul
   SET kolom_dipanen = ARRAY[
         'ID Kreator','Waktu Live','Durasi','GMV dari LIVE (Rp)','Produk Terjual','Penonton','CTOR','Kreator',
         'Klik Produk','Pesanan Dibayar'
       ],
       kolom_opsional = ARRAY['Penonton','CTOR','Kreator','Klik Produk','Pesanan Dibayar']
 WHERE kode = 'tt_live';

-- Gerbang CI — nol perubahan struktural (lima ADD COLUMN nullable + dua UPDATE registry):
--   public base tables : nol tabel baru
--   entity_prefix      : nol prefix baru
--   sm_machines        : nol lifecycle baru
--   notif_events       : nol event notifikasi baru
