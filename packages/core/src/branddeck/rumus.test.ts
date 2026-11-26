import { describe, expect, it } from 'vitest';
import { angka, hitunganPendek, kanonis, persen, perubahanPersen, rasio, rupiahPendek, tokenAngka, variasiFormat } from './format';
import { KONFIG_V1, parseKonfig } from './konfig';
import {
  bagi,
  bulanDeck,
  bulatAtas,
  efisiensiTersirat,
  hariDalamBulan,
  hitungUlang,
  lajuDibutuhkan,
  pendorongPerlu,
  perubahan,
  statAffiliate,
  statusTarget,
  tumbuh,
} from './rumus';

describe('rumus §5', () => {
  it('rumus 1: perubahan; lama 0 atau kosong → null (aturan rumah #7)', () => {
    expect(perubahan(110, 100)).toBeCloseTo(0.1);
    expect(perubahan(5, 0)).toBeNull();
    expect(perubahan(null, 5)).toBeNull();
    expect(bagi(1, 0)).toBeNull();
  });

  it('rumus 4: sisa hari 0 → null', () => {
    expect(lajuDibutuhkan(300, 100, 30, 20)).toBe(20);
    expect(lajuDibutuhkan(300, 100, 30, 30)).toBeNull();
  });

  it('rumus 5: ambang aman 0,95 dan berisiko 0,80', () => {
    expect(statusTarget(0.95, KONFIG_V1)).toBe('aman');
    expect(statusTarget(0.9499, KONFIG_V1)).toBe('berisiko');
    expect(statusTarget(0.8, KONFIG_V1)).toBe('berisiko');
    expect(statusTarget(0.79, KONFIG_V1)).toBe('meleset');
    expect(statusTarget(null, KONFIG_V1)).toBeNull();
  });

  it('rumus 6/7/8 atas angka §7.2', () => {
    const proy = (221_804_133 / 24) * 30;
    expect(Math.round(tumbuh(proy, 0.1, 1) as number)).toBe(304_980_683);
    expect(pendorongPerlu(571_136_992, 275_432_577, 162_256)).toBe(336_455);
    expect(pendorongPerlu(396_622_911, 275_432_577, 1_329)).toBe(1_914);
    expect(pendorongPerlu(100, 100, 0)).toBeNull();
    expect((efisiensiTersirat(396_622_911, 260_706_088 / 275_432_577, (38_490_426 / 25) * 30) as number).toFixed(2)).toBe('8.13');
  });

  it('bulatAtas tidak menaikkan bilangan bulat persis yang tergeser titik-mengambang', () => {
    expect(bulatAtas(3.0000000000004)).toBe(3);
    expect(bulatAtas(3.2)).toBe(4);
  });

  it('rumus 13: creator beromzet, ≥ Rp1 jt, porsi terbesar', () => {
    expect(statAffiliate([0, 500_000, 1_000_000, 2_500_000])).toEqual({ beromzet: 3, beromzet1jt: 2, terbesar: 2_500_000, total: 4_000_000 });
    expect(statAffiliate(null)).toBeNull();
  });

  it('§2.3.2 baseline / tiga bulan / berjalan dari tanggal potong toko', () => {
    expect(bulanDeck('2026-11-24')).toEqual({ baseline: '2026-10', tigaBulan: ['2026-08', '2026-09', '2026-10'], berjalan: '2026-11' });
    expect(bulanDeck('2026-11-30')).toEqual({ baseline: '2026-11', tigaBulan: ['2026-09', '2026-10', '2026-11'], berjalan: null });
    expect(bulanDeck('2027-01-05').tigaBulan).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(hariDalamBulan('2028-02')).toBe(29);
  });

  it('hitungUlang mengenali setiap bentuk komponen', () => {
    expect(hitungUlang({ pembilang: 3, penyebut: 4 })).toBe(0.75);
    expect(hitungUlang({ pembilang: 30, penyebut: 15, pengali: 30 })).toBe(60);
    expect(hitungUlang({ baru: 120, lama: 100, hariBaru: 24, hariLama: 31 })).toBeCloseTo(0.2);
    expect(hitungUlang({ baruPersen: 0.03, lamaPersen: 0.02 })).toBeCloseTo(0.01);
    expect(hitungUlang({ target: 100, porsiIklan: 0.5, biayaDitahan: 10 })).toBe(5);
    expect(hitungUlang({ target: 100, realisasi: 40, sisaHari: 6 })).toBe(10);
    expect(hitungUlang({ kontribusi: 0.4 })).toBeUndefined();
  });
});

describe('format §2.11.5', () => {
  it('bentuk tampil Indonesia', () => {
    expect(rupiahPendek(275_432_577)).toBe('Rp275,4 jt');
    expect(rupiahPendek(1_234_000_000)).toBe('Rp1,2 M');
    expect(hitunganPendek(162_256)).toBe('162,3 rb');
    expect(hitunganPendek(6_021)).toBe('6.021');
    expect(persen(0.0375)).toBe('3,75%');
    expect(persen(0.37)).toBe('37,0%');
    expect(perubahanPersen(0.04)).toBe('+4,0%');
    expect(perubahanPersen(-0.401)).toBe('−40,1%');
    expect(rasio(5.8318)).toBe('5,83');
    expect(angka(233_649)).toBe('233.649');
  });

  it('token angka dan kanonisasi QC-11', () => {
    expect(tokenAngka('naik +4,0% ke Rp275,4 jt, 1,96× laju; 233.649 pengunjung.')).toEqual(['+4,0%', 'Rp275,4 jt', '1,96×', '233.649']);
    expect(tokenAngka('Produk B6 dan F-1')).toEqual(['1']);
    expect(kanonis('Rp275,4 jt')).toBe('275,4jt');
    expect(kanonis('−26,5%')).toBe('-26,5%');
    expect(variasiFormat(-0.265, 'persen')).toEqual(expect.arrayContaining(['-26,5%', '26,5%']));
  });
});

describe('konfig v1 (OA-1..OA-9)', () => {
  it('nilai bawaan persis §5', () => {
    expect(parseKonfig(JSON.parse(JSON.stringify(KONFIG_V1)))).toEqual(KONFIG_V1);
    expect(KONFIG_V1).toMatchObject({ qc_umur_data_maks_hari: 7, qc_stok_kontribusi_min: 0.01, peran_pahlawan_min: 0.15, peran_pahlawan_maks: 3, a3_sku_maks: 6, pertumbuhan_target_usulan: 0.2 });
  });

  it('konfig rusak ditolak', () => {
    expect(() => parseKonfig(null)).toThrow();
    expect(() => parseKonfig({ ...KONFIG_V1, status_aman: 'x' })).toThrow();
    expect(() => parseKonfig({ ...KONFIG_V1, status_berisiko: 0.99 })).toThrow();
    expect(() => parseKonfig({ ...KONFIG_V1, a3_sku_maks: 6.5 })).toThrow();
  });
});
