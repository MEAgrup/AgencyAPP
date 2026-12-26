/**
 * M23 — fixture sumber deck: toko TikTok "Alpha Digital" (worked example CDPS),
 * November 2026 dengan pembanding Oktober dan tren empat bulan. Angkanya meniru
 * deck acuan (GMV Rp110,4 jt, 731 pesanan, ROI 6,50×) supaya hasil rakit bisa
 * dibandingkan berdampingan dengan deck tim.
 *
 * Laporan PDT dibentuk seperlunya (hanya bagian yang dibaca `isiDariSumber`)
 * lalu di-cast — fixture ini menguji PEMETAAN, bukan perakit PDT.
 */
import type { PdtLaporanTiktok } from '../pdt/laporan';
import type { LaporanPdt, StrategiRingkas, SumberDeck } from './sumber';
import type { ModeDeck } from './types';

interface Ringkas {
  gmv: number;
  pesanan: number;
  pengunjung: number;
  cvr: number;
  biaya: number | null;
  gmvIklan: number | null;
  gmvLive: number | null;
  jamLive: number | null;
  kreator: [number, number] | null;
  video: number | null;
}

function laporan(awal: string, r: Ringkas, mingguan = false): LaporanPdt {
  const l = {
    schema: 'cdps.pdt.laporan.tiktok.v1',
    platform: 'tiktok',
    clientPlatformId: 1,
    periodeAwalBulan: awal,
    jenisPeriode: mingguan ? 'mingguan' : 'bulanan',
    generatedAt: '2026-12-01T00:00:00.000Z',
    kpi: { gmv: r.gmv, pesanan: r.pesanan, pengunjung: r.pengunjung, cvr: r.cvr, barangPerPengunjung: 1.4, kedalaman: 'sedang' },
    harian: null,
    kanal: mingguan
      ? { gmvTotal: r.gmv, items: [], lengkap: false }
      : {
          gmvTotal: r.gmv,
          lengkap: true,
          items: [
            { kode: 'live', label: 'LIVE', gmv: Math.round(r.gmv * 0.575), persen: 0.575 },
            { kode: 'video', label: 'Video', gmv: Math.round(r.gmv * 0.349), persen: 0.349 },
            { kode: 'kartu_produk', label: 'Kartu Produk', gmv: Math.round(r.gmv * 0.076), persen: 0.076 },
          ],
        },
    iklan: r.biaya === null || r.gmvIklan === null ? null : { biaya: r.biaya, gmv: r.gmvIklan, roas: Math.round((r.gmvIklan / r.biaya) * 100) / 100, items: [], lengkap: true },
    live: r.gmvLive === null || r.jamLive === null ? null : { sesi: 60, gmv: r.gmvLive, vv: 120000, jam: r.jamLive, gmvPerSesi: r.gmvLive / 60, gmvPerJam: Math.round(r.gmvLive / r.jamLive) },
    video: r.video === null ? null : { total: r.video, gmv: Math.round(r.gmv * 0.209), vv: 900000, likes: 1, dibagikan: 1, klikProduk: 31050, gmvPerVideo: 1, vvPerVideo: 1 },
    produk: mingguan
      ? null
      : {
          distribusi: null,
          topAksi: [],
          relatif: null,
          top: [
            { namaProduk: 'Alpha Cream 5% 15g', platformProductId: 'p1', gmv: 52_000_000, klik: 9000, traffic: null, impresi: null, ctr: null, cvr: 0.052, kuadran: 'bintang' },
            { namaProduk: 'Alpha Serum Flek 20ml', platformProductId: 'p2', gmv: 31_000_000, klik: 6000, traffic: null, impresi: null, ctr: null, cvr: 0.041, kuadran: 'hidden_gem' },
            { namaProduk: 'Alpha Sunscreen SPF50', platformProductId: 'p3', gmv: 9_000_000, klik: 4000, traffic: null, impresi: null, ctr: null, cvr: 0.012, kuadran: 'tidur' },
          ],
        },
    afiliasi: r.kreator === null ? null : { totalKreator: r.kreator[0], produktif: r.kreator[1], gmv: Math.round(r.gmv * 0.14), pesanan: 100, aov: 150000, jumlahLive: 3, jumlahVideo: 70, kontribusi: 0.14 },
    kreator: r.kreator === null ? null : { top: [{ handle: 'nadia.glow', gmv: 5e6, gmvLive: 0, gmvVideo: 5e6, pesanan: 30, aov: 1, jumlahLive: 0, jumlahVideo: 4 }, { handle: '@rina.skin', gmv: 3e6, gmvLive: 0, gmvVideo: 3e6, pesanan: 20, aov: 1, jumlahLive: 0, jumlahVideo: 2 }], totalKreator: r.kreator[0], kontribusiTop: 0.5 },
    sesiLive: r.gmvLive === null ? null : { top: [{ platformContentId: 's1', creatorHandle: null, akunToko: true, waktuPosting: '2026-11-25 19:02:00', durasiDetik: 7200, vv: 5000, gmv: 4_200_000, gmvPerJam: 2_100_000, pengikutBaru: 10, klikProduk: 300 }], totalSesi: 60, kontribusiTop: 0.07 },
    kampanye: r.biaya === null ? null : {
      top: [
        { sumber: 'tt_gmv_max', kampanyeId: 'k1', label: 'GMV Max — Cream 5%', biaya: r.biaya * 0.7, gmv: (r.gmvIklan ?? 0) * 0.8, roas: 7.4, tayangan: 1, klik: 1, pesanan: 400, ctr: null, cpc: null },
        { sumber: 'tt_gmv_max', kampanyeId: 'k2', label: 'GMV Max — Serum', biaya: r.biaya * 0.3, gmv: (r.gmvIklan ?? 0) * 0.2, roas: 4.3, tayangan: 1, klik: 1, pesanan: 120, ctr: null, cpc: null },
      ],
      totalKampanye: 2, tanpaHasil: 0, biayaTanpaHasil: null,
    },
    promo: null,
    layanan: null,
    tahap: mingguan
      ? null
      : {
          fokus: null, konversiTotal: { nilai: null }, belanjaTotal: null, blok: [],
          funnel: [
            { kode: 'impresi', label: 'Impresi produk', nilai: null, lolos: null, lolosDari: null, catatan: null },
            { kode: 'klik', label: 'Klik ke halaman produk', nilai: 24000, lolos: null, lolosDari: null, catatan: null },
            { kode: 'pengunjung', label: 'Pengunjung toko', nilai: r.pengunjung, lolos: null, lolosDari: null, catatan: null },
            { kode: 'atc', label: 'Add to Cart', nilai: 2100, lolos: null, lolosDari: null, catatan: null },
            { kode: 'pesanan', label: 'Pesanan', nilai: r.pesanan, lolos: null, lolosDari: null, catatan: null },
          ],
        },
    tokopedia: null,
  };
  return l as unknown as PdtLaporanTiktok;
}

