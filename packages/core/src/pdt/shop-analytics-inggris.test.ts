/**
 * Ekspor Analitik toko berbahasa Inggris (2026-12-22). HEADER_INGGRIS disalin dari
 * `pdt_file.kolom_baru` batch produksi #102/#153. Bentuk tanggal/angka BELUM pernah
 * dilihat di produksi — tes menjaga semua bentuk yang diterima DAN kegagalan bernamanya.
 */
import { describe, expect, it } from 'vitest';
import { detectPdtModule } from './detect';
import { ekstrakBarisShopDailyTiktok } from './fakta';
import { kanonkanHeaderAoa, temukanBarisHeader } from './header';
import { PDT_KOLOM_ALIAS, PDT_MODULES } from './modules';
import { validasiKolomWajib } from './parsestatus';
import { parseTiktokShopAnalytics } from './rekonsiliasi';
import { angkaShopAnalyticsInggris, terjemahkanShopAnalyticsInggris } from './shop-analytics-inggris';

const HEADER_INGGRIS = [
  'GMV', 'Orders', 'Customers', 'Items sold', 'Refunds', 'SKU orders', 'Gross revenue', 'Page views', 'Visitors',
  'Conversion rate', 'Product impressions', 'Unique product impressions', 'Product clicks', 'Unique clicks', 'AOV',
  'Creator LIVE-attributed GMV', 'Creator LIVE GMV', 'Creator LIVE indirect GMV', 'Linked account LIVE-attributed GMV',
  'Seller LIVE GMV', 'Seller LIVE indirect GMV', 'Product card GMV', 'Creator video-attributed GMV',
  'Creator video GMV', 'Creator video indirect GMV', 'Linked account video-attributed GMV', 'Seller video GMV',
  'Seller video indirect GMV',
];
const HEADER_TOKOPEDIA = ['GMV', 'Orders', 'Customers', 'Items sold', 'Refunds', 'SKU orders', 'Page views', 'Visitors', 'Conversion rate', 'Gross revenue'];
const TIKTOK = PDT_MODULES.filter((m) => m.platform === 'tiktok');

/** [gmv, pesanan, visitors, klik] → baris selebar header; kolom lain '0'. */
const isi = (label: string, gmv: string, pesanan: string, visitors: string, cr = '1.50%'): string[] => [
  label,
  ...HEADER_INGGRIS.map((k) => ({ GMV: gmv, Orders: pesanan, 'SKU orders': pesanan, Visitors: visitors, 'Conversion rate': cr, 'Product clicks': '12', Refunds: '-' })[k] ?? '0'),
];

function berkas(tanggal: readonly string[], judulHarian: string[] | null = ['Daily data']): string[][] {
  return [
    ['Overview'],
    ['', ...HEADER_INGGRIS],
    isi('Total', '1,234,567', '1,050', '13,564'),
    [],
    ...(judulHarian ? [judulHarian] : []),
    ['Date', ...HEADER_INGGRIS],
    ...tanggal.map((t, i) => isi(t, `${i + 1},000`, '3', '1,200')),
  ];
}

/** Jalur `bangunSatuPreviewBerkas` (`@cdps/domain`): terjemah → kanonkan → cari header. */
function lewatkan(aoa: readonly (readonly unknown[])[]) {
  const m = PDT_MODULES.find((x) => x.kode === 'tt_shop_analytics')!;
  const alias: Record<string, string[]> = {};
  for (const a of PDT_KOLOM_ALIAS) if (a.modulKode === m.kode) (alias[a.kolomKanonik] ??= []).push(a.alias);
  const t = terjemahkanShopAnalyticsInggris(aoa);
  const kanon = kanonkanHeaderAoa(t.aoa, [...m.kolomDipanen], alias);
  const barisHeader = temukanBarisHeader(kanon, m.kolomDipanen, m.barisHeaderHint);
  return { ...t, kanon, barisHeader, gagal: validasiKolomWajib(kanon[barisHeader - 1], m.kolomDipanen, alias) };
}

const MINGGU_ISO = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
const pecah = (d: string): string[] => d.split('-');

describe('deteksi ekspor Inggris', () => {
  it('Analitik toko TikTok ⇒ tepat tt_shop_analytics, tidak ambigu dengan versi Tokopedia', () => {
    const r = detectPdtModule(berkas(MINGGU_ISO), TIKTOK);
    expect(r).toMatchObject({ kode: 'tt_shop_analytics', ambiguous: false });
  });

  it('Tokopedia ⇒ tepat tt_shop_analytics_tokopedia', () => {
    expect(detectPdtModule([['', ...HEADER_TOKOPEDIA]], TIKTOK)).toMatchObject({ kode: 'tt_shop_analytics_tokopedia', ambiguous: false });
  });
});

