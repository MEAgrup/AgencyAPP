/**
 * Fixture "Klien Wellness A" (PRD §7, disamarkan — K9). Angka bertanda "uji"
 * tidak ada di sampel dan sengaja dipilih agar tes menyentuh cabang tertentu;
 * angka lain persis §7.1.
 *
 * Toko sampai 24 Nov 2026 (TikTok 25), iklan sampai 25 Nov. Siklus 1 Des 2026 –
 * 28 Feb 2027. Strategi berstatus Draft (QC-14) dan target pengunjung 162.256 ×3
 * (kesalahan deck manual lama, QC-1).
 */
import { KONFIG_V1 } from './konfig';
import type { BrandDeckInput, InputBulan, InputIsian, InputSkuBulan } from './types';

/** Pembulatan Laporan PDT (`persen5`, laporan.ts:84). */
const persen5 = (v: number): number => Math.round(v * 100_000) / 100_000;

const creators = (n1jt: number, total: number): number[] => [
  ...Array.from({ length: n1jt }, () => 1_500_000),
  ...Array.from({ length: total - n1jt }, () => 100_000),
];

const sku = (skuId: string, nama: string, gmv: number, biaya: number | null, roas: number | null, kuadran: InputSkuBulan['kuadran'] = 'evaluasi'): InputSkuBulan => ({
  skuId,
  platformProductId: `pp-${skuId}`,
  nama,
  gmv,
  pengunjung: Math.round(gmv / 600), // uji
  pesanan: Math.round(gmv / 120_000), // uji
  cvr: persen5(Math.round(gmv / 120_000) / Math.round(gmv / 600)), // = Laporan PDT produk.top[].cvr Shopee
  kuadran,
  biayaIklan: biaya,
  penjualanIklan: biaya !== null && roas !== null ? Math.round(biaya * roas) : null,
});

const SKU_OKT: InputSkuBulan[] = [
  sku('A', 'Produk A Patch Tidur', 101_861_912, 18_649_346, 5.45, 'bintang'),
  sku('B', 'Produk B', 23_501_400, 2_000_000, 7.7),
  sku('C', 'Produk C', 20_655_432, 1_500_000, 8.8),
  sku('A2', 'Produk A listing kedua', 17_078_375, 1_800_000, 7.46),
  sku('D', 'Produk D', 16_505_284, 1_200_000, 6.64),
  sku('E', 'Produk E Patch Perut', 15_432_051, 1_000_000, 8.11),
  sku('F', 'Produk F', 2_000_000, null, null, 'tidur'), // uji: 0,7% < ambang QC-7
];

// November (uji): semua SKU berjualan kecuali Produk E (QC-7) dan Produk F (di bawah ambang).
const SKU_NOV: InputSkuBulan[] = SKU_OKT.map((s) => ({
  ...s,
  gmv: s.skuId === 'E' || s.skuId === 'F' ? 0 : Math.round((s.gmv ?? 0) * 0.8),
}));

const shopee = (bulan: string, o: Partial<InputBulan>): InputBulan => ({
  bulan,
  sumber: { jenis: 'pdt_kiriman', ref: `shp-${bulan}` },
  hariData: 31,
  gmv: null,
  gmvTokopedia: null,
  pengunjungTokopedia: null,
  pesananTokopedia: null,
  pengunjung: null,
  pesanan: null,
  pembeli: null,
  pembeliBaru: null,
  cvr: null,
  gmvAffiliate: null,
  creatorGmv: null,
  iklan: null,
  kanal: {},
  metaCpas: null,
  sku: [],
  ...o,
});

const denganCvr = (b: InputBulan): InputBulan => ({
  ...b,
  cvr: b.pembeli !== null && b.pengunjung ? persen5(b.pembeli / b.pengunjung) : null,
});

