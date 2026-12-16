/**
 * Tugas tahap produksi Creative per output (PR-B — keputusan
 * `docs/decisions/2026-11-24-creative-tahap-tugas.md`, OD 20 Nov 2026).
 *
 * Satu Brief → banyak output (`assets`) → banyak TUGAS TAHAP → banyak PIC:
 *
 *   content_guideline (level Brief) · content_idea (level Brief)
 *   script · shooting · editing · posting (per output/aset)
 *
 * Mesin #38 `creative_tahap_tugas`:
 *   [Belum Dikerjakan] → [Sedang Dikerjakan] → [Menunggu QC] → [Menunggu Approval AM] → [Selesai]
 *   QC/approval bisa → [Revisi] → [Sedang Dikerjakan]
 *   Tahap tanpa QC (shooting, content_idea, posting): [Sedang Dikerjakan] → [Selesai]
 *   content_guideline: [Menunggu QC] = approval Leader → [Selesai] (tanpa AM)
 *
 * EDITING = ASET. Tugas editing menaut `asset_id`; menugaskan PIC editing juga
 * menetapkan `assets.assigned_pic`, dan pengerjaannya lewat aset (submit →
 * rantai QC PR-A SMO → AM → Store Ops). Status efektif tugas editing DITURUNKAN
 * dari status aset saat baca (`v_creative_tahap_tugas`) — tidak ada QC aset
 * kedua dan tidak ada sinkron diam-diam (aturan rumah #4).
 *
 * PIC SELALU dipilih Leader (OD: "sistem tidak memilih PIC"). Auto-handover =
 * antrean turunan (`listHandover`): script selesai ⇒ "Assignment Shooting",
 * shooting selesai ⇒ "Editing Baru", aset Approved ⇒ "Assignment Posting".
 *
 * Bacaan lintas-Brief WAJIB diberi klien service-role (pola listMyAssets / O52);
 * gerbang baris dievaluasi eksplisit di SQL.
 */
