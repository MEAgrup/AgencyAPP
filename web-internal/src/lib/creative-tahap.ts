/**
 * Tugas tahap produksi Creative per output (PR-B — keputusan
 * `docs/decisions/2026-11-24-creative-tahap-tugas.md`).
 *
 *   Content Guideline · Content Idea (level Brief)
 *   Script · Shooting · Editing · Posting (per output/aset)
 *
 * Status (mesin #38): [Belum Dikerjakan] → [Sedang Dikerjakan] → [Menunggu QC]
 * → [Menunggu Approval AM] → [Selesai]; QC/approval bisa → [Revisi].
 * Editing = Asset: dikerjakan & di-QC lewat halaman Asset (rantai QC PR-A),
 * statusnya di sini hanya cerminan.
 *
 * PIC SELALU dipilih Leader. Server memutuskan setiap aksi per baris.
 */
import { api } from '@/lib/api';
import type { Role } from '@/lib/types';
import type { PeranCreative } from '@/lib/creative-qc';

export const TAHAP = ['content_guideline', 'content_idea', 'script', 'shooting', 'editing', 'posting'] as const;
export type Tahap = (typeof TAHAP)[number];

export const TAHAP_LABEL: Record<Tahap, string> = {
  content_guideline: 'Content Guideline',
  content_idea: 'Content Idea',
  script: 'Script',
  shooting: 'Shooting',
  editing: 'Editing',
  posting: 'Posting',
};

/** Tahap level Brief — tidak memilih output. */
export const TAHAP_LEVEL_BRIEF: readonly Tahap[] = ['content_guideline', 'content_idea'];
/** Tahap per output (kolom matriks). */
export const TAHAP_PER_ASET: readonly Tahap[] = ['script', 'shooting', 'editing', 'posting'];

/** Peran yang boleh jadi PIC tiap tahap (OD 20 Nov) — cermin server. */
export const PERAN_PIC_TAHAP: Record<Tahap, readonly PeranCreative[]> = {
  content_guideline: ['content_strategist'],
  content_idea: ['smo'],
  script: ['content_creator', 'content_strategist'],
  shooting: ['content_creator'],
  editing: ['content_creator'],
  posting: ['smo'],
};

export const ST_BELUM = '[Belum Dikerjakan]';
export const ST_SEDANG = '[Sedang Dikerjakan]';
export const ST_MENUNGGU_QC = '[Menunggu QC]';
export const ST_MENUNGGU_AM = '[Menunggu Approval AM]';
export const ST_REVISI = '[Revisi]';
export const ST_SELESAI = '[Selesai]';

export const MSG_CATATAN_TAHAP_WAJIB = '[catatan revisi wajib diisi untuk setiap tugas yang dikembalikan]';
export const MSG_LINK_WAJIB = '[link hasil wajib diisi]';
export const MSG_LINK_PUBLIKASI_WAJIB = '[link publikasi wajib diisi untuk menyelesaikan posting]';

export type TahapAksi =
  | 'mulai' | 'submit' | 'qc_lolos' | 'qc_revisi' | 'am_approve' | 'am_revisi' | 'kerjakan_ulang'
  // LSEB-28 — review script Account + Store Ops.
  | 'am_teruskan_store_ops' | 'store_ops_lolos' | 'store_ops_revisi';

export const AKSI_LABEL: Record<TahapAksi, string> = {
  mulai: 'Mulai Kerjakan',
  submit: 'Submit Hasil',
  qc_lolos: 'Loloskan QC',
  qc_revisi: 'Revisi (kembalikan)',
  am_approve: 'Loloskan',
  am_revisi: 'Revisi',
  kerjakan_ulang: 'Kerjakan Ulang',
  am_teruskan_store_ops: 'Teruskan ke Store Ops',
  store_ops_lolos: 'Loloskan (Store Ops)',
  store_ops_revisi: 'Revisi (Store Ops)',
};

/** Aksi yang wajib catatan di setiap baris. */
export const AKSI_WAJIB_CATATAN: readonly TahapAksi[] = ['qc_revisi', 'am_revisi', 'store_ops_revisi'];

/** LSEB-28 — posisi review script di dalam [Menunggu Approval AM]. */
export type ScriptReviewPosisi = 'am_review' | 'store_ops_qc' | 'am_final';

export const REVIEW_POSISI_LABEL: Record<ScriptReviewPosisi, string> = {
  am_review: 'Menunggu Review AM/CRO',
  store_ops_qc: 'Di QC Store Ops',
  am_final: 'Lolos Store Ops — menunggu putusan AM/CRO',
};