const NOV: Ringkas = { gmv: 110_400_000, pesanan: 731, pengunjung: 16_800, cvr: 0.0436, biaya: 18_600_000, gmvIklan: 120_900_000, gmvLive: 63_500_000, jamLive: 118.6, kreator: [4100, 50], video: 98 };
const OKT: Ringkas = { gmv: 111_500_000, pesanan: 745, pengunjung: 17_500, cvr: 0.0452, biaya: 15_000_000, gmvIklan: 116_850_000, gmvLive: 66_000_000, jamLive: 70, kreator: [3900, 46], video: 91 };

export const STRATEGI_CONTOH: StrategiRingkas = {
  kategori: 'Skincare',
  usp: ['Diformulasikan dokter', 'Tanpa merkuri'],
  pantangan: ['klaim menyembuhkan', 'kata "hilangkan flek"'],
  reviewFrekuensi: 'Mingguan',
  ratingToko: 4.7,
  kompetitor: [
    { nama: 'Glow Lab', harga: 89000, rating: 4.8, terjualPerBulan: 12000, aktivitas: ['Owner ikut LIVE', 'Flash sale mingguan'] },
    { nama: 'Derma Co', harga: 129000, rating: 4.6, terjualPerBulan: 4000, aktivitas: [] },
  ],
  kataKunci: ['krim flek hitam', 'serum flek'],
  quickWin: ['Thumbnail & judul baru', 'Skrip host LIVE'],
  pilar: ['Program 100 afiliator'],
  fase: ['Foundation', 'Optimization', 'Scaling'],
  risiko: [{ risiko: 'GMV hanya bergantung pada iklan', mitigasi: 'Bangun LIVE dan afiliasi', kemungkinan: 3 }],
  kontenPerBulan: 30,
  kolPerBulan: 70,
  budgetIklanPerBulan: 16_000_000,
  tanggalBesar: [{ tanggal: '2026-12-12', nama: '12.12' }],
  skuMargin: [{ nama: 'Cream 5%', margin: 0.45 }, { nama: 'Sabun Wajah', margin: 0.22 }, { nama: 'Toner', margin: null }],
  marginKotor: 0.4,
};

