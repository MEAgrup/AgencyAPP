import { api } from './api';

/**
 * M22 Brand Deck — tipe respons API (`/api/v1/account/brand-deck/**`), cermin
 * `apps/api/src/lib/wire.ts` `BrandDeck*Wire`. Dijaga `shape-parity.test.ts`.
 *
 * Layar: `app/(shell)/account/brand-deck/**` (Fase 4).
 *
 * `payload` adalah dokumen beku berversi `cdps.branddeck.v1` milik mesin
 * `@cdps/core` branddeck — opak di lapisan ini.
 */

export interface BrandDeck {
  id: string;
  client_id: string;
  contract_id: string;
  toko: string;
  periode_mulai: string;
  periode_akhir: string;
  created_by: string;
  created_at: string;
}

export interface BrandDeckPublikasi {
  kiriman_id: number;
  status: string;
  narasi_revisi: number | null;
  diajukan_oleh: string | null;
  diajukan_pada: string | null;
  diterbitkan_oleh: string | null;
  diterbitkan_pada: string | null;
  alasan_kembali: string | null;
  alasan_cabut: string | null;
}

export interface BrandDeckKiriman {
  id: number;
  deck_id: string;
  jenis: string;
  strategi_id: string;
  strategi_versi_no: number;
  mesin_versi: string;
  konfig_versi: number;
  tanggal_potong: Record<string, unknown>;
  qc_gagal: number;
  dirakit_oleh: string;
  dirakit_pada: string;
  menggantikan_kiriman_id: number | null;
  publikasi: BrandDeckPublikasi;
}

export interface BrandDeckIsian {
  id: number;
  kunci: string;
  channel: string | null;
  nilai: unknown;
  diisi_oleh: string;
  diisi_pada: string;
}

export interface BrandDeckDetail {
  deck: BrandDeck;
  kiriman: BrandDeckKiriman[];
  isian: BrandDeckIsian[];
  boleh_tulis: boolean;
  boleh_terbitkan: boolean;
  /** Kewajiban klien dari Strategi (aset A-14 + ketergantungan E-12) yang tanggalnya diisi di formulir. */
  kewajiban_tanggal: BrandDeckKewajibanTanggal[];
  /** Kata kunci Strategi B-5.4 per channel — baris formulir volume kata kunci. */
  kata_kunci_strategi: BrandDeckKataKunci[];
  /** Produk PDT bulan terakhir per channel — pilihan formulir lini produk / pengelompokan listing. */
  sku_pilihan: BrandDeckSkuPilihan[];
}

export interface BrandDeckKewajibanTanggal {
  kunci: string;
  label: string;
  sumber: string;
}

export interface BrandDeckKataKunci {
  channel: string;
  keyword: string;
}

export interface BrandDeckSkuPilihan {
  channel: string;
  id: string;
  nama: string;
  gmv: number | null;
  punya_id_platform: boolean;
}

export interface BrandDeckDaftarBaris {
  deck: BrandDeck;
  kiriman_terbaru: BrandDeckKiriman | null;
}

export interface BrandDeckQc {
  id: string;
  hasil: string;
  field: string[];
  pesan: string;
}

export interface BrandDeckNarasi {
  revisi: number;
  sumber: string;
  slot: Record<string, string>;
  ditulis_oleh: string;
  ditulis_pada: string;
}

export interface BrandDeckKirimanDetail {
  kiriman: BrandDeckKiriman;
  payload: Record<string, unknown>;
  narasi_terbaru: BrandDeckNarasi;
  narasi_terpaku: BrandDeckNarasi | null;
  qc_ulang: BrandDeckQc[];
  boleh_tulis: boolean;
  boleh_terbitkan: boolean;
  /** Pembukaan oleh klien di portal (log akses); null = belum pernah dibuka. */
  dibuka_klien: BrandDeckDibukaKlien | null;
}

export interface BrandDeckDibukaKlien {
  pertama: string;
  terakhir: string;
  jumlah: number;
  jumlah_kontak: number;
}

/** Satu kewajiban Brand Analysis (kontrak × siklus 90 hari). */
export interface BrandDeckKewajiban {
  contract_id: string;
  client_id: string;
  toko: string;
  am_id: string | null;
  am_nama: string | null;
  siklus_ke: number;
  siklus_mulai: string;
  siklus_akhir: string;
  strategi_aktif_pada: string;
  tenggat: string;
  deck_id: string | null;
  terbit_pertama: string | null;
  status: string;
}

export const LABEL_KEPATUHAN: Record<string, string> = {
  tepat_waktu: 'Terbit tepat waktu',
  terlambat: 'Terbit terlambat',
  lewat_tenggat: 'Belum dibuat — lewat tenggat',
  berjalan: 'Belum terbit — masih dalam tenggat',
};