/** Aksi review Account (AM/CRO) & Store Ops — dipakai untuk memilah tombol per sisi. */
export const AKSI_REVIEW_AM: readonly TahapAksi[] = ['am_approve', 'am_revisi', 'am_teruskan_store_ops'];
export const AKSI_REVIEW_STORE_OPS: readonly TahapAksi[] = ['store_ops_lolos', 'store_ops_revisi'];
/**
 * Aksi sisi Creative (bawaan panel tugas di menu Creative). Keputusan review
 * Account/Store Ops TIDAK ditawarkan di sana — sebelum LSEB-28 tombol Approve
 * muncul untuk Leader Video lalu ditolak server ("hanya Account Manager…").
 */
export const AKSI_CREATIVE: readonly TahapAksi[] = ['mulai', 'submit', 'qc_lolos', 'qc_revisi', 'kerjakan_ulang'];

/** Status asal aksi (pure, cermin `edgeForAksi` server). `null` = tidak berlaku. */
export function statusAsalAksi(aksi: TahapAksi, tahap: Tahap): string | null {
  if (tahap === 'editing') return null;
  switch (aksi) {
    case 'mulai': return ST_BELUM;
    case 'submit': return ST_SEDANG;
    case 'qc_lolos':
    case 'qc_revisi': return tahap === 'script' || tahap === 'content_guideline' ? ST_MENUNGGU_QC : null;
    case 'am_approve':
    case 'am_revisi':
    case 'am_teruskan_store_ops':
    case 'store_ops_lolos':
    case 'store_ops_revisi': return tahap === 'script' ? ST_MENUNGGU_AM : null;
    case 'kerjakan_ulang': return ST_REVISI;
  }
}

/** Posisi review mengizinkan aksi ini? (cermin `posisiReviewError` server). */
function posisiCocok(aksi: TahapAksi, posisi: ScriptReviewPosisi | null): boolean {
  const p = posisi ?? 'am_review';
  switch (aksi) {
    case 'am_approve':
    case 'am_revisi': return p !== 'store_ops_qc';
    case 'am_teruskan_store_ops': return p === 'am_review';
    case 'store_ops_lolos':
    case 'store_ops_revisi': return p === 'store_ops_qc';
    default: return true;
  }
}

const SEMUA_AKSI: readonly TahapAksi[] = [
  'mulai', 'submit', 'qc_lolos', 'qc_revisi', 'am_approve', 'am_revisi', 'kerjakan_ulang',
  'am_teruskan_store_ops', 'store_ops_lolos', 'store_ops_revisi',
];

/**
 * Aksi yang relevan untuk satu tugas pada status efektif + posisi review-nya
 * (tampilan; server tetap memutuskan). `hanya` mempersempit ke subset (mis.
 * panel review Account hanya menampilkan aksi AM/CRO).
 */
export function aksiTersedia(
  t: Pick<TahapTugas, 'tahap' | 'status_efektif'> & { review_posisi?: ScriptReviewPosisi | null },
  hanya?: readonly TahapAksi[],
): TahapAksi[] {
  return (hanya ?? SEMUA_AKSI).filter((a) =>
    statusAsalAksi(a, t.tahap) === t.status_efektif && posisiCocok(a, t.review_posisi ?? null));
}

export interface TahapTugas {
  id: string;
  brief_id: string;
  brief_title: string;
  brief_referensi: string;
  client_id: string;
  client_nama: string;
  asset_id: string | null;
  asset_sequence_no: number | null;
  asset_status: string | null;
  asset_output_link: string | null;
  tahap: Tahap;
  pic_employee_id: string | null;
  pic_nama: string;
  due_date: string | null;
  due_efektif: string | null;
  overdue: boolean;
  instruksi: string | null;
  output_link: string | null;
  referensi_tugas_id: string | null;
  referensi_link: string | null;
  status: string;
  status_efektif: string;
  catatan_terakhir: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** LSEB-28 — posisi review script [Menunggu Approval AM]; null selain itu. */
  review_posisi: ScriptReviewPosisi | null;
  /** LSEB-28 — Jenis Kebutuhan Creative Brief; null = Brief lama. */
  brief_jenis_kebutuhan: string | null;
}

export interface TahapFilter {
  brief_id?: string;
  tahap?: readonly Tahap[];
  status?: readonly string[];
  saya?: boolean;
  /** LSEB-28 — posisi review script. */
  review_posisi?: readonly ScriptReviewPosisi[];
}

