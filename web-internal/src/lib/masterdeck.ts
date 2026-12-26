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

export type ModeMasterDeck = 'onboarding' | 'weekly' | 'monthly' | 'lite';

export const LABEL_MODE_MASTER_DECK: Record<ModeMasterDeck, string> = {
  onboarding: 'Onboarding',
  weekly: 'Weekly',
  monthly: 'Monthly',
  lite: 'Lite · Pertemuan pertama',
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

/** Bentuk deck yang disarankan server dari paket layanan klien. Hanya saran. */
export interface MasterDeckSaran {
  lite: boolean;
  layanan: string[];
  alasan: string;
}

export function saranMasterDeck(clientPlatformId: number): Promise<MasterDeckSaran> {
  return api.get<MasterDeckSaran>(`/account/master-deck/saran?client_platform_id=${clientPlatformId}`);
}

/** Isi satu slot gambar deck Lite. `dataBase64` = isi berkas tanpa awalan `data:`. */
export function unggahGambarMasterDeck(id: string, revisi: number, slot: string, dataBase64: string): Promise<MasterDeckSunting> {
  return api.post<MasterDeckSunting>(`/account/master-deck/${encodeURIComponent(id)}/gambar`, { revisi, slot, data_base64: dataBase64 });
}

/** Sisi terpanjang gambar sesudah diperkecil di peramban — cukup tajam untuk slide 1280 px saat dicetak. */
export const SISI_GAMBAR_MASTER_DECK = 1600;
/** Sama dengan `BATAS_GAMBAR_BYTE` mesin. */
const BATAS_GAMBAR = 3 * 1024 * 1024;

/** Ukuran sesudah diperkecil; tidak pernah memperbesar. */
export function ukuranGambarMasterDeck(lebar: number, tinggi: number): { lebar: number; tinggi: number } {
  const skala = Math.min(1, SISI_GAMBAR_MASTER_DECK / Math.max(lebar, tinggi));
  return { lebar: Math.max(1, Math.round(lebar * skala)), tinggi: Math.max(1, Math.round(tinggi * skala)) };
}

/** Perkecil screenshot di peramban, lalu kembalikan base64-nya: PNG bila muat, JPEG bila PNG-nya kebesaran. */
export async function siapkanGambarMasterDeck(berkas: Blob): Promise<string> {
  const gambar = await createImageBitmap(berkas).catch(() => null);
  if (!gambar) throw new Error('[berkas harus berupa gambar PNG, JPEG, atau WebP]');
  const { lebar, tinggi } = ukuranGambarMasterDeck(gambar.width, gambar.height);
  const kanvas = document.createElement('canvas');
  kanvas.width = lebar;
  kanvas.height = tinggi;
  const ctx = kanvas.getContext('2d');
  if (!ctx) throw new Error('[gambar tidak bisa diolah di peramban ini]');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, lebar, tinggi);
  ctx.drawImage(gambar, 0, 0, lebar, tinggi);
  gambar.close();
  const jadi = (jenis: string, mutu?: number): Promise<Blob | null> => new Promise((r) => { kanvas.toBlob(r, jenis, mutu); });
  let hasil = await jadi('image/png');
  if (!hasil || hasil.size > BATAS_GAMBAR) hasil = await jadi('image/jpeg', 0.88);
  if (!hasil || hasil.size > BATAS_GAMBAR) throw new Error('[ukuran gambar maksimal 3 MB]');
  const isi = hasil;
  return new Promise((selesai, gagal) => {
    const r = new FileReader();
    r.onload = () => selesai(String(r.result).split(',')[1] ?? '');
    r.onerror = () => gagal(new Error('[gambar tidak bisa dibaca]'));
    r.readAsDataURL(isi);
  });
}

/** Minta model bahasa mengusulkan narasi untuk bidang analisa & rekomendasi yang masih contoh (bisa ±1 menit). */
export function isiAiMasterDeck(id: string, revisi: number): Promise<MasterDeckIsiAi> {
  return api.post<MasterDeckIsiAi>(`/account/master-deck/${encodeURIComponent(id)}/isi-ai`, { revisi });
}

/** `<iframe src>`/`<a href>` langsung (cookie sesi). `versi` memaksa muat ulang bingkai. */
export function masterDeckHtmlUrl(id: string, opsi: { sunting?: boolean; catatan?: boolean; versi?: number } = {}): string {
  const q = new URLSearchParams();
  if (opsi.sunting) q.set('sunting', '1');
  if (opsi.catatan) q.set('catatan', '1');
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
