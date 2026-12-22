import { api } from './api';

/**
 * M23 Master Deck AM — tipe respons API (`/api/v1/account/master-deck/**`),
 * cermin `apps/api/src/lib/wire.ts` `MasterDeck*Wire`. Dijaga `shape-parity.test.ts`.
 *
 * Layar: `app/(shell)/account/master-deck/**`.
 *
 * Dokumen deck sendiri tidak dikirim sebagai JSON: layar menampilkannya sebagai
 * HTML (`masterDeckHtmlUrl`) di dalam bingkai, dan menyunting lewat daftar
 * operasi (`suntingMasterDeck`).
 */

export type ModeMasterDeck = 'onboarding' | 'weekly' | 'monthly';

export const LABEL_MODE_MASTER_DECK: Record<ModeMasterDeck, string> = {
  onboarding: 'Onboarding',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

export interface MasterDeck {
  id: string;
  client_id: string;
  client_platform_id: number;
  klien_nama: string;
  platform: string;
  mode: string;
  periode_mulai: string;
  periode_selesai: string;
  revisi: number;
  data_disegarkan_pada: string;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
  boleh_sunting: boolean;
}

/** Jumlah bidang teks per status asal-usul. */
export interface MasterDeckHitung {
  /** Diisi dari data sistem (Laporan PDT, Strategi, data klien). */
  data: number;
  /** Usulan mesin dari angka sistem (target +20%, status capaian, kalimat temuan). */
  usulan: number;
  /** Masih teks contoh dari deck acuan — wajib diganti atau dikonfirmasi. */
  contoh: number;
  /** Datanya tidak ada di sistem — harus diisi manual. */
  perlu_data: number;
  /** Sudah diisi/dikonfirmasi AM. */
  isian: number;
  /** Usulan AI (M23 §4.4) yang belum ditinjau AM — tampilan cetak masih membawa pita DRAF. */
  usulan_ai: number;
}

export interface MasterDeckSlide extends MasterDeckHitung {
  kunci: string;
  nomor: string;
  judul: string;
  tampil: boolean;
  dalam_mode: boolean;
  panduan: string;
}

export interface MasterDeckDetail extends MasterDeck {
  slide: MasterDeckSlide[];
  total: MasterDeckHitung;
}

export interface MasterDeckSlideHtml {
  kunci: string;
  html: string;
}

export interface MasterDeckSunting {
  deck: MasterDeckDetail;
  slide_html: MasterDeckSlideHtml[];
  muat_ulang: boolean;
}

export interface MasterDeckAiTolak {
  alasan: string;
  jumlah: number;
}

/** Satu usulan AI yang ditulis + dasarnya (data yang dipakai model). */
export interface MasterDeckAiUsulan {
  path: string;
  slide: string;
  teks: string;
  dasar: string;
}

export interface MasterDeckAiRingkas {
  /** Bidang yang ditawarkan ke model. */
  ditawarkan: number;
  /** Bidang yang lolos saringan dan ditulis sebagai usulan AI. */
  diisi: number;
  /** Bidang yang dikembalikan model tapi ditolak saringan (bukan bidang, kepanjangan, angka tanpa sumber, …). */
  ditolak: number;
  ditolak_per_alasan: MasterDeckAiTolak[];
  usulan: MasterDeckAiUsulan[];
  model: string;
  token_masuk: number;
  token_keluar: number;
  token_cache_baca: number;
  token_cache_tulis: number;
}

/** Hasil `isiAiMasterDeck` — bentuk sunting + ringkasan kerja model. */
export interface MasterDeckIsiAi extends MasterDeckSunting {
  ai: MasterDeckAiRingkas;
}

/**
 * Satu operasi sunting — bentuknya ditentukan dokumen deck di dalam bingkai
 * (`packages/core/src/masterdeck/render.ts`) dan divalidasi server; layar hanya
 * meneruskan.
 */
export type OpMasterDeck = Record<string, unknown> & { op: string };

export function daftarMasterDeck(saring: { clientId?: string; clientPlatformId?: number } = {}): Promise<MasterDeck[]> {
  const q = new URLSearchParams();
  if (saring.clientId) q.set('client_id', saring.clientId);
  if (saring.clientPlatformId) q.set('client_platform_id', String(saring.clientPlatformId));
  const s = q.toString();
  return api.get<MasterDeck[]>(`/account/master-deck${s ? `?${s}` : ''}`);
}

export interface BuatMasterDeckBody { client_platform_id: number; mode: ModeMasterDeck; periode_mulai: string }
export function buatMasterDeck(masuk: BuatMasterDeckBody): Promise<MasterDeckDetail> {
  const body: BuatMasterDeckBody = { client_platform_id: masuk.client_platform_id, mode: masuk.mode, periode_mulai: masuk.periode_mulai };
  return api.post<MasterDeckDetail>('/account/master-deck', body);
}

export function bacaMasterDeck(id: string): Promise<MasterDeckDetail> {
  return api.get<MasterDeckDetail>(`/account/master-deck/${encodeURIComponent(id)}`);
}

export function suntingMasterDeck(id: string, revisi: number, ops: OpMasterDeck[]): Promise<MasterDeckSunting> {
  return api.post<MasterDeckSunting>(`/account/master-deck/${encodeURIComponent(id)}/sunting`, { revisi, ops });
}

export function segarkanMasterDeck(id: string, revisi: number): Promise<MasterDeckSunting> {
  return api.post<MasterDeckSunting>(`/account/master-deck/${encodeURIComponent(id)}/segarkan`, { revisi });
}

/** Minta model bahasa mengusulkan narasi untuk bidang analisa & rekomendasi yang masih contoh (bisa ±1 menit). */
export function isiAiMasterDeck(id: string, revisi: number): Promise<MasterDeckIsiAi> {
  return api.post<MasterDeckIsiAi>(`/account/master-deck/${encodeURIComponent(id)}/isi-ai`, { revisi });
}

/** `<iframe src>`/`<a href>` langsung (cookie sesi), pola `brandDeckHtmlUrl`. `versi` memaksa muat ulang bingkai. */
export function masterDeckHtmlUrl(id: string, opsi: { sunting?: boolean; versi?: number } = {}): string {
  const q = new URLSearchParams();
  if (opsi.sunting) q.set('sunting', '1');
  if (opsi.versi !== undefined) q.set('v', String(opsi.versi));
  const s = q.toString();
  return `/api/v1/account/master-deck/${encodeURIComponent(id)}/html${s ? `?${s}` : ''}`;
}

/** Awal periode dari masukan form: weekly → Senin minggu itu; lainnya → tanggal 1 bulan itu. */
export function awalPeriodeMasterDeck(mode: ModeMasterDeck, masukan: string): string | null {
  if (mode === 'weekly') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(masukan)) return null;
    const t = new Date(`${masukan}T00:00:00Z`);
    if (Number.isNaN(t.getTime())) return null;
    const mundur = (t.getUTCDay() + 6) % 7;
    t.setUTCDate(t.getUTCDate() - mundur);
    return t.toISOString().slice(0, 10);
  }
  return /^\d{4}-\d{2}$/.test(masukan) ? `${masukan}-01` : null;
}