import { bi, notification, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import {
  ConflictError,
  CREATIVE_DIVISION,
  ForbiddenError,
  MSG_BRIEF_NOT_FOUND,
  MSG_DUE_DATE_TIDAK_VALID,
  NotFoundError,
  ValidationError,
  type Actor,
} from './creative';
import { peranOf, type PeranCreative } from './creative-qc';
import { ASSET_VIA_CG_LOLOS, ensureBriefOutputs } from './creative';
import { ENTITY_CREATIVE_BRIEF, ENTITY_STORE_OPS_QC, STORE_OPS_DIVISION, storeOpsAktif } from './creative-qc-notify';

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

/** Tahap level Brief (Q12 — `asset_id` boleh NULL). */
export const TAHAP_LEVEL_BRIEF: readonly Tahap[] = ['content_guideline', 'content_idea'];
/** Tahap tanpa QC: [Sedang Dikerjakan] → [Selesai] langsung. */
export const TAHAP_TANPA_QC: readonly Tahap[] = ['shooting', 'content_idea', 'posting'];

/** Peran yang boleh jadi PIC tiap tahap (OD 20 Nov). */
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

const MACHINE = 'creative_tahap_tugas';
const TABLE = 'creative_tahap_tugas';
const ENTITY = 'creative_tahap_tugas';

export const AUDIT_REASSIGN = 'tahap_tugas.reassign';
export const AUDIT_CATATAN = 'tahap_tugas.catatan';

export const MSG_TAHAP_TIDAK_VALID = '[tahap tidak valid]';
export const MSG_ASSIGN_TAHAP_FORBIDDEN = '[hanya Leader divisi Creative yang dapat menugaskan PIC per tahap]';
export const MSG_PIC_PERAN_TIDAK_SESUAI = '[PIC tidak sesuai peran untuk tahap ini]';
export const MSG_ASET_WAJIB = '[pilih output (Asset) untuk tahap ini]';
export const MSG_ASET_BUKAN_BRIEF = '[Asset tidak termasuk Brief ini]';
export const MSG_TUGAS_SUDAH_SELESAI = '[tugas tahap ini sudah selesai dan tidak dapat dialihkan]';
export const MSG_TUGAS_NOT_FOUND = '[tugas tahap tidak ditemukan]';
export const MSG_BUKAN_PIC_TUGAS = '[hanya PIC tugas ini atau Leader Creative yang dapat mengerjakannya]';
export const MSG_QC_SCRIPT_FORBIDDEN = '[hanya Content Strategist (bukan pembuat script) atau Leader Creative yang dapat QC script ini]';
export const MSG_APPROVE_GUIDELINE_FORBIDDEN = '[hanya Leader Creative yang dapat menyetujui Content Guideline]';
/**
 * LSEB-28: "AM pemilik klien" = `clients.assigned_am_id`, yang berisi AM ATAU
 * CRO (CRO dipetakan ke divisi Account). Pesannya kini menyebut keduanya.
 */
export const MSG_APPROVAL_SCRIPT_FORBIDDEN = '[hanya Account Manager / CRO pemilik klien yang dapat memutus review script ini]';
export const MSG_STORE_OPS_SCRIPT_FORBIDDEN = '[hanya Store Operation yang dapat memutus QC script ini]';
export const MSG_SCRIPT_MENUNGGU_STORE_OPS = '[script masih menunggu QC Store Operation]';
export const MSG_SCRIPT_BUKAN_POSISI_STORE_OPS = '[script ini tidak sedang menunggu QC Store Operation]';
export const MSG_SCRIPT_TERUSKAN_HANYA_DARI_REVIEW_AM =
  '[script hanya dapat diteruskan ke Store Operation dari posisi Menunggu Review AM/CRO]';
export const MSG_LINK_WAJIB = '[link hasil wajib diisi]';
export const MSG_LINK_PUBLIKASI_WAJIB = '[link publikasi wajib diisi untuk menyelesaikan posting]';
export const MSG_CATATAN_TAHAP_WAJIB = '[catatan revisi wajib diisi untuk setiap tugas yang dikembalikan]';
export const MSG_EDITING_LEWAT_ASET = '[tugas Editing dikerjakan dan di-QC lewat Asset-nya — buka halaman Asset]';
export const MSG_AKSI_TAHAP_TIDAK_VALID = '[aksi tugas tahap tidak valid]';
export const MSG_TAHAP_READ_FORBIDDEN = '[anda tidak memiliki akses ke tugas tahap ini]';

export function isTahap(v: string): v is Tahap {
  return (TAHAP as readonly string[]).includes(v);
}

const RE_YMD = /^\d{4}-\d{2}-\d{2}$/;
function validYmd(v: string): boolean {
  if (!RE_YMD.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const isCreativeLead = (a: Actor): boolean => permission.isSpv(a, CREATIVE_DIVISION);

/** Leader Video (lead Creative, termasuk via layered role) / Director. */
export function canAssignTahap(actor: Actor): boolean {
  return actor.role.director || isCreativeLead(actor);
}

// ---------------------------------------------------------------------------
// Aksi
// ---------------------------------------------------------------------------

export type TahapAksi =
  | 'mulai' | 'submit' | 'qc_lolos' | 'qc_revisi' | 'am_approve' | 'am_revisi' | 'kerjakan_ulang'
  // LSEB-28 — review script oleh Account + Store Ops.
  | 'am_teruskan_store_ops' | 'store_ops_lolos' | 'store_ops_revisi';
export const TAHAP_AKSI: readonly TahapAksi[] = [
  'mulai', 'submit', 'qc_lolos', 'qc_revisi', 'am_approve', 'am_revisi', 'kerjakan_ulang',
  'am_teruskan_store_ops', 'store_ops_lolos', 'store_ops_revisi',
];

/** Aksi review Account/Store Ops atas script [Menunggu Approval AM] (dicatat di `script_review_langkah`). */
export const AKSI_REVIEW_SCRIPT: readonly TahapAksi[] = [
  'am_approve', 'am_revisi', 'am_teruskan_store_ops', 'store_ops_lolos', 'store_ops_revisi',
];

/** Aksi yang wajib catatan per baris. */
export const AKSI_WAJIB_CATATAN: readonly TahapAksi[] = ['qc_revisi', 'am_revisi', 'store_ops_revisi'];

/**
 * Posisi review script di dalam [Menunggu Approval AM] (LSEB-28), diturunkan
 * dari baris terakhir `script_review_langkah` (`v_script_review_posisi`).
 */
export type ScriptReviewPosisi = 'am_review' | 'store_ops_qc' | 'am_final';

/** Langkah × keputusan log review per aksi. */
export const LANGKAH_REVIEW: Partial<Record<TahapAksi, { langkah: 'am_review' | 'store_ops_qc'; keputusan: string }>> = {
  am_approve: { langkah: 'am_review', keputusan: 'approve' },
  am_revisi: { langkah: 'am_review', keputusan: 'revisi' },
  am_teruskan_store_ops: { langkah: 'am_review', keputusan: 'teruskan_store_ops' },
  store_ops_lolos: { langkah: 'store_ops_qc', keputusan: 'lolos' },
  store_ops_revisi: { langkah: 'store_ops_qc', keputusan: 'revisi' },
};

/**
 * posisiReviewError — apakah posisi review script mengizinkan aksi ini? `null`
 * = boleh. Posisi `null` pada script [Menunggu Approval AM] dibaca `am_review`
 * (tugas lama sebelum LSEB-28). Pure — diuji tanpa DB.
 */
export function posisiReviewError(aksi: TahapAksi, posisi: ScriptReviewPosisi | null): string | null {
  const p = posisi ?? 'am_review';
  switch (aksi) {
    case 'am_approve':
    case 'am_revisi':
      return p === 'store_ops_qc' ? MSG_SCRIPT_MENUNGGU_STORE_OPS : null;
    case 'am_teruskan_store_ops':
      return p === 'am_review' ? null : MSG_SCRIPT_TERUSKAN_HANYA_DARI_REVIEW_AM;
    case 'store_ops_lolos':
    case 'store_ops_revisi':
      return p === 'store_ops_qc' ? null : MSG_SCRIPT_BUKAN_POSISI_STORE_OPS;
    default:
      return null;
  }
}

export function isTahapAksi(v: string): v is TahapAksi {
  return (TAHAP_AKSI as readonly string[]).includes(v);
}

/** Konteks baris untuk gerbang aksi (pure — bisa diuji tanpa DB). */
export interface TahapGateCtx {
  tahap: Tahap;
  status: string;
  pic: string;
  ownerAm: string;
  peranAktor: readonly string[];
}

/** Status asal yang sah + tujuan aksi untuk tahap ini; `null` = aksi tidak berlaku. */
export function edgeForAksi(aksi: TahapAksi, tahap: Tahap): { from: string; to: string } | null {
  if (tahap === 'editing') return null;
  switch (aksi) {
    case 'mulai':
      return { from: ST_BELUM, to: ST_SEDANG };
    case 'submit':
      return { from: ST_SEDANG, to: TAHAP_TANPA_QC.includes(tahap) ? ST_SELESAI : ST_MENUNGGU_QC };
    case 'qc_lolos':
      if (tahap === 'script') return { from: ST_MENUNGGU_QC, to: ST_MENUNGGU_AM };
      if (tahap === 'content_guideline') return { from: ST_MENUNGGU_QC, to: ST_SELESAI };
      return null;
    case 'qc_revisi':
      return tahap === 'script' || tahap === 'content_guideline' ? { from: ST_MENUNGGU_QC, to: ST_REVISI } : null;
    case 'am_approve':
      return tahap === 'script' ? { from: ST_MENUNGGU_AM, to: ST_SELESAI } : null;
    case 'am_revisi':
      return tahap === 'script' ? { from: ST_MENUNGGU_AM, to: ST_REVISI } : null;
    case 'kerjakan_ulang':
      return { from: ST_REVISI, to: ST_SEDANG };
    // LSEB-28 — meneruskan / meloloskan QC Store Ops TIDAK memindah status
    // (posisi review = log), jadi from === to dan tidak ada sm_transition.
    case 'am_teruskan_store_ops':
    case 'store_ops_lolos':
      return tahap === 'script' ? { from: ST_MENUNGGU_AM, to: ST_MENUNGGU_AM } : null;
    case 'store_ops_revisi':
      return tahap === 'script' ? { from: ST_MENUNGGU_AM, to: ST_REVISI } : null;
  }
}

/**
 * canTahapAksi — SIAPA boleh menjalankan aksi ini pada tugas ini. `null` = boleh,
 * selain itu pesan BI penolakannya.
 *
 *   mulai / submit / kerjakan_ulang   PIC tugas · Leader Creative · Director
 *   qc_lolos / qc_revisi (script)     Content Strategist yang BUKAN PIC script · Leader · Director
 *   qc_lolos / qc_revisi (guideline)  Leader · Director (approval Leader)
 *   am_approve / am_revisi /
 *   am_teruskan_store_ops (script)    AM/CRO pemilik klien (`clients.assigned_am_id`) · Director
 *   store_ops_lolos / store_ops_revisi Store Operation (staff/lead) · Director
 *   OD                                nol tombol
 *
 * LSEB-28: pola izin sengaja SAMA dengan rantai QC aset PR-A (`canQcAksi`):
 * pemilik klien + Director; Head of Account TIDAK ditambahkan.
 */
export function canTahapAksi(actor: Actor, aksi: TahapAksi, ctx: TahapGateCtx): string | null {
  if (ctx.tahap === 'editing') return MSG_EDITING_LEWAT_ASET;
  if (actor.role.director) return null;
  const lead = isCreativeLead(actor);
  switch (aksi) {
    case 'mulai':
    case 'submit':
    case 'kerjakan_ulang':
      return lead || (ctx.pic !== '' && actor.employeeId === ctx.pic) ? null : MSG_BUKAN_PIC_TUGAS;
    case 'qc_lolos':
    case 'qc_revisi':
      if (ctx.tahap === 'content_guideline') return lead ? null : MSG_APPROVE_GUIDELINE_FORBIDDEN;
      if (lead) return null;
      return permission.inDivision(actor, CREATIVE_DIVISION)
        && ctx.peranAktor.includes('content_strategist')
        && actor.employeeId !== ctx.pic
        ? null : MSG_QC_SCRIPT_FORBIDDEN;
    case 'am_approve':
    case 'am_revisi':
    case 'am_teruskan_store_ops':
      return ctx.ownerAm !== '' && actor.employeeId === ctx.ownerAm ? null : MSG_APPROVAL_SCRIPT_FORBIDDEN;
    case 'store_ops_lolos':
    case 'store_ops_revisi':
      return permission.inDivision(actor, STORE_OPS_DIVISION) && actor.employeeId !== '' ? null : MSG_STORE_OPS_SCRIPT_FORBIDDEN;
  }
}

// ---------------------------------------------------------------------------
// Read model
// ---------------------------------------------------------------------------

export interface TahapTugas {
  id: string;
  briefId: string;
  briefTitle: string;
  briefReferensi: string;
  clientId: string;
  clientNama: string;
  assetId: string | null;
  assetSequenceNo: number | null;
  assetStatus: string | null;
  assetOutputLink: string | null;
  tahap: Tahap;
  picEmployeeId: string | null;
  picNama: string;
  dueDate: string | null;
  dueEfektif: string | null;
  overdue: boolean;
  instruksi: string | null;
  outputLink: string | null;
  referensiTugasId: string | null;
  referensiLink: string | null;
  status: string;
  statusEfektif: string;
  catatanTerakhir: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  /** LSEB-28 — posisi review script [Menunggu Approval AM]; `null` selain itu. */
  reviewPosisi: ScriptReviewPosisi | null;
  /** LSEB-28 — Jenis Kebutuhan Creative Brief; `null` = Brief lama. */
  briefJenisKebutuhan: string | null;
}

interface TugasDbRow {
  id: string; brief_id: string; brief_title: string; reference_attachments: string | null;
  client_id: string; client_nama: string; asset_id: string | null; sequence_no: number | null;
  asset_status: string | null; asset_output_link: string | null; tahap: Tahap; pic_employee_id: string | null;
  pic_nama: string | null; due_date: string | null; due_efektif: string | null; instruksi: string | null;
  output_link: string | null; referensi_tugas_id: string | null; referensi_link: string | null;
  status: string; status_efektif: string; catatan_terakhir: string | null; created_by: string;
  created_at: Date; updated_at: Date; review_posisi: ScriptReviewPosisi | null; creative_need_type: string | null;
}

function toTugas(r: TugasDbRow, today: string): TahapTugas {
  const overdue = r.due_efektif !== null && r.due_efektif < today && r.status_efektif !== ST_SELESAI;
  return {
    id: r.id, briefId: r.brief_id, briefTitle: r.brief_title, briefReferensi: r.reference_attachments ?? '',
    clientId: r.client_id, clientNama: r.client_nama, assetId: r.asset_id,
    assetSequenceNo: r.sequence_no === null ? null : Number(r.sequence_no), assetStatus: r.asset_status,
    assetOutputLink: r.asset_output_link, tahap: r.tahap, picEmployeeId: r.pic_employee_id, picNama: r.pic_nama ?? '',
    dueDate: r.due_date, dueEfektif: r.due_efektif, overdue, instruksi: r.instruksi, outputLink: r.output_link,
    referensiTugasId: r.referensi_tugas_id, referensiLink: r.referensi_link, status: r.status,
    statusEfektif: r.status_efektif, catatanTerakhir: r.catatan_terakhir, createdBy: r.created_by,
    createdAt: r.created_at, updatedAt: r.updated_at, reviewPosisi: r.review_posisi ?? null,
    briefJenisKebutuhan: r.creative_need_type ?? null,
  };
}

/** Filter daftar tugas tahap. */
export interface TahapFilter {
  briefId?: string;
  tahap?: readonly Tahap[];
  /** Hanya tugas milik caller sebagai PIC. */
  saya?: boolean;
  /** Status EFEKTIF. */
  status?: readonly string[];
  ids?: readonly string[];
  /** LSEB-28 — posisi review script (am_review | store_ops_qc | am_final). */
  reviewPosisi?: readonly string[];
}

/** Siapa melihat SEMUA tugas tahap: OD/Director, Leader Creative, Account lead. */
export function seesAllTahap(actor: Actor): boolean {
  return permission.canReadAll(actor) || isCreativeLead(actor) || permission.isSpv(actor, 'Account');
}

function todayWib(now: Date = new Date()): string {
  return tz.dateString(now);
}

/**
 * listTahapTugas — daftar tugas tahap ber-scope peran (cermin RLS
 * `creative_tahap_tugas_select`): Leader/OD/Director/Account lead semua; selain
 * itu PIC sendiri, pembuat, Content Strategist (script/guideline), SMO
 * (posting/idea), AM pemilik klien. SERVICE-ROLE.
 */
export async function listTahapTugas(sql: Queryable, actor: Actor, f: TahapFilter = {}): Promise<TahapTugas[]> {
  const semua = seesAllTahap(actor);
  const peran = semua ? [] : await peranOf(sql, actor.employeeId);
  const isCs = permission.inDivision(actor, CREATIVE_DIVISION) && peran.includes('content_strategist');
  const isSmo = permission.inDivision(actor, CREATIVE_DIVISION) && peran.includes('smo');
  const isStoreOps = permission.inDivision(actor, STORE_OPS_DIVISION) && actor.employeeId !== '';
  const posisi = f.reviewPosisi && f.reviewPosisi.length > 0 ? [...f.reviewPosisi] : null;
  const tahap = f.tahap && f.tahap.length > 0 ? [...f.tahap] : null;
  const status = f.status && f.status.length > 0 ? [...f.status] : null;
  const ids = f.ids && f.ids.length > 0 ? [...f.ids] : null;
  const me = actor.employeeId;
  const rows = await sql<TugasDbRow[]>`
    select v.id, v.brief_id, b.title as brief_title, b.reference_attachments, sv.client_id, c.toko as client_nama,
           v.asset_id, a.sequence_no, a.status as asset_status, a.output_link as asset_output_link,
           v.tahap, v.pic_employee_id, private.employee_display_name(v.pic_employee_id) as pic_nama,
           to_char(v.due_date, 'YYYY-MM-DD') as due_date, to_char(v.due_efektif, 'YYYY-MM-DD') as due_efektif,
           v.instruksi, v.output_link, v.referensi_tugas_id, r.output_link as referensi_link,
           v.status, v.status_efektif,
           (select l.after_json->>'catatan' from audit_log l
             where l.entity_type = ${ENTITY} and l.entity_id = v.id and l.action = ${AUDIT_CATATAN}
             order by l.created_at desc, l.id desc limit 1) as catatan_terakhir,
           v.created_by, v.created_at, v.updated_at, rp.posisi as review_posisi, b.creative_need_type
      from v_creative_tahap_tugas v
      left join v_script_review_posisi rp on rp.tugas_id = v.id
      join briefs b on b.id = v.brief_id
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
      left join assets a on a.id = v.asset_id
      left join creative_tahap_tugas r on r.id = v.referensi_tugas_id
     where (${f.briefId ?? null}::text is null or v.brief_id = ${f.briefId ?? null}::text)
       and (${tahap}::text[] is null or v.tahap = any(${tahap}::text[]))
       and (${status}::text[] is null or v.status_efektif = any(${status}::text[]))
       and (${ids}::text[] is null or v.id = any(${ids}::text[]))
       and (${f.saya === true} = false or v.pic_employee_id = ${me})
       and (${posisi}::text[] is null or rp.posisi = any(${posisi}::text[]))
       and (${semua}
            or v.pic_employee_id = ${me}
            or v.created_by = ${me}
            or (${isCs} and v.tahap in ('script', 'content_guideline'))
            or (${isSmo} and v.tahap in ('posting', 'content_idea'))
            or private.brief_owner_am(v.brief_id) = ${me}
            or (${isStoreOps} and v.tahap = 'script' and private.tahap_tugas_pernah_ke_store_ops(v.id)))
     order by (v.due_efektif is null) asc, v.due_efektif asc, v.brief_id, a.sequence_no nulls first, v.tahap`;
  const today = todayWib();
  return rows.map((r) => toTugas(r, today));
}

// ---------------------------------------------------------------------------
// Assign / reassign (Leader)
// ---------------------------------------------------------------------------

export interface AssignTahapInput {
  tahap: string;
  /** Aset tujuan; kosong untuk tahap level Brief. */
  assetIds: readonly string[];
  picEmployeeId: string;
  /** `undefined` = tidak disentuh saat reassign. */
  dueDate?: string | null;
  instruksi?: string | null;
  referensiTugasId?: string | null;
}

/** Tahap rujukan bawaan (script → guideline, shooting → script, editing → shooting). */
const REFERENSI_BAWAAN: Partial<Record<Tahap, { tahap: Tahap; levelBrief: boolean }>> = {
  script: { tahap: 'content_guideline', levelBrief: true },
  shooting: { tahap: 'script', levelBrief: false },
  editing: { tahap: 'shooting', levelBrief: false },
  posting: { tahap: 'editing', levelBrief: false },
};

/**
 * assignTahap — Leader Creative / Director menugaskan (atau mengalihkan) PIC
 * satu tahap untuk satu/banyak output sebuah Brief. Satu tugas per (Brief,
 * output, tahap): yang sudah ada dialihkan (riwayat `tahap_tugas.reassign`),
 * yang belum ada dibuat (`CTT-`). Editing juga menetapkan PIC aset.
 */
export async function assignTahap(sql: Sql, actor: Actor, briefId: string, input: AssignTahapInput): Promise<TahapTugas[]> {
  const tahap = (input.tahap ?? '').trim();
  if (!isTahap(tahap)) throw new ValidationError(MSG_TAHAP_TIDAK_VALID);
  const pic = (input.picEmployeeId ?? '').trim();
  if (pic === '') throw new ValidationError(bi.INCOMPLETE_DATA);
  const levelBrief = TAHAP_LEVEL_BRIEF.includes(tahap);
  const assetIds = [...new Set((input.assetIds ?? []).map((s) => s.trim()).filter((s) => s !== ''))];
  if (!levelBrief && assetIds.length === 0) throw new ValidationError(MSG_ASET_WAJIB);
  const due = input.dueDate === undefined ? undefined : (input.dueDate ?? '').trim() || null;
  if (due && !validYmd(due)) throw new ValidationError(MSG_DUE_DATE_TIDAK_VALID);
  const instruksi = input.instruksi === undefined ? undefined : (input.instruksi ?? '').trim() || null;
  if (!canAssignTahap(actor)) throw new ForbiddenError(MSG_ASSIGN_TAHAP_FORBIDDEN);

  const ids = await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const brief = await tx<{ assigned_division: string }[]>`select assigned_division from briefs where id = ${briefId} for update`;
    if (brief.length === 0) throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
    if (brief[0].assigned_division !== CREATIVE_DIVISION) throw new ConflictError('[brief ini bukan brief divisi Creative]');

    const peran = await peranOf(tx, pic);
    if (!PERAN_PIC_TAHAP[tahap].some((p) => peran.includes(p))) throw new ValidationError(MSG_PIC_PERAN_TIDAK_SESUAI);

    if (!levelBrief) {
      const found = await tx<{ id: string }[]>`select id from assets where brief_id = ${briefId} and id = any(${assetIds}) for update`;
      if (found.length !== assetIds.length) throw new ValidationError(MSG_ASET_BUKAN_BRIEF);
    }
    const targets: (string | null)[] = levelBrief ? (assetIds.length > 0 ? assetIds : [null]) : assetIds;
    const now = new Date();
    const out: string[] = [];
    for (const assetId of targets) {
      const existing = await tx<{ id: string; pic_employee_id: string | null; status: string; status_efektif: string }[]>`
        select t.id, t.pic_employee_id, t.status, v.status_efektif
          from creative_tahap_tugas t join v_creative_tahap_tugas v on v.id = t.id
         where t.brief_id = ${briefId} and coalesce(t.asset_id, '') = ${assetId ?? ''} and t.tahap = ${tahap}
         for update of t`;
      let ref = input.referensiTugasId === undefined ? undefined : (input.referensiTugasId ?? '').trim() || null;
      if (ref === undefined && existing.length === 0) {
        const bawaan = REFERENSI_BAWAAN[tahap];
        if (bawaan) {
          const r = await tx<{ id: string }[]>`
            select id from creative_tahap_tugas
             where brief_id = ${briefId} and tahap = ${bawaan.tahap}
               and (${bawaan.levelBrief} or coalesce(asset_id, '') = ${assetId ?? ''})
             order by created_at asc limit 1`;
          ref = r[0]?.id ?? null;
        }
      }
      if (existing.length === 0) {
        const id = await ex.ident.identNext('CTT', now);
        await tx`
          insert into creative_tahap_tugas (id, brief_id, asset_id, tahap, pic_employee_id, due_date, instruksi,
                                            referensi_tugas_id, status, created_by)
          values (${id}, ${briefId}, ${assetId}, ${tahap}, ${pic}, ${due ?? null}::date, ${instruksi ?? null},
                  ${ref ?? null}, ${ST_BELUM}, ${actor.employeeId})`;
        await ex.audit.insertAudit({
          entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'create',
          beforeJson: null,
          afterJson: { status: ST_BELUM, brief_id: briefId, asset_id: assetId, tahap, pic, due_date: due ?? null },
          createdBy: actor.employeeId,
        });
        out.push(id);
      } else {
        const t = existing[0];
        if (t.status_efektif === ST_SELESAI) throw new ConflictError(MSG_TUGAS_SUDAH_SELESAI);
        // Kunci yang tidak dikirim (`undefined`) mempertahankan nilai lamanya.
        await tx`
          update creative_tahap_tugas
             set pic_employee_id = ${pic},
                 due_date = case when ${due === undefined} then due_date else ${due ?? null}::date end,
                 instruksi = case when ${instruksi === undefined} then instruksi else ${instruksi ?? null}::text end,
                 referensi_tugas_id = case when ${ref === undefined} then referensi_tugas_id
                                           else ${ref ?? null}::varchar end
           where id = ${t.id}`;
        if ((t.pic_employee_id ?? '') !== pic) {
          await ex.audit.insertAudit({
            entityType: ENTITY, entityId: t.id, actorEmployeeId: actor.employeeId, action: AUDIT_REASSIGN,
            beforeJson: { pic: t.pic_employee_id, status: t.status_efektif },
            afterJson: { pic, status: t.status_efektif }, createdBy: actor.employeeId,
          });
        }
        out.push(t.id);
      }
      if (tahap === 'editing' && assetId !== null) {
        const a = await tx<{ assigned_pic: string | null }[]>`select assigned_pic from assets where id = ${assetId}`;
        if ((a[0]?.assigned_pic ?? '') !== pic) {
          await tx`update assets set assigned_pic = ${pic} where id = ${assetId}`;
          await ex.audit.insertAudit({
            entityType: 'asset', entityId: assetId, actorEmployeeId: actor.employeeId, action: 'pic_assigned',
            beforeJson: { assigned_pic: a[0]?.assigned_pic ?? null },
            afterJson: { assigned_pic: pic, assigned_by: actor.employeeId, via: 'tahap_tugas.editing' },
            createdBy: actor.employeeId,
          });
        }
      }
    }
    await notification.emit(ex.notify, {
      event: notification.EVENTS.TahapDitugaskan, entityType: 'creative_brief', entityId: briefId,
      actor: actor.employeeId, explicitRecipients: [pic],
    });
    return out;
  });
  return listTahapTugas(sql, actor, { ids });
}

// ---------------------------------------------------------------------------
// Aksi massal (all-or-nothing)
// ---------------------------------------------------------------------------

export interface TahapAksiBaris {
  tugasId: string;
  catatan?: string;
  outputLink?: string;
}

export interface TahapAksiRowResult {
  rowNumber: number;
  tugasId: string;
  applied: boolean;
  fromStatus: string;
  toStatus: string;
  reason: string;
}

export interface TahapAksiReport {
  applied: number;
  rejected: number;
  rows: TahapAksiRowResult[];
  rejections: TahapAksiRowResult[];
}

interface LockedTugas {
  id: string;
  brief_id: string;
  tahap: Tahap;
  status: string;
  pic_employee_id: string | null;
  output_link: string | null;
  owner_am: string | null;
  creative_need_type: string | null;
  review_posisi: ScriptReviewPosisi | null;
}

/**
 * aksiTahapBatch — satu aksi atas banyak tugas tahap (lintas Brief boleh).
 * Fase 1 menilai SEMUA baris di bawah lock (gerbang peran, status asal, link,
 * catatan); satu baris gagal ⇒ nol tersimpan. Fase 2 menulis link + transisi
 * (`sm_transition`) + catatan (audit_log), lalu notifikasi sekali per Brief.
 */
export async function aksiTahapBatch(
  sql: Sql, actor: Actor, aksi: string, baris: readonly TahapAksiBaris[],
): Promise<TahapAksiReport> {
  if (!isTahapAksi(aksi)) throw new ValidationError(MSG_AKSI_TAHAP_TIDAK_VALID);
  if (baris.length === 0) throw new ValidationError(bi.INCOMPLETE_DATA);
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const ids = baris.map((b) => b.tugasId);
    const locked = await tx<LockedTugas[]>`
      select t.id, t.brief_id, t.tahap, t.status, t.pic_employee_id, t.output_link,
             private.brief_owner_am(t.brief_id) as owner_am, b.creative_need_type,
             (select rp.posisi from v_script_review_posisi rp where rp.tugas_id = t.id) as review_posisi
        from creative_tahap_tugas t
        join briefs b on b.id = t.brief_id
       where t.id = any(${ids})
       order by t.id
       for update of t`;
    const map = new Map(locked.map((t) => [t.id, t]));
    const peranAktor = await peranOf(tx, actor.employeeId);

    const rows: TahapAksiRowResult[] = baris.map((b, i) => {
      const t = map.get(b.tugasId);
      const fail = (reason: string): TahapAksiRowResult =>
        ({ rowNumber: i + 1, tugasId: b.tugasId, applied: false, fromStatus: t?.status ?? '', toStatus: '', reason });
      if (!t) return fail(MSG_TUGAS_NOT_FOUND);
      const gate = canTahapAksi(actor, aksi, {
        tahap: t.tahap, status: t.status, pic: t.pic_employee_id ?? '', ownerAm: t.owner_am ?? '', peranAktor,
      });
      if (gate !== null) return fail(gate);
      const edge = edgeForAksi(aksi, t.tahap);
      if (edge === null || t.status !== edge.from) return fail(bi.TRANSITION_NOT_ALLOWED);
      const posisiErr = posisiReviewError(aksi, t.review_posisi);
      if (posisiErr !== null) return fail(posisiErr);
      if (aksi === 'submit') {
        const link = (b.outputLink ?? '').trim() || (t.output_link ?? '').trim();
        if (link === '') return fail(t.tahap === 'posting' ? MSG_LINK_PUBLIKASI_WAJIB : MSG_LINK_WAJIB);
      }
      if (AKSI_WAJIB_CATATAN.includes(aksi) && (b.catatan ?? '').trim() === '') {
        return fail(MSG_CATATAN_TAHAP_WAJIB);
      }
      return { rowNumber: i + 1, tugasId: b.tugasId, applied: true, fromStatus: t.status, toStatus: edge.to, reason: '' };
    });
    const rejections = rows.filter((r) => !r.applied);
    if (rejections.length > 0) {
      return { applied: 0, rejected: rejections.length, rows, rejections };
    }

    for (const b of baris) {
      const t = map.get(b.tugasId) as LockedTugas;
      const edge = edgeForAksi(aksi, t.tahap) as { from: string; to: string };
      const link = (b.outputLink ?? '').trim();
      if (aksi === 'submit' && link !== '' && link !== (t.output_link ?? '')) {
        await tx`update creative_tahap_tugas set output_link = ${link} where id = ${t.id}`;
        await ex.audit.insertAudit({
          entityType: ENTITY, entityId: t.id, actorEmployeeId: actor.employeeId, action: 'output_link',
          beforeJson: { output_link: t.output_link }, afterJson: { output_link: link }, createdBy: actor.employeeId,
        });
      }
      const catatan = (b.catatan ?? '').trim();
      if (edge.from !== edge.to) {
        const res = await statemachine.transition(ex.sm, {
          machine: MACHINE, entityType: ENTITY, table: TABLE, entityId: t.id, to: edge.to, actor,
        });
        if (!res.ok) {
          throw res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
        }
      }
      // LSEB-28 — keputusan review Account/Store Ops: satu baris log append-only
      // (posisi review diturunkan darinya) + audit agar riwayat tugas lengkap
      // walau statusnya tidak berpindah (teruskan / lolos Store Ops).
      const lr = LANGKAH_REVIEW[aksi];
      if (lr && t.tahap === 'script') {
        await tx`
          insert into script_review_langkah (tugas_id, langkah, keputusan, catatan, output_link_snapshot, actor_id)
          values (${t.id}, ${lr.langkah}, ${lr.keputusan}, ${catatan === '' ? null : catatan},
                  ${t.output_link}, ${actor.employeeId})`;
        if (edge.from === edge.to) {
          await ex.audit.insertAudit({
            entityType: ENTITY, entityId: t.id, actorEmployeeId: actor.employeeId, action: `review_script.${aksi}`,
            beforeJson: { status: t.status, posisi: t.review_posisi ?? 'am_review' },
            afterJson: { status: t.status, posisi: aksi === 'am_teruskan_store_ops' ? 'store_ops_qc' : 'am_final' },
            createdBy: actor.employeeId,
          });
        }
      }
      if (catatan !== '') {
        await ex.audit.insertAudit({
          entityType: ENTITY, entityId: t.id, actorEmployeeId: actor.employeeId, action: AUDIT_CATATAN,
          beforeJson: null, afterJson: { aksi, catatan }, createdBy: actor.employeeId,
        });
      }
    }

    // LSEB-28 Bug 1 — Content Guideline Brief ber-jenis `script` lolos QC ⇒
    // output (Asset) dibuat sampai Quantity/Target (idempoten), sehingga Brief
    // langsung muncul di "Output yang Belum Punya Penulis Script". Brief
    // `content_idea` / Brief lama (NULL) tidak disentuh — alurnya tetap.
    if (aksi === 'qc_lolos') {
      const briefScript = new Set(
        [...map.values()]
          .filter((t) => t.tahap === 'content_guideline' && t.creative_need_type === 'script')
          .map((t) => t.brief_id),
      );
      for (const briefId of briefScript) {
        await ensureBriefOutputs(tx, actor, briefId, ASSET_VIA_CG_LOLOS);
      }
    }

    // Notifikasi sekali per Brief per tujuan.
    const perBrief = new Map<string, LockedTugas[]>();
    for (const b of baris) {
      const t = map.get(b.tugasId) as LockedTugas;
      perBrief.set(t.brief_id, [...(perBrief.get(t.brief_id) ?? []), t]);
    }
    for (const [briefId, list] of perBrief) {
      const to = (list.map((t) => (edgeForAksi(aksi, t.tahap) as { to: string }).to));
      const emit = (event: notification.EventType, recipients: string[], division?: string) =>
        notification.emit(ex.notify, {
          event, entityType: 'creative_brief', entityId: briefId, actor: actor.employeeId,
          explicitRecipients: recipients, ...(division ? { division } : {}),
        });
      if (to.includes(ST_MENUNGGU_QC)) {
        const scripts = list.some((t) => t.tahap === 'script');
        const cs = scripts ? await csAktif(tx) : [];
        await emit(notification.EVENTS.TahapMenungguQc, cs, CREATIVE_DIVISION);
      }
      if (aksi === 'qc_lolos' && to.includes(ST_MENUNGGU_AM)) {
        const am = list[0].owner_am ?? '';
        if (am !== '') await emit(notification.EVENTS.TahapMenungguApprovalAm, [am]);
      }
      if (aksi === 'am_teruskan_store_ops') {
        const so = await storeOpsAktif(tx);
        if (so.length > 0) {
          await notification.emit(ex.notify, {
            event: notification.EVENTS.ScriptDiteruskanStoreOps, entityType: ENTITY_STORE_OPS_QC, entityId: briefId,
            actor: actor.employeeId, explicitRecipients: so,
          });
        }
      }
      if (aksi === 'store_ops_lolos') {
        const am = list[0].owner_am ?? '';
        if (am !== '') {
          await notification.emit(ex.notify, {
            event: notification.EVENTS.ScriptLolosQcStoreOps, entityType: ENTITY_CREATIVE_BRIEF, entityId: briefId,
            actor: actor.employeeId, explicitRecipients: [am],
          });
        }
      }
      if (to.includes(ST_REVISI)) {
        await emit(notification.EVENTS.TahapRevisi,
          [...new Set(list.map((t) => t.pic_employee_id ?? '').filter((p) => p !== ''))], CREATIVE_DIVISION);
      }
      if (to.includes(ST_SELESAI)) {
        await emit(notification.EVENTS.TahapSelesai, [], CREATIVE_DIVISION);
      }
    }
    return { applied: rows.length, rejected: 0, rows, rejections: [] };
  });
}

