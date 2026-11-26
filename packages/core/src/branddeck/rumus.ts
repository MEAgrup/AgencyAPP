/**
 * M22 — rumus deck (PRD §5, nomor rumus dirujuk di komentar). Semua fungsi murni.
 *
 * Aturan rumah #7: pembagi nol atau masukan kosong → `null`, tidak pernah galat
 * dan tidak pernah nol karangan. Tidak ada pembulatan antara (rumus 8): angka
 * dibulatkan hanya di penyaji, kecuali rumus 7 yang memang bilangan bulat.
 *
 * `komponen` (§3.2, QC-9): setiap nilai turunan menyimpan angka mentahnya dengan
 * salah satu bentuk kunci di bawah, dan `hitungUlang` menghitung nilainya
 * kembali dari bentuk itu saja.
 */
import { addDaysToDate } from '../tz';
import type { KonfigDeck } from './types';

// ---------------------------------------------------------------------------
// Tanggal (kalender WIB, string `YYYY-MM-DD` / `YYYY-MM`)
// ---------------------------------------------------------------------------

const RE_TANGGAL = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_BULAN = /^(\d{4})-(\d{2})$/;

function parseBulan(bulan: string): [number, number] {
  const m = RE_BULAN.exec(bulan);
  if (!m) throw new RangeError(`bulan tidak valid: ${bulan}`);
  return [Number(m[1]), Number(m[2])];
}

export function bulanDari(tanggal: string): string {
  const m = RE_TANGGAL.exec(tanggal);
  if (!m) throw new RangeError(`tanggal tidak valid: ${tanggal}`);
  return `${m[1]}-${m[2]}`;
}

export function hariKe(tanggal: string): number {
  const m = RE_TANGGAL.exec(tanggal);
  if (!m) throw new RangeError(`tanggal tidak valid: ${tanggal}`);
  return Number(m[3]);
}

