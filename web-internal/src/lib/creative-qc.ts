/**
 * Rantai QC aset Creative — SMO → AM → (opsional) Store Operation (PR-A,
 * keputusan `docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md`).
 *
 *   [Submitted]  --Loloskan QC (SMO)-->            [In Review] · Menunggu Review AM
 *   [Submitted]  --Revisi (SMO)-->                 [Revision Requested] · PIC yang sama
 *   [In Review]  --Approve (AM)-->                 [Approved]
 *   [In Review]  --Revisi (AM)-->                  [Revision Requested] · antrean Leader
 *   [In Review]  --Teruskan ke Store Ops (AM)-->   [In Review] · Di QC Store Ops
 *   [In Review]  --Loloskan (Store Ops)-->         [In Review] · Lolos QC Store Ops
 *   [In Review]  --Revisi (Store Ops)-->           [Revision Requested] · antrean Leader
 *
 * Semua tombol massal: centang → Notes per baris → tombol. Server memvalidasi
 * SEMUA baris dulu (all-or-nothing) dan mengembalikan laporan per baris.
 */
import { api } from '@/lib/api';
import type { Role } from '@/lib/types';
import type { AssetExecBatchReport } from '@/lib/creative';

export const PERAN_CREATIVE = ['smo', 'content_strategist', 'content_creator'] as const;
export type PeranCreative = (typeof PERAN_CREATIVE)[number];

export const PERAN_LABEL: Record<PeranCreative, string> = {
  smo: 'Social Media Officer (SMO)',
  content_strategist: 'Content Strategist',
  content_creator: 'Content Creator / Videographer',
};

/** Posisi QC aset [In Review]. */
export type QcPosisi = 'am_review' | 'store_ops_qc' | 'am_final';

export const POSISI_LABEL: Record<QcPosisi, string> = {
  am_review: 'Menunggu Review AM',
  store_ops_qc: 'Di QC Store Ops',
  am_final: 'Lolos QC Store Ops',
};

export const LANGKAH_LABEL: Record<string, string> = {
  smo_qc: 'QC SMO',
  am_review: 'Review AM',
  store_ops_qc: 'QC Store Ops',
};

export const KEPUTUSAN_LABEL: Record<string, string> = {
  lolos: 'Lolos',
  revisi: 'Revisi',
  teruskan_store_ops: 'Diteruskan ke Store Ops',
  approve: 'Approve',
};

export const ASAL_REVISI_LABEL: Record<string, string> = {
  smo: 'QC SMO',
  am: 'AM / CRO',
  store_ops: 'QC Store Ops',
};

export const MSG_CATATAN_REVISI_WAJIB = '[catatan revisi wajib diisi untuk setiap Asset yang dikembalikan]';
export const STORE_OPS_DIVISION = 'Store Operation';

/** Satu baris permintaan QC massal. */
export interface QcBarisInput {
  asset_id: string;
  catatan?: string;
}

/** Baris yang dicentang → body; catatan kosong tidak dikirim. */
export function toQcRows(ids: string[], notes: Record<string, string>): QcBarisInput[] {
  return ids.map((asset_id) => {
    const c = (notes[asset_id] ?? '').trim();
    return c === '' ? { asset_id } : { asset_id, catatan: c };
  });
}

/** Revisi wajib catatan di SETIAP baris — dicek di klien juga supaya pesan muncul sebelum kirim. */
export function revisiTanpaCatatan(ids: string[], notes: Record<string, string>): string[] {
  return ids.filter((id) => (notes[id] ?? '').trim() === '');
}

// --- Tujuh pintu batch -------------------------------------------------------

