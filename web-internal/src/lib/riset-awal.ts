/**
 * Riset Awal Baseline — the FE data layer (RAB-04/RAB-05).
 *
 * The ONLY step that runs in the browser is turning the uploaded xlsx binary into
 * rows (array-of-arrays) plus a sha256 fingerprint. The scoring engine, the file
 * detection, and every threshold live SERVER-SIDE in `@cdps/core` — web-internal
 * is a standalone Next app with no `@cdps/core`, and a second copy of the score
 * rules in the browser is exactly the drift the owner forbade (keputusan 4). So
 * this module parses, hashes, and POSTs; the server scores and persists.
 *
 * Wire shapes are snake_case (the API boundary); every optional field is present
 * (missing keys blank a page even on a 200). Mirrors `interview.ts`.
 */
import { api } from './api';

// ---------------------------------------------------------------------------
// Wire types (snake_case) — mirror apps/api `risetAwalBaselineToWire`.
// ---------------------------------------------------------------------------
export interface RisetAwalAnalisa {
  id: number;
  client_platform_id: number;
  platform: string;
  metode_baseline: 'analisa_penuh' | 'analisa_tipis' | 'manual';
  kondisi_toko: string;
  skor: number | null;
  benchmark_versi: number | null;
  /** Terisi HANYA untuk baris Shopee — versi `report_benchmark_shopee` (B2). */
  benchmark_versi_shopee: number | null;
  parser_versi: string | null;
  cakupan_riwayat: string | null;
  created_at: string;
}

export interface RisetAwalIsian {
  section: string;
  field_key: string;
  sumber: string;
  nilai_teks: string | null;
  nilai_angka: number | null;
  nilai_uang: string | null;
  nilai_usulan: unknown;
  dikonfirmasi: boolean;
}

/** One active client_platforms row → one sub-section in the panel (RAB-04). */
export interface RisetAwalPlatform {
  client_platform_id: number;
  platform: string;
  metode: 'analisa_penuh' | 'analisa_tipis' | 'manual';
  store_link: string | null;
}

export interface RisetAwalBaseline {
  interview_id: string;
  platforms: RisetAwalPlatform[];
  analisa: RisetAwalAnalisa[];
  isian: RisetAwalIsian[];
  semua_terkonfirmasi: boolean;
}

/** One export file, parsed to rows in the browser, ready to POST. */
export interface ParsedExport {
  filename: string;
  aoa: unknown[][];
  sha256: string;
  ukuran_bytes: number;
  tipe_override?: string | null;
  tanggal_ambil?: string | null;
}

/** The AM-entered 6-month GMV history row (flags are the AM's). */
export interface HistRowWire {
  key: string;
  label: string;
  gmv: string | number;
  order: string | number;
  flag: 'normal' | 'campaign' | 'belum' | 'masalah';
}

export interface ManualBaselineWire {
  gmv_bulan: number | null;
  order: number | null;
  aov: number | null;
  sku_total: number | null;
  belanja_iklan: number | null;
  roas: number | null;
  periode_mulai?: string | null;
  periode_akhir?: string | null;
  tanggal_ambil?: string | null;
  /** LSEB-53: riwayat GMV per bulan (opsional) — Toko Baru: bulan tanpa data = 0. */
  hist?: HistRowWire[];
}

export interface ConfirmIsianItemWire {
  section: string;
  field_key: string;
  nilai_teks?: string | null;
  nilai_angka?: number | null;
  nilai_uang?: string | null;
  dikonfirmasi: boolean;
}