async function csAktif(tx: Queryable): Promise<string[]> {
  const r = await tx<{ employee_id: string }[]>`
    select employee_id from employees
     where status_aktif and 'content_strategist' = any(private.creative_peran_efektif(employee_id))`;
  return r.map((x) => x.employee_id);
}

// ---------------------------------------------------------------------------
// Antrean handover Leader (auto-handover = bacaan turunan)
// ---------------------------------------------------------------------------

export interface HandoverItem {
  briefId: string;
  briefTitle: string;
  clientNama: string;
  assetId: string | null;
  assetSequenceNo: number | null;
  /** Link rujukan tahap sebelumnya (guideline/script/footage/aset final). */
  linkReferensi: string | null;
  dueBrief: string | null;
  /** LSEB-28 — Divisi Tujuan Brief (selalu Creative di antrean ini; ditampilkan untuk penelusuran). */
  divisiTujuan: string;
  /** LSEB-28 — Jenis Kebutuhan Creative Brief; `null` = Brief lama. */
  jenisKebutuhan: string | null;
  /**
   * LSEB-28 poin 3 — dari mana baris ini berasal (turunan saat baca, nol kolom):
   *   `content_guideline` aset dibuat otomatis saat CG lolos QC (Brief Script)
   *   `breakdown_manual`  aset dibuat lewat Breakdown Asset di halaman Brief
   *   `brief`             baris level Brief (antrean Guideline / Idea)
   */
  asal: HandoverAsal;
  /** Nama pembuat aset (breakdown manual) — `null` untuk baris level Brief. */
  asetDibuatOleh: string | null;
  /** Status tugas Content Guideline / Content Idea Brief (`null` = belum ada). */
  statusGuideline: string | null;
  statusIdea: string | null;
}

