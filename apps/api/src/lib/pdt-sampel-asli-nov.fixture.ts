/**
 * Fixture SAMPEL ASLI tim assessment (2026-11-12, satu klien Shopee, periode Okt 2026) —
 * DIPERKECIL dan DIANONIMKAN untuk `pdt-sampel-asli-nov.test.ts`.
 *
 * Yang DIPERTAHANKAN persis dari berkas asli (itulah yang diuji):
 *  - baris header, urutan kolom, ejaan dan huruf besar/kecilnya (termasuk sel kosong dan
 *    judul ganda di Video Overview, serta tiga judul Meta berhuruf kecil);
 *  - bentuk berkas: BOM UTF-8 + LF di CSV, header 2 lapis + blok "Kunjungan - Sumber
 *    Penonton - …" di Video, sheet "Raw Data Report" + baris RINGKASAN tanpa `Minggu`/`Nama
 *    kampanye` di Meta, sel nilai kosong ('') untuk baris tanpa pembelian;
 *  - format angka: "Rp18.450.000", ribuan bertitik berakhiran nol ("14.380"), persen berkoma
 *    dalam kutip ("12,40%"), "6d", angka desimal titik di AMS ("14210400.84883"), ROI "--";
 *  - kuirk data: nama kampanye berspasi ganda, baris kampanye×iklan×minggu kembar, belanja 0
 *    dengan nilai pembelian > 0, Σ GMV kreator = Σ GMV produk.
 *
 * Yang DIGANTI: seluruh angka (sintetis tapi konsisten — Σ sumber penonton = total, baris
 * ringkasan Meta = Σ baris detail), nama kampanye/iklan/kreator/produk, ID, dan User Id.
 * Nama klien tidak muncul di mana pun.
 */

export const NAMA_META = '[meta] && 2026 Oktober Klien A - 01 && Klien A && 2026-10-01.xlsx';
export const NAMA_AFF_KREATOR = '[aff]-Creator && SP && 2026 Oktober Klien A - 01 && Klien A && 2026-10-01.csv';
export const NAMA_AFF_PRODUK = '[aff]-Product && SP && 2026 Oktober Klien A - 01 && Klien A && 2026-10-01.csv';
export const NAMA_VIDEO = '[bisnis]-Video && SP && 2026 Oktober Klien A - 01 && Klien A && 2026-10-01.csv';