export function hariDalamBulan(bulan: string): number {
  const [y, mo] = parseBulan(bulan);
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

export function awalBulan(bulan: string): string {
  parseBulan(bulan);
  return `${bulan}-01`;
}

export function akhirBulan(bulan: string): string {
  return `${bulan}-${String(hariDalamBulan(bulan)).padStart(2, '0')}`;
}

export function geserBulan(bulan: string, n: number): string {
  const [y, mo] = parseBulan(bulan);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function tambahHari(tanggal: string, n: number): string {
  return addDaysToDate(tanggal, n);
}

export function selisihHari(dari: string, ke: string): number {
  return Math.round((Date.parse(`${ke}T00:00:00Z`) - Date.parse(`${dari}T00:00:00Z`)) / 86_400_000);
}

/**
 * §2.3.2 — baseline = bulan kalender penuh terakhir sebelum tanggal potong toko;
 * tiga bulan = baseline dan dua sebelumnya; bulan berjalan = bulan tanggal potong
 * bila tanggal potong bukan hari terakhir bulan itu.
 */
export function bulanDeck(tanggalPotongToko: string): { baseline: string; tigaBulan: string[]; berjalan: string | null } {
  const b = bulanDari(tanggalPotongToko);
  const penuh = hariKe(tanggalPotongToko) === hariDalamBulan(b);
  const baseline = penuh ? b : geserBulan(b, -1);
  return {
    baseline,
    tigaBulan: [geserBulan(baseline, -2), geserBulan(baseline, -1), baseline],
    berjalan: penuh ? null : b,
  };
}

// ---------------------------------------------------------------------------
// Aritmetika dasar
// ---------------------------------------------------------------------------

const ada = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x);

/** Pembagi nol/kosong → null. */
export function bagi(a: number | null | undefined, b: number | null | undefined): number | null {
  if (!ada(a) || !ada(b) || b === 0) return null;
  return a / b;
}

/** Rumus 1. Lama = 0 → null. */
export function perubahan(baru: number | null | undefined, lama: number | null | undefined): number | null {
  if (!ada(baru) || !ada(lama) || lama === 0) return null;
  return (baru - lama) / lama;
}

/** Rumus 2. */
export function rataHarian(nilai: number | null | undefined, hari: number | null | undefined): number | null {
  return bagi(nilai, hari);
}

/** Rumus 3. */
export function proyeksi(rata: number | null, hariBulan: number): number | null {
  return ada(rata) ? rata * hariBulan : null;
}

/** Rumus 4. Sisa hari 0 → null. */
export function lajuDibutuhkan(target: number | null, realisasi: number | null, hariBulan: number, hariData: number): number | null {
  if (!ada(target) || !ada(realisasi)) return null;
  const sisa = hariBulan - hariData;
  if (sisa <= 0) return null;
  return (target - realisasi) / sisa;
}

export type StatusTarget = 'aman' | 'berisiko' | 'meleset';

/** Rumus 5, atas rasio proyeksi ÷ target. */
export function statusTarget(rasio: number | null, k: Pick<KonfigDeck, 'status_aman' | 'status_berisiko'>): StatusTarget | null {
  if (!ada(rasio)) return null;
  if (rasio >= k.status_aman) return 'aman';
  if (rasio >= k.status_berisiko) return 'berisiko';
  return 'meleset';
}

/** Rumus 6 (dan target usulan OA-6 dengan g berbeda). */
export function tumbuh(basis: number | null, g: number, n: number): number | null {
  return ada(basis) ? basis * (1 + g) ** n : null;
}

/** Bulat ke atas, toleran terhadap galat titik-mengambang di bilangan bulat persis. */
export function bulatAtas(x: number): number {
  const r = Math.round(x);
  return Math.abs(x - r) < 1e-9 ? r : Math.ceil(x);
}

/** Rumus 7: target ÷ (GMV baseline ÷ pendorong baseline), dibulatkan ke atas. */
export function pendorongPerlu(target: number | null, gmvBaseline: number | null, pendorongBaseline: number | null): number | null {
  const perUnit = bagi(gmvBaseline, pendorongBaseline);
  const x = bagi(target, perUnit);
  return x === null ? null : bulatAtas(x);
}

/** Rumus 8. */
export function efisiensiTersirat(target: number | null, porsiIklan: number | null, biayaDitahan: number | null): number | null {
  if (!ada(target) || !ada(porsiIklan)) return null;
  return bagi(target * porsiIklan, biayaDitahan);
}

/** Rumus 8 (biaya ditahan): biaya ÷ hari × 30. */
export function biayaDitahan(biaya: number | null, hari: number | null): number | null {
  const r = bagi(biaya, hari);
  return r === null ? null : r * 30;
}

/** Rumus 13. */
export function statAffiliate(creatorGmv: number[] | null): { beromzet: number; beromzet1jt: number; terbesar: number; total: number } | null {
  if (creatorGmv === null) return null;
  let beromzet = 0;
  let beromzet1jt = 0;
  let terbesar = 0;
  let total = 0;
  for (const g of creatorGmv) {
    if (!ada(g)) continue;
    if (g > 0) beromzet += 1;
    if (g >= 1_000_000) beromzet1jt += 1;
    if (g > terbesar) terbesar = g;
    total += g;
  }
  return { beromzet, beromzet1jt, terbesar, total };
}

/** Rumus 15. */
export function biayaBilaEfisiensiTetap(target: number | null, porsiIklan: number | null, roasBerjalan: number | null): number | null {
  if (!ada(target) || !ada(porsiIklan)) return null;
  return bagi(target * porsiIklan, roasBerjalan);
}

// ---------------------------------------------------------------------------
// Komponen → hitung ulang (QC-9, §6.8.4)
// ---------------------------------------------------------------------------

const punya = (k: Record<string, number>, ...nama: string[]): boolean => nama.every((n) => ada(k[n]));

/**
 * Hitung ulang nilai dari `komponen`. Bentuk yang dikenali:
 * - `{pembilang, penyebut[, pengali]}` → pembilang ÷ penyebut × pengali
 * - `{baru, lama}` → rumus 1 (baru/lama sudah dalam satuan sebanding, mis. per hari)
 * - `{baruPersen, lamaPersen}` → selisih poin
 * - `{target, porsiIklan, biayaDitahan}` → rumus 8
 * - `{target, porsiIklan, roas}` → rumus 15
 * - `{target, gmvBaseline, pendorongBaseline}` → rumus 7
 * - `{basis, pertumbuhan, n}` → rumus 6
 * - `{target, realisasi, sisaHari}` → rumus 4
 * - `{targetGabungan, porsiKanal}` → target kanal = gabungan × porsi GMV kanal
 * - `{kontribusi, ...}` (peran SKU) dan bentuk lain → `undefined` (tidak dikenali)
 */
export function hitungUlang(k: Record<string, number>): number | null | undefined {
  if (punya(k, 'pembilang', 'penyebut')) {
    const r = bagi(k.pembilang, k.penyebut);
    return r === null ? null : r * (ada(k.pengali) ? k.pengali : 1);
  }
  if (punya(k, 'baru', 'lama')) return perubahan(k.baru, k.lama);
  if (punya(k, 'baruPersen', 'lamaPersen')) return k.baruPersen - k.lamaPersen;
  if (punya(k, 'target', 'porsiIklan', 'biayaDitahan')) return efisiensiTersirat(k.target, k.porsiIklan, k.biayaDitahan);
  if (punya(k, 'target', 'porsiIklan', 'roas')) return biayaBilaEfisiensiTetap(k.target, k.porsiIklan, k.roas);
  if (punya(k, 'target', 'gmvBaseline', 'pendorongBaseline')) return pendorongPerlu(k.target, k.gmvBaseline, k.pendorongBaseline);
  if (punya(k, 'basis', 'pertumbuhan', 'n')) return tumbuh(k.basis, k.pertumbuhan, k.n);
  if (punya(k, 'targetGabungan', 'porsiKanal')) return k.targetGabungan * k.porsiKanal;
  if (punya(k, 'target', 'realisasi', 'sisaHari')) return k.sisaHari > 0 ? (k.target - k.realisasi) / k.sisaHari : null;
  return undefined;
}