export function sumberContoh(mode: ModeDeck = 'monthly'): SumberDeck {
  if (mode === 'weekly') {
    const mg = (gmv: number): Ringkas => ({ gmv, pesanan: Math.round(gmv / 151000), pengunjung: 4000, cvr: 0.044, biaya: null, gmvIklan: null, gmvLive: null, jamLive: null, kreator: null, video: null });
    return {
      mode,
      platform: 'tiktok',
      klien: { nama: 'Alpha Digital', am: 'Sari Dewi', platformLabel: 'TikTok Shop', kanalAktif: ['TikTok Shop', 'Shopee'] },
      periode: { mulai: '2026-11-23', selesai: '2026-11-29' },
      laporan: laporan('2026-11-23', mg(27_400_000), true),
      pembanding: laporan('2026-11-16', mg(25_100_000), true),
      tren: [
        { label: '09/11', gmv: 24_000_000, biayaIklan: null, roi: null, gmvLivePerJam: null },
        { label: '16/11', gmv: 25_100_000, biayaIklan: null, roi: null, gmvLivePerJam: null },
        { label: '23/11', gmv: 27_400_000, biayaIklan: null, roi: null, gmvLivePerJam: null },
      ],
      strategi: STRATEGI_CONTOH,
      kontrakBulan: 3,
    };
  }
  return {
    mode,
    platform: 'tiktok',
    klien: { nama: 'Alpha Digital', am: 'Sari Dewi', platformLabel: 'TikTok Shop', kanalAktif: ['TikTok Shop', 'Shopee'] },
    periode: { mulai: '2026-11-01', selesai: '2026-11-30' },
    laporan: laporan('2026-11-01', NOV),
    pembanding: laporan('2026-10-01', OKT),
    tren: [
      { label: 'Agu', gmv: 75_000_000, biayaIklan: 8_400_000, roi: 8.98, gmvLivePerJam: 940_000 },
      { label: 'Sep', gmv: 96_100_000, biayaIklan: 11_100_000, roi: 8.43, gmvLivePerJam: 900_000 },
      { label: 'Okt', gmv: 111_500_000, biayaIklan: 15_000_000, roi: 7.79, gmvLivePerJam: 942_857 },
      { label: 'Nov', gmv: 110_400_000, biayaIklan: 18_600_000, roi: 6.5, gmvLivePerJam: 535_413 },
    ],
    strategi: STRATEGI_CONTOH,
    kontrakBulan: 3,
    tambahan: {
      videoTop: [
        { handle: 'bidan.rina', gmv: 6_400_000, vv: 80_300, akunToko: false, judul: 'Kok bisa dibilang mirip lele?! Simak yuk bund #alphadigital' },
        { handle: 'alphadigital.id', gmv: 5_100_000, vv: 12_400, akunToko: true, judul: 'Rutinitas pagi 3 langkah' },
        { handle: 'mama.kinan', gmv: 3_900_000, vv: 9_600, akunToko: false, judul: null },
        { handle: null, gmv: 2_200_000, vv: null, akunToko: false },
        { handle: '@glow.dita', gmv: 1_800_000, vv: 5_100, akunToko: false },
      ],
      medianVvToko: 1_240.5,
      checkout: null,
      funnelProduk: null,
      videoEvaluasi: [
        { judul: 'Unboxing paket glow series', vv: 18_200 },
        { judul: null, vv: 9_400 },
      ],
      live: { ctor: 0.0385, slot: { mulaiJam: 18, gmvPerJam: 612_500, sesi: 14 } },
      // Sengaja BUKAN Rp2,8 jt: itu angka ilustrasi templat, dan tes memastikan angka templat tidak bocor.
      refund: { kini: 3_300_000, lalu: 2_200_000 },
      afiliatorBaru: 37,
    },
  };
}