export function tahapQuery(f: TahapFilter): string {
  const p = new URLSearchParams();
  if (f.brief_id) p.set('brief_id', f.brief_id);
  if (f.tahap && f.tahap.length > 0) p.set('tahap', f.tahap.join(','));
  if (f.status && f.status.length > 0) p.set('status', f.status.join(','));
  if (f.saya) p.set('saya', '1');
  if (f.review_posisi && f.review_posisi.length > 0) p.set('review_posisi', f.review_posisi.join(','));
  const s = p.toString();
  return s === '' ? '' : `?${s}`;
}

export function listTahapTugas(f: TahapFilter = {}): Promise<{ data: TahapTugas[] }> {
  return api.get<{ data: TahapTugas[] }>(`/creative/tahap-tugas${tahapQuery(f)}`);
}

export function listBriefTahapTugas(briefId: string): Promise<{ data: TahapTugas[] }> {
  return api.get<{ data: TahapTugas[] }>(`/briefs/${briefId}/tahap-tugas`);
}

export interface AssignTahapBody {
  tahap: Tahap;
  asset_ids: string[];
  pic_employee_id: string;
  due_date?: string | null;
  instruksi?: string | null;
  referensi_tugas_id?: string | null;
}

/** Leader: tugaskan / alihkan PIC satu tahap untuk satu/banyak output. */
export function assignTahap(briefId: string, body: AssignTahapBody): Promise<{ data: TahapTugas[] }> {
  return api.post<{ data: TahapTugas[] }>(`/briefs/${briefId}/tahap-tugas`, body);
}

export interface TahapAksiBaris {
  tugas_id: string;
  catatan?: string;
  output_link?: string;
}

export interface TahapAksiRowResult {
  row_number: number;
  tugas_id: string;
  applied: boolean;
  from_status: string;
  to_status: string;
  reason: string;
}

export interface TahapAksiReport {
  applied: number;
  rejected: number;
  rows: TahapAksiRowResult[];
  rejections: TahapAksiRowResult[];
}

export function aksiTahapBatch(aksi: TahapAksi, rows: TahapAksiBaris[]): Promise<TahapAksiReport> {
  return api.post<TahapAksiReport>('/creative/tahap-tugas/aksi', { aksi, rows });
}

/** Baris tercentang → body; kunci kosong tidak dikirim. */
export function toAksiRows(ids: string[], notes: Record<string, string>, links: Record<string, string>): TahapAksiBaris[] {
  return ids.map((tugas_id) => {
    const r: TahapAksiBaris = { tugas_id };
    const c = (notes[tugas_id] ?? '').trim();
    const l = (links[tugas_id] ?? '').trim();
    if (c !== '') r.catatan = c;
    if (l !== '') r.output_link = l;
    return r;
  });
}

/** Validasi klien sebelum kirim (server tetap memvalidasi). `null` = lolos. */
export function cekBarisAksi(
  aksi: TahapAksi, tugas: readonly Pick<TahapTugas, 'id' | 'tahap' | 'output_link'>[],
  notes: Record<string, string>, links: Record<string, string>,
): string | null {
  for (const t of tugas) {
    if (AKSI_WAJIB_CATATAN.includes(aksi) && (notes[t.id] ?? '').trim() === '') return MSG_CATATAN_TAHAP_WAJIB;
    if (aksi === 'submit' && (links[t.id] ?? t.output_link ?? '').trim() === '') {
      return t.tahap === 'posting' ? MSG_LINK_PUBLIKASI_WAJIB : MSG_LINK_WAJIB;
    }
  }
  return null;
}

export interface TahapHandoverItem {
  brief_id: string;
  brief_title: string;
  client_nama: string;
  asset_id: string | null;
  asset_sequence_no: number | null;
  link_referensi: string | null;
  due_brief: string | null;
  /** LSEB-28 poin 3 — penelusuran asal baris. */
  divisi_tujuan: string;
  jenis_kebutuhan: string | null;
  asal: HandoverAsal;
  aset_dibuat_oleh: string | null;
  status_guideline: string | null;
  status_idea: string | null;
}

export type HandoverAsal = 'content_guideline' | 'breakdown_manual' | 'brief';

/** Label kolom "Asal" (LSEB-28 poin 3). */
export function asalLabel(i: Pick<TahapHandoverItem, 'asal' | 'aset_dibuat_oleh'>): string {
  switch (i.asal) {
    case 'content_guideline': return 'Otomatis — Content Guideline lolos QC';
    case 'breakdown_manual': return `Breakdown Asset manual${i.aset_dibuat_oleh ? ` oleh ${i.aset_dibuat_oleh}` : ''}`;
    default: return 'Brief dari Account';
  }
}

