/**
 * PDT-SALES-BACA (permintaan Cena/Sales, disetujui pemilik 2026-11-19) —
 * gerbang TAMPILAN halaman Laporan PDT: Sales hanya-baca (tanpa Kirim,
 * Publikasi, Edit Narasi, Upload). Server + RLS tetap otoritasnya.
 */
import { describe, expect, it } from 'vitest';
import { laporanPdtHanyaBaca } from './pdt';

const role = (division: string, level = 'staff', extra: { od?: boolean; director?: boolean } = {}) => ({
  division, level, od: Boolean(extra.od), director: Boolean(extra.director),
});

describe('laporanPdtHanyaBaca', () => {
  it('Sales staff dan lead ⇒ hanya baca', () => {
    expect(laporanPdtHanyaBaca(role('Sales'))).toBe(true);
    expect(laporanPdtHanyaBaca(role('Sales', 'lead'))).toBe(true);
    expect(laporanPdtHanyaBaca(role('sales'))).toBe(true); // casing HRIS longgar
  });

  it('Account, Ads, dan Director/OD (termasuk yang terpetakan ke Sales) ⇒ tidak dikunci', () => {
    expect(laporanPdtHanyaBaca(role('Account'))).toBe(false);
    expect(laporanPdtHanyaBaca(role('Account', 'lead'))).toBe(false);
    expect(laporanPdtHanyaBaca(role('Ads'))).toBe(false);
    expect(laporanPdtHanyaBaca(role('Sales', 'staff', { director: true }))).toBe(false);
    expect(laporanPdtHanyaBaca(role('Sales', 'staff', { od: true }))).toBe(false);
  });

  it('peran belum termuat ⇒ hanya baca (gagal-tertutup)', () => {
    expect(laporanPdtHanyaBaca(null)).toBe(true);
  });
});