export type HandoverAsal = 'content_guideline' | 'breakdown_manual' | 'brief';

export interface HandoverQueues {
  perluGuideline: HandoverItem[];
  perluIdea: HandoverItem[];
  perluScript: HandoverItem[];
  perluShooting: HandoverItem[];
  perluEditing: HandoverItem[];
  perluPosting: HandoverItem[];
}

export function canSeeHandover(actor: Actor): boolean {
  return permission.canReadAll(actor) || isCreativeLead(actor);
}

/**
 * Antrean level Brief mana yang memuat Brief ber-jenis kebutuhan ini (LSEB-28).
 * Pure — dipakai SQL di bawah lewat parameter dan diuji langsung.
 *   script       → Content Guideline saja
 *   content_idea → Content Idea saja
 *   NULL (lama)  → keduanya (perilaku sebelum LSEB-28 dipertahankan)
 */
export function masukAntreanBrief(tahap: 'content_guideline' | 'content_idea', jenis: string | null): boolean {
  if (jenis === 'script') return tahap === 'content_guideline';
  if (jenis === 'content_idea') return tahap === 'content_idea';
  return true;
}

interface HandoverRow {
  brief_id: string; brief_title: string; client_nama: string; due: string | null;
  divisi: string; jenis: string | null; st_guideline: string | null; st_idea: string | null;
}
interface HandoverAssetRow extends HandoverRow {
  asset_id: string; sequence_no: number; link: string | null; via: string | null; dibuat_oleh: string | null;
}

