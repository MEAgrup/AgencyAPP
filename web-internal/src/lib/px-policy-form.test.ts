import { describe, expect, it } from 'vitest';
import type { PxEligibilityPolicy } from '@/lib/px';
import { cekBands, formDariNilai, MSG_BAND_URUT, nilaiDariForm, versiAktif } from './px-policy-form';

const v3: PxEligibilityPolicy = {
  versi: 3, aktif: true, catatan: 'x', dibuat_pada: '2026-09-16T00:00:00Z', dibuat_oleh: 'S',
  nilai: {
    sales_threshold_idr: 200_000_000, threshold_basis: 'per_sku', threshold_window_days: 30,
    commission_floor_pct: null, require_stock_in: true, platforms: ['tiktok', 'shopee'],
    price_segment_bands: [
      { segment: 'low', max_idr: 180_000 }, { segment: 'high', max_idr: 8_000_000 }, { segment: 'premium', max_idr: null },
    ],
  },
};

describe('px-policy-form', () => {
  it('versi aktif = versi tertinggi yang aktif, draft diabaikan', () => {
    const rows = [{ ...v3, versi: 4, aktif: false }, v3, { ...v3, versi: 1 }];
    expect(versiAktif(rows)?.versi).toBe(3);
    expect(versiAktif([])).toBeNull();
  });

  it('versi aktif → form → nilai tidak kehilangan apa pun (platform & batas harga utuh)', () => {
    expect(nilaiDariForm(formDariNilai(v3.nilai))).toEqual(v3.nilai);
  });

  it('batas harga kosong, tidak urut, atau tidak ada ditolak', () => {
    const f = formDariNilai(v3.nilai);
    expect(cekBands(f.bands)).toBeNull();
    expect(cekBands([])).toBe('[batas segmen harga wajib diisi!]');
    expect(cekBands([{ ...f.bands[0], max: '' }, ...f.bands.slice(1)])).toBe(MSG_BAND_URUT);
    expect(cekBands([{ ...f.bands[0], max: '9000000' }, ...f.bands.slice(1)])).toBe(MSG_BAND_URUT);
  });
});
