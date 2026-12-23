// Alur kerja advertiser (2026-12-23): klien yang ditugaskan → riset → kampanye.
// Bentuknya cermin `apps/api/src/lib/wire.ts`; dijaga `shape-parity.test.ts`.
//
// Impor `api` sengaja satu-satunya ketergantungan runtime; fungsi murninya diuji
// di `ads-riset.test.ts`.
import { api } from '@/lib/api';

/** Satu SKU layak hasil riset. */
export interface RisetSku {
  kode: string;
  nama: string;
  label: string;
  budget_harian: number | null; // saran Rp/hari (TikTok Ads Scanner); null untuk Shopee
  cpc_maks: number | null; // Rp (Shopee Screening SKU); null untuk TikTok
}

/** Satu video winning (TikTok Ads Scanner). */
export interface RisetVideo {
  url: string;
  kreator: string;
  caption: string;
  sku: string;
  gpm: number | null;
  gmv: number;
}

/** Riset yang tersimpan di sebuah kampanye. */
export interface RisetKampanye {
  run_id: string;
  sku: RisetSku[];
  video: RisetVideo[];
}

/** Hasil riset terbaru satu klien — GET /clients/{id}/riset-iklan. */
export interface HasilRiset {
  run_id: string;
  platform: string; // 'Shopee Ads' | 'TikTok Shop Ads'
  dibuat_pada: string;
  sku: RisetSku[];
  video: RisetVideo[];
}

/** Klien yang ditugaskan ke seorang advertiser — GET /ads/klien-ditugaskan. */
export interface KlienAdvertiser {
  client_id: string;
  toko: string;
  am_nama: string;
  layanan: string[];
  advertiser_nama: string[];
  jumlah_brief: number;
  riset_shopee_terakhir: string | null;
  riset_tiktok_terakhir: string | null;
}

/** Klien ber-AM + advertiser tiap layanannya — GET /account/penugasan-advertiser. */
export interface PenugasanAdvertiser {
  client_id: string;
  toko: string;
  nama_pic: string;
  am_nama: string;
  services: { service_id: string; name: string; assigned_advertiser_id: string; assigned_advertiser_nama: string }[];
}

export function getRisetIklan(clientId: string): Promise<{ data: HasilRiset[] }> {
  return api.get<{ data: HasilRiset[] }>(`/clients/${clientId}/riset-iklan`);
}

export function listKlienDitugaskan(): Promise<{ data: KlienAdvertiser[] }> {
  return api.get<{ data: KlienAdvertiser[] }>('/ads/klien-ditugaskan');
}

export function listPenugasanAdvertiser(): Promise<{ data: PenugasanAdvertiser[] }> {
  return api.get<{ data: PenugasanAdvertiser[] }>('/account/penugasan-advertiser');
}

/** Dua pintu riset untuk satu klien. */
export function linkRiset(clientId: string): { shopee: string; tiktok: string } {
  const q = encodeURIComponent(clientId);
  return { shopee: `/ads/screening?client=${q}`, tiktok: `/ads/scanner?client=${q}` };
}

/** Σ saran budget harian SKU terpilih; `null` bila tak satu pun membawa saran. */
export function saranBudgetHarian(sku: readonly RisetSku[], dipilih: ReadonlySet<string>): number | null {
  const angka = sku.filter((s) => dipilih.has(s.kode) && s.budget_harian !== null).map((s) => s.budget_harian as number);
  return angka.length === 0 ? null : angka.reduce((a, b) => a + b, 0);
}

/** URL video hanya dijadikan tautan bila http(s): asalnya berkas unggahan. */
export function urlAman(url: string): string | null {
  return /^https?:\/\//i.test(url) ? url : null;
}

/** Judul + deskripsi Permintaan Top-up Saldo; nominal ikut di keduanya supaya Finance membacanya di antrean. */
export function isiTopUp(klien: string, platform: string, nominalDisplay: string, catatan: string): { judul: string; deskripsi: string } {
  return {
    judul: `Top-up saldo ${platform} ${klien} ${nominalDisplay}`.replace(/\s+/g, ' ').trim(),
    deskripsi: [`Klien: ${klien}`, `Platform: ${platform}`, `Nominal: ${nominalDisplay}`, catatan.trim() && `Catatan: ${catatan.trim()}`]
      .filter(Boolean)
      .join('\n'),
  };
}