/**
 * listHandover — pekerjaan yang SIAP ditugaskan tahap berikutnya (PIC tetap
 * dipilih Leader). Brief Creative aktif saja (bukan [Approved]/void). SERVICE-ROLE.
 *
 * LSEB-28:
 *   - Brief `script` tidak pernah masuk antrean Content Idea; Brief
 *     `content_idea` tidak masuk antrean Content Guideline (`masukAntreanBrief`).
 *   - Output Brief `script` baru masuk "perlu script" sesudah Content Guideline
 *     [Selesai] (lolos QC Leader) — tidak ada script tanpa guideline.
 *   - Setiap baris membawa asal + jenis kebutuhan untuk penelusuran.
 */
export async function listHandover(sql: Queryable, actor: Actor): Promise<HandoverQueues> {
  if (!canSeeHandover(actor)) throw new ForbiddenError(MSG_TAHAP_READ_FORBIDDEN);
  const kolomBrief = sql`
    b.id as brief_id, b.title as brief_title, c.toko as client_nama, to_char(b.due_date, 'YYYY-MM-DD') as due,
    b.assigned_division as divisi, b.creative_need_type as jenis,
    (select t.status from creative_tahap_tugas t where t.brief_id = b.id and t.tahap = 'content_guideline' limit 1) as st_guideline,
    (select t.status from creative_tahap_tugas t where t.brief_id = b.id and t.tahap = 'content_idea' limit 1) as st_idea`;
  const briefLevel = (tahap: 'content_guideline' | 'content_idea') => sql<HandoverRow[]>`
    select ${kolomBrief}
      from briefs b join services sv on sv.id = b.service_id join clients c on c.id = sv.client_id
     where b.assigned_division = ${CREATIVE_DIVISION}
       and b.status not in ('[Approved]', '[Cancelled — Service Voided]')
       and not exists (select 1 from creative_tahap_tugas t where t.brief_id = b.id and t.tahap = ${tahap})
       and (b.creative_need_type is null
            or (${tahap}::text = 'content_guideline' and b.creative_need_type = 'script')
            or (${tahap}::text = 'content_idea' and b.creative_need_type = 'content_idea'))
     order by b.due_date asc nulls last, b.id`;
  const assetLevel = (tahap: Tahap, syarat: 'none' | 'script' | 'shooting' | 'approved') => sql<HandoverAssetRow[]>`
    select ${kolomBrief},
           a.id as asset_id, a.sequence_no,
           case ${syarat}
             when 'script' then (select t.output_link from creative_tahap_tugas t where t.asset_id = a.id and t.tahap = 'script')
             when 'shooting' then (select t.output_link from creative_tahap_tugas t where t.asset_id = a.id and t.tahap = 'shooting')
             when 'approved' then a.output_link
             else (select t.output_link from creative_tahap_tugas t where t.brief_id = b.id and t.tahap = 'content_guideline' limit 1)
           end as link,
           (select l.after_json->>'via' from audit_log l
             where l.entity_type = 'asset' and l.entity_id = a.id and l.action = 'create'
             order by l.created_at asc, l.id asc limit 1) as via,
           private.employee_display_name(a.created_by) as dibuat_oleh
      from assets a
      join briefs b on b.id = a.brief_id
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
     where b.assigned_division = ${CREATIVE_DIVISION}
       and b.status <> '[Cancelled — Service Voided]'
       and a.status <> '[Cancelled — Service Voided]'
       and not exists (select 1 from creative_tahap_tugas t where t.asset_id = a.id and t.tahap = ${tahap})
       and (case ${syarat}
              when 'none' then a.status <> '[Approved]'
                and (b.creative_need_type is distinct from 'script'
                     or exists (select 1 from creative_tahap_tugas t
                                 where t.brief_id = b.id and t.tahap = 'content_guideline' and t.status = ${ST_SELESAI}))
              when 'script' then exists (select 1 from creative_tahap_tugas t
                                          where t.asset_id = a.id and t.tahap = 'script' and t.status = ${ST_SELESAI})
              when 'shooting' then exists (select 1 from creative_tahap_tugas t
                                            where t.asset_id = a.id and t.tahap = 'shooting' and t.status = ${ST_SELESAI})
              when 'approved' then a.status = '[Approved]'
              else false end)
     order by b.due_date asc nulls last, b.id, a.sequence_no`;
  const base = (r: HandoverRow) => ({
    briefId: r.brief_id, briefTitle: r.brief_title, clientNama: r.client_nama, dueBrief: r.due,
    divisiTujuan: r.divisi, jenisKebutuhan: r.jenis, statusGuideline: r.st_guideline, statusIdea: r.st_idea,
  });
  const toB = (r: HandoverRow): HandoverItem => ({
    ...base(r), assetId: null, assetSequenceNo: null, linkReferensi: null, asal: 'brief', asetDibuatOleh: null,
  });
  const toA = (r: HandoverAssetRow): HandoverItem => ({
    ...base(r), assetId: r.asset_id, assetSequenceNo: Number(r.sequence_no), linkReferensi: r.link,
    asal: r.via === ASSET_VIA_CG_LOLOS ? 'content_guideline' : 'breakdown_manual',
    asetDibuatOleh: r.via === ASSET_VIA_CG_LOLOS ? null : r.dibuat_oleh,
  });
  return {
    perluGuideline: (await briefLevel('content_guideline')).map(toB),
    perluIdea: (await briefLevel('content_idea')).map(toB),
    perluScript: (await assetLevel('script', 'none')).map(toA),
    perluShooting: (await assetLevel('shooting', 'script')).map(toA),
    perluEditing: (await assetLevel('editing', 'shooting')).map(toA),
    perluPosting: (await assetLevel('posting', 'approved')).map(toA),
  };
}