/** SMO / Leader: Loloskan QC → Review AM. */
export function qcLolosBatch(briefId: string, rows: QcBarisInput[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/review-batch`, { rows });
}
/** SMO / Leader: Revisi → Kembalikan Aset ke Content Creator (catatan wajib). */
export function qcRevisiBatch(briefId: string, rows: QcBarisInput[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/qc-revisi-batch`, { rows });
}
/** AM: Approve final. */
export function amApproveBatch(briefId: string, rows: QcBarisInput[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/approve-batch`, { rows });
}
/** AM: Revisi (ke Leader Video). */
export function amRevisiBatch(briefId: string, rows: QcBarisInput[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/am-revisi-batch`, { rows });
}
/** AM: Teruskan ke Administrative Assistant (Store Ops) untuk QC. */
export function teruskanStoreOpsBatch(
  briefId: string, rows: QcBarisInput[], ditugaskanKe?: string,
): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/teruskan-store-ops-batch`, {
    rows,
    ditugaskan_ke: ditugaskanKe ?? '',
  });
}
/** Store Ops: Loloskan (kembali ke AM untuk Approve final). */
export function storeOpsLolosBatch(briefId: string, rows: QcBarisInput[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/store-ops-lolos-batch`, { rows });
}
/** Store Ops: Revisi (ke Leader Video, catatan wajib). */
export function storeOpsRevisiBatch(briefId: string, rows: QcBarisInput[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/store-ops-revisi-batch`, { rows });
}

// --- Bacaan ------------------------------------------------------------------

export interface QcLangkahItem {
  id: number;
  langkah: string;
  keputusan: string;
  catatan: string | null;
  output_link_snapshot: string | null;
  ditugaskan_ke: string | null;
  actor_id: string;
  actor_nama: string;
  created_at: string;
}

export interface AssetQcStatus {
  asset_id: string;
  status: string;
  posisi: QcPosisi | null;
  riwayat: QcLangkahItem[];
}

export function listBriefQcStatus(briefId: string): Promise<{ data: AssetQcStatus[] }> {
  return api.get<{ data: AssetQcStatus[] }>(`/briefs/${briefId}/assets/qc-status`);
}

export interface SmoQcItem {
  asset_id: string;
  brief_id: string;
  brief_title: string;
  client_id: string;
  client_nama: string;
  asset_type: string;
  sequence_no: number;
  assigned_pic: string;
  pic_nama: string;
  output_link: string;
  submitted_at: string | null;
  pernah_dikembalikan: number;
}

export interface SmoQcQueue {
  data: SmoQcItem[];
  menunggu: number;
  lolos_hari_ini: number;
  revisi_hari_ini: number;
}

export function listSmoQcQueue(): Promise<SmoQcQueue> {
  return api.get<SmoQcQueue>('/creative/qc-queue');
}

export interface StoreOpsQcItem {
  asset_id: string;
  sequence_no: number;
  asset_type: string;
  output_link: string;
  status: string;
  brief_id: string;
  brief_title: string;
  deliverable_type: string;
  quantity_target: number;
  brief_instruksi: string;
  brief_referensi: string;
  brief_due_date: string | null;
  client_id: string;
  client_nama: string;
  diteruskan_at: string;
  am_id: string;
  am_nama: string;
  catatan_am: string | null;
  ditugaskan_ke: string | null;
  ditugaskan_nama: string | null;
}

export function listStoreOpsQcQueue(): Promise<{ data: StoreOpsQcItem[] }> {
  return api.get<{ data: StoreOpsQcItem[] }>('/store-ops/qc-queue');
}

export interface RevisiItem {
  asset_id: string;
  sequence_no: number;
  asset_type: string;
  brief_id: string;
  brief_title: string;
  client_id: string;
  client_nama: string;
  assigned_pic: string;
  pic_nama: string;
  asal: string;
  catatan: string | null;
  output_link_sebelumnya: string | null;
  dikembalikan_oleh: string;
  dikembalikan_oleh_nama: string;
  dikembalikan_at: string | null;
}

export function listRevisiQueue(): Promise<{ data: RevisiItem[] }> {
  return api.get<{ data: RevisiItem[] }>('/creative/revisi-queue');
}

export interface PeranPicRow {
  employee_id: string;
  nama: string;
  jabatan: string;
  level: string;
  peran: PeranCreative[];
  sumber: 'diatur' | 'bawaan';
}

export function listPeranPic(): Promise<{ data: PeranPicRow[] }> {
  return api.get<{ data: PeranPicRow[] }>('/creative/peran-pic');
}

export function setPeranPic(employeeId: string, peran: PeranCreative[]): Promise<PeranPicRow> {
  return api.put<PeranPicRow>('/creative/peran-pic', { employee_id: employeeId, peran });
}

export function getPeranSaya(): Promise<{ peran: PeranCreative[] }> {
  return api.get<{ peran: PeranCreative[] }>('/creative/peran-saya');
}

// --- Gerbang tampilan (server tetap memutuskan per baris) ----------------------

const isDirector = (r: Role | null): boolean => !!r?.director;
const isOdOnly = (r: Role | null): boolean => !!r?.od && !r?.director;

/** Tabel "Perlu QC Internal": SMO, Leader Creative (cadangan), Director. */
export function canQcInternal(role: Role | null, peran: readonly string[]): boolean {
  if (!role || isOdOnly(role)) return false;
  if (isDirector(role)) return true;
  if (role.division !== 'Creative') return false;
  return role.level === 'lead' || peran.includes('smo');
}

/** Tabel "Perlu Approve AM": AM (Account) & Director — kepemilikan dicek server. */
export function canAmDecide(role: Role | null): boolean {
  if (!role || isOdOnly(role)) return false;
  return isDirector(role) || role.division === 'Account';
}

/** Antrean QC Creative di /store-ops: Store Operation (staff/lead), Director, OD (baca). */
export function canSeeStoreOpsQc(role: Role | null): boolean {
  if (!role) return false;
  return isDirector(role) || !!role.od || role.division === STORE_OPS_DIVISION;
}

/** Tombol Loloskan/Revisi Store Ops: Store Operation & Director (OD baca saja). */
export function canStoreOpsDecide(role: Role | null): boolean {
  if (!role || isOdOnly(role)) return false;
  return isDirector(role) || role.division === STORE_OPS_DIVISION;
}

/**
 * Boy #4: SMO/Content Strategist yang TIDAK juga Content Creator tidak perlu
 * tombol Self-Claim / update Tahapan Produksi. Leader tetap melihatnya.
 */
export function hanyaPeranNonProduksi(role: Role | null, peran: readonly string[]): boolean {
  if (!role || role.level === 'lead' || isDirector(role)) return false;
  return peran.length > 0 && !peran.includes('content_creator');
}

export function fmtTanggalWib(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });
}