export interface BrandDeckPratinjau {
  payload: Record<string, unknown>;
  narasi: Record<string, string>;
  qc: BrandDeckQc[];
}

// ---------------------------------------------------------------------------
// Konstanta tampilan
// ---------------------------------------------------------------------------

export const STATUS_DECK = { draf: '[Draf]', diajukan: '[Diajukan]', terbit: '[Terbit]', dicabut: '[Dicabut]' } as const;

/**
 * Cermin `KUNCI_ISIAN` mesin (`@cdps/core` branddeck `types.ts`), dengan label layar.
 * `wajib` = isian yang tampil ke klien; kosong ⇒ QC-17 gagal dan deck tidak bisa
 * diajukan (keputusan 2026-11-26 m22-isian-wajib). Mesinnya tetap gerbang:
 * isian per channel hanya dituntut untuk channel yang slidenya memakainya
 * (mis. posisi GMV kategori hanya TikTok), dan daftar persisnya terlihat di
 * hasil QC pratinjau.
 */
export const KUNCI_ISIAN: readonly { kunci: string; label: string; perChannel: boolean; wajib: boolean }[] = [
  { kunci: 'persona', label: 'Kelompok pembeli (persona)', perChannel: false, wajib: true },
  { kunci: 'lini_produk', label: 'Lini produk', perChannel: true, wajib: true },
  { kunci: 'kutipan_ulasan', label: 'Kutipan ulasan (3)', perChannel: false, wajib: true },
  { kunci: 'pesan_utama', label: 'Pesan utama', perChannel: false, wajib: true },
  { kunci: 'klaim_boleh', label: 'Klaim yang boleh', perChannel: false, wajib: true },
  { kunci: 'klaim_tidak_boleh', label: 'Klaim yang tidak boleh', perChannel: false, wajib: false },
  { kunci: 'listing_grup', label: 'Pengelompokan listing', perChannel: true, wajib: false },
  { kunci: 'posisi_gmv_kategori', label: 'Posisi GMV kategori (TikTok)', perChannel: true, wajib: true },
  { kunci: 'volume_kata_kunci', label: 'Volume kata kunci', perChannel: true, wajib: true },
  { kunci: 'tindakan_b6', label: 'Tindakan evaluasi B6 (3, deck evaluasi)', perChannel: true, wajib: true },
  { kunci: 'langkah_berikutnya', label: 'Langkah berikutnya C2 (3)', perChannel: false, wajib: true },
  { kunci: 'tanggal_kewajiban', label: 'Tanggal kewajiban klien', perChannel: false, wajib: true },
  { kunci: 'wawasan_penjualan_iklan', label: 'Wawasan Bisnis: penjualan dari iklan (tampil ke klien)', perChannel: true, wajib: false },
  { kunci: 'wawasan_affiliate', label: 'Wawasan Bisnis: affiliate (tampil ke klien)', perChannel: true, wajib: false },
];

export const CHANNEL_DECK: readonly { value: 'shopee' | 'tiktok'; label: string }[] = [
  { value: 'shopee', label: 'Shopee' },
  { value: 'tiktok', label: 'TikTok Shop dan Tokopedia' },
];

export type JenisKirimanDeck = 'penuh' | 'evaluasi';
export type ModeRenderDeck = 'klien' | 'internal';

/** Ringkasan `payload.meta` + `payload.slides` yang dipakai layar (payload tetap opak di wire). */
export interface RingkasanPayload {
  deckId: string | null;
  jumlahSlide: number;
  slotNarasi: string[];
  perluData: { slide: string; path: string; pesan: string }[];
}

export function ringkasPayload(payload: Record<string, unknown>): RingkasanPayload {
  const meta = (payload.meta ?? {}) as { deckId?: unknown };
  const slides = Array.isArray(payload.slides) ? (payload.slides as Record<string, unknown>[]) : [];
  const slot: string[] = [];
  const perlu: RingkasanPayload['perluData'] = [];
  for (const s of slides) {
    const kode = `${String(s.kode ?? '')}${s.channel ? `.${String(s.channel)}` : ''}`;
    for (const n of Array.isArray(s.narasiSlot) ? s.narasiSlot : []) if (typeof n === 'string') slot.push(n);
    for (const t of Array.isArray(s.tanda) ? (s.tanda as Record<string, unknown>[]) : []) {
      if (t.status === 'perlu_data') perlu.push({ slide: kode, path: String(t.path ?? ''), pesan: String(t.pesan ?? '') });
    }
  }
  return { deckId: typeof meta.deckId === 'string' ? meta.deckId : null, jumlahSlide: slides.length, slotNarasi: slot, perluData: perlu };
}