// ---------------------------------------------------------------------------
// Leader Overview Dashboard (semua angka diturunkan saat baca — aturan rumah #4)
// ---------------------------------------------------------------------------

export interface HitungStatus {
  total: number;
  belum: number;
  berjalan: number;
  menungguQc: number;
  menungguApproval: number;
  revisi: number;
  selesai: number;
  overdue: number;
}

export interface WorkloadPic {
  picEmployeeId: string;
  picNama: string;
  aktif: number;
  selesai: number;
  belum: number;
  menungguQc: number;
  overdue: number;
}

export interface CreativeOverview {
  briefDiproses: number;
  ringkasan: HitungStatus;
  perPeran: { contentStrategist: HitungStatus; contentCreator: HitungStatus; smo: HitungStatus };
  workload: WorkloadPic[];
  bottleneck: {
    guideline: number; script: number; qcScript: number; approvalScript: number; shooting: number;
    editing: number; qcAsetSmo: number; approvalAmAset: number; qcStoreOps: number; posting: number;
  };
  hariIni: string;
}

export function canSeeOverview(actor: Actor): boolean {
  return seesAllTahap(actor);
}

/** Pembagian tahap per peran di bagian B (dicatat di keputusan). */
const TAHAP_PERAN: Record<'contentStrategist' | 'contentCreator' | 'smo', readonly Tahap[]> = {
  contentStrategist: ['content_guideline'],
  contentCreator: ['script', 'shooting', 'editing'],
  smo: ['posting', 'content_idea'],
};

