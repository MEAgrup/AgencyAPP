import { describe, expect, it } from 'vitest';
import { hitungKolomDipanenBaru, kanonkanHeaderAoa, temukanBarisHeader } from './header';
import { detectPdtModule } from './detect';
import { PDT_KOLOM_ALIAS, PDT_MODULES } from './modules';
import { validasiKolomWajib } from './parsestatus';
import { ekstrakBarisShopDailyTiktok, ekstrakBarisShopDailyTokopedia } from './fakta';
import { parseTiktokShopAnalytics } from './rekonsiliasi';

describe('temukanBarisHeader (Rule 7 — dicari, bukan diasumsikan)', () => {
  it('hint yang sudah benar tetap dipakai', () => {
    const aoa = [['Kode Produk', 'GMV dari kreator', 'CTOR'], ['P1', '1000', '0.1']];
    expect(temukanBarisHeader(aoa, ['Kode Produk', 'GMV dari kreator'], 1)).toBe(1);
  });

  it('CSV iklan Shopee: header meleset satu baris dari hint — baris sungguhan menang', () => {
    const aoa = [
      ['ID Toko: 938284780'],
      ['Username: toko-a'],
      ['ID Toko', 'Periode', 'Kode Produk', 'Dilihat', 'Biaya'], // baris header sungguhan, di baris 3
      ['938284780', '01/07/2026 - 31/07/2026', 'P1', '100', '5000'],
    ];
    // hint PRD/PDT_MODULES untuk shopee_ads_cpc = 8 (jauh meleset dari sample kecil ini)
    expect(temukanBarisHeader(aoa, ['ID Toko', 'Periode', 'Kode Produk', 'Dilihat', 'Biaya'], 8)).toBe(3);
  });

  it('baris penanda seksi SEBELUM header sungguhan tidak menang (skornya nol)', () => {
    const aoa = [
      ['Pesanan Dibuat'], // penanda seksi — bukan header, nol nama kolom kanonik
      ['Tanggal', 'Total Penjualan (IDR)', 'Total Pesanan'],
      ['01/07/2026', '1000000', '10'],
    ];
    expect(temukanBarisHeader(aoa, ['Total Penjualan (IDR)', 'Total Pesanan'], 2)).toBe(2);
  });

  it('dua baris seri skornya — yang PALING DEKAT ke hint menang', () => {
    const aoa = [
      ['Kode Produk', 'GMV'], // baris 1, skor 2, jarak dari hint(3) = 2
      ['x', 'y'],
      ['Kode Produk', 'GMV'], // baris 3, skor 2, jarak dari hint(3) = 0 — menang
    ];
    expect(temukanBarisHeader(aoa, ['Kode Produk', 'GMV'], 3)).toBe(3);
  });

  it('tak satu pun baris punya nama kolom dikenal ⇒ kembali ke hint apa adanya', () => {
    const aoa = [['a', 'b'], ['c', 'd']];
    expect(temukanBarisHeader(aoa, ['Kode Produk'], 2)).toBe(2);
  });

  it('aoa kosong ⇒ hint apa adanya (tidak melempar)', () => {
    expect(temukanBarisHeader([], ['Kode Produk'], 5)).toBe(5);
  });

  it('kolomDikenal kosong ⇒ hint apa adanya (tidak ada dasar pencarian)', () => {
    const aoa = [['a', 'b']];
    expect(temukanBarisHeader(aoa, [], 1)).toBe(1);
  });
});

describe('hitungKolomDipanenBaru (Rule 8)', () => {
  it('menghitung kolom whitelist yang ditemukan (exact)', () => {
    const header = ['Kode Produk', 'GMV dari kreator', 'CTOR'];
    const hasil = hitungKolomDipanenBaru(header, ['Kode Produk', 'GMV dari kreator', 'Kolom Hantu']);
    expect(hasil.jumlahDipanen).toBe(2);
  });

  it('kolom whitelist yang ditemukan LEWAT ALIAS tetap dihitung', () => {
    const header = ['GMV LIVE penjual']; // alias lama untuk 'GMV dari LIVE akun tertaut'
    const hasil = hitungKolomDipanenBaru(header, ['GMV dari LIVE akun tertaut'], {
      'GMV dari LIVE akun tertaut': ['GMV LIVE penjual'],
    });
    expect(hasil.jumlahDipanen).toBe(1);
    expect(hasil.kolomBaru).toEqual([]); // alias dikenal — bukan kolom baru
  });

  it('kolomBaru: nama SAJA, bukan nilai — sel di luar whitelist/alias', () => {
    const header = ['Kode Produk', 'Kolom Rahasia Baru', ''];
    const hasil = hitungKolomDipanenBaru(header, ['Kode Produk']);
    expect(hasil.kolomBaru).toEqual(['Kolom Rahasia Baru']); // sel kosong dibuang
  });

  it('kolomBaru dedup dan mempertahankan urutan kemunculan', () => {
    const header = ['X', 'X', 'Y'];
    const hasil = hitungKolomDipanenBaru(header, []);
    expect(hasil.kolomBaru).toEqual(['X', 'Y']);
  });

  it('header kosong ⇒ jumlahDipanen 0, kolomBaru kosong', () => {
    const hasil = hitungKolomDipanenBaru([], ['Kode Produk']);
    expect(hasil).toEqual({ jumlahDipanen: 0, kolomBaru: [] });
  });
});