/** Sumber tanpa data sama sekali: klien baru, belum ada batch PDT maupun Strategi. */
export function sumberKosong(mode: ModeDeck = 'onboarding'): SumberDeck {
  return {
    mode,
    platform: 'shopee',
    klien: { nama: 'Toko Baru', am: null, platformLabel: 'Shopee', kanalAktif: ['Shopee'] },
    periode: { mulai: '2026-11-01', selesai: '2026-11-30' },
    laporan: null,
    pembanding: null,
    tren: [],
    strategi: null,
    kontrakBulan: null,
  };
}

/**
 * Sumber deck Lite: toko Shopee kecil yang disamarkan ("Toko Contoh"), empat
 * bulan Agu–Nov 2026. Angkanya karangan; bentuknya meniru berkas contoh tim
 * (omzet naik tajam lewat iklan) supaya hasil rakit bisa dibandingkan.
 */
export function sumberLiteContoh(platform: 'shopee' | 'tiktok' = 'shopee'): SumberDeck {
  const bln = (gmv: number, pesanan: number, pengunjung: number, biaya: number, gmvIklan: number): Ringkas => ({
    gmv, pesanan, pengunjung, cvr: pesanan / pengunjung, biaya, gmvIklan, gmvLive: null, jamLive: null, kreator: null, video: null,
  });
  // awal, KPI, refund, batal, klik iklan, tayangan iklan, produk iklan
  const angka: [string, Ringkas, number, number, number, number, number][] = [
    ['2026-08-01', bln(2_000_000, 40, 500, 700_000, 1_800_000), 100_000, 4, 450, 30_000, 8],
    ['2026-09-01', bln(5_000_000, 100, 1_600, 2_100_000, 4_900_000), 250_000, 8, 1_800, 90_000, 8],
    ['2026-10-01', bln(8_000_000, 160, 2_500, 3_000_000, 7_800_000), 400_000, 13, 2_900, 150_000, 8],
    ['2026-11-01', bln(16_000_000, 320, 6_400, 6_400_000, 15_400_000), 800_000, 26, 6_000, 300_000, 8],
  ];
  const lap = (a: string, r: Ringkas): LaporanPdt => ({ ...laporan(a, r), platform } as unknown as LaporanPdt);
  const bulan = angka.map(([awal, r, refund, batal, klikIklan, tayanganIklan, produkIklan]) => ({
    awal, laporan: lap(awal, r), refund, batal, penyebutBatal: r.pesanan, klikIklan, tayanganIklan, produkIklan,
  }));
  return {
    mode: 'lite',
    platform,
    klien: { nama: 'Toko Contoh', am: 'Sari Dewi', platformLabel: platform === 'shopee' ? 'Shopee' : 'TikTok Shop', kanalAktif: ['Shopee'] },
    periode: { mulai: '2026-11-01', selesai: '2026-11-30' },
    laporan: bulan[3].laporan,
    pembanding: bulan[2].laporan,
    tren: [],
    strategi: { ...STRATEGI_CONTOH, kategori: 'Perlengkapan rumah', kataKunci: ['rak dapur susun', 'gantungan baju lipat'] },
    kontrakBulan: 3,
    lite: {
      bulan,
      produk: [
        { nama: 'Rak Dapur Susun 3 Tingkat', unit: [5, 34, 35], gmv: 3_200_000, gmvLalu: 3_000_000, pengunjung: 1_400, pesanan: 33 },
        { nama: 'Gantungan Baju Lipat', unit: [7, 14, 23], gmv: 1_800_000, gmvLalu: 1_100_000, pengunjung: 900, pesanan: 21 },
        { nama: 'Botol Minum 1 Liter', unit: [3, 14, 24], gmv: 1_700_000, gmvLalu: 1_000_000, pengunjung: 640, pesanan: 23 },
        { nama: 'Kotak Bekal Sekat', unit: [2, 1, 35], gmv: 1_600_000, gmvLalu: 60_000, pengunjung: 700, pesanan: 34 },
        { nama: 'Sapu Lipat', unit: [12, 5, 14], gmv: 700_000, gmvLalu: 250_000, pengunjung: 60, pesanan: 13 },
      ],
      spk: { layanan: ['Traffic Marketplace Basic'], nomorSpk: null },
    },
  };
}
