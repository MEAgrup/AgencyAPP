// Isian form Kebijakan Kelayakan SKU. Diisi dari versi AKTIF — bukan angka
// tertanam — supaya membuat versi baru tidak diam-diam membuang platform atau
// batas segmen harga yang sedang berlaku (docs/decisions/2026-12-23-…).

import type { PxEligibilityPolicy, PxEligibilityPolicyValue } from '@/lib/px';

export interface PolicyFormBand {
  segment: string;
  /** String mentah input; diabaikan untuk band terakhir (tanpa batas atas). */
  max: string;
}

export interface PolicyForm {
  salesThresholdIdr: string;
  thresholdBasis: string;
  thresholdWindowDays: string;
  commissionFloorPct: string;
  requireStockIn: boolean;
  platforms: string;
  bands: PolicyFormBand[];
}

/** Versi aktif = `versi` tertinggi yang `aktif` (cermin `activeEligibilityPolicy`). */
export function versiAktif(rows: readonly PxEligibilityPolicy[]): PxEligibilityPolicy | null {
  return rows.reduce<PxEligibilityPolicy | null>(
    (a, r) => (r.aktif && (a === null || r.versi > a.versi) ? r : a),
    null,
  );
}

export function formDariNilai(n: PxEligibilityPolicyValue): PolicyForm {
  return {
    salesThresholdIdr: String(n.sales_threshold_idr),
    thresholdBasis: n.threshold_basis,
    thresholdWindowDays: String(n.threshold_window_days),
    commissionFloorPct: n.commission_floor_pct === null ? '' : String(n.commission_floor_pct),
    requireStockIn: n.require_stock_in,
    platforms: n.platforms.join(', '),
    bands: (n.price_segment_bands ?? []).map((b) => ({
      segment: b.segment,
      max: b.max_idr === null ? '' : String(b.max_idr),
    })),
  };
}

export const MSG_BAND_URUT = '[batas segmen harga harus terisi dan berurutan dari yang terkecil!]';

/** Pesan error batas segmen harga, `null` bila sah. Server tetap otoritasnya. */
export function cekBands(bands: readonly PolicyFormBand[]): string | null {
  if (bands.length === 0) return '[batas segmen harga wajib diisi!]';
  let prev = 0;
  for (const b of bands.slice(0, -1)) {
    const v = Number(b.max);
    if (b.max.trim() === '' || !Number.isFinite(v) || v <= prev) return MSG_BAND_URUT;
    prev = v;
  }
  return null;
}

export function nilaiDariForm(f: PolicyForm): PxEligibilityPolicyValue {
  return {
    sales_threshold_idr: Number(f.salesThresholdIdr),
    threshold_basis: f.thresholdBasis.trim(),
    threshold_window_days: Number(f.thresholdWindowDays),
    commission_floor_pct: f.commissionFloorPct.trim() === '' ? null : Number(f.commissionFloorPct),
    require_stock_in: f.requireStockIn,
    platforms: f.platforms.split(',').map((p) => p.trim()).filter((p) => p !== ''),
    price_segment_bands: f.bands.map((b, i) => ({
      segment: b.segment,
      max_idr: i === f.bands.length - 1 ? null : Number(b.max),
    })),
  };
}