export const SHOPEE_BULAN: InputBulan[] = [
  shopee('2026-08', {
    hariData: 31, gmv: 452_669_263, pesanan: 2_295, pengunjung: 325_987, gmvAffiliate: 92_557_541,
    iklan: { biaya: 56_131_195, penjualan: 421_185_876, klik: 300_000, tayangan: 9_300_000, pesanan: 2_000 },
    kanal: { shopee_ads: 421_185_876, affiliate: 92_557_541 },
  }),
  shopee('2026-09', {
    hariData: 30, gmv: 480_267_034, pesanan: 2_849, pengunjung: 249_910, gmvAffiliate: 97_622_312, creatorGmv: creators(27, 321),
    iklan: { biaya: 44_164_917, penjualan: 440_041_840, klik: 250_000, tayangan: 9_000_000, pesanan: 2_400 },
    kanal: { shopee_ads: 440_041_840, affiliate: 97_622_312 },
  }),
  shopee('2026-10', {
    hariData: 31, gmv: 275_432_577, pesanan: 1_329, pengunjung: 162_256, pembeli: 1_160, pembeliBaru: 570, gmvAffiliate: 62_643_487,
    creatorGmv: creators(17, 228), sku: SKU_OKT,
    iklan: { biaya: 41_056_434, penjualan: 260_706_088, klik: 200_000, tayangan: 8_060_000, pesanan: 1_200 },
    kanal: { shopee_ads: 260_706_088, affiliate: 62_643_487 },
  }),
  shopee('2026-11', {
    sumber: { jenis: 'pdt_fakta', ref: 'BATCH-SHP-NOV' },
    hariData: 24, gmv: 221_804_133, pesanan: 1_096, pengunjung: 144_512, gmvAffiliate: 29_058_050,
    creatorGmv: creators(8, 193), sku: SKU_NOV,
    // Sampel: iklan s.d. 25 Nov (38.490.426 / 224.466.335). Deck memotong semua sumber satu
    // channel ke tanggal yang sama (toko s.d. 24), dan fakta iklan PDT tidak bisa dipotong per
    // tanggal — jadi fixture memakai export iklan s.d. 24 (uji: 24/25 dari angka sampel).
    iklan: { biaya: 36_950_809, penjualan: 215_487_682, klik: 144_000, tayangan: 6_240_000, pesanan: 960 },
    kanal: { shopee_ads: 215_487_682, affiliate: 29_058_050 },
  }),
];

const tiktok = (bulan: string, o: Partial<InputBulan>): InputBulan => ({
  ...shopee(bulan, {}),
  sumber: { jenis: 'pdt_kiriman', ref: `tt-${bulan}` },
  ...o,
});

export const TIKTOK_BULAN: InputBulan[] = [
  tiktok('2026-08', {
    gmvAffiliate: 1_200_000, creatorGmv: creators(0, 12), // uji
    hariData: 31, gmv: 7_904_659, gmvTokopedia: 7_961_134, pengunjung: 40_000, pesanan: 120, pembeli: 110, pembeliBaru: 90,
    iklan: { biaya: 4_225_352, penjualan: 14_908_533, klik: 30_000, tayangan: 900_000, pesanan: 150 },
    kanal: { video: 1_669_475, live: 0, kartu_produk: 5_000_000 },
  }),
  tiktok('2026-09', {
    gmvAffiliate: 1_500_000, creatorGmv: creators(0, 15), // uji
    hariData: 30, gmv: 9_779_580, gmvTokopedia: 8_000_000, pengunjung: 42_000, pesanan: 140, pembeli: 125, pembeliBaru: 100,
    iklan: { biaya: 3_622_135, penjualan: 13_831_774, klik: 28_000, tayangan: 850_000, pesanan: 140 },
    kanal: { video: 2_621_437, live: 0, kartu_produk: 6_000_000 },
  }),
  tiktok('2026-10', {
    gmvAffiliate: 900_000, creatorGmv: creators(0, 9), // uji
    hariData: 31, gmv: 4_957_019, gmvTokopedia: 6_500_000, pengunjung: 30_000, pesanan: 70, pembeli: 65, pembeliBaru: 50,
    iklan: { biaya: 3_303_251, penjualan: 9_202_146, klik: 25_000, tayangan: 800_000, pesanan: 90 },
    kanal: { video: 1_914_981, live: 0, kartu_produk: 2_500_000 },
  }),
  tiktok('2026-11', {
    gmvAffiliate: 1_100_000, creatorGmv: creators(0, 11), // uji
    sumber: { jenis: 'pdt_fakta', ref: 'BATCH-TT-NOV' },
    hariData: 25, gmv: 5_143_211, gmvTokopedia: 4_907_755, pengunjung: 28_000, pesanan: 72, pembeli: 66, pembeliBaru: 52,
    iklan: { biaya: 3_060_651, penjualan: 10_898_763, klik: 22_000, tayangan: 700_000, pesanan: 95 },
    kanal: { video: 3_014_441, live: 0, kartu_produk: 1_800_000 },
  }),
];

export const TARGET_SHOPEE = [396_622_911, 475_947_493, 571_136_992];

