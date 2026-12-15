import { describe, expect, it } from 'vitest';
import {
  formatNomorSpk, hariTanggalPanjang, kunciPeriodeNomorSpk, nomorSpkDraft, romawiBulan, tanggalPanjang, uraiTanggal,
} from './nomor';
import { normalisasiPersen, persenKontrak, rupiahKontrak, senKeRupiahBulat, terbilang } from './terbilang';

describe('terbilang', () => {
  const tabel: [number | bigint, string][] = [
    [0, 'nol'], [1, 'satu'], [7, 'tujuh'], [10, 'sepuluh'], [11, 'sebelas'], [12, 'dua belas'],
    [15, 'lima belas'], [19, 'sembilan belas'], [20, 'dua puluh'], [21, 'dua puluh satu'], [99, 'sembilan puluh sembilan'],
    [100, 'seratus'], [101, 'seratus satu'], [110, 'seratus sepuluh'], [111, 'seratus sebelas'],
    [200, 'dua ratus'], [999, 'sembilan ratus sembilan puluh sembilan'],
    [1000, 'seribu'], [1001, 'seribu satu'], [1500, 'seribu lima ratus'], [2000, 'dua ribu'],
    [10_000, 'sepuluh ribu'], [11_000, 'sebelas ribu'], [100_000, 'seratus ribu'], [200_000, 'dua ratus ribu'],
    [1_000_000, 'satu juta'], [1_500_000, 'satu juta lima ratus ribu'], [7_200_000, 'tujuh juta dua ratus ribu'],
    [10_800_000, 'sepuluh juta delapan ratus ribu'], [18_000_000, 'delapan belas juta'],
    [25_000_000, 'dua puluh lima juta'], [50_000_000, 'lima puluh juta'], [250_000_000, 'dua ratus lima puluh juta'],
    [1_000_000_000, 'satu miliar'], [1_250_000_000, 'satu miliar dua ratus lima puluh juta'],
    [2_001_001_001n, 'dua miliar satu juta seribu satu'],
    [1_000_000_000_000n, 'satu triliun'],
  ];
  it.each(tabel)('%s → %s', (n, kata) => expect(terbilang(n)).toBe(kata));

  it('menolak desimal, negatif, NaN, dan nilai di luar kolom uang', () => {
    expect(() => terbilang(1.5)).toThrow();
    expect(() => terbilang(-1)).toThrow();
    expect(() => terbilang(-1n)).toThrow();
    expect(() => terbilang(Number.NaN)).toThrow();
    expect(() => terbilang(10n ** 15n)).toThrow();
  });

  it('format rupiah kontrak (03 §4)', () => {
    expect(rupiahKontrak(18_000_000n)).toBe('Rp18.000.000 (delapan belas juta rupiah)');
    expect(rupiahKontrak(1_500_000n)).toBe('Rp1.500.000 (satu juta lima ratus ribu rupiah)');
  });

  it('sen → rupiah bulat; pecahan sen dan ≤ 0 → null', () => {
    expect(senKeRupiahBulat(1_800_000_000n)).toBe(18_000_000n);
    expect(senKeRupiahBulat(150n)).toBeNull();
    expect(senKeRupiahBulat(0n)).toBeNull();
  });

  it('persen kontrak', () => {
    expect(persenKontrak('2')).toBe('2% (dua persen)');
    expect(persenKontrak('4')).toBe('4% (empat persen)');
    expect(persenKontrak('2.5')).toBe('2,5% (dua koma lima persen)');
    expect(persenKontrak('2,05')).toBe('2,05% (dua koma nol lima persen)');
    expect(persenKontrak('100')).toBe('100% (seratus persen)');
    expect(normalisasiPersen('2,50')).toBe('2,5');
    expect(normalisasiPersen('101')).toBeNull();
    expect(normalisasiPersen('abc')).toBeNull();
    expect(normalisasiPersen('')).toBeNull();
  });
});

describe('nomor SPK & tanggal', () => {
  it('romawi I–XII', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(romawiBulan)).toEqual(
      ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']);
    expect(() => romawiBulan(0)).toThrow();
    expect(() => romawiBulan(13)).toThrow();
  });

  it('format persis {urut}/JS/ADM-MEA/SPK/{romawi}/{tahun}', () => {
    expect(formatNomorSpk(1, 12, 2026)).toBe('1/JS/ADM-MEA/SPK/XII/2026');
    expect(formatNomorSpk(37, 1, 2027)).toBe('37/JS/ADM-MEA/SPK/I/2027');
    expect(nomorSpkDraft(12, 2026)).toBe('[nomor urut]/JS/ADM-MEA/SPK/XII/2026');
    expect(() => formatNomorSpk(0, 1, 2027)).toThrow();
  });

  it('kunci urutan konstan: tidak ada reset tahunan maupun bulanan', () => {
    // Tidak ada reset (keputusan pemilik 15 Des 2026): kunci sama untuk semua bulan & tahun.
    expect(kunciPeriodeNomorSpk(12, 2026)).toBe('GLOBAL');
    expect(kunciPeriodeNomorSpk(1, 2027)).toBe('GLOBAL');
    expect(kunciPeriodeNomorSpk(3, 2099)).toBe(kunciPeriodeNomorSpk(12, 2026));
    expect('GLOBAL'.length).toBe(6); // id_sequences.period char(6)
  });

  it('tanggal panjang & hari', () => {
    expect(tanggalPanjang('2026-12-20')).toBe('20 Desember 2026');
    expect(hariTanggalPanjang('2026-12-21')).toBe('Senin, 21 Desember 2026');
    expect(hariTanggalPanjang('2027-01-01')).toBe('Jumat, 1 Januari 2027');
    expect(uraiTanggal('2026-02-30')).toBeNull();
    expect(uraiTanggal('')).toBeNull();
  });
});
