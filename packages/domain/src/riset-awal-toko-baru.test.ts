// LSEB-53 — Toko Baru: Omzet 3 bulan = jumlah GMV bulan yang ada datanya;
// bulan yang tidak ada dianggap 0.
import { describe, expect, it } from 'vitest';
import { omzet3BulanTokoBaru } from './riset-awal';
import type { baseline } from '@cdps/core';

const row = (gmv: string | number): baseline.HistRow => ({ key: '', label: '', gmv, order: '', flag: 'normal' });

describe('omzet3BulanTokoBaru', () => {
  it('0 bulan data → 0', () => {
    expect(omzet3BulanTokoBaru([], null)).toEqual({ total: 0, bulanTerisi: 0 });
    expect(omzet3BulanTokoBaru(null, 0)).toEqual({ total: 0, bulanTerisi: 0 });
  });
  it('1 bulan data → GMV bulan itu (bukan × 3)', () => {
    expect(omzet3BulanTokoBaru([row(5_000_000)], null)).toEqual({ total: 5_000_000, bulanTerisi: 1 });
    expect(omzet3BulanTokoBaru([], 5_000_000)).toEqual({ total: 5_000_000, bulanTerisi: 1 });
  });
  it('2 bulan data → jumlah kedua bulan', () => {
    expect(omzet3BulanTokoBaru([row('3000000'), row(4_000_000)], null)).toEqual({ total: 7_000_000, bulanTerisi: 2 });
  });
  it('lebih dari 3 bulan → 3 bulan terakhir', () => {
    expect(omzet3BulanTokoBaru([row(1), row(2), row(3), row(4)], null)).toEqual({ total: 9, bulanTerisi: 3 });
  });
  it('baris kosong diabaikan; bulan bernilai 0 tetap data', () => {
    expect(omzet3BulanTokoBaru([row(''), row(0), row(2_000_000)], null)).toEqual({ total: 2_000_000, bulanTerisi: 2 });
  });
});
