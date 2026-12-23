/**
 * Riset → kampanye (M8, 2026-12-23): jembatan antara dua alat riset advertiser
 * (Shopee Screening SKU `SCR-`, TikTok Ads Scanner `ASR-`) dan form Buat Kampanye.
 *
 * Modul ini tidak menghitung apa pun: rute, kelompok, budget harian, CPC maksimum,
 * dan video winning dibaca apa adanya dari payload run yang beku. Peramban hanya
 * mengirim ID run + pilihan; isi snapshot selalu disusun ulang di sini.
 *
 * Hak baca = milik alatnya masing-masing (`getScreeningRun` / `getAdsScanRun`):
 * staff melihat run-nya sendiri, SPV Ads / Director / pemilik klien melihat semua.
 */
import type { Queryable, Sql } from '@cdps/db';
import * as ads from './ads';
import { getAdsScanRun, listAdsScanRuns } from './adsscanner';
import { getScreeningRun, listScreeningRuns } from './skuscreener';

export type Actor = ads.Actor;

export const MSG_RISET_KLIEN_BEDA = '[hasil riset ini milik klien lain]';
export const MSG_RISET_PLATFORM_BEDA = '[hasil riset ini bukan untuk platform kampanye yang dipilih]';
export const MSG_RISET_PILIHAN_TIDAK_VALID = '[SKU atau video yang dipilih tidak ada di hasil riset]';
export const MSG_RISET_TERLALU_BANYAK = '[pilih maksimal 50 SKU dan 50 video]';

const MAKS_PILIHAN = 50;
const PLATFORM_SHOPEE = 'Shopee Ads';
const PLATFORM_TIKTOK = 'TikTok Shop Ads';

/** Rute/kelompok yang berarti "layak diiklankan" pada tiap alat. */
const LABEL_LAYAK_SHOPEE = new Set(['SCALE', 'KANDIDAT IKLAN']);
const LABEL_LAYAK_TIKTOK = new Set(['STOK VIDEO CUKUP', 'SCALE UP']);

/** Hasil satu run, diringkas ke yang dibutuhkan form kampanye. */
export interface HasilRiset {
  runId: string;
  /** Platform kampanye yang cocok: `Shopee Ads` | `TikTok Shop Ads`. */
  platform: string;
  dibuatPada: string;
  /** Hanya SKU yang layak diiklankan. */
  sku: ads.RisetSku[];
  /** Video winning milik SKU layak itu (Ads Scanner saja). */
  video: ads.RisetVideo[];
}

const teks = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const angka = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const baris = (payload: unknown, kunci: string): Record<string, unknown>[] => {
  const v = payload && typeof payload === 'object' ? (payload as Record<string, unknown>)[kunci] : null;
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
};

/** SKU layak dari payload `cdps.skuscreener.screening.v1`. Exported for tests. */
export function skuDariScreening(payload: unknown): ads.RisetSku[] {
  return baris(payload, 'skus')
    .filter((s) => LABEL_LAYAK_SHOPEE.has(teks(s.label)))
    .map((s) => ({
      // Sebagian ekspor tidak membawa kode; namanya jadi pengenal.
      kode: teks(s.kode) || teks(s.produk), nama: teks(s.produk), label: teks(s.label),
      budgetHarian: null, cpcMaks: angka(s.cpcMax),
    }));
}

/** SKU layak + video winning-nya dari payload `cdps.adsscanner.tiktok.v1`. Exported for tests. */
export function risetDariScan(payload: unknown): { sku: ads.RisetSku[]; video: ads.RisetVideo[] } {
  const sku = baris(payload, 'sku')
    .filter((s) => LABEL_LAYAK_TIKTOK.has(teks(s.bucket)))
    .map((s) => ({
      kode: teks(s.pid), nama: teks(s.nama) || teks(s.pid), label: teks(s.bucket),
      budgetHarian: angka(s.budgetHarian), cpcMaks: null,
    }));
  const layak = new Set(sku.map((s) => s.kode));
  const video = baris(payload, 'winners')
    .filter((v) => layak.has(teks(v.pid)) && teks(v.url) !== '')
    .map((v) => ({
      url: teks(v.url), kreator: teks(v.kreator), caption: teks(v.caption), sku: teks(v.pid),
      gpm: angka(v.gpm), gmv: angka(v.gmv) ?? 0,
    }));
  return { sku, video };
}