function hitung(list: readonly TahapTugas[]): HitungStatus {
  const h: HitungStatus = { total: list.length, belum: 0, berjalan: 0, menungguQc: 0, menungguApproval: 0, revisi: 0, selesai: 0, overdue: 0 };
  for (const t of list) {
    switch (t.statusEfektif) {
      case ST_BELUM: h.belum++; break;
      case ST_SEDANG: h.berjalan++; break;
      case ST_MENUNGGU_QC: h.menungguQc++; break;
      case ST_MENUNGGU_AM: h.menungguApproval++; break;
      case ST_REVISI: h.revisi++; break;
      case ST_SELESAI: h.selesai++; break;
    }
    if (t.overdue) h.overdue++;
  }
  return h;
}

export async function creativeOverview(sql: Queryable, actor: Actor): Promise<CreativeOverview> {
  if (!canSeeOverview(actor)) throw new ForbiddenError(MSG_TAHAP_READ_FORBIDDEN);
  const all = await listTahapTugas(sql, actor, {});
  const aktifBrief = await sql<{ n: string }[]>`
    select count(*) as n from briefs
     where assigned_division = ${CREATIVE_DIVISION} and status not in ('[Approved]', '[Cancelled — Service Voided]')`;
  const perPic = new Map<string, TahapTugas[]>();
  for (const t of all) {
    if (!t.picEmployeeId) continue;
    perPic.set(t.picEmployeeId, [...(perPic.get(t.picEmployeeId) ?? []), t]);
  }
  const workload: WorkloadPic[] = [...perPic.entries()].map(([pic, list]) => {
    const h = hitung(list);
    return {
      picEmployeeId: pic, picNama: list[0].picNama, aktif: h.berjalan + h.revisi, selesai: h.selesai,
      belum: h.belum, menungguQc: h.menungguQc + h.menungguApproval, overdue: h.overdue,
    };
  }).sort((a, b) => (b.aktif + b.belum) - (a.aktif + a.belum) || a.picNama.localeCompare(b.picNama));
  const by = (tahap: Tahap, st: readonly string[]) =>
    all.filter((t) => t.tahap === tahap && st.includes(t.statusEfektif)).length;
  const aset = await sql<{ submitted: string; am: string; so: string }[]>`
    select count(*) filter (where a.status = '[Submitted]') as submitted,
           count(*) filter (where a.status = '[In Review]' and coalesce(p.posisi, 'am_review') <> 'store_ops_qc') as am,
           count(*) filter (where p.posisi = 'store_ops_qc') as so
      from assets a join briefs b on b.id = a.brief_id
      left join v_asset_qc_posisi p on p.asset_id = a.id
     where b.assigned_division = ${CREATIVE_DIVISION}`;
  const pending = [ST_BELUM, ST_SEDANG, ST_REVISI];
  return {
    briefDiproses: Number(aktifBrief[0].n),
    ringkasan: hitung(all),
    perPeran: {
      contentStrategist: hitung(all.filter((t) => TAHAP_PERAN.contentStrategist.includes(t.tahap))),
      contentCreator: hitung(all.filter((t) => TAHAP_PERAN.contentCreator.includes(t.tahap))),
      smo: hitung(all.filter((t) => TAHAP_PERAN.smo.includes(t.tahap))),
    },
    workload,
    bottleneck: {
      guideline: by('content_guideline', [...pending, ST_MENUNGGU_QC]),
      script: by('script', pending),
      qcScript: by('script', [ST_MENUNGGU_QC]),
      approvalScript: by('script', [ST_MENUNGGU_AM]),
      shooting: by('shooting', pending),
      editing: by('editing', pending),
      qcAsetSmo: Number(aset[0].submitted),
      approvalAmAset: Number(aset[0].am),
      qcStoreOps: Number(aset[0].so),
      posting: by('posting', pending),
    },
    hariIni: todayWib(),
  };
}