// ---------------------------------------------------------------------------
// Browser-only adapter: xlsx binary → rows + sha256
// ---------------------------------------------------------------------------
/**
 * SHA-256 of the raw bytes (provenance identity; the server stores no binary).
 * Exported because every browser-side export reader needs the same fingerprint —
 * `report.ts`'s Shopee/SKU-Screener readers reuse this one rather than each
 * hashing its own way (a second digest routine could silently disagree).
 */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Parse ONE uploaded workbook into the shape the API expects — **TikTok only**.
 * Reads the FIRST sheet as array-of-arrays (header:1), exactly what the
 * server's `readSheet` consumes. The heavy xlsx dependency is loaded lazily so
 * it never enters the initial bundle of pages that don't touch Riset Awal.
 *
 * ⛔ **Not for Shopee** — use `parseShopeeExportFile` below. A Seller Centre
 * export carries its sections as separate WORKSHEETS ("Pesanan Dibuat",
 * "Pesanan Siap Dikirim", "Pesanan Dibayar"), and `@cdps/core`
 * `report/shopee/metrik.ts` finds them by searching for a ROW whose text names
 * the section — which only exists once the reader emits a `__SHEET__:name`
 * marker per sheet. Feeding a Shopee workbook to this reader hands the engine
 * sheet 1 alone, with no marker, so every section search misses and the whole
 * analysis dies on `[Home: section pesanan tidak dikenali]`. That is O78, seen
 * in production 2026-09-19 (`docs/DECISIONS.md`).
 */
export async function parseExportFile(file: File): Promise<ParsedExport> {
  const buf = await file.arrayBuffer();
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buf, { type: 'array' });
  const first = wb.SheetNames[0];
  const ws = wb.Sheets[first];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  return {
    filename: file.name,
    aoa: aoa as unknown[][],
    sha256: await sha256Hex(buf),
    ukuran_bytes: file.size,
  };
}

/** Row emitted between worksheets so server parsers stop at their own table. */
const SHEET_MARK = '__SHEET__:';

/**
 * Parse ONE Shopee export the way the Shopee engine expects it.
 *
 * Two differences from `parseExportFile` (TikTok), both required by
 * `@cdps/core` `report/shopee`:
 *
 *  1. **Every worksheet is read, not just the first.** A single Shopee export
 *     bundles several tables across sheets, and `metrik.ts` needs all of them.
 *  2. **A `__SHEET__:name` marker row precedes each sheet.** Every
 *     section-scanning parser in `metrik.ts` breaks on `isSheetMarker`, which is
 *     what stops one sheet's table from being read into the next. The marker is
 *     emitted before EVERY sheet (the first included) so the shape does not
 *     depend on how many sheets the workbook happens to have; parsers locate
 *     their header by search, so a leading marker row is inert.
 *
 * The browser still does nothing but decode and hash — detection, scoring, and
 * every threshold stay server-side (PLAN §3 rule 4).
 */
export async function parseShopeeExportFile(file: File): Promise<ParsedExport> {
  const buf = await file.arrayBuffer();
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buf, { type: 'array' });
  const aoa: unknown[][] = [];
  for (const name of wb.SheetNames) {
    aoa.push([`${SHEET_MARK}${name}`]);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], {
      header: 1,
      raw: false,
      defval: '',
    });
    for (const r of rows) aoa.push(r as unknown[]);
  }
  return {
    filename: file.name,
    aoa,
    sha256: await sha256Hex(buf),
    ukuran_bytes: file.size,
  };
}
// ---------------------------------------------------------------------------
// API client
// ---------------------------------------------------------------------------
/** GET /interview/{id}/baseline — every platform's baseline + auto-filled fields. */
export function getRisetAwalBaseline(id: string): Promise<RisetAwalBaseline> {
  return api.get<RisetAwalBaseline>(`/interview/${id}/baseline`);
}

/**
 * POST /interview/{id}/baseline — submit ONE TikTok Shop platform's baseline. The
 * server detects each file, runs the engine, and derives the auto-filled fields
 * (RAB-05). An ambiguous own-vs-affiliate file comes back as a `[...]` error until
 * the AM sets `tipe_override` on it.
 */
export function submitBaselineAnalisa(
  id: string,
  clientPlatformId: number,
  files: ParsedExport[],
  hist: HistRowWire[],
  opts: { net?: boolean; linkedAccounts?: string[]; periode?: string | null } = {},
): Promise<RisetAwalBaseline> {
  return api.post<RisetAwalBaseline>(`/interview/${id}/baseline`, {
    client_platform_id: clientPlatformId,
    analisa: {
      files, hist, net: opts.net ?? true, linked_accounts: opts.linkedAccounts ?? [],
      // Shopee saja — export-nya tak membawa rentang tanggal yang bisa dibaca
      // mesin, jadi labelnya diketik AM. Jalur TikTok mengabaikannya.
      periode: opts.periode ?? null,
    },
  });
}