async function bacaRun(sql: Queryable, actor: Actor, runId: string): Promise<HasilRiset & { clientId: string }> {
  if (runId.startsWith('SCR-')) {
    const r = await getScreeningRun(sql, actor, runId);
    return {
      runId: r.id, clientId: r.clientId, platform: PLATFORM_SHOPEE, dibuatPada: r.createdAt,
      sku: skuDariScreening(r.payload), video: [],
    };
  }
  const r = await getAdsScanRun(sql, actor, runId);
  return { runId: r.id, clientId: r.clientId, platform: PLATFORM_TIKTOK, dibuatPada: r.createdAt, ...risetDariScan(r.payload) };
}

/** risetTerbaru — run terbaru yang boleh dibaca aktor untuk satu klien, maksimal satu per alat. */
export async function risetTerbaru(sql: Queryable, actor: Actor, clientId: string): Promise<HasilRiset[]> {
  const [scr, asr] = [
    await listScreeningRuns(sql, actor, clientId, 'screening'),
    await listAdsScanRuns(sql, actor, clientId),
  ];
  const out: HasilRiset[] = [];
  for (const id of [scr[0]?.id, asr[0]?.id]) {
    if (!id) continue;
    const r = await bacaRun(sql, actor, id);
    out.push({ runId: r.runId, platform: r.platform, dibuatPada: r.dibuatPada, sku: r.sku, video: r.video });
  }
  return out;
}

/** Pilihan advertiser di form: ID saja, tanpa isi. */
export interface PilihanRiset {
  runId: string;
  sku: string[];
  video: string[];
}

/**
 * createCampaignDenganRiset — `ads.createCampaign` + snapshot riset. Tanpa
 * pilihan riset ia identik dengan `createCampaign`: riset dianjurkan, bukan
 * gerbang.
 */
export async function createCampaignDenganRiset(
  sql: Sql, actor: Actor, briefId: string, input: Omit<ads.CampaignInput, 'riset'>, pilihan: PilihanRiset | null,
): Promise<ads.Campaign> {
  if (!pilihan || pilihan.runId.trim() === '' || (pilihan.sku.length === 0 && pilihan.video.length === 0)) {
    return ads.createCampaign(sql, actor, briefId, input);
  }
  if (!ads.canManageCampaign(actor)) {
    throw new ads.ForbiddenError(ads.MSG_CAMPAIGN_MANAGE_FORBIDDEN);
  }
  if (pilihan.sku.length > MAKS_PILIHAN || pilihan.video.length > MAKS_PILIHAN) {
    throw new ads.ValidationError(MSG_RISET_TERLALU_BANYAK);
  }
  const brief = await sql<{ client_id: string }[]>`
    select s.client_id from briefs b join services s on s.id = b.service_id where b.id = ${briefId}`;
  if (brief.length === 0) {
    throw new ads.NotFoundError(ads.MSG_BRIEF_NOT_FOUND);
  }
  const run = await bacaRun(sql, actor, pilihan.runId.trim());
  if (run.clientId !== brief[0].client_id) {
    throw new ads.ValidationError(MSG_RISET_KLIEN_BEDA);
  }
  if (run.platform !== input.platform) {
    throw new ads.ValidationError(MSG_RISET_PLATFORM_BEDA);
  }
  const skuById = new Map(run.sku.map((s) => [s.kode, s]));
  const videoByUrl = new Map(run.video.map((v) => [v.url, v]));
  const sku = [...new Set(pilihan.sku)].map((k) => skuById.get(k));
  const video = [...new Set(pilihan.video)].map((u) => videoByUrl.get(u));
  if (sku.some((s) => !s) || video.some((v) => !v)) {
    throw new ads.ValidationError(MSG_RISET_PILIHAN_TIDAK_VALID);
  }
  return ads.createCampaign(sql, actor, briefId, {
    ...input,
    riset: { runId: run.runId, sku: sku as ads.RisetSku[], video: video as ads.RisetVideo[] },
  });
}