/** Meta Ads Manager (CPAS), sheet "Raw Data Report" — sel angka NUMERIK (seperti ekspor asli), sel kosong ''. */
export const META_SHEET = 'Raw Data Report';
export const META_HEADER = [
  'Minggu', 'Nama kampanye', 'Nama iklan', 'Jumlah yang dibelanjakan (IDR)',
  'Nilai Konversi Pembelian Khusus untuk item bersama', 'ROAS pembelian khusus untuk item bersama',
  'Pembelian dengan item bersama', 'Frekuensi', 'Impresi', 'Klik tautan', 'CTR (rasio klik tayang tautan)',
  'Tampilan konten dengan item bersama', 'CPM (Biaya Per 1.000 Tayangan)', 'CPC (biaya per klik tautan)',
  'Penambahan ke keranjang belanja dengan item bersama',
  'Nilai konversi penambahan ke keranjang belanja khusus untuk item bersama', 'Awal pelaporan', 'Akhir pelaporan',
] as const;
const W1 = '2026-10-01 - 2026-10-07';
const W2 = '2026-10-08 - 2026-10-14';
/** Baris DETAIL (kampanye × iklan × minggu). */
export const META_DETAIL: readonly (readonly (string | number)[])[] = [
  [W2, 'Kampanye A', 'Iklan A1', 150000, 3000000, 20, 10, 3.1, 10000, 120, 1.2, 800, 15000, 1250, 90, 30000000, '2026-10-08', '2026-10-14'],
  // kembar kampanye×iklan×minggu dengan baris di atas, nilai pembelian kosong
  [W2, 'Kampanye A', 'Iklan A1', 50000, '', '', '', 1.2, 3000, 20, 0.66666667, 50, 16666.66666667, 2500, 4, 900000, '2026-10-08', '2026-10-14'],
  // belanja 0 tapi nilai pembelian > 0 (atribusi tertunda) — nama berspasi ganda seperti aslinya
  [W2, 'Kampanye  B', 'Iklan B1', 0, 500000, '', 2, 0, 0, '', '', 26, '', '', 2, 550000, '2026-10-08', '2026-10-14'],
  [W1, 'Kampanye A', 'Iklan A2', 200000, 2500000, 12.5, 8, 2.5, 15000, 150, 1, 700, 13333.33333333, 1333.33333333, 80, 20000000, '2026-10-01', '2026-10-07'],
  [W1, 'Kampanye  B', 'Iklan B1', 100000, 1200000, 12, 4, 1.1, 25000, 380, 1.52, 460, 4000, 263.15789474, 40, 14000000, '2026-10-01', '2026-10-07'],
  [W1, 'Kampanye C', 'Iklan C1', 30000, '', '', '', 1.3, 3500, 30, 0.85714286, 6, 8571.42857143, 1000, '', '', '2026-10-01', '2026-10-07'],
  [W1, 'Kampanye C', 'Iklan C2', 0, '', '', '', 0, 0, '', '', 3, '', '', '', '', '2026-10-01', '2026-10-07'],
];
/** Baris RINGKASAN akun — tanpa `Minggu` dan `Nama kampanye`, = Σ detail (persis berkas asli: baris ke-2). */
export const META_RINGKASAN: readonly (string | number)[] = [
  '', '', '', 530000, 7200000, 13.58490566, 24, 2.1, 56500, 700, 1.23893805, 2045, 9380.53097345, 757.14285714, 216, 65450000, '2026-10-01', '2026-10-31',
];

const BOM = '\uFEFF';

/** AMS Afiliasi — Performa Kreator (`[aff]-Creator`). */
export const AFF_KREATOR_CSV = BOM + [
  'ID Affiliates,Nama Affiliate,Username Affiliate,Omzet Penjualan(Rp),Produk Terjual,Pesanan,Clicks,Estimasi Komisi(Rp),ROI,Total Pembeli,Pembeli Baru',
  '20000000001,Mitra Media,mitra_media.id,12450000,46,45,610,512034.32,24.3,45,31',
  '20000000002,kreator satu,kreator_satu,7820000,29,28,3120,625600.18,12.5,28,20',
  '20000000003,Video Belanja,video_belanja_id,3910000,15,14,98,13685.5,285.7,14,9',
  '20000000004,Toko Ibu🤲☀️,toko_ibu,1374250.5,5,5,402,109940.0586,12.5,5,4',
  '20000000005,Kreator Lima,kreator_lima,129000,1,1,0,5160,25.0,1,1',
].join('\n');

/** AMS Afiliasi — Performa Produk (`[aff]-Product`). Baris terakhir: komisi 0, ROI "--" (persis aslinya). */
export const AFF_PRODUK_CSV = BOM + [
  'Kode Item,Nama Item,Harga(Rp),Omzet Penjualan(Rp),Produk Terjual,Pesanan,Clicks,Estimasi Komisi(Rp),ROI,Total Pembeli,Pembeli Baru',
  '30000000001,Sandal Pria Model A,388356,14210400.84883,42,41,2777,903464.8661,15.7,40,31',
  '30000000002,Sandal Pria Model B,264718,9031618.65117,40,39,1671,357005.1925,25.3,39,30',
  '30000000003,Sandal Anak Model C,223696,2335043,13,12,301,5950,392.4,12,9',
  '30000000004,Sandal Wanita Model D,132050,106188,1,1,27,0,--,1,0',
].join('\n');