describe('kanonkanHeaderAoa + deteksi sadar-alias (2026-12-11, header ekspor versi baru)', () => {
  const modul = (kode: string) => PDT_MODULES.find((m) => m.kode === kode)!;
  const aliasModul = (kode: string): Record<string, string[]> => {
    const r: Record<string, string[]> = {};
    for (const a of PDT_KOLOM_ALIAS) if (a.modulKode === kode) (r[a.kolomKanonik] ??= []).push(a.alias);
    return r;
  };
  const kanonkan = (kode: string, aoa: unknown[][]) => {
    const m = modul(kode);
    return kanonkanHeaderAoa(aoa, [...m.kolomDipanen, ...(m.tandaTanganKolom.must ?? [])], aliasModul(kode));
  };

  it('shopee_shop_stats: "Total Penjualan(IDR)" dengan NBSP/tanpa spasi & "Total Penjualan (Rp)" → kanonik, lolos kolom wajib', () => {
    for (const varian of ['Total Penjualan(IDR)', 'Total Penjualan  (IDR)', 'Total Penjualan (Rp)']) {
      const aoa = kanonkan('shopee_shop_stats', [[varian, 'Total Pengunjung'], [1, 2]]);
      expect(aoa[0][0]).toBe('Total Penjualan (IDR)');
      expect(aoa[1]).toEqual([1, 2]);
    }
  });

  it('shopee_live: "Informasi Live Streaming" → "Informasi Streaming" dan modul terdeteksi', () => {
    const rows = [['Informasi Live Streaming', 'Waktu Mulai', 'Pengunjung', 'Penjualan (Pesanan Siap Dikirim)(Rp)']];
    expect(detectPdtModule(rows, PDT_MODULES.filter((m) => m.platform === 'shopee')).kode).toBe('shopee_live');
    const aoa = kanonkan('shopee_live', rows);
    const m = modul('shopee_live');
    expect(validasiKolomWajib(aoa[0], m.kolomDipanen, aliasModul('shopee_live'))).toEqual([]);
    expect(aoa[0][0]).toBe('Informasi Streaming');
  });

  it('shopee_live: "Informasi Livestream" (ekspor sejak Agustus 2026) → terdeteksi dan lolos kolom wajib', () => {
    // Urutan sel dari ekspor lama; judul kolom pertama dari `pdt_file.kolom_baru` produksi.
    const rows = [['Informasi Livestream', 'Waktu Mulai', 'Pengunjung', 'Penonton Terbanyak', 'Rata-rata Durasi Menonton',
      'Pesanan (COD Dibuat + non-COD Dibayar)', 'Penjualan (Pesanan Siap Dikirim)(Rp)']];
    expect(detectPdtModule(rows, PDT_MODULES.filter((m) => m.platform === 'shopee')).kode).toBe('shopee_live');
    const aoa = kanonkan('shopee_live', rows);
    expect(aoa[0][0]).toBe('Informasi Streaming');
    expect(validasiKolomWajib(aoa[0], modul('shopee_live').kolomDipanen, aliasModul('shopee_live'))).toEqual([]);
  });

  it('tt_shop_analytics: "Pelanggan"/"Jumlah pesanan" → "Pembeli"/"Pesanan" di header DAN baris Data harian', () => {
    const aoa = kanonkan('tt_shop_analytics', [
      ['GMV', 'Jumlah pesanan', 'Pelanggan'],
      ['10', '2', '1'],
      ['Data harian'],
      ['Tanggal', 'GMV', 'Jumlah pesanan', 'Pelanggan'],
    ]);
    expect(aoa[0]).toEqual(['GMV', 'Pesanan', 'Pembeli']);
    expect(aoa[3]).toEqual(['Tanggal', 'GMV', 'Pesanan', 'Pembeli']);
  });

  // Header dari `pdt_file.kolom_baru` batch produksi 102 (Desember 2026) — TikTok menulis dua
  // berkas ini dalam bahasa Inggris walau berkas lain di ZIP yang sama tetap Indonesia.
  const TOKO_EN = ['', 'GMV', 'Orders', 'Customers', 'Items sold', 'Refunds', 'SKU orders', 'Gross revenue', 'Page views',
    'Visitors', 'Conversion rate', 'Product impressions', 'Unique product impressions', 'Product clicks', 'Unique clicks',
    'AOV', 'Creator LIVE-attributed GMV', 'Creator LIVE GMV', 'Creator LIVE indirect GMV',
    'Linked account LIVE-attributed GMV', 'Seller LIVE GMV', 'Seller LIVE indirect GMV', 'Product card GMV',
    'Creator video-attributed GMV', 'Creator video GMV', 'Creator video indirect GMV',
    'Linked account video-attributed GMV', 'Seller video GMV', 'Seller video indirect GMV'];
  const TOKOPEDIA_EN = ['', 'GMV', 'Orders', 'Customers', 'Items sold', 'Refunds', 'SKU orders', 'Page views', 'Visitors',
    'Conversion rate', 'Gross revenue'];
  const isi = (header: readonly string[], awal: string): string[] => header.map((_, i) => (i === 0 ? awal : String(i * 10)));

  it.each([
    ['tt_shop_analytics', TOKO_EN, true],
    ['tt_shop_analytics_tokopedia', TOKOPEDIA_EN, false],
  ] as const)('%s berjudul Inggris: terdeteksi TEPAT satu modul, semua kolom lengkap, data harian terbaca', (kode, header, klik) => {
    for (const marker of ['Data harian', 'Daily data']) for (const tgl of ['Tanggal', 'Date']) {
      const rows = [
        ['Tanggal analisis: 30/11/2026–06/12/2026'], ['Ringkasan data'], [...header], isi(header, 'Total nilai'),
        [marker], [tgl, ...header.slice(1)], isi(header, '30/11/2026'), isi(header, '01/12/2026'),
      ];
      expect(detectPdtModule(rows, PDT_MODULES.filter((m) => m.platform === 'tiktok')).matches).toEqual([kode]);
      const aoa = kanonkan(kode, rows);
      expect(validasiKolomWajib(aoa[2], modul(kode).kolomDipanen, aliasModul(kode))).toEqual([]);
      if (kode === 'tt_shop_analytics') expect(parseTiktokShopAnalytics(aoa, 3)).toEqual({ gmv: 10, pesanan: 60 });
      const harian = kode === 'tt_shop_analytics' ? ekstrakBarisShopDailyTiktok(aoa) : ekstrakBarisShopDailyTokopedia(aoa);
      expect(harian.map((h) => h.tanggal)).toEqual(['2026-11-30', '2026-12-01']);
      expect(harian[0]).toMatchObject({ gmv: 10, pesanan: 20, pembeli: 30, produkTerjual: 40, refund: 50, pengunjung: klik ? 90 : 80, produkDiklik: klik ? 130 : null });
    }
  });

  it('alias TIDAK menimpa bila kolom kanonik sudah ada di baris yang sama', () => {
    const aoa = kanonkan('tt_shop_analytics', [['Pembeli', 'Pelanggan']]);
    expect(aoa[0]).toEqual(['Pembeli', 'Pelanggan']);
  });

  it('tt_ads_product_kampanye: "ID Kampanye" → terdeteksi + dikanonkan ke "ID Campaign"', () => {
    const rows = [['ID Kampanye', 'Nama kampanye', 'Biaya', 'Pesanan SKU', 'Pendapatan kotor', 'Anggaran harian']];
    expect(detectPdtModule(rows, PDT_MODULES.filter((m) => m.platform === 'tiktok')).matches).toContain('tt_ads_product_kampanye');
    expect(kanonkan('tt_ads_product_kampanye', rows)[0][0]).toBe('ID Campaign');
  });

  it('tanpa perubahan ⇒ referensi aoa yang sama', () => {
    const aoa = [['GMV', 'Pesanan']];
    expect(kanonkan('tt_shop_analytics', aoa)).toBe(aoa);
  });
});