describe('terjemahkanShopAnalyticsInggris', () => {
  it.each<[string, (d: string) => string]>([
    ['ISO', (d) => d],
    ['DD/MM/YYYY', (d) => `${pecah(d)[2]}/${pecah(d)[1]}/${pecah(d)[0]}`],
    ['MM/DD/YYYY', (d) => `${pecah(d)[1]}/${pecah(d)[2]}/${pecah(d)[0]}`],
    ['M/D/YY', (d) => `${Number(pecah(d)[1])}/${Number(pecah(d)[2])}/${pecah(d)[0].slice(2)}`],
    ['Mon D, YYYY', (d) => `${pecah(d)[1] === '11' ? 'Nov' : 'Dec'} ${Number(pecah(d)[2])}, ${pecah(d)[0]}`],
  ])('tanggal %s ⇒ kolom wajib lengkap, ringkasan benar, tujuh hari terbaca di tanggal yang benar', (_nama, bentuk) => {
    const h = lewatkan(berkas(MINGGU_ISO.map(bentuk)));
    expect(h).toMatchObject({ inggris: true, hariTerbaca: 7, gagal: [] });
    expect(parseTiktokShopAnalytics(h.kanon, h.barisHeader)).toEqual({ gmv: 1_234_567, pesanan: 1050 });
    const harian = ekstrakBarisShopDailyTiktok(h.kanon);
    expect(harian.map((b) => b.tanggal)).toEqual(MINGGU_ISO);
    expect(harian[1]).toMatchObject({ gmv: 2000, pesanan: 3, pengunjung: 1200, produkDiklik: 12, cr: 0.015 });
    expect(harian[1].refund).toBeNaN(); // '-' tetap NaN (G1-03), bukan 0
  });

  it('minggu yang SEMUA tanggalnya bermakna ganda (1–7 Des) tetap dibaca lewat urutan yang rapat', () => {
    const minggu = [1, 2, 3, 4, 5, 6, 7].map((d) => `2026-12-0${d}`);
    for (const f of [(d: string) => `12/${d.slice(8)}/2026`, (d: string) => `${d.slice(8)}/12/2026`]) {
      expect(ekstrakBarisShopDailyTiktok(lewatkan(berkas(minggu.map(f))).kanon).map((b) => b.tanggal)).toEqual(minggu);
    }
  });

  it('penanda blok harian tidak wajib ada, dan "Data harian" yang sudah ada tidak digandakan', () => {
    for (const judul of [null, ['Data harian']]) {
      expect(ekstrakBarisShopDailyTiktok(lewatkan(berkas(MINGGU_ISO, judul)).kanon)).toHaveLength(7);
    }
  });

  it('tanggal tidak terbaca ATAU satu tanggal ambigu ⇒ hariTerbaca 0 (pemanggil menggagalkan), tidak menebak', () => {
    expect(terjemahkanShopAnalyticsInggris(berkas(['Monday', 'Tuesday'])).hariTerbaca).toBe(0);
    expect(terjemahkanShopAnalyticsInggris(berkas(['05/12/2026'])).hariTerbaca).toBe(0);
  });

  it('berkas berbahasa Indonesia tidak disentuh (referensi sama)', () => {
    const aoa = [['', 'GMV', 'Pesanan SKU', 'Pengunjung'], ['Total nilai', '11.628.840', '443', '13.564']];
    const h = terjemahkanShopAnalyticsInggris(aoa);
    expect(h.inggris).toBe(false);
    expect(h.aoa).toBe(aoa);
  });
});

describe('angkaShopAnalyticsInggris', () => {
  it.each<[unknown, unknown]>([
    ['11,628,840', 11628840], ['11.628.840', 11628840], ['Rp11,628,840.50', 11628840.5], ['Rp 1.234,5', 1234.5],
    ['1,234', 1234], ['26250', 26250], ['0.005', 0.005], ['12.5', 12.5], ['3.25%', 0.0325], ['1.234%', 0.01234],
    ['-1,234', -1234], ['(1,234)', -1234], ['-', '-'], ['N/A', 'N/A'], ['', ''], [42, 42],
  ])('%s ⇒ %s', (masuk, keluar) => {
    const h = angkaShopAnalyticsInggris(masuk);
    if (typeof keluar === 'number') expect(h).toBeCloseTo(keluar, 10);
    else expect(h).toBe(keluar);
  });
});