export interface HandoverQueues {
  perlu_guideline: TahapHandoverItem[];
  perlu_idea: TahapHandoverItem[];
  perlu_script: TahapHandoverItem[];
  perlu_shooting: TahapHandoverItem[];
  perlu_editing: TahapHandoverItem[];
  perlu_posting: TahapHandoverItem[];
}

export function listHandover(): Promise<HandoverQueues> {
  return api.get<HandoverQueues>('/creative/tahap-tugas/handover');
}

export interface HitungStatus {
  total: number;
  belum: number;
  berjalan: number;
  menunggu_qc: number;
  menunggu_approval: number;
  revisi: number;
  selesai: number;
  overdue: number;
}

export interface WorkloadPic {
  pic_employee_id: string;
  pic_nama: string;
  aktif: number;
  selesai: number;
  belum: number;
  menunggu_qc: number;
  overdue: number;
}

export interface OverviewPerPeran {
  content_strategist: HitungStatus;
  content_creator: HitungStatus;
  smo: HitungStatus;
}

export interface OverviewBottleneck {
  guideline: number;
  script: number;
  qc_script: number;
  approval_script: number;
  shooting: number;
  editing: number;
  qc_aset_smo: number;
  approval_am_aset: number;
  qc_store_ops: number;
  posting: number;
}

export interface CreativeOverview {
  brief_diproses: number;
  ringkasan: HitungStatus;
  per_peran: OverviewPerPeran;
  workload: WorkloadPic[];
  bottleneck: OverviewBottleneck;
  hari_ini: string;
}

export function getCreativeOverview(): Promise<CreativeOverview> {
  return api.get<CreativeOverview>('/creative/overview');
}

export const BOTTLENECK_LABEL: Record<keyof OverviewBottleneck, string> = {
  guideline: 'Content Guideline belum selesai',
  script: 'Script belum disubmit',
  qc_script: 'Script menunggu QC Content Strategist',
  approval_script: 'Script menunggu Approval AM',
  shooting: 'Shooting belum selesai',
  editing: 'Editing belum disubmit',
  qc_aset_smo: 'Aset menunggu QC SMO',
  approval_am_aset: 'Aset menunggu Review/Approve AM',
  qc_store_ops: 'Aset di QC Store Ops',
  posting: 'Posting belum selesai',
};

/** Persentase selesai — pembagian nol tampil "—" (aturan rumah #7). */
export function persenSelesai(h: Pick<HitungStatus, 'total' | 'selesai'>): string {
  if (h.total === 0) return '—';
  return `${Math.round((h.selesai / h.total) * 100)}%`;
}

/** Bottleneck terbesar (label + angka), `null` bila semua nol. */
export function bottleneckTerbesar(b: OverviewBottleneck): { key: keyof OverviewBottleneck; n: number } | null {
  let best: { key: keyof OverviewBottleneck; n: number } | null = null;
  for (const k of Object.keys(BOTTLENECK_LABEL) as (keyof OverviewBottleneck)[]) {
    if (b[k] > 0 && (best === null || b[k] > best.n)) best = { key: k, n: b[k] };
  }
  return best;
}

// --- Gerbang tampilan ----------------------------------------------------------

const isDirector = (r: Role | null): boolean => !!r?.director;
const isOdOnly = (r: Role | null): boolean => !!r?.od && !r?.director;

/** Leader Video (lead Creative) / Director: assign & alihkan PIC. */
export function canAssignTahap(role: Role | null): boolean {
  if (!role || isOdOnly(role)) return false;
  return isDirector(role) || (role.division === 'Creative' && role.level === 'lead');
}

/** Leader Overview Dashboard: Leader Creative, Account lead, OD, Director. */
export function canSeeOverview(role: Role | null): boolean {
  if (!role) return false;
  if (isDirector(role) || role.od) return true;
  return role.level === 'lead' && (role.division === 'Creative' || role.division === 'Account');
}

/** Panel handover: Leader Creative, OD, Director. */
export function canSeeHandover(role: Role | null): boolean {
  if (!role) return false;
  if (isDirector(role) || role.od) return true;
  return role.level === 'lead' && role.division === 'Creative';
}

/** Tombol aksi (OD murni nol tombol). */
export function canActTahap(role: Role | null): boolean {
  return !!role && !isOdOnly(role);
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case ST_SELESAI: return 'badge badge-green';
    case ST_REVISI: return 'badge badge-red';
    case ST_MENUNGGU_QC:
    case ST_MENUNGGU_AM: return 'badge badge-amber';
    case ST_SEDANG: return 'badge badge-blue';
    default: return 'badge';
  }
}