export function fixtureKlienWellness(): BrandDeckInput {
  return {
    deckId: 'BDK-202611-0001',
    jenis: 'penuh',
    klien: { clientId: 'CLI-202601-0007', toko: 'Toko Wellness A' },
    kontrakId: 'CTR-202611-0003',
    periode: { mulai: '2026-12-01', akhir: '2027-02-28' },
    dirakitPada: '2026-11-26T10:00:00+07:00',
    channel: ['shopee', 'tiktok'],
    pdt: {
      shopee: {
        channel: 'shopee',
        adaBatchVerified120: true,
        batchTerbaruVerified: true,
        tanggalPotong: { toko: '2026-11-24', iklan: '2026-11-24', affiliate: '2026-11-24' },
        bulan: SHOPEE_BULAN.map(denganCvr),
        usulanPdt: [{ aksi: 'Pisahkan iklan Produk A ke kampanye sendiri', divisiTujuan: 'Ads', satuan: 'rupiah', targetNilai: 120_000_000, nilaiSekarang: 101_861_912 }],
      },
      tiktok: {
        channel: 'tiktok',
        adaBatchVerified120: true,
        batchTerbaruVerified: true,
        tanggalPotong: { toko: '2026-11-25', iklan: '2026-11-25', affiliate: '2026-11-25' },
        bulan: TIKTOK_BULAN.map(denganCvr),
        usulanPdt: [],
      },
    },
    strategi: {
      id: 'STG-202611-0002',
      versiNo: 1,
      status: 'Draft',
      disetujuiPada: null,
      namaBrand: 'Wellness A',
      kategoriUtama: 'Wellness',
      marginKotorPersen: 0.5,
      usp: ['Tidur nyenyak tanpa obat'],
      pantanganKlien: ['Tidak menyebut menyembuhkan penyakit'],
      slaKlienJam: 20,
      asetDariKlien: [],
      definisiBerhasil: { d30: 'Iklan Produk A terpisah', d60: 'ROAS kembali di atas 7', d90: 'GMV Shopee stabil di atas target' },
      growthThesis: 'Fokus Produk A dan creator untuk menaikkan GMV.',
      urutanEksekusiAlasan: 'Perbaiki efisiensi iklan dulu, baru tambah trafik.',
      reviewKlienFrekuensi: 'Setiap Senin',
      reviewKlienFormat: 'Rapat daring minggu pertama',
      visibilitas: {},
      channel: [
        {
          channel: 'Shopee', status: 'Eksisting',
          topSku: [{ nama: 'Produk A Patch Tidur', marginPersen: 0.55 }, { nama: 'Produk B', marginPersen: null }],
          kompetitor: [{
            nama: 'Kompetitor X', hargaSebanding: 89_000, isiKemasan: 10, satuan: 'lembar', rating: 4.8, terjualPerBulan: 5_000,
            aktivitas: ['live', 'affiliate'], tanggalPengamatan: '2026-11-20',
          }],
          ratingToko: 4.9,
          topKeyword: ['patch tidur', 'koyo perut'],
          celahKompetitor: 'Kompetitor belum aktif di video edukasi.',
        },
        { channel: 'TikTok Shop', status: 'Eksisting', topSku: [], kompetitor: [], ratingToko: null, topKeyword: [], celahKompetitor: null },
        { channel: 'Tokopedia', status: 'Eksisting', topSku: [], kompetitor: [], ratingToko: null, topKeyword: [], celahKompetitor: null },
      ],
      diagnosa: [
        { channel: 'Shopee', bottleneck: 'efisiensi_iklan', alasan: 'ROAS turun sejak Oktober.' },
        { channel: 'TikTok Shop', bottleneck: 'trafik', alasan: 'Video belum rutin.' },
      ],
      quickWin: [{ aksi: 'Rapikan judul produk utama', picDivisi: 'Store Operation', dampak: null }],
      prasyarat: [{ item: 'Akses Seller Center', deadline: '2026-12-03', picKlien: 'Pemilik toko' }],
      target: [
        ...TARGET_SHOPEE.map((v, i) => ({ channel: 'Shopee' as const, monthIndex: i + 1, metrik: 'gmv' as const, nilaiStretch: v, nilaiFloor: Math.round(v * 0.9) })),
        ...[15_000_000, 18_000_000, 21_000_000].map((v, i) => ({ channel: 'TikTok Shop' as const, monthIndex: i + 1, metrik: 'gmv' as const, nilaiStretch: v, nilaiFloor: Math.round(v * 0.9) })),
        ...[6_000_000, 7_000_000, 8_000_000].map((v, i) => ({ channel: 'Tokopedia' as const, monthIndex: i + 1, metrik: 'gmv' as const, nilaiStretch: v, nilaiFloor: Math.round(v * 0.9) })),
        ...[1, 2, 3].map((n) => ({ channel: 'Shopee' as const, monthIndex: n, metrik: 'pengunjung' as const, nilaiStretch: 162_256, nilaiFloor: null })),
      ],
      assumption: [{ teks: 'Stok aman untuk tiga bulan.' }],
      pillar: [
        { channel: 'Shopee', jenis: 'iklan', aksi: 'Pisahkan kampanye Produk A', target: null, urutan: 1 },
        { channel: 'Shopee', jenis: 'affiliate', aksi: 'Aktifkan kembali creator lama', target: null, urutan: 2 },
        { channel: 'TikTok Shop', jenis: 'konten', aksi: 'Video edukasi tiga kali seminggu', target: null, urutan: 1 },
        { channel: null, jenis: 'tidak_dikerjakan', aksi: 'Buka Lazada', target: 'Fokus dua channel dulu', urutan: 1 },
      ],
      ketergantungan: [{ id: 'KTG-1', item: 'Kirim sampel untuk creator', kapan: 'minggu pertama' }],
      resource: [
        { channel: 'Shopee', jenis: 'konten', jumlah: 20, satuan: 'video', nilai: null },
        { channel: 'Shopee', jenis: 'kol', jumlah: 30, satuan: 'affiliator', nilai: null },
        { channel: 'Shopee', jenis: 'kol', jumlah: 15, satuan: 'konten', nilai: null },
        { channel: 'Shopee', jenis: 'budget_iklan', jumlah: null, satuan: null, nilai: 45_000_000 },
        { channel: 'TikTok Shop', jenis: 'konten', jumlah: 12, satuan: 'video', nilai: null },
        { channel: 'TikTok Shop', jenis: 'live_vendor', jumlah: 40, satuan: 'jam', nilai: null },
      ],
      fase: [
        { urutan: 1, nama: 'Rapikan iklan', kriteriaLulus: 'ROAS di atas 7 dua minggu' },
        { urutan: 2, nama: 'Tambah trafik', kriteriaLulus: 'Pengunjung naik' },
        { urutan: 3, nama: 'Skala creator', kriteriaLulus: null },
      ],
      tanggalBesar: [{ tanggal: '2026-12-12', nama: 'Promo 12.12' }],
      risk: [
        { channel: 'Shopee', risiko: 'Stok Produk A habis', pic: 'Klien', mitigasi: 'Kirim stok dua minggu lebih awal', kemungkinan: 3, urutan: 1 },
        { channel: null, risiko: 'Persetujuan konten lambat', pic: 'Klien', mitigasi: 'Satu PIC persetujuan', kemungkinan: 2, urutan: 2 },
      ],
    },
    plan: [null, null, null],
    isian: [
      { id: 1, kunci: 'listing_grup', channel: 'shopee', nilai: [{ nama: 'Grup Produk A', platform_product_ids: ['pp-A', 'pp-A2'] }] },
      { id: 2, kunci: 'tanggal_kewajiban', channel: null, nilai: [{ ketergantungan_id: 'KTG-1', tanggal: '2026-12-07' }] },
    ],
    konfig: { versi: 1, nilai: { ...KONFIG_V1, kategori_wajib_klaim: [...KONFIG_V1.kategori_wajib_klaim] } },
  };
}

