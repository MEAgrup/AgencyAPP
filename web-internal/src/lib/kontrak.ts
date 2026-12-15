/**
 * Draft Kontrak (SPK) Otomatis — keputusan 2026-12-15
 * (`docs/decisions/2026-12-15-draft-kontrak-otomatis.md`).
 *
 * Alur: tim mengisi Data Kontrak di halaman prospek → begitu negosiasi Approved
 * / Auto Approved DAN data lengkap, sistem membuat draft SPK (.docx) per varian
 * dari template Legal. Draft → Direview → Final (nomor SPK dialokasikan saat
 * Final). Server otoritasnya; gerbang di sini hanya menyembunyikan tombol yang
 * pasti ditolak.
 */
import { api } from '@/lib/api';
import type { Role } from '@/lib/types';

export const STATUS_DRAFT = '[Draft]';
export const STATUS_DIREVIEW = '[Direview]';
export const STATUS_FINAL = '[Final]';
export const STATUS_DIBATALKAN = '[Dibatalkan]';

export const NAMA_VARIAN: Record<string, string> = {
  // Sumber: docs/legal/templates/01-matriks-varian.md §2.
  '2A': 'Riset & Awareness Ads (Shopee)',
  '2B': 'Traffic Marketplace Basic',
  '2C': 'Meta Ads CPAS x Shopee Premium',
  '2D': 'Pengajuan Shopee Mall',
  '2E': 'Endorsement Konten TikTok Basic',
  '2F': 'GMV Max Basic',
  '2G': 'Buka Toko Online Basic',
  '2H': 'Content Service Premium',
  '2I': 'Shopee Booster Basic',
};
export const VARIAN = Object.keys(NAMA_VARIAN);
/** Varian yang memakai Lampiran 3 (komisi atas omzet). */
export const VARIAN_BERKOMISI = new Set(['2B', '2C', '2F', '2I']);

export const BENTUK_USAHA = [
  { value: 'PT', label: 'PT (Perseroan Terbatas)' },
  { value: 'CV', label: 'CV' },
  { value: 'perorangan', label: 'Perorangan (usaha dagang)' },
] as const;

export const SKEMA_KOMISI = [
  { value: 'skema1', label: 'Skema 1 — persen dari omzet' },
  { value: 'skema2', label: 'Skema 2 — persen dari kenaikan di atas Baseline' },
  { value: 'tanpa_komisi', label: 'Tanpa komisi (keputusan tim)' },
] as const;

export const AKSI_LABEL: Record<string, string> = {
  ajukan_review: 'Ajukan Review',
  kembalikan_draft: 'Kembalikan ke Draft',
  finalkan: 'Finalkan',
  batalkan: 'Batalkan',
};

export interface KontrakTermin {
  nominal: string | null;
  persen: string | null;
  jatuh_tempo: string | null;
}