/**
 * POST /interview/{id}/baseline — submit a non-TikTok platform's minimal manual
 * entry. `manualOverride: true` is the AM's deliberate opt-out of an engine
 * platform (owner QA 2026-08-27, "jalur pintas tanpa upload/skor") — the row is
 * persisted as `metode_baseline='manual'` (no skor) even though the platform has
 * one; ignored server-side for a platform that is already manual/analisa_tipis.
 */
export function submitBaselineManual(
  id: string,
  clientPlatformId: number,
  manual: ManualBaselineWire,
  opts: { manualOverride?: boolean } = {},
): Promise<RisetAwalBaseline> {
  return api.post<RisetAwalBaseline>(`/interview/${id}/baseline`, {
    client_platform_id: clientPlatformId,
    manual,
    manual_override: opts.manualOverride ?? false,
  });
}

/** POST /interview/{id}/baseline/confirm — the AM confirms/corrects fields per number. */
export function confirmBaselineIsian(id: string, items: ConfirmIsianItemWire[]): Promise<RisetAwalBaseline> {
  return api.post<RisetAwalBaseline>(`/interview/${id}/baseline/confirm`, { items });
}

// ---------------------------------------------------------------------------
// Registry tipe berkas + pemilih mesin (UI). Tinggal di lapis data, bukan di
// komponen, supaya bisa dipaku tes — pola dual-home registry yang sudah
// dipakai `plan-row-suggest.ts`.
// ---------------------------------------------------------------------------
export const TIPE_OVERRIDE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Otomatis (deteksi server)' },
  { value: 'vid_toko', label: 'Video — Toko Sendiri' },
  { value: 'vid_aff', label: 'Video — Afiliasi' },
  { value: 'live_toko', label: 'LIVE — Toko Sendiri' },
  { value: 'live_aff', label: 'LIVE — Afiliasi' },
];

/**
 * B2 — 17 slot berkas Shopee (`report/shopee/types.ts` SHOPEE_MODULE_LABEL).
 * Daftarnya lebih panjang dari TikTok karena Shopee mengekspor satu berkas per
 * modul; deteksi server sudah menangani nama mentah Seller Centre, jadi dropdown
 * ini murni jalan keluar ketika nama berkasnya sudah diubah orang.
 */
export const TIPE_OVERRIDE_SHOPEE: Array<{ value: string; label: string }> = [
  { value: '', label: 'Otomatis (deteksi server)' },
  { value: 'bisnis_home', label: 'Bisnis — Home (wajib)' },
  { value: 'bisnis_produk', label: 'Bisnis — Produk' },
  { value: 'bisnis_live', label: 'Bisnis — Live' },
  { value: 'bisnis_video', label: 'Bisnis — Shopee Video' },
  { value: 'bisnis_kesehatan', label: 'Bisnis — Kesehatan Toko' },
  { value: 'ads_toko', label: 'Ads — Toko' },
  { value: 'ads_produk', label: 'Ads — Produk' },
  { value: 'ads_live', label: 'Ads — Live' },
  { value: 'ads_banner', label: 'Ads — Banner (Search Brand)' },
  { value: 'aff_product', label: 'Affiliate — Product' },
  { value: 'aff_creator', label: 'Affiliate — Creator' },
  { value: 'promo_diskon', label: 'Promo — Diskon' },
  { value: 'promo_voucher', label: 'Promo — Voucher' },
  { value: 'promo_flashsale', label: 'Promo — Flashsale' },
  { value: 'layanan_chat', label: 'Layanan — Chat' },
  { value: 'layanan_broadcast', label: 'Layanan — Broadcast' },
  { value: 'meta', label: 'Meta CPAS' },
];

/**
 * Mesin mana yang melayani sebuah platform `analisa_penuh` — cermin
 * `mesinForPlatform` di domain. Dipakai HANYA untuk memilih label & dropdown;
 * metode, deteksi berkas, ambang, dan skor tetap milik server (keputusan 4).
 */
export function mesinPlatform(platform: string): 'tiktok' | 'shopee' {
  return platform.trim().toLowerCase() === 'shopee' ? 'shopee' : 'tiktok';
}