/** Varian `evaluasi` untuk uji rumus B6: siklus mulai November, target November 330.519.092. */
export function fixtureEvaluasiNovember(): BrandDeckInput {
  const f = fixtureKlienWellness();
  f.jenis = 'evaluasi';
  f.periode = { mulai: '2026-11-01', akhir: '2027-01-31' };
  f.channel = ['shopee'];
  f.strategi.target = [{ channel: 'Shopee', monthIndex: 1, metrik: 'gmv', nilaiStretch: 330_519_092, nilaiFloor: 300_000_000 }];
  return f;
}

/** Semua isian yang tampil ke klien (QC-17, keputusan 2026-11-26 m22-isian-wajib). */
export function denganIsianLengkap(f: BrandDeckInput): BrandDeckInput {
  let id = 100;
  const tambah = (kunci: InputIsian['kunci'], channel: 'shopee' | 'tiktok' | null, nilai: unknown): void => {
    f.isian.push({ id: id++, kunci, channel, nilai });
  };
  tambah('persona', null, [{ kelompok: 'Ibu muda', usia: '25-34', kota: 'Jabodetabek', pemicu: 'susah tidur' }]);
  tambah('lini_produk', 'shopee', [{ nama: 'Patch tidur', sku_ids: ['SKU-A'] }]);
  tambah('kutipan_ulasan', null, [1, 2, 3].map((i) => ({ teks: `Ulasan ${i}`, produk: 'Produk A', sumber: 'Shopee' })));
  tambah('pesan_utama', null, 'Tidur nyenyak tanpa obat');
  tambah('klaim_boleh', null, ['membantu relaksasi']);
  tambah('posisi_gmv_kategori', 'tiktok', { peringkat: [{ toko: 'Toko Wellness', posisi: 12 }], tanggal: '2026-11-20', sumber: 'Analitik Toko' });
  tambah('volume_kata_kunci', 'shopee', [{ keyword: 'patch tidur', volume: 12000 }, { keyword: 'koyo perut', volume: 8000 }]);
  tambah('langkah_berikutnya', null, [1, 2, 3].map((i) => ({ langkah: `Langkah ${i}`, tanggal: `2026-12-0${i}` })));
  return f;
}