export interface KontrakData {
  attempt_id: string;
  client_id: string | null;
  nama_klien_legal: string | null;
  bentuk_usaha: string | null;
  nama_usaha: string | null;
  alamat: string | null;
  nib: string | null;
  npwp: string | null;
  nik: string | null;
  wakil_nama: string | null;
  wakil_jabatan: string | null;
  kanal_email: string | null;
  kanal_whatsapp: string | null;
  narahubung_nama: string | null;
  narahubung_jabatan: string | null;
  skema_bayar: string | null;
  termin: KontrakTermin[];
  skema_komisi: string | null;
  komisi_persen: string | null;
  baseline_nominal: string | null;
  baseline_periode: string | null;
  tanpa_binding: boolean;
  durasi_paket_hari: number | null;
  talangan_persen: string | null;
  penanda_tangan_direksi: boolean;
  penanda_tangan_nama: string;
  penanda_tangan_jabatan: string;
  surat_kuasa_nomor: string | null;
  surat_kuasa_tanggal: string | null;
  tanggal_ttd: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

export interface KontrakCakupan {
  master_service_id: string;
  nama: string;
  platform: string;
  harga: string;
}

export interface KontrakDraft {
  id: string;
  attempt_id: string;
  client_id: string | null;
  varian: string;
  status: string;
  nomor_spk: string | null;
  versi_aktif: number;
  flag_kuning: boolean;
  nilai_biaya_jasa: string | null;
  sumber: string;
  gagal_pesan: string | null;
  cakupan: KontrakCakupan[];
  final_oleh: string | null;
  final_pada: string | null;
  created_at: string;
  updated_at: string;
}

export interface KontrakKurungSiku {
  bagian: string;
  label: string;
  teks: string;
}

export interface KontrakRingkasan {
  dokumen: string;
  nama_layanan: string;
  modul: string;
  sudah_diisi: string[];
  masih_kosong: KontrakKurungSiku[];
  non_standar: string[];
  penyimpangan_f: string;
  peringatan: string[];
  sebelum_kirim: string[];
  kartu_varian: string[];
  petunjuk_internal: string[];
  kuning_belum_disetujui: boolean;
  ada_kuning: boolean;
}

export interface KontrakVersi {
  no_versi: number;
  alasan: string;
  final: boolean;
  dibuat_oleh: string;
  dibuat_pada: string;
  ukuran_bytes: number;
  jumlah_kurung_siku: number;
}

export interface KontrakPenyimpangan {
  id: string;
  jenis: string;
  kategori: string;
  teks: string;
  dibuat_oleh: string;
  dibuat_nama: string | null;
  dibuat_pada: string;
  disetujui_oleh: string | null;
  disetujui_nama: string | null;
  disetujui_pada: string | null;
}

export interface KontrakDraftDetail extends KontrakDraft {
  versi: KontrakVersi[];
  penyimpangan: KontrakPenyimpangan[];
  ringkasan: KontrakRingkasan | null;
  pratinjau_html: string | null;
  data_berubah: boolean;
  template_berubah: boolean;
  boleh_tulis: boolean;
  boleh_final: boolean;
  boleh_setujui_kuning: boolean;
  aksi: string[];
  /** false = Sales Head untuk kontrak belum diatur → draft belum bisa difinalkan siapa pun. */
  sales_head_diatur: boolean;
}

export interface KontrakSaran {
  nama_toko: string | null;
  kota: string | null;
  nama_pic: string | null;
  email: string | null;
  whatsapp: string | null;
  gmv_baseline_qualified: string | null;
  termin_dari_closing: KontrakTermin[] | null;
  skema_bayar_closing: string | null;
}

export interface KontrakKelengkapan {
  varian: string;
  lengkap: boolean;
  kurang: string[];
}

export interface KontrakFinalTerbaru {
  id: string;
  nomor_spk: string;
  skema_bayar: string | null;
}

export interface KontrakPanel {
  attempt_id: string;
  attempt_status: string;
  client_id: string | null;
  data: KontrakData | null;
  saran: KontrakSaran | null;
  kelengkapan: KontrakKelengkapan[];
  draft: KontrakDraft[];
  layanan_tanpa_peta: string[];
  pesan_tanpa_peta: string | null;
  boleh_tulis: boolean;
  boleh_baca_data: boolean;
  /** false = Sales Head untuk kontrak belum diatur → draft belum bisa difinalkan siapa pun. */
  sales_head_diatur: boolean;
  final_terbaru: KontrakFinalTerbaru | null;
}

export interface KontrakPeta {
  master_service_id: string;
  nama: string;
  aktif: boolean;
  varian: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

/** Badan PUT Data Kontrak — semua kunci opsional; kunci yang tidak dikirim tidak diubah. */
export interface KontrakDataBody {
  nama_klien_legal?: string | null;
  bentuk_usaha?: string | null;
  nama_usaha?: string | null;
  alamat?: string | null;
  nib?: string | null;
  npwp?: string | null;
  nik?: string | null;
  wakil_nama?: string | null;
  wakil_jabatan?: string | null;
  kanal_email?: string | null;
  kanal_whatsapp?: string | null;
  narahubung_nama?: string | null;
  narahubung_jabatan?: string | null;
  skema_bayar?: string | null;
  termin?: KontrakTermin[];
  skema_komisi?: string | null;
  komisi_persen?: string | null;
  baseline_nominal?: string | null;
  baseline_periode?: string | null;
  tanpa_binding?: boolean;
  durasi_paket_hari?: number | null;
  talangan_persen?: string | null;
  penanda_tangan_direksi?: boolean;
  penanda_tangan_nama?: string | null;
  penanda_tangan_jabatan?: string | null;
  surat_kuasa_nomor?: string | null;
  surat_kuasa_tanggal?: string | null;
  tanggal_ttd?: string | null;
}

const enc = encodeURIComponent;

export function getPanelAttempt(attemptId: string): Promise<KontrakPanel> {
  return api.get<KontrakPanel>(`/attempts/${enc(attemptId)}/kontrak`);
}

export function simpanDataKontrak(attemptId: string, body: KontrakDataBody): Promise<KontrakPanel> {
  return api.put<KontrakPanel>(`/attempts/${enc(attemptId)}/kontrak`, body);
}

export function getPanelClient(clientId: string): Promise<{ data: KontrakPanel | null }> {
  return api.get<{ data: KontrakPanel | null }>(`/clients/${enc(clientId)}/kontrak`);
}

export function getDraftKontrak(id: string): Promise<KontrakDraftDetail> {
  return api.get<KontrakDraftDetail>(`/kontrak/${enc(id)}`);
}

export function buatUlangDraft(id: string): Promise<KontrakDraftDetail> {
  return api.post<KontrakDraftDetail>(`/kontrak/${enc(id)}/buat-ulang`);
}

export function ubahStatusDraft(id: string, aksi: string): Promise<KontrakDraftDetail> {
  return api.post<KontrakDraftDetail>(`/kontrak/${enc(id)}/status`, { aksi });
}

export function tambahPenyimpangan(id: string, kategori: string, teks: string): Promise<KontrakDraftDetail> {
  return api.post<KontrakDraftDetail>(`/kontrak/${enc(id)}/penyimpangan`, { kategori, teks });
}

export function setujuiPenyimpangan(id: string, pid: string): Promise<KontrakDraftDetail> {
  return api.post<KontrakDraftDetail>(`/kontrak/${enc(id)}/penyimpangan/${enc(pid)}/setujui`);
}

export function cabutPenyimpangan(id: string, pid: string): Promise<KontrakDraftDetail> {
  return api.post<KontrakDraftDetail>(`/kontrak/${enc(id)}/penyimpangan/${enc(pid)}/cabut`);
}

export function unduhDraft(id: string, versi?: number): Promise<{ url: string; nama_berkas: string }> {
  const q = versi === undefined ? '' : `?versi=${versi}`;
  return api.get<{ url: string; nama_berkas: string }>(`/kontrak/${enc(id)}/unduh${q}`);
}

export function listPeta(): Promise<{ data: KontrakPeta[] }> {
  return api.get<{ data: KontrakPeta[] }>('/kontrak/peta');
}

export function setPeta(masterServiceId: string, varian: string | null): Promise<{ data: KontrakPeta[] }> {
  return api.put<{ data: KontrakPeta[] }>('/kontrak/peta', { master_service_id: masterServiceId, varian });
}

/** Kelola peta layanan → varian: Director & Sales Admin (cermin `kontrak.canKelolaPeta`). */
export function canKelolaPeta(role: Role | null | undefined): boolean {
  return !!role && (!!role.director || !!role.sales_admin);
}

/** Skema bayar Closing Form → skema kontrak (cermin `kontrak.skemaBayarDariClosing`). */
export function skemaBayarDariClosing(scheme: string): 'lunas' | 'termin' {
  return scheme === '[Bayar Penuh (Lunas)]' ? 'lunas' : 'termin';
}

export function labelSkemaBayar(s: string | null | undefined): string {
  if (s === 'lunas') return 'Lunas (sekali bayar)';
  if (s === 'termin') return 'Termin';
  return '—';
}

export function labelVarian(v: string): string {
  return NAMA_VARIAN[v] ? `${v} · ${NAMA_VARIAN[v]}` : v;
}

const STATUS_BADGE: Record<string, string> = {
  [STATUS_DRAFT]: 'badge badge-gray',
  [STATUS_DIREVIEW]: 'badge badge-amber',
  [STATUS_FINAL]: 'badge badge-green',
  [STATUS_DIBATALKAN]: 'badge badge-red',
};

export function kelasStatus(status: string): string {
  return STATUS_BADGE[status] ?? 'badge badge-gray';
}

/** Tautan internal draft (dipakai isi otomatis "Link Kontrak SPK/MoU" di Closing Form). */
export function tautanDraft(id: string, origin: string): string {
  return `${origin}/kontrak/${enc(id)}`;
}
