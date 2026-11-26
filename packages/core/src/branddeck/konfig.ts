/**
 * M22 — konfigurasi berversi (`brand_deck_konfig`, PRD §5). Nilai v1 diketok
 * pemilik 2026-11-26 (`docs/decisions/2026-11-26-m22-oa-nilai-bawaan.md`).
 */
import type { KonfigDeck } from './types';

export const KONFIG_V1: Readonly<KonfigDeck> = Object.freeze({
  status_aman: 0.95,
  status_berisiko: 0.8,
  pertumbuhan_dasar: 0.1,
  pertumbuhan_target_usulan: 0.2,
  qc_toleransi_pendorong: 0.01,
  qc_umur_data_maks_hari: 7,
  qc_stok_kontribusi_min: 0.01,
  peran_pahlawan_min: 0.15,
  peran_pahlawan_maks: 3,
  a3_sku_maks: 6,
  kategori_wajib_klaim: ['wellness', 'kesehatan', 'kecantikan', 'makanan', 'minuman'],
});

const ANGKA: readonly (keyof KonfigDeck)[] = [
  'status_aman', 'status_berisiko', 'pertumbuhan_dasar', 'pertumbuhan_target_usulan',
  'qc_toleransi_pendorong', 'qc_umur_data_maks_hari', 'qc_stok_kontribusi_min',
  'peran_pahlawan_min', 'peran_pahlawan_maks', 'a3_sku_maks',
];

/**
 * Validasi isi jsonb `brand_deck_konfig.nilai`. Kunci yang hilang atau bertipe
 * salah dilempar sebagai galat: konfigurasi rusak adalah bug pemasangan, bukan
 * kondisi data yang boleh dirakit diam-diam.
 */
export function parseKonfig(raw: unknown): KonfigDeck {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('konfig brand deck harus objek');
  }
  const o = raw as Record<string, unknown>;
  for (const k of ANGKA) {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      throw new TypeError(`konfig brand deck: ${k} harus angka ≥ 0`);
    }
  }
  if (!(o.status_berisiko as number <= (o.status_aman as number))) {
    throw new TypeError('konfig brand deck: status_berisiko harus ≤ status_aman');
  }
  const kat = o.kategori_wajib_klaim;
  if (!Array.isArray(kat) || kat.some((x) => typeof x !== 'string')) {
    throw new TypeError('konfig brand deck: kategori_wajib_klaim harus daftar teks');
  }
  if (!Number.isInteger(o.a3_sku_maks) || !Number.isInteger(o.peran_pahlawan_maks)) {
    throw new TypeError('konfig brand deck: a3_sku_maks dan peran_pahlawan_maks harus bilangan bulat');
  }
  return {
    status_aman: o.status_aman as number,
    status_berisiko: o.status_berisiko as number,
    pertumbuhan_dasar: o.pertumbuhan_dasar as number,
    pertumbuhan_target_usulan: o.pertumbuhan_target_usulan as number,
    qc_toleransi_pendorong: o.qc_toleransi_pendorong as number,
    qc_umur_data_maks_hari: o.qc_umur_data_maks_hari as number,
    qc_stok_kontribusi_min: o.qc_stok_kontribusi_min as number,
    peran_pahlawan_min: o.peran_pahlawan_min as number,
    peran_pahlawan_maks: o.peran_pahlawan_maks as number,
    a3_sku_maks: o.a3_sku_maks as number,
    kategori_wajib_klaim: [...(kat as string[])],
  };
}