// ---------------------------------------------------------------------------
// API — `/api/v1/account/brand-deck/**` (PRD M22 §6.6)
// ---------------------------------------------------------------------------

export function daftarBrandDeck(clientId: string): Promise<BrandDeckDaftarBaris[]> {
  return api.get<BrandDeckDaftarBaris[]>(`/account/brand-deck?client_id=${encodeURIComponent(clientId)}`);
}

export interface BuatDeckBody { contract_id: string }
export function buatBrandDeck(contractId: string): Promise<BrandDeckDetail> {
  const body: BuatDeckBody = { contract_id: contractId };
  return api.post<BrandDeckDetail>('/account/brand-deck', body);
}

export function bacaBrandDeck(id: string): Promise<BrandDeckDetail> {
  return api.get<BrandDeckDetail>(`/account/brand-deck/${encodeURIComponent(id)}`);
}

export interface JenisKirimanBody { jenis: JenisKirimanDeck }
export function pratinjauBrandDeck(id: string, jenis: JenisKirimanDeck): Promise<BrandDeckPratinjau> {
  const body: JenisKirimanBody = { jenis };
  return api.post<BrandDeckPratinjau>(`/account/brand-deck/${encodeURIComponent(id)}/pratinjau`, body);
}

export function rakitKirimanBrandDeck(id: string, jenis: JenisKirimanDeck): Promise<BrandDeckKirimanDetail> {
  const body: JenisKirimanBody = { jenis };
  return api.post<BrandDeckKirimanDetail>(`/account/brand-deck/${encodeURIComponent(id)}/kiriman`, body);
}

export interface IsianBody { kunci: string; channel: 'shopee' | 'tiktok' | null; nilai: unknown }
export function tulisIsianBrandDeck(id: string, isian: IsianBody): Promise<BrandDeckIsian> {
  const body: IsianBody = { kunci: isian.kunci, channel: isian.channel, nilai: isian.nilai };
  return api.post<BrandDeckIsian>(`/account/brand-deck/${encodeURIComponent(id)}/isian`, body);
}

export function bacaKirimanBrandDeck(kid: number): Promise<BrandDeckKirimanDetail> {
  return api.get<BrandDeckKirimanDetail>(`/account/brand-deck/kiriman/${kid}`);
}

export interface NarasiBody { slot: Record<string, string> }
export function suntingNarasiBrandDeck(kid: number, slot: Record<string, string>): Promise<BrandDeckNarasi> {
  const body: NarasiBody = { slot };
  return api.post<BrandDeckNarasi>(`/account/brand-deck/kiriman/${kid}/narasi`, body);
}

export function ajukanBrandDeck(kid: number): Promise<BrandDeckKirimanDetail> {
  return api.post<BrandDeckKirimanDetail>(`/account/brand-deck/kiriman/${kid}/ajukan`);
}

export function terbitkanBrandDeck(kid: number): Promise<BrandDeckKirimanDetail> {
  return api.post<BrandDeckKirimanDetail>(`/account/brand-deck/kiriman/${kid}/terbitkan`);
}

export interface AlasanBody { alasan: string }
export function kembalikanBrandDeck(kid: number, alasan: string): Promise<BrandDeckKirimanDetail> {
  const body: AlasanBody = { alasan };
  return api.post<BrandDeckKirimanDetail>(`/account/brand-deck/kiriman/${kid}/kembalikan`, body);
}

export function cabutBrandDeck(kid: number, alasan: string): Promise<BrandDeckKirimanDetail> {
  const body: AlasanBody = { alasan };
  return api.post<BrandDeckKirimanDetail>(`/account/brand-deck/kiriman/${kid}/cabut`, body);
}

export function bukaKembaliBrandDeck(kid: number): Promise<BrandDeckKirimanDetail> {
  return api.post<BrandDeckKirimanDetail>(`/account/brand-deck/kiriman/${kid}/buka-kembali`);
}

export function daftarKepatuhanBrandDeck(): Promise<BrandDeckKewajiban[]> {
  return api.get<BrandDeckKewajiban[]>('/account/brand-deck/kepatuhan');
}

/** `<a href>`/`<iframe src>` langsung (cookie sesi), pola `pdtLaporanHtmlUrl`. */
export function brandDeckHtmlUrl(kid: number, mode: ModeRenderDeck, download = false): string {
  return `/api/v1/account/brand-deck/kiriman/${kid}/html?mode=${mode}${download ? '&download=1' : ''}`;
}
