import { describe, expect, it } from 'vitest';
import { isiTopUp, linkRiset, saranBudgetHarian, urlAman, type RisetSku } from './ads-riset';

const sku = (kode: string, budget: number | null): RisetSku => ({ kode, nama: kode, label: 'SCALE UP', budget_harian: budget, cpc_maks: null });

describe('ads-riset', () => {
  it('saranBudgetHarian menjumlah hanya SKU terpilih yang membawa saran', () => {
    const daftar = [sku('A', 100_000), sku('B', 50_000), sku('C', null)];
    expect(saranBudgetHarian(daftar, new Set(['A', 'C']))).toBe(100_000);
    expect(saranBudgetHarian(daftar, new Set(['A', 'B']))).toBe(150_000);
    expect(saranBudgetHarian(daftar, new Set(['C']))).toBeNull();
    expect(saranBudgetHarian(daftar, new Set())).toBeNull();
  });

  it('urlAman menolak skema selain http(s)', () => {
    expect(urlAman('https://www.tiktok.com/@a/video/1')).toBe('https://www.tiktok.com/@a/video/1');
    expect(urlAman('javascript:alert(1)')).toBeNull();
    expect(urlAman('')).toBeNull();
  });

  it('linkRiset membawa klien ke kedua alat', () => {
    expect(linkRiset('CLI-202612-0001')).toEqual({
      shopee: '/ads/screening?client=CLI-202612-0001', tiktok: '/ads/scanner?client=CLI-202612-0001',
    });
  });

  it('isiTopUp menaruh nominal di judul dan deskripsi, catatan kosong tidak menyisakan baris', () => {
    const t = isiTopUp('Toko A', 'Shopee Ads', 'Rp. 500.000,00', ' ');
    expect(t.judul).toBe('Top-up saldo Shopee Ads Toko A Rp. 500.000,00');
    expect(t.deskripsi).toBe('Klien: Toko A\nPlatform: Shopee Ads\nNominal: Rp. 500.000,00');
  });
});