/** Shopee Video Overview (`[bisnis]-Video`) — 32 baris, struktur PERSIS aslinya. */
export const VIDEO_CSV = BOM + [
  ",,Transaksi – Tinjauan,,,,,,,,,,,,,,,Kunjungan - Performa,,,,,,Kunjungan - Sumber Penonton - Semua Sumber Penonton,,,,,,,Konversi - Performa,,,,,,,,,,,Konversi - Alur Konversi,,,,,,,,Interaksi,,,,",
  "Periode Data,User Id,Penjualan(Pesanan Dibuat),Penjualan(Pesanan Siap Dikirim),Penjualan dari Pembeli Baru(Pesanan Dibuat),Penjualan dari Pembeli Baru(Pesanan Siap Dikirim),Penjualan dari Pembeli Lama(Pesanan Dibuat),Penjualan dari Pembeli Lama(Pesanan Siap Dikirim),Pesanan(Pesanan Dibuat),Pesanan(Pesanan Siap Dikirim),Produk Terjual(Pesanan Dibuat),Produk Terjual(Pesanan Siap Dikirim),Nilai Penjualan per Pesanan(Pesanan Dibuat),Nilai Penjualan per Pesanan(Pesanan Siap Dikirim),Penjualan per Pembeli(Pesanan Dibuat),Penjualan per Pembeli(Pesanan Siap Dikirim),,Durasi Rata-rata Menonton/Jumlah Video,Penonton,Ditonton,Penonton Efektif (Menonton >3 detik),Video dengan Produk,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,Persentase Klik,Pembeli(Pesanan Dibuat),Pembeli(Pesanan Siap Dikirim),Pesanan per Klik(Pesanan Dibuat),Pesanan per Klik(Pesanan Siap Dikirim),Tambah ke Keranjang,Penjualan per mil(Pesanan Dibuat),Penjualan per mil(Pesanan Siap Dikirim),Video Berpendapatan(Pesanan Dibuat),Video Berpendapatan(Pesanan Siap Dikirim),,Jumlah Produk Dilihat,Persentase Klik,Klik Produk,Persentase Pesanan(Pesanan Dibuat),Persentase Pesanan(Pesanan Siap Dikirim),Pesanan Dibuat,Pesanan Terkonfirmasi,,Suka,Share,Komentar,Pengikut Baru dari Video,Tingkat Video Selesai Ditonton",
  "01-10-2026 - 31-10-2026,10000001,Rp18.450.000,Rp16.920.500,Rp18.210.000,Rp16.680.500,Rp240.000,Rp240.000,61,55,63,57,Rp302.459,Rp307.645,Rp341.667,Rp338.410,,6d,6.240,14.380,5.610,21,,100%,100%,100%,14.380,6.240,5.610,,\"12,40%\",54,50,\"7,51%\",\"6,77%\",237,Rp1.283.032,Rp1.176.669,18,17,,4.590,\"17,69%\",812,\"7,51%\",\"6,77%\",61,55,,11,7,2,4,\"16,30%\"",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Kunjungan - Sumber Penonton - Toko Saya,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,4%,10%,2%,640,640,100,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Kunjungan - Sumber Penonton - Pencarian,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,13%,30%,11%,1.850,1.850,620,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Kunjungan - Sumber Penonton - Rekomendasi,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,19%,43%,22%,2.700,2.700,1.260,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Kunjungan - Sumber Penonton - Tab Live & Video,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,7%,15%,9%,950,950,520,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Kunjungan - Sumber Penonton - Beranda,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,0%,0%,0%,0,0,0,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Kunjungan - Sumber Penonton - Video Terkait Produk (Halaman Produk),,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,0%,0%,0%,30,30,14,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Kunjungan - Sumber Penonton - Lainnya,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,Rasio Video Ditonton,Rasio Penonton Video,Rasio Efektivitas Tayangan,Ditonton,Penonton,Penonton Efektif (Menonton >3 detik),,,,,,,,,,,,,,,,,,,,,,,,,",
  ",,,,,,,,,,,,,,,,,,,,,,,57%,1%,55%,8.210,70,3.096,,,,,,,,,,,,,,,,,,,,,,,,,",
].join('\n');
