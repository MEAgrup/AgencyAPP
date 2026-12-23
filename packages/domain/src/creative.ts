/**
 * Creative domain service (M7). Ported from Go's `internal/module7_creative/*`.
 *
 * Introduces the Asset (AST-), Creative's actual unit of work: one row per
 * individual output toward a Brief's Quantity/Target (M7 §2 — "12 Product Videos"
 * is one Brief but twelve Assets).
 *
 * Division of responsibility with Module 12 (the canonical Task engine, task.ts):
 *   - THIS module owns the Asset ENTITY: creation (Brief breakdown, §4), the
 *     AM-side review edges at Asset granularity (§4 Flow 3 / §6), the manual Hours
 *     Logged field (§5 Rule 2), and the Asset reads.
 *   - `task` owns the DIVISION-side execution edges (start/submit/rework/block),
 *     the SLA/PIC writes, the recompute-from-log metrics, and the Brief→Asset
 *     roll-up. The parent Brief's status is a roll-up of its Assets (M7 §2),
 *     recomputed via task.recomputeBriefRollup after every Asset transition
 *     (execution edges there, review edges here).
 *
 * House rules honoured here:
 *   - the AST- id is minted only after mandatory-field validation (house rule 1);
 *   - the birth status [To Do] is set at INSERT (a creation, not a transition);
 *     every later status move goes through the engine (house rule 2);
 *   - Revision Count is DERIVED from the immutable audit log, never stored (3/4).
 *
 * Reference: archive/backend-go/internal/module7_creative/{asset,review,hours,asset_read}.go.
 */

import { bi, notification, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import { recomputeBriefRollup, STATUS_SUBMITTED, type AssetExecBatchReport, type AssetExecRowResult } from './task';
import * as qcNotify from './creative-qc-notify';

/** Authenticated employee + resolved role. */
export type Actor = permission.Actor;

export const CREATIVE_DIVISION = 'Creative';
export const ACCOUNT_DIVISION = 'Account';
/**
 * B-5 / K-3: the Ads division reads Creative Assets. Declared here as a literal
 * for the same reason the two above are — `packages/core/src/division.ts` has no
 * by-code accessor, and `ads.ADS_DIVISION` cannot be imported without making the
 * Creative module depend on the Ads module for a permission constant.
 */
export const ADS_DIVISION = 'Ads';
/** PR-A: Store Operation memutus QC aset yang diteruskan AM ("Administrative Assistant"). */
export const STORE_OPS_DIVISION = 'Store Operation';

// Asset status labels — the canonical brief_task machine (STATE_MACHINES §7), per-row.
const STATUS_TODO = '[To Do]';
const STATUS_IN_REVIEW = '[In Review]';
const STATUS_APPROVED = '[Approved]';
const STATUS_REVISION_REQ = '[Revision Requested]';
/** Paused on an external dependency (M11/M12) — excluded from the Hours reminder sweep. */
const STATUS_BLOCKED = '[Blocked]';
const SERVICE_VOIDED = '[Cancelled — Service Voided]';

const MACHINE_BRIEF_TASK = 'brief_task';
/** §6 Rule 4: a single Asset crossing 3 revisions flags the Team Leader. */
const ASSET_REVISION_FLAG_THRESHOLD = 3;

// --- Verbatim BI messages (M7). Each mirrors a Go sentinel 1:1. ---

export const MSG_BRIEF_NOT_FOUND = '[brief tidak ditemukan]';
/** B-5: the client whose Approved Assets were asked for does not exist. */
export const MSG_CLIENT_NOT_FOUND = '[klien tidak ditemukan]';
export const MSG_ASSET_NOT_FOUND = '[aset tidak ditemukan]';
export const MSG_ASSET_FORBIDDEN = '[anda tidak memiliki akses ke aset ini]';
export const MSG_NOT_CREATIVE_BRIEF = '[brief ini bukan brief divisi Creative]';
export const MSG_ASSET_CREATE_FORBIDDEN = '[anda tidak memiliki akses untuk membuat aset pada brief ini]';
export const MSG_BRIEF_NOT_ASSETABLE = '[aset tidak dapat dibuat untuk brief pada status ini]';
export const MSG_INVALID_SEQUENCE = '[nomor urut aset harus antara 1 dan jumlah target brief]';
export const MSG_DUPLICATE_SEQUENCE = '[nomor urut aset sudah digunakan pada brief ini]';
/** Fan-out by quantity (§3 Rule 4): each assignment line needs a whole positive count. */
export const MSG_INVALID_QUANTITY = '[jumlah aset yang di-assign harus lebih dari 0]';
/** The batch asks for more units than the Brief's Quantity/Target still has free (§9.3). */
export const MSG_QUANTITY_EXCEEDS_TARGET = '[jumlah aset melebihi sisa target brief]';
export const MSG_INVALID_PIC = '[PIC tidak valid: harus staff divisi Creative yang aktif]';
export const MSG_REVIEW_FORBIDDEN = '[hanya Account Manager pemilik klien yang dapat mereview aset ini]';
/**
 * B-4 / K-1: `[Submitted]` → `[In Review]` is now the INTERNAL QC pass, so two
 * roles may drive it. MSG_REVIEW_FORBIDDEN stays on the doors that really are
 * the AM's alone (approve, and the AM's own revision request) — reusing it here
 * would tell a Creative lead that only an AM can do what they just did.
 */
export const MSG_REVIEW_START_FORBIDDEN =
  '[hanya SMO atau Leader divisi Creative yang dapat meloloskan QC aset ini]';
/** PR-A: `[Submitted]` → `[Revision Requested]` = QC internal SMO/Leader mengembalikan aset. */
export const MSG_QC_REJECT_FORBIDDEN = '[hanya SMO atau Leader divisi Creative yang dapat mengembalikan aset ini pada QC internal]';
/** PR-A: setiap pengembalian wajib bercatatan (M7 §6 Rule 1, OD 20 Nov §8). */
export const MSG_CATATAN_REVISI_WAJIB = '[catatan revisi wajib diisi untuk setiap Asset yang dikembalikan]';
/** PR-A: AM tidak bisa approve/revisi selama aset menunggu QC Store Ops. */
export const MSG_MENUNGGU_STORE_OPS = '[Asset masih menunggu QC Store Operation]';
/** PR-A: keputusan Store Ops hanya untuk aset yang sedang diteruskan kepadanya. */
export const MSG_BUKAN_POSISI_STORE_OPS = '[Asset ini tidak sedang menunggu QC Store Operation]';
/** PR-A: meneruskan ke Store Ops hanya dari posisi Menunggu Review AM. */
export const MSG_TERUSKAN_HANYA_DARI_REVIEW_AM = '[Asset hanya dapat diteruskan ke Store Operation dari posisi Menunggu Review AM]';
export const MSG_TERUSKAN_STORE_OPS_FORBIDDEN =
  '[hanya Account Manager pemilik klien yang dapat meneruskan Asset ini ke Store Operation]';
export const MSG_STORE_OPS_QC_FORBIDDEN = '[hanya Store Operation yang dapat memutus QC Asset ini]';
export const MSG_PIC_STORE_OPS_TIDAK_VALID = '[PIC Store Operation tidak valid: harus karyawan Store Operation yang aktif]';
export const MSG_AKSI_QC_TIDAK_VALID = '[aksi QC tidak valid]';
/** B-4 / K-1: handing units OUT to other PICs is the lead's job; self-claim is not. */
export const MSG_BATCH_ASSIGN_FORBIDDEN = '[hanya lead divisi Creative yang dapat membagi aset ke PIC lain]';
/**
 * Instruksi + due date per PIC (permintaan Creative 2026-11-19, keputusan
 * `docs/decisions/2026-11-19-instruksi-due-date-per-pic.md`): membagi
 * instruksi dan tenggat ke orang lain adalah pekerjaan Leader, sama seperti
 * membagi unitnya (B-4/K-1).
 */
export const MSG_PIC_INSTRUKSI_FORBIDDEN = '[hanya lead divisi Creative yang dapat mengatur instruksi dan due date per PIC]';
/** Instruksi/due date per PIC tanpa PIC — tidak ada orang yang bisa membacanya. */
export const MSG_PIC_INSTRUKSI_BUTUH_PIC = '[instruksi dan due date per PIC hanya dapat diisi bila PIC dipilih]';
export const MSG_DUE_DATE_TIDAK_VALID = '[format due date tidak valid, gunakan YYYY-MM-DD]';
export const MSG_REVISION_FEEDBACK_REQUIRED = '[feedback revisi wajib diisi]';
export const MSG_HOURS_FORBIDDEN = '[anda tidak memiliki akses untuk mencatat Hours Logged aset ini]';
export const MSG_INVALID_HOURS = '[jumlah Hours Logged harus lebih dari 0]';
/** Daily Output read gate (§9.1): PIC / Creative lead / OD / Director only. */
export const MSG_DAILY_OUTPUT_FORBIDDEN = '[anda tidak memiliki akses ke Daily Output ini]';
/** Hours Logged reminder scan gate (§9.1): Creative division (any level) / Director. */
export const MSG_HOURS_REMINDER_SCAN_FORBIDDEN = '[anda tidak memiliki akses untuk menjalankan pemindaian pengingat Hours Logged]';

// --- Errors (creative-scoped; mapped in apps/api http.ts). ---

/** Bad/missing input (→ 400): incomplete, bad sequence, invalid PIC/hours, missing feedback. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreativeValidationError';
  }
}
/** The actor's role may not perform the requested read/action (→ 403). */
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreativeForbiddenError';
  }
}
/** The referenced brief / asset does not exist (→ 404). */
export class NotFoundError extends Error {
  constructor(message = MSG_ASSET_NOT_FOUND) {
    super(message);
    this.name = 'CreativeNotFoundError';
  }
}
/** A lifecycle conflict (→ 409): non-Creative brief, not assetable, duplicate sequence. */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreativeConflictError';
  }
}

// --- Types ---

/** The caller-supplied Asset fields (§9.3). Asset Type is inherited from the Brief. */
export interface AssetInput {
  sequenceNo: number;
  assignedPic?: string;
}

/**
 * One line of a fan-out batch: HOW MANY units of the Brief go to WHICH PIC
 * (M7 §3 Rule 4 — "a 12-video Brief split between two Videographers"). The
 * Sequence #s are allocated by the server from the Brief's free slots, because
 * the position within the Quantity/Target is bookkeeping, not an assignment
 * decision — nobody assigning 10 videos to Rian is choosing which ten.
 * An empty `assignedPic` keeps the §4 Flow 1 self-claim behaviour.
 */
export interface AssetAssignment {
  assignedPic?: string;
  quantity: number;
  /**
   * Instruksi + due date KHUSUS PIC baris ini (opsional). Hanya Leader yang
   * boleh mengisinya, dan hanya bila `assignedPic` diisi. `undefined` di
   * keduanya ⇒ instruksi PIC yang sudah ada TIDAK disentuh.
   */
  instruksi?: string | null;
  dueDate?: string | null;
}

/** One Asset record (AST-). */
export interface Asset {
  id: string;
  briefId: string;
  assetType: string;
  sequenceNo: number;
  assignedPic: string;
  outputLink: string;
  status: string;
  slaTargetHours: number | null;
  revisionSlaHours: number | null;
  hoursLogged: number | null;
  attributedGmv: number | null;
  revisionCount: number;
  revisionFlagged: boolean;
  createdBy: string;
  createdAt: Date;
}

// --- Authorization predicates ---

/** canCreateAsset: the Brief's Creative division staff/lead (self-claim/Team Leader) or Director. */
export function canCreateAsset(actor: Actor): boolean {
  if (actor.role.director) {
    return true;
  }
  return (
    permission.inDivision(actor, CREATIVE_DIVISION) &&
    (permission.hasDivisionLevel(actor))
  );
}

/**
 * canAssignAssetBatch: only the Creative lead (or Director) hands units OUT.
 *
 * K-1 (owner's ruling 2026-09-07, option B): the AM picks the DIVISION, the
 * LEADER splits the Brief across PICs. `canCreateAsset` stays as it is — it
 * still guards the §4 Flow 1 self-claim, which any Creative staffer may do —
 * but the fan-out door (`createAssetBatch`) is the one that decides someone
 * ELSE's workload, and that is the leader's call now.
 */
export function canAssignAssetBatch(actor: Actor): boolean {
  return permission.isSpv(actor, CREATIVE_DIVISION);
}

// ---------------------------------------------------------------------------
// Rantai QC aset (PR-A, keputusan 2026-11-24-qc-creative-rantai-smo-storeops).
//
//   [Submitted]  --smo_lolos-->           [In Review]  (posisi am_review)
//   [Submitted]  --smo_revisi-->          [Revision Requested]
//   [In Review]  --am_approve-->          [Approved]            (posisi am_review | am_final)
//   [In Review]  --am_revisi-->           [Revision Requested]  (posisi am_review | am_final)
//   [In Review]  --teruskan_store_ops-->  [In Review]  (posisi store_ops_qc; dari am_review saja)
//   [In Review]  --store_ops_lolos-->     [In Review]  (posisi am_final)
//   [In Review]  --store_ops_revisi-->    [Revision Requested]  (posisi store_ops_qc)
//
// Posisi QC tidak disimpan: diturunkan dari baris terakhir `asset_qc_langkah`
// (view `v_asset_qc_posisi`). Semua status tetap mesin `brief_task` — nol state
// baru (aturan rumah #2). Satu predikat (`canQcAksi`) untuk pintu tunggal DAN
// batch, supaya UI dan server tidak pernah berbeda pendapat.
// ---------------------------------------------------------------------------

/** Posisi QC aset di dalam [In Review]. */
export type QcPosisi = 'am_review' | 'store_ops_qc' | 'am_final';

/** Setiap keputusan QC yang bisa diambil pada satu aset. */
export type QcAksi =
  | 'smo_lolos' | 'smo_revisi'
  | 'am_approve' | 'am_revisi' | 'teruskan_store_ops'
  | 'store_ops_lolos' | 'store_ops_revisi';

export const QC_AKSI: readonly QcAksi[] = [
  'smo_lolos', 'smo_revisi', 'am_approve', 'am_revisi', 'teruskan_store_ops', 'store_ops_lolos', 'store_ops_revisi',
];

/** Langkah rantai tempat keputusan dicatat (`asset_qc_langkah.langkah`). */
export type QcLangkah = 'smo_qc' | 'am_review' | 'store_ops_qc';
/** Keputusan yang dicatat (`asset_qc_langkah.keputusan`). */
export type QcKeputusan = 'lolos' | 'revisi' | 'teruskan_store_ops' | 'approve';

interface QcAksiDef {
  from: string;
  /** Status tujuan; `null` = tanpa transisi (hanya posisi QC yang berpindah). */
  to: string | null;
  langkah: QcLangkah;
  keputusan: QcKeputusan;
  /** Posisi QC yang sah (hanya untuk aksi dari [In Review]). */
  posisi: readonly QcPosisi[] | null;
}

const QC_AKSI_DEF: Record<QcAksi, QcAksiDef> = {
  smo_lolos: { from: STATUS_SUBMITTED, to: STATUS_IN_REVIEW, langkah: 'smo_qc', keputusan: 'lolos', posisi: null },
  smo_revisi: { from: STATUS_SUBMITTED, to: STATUS_REVISION_REQ, langkah: 'smo_qc', keputusan: 'revisi', posisi: null },
  am_approve: { from: STATUS_IN_REVIEW, to: STATUS_APPROVED, langkah: 'am_review', keputusan: 'approve', posisi: ['am_review', 'am_final'] },
  am_revisi: { from: STATUS_IN_REVIEW, to: STATUS_REVISION_REQ, langkah: 'am_review', keputusan: 'revisi', posisi: ['am_review', 'am_final'] },
  teruskan_store_ops: { from: STATUS_IN_REVIEW, to: null, langkah: 'am_review', keputusan: 'teruskan_store_ops', posisi: ['am_review'] },
  store_ops_lolos: { from: STATUS_IN_REVIEW, to: null, langkah: 'store_ops_qc', keputusan: 'lolos', posisi: ['store_ops_qc'] },
  store_ops_revisi: { from: STATUS_IN_REVIEW, to: STATUS_REVISION_REQ, langkah: 'store_ops_qc', keputusan: 'revisi', posisi: ['store_ops_qc'] },
};

export function isQcAksi(v: string): v is QcAksi {
  return (QC_AKSI as readonly string[]).includes(v);
}

/** Apakah aksi ini mengembalikan aset (catatan wajib, M7 §6 Rule 1)? */
export function isQcRevisi(aksi: QcAksi): boolean {
  return QC_AKSI_DEF[aksi].keputusan === 'revisi';
}

/** Konteks baris yang dibutuhkan gerbang QC selain aktor. */
export interface QcKonteks {
  /** AM pemilik klien Brief. */
  ownerAm: string;
  /** `briefs.assigned_division`. */
  division: string;
  /** Aktor berperan SMO aktif (`private.creative_peran_efektif`). */
  isSmo: boolean;
}

/**
 * canQcAksi — SIAPA boleh mengambil keputusan QC ini (tanpa melihat posisi;
 * posisi dijaga `qcPosisiError`). Pure, supaya tabel izin bisa diuji tanpa DB.
 *
 *   smo_*        SMO (peran aktif, Brief Creative) · Leader divisi (cadangan) · Director
 *                — AM TIDAK lagi (Q2: QC internal milik Creative)
 *   am_*, teruskan_store_ops   AM pemilik klien · Director (K-1: AM approver akhir)
 *   store_ops_*  divisi Store Operation (staff/lead) · Director
 *   OD           nol tombol (read-only everywhere)
 */
export function canQcAksi(actor: Actor, aksi: QcAksi, ctx: QcKonteks): boolean {
  if (actor.role.director) {
    return true;
  }
  switch (aksi) {
    case 'smo_lolos':
    case 'smo_revisi':
      return permission.isSpv(actor, ctx.division)
        || (ctx.isSmo && ctx.division === CREATIVE_DIVISION && permission.inDivision(actor, CREATIVE_DIVISION));
    case 'am_approve':
    case 'am_revisi':
    case 'teruskan_store_ops':
      return ctx.ownerAm !== '' && actor.employeeId === ctx.ownerAm;
    case 'store_ops_lolos':
    case 'store_ops_revisi':
      return isDivisionStaffOrLead(actor, STORE_OPS_DIVISION);
  }
}

/** Pesan BI untuk aksi yang ditolak `canQcAksi`. */
export function qcAksiForbiddenMessage(aksi: QcAksi): string {
  switch (aksi) {
    case 'smo_lolos':
      return MSG_REVIEW_START_FORBIDDEN;
    case 'smo_revisi':
      return MSG_QC_REJECT_FORBIDDEN;
    case 'teruskan_store_ops':
      return MSG_TERUSKAN_STORE_OPS_FORBIDDEN;
    case 'store_ops_lolos':
    case 'store_ops_revisi':
      return MSG_STORE_OPS_QC_FORBIDDEN;
    default:
      return MSG_REVIEW_FORBIDDEN;
  }
}

/**
 * qcPosisiError — apakah posisi QC aset [In Review] mengizinkan aksi ini?
 * `null` = boleh. Posisi `null` pada aset [In Review] dibaca `am_review`
 * (aset lama sebelum rantai ini).
 */
export function qcPosisiError(aksi: QcAksi, posisi: QcPosisi | null): string | null {
  const def = QC_AKSI_DEF[aksi];
  if (def.posisi === null) {
    return null;
  }
  const p: QcPosisi = posisi ?? 'am_review';
  if (def.posisi.includes(p)) {
    return null;
  }
  if (p === 'store_ops_qc') {
    return MSG_MENUNGGU_STORE_OPS; // AM tidak bisa approve/revisi/teruskan ulang selama di Store Ops
  }
  if (aksi === 'teruskan_store_ops') {
    return MSG_TERUSKAN_HANYA_DARI_REVIEW_AM; // sudah lolos Store Ops — tinggal Approve/Revisi
  }
  return MSG_BUKAN_POSISI_STORE_OPS; // aksi Store Ops pada aset yang tidak diteruskan
}

/** Aksi QC mana yang dijalankan sebuah edge `brief_task` (pintu tunggal lama). */
function aksiForEdge(from: string, to: string, posisi: QcPosisi | null): QcAksi | null {
  if (from === STATUS_SUBMITTED && to === STATUS_IN_REVIEW) return 'smo_lolos';
  if (from === STATUS_SUBMITTED && to === STATUS_REVISION_REQ) return 'smo_revisi';
  if (from === STATUS_IN_REVIEW && to === STATUS_APPROVED) return 'am_approve';
  if (from === STATUS_IN_REVIEW && to === STATUS_REVISION_REQ) {
    return posisi === 'store_ops_qc' ? 'store_ops_revisi' : 'am_revisi';
  }
  return null;
}

/**
 * canDriveReviewEdge is the per-edge review gate (M7 §4 Flow 3 / §6), sejak
 * PR-A diturunkan dari `canQcAksi` + `qcPosisiError` — SATU predikat untuk
 * pintu tunggal (`/assets/{id}/review|approve|request-revision`) dan batch.
 *
 *   [Submitted]  → [In Review]           QC internal LOLOS  · SMO · Leader divisi · Director
 *   [Submitted]  → [Revision Requested]  QC internal REVISI · SMO · Leader divisi · Director
 *   [In Review]  → [Approved]            putusan klien      · AM pemilik · Director (bukan selama di Store Ops)
 *   [In Review]  → [Revision Requested]  posisi store_ops_qc · Store Operation · Director
 *                                        posisi lain         · AM pemilik · Director
 *
 * `[In Review] → [Approved]` tetap TIDAK dilebarkan ke Leader: AM adalah wakil
 * klien (K-1, "AM tetap pemegang approval akhir").
 */
export function canDriveReviewEdge(
  actor: Actor, from: string, to: string, ownerAm: string, division: string,
  ctx: { isSmo?: boolean; posisi?: QcPosisi | null } = {},
): boolean {
  const aksi = aksiForEdge(from, to, ctx.posisi ?? null);
  if (aksi === null) {
    return actor.role.director;
  }
  return canQcAksi(actor, aksi, { ownerAm, division, isSmo: ctx.isSmo ?? false })
    && qcPosisiError(aksi, ctx.posisi ?? null) === null;
}

/** The exact BI refusal for the edge `canDriveReviewEdge` just denied. */
export function reviewEdgeForbiddenMessage(from: string, to: string, posisi: QcPosisi | null = null): string {
  const aksi = aksiForEdge(from, to, posisi);
  return aksi === null ? MSG_REVIEW_FORBIDDEN : qcAksiForbiddenMessage(aksi);
}

/**
 * canSeeAsset is the §9.1 read predicate (mirrors account.canSeeBrief).
 *
 * B-5/K-3 adds the Ads arm. PRD M8 §9.1 already gives the Advertiser the
 * capability "link Creative Assets" — but this gate was never widened to match,
 * so an Advertiser who guessed the right `AST-` id still got 403 and the Ads
 * campaign page shipped a free-text "type the AST- from memory" box instead of a
 * picker. READ ONLY: nothing in the write paths (`lockAssetOwner`,
 * `canDriveReviewEdge`, `canLogHours`, `lockAssetableBrief`) consults this
 * predicate, so opening it cannot let Ads move an Asset's status.
 */
export function canSeeAsset(actor: Actor, ownerAm: string, division: string): boolean {
  if (permission.canReadAll(actor)) {
    return true; // OD / Director
  }
  if (permission.canReadDivision(actor, ACCOUNT_DIVISION)) {
    return true; // Account lead (division-wide)
  }
  if (actor.employeeId === ownerAm) {
    return true; // owning AM
  }
  if (isDivisionStaffOrLead(actor, ADS_DIVISION)) {
    return true; // B-5/K-3: Ads reads the Assets it has to put into campaigns
  }
  return isDivisionStaffOrLead(actor, division);
}

/** The "works in this division, at either level" shape these predicates share. */
function isDivisionStaffOrLead(actor: Actor, division: string): boolean {
  return (
    permission.inDivision(actor, division) &&
    (permission.hasDivisionLevel(actor))
  );
}

/** canLogHours: the assigned PIC (self-report), the Creative division lead, or Director. */
export function canLogHours(actor: Actor, division: string, assignedPic: string): boolean {
  if (actor.role.director) {
    return true;
  }
  if (permission.isSpv(actor, division)) {
    return true;
  }
  return assignedPic !== '' && actor.employeeId === assignedPic;
}

/**
 * validateCreativeStaff enforces that picId is an ACTIVE employee whose resolved
 * CDPS division is Creative and whose level is staff (§2 Rule 1). Mirrors
 * task.validatePicForDivision.
 *
 * EXPORTED for M19 (`dailyops.ts`), which assigns the same people to production
 * slots. Deliberately shared rather than re-implemented: two definitions of
 * "an active Creative staff member" are two answers waiting to drift, and the
 * one that drifts is the one nobody is looking at. It is also what closes the
 * HRIS chain with no extra code — an employee deactivated in HRIS stops being
 * schedulable on the next sync, because `status_aktif` is checked here.
 */
export async function validateCreativeStaff(tx: Queryable, picId: string): Promise<void> {
  const rows = await tx<{ status_aktif: number | boolean; division: string | null; level: string | null }[]>`
    select e.status_aktif, rm.division, rm.level
      from employees e
      left join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
     where e.employee_id = ${picId}`;
  if (rows.length === 0) {
    throw new ValidationError(MSG_INVALID_PIC);
  }
  const r = rows[0];
  const active = r.status_aktif === true || r.status_aktif === 1;
  if (!active || r.division !== CREATIVE_DIVISION || r.level !== permission.LevelStaff) {
    throw new ValidationError(MSG_INVALID_PIC);
  }
}

// --- Create ---

/**
 * createAsset breaks one unit of a Creative Brief into an Asset row (M7 §4). Assets
 * are created incrementally (§4 Rule 1 / M7-OA-6): the caller supplies the next
 * Sequence #. Creatable by the Brief's Creative staff/lead (self-claim / Team
 * Leader) or Director. Asset Type is inherited read-only from the Brief's
 * Deliverable Type. A self-claiming staff member becomes the PIC by default.
 */
export async function createAsset(sql: Sql, actor: Actor, briefId: string, input: AssetInput): Promise<Asset> {
  const now = new Date();
  return withTransaction(sql, async (tx) => {
    const brief = await lockAssetableBrief(tx, actor, briefId);
    // §9.3 Sequence # mandatory, within 1..Quantity/Target.
    if ((input.sequenceNo ?? 0) <= 0) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (input.sequenceNo > brief.quantityTarget) {
      throw new ValidationError(MSG_INVALID_SEQUENCE);
    }
    const dup = await tx<{ id: string }[]>`select id from assets where brief_id = ${briefId} and sequence_no = ${input.sequenceNo}`;
    if (dup.length > 0) {
      throw new ConflictError(MSG_DUPLICATE_SEQUENCE);
    }
    const picId = await resolveAssetPic(tx, actor, input.assignedPic);
    return insertAsset(tx, actor, briefId, brief.deliverableType, input.sequenceNo, picId, now);
  });
}

/**
 * createAssetBatch is the fan-out door as the work is actually handed out (M7 §3
 * Rule 4): one line per PIC saying HOW MANY units they take — "10 videos to Rian,
 * 10 to Dita" or all 30 to one person — instead of one submit per Sequence #.
 *
 * The Sequence #s come from the Brief's still-free slots in ascending order, so
 * §9.3's mandatory, unique-per-Brief Sequence # holds without anyone typing it.
 * Everything happens in ONE transaction under the Brief's row lock: two leads
 * fanning out the same Brief concurrently cannot be handed the same slot, and a
 * batch that overruns the Quantity/Target creates nothing at all.
 *
 * A line with an empty PIC keeps §4 Flow 1's self-claim (a Creative staffer
 * becomes the PIC of their own rows); a lead may leave it unassigned for the
 * general queue.
 *
 * B-4/K-1 narrows WHO may fan out: deciding ANOTHER person's workload is the
 * leader's job now. A non-lead Creative staffer keeps the §4 Flow 1 self-claim
 * untouched, which is why this is a shape check on the lines rather than a flat
 * `canAssignAssetBatch` gate on the whole door.
 *
 * The line drawn is "for someone else", NOT "more than one unit". A staffer
 * taking three of their own Brief's slots in one call is not the complaint K-1
 * answers (Account #2 — the AM picking staff names), and it is existing tested
 * behaviour: `createAssetBatch` is the only door that reuses a Sequence # gap,
 * so capping it at one unit would have quietly cost the self-claimer that. See
 * `docs/handoff/HANDOFF_FEEDBACK_OD_JALUR_B.md` — the plan's wording ("self-claim
 * satu aset tetap boleh") reads as the reassurance that the door stays open, and
 * that reading is flagged there for the owner rather than decided here.
 */
export async function createAssetBatch(sql: Sql, actor: Actor, briefId: string, lines: AssetAssignment[]): Promise<Asset[]> {
  const now = new Date();
  if (lines.length === 0) {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new ValidationError(MSG_INVALID_QUANTITY);
    }
  }
  const picNotes = lines.map((line) => normalizePicNote(line));
  if (picNotes.some((n) => n !== null)) {
    if (!canAssignAssetBatch(actor)) {
      throw new ForbiddenError(MSG_PIC_INSTRUKSI_FORBIDDEN);
    }
    lines.forEach((line, i) => {
      if (picNotes[i] !== null && (line.assignedPic ?? '').trim() === '') {
        throw new ValidationError(MSG_PIC_INSTRUKSI_BUTUH_PIC);
      }
    });
  }
  if (!canAssignAssetBatch(actor)) {
    // Checked AFTER the quantity validation on purpose: a malformed line is a
    // 400 for everybody, and turning it into a 403 for staff would hide the
    // real complaint behind a permission message.
    const forOthers = lines.some((line) => {
      const pic = (line.assignedPic ?? '').trim();
      return pic !== '' && pic !== actor.employeeId;
    });
    if (forOthers) {
      throw new ForbiddenError(MSG_BATCH_ASSIGN_FORBIDDEN);
    }
  }
  return withTransaction(sql, async (tx) => {
    const brief = await lockAssetableBrief(tx, actor, briefId);
    // The free slots of 1..Quantity/Target — Assets are created incrementally
    // (§4 Rule 1 / M7-OA-6), so earlier batches have already taken some.
    const taken = await tx<{ sequence_no: number }[]>`select sequence_no from assets where brief_id = ${briefId}`;
    const used = new Set(taken.map((r) => Number(r.sequence_no)));
    const free: number[] = [];
    for (let n = 1; n <= brief.quantityTarget; n += 1) {
      if (!used.has(n)) {
        free.push(n);
      }
    }
    const total = lines.reduce((sum, line) => sum + line.quantity, 0);
    if (total > free.length) {
      throw new ValidationError(MSG_QUANTITY_EXCEEDS_TARGET);
    }

    const out: Asset[] = [];
    let next = 0;
    for (const [idx, line] of lines.entries()) {
      // Validated once per line, not once per unit: same PIC, same answer.
      const picId = await resolveAssetPic(tx, actor, line.assignedPic);
      for (let i = 0; i < line.quantity; i += 1) {
        out.push(await insertAsset(tx, actor, briefId, brief.deliverableType, free[next], picId, now));
        next += 1;
      }
      const note = picNotes[idx];
      if (note !== null) {
        // Same transaction as the Assets: a batch that fails leaves no orphan
        // instruction behind, and one that lands always carries its note.
        await upsertPicInstruksi(tx, actor, briefId, picId, note);
      }
    }
    return out;
  });
}

/** The Brief fields both Asset-creation doors need, read under a row lock. */
interface AssetableBrief {
  deliverableType: string;
  quantityTarget: number;
}

/**
 * lockAssetableBrief row-locks the parent Brief and enforces the shared §4 gate:
 * the Brief exists, belongs to Creative, is not already closed out, and the actor
 * may break it down. The lock is what makes Sequence # allocation safe.
 */
async function lockAssetableBrief(tx: Queryable, actor: Actor, briefId: string): Promise<AssetableBrief> {
  const rows = await tx<{ assigned_division: string; status: string; deliverable_type: string; quantity_target: number }[]>`
    select assigned_division, status, deliverable_type, quantity_target from briefs where id = ${briefId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  const brief = rows[0];
  if (brief.assigned_division !== CREATIVE_DIVISION) {
    throw new ConflictError(MSG_NOT_CREATIVE_BRIEF);
  }
  if (brief.status === STATUS_APPROVED || brief.status === SERVICE_VOIDED) {
    throw new ConflictError(MSG_BRIEF_NOT_ASSETABLE);
  }
  if (!canCreateAsset(actor)) {
    throw new ForbiddenError(MSG_ASSET_CREATE_FORBIDDEN);
  }
  return { deliverableType: brief.deliverable_type, quantityTarget: Number(brief.quantity_target) };
}

/**
 * resolveAssetPic resolves one assignment target: an explicit value is validated
 * as active Creative staff; a self-claiming staff member defaults to themselves
 * (§4 Flow 1); a lead may leave it unassigned ('' → NULL, general queue).
 */
async function resolveAssetPic(tx: Queryable, actor: Actor, assignedPic?: string): Promise<string> {
  let picId = (assignedPic ?? '').trim();
  if (picId === '' && permission.inDivision(actor, CREATIVE_DIVISION) && permission.isStaffOrTeamLead(actor)) {
    picId = actor.employeeId; // self-claim (§4 Flow 1)
  }
  if (picId !== '') {
    await validateCreativeStaff(tx, picId);
  }
  return picId;
}

/**
 * insertAsset mints the AST- id (house rule 1: only after validation passes),
 * writes the row born `[To Do]` (a creation, not a transition — house rule 2) and
 * appends its immutable creation audit line (house rule 3).
 */
async function insertAsset(
  tx: Queryable, actor: Actor, briefId: string, assetType: string, sequenceNo: number, picId: string, now: Date,
  via?: string,
): Promise<Asset> {
  const ex = executors(tx);
  const id = await ex.ident.identNext('AST', now);
  await tx`
    insert into assets (id, brief_id, asset_type, sequence_no, assigned_pic, status, created_by)
    values (${id}, ${briefId}, ${assetType}, ${sequenceNo}, ${picId || null}, ${STATUS_TODO}, ${actor.employeeId})`;
  await ex.audit.insertAudit({
    entityType: 'asset', entityId: id, actorEmployeeId: actor.employeeId, action: 'create',
    beforeJson: null,
    afterJson: {
      status: STATUS_TODO, brief_id: briefId, sequence_no: sequenceNo, asset_type: assetType,
      ...(via ? { via } : {}),
    },
    createdBy: actor.employeeId,
  });
  return {
    id, briefId, assetType, sequenceNo, assignedPic: picId,
    outputLink: '', status: STATUS_TODO, slaTargetHours: null, revisionSlaHours: null, hoursLogged: null,
    attributedGmv: null, revisionCount: 0, revisionFlagged: false, createdBy: actor.employeeId, createdAt: now,
  };
}

/**
 * LSEB-28 — penanda asal aset yang dibuat OTOMATIS saat Content Guideline Brief
 * ber-jenis `script` lolos QC Leader. Tercatat di audit `create` aset
 * (`after_json.via`) supaya antrean "Output yang Belum Punya Penulis Script"
 * bisa menunjukkan asal barisnya tanpa kolom tersimpan baru.
 */
export const ASSET_VIA_CG_LOLOS = 'content_guideline_lolos_qc';

/**
 * ensureBriefOutputs — LSEB-28 Bug 1. Melengkapi output (Asset) sebuah Brief
 * Creative sampai Quantity/Target, mengisi Sequence # yang MASIH KOSONG saja.
 * Idempoten: dipanggil ulang (retry, klik ganda, atau Brief yang sebagian
 * asetnya sudah dibreakdown manual) tidak pernah membuat aset dobel — nomor
 * urut yang sudah dipakai dilewati dan `uq` sequence per Brief tetap dinding
 * terakhirnya.
 *
 * Aksi SISTEM di dalam transaksi pemanggil (`creative-tahap.aksiTahapBatch`,
 * yang sudah menggerbang aktornya: Leader Creative / Director). Tidak menggerbang
 * peran di sini; aset lahir tanpa PIC — PIC penulis script tetap dipilih Leader
 * (OD: "sistem tidak memilih PIC"). Brief yang sudah [Approved] / void tidak
 * disentuh. Mengembalikan id aset yang baru dibuat.
 */
export async function ensureBriefOutputs(tx: Queryable, actor: Actor, briefId: string, via: string): Promise<string[]> {
  const rows = await tx<{ assigned_division: string; status: string; deliverable_type: string; quantity_target: number }[]>`
    select assigned_division, status, deliverable_type, quantity_target from briefs where id = ${briefId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  const b = rows[0];
  if (b.assigned_division !== CREATIVE_DIVISION || b.status === STATUS_APPROVED || b.status === SERVICE_VOIDED) {
    return [];
  }
  const taken = await tx<{ sequence_no: number }[]>`select sequence_no from assets where brief_id = ${briefId}`;
  const used = new Set(taken.map((r) => Number(r.sequence_no)));
  const now = new Date();
  const out: string[] = [];
  for (let n = 1; n <= Number(b.quantity_target); n += 1) {
    if (used.has(n)) continue;
    const a = await insertAsset(tx, actor, briefId, b.deliverable_type, n, '', now, via);
    out.push(a.id);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Instruksi + due date PER PIC (permintaan Creative 2026-11-19).
//
// Satu baris `brief_pic_instruksi` per (Brief, PIC). Ditulis HANYA oleh Leader
// Creative / Director — lewat baris assign (`createAssetBatch`) atau lewat
// `setPicInstruksi` sesudahnya. Due date efektif seorang PIC =
// `coalesce(due_date PIC, due_date Brief)`, dihitung saat baca (aturan rumah
// #4): Brief lama tanpa baris di sini tetap memakai Due Date Brief.
//
// Tabelnya mutable; riwayatnya `audit_log` (entity `brief`, action
// `pic_instruksi.set`, before→after) — aturan rumah #3.
// ---------------------------------------------------------------------------

/** Audit action untuk setiap tulisan instruksi per PIC. */
export const AUDIT_PIC_INSTRUKSI_SET = 'pic_instruksi.set';

const RE_YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Instruksi + due date satu PIC, sudah dinormalisasi ('' → null). */
interface PicNote {
  instruksi: string | null;
  dueDate: string | null;
}

function isValidYmd(v: string): boolean {
  if (!RE_YMD.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * normalizePicNote: `null` ⇒ baris ini tidak membawa instruksi PIC sama sekali
 * (keduanya `undefined`), jadi instruksi yang sudah ada tidak disentuh. Teks
 * kosong / spasi menjadi NULL. Due date yang tidak berbentuk tanggal ditolak
 * di sini — sebelum transaksi, sebelum ID apa pun di-mint.
 */
function normalizePicNote(input: { instruksi?: string | null; dueDate?: string | null }): PicNote | null {
  if (input.instruksi === undefined && input.dueDate === undefined) {
    return null;
  }
  const instruksi = (input.instruksi ?? '').trim();
  const dueDate = (input.dueDate ?? '').trim();
  if (dueDate !== '' && !isValidYmd(dueDate)) {
    throw new ValidationError(MSG_DUE_DATE_TIDAK_VALID);
  }
  return { instruksi: instruksi === '' ? null : instruksi, dueDate: dueDate === '' ? null : dueDate };
}

/**
 * upsertPicInstruksi menulis satu baris (Brief, PIC) dan — hanya bila isinya
 * berubah — satu baris audit before→after. Dipanggil di DALAM transaksi yang
 * sudah memegang row lock Brief (`lockAssetableBrief`).
 */
async function upsertPicInstruksi(tx: Queryable, actor: Actor, briefId: string, picId: string, note: PicNote): Promise<void> {
  const before = await tx<{ instruksi: string | null; due_date: string | null }[]>`
    select instruksi, to_char(due_date, 'YYYY-MM-DD') as due_date
      from brief_pic_instruksi
     where brief_id = ${briefId} and pic_employee_id = ${picId}
     for update`;
  const prev = before[0] ?? null;
  if (prev !== null && prev.instruksi === note.instruksi && prev.due_date === note.dueDate) {
    return; // tidak ada yang berubah — tidak ada riwayat palsu
  }
  await tx`
    insert into brief_pic_instruksi (brief_id, pic_employee_id, instruksi, due_date, created_by, updated_by)
    values (${briefId}, ${picId}, ${note.instruksi}, ${note.dueDate}::date, ${actor.employeeId}, ${actor.employeeId})
    on conflict (brief_id, pic_employee_id) do update
       set instruksi = excluded.instruksi, due_date = excluded.due_date, updated_by = excluded.updated_by`;
  await executors(tx).audit.insertAudit({
    entityType: 'brief', entityId: briefId, actorEmployeeId: actor.employeeId, action: AUDIT_PIC_INSTRUKSI_SET,
    beforeJson: prev === null ? null : { pic: picId, instruksi: prev.instruksi, due_date: prev.due_date },
    afterJson: { pic: picId, instruksi: note.instruksi, due_date: note.dueDate },
    createdBy: actor.employeeId,
  });
}

/** Input `setPicInstruksi`: satu PIC, instruksinya, dan due date-nya (YYYY-MM-DD). */
export interface PicInstruksiInput {
  picEmployeeId: string;
  instruksi: string | null;
  dueDate: string | null;
}

/** Instruksi + due date satu PIC pada satu Brief, dengan fallback-nya. */
export interface PicInstruksi {
  briefId: string;
  picEmployeeId: string;
  picNama: string;
  instruksi: string | null;
  /** Due date khusus PIC; null ⇒ ikut Due Date Brief. */
  picDueDate: string | null;
  /** Due Date Brief (fallback). */
  briefDueDate: string | null;
  /** coalesce(picDueDate, briefDueDate) — turunan, tidak disimpan. */
  dueDate: string | null;
  updatedBy: string;
  updatedAt: Date;
}

interface PicInstruksiRow {
  brief_id: string;
  pic_employee_id: string;
  pic_nama: string | null;
  instruksi: string | null;
  pic_due_date: string | null;
  brief_due_date: string | null;
  updated_by: string;
  updated_at: Date;
}

function rowToPicInstruksi(r: PicInstruksiRow): PicInstruksi {
  return {
    briefId: r.brief_id, picEmployeeId: r.pic_employee_id, picNama: r.pic_nama ?? '',
    instruksi: r.instruksi, picDueDate: r.pic_due_date, briefDueDate: r.brief_due_date,
    dueDate: r.pic_due_date ?? r.brief_due_date,
    updatedBy: r.updated_by, updatedAt: r.updated_at,
  };
}

/**
 * Siapa melihat SEMUA baris sebuah Brief: OD/Director, lead (Leader Creative,
 * Account lead), dan AM pemilik. Staff Creative hanya barisnya sendiri —
 * instruksi rekan bukan urusannya. RLS menegakkan hal yang sama; filter TS ini
 * lapisan kedua, dan yang membuat domain tetap benar di service-role.
 */
function seesAllPicInstruksi(actor: Actor, ownerAm: string, division: string): boolean {
  return permission.canReadAll(actor)
    || permission.isSpv(actor, division) // Leader divisi pelaksana (Creative)
    || permission.isSpv(actor, ACCOUNT_DIVISION)
    || actor.employeeId === ownerAm;
}

/**
 * listPicInstruksi: seluruh instruksi per PIC sebuah Brief (Leader/AM/OD/
 * Director), atau hanya milik caller (staff). Gerbang baca sama dengan
 * `listBriefAssets`.
 */
export async function listPicInstruksi(sql: Queryable, actor: Actor, briefId: string): Promise<PicInstruksi[]> {
  const owner = await sql<{ assigned_division: string; assigned_am_id: string | null }[]>`
    select b.assigned_division, private.brief_owner_am(b.id) as assigned_am_id
      from briefs b
     where b.id = ${briefId}`;
  if (owner.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  const ownerAm = owner[0].assigned_am_id ?? '';
  if (!canSeeAsset(actor, ownerAm, owner[0].assigned_division)) {
    throw new ForbiddenError(MSG_ASSET_FORBIDDEN);
  }
  const onlyPic = seesAllPicInstruksi(actor, ownerAm, owner[0].assigned_division) ? null : actor.employeeId;
  const rows = await sql<PicInstruksiRow[]>`
    select i.brief_id, i.pic_employee_id,
           private.employee_display_name(i.pic_employee_id) as pic_nama,
           i.instruksi, to_char(i.due_date, 'YYYY-MM-DD') as pic_due_date,
           to_char(b.due_date, 'YYYY-MM-DD') as brief_due_date,
           i.updated_by, i.updated_at
      from brief_pic_instruksi i
      join briefs b on b.id = i.brief_id
     where i.brief_id = ${briefId}
       and (${onlyPic}::text is null or i.pic_employee_id = ${onlyPic}::text)
     order by private.employee_display_name(i.pic_employee_id) asc, i.pic_employee_id asc`;
  return rows.map(rowToPicInstruksi);
}

/**
 * setPicInstruksi: Leader Creative / Director menulis (atau merevisi)
 * instruksi + due date seorang PIC pada Brief ini. Mengosongkan keduanya sah —
 * PIC kembali ke brief umum + Due Date Brief. PIC harus staff Creative aktif,
 * Brief harus Brief Creative yang belum ditutup (gerbang `lockAssetableBrief`).
 */
export async function setPicInstruksi(sql: Sql, actor: Actor, briefId: string, input: PicInstruksiInput): Promise<PicInstruksi> {
  const picId = (input.picEmployeeId ?? '').trim();
  if (picId === '') {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  const note = normalizePicNote({ instruksi: input.instruksi ?? null, dueDate: input.dueDate ?? null }) as PicNote;
  if (!canAssignAssetBatch(actor)) {
    throw new ForbiddenError(MSG_PIC_INSTRUKSI_FORBIDDEN);
  }
  await withTransaction(sql, async (tx) => {
    await lockAssetableBrief(tx, actor, briefId);
    await validateCreativeStaff(tx, picId);
    await upsertPicInstruksi(tx, actor, briefId, picId, note);
  });
  const rows = await listPicInstruksi(sql, actor, briefId);
  const row = rows.find((r) => r.picEmployeeId === picId);
  if (!row) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  return row;
}

// --- Review edges: rantai QC aset (§4 Flow 3 / §6, PR-A) ---

/**
 * reviewAsset pulls a [Submitted] Asset into [In Review] — QC internal LOLOS
 * (SMO / Leader divisi / Director). `catatan` opsional.
 */
export function reviewAsset(sql: Sql, actor: Actor, assetId: string, catatan = ''): Promise<statemachine.TransitionResult> {
  return driveReviewEdge(sql, actor, assetId, STATUS_IN_REVIEW, catatan);
}

/** approveAsset approves an Asset under review ([In Review] → [Approved], §4 Flow 3). Owning AM or Director. */
export function approveAsset(sql: Sql, actor: Actor, assetId: string, catatan = ''): Promise<statemachine.TransitionResult> {
  return driveReviewEdge(sql, actor, assetId, STATUS_APPROVED, catatan);
}

/**
 * requestAssetRevision sends an Asset back with mandatory feedback (§6 Rule 1).
 * ONE function, THREE doors — the source state + posisi QC decide whose call it is:
 *
 *   from [Submitted]                       QC internal SMO/Leader (tidak dihitung Revision Count)
 *   from [In Review], posisi store_ops_qc  QC Store Operation (dihitung — Q6)
 *   from [In Review], posisi lain          putusan AM (dihitung + flag §6 Rule 4)
 */
export async function requestAssetRevision(sql: Sql, actor: Actor, assetId: string, feedback: string): Promise<statemachine.TransitionResult> {
  const why = (feedback ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_REVISION_FEEDBACK_REQUIRED);
  }
  return driveReviewEdge(sql, actor, assetId, STATUS_REVISION_REQ, why);
}

/** Baris aset terkunci + konteks QC-nya. */
interface LockedQcAsset {
  briefId: string;
  division: string;
  from: string;
  ownerAm: string;
  assignedPic: string;
  outputLink: string;
  posisi: QcPosisi | null;
}

/** Peran SMO efektif aktor — data DB, bukan klaim JWT. */
async function actorIsSmo(tx: Queryable, actor: Actor): Promise<boolean> {
  if (actor.employeeId === '') return false;
  const r = await tx<{ p: string[] | null }[]>`select private.creative_peran_efektif(${actor.employeeId}) as p`;
  return (r[0]?.p ?? []).includes('smo');
}

/**
 * insertQcLangkah menulis SATU baris log keputusan QC (append-only, aturan
 * rumah #3) di transaksi yang sama dengan transisinya.
 */
async function insertQcLangkah(
  tx: Queryable, actor: Actor, assetId: string, aksi: QcAksi, catatan: string, outputLink: string, ditugaskanKe: string,
): Promise<void> {
  const def = QC_AKSI_DEF[aksi];
  const c = (catatan ?? '').trim();
  await tx`
    insert into asset_qc_langkah (asset_id, langkah, keputusan, catatan, output_link_snapshot, ditugaskan_ke, actor_id)
    values (${assetId}, ${def.langkah}, ${def.keputusan}, ${c === '' ? null : c},
            ${outputLink === '' ? null : outputLink}, ${ditugaskanKe === '' ? null : ditugaskanKe}, ${actor.employeeId})`;
}

/**
 * reviewEdgeTx is the shared engine driver BODY for the review edges — locks the
 * Asset, enforces the QC gate (`canDriveReviewEdge` with the row's posisi QC +
 * the actor's peran), drives the edge, records the QC step + mandatory feedback
 * (revision only), fires the §6 Rule 4 flag on the 3rd counted revision, and
 * (unless `opts.propagate` is `false`) recomputes the parent Brief's roll-up and
 * emits the single-door notification.
 */
async function reviewEdgeTx(
  tx: Queryable, actor: Actor, assetId: string, to: string, catatan: string,
  opts?: { propagate?: boolean },
): Promise<{ res: statemachine.TransitionResult; asset: LockedQcAsset; aksi: QcAksi }> {
  const ex = executors(tx);
  const asset = await lockAssetOwner(tx, actor, assetId, to);
  const aksi = aksiForEdge(asset.from, to, asset.posisi);
  if (aksi === null) {
    throw new ConflictError(bi.TRANSITION_NOT_ALLOWED);
  }
  const res = await statemachine.transition(ex.sm, {
    machine: MACHINE_BRIEF_TASK, entityType: 'asset', table: 'assets', entityId: assetId, to, actor,
  });
  if (!res.ok) {
    throw res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
  }
  await insertQcLangkah(tx, actor, assetId, aksi, catatan, asset.outputLink, '');
  if (to === STATUS_REVISION_REQ) {
    // §6 Rule 1: mandatory feedback recorded immutably in the audit log. Written
    // for EVERY door — the PIC reads the SMO's / Store Ops' note as much as the
    // AM's, and the FE's latestRevisionFeedback() finds it by this one action.
    await ex.audit.insertAudit({
      entityType: 'asset', entityId: assetId, actorEmployeeId: actor.employeeId, action: 'revision_feedback',
      beforeJson: null, afterJson: { feedback: catatan, langkah: QC_AKSI_DEF[aksi].langkah }, createdBy: actor.employeeId,
    });
    // §6 Rule 4: fire the per-Asset Quality flag on the exact 3rd revision (once).
    // ONLY on [In Review] doors (AM / Store Ops — Q6): Revision Count derives from
    // `transition:[In Review]->[Revision Requested]` alone, so the SMO's internal
    // QC return leaves the count untouched.
    if (asset.from === STATUS_IN_REVIEW && await deriveAssetRevisionCount(tx, assetId) === ASSET_REVISION_FLAG_THRESHOLD) {
      await notification.emit(ex.notify, {
        event: notification.EVENTS.RevisionCountFlag, entityType: 'asset', entityId: assetId,
        actor: actor.employeeId, division: asset.division,
      });
    }
  }
  // M7 §2: recompute the parent Brief's roll-up after every Asset status change
  // (the roll-up is also where BriefSiapReviewAm / BriefSelesai fire).
  if (opts?.propagate ?? true) {
    await recomputeBriefRollup(tx, actor, asset.briefId);
    await notifyQcAksi(tx, actor, asset.briefId, aksi, [asset], []);
  }
  return { res, asset, aksi };
}

/** driveReviewEdge opens its own transaction around reviewEdgeTx. */
async function driveReviewEdge(sql: Sql, actor: Actor, assetId: string, to: string, catatan: string): Promise<statemachine.TransitionResult> {
  const out = await withTransaction(sql, (tx) => reviewEdgeTx(tx, actor, assetId, to, catatan));
  return out.res;
}

/**
 * lockAssetOwner row-locks an Asset and returns its context, enforcing the
 * review gate for the requested target state via `canDriveReviewEdge` — with
 * the row's posisi QC and the actor's peran, so the single door and the batch
 * judge identically. The engine re-reads and re-locks the row itself; the
 * status read here is used for the GATE only (legality stays `sm_edges`' job).
 */
async function lockAssetOwner(tx: Queryable, actor: Actor, assetId: string, to: string): Promise<LockedQcAsset> {
  const rows = await tx<{
    brief_id: string; status: string; assigned_division: string; assigned_am_id: string | null;
    assigned_pic: string | null; output_link: string | null;
  }[]>`
    select a.brief_id, a.status, b.assigned_division, private.brief_owner_am(a.brief_id) as assigned_am_id,
           a.assigned_pic, a.output_link
      from assets a
      join briefs b on b.id = a.brief_id
     where a.id = ${assetId} for update of a`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_ASSET_NOT_FOUND);
  }
  const r = rows[0];
  const posisi = await readQcPosisi(tx, assetId);
  const isSmo = await actorIsSmo(tx, actor);
  const ownerAm = r.assigned_am_id ?? '';
  if (!canDriveReviewEdge(actor, r.status, to, ownerAm, r.assigned_division, { isSmo, posisi })) {
    const aksi = aksiForEdge(r.status, to, posisi);
    // Peran benar tapi posisi salah → sebutkan posisinya, bukan "tidak berhak".
    const qctx = { ownerAm, division: r.assigned_division, isSmo };
    if (aksi !== null && canQcAksi(actor, aksi, qctx)) {
      throw new ConflictError(qcPosisiError(aksi, posisi) ?? bi.TRANSITION_NOT_ALLOWED);
    }
    // AM pemilik meminta revisi selagi aset di Store Ops: bukan soal hak, soal giliran.
    if (aksi === 'store_ops_revisi' && canQcAksi(actor, 'am_revisi', qctx)) {
      throw new ConflictError(MSG_MENUNGGU_STORE_OPS);
    }
    throw new ForbiddenError(reviewEdgeForbiddenMessage(r.status, to, posisi));
  }
  return {
    briefId: r.brief_id, division: r.assigned_division, from: r.status, ownerAm,
    assignedPic: r.assigned_pic ?? '', outputLink: r.output_link ?? '', posisi,
  };
}

/** Posisi QC satu aset (null bila tidak [In Review]). */
async function readQcPosisi(tx: Queryable, assetId: string): Promise<QcPosisi | null> {
  const r = await tx<{ posisi: QcPosisi | null }[]>`select posisi from v_asset_qc_posisi where asset_id = ${assetId}`;
  return r[0]?.posisi ?? null;
}

/** Notifikasi satu keputusan QC (satu emisi per Brief per panggilan). */
async function notifyQcAksi(
  tx: Queryable, actor: Actor, briefId: string, aksi: QcAksi,
  assets: readonly { assignedPic: string }[], ditugaskanKe: readonly string[],
): Promise<void> {
  switch (aksi) {
    case 'smo_lolos':
      return qcNotify.notifyLolosQcSmo(tx, actor, briefId);
    case 'smo_revisi':
    case 'am_revisi':
    case 'store_ops_revisi':
      return qcNotify.notifyRevisiQc(tx, actor, briefId, assets.map((a) => a.assignedPic), aksi === 'store_ops_revisi');
    case 'teruskan_store_ops':
      return qcNotify.notifyDiteruskanStoreOps(tx, actor, briefId, ditugaskanKe);
    case 'store_ops_lolos':
      return qcNotify.notifyLolosQcStoreOps(tx, actor, briefId);
    case 'am_approve':
      return; // BriefSelesai sudah dipancarkan roll-up
  }
}

// ---------------------------------------------------------------------------
// QC massal (C4 → PR-A): SATU mesin untuk tujuh keputusan QC atas banyak aset
// satu Brief. All-or-nothing: setiap baris dinilai dulu di bawah lock (peran,
// status, posisi QC, catatan revisi); satu baris gagal ⇒ nol tersimpan, laporan
// per baris. Semua bersih ⇒ setiap edge dijalankan dengan propagate:false, langkah
// QC dicatat, roll-up dihitung SEKALI, notifikasi SEKALI.
//
// Dua pintu tetap terpisah ([Submitted]→[In Review]→[Approved]) — M16 §6 / LT-30
// menurunkan waktuAmBelumBuka/waktuAmReview dari dua timestamp itu.
// ---------------------------------------------------------------------------

/** Satu baris permintaan QC massal: aset + catatannya. */
export interface QcBarisInput {
  assetId: string;
  catatan?: string;
}

/** Opsi tambahan QC massal. */
export interface QcBatchOpts {
  /** `teruskan_store_ops` saja: PIC Store Ops tertentu (opsional). */
  ditugaskanKe?: string;
}

/** One locked Asset row, as read for the batch verdict + execution. */
interface BatchReviewAssetRow {
  assetId: string;
  sequenceNo: number;
  status: string;
  ownerAm: string;
  division: string;
  assignedPic: string;
  outputLink: string;
  posisi: QcPosisi | null;
}

/**
 * lockBriefAssetsForReviewBatch locks the Brief first (`for update`), then the
 * requested Assets in `sequence_no` order — the one lock order every batch
 * primitive in the system uses.
 */
async function lockBriefAssetsForReviewBatch(
  tx: Queryable,
  briefId: string,
  assetIds: readonly string[],
): Promise<{ briefStatus: string; assets: Map<string, BatchReviewAssetRow> }> {
  const brief = await tx<{ status: string }[]>`select status from briefs where id = ${briefId} for update`;
  if (brief.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  const rows = await tx<{
    id: string; sequence_no: number; status: string; assigned_division: string; assigned_am_id: string | null;
    assigned_pic: string | null; output_link: string | null;
  }[]>`
    select a.id, a.sequence_no, a.status, b.assigned_division, private.brief_owner_am(a.brief_id) as assigned_am_id,
           a.assigned_pic, a.output_link
      from assets a
      join briefs b on b.id = a.brief_id
     where a.brief_id = ${briefId} and a.id = any(${assetIds as string[]})
     order by a.sequence_no asc
     for update of a`;
  const pos = rows.length === 0 ? [] : await tx<{ asset_id: string; posisi: QcPosisi | null }[]>`
    select asset_id, posisi from v_asset_qc_posisi where asset_id = any(${rows.map((r) => r.id)})`;
  const posMap = new Map(pos.map((p) => [p.asset_id, p.posisi]));
  const assets = new Map<string, BatchReviewAssetRow>();
  for (const r of rows) {
    assets.set(r.id, {
      assetId: r.id, sequenceNo: Number(r.sequence_no), status: r.status,
      ownerAm: r.assigned_am_id ?? '', division: r.assigned_division,
      assignedPic: r.assigned_pic ?? '', outputLink: r.output_link ?? '', posisi: posMap.get(r.id) ?? null,
    });
  }
  return { briefStatus: brief[0].status, assets };
}

/**
 * verdictForQc is the pure-read judgment of one batch row: exists in the Brief,
 * the actor may take THIS decision (`canQcAksi` — the same predicate as the
 * single door), the source state is right, the posisi QC allows it, and a
 * return carries its note.
 */
export function verdictForQc(
  actor: Actor, aksi: QcAksi, asset: Pick<BatchReviewAssetRow, 'status' | 'ownerAm' | 'division' | 'posisi'> | undefined,
  isSmo: boolean, catatan: string,
): { ok: true } | { ok: false; reason: string } {
  if (asset === undefined) {
    return { ok: false, reason: MSG_ASSET_NOT_FOUND };
  }
  if (!canQcAksi(actor, aksi, { ownerAm: asset.ownerAm, division: asset.division, isSmo })) {
    return { ok: false, reason: qcAksiForbiddenMessage(aksi) };
  }
  if (asset.status !== QC_AKSI_DEF[aksi].from) {
    return { ok: false, reason: bi.TRANSITION_NOT_ALLOWED };
  }
  const posErr = qcPosisiError(aksi, asset.posisi);
  if (posErr !== null) {
    return { ok: false, reason: posErr };
  }
  if (isQcRevisi(aksi) && (catatan ?? '').trim() === '') {
    return { ok: false, reason: MSG_CATATAN_REVISI_WAJIB };
  }
  return { ok: true };
}

/** Validasi PIC Store Ops pilihan AM: karyawan aktif divisi Store Operation. */
async function validateStoreOpsPic(tx: Queryable, picId: string): Promise<void> {
  const rows = await tx<{ status_aktif: boolean; division: string | null }[]>`
    select e.status_aktif, rm.division
      from employees e
      left join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
     where e.employee_id = ${picId}`;
  if (rows.length === 0 || !rows[0].status_aktif || rows[0].division !== STORE_OPS_DIVISION) {
    throw new ValidationError(MSG_PIC_STORE_OPS_TIDAK_VALID);
  }
}

/**
 * qcAksiBatch — satu keputusan QC atas banyak aset satu Brief, all-or-nothing.
 * Dipakai ketujuh endpoint batch (review/qc-revisi/approve/am-revisi/teruskan/
 * store-ops-lolos/store-ops-revisi).
 */
export async function qcAksiBatch(
  sql: Sql, actor: Actor, briefId: string, aksi: QcAksi, baris: readonly QcBarisInput[], opts: QcBatchOpts = {},
): Promise<AssetExecBatchReport> {
  if (!isQcAksi(aksi)) {
    throw new ValidationError(MSG_AKSI_QC_TIDAK_VALID);
  }
  if (baris.length === 0) {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  const ditugaskanKe = aksi === 'teruskan_store_ops' ? (opts.ditugaskanKe ?? '').trim() : '';
  const def = QC_AKSI_DEF[aksi];
  return withTransaction(sql, async (tx) => {
    if (ditugaskanKe !== '') {
      await validateStoreOpsPic(tx, ditugaskanKe);
    }
    const { briefStatus, assets } = await lockBriefAssetsForReviewBatch(tx, briefId, baris.map((b) => b.assetId));
    const isSmo = await actorIsSmo(tx, actor);

    const rows: AssetExecRowResult[] = baris.map((b, i) => {
      const asset = assets.get(b.assetId);
      const verdict = verdictForQc(actor, aksi, asset, isSmo, b.catatan ?? '');
      return {
        rowNumber: i + 1,
        assetId: b.assetId,
        sequenceNo: asset?.sequenceNo ?? 0,
        applied: verdict.ok,
        fromStatus: asset?.status ?? '',
        toStatus: verdict.ok ? (def.to ?? def.from) : '',
        reason: verdict.ok ? '' : verdict.reason,
      };
    });
    const rejections = rows.filter((r) => !r.applied);
    if (rejections.length > 0) {
      return { applied: 0, rejected: rejections.length, briefId, briefStatus, rows, rejections };
    }

    for (const b of baris) {
      const asset = assets.get(b.assetId) as BatchReviewAssetRow;
      if (def.to === null) {
        // Tanpa transisi: hanya posisi QC yang berpindah (status tetap [In Review]).
        await insertQcLangkah(tx, actor, b.assetId, aksi, b.catatan ?? '', asset.outputLink, ditugaskanKe);
        await executors(tx).audit.insertAudit({
          entityType: 'asset', entityId: b.assetId, actorEmployeeId: actor.employeeId, action: `qc:${aksi}`,
          beforeJson: { posisi: asset.posisi ?? 'am_review' },
          afterJson: { posisi: aksi === 'teruskan_store_ops' ? 'store_ops_qc' : 'am_final', catatan: (b.catatan ?? '').trim() || null,
            ...(ditugaskanKe !== '' ? { ditugaskan_ke: ditugaskanKe } : {}) },
          createdBy: actor.employeeId,
        });
      } else {
        await reviewEdgeTx(tx, actor, b.assetId, def.to, (b.catatan ?? '').trim(), { propagate: false });
      }
    }
    if (def.to !== null) {
      await recomputeBriefRollup(tx, actor, briefId);
    }
    await notifyQcAksi(tx, actor, briefId, aksi, baris.map((b) => assets.get(b.assetId) as BatchReviewAssetRow),
      ditugaskanKe === '' ? [] : [ditugaskanKe]);
    const after = await tx<{ status: string }[]>`select status from briefs where id = ${briefId}`;
    return { applied: rows.length, rejected: 0, briefId, briefStatus: after[0].status, rows, rejections: [] };
  });
}

/** reviewAssetBatch — QC internal LOLOS massal ([Submitted] → [In Review]). SMO / Leader / Director. */
export function reviewAssetBatch(
  sql: Sql, actor: Actor, briefId: string, assetIds: readonly (string | QcBarisInput)[],
): Promise<AssetExecBatchReport> {
  return qcAksiBatch(sql, actor, briefId, 'smo_lolos', toBaris(assetIds));
}

/** approveAssetBatch — Approve massal ([In Review] → [Approved]). AM pemilik / Director SAJA (K-1). */
export function approveAssetBatch(
  sql: Sql, actor: Actor, briefId: string, assetIds: readonly (string | QcBarisInput)[],
): Promise<AssetExecBatchReport> {
  return qcAksiBatch(sql, actor, briefId, 'am_approve', toBaris(assetIds));
}

function toBaris(items: readonly (string | QcBarisInput)[]): QcBarisInput[] {
  return items.map((x) => (typeof x === 'string' ? { assetId: x } : x));
}

// --- Hours Logged (§5 Rule 2) ---

/**
 * logHours sets the Asset's Hours Logged (§5 Rule 2) — a manual, self-reported,
 * NON-punitive effort figure (never folded into KPI scoring). Must be > 0.
 * Allowed for the assigned PIC, the Creative lead, or Director. Audited.
 */
export async function logHours(sql: Sql, actor: Actor, assetId: string, hours: number): Promise<void> {
  if (!(hours > 0)) {
    throw new ValidationError(MSG_INVALID_HOURS);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<{ assigned_division: string; assigned_pic: string | null; hours_logged: string | null }[]>`
      select b.assigned_division, a.assigned_pic, a.hours_logged
        from assets a join briefs b on b.id = a.brief_id
       where a.id = ${assetId} for update`;
    if (rows.length === 0) {
      throw new NotFoundError(MSG_ASSET_NOT_FOUND);
    }
    const r = rows[0];
    if (!canLogHours(actor, r.assigned_division, r.assigned_pic ?? '')) {
      throw new ForbiddenError(MSG_HOURS_FORBIDDEN);
    }
    const before = r.hours_logged === null ? null : Number(r.hours_logged);
    await tx`update assets set hours_logged = ${hours} where id = ${assetId}`;
    await ex.audit.insertAudit({
      entityType: 'asset', entityId: assetId, actorEmployeeId: actor.employeeId, action: 'hours_logged',
      beforeJson: { hours_logged: before }, afterJson: { hours_logged: hours }, createdBy: actor.employeeId,
    });
  });
}

// --- Reads ---

/**
 * getAsset returns one Asset with its derived Revision Count / flag, if the actor
 * may see it (§9.1: OD/Director, Account lead, owning AM, Creative division staff/lead).
 */
export async function getAsset(sql: Queryable, actor: Actor, assetId: string): Promise<Asset> {
  const rows = await sql<AssetRow[]>`${assetSelect(sql)} where a.id = ${assetId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_ASSET_NOT_FOUND);
  }
  if (!canSeeAsset(actor, rows[0].assigned_am_id ?? '', rows[0].assigned_division)) {
    throw new ForbiddenError(MSG_ASSET_FORBIDDEN);
  }
  const asset = rowToAsset(rows[0]);
  asset.revisionCount = await deriveAssetRevisionCount(sql, assetId);
  asset.revisionFlagged = asset.revisionCount >= ASSET_REVISION_FLAG_THRESHOLD;
  return asset;
}

/**
 * listBriefAssets returns all Assets of a Brief (progress: "5 of 12 created",
 * §4 Rule 1), ordered by Sequence #. Same read gate as getAsset.
 */
export async function listBriefAssets(sql: Queryable, actor: Actor, briefId: string): Promise<Asset[]> {
  // O52: same read-path fix as assetSelect — the client join used to erase the
  // row for the Brief's own division.
  const owner = await sql<{ assigned_division: string; assigned_am_id: string | null }[]>`
    select b.assigned_division, private.brief_owner_am(b.id) as assigned_am_id
      from briefs b
     where b.id = ${briefId}`;
  if (owner.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  if (!canSeeAsset(actor, owner[0].assigned_am_id ?? '', owner[0].assigned_division)) {
    throw new ForbiddenError(MSG_ASSET_FORBIDDEN);
  }
  const rows = await sql<AssetRow[]>`${assetSelect(sql)} where a.brief_id = ${briefId} order by a.sequence_no asc`;
  return rows.map(rowToAsset);
}

// ---------------------------------------------------------------------------
// Personal Asset queue (M7 §3 Rule 2 / §9.1 — "own Asset queue").
//
// §3 Rule 2 verbatim: "Each Creative staff member sees a personal queue: all
// Assets assigned to them, across all Briefs/clients, sorted by due date." Until
// now M7 had no cross-Brief read for this — the FE workspace even said so ("M7
// tidak punya endpoint agregat lintas-Brief untuk personal queue") — so a PIC had
// to open each Brief to find their own work. listMyAssets closes that gap.
//
// SELF-SCOPED, so it does NOT reuse assetSelect's `private.brief_owner_am` door:
// the caller only ever sees rows where `assigned_pic = actor.employeeId`, and the
// display needs the client shop name (`clients.toko`) + Brief context. Joining
// `services`/`clients` under RLS would erase the PIC's own rows (the O52 trap —
// neither policy has an execution-division arm). The route therefore runs this on
// the service-role client (RLS bypassed), exactly like recap.getRecapDetail: the
// hard `assigned_pic = ${actor.employeeId}` filter is the scope, so no row the
// caller may not see is ever returned. No new gate is needed — there is no target
// parameter, so a caller can only ever read their OWN queue (empty for non-PICs).
// ---------------------------------------------------------------------------

/** One row of a PIC's personal Asset queue (§3 Rule 2) — the Asset plus the Brief/client context the queue view needs. */
export interface MyAssetQueueItem {
  id: string; // AST-
  briefId: string;
  briefTitle: string;
  serviceId: string; // SVC-
  clientId: string; // CLI-
  clientName: string; // clients.toko (the store name shown to staff)
  assetType: string;
  sequenceNo: number;
  status: string;
  priority: string; // Brief priority (High/Medium/Low, free-text per M6)
  /**
   * Due date EFEKTIF untuk PIC ini: due date khusus PIC (instruksi per PIC)
   * bila ada, kalau tidak Due Date Brief. YYYY-MM-DD or null.
   */
  dueDate: string | null;
  /** Due Date Brief (SLA) — fallback; YYYY-MM-DD or null. */
  briefDueDate: string | null;
  /** Due date khusus PIC dari Leader; null ⇒ ikut Brief. */
  picDueDate: string | null;
  /** Instruksi khusus PIC dari Leader; null ⇒ tidak ada. */
  picInstruksi: string | null;
  slaTargetHours: number | null;
  revisionSlaHours: number | null;
  createdAt: Date;
}

interface MyAssetQueueRow {
  id: string;
  brief_id: string;
  brief_title: string;
  service_id: string;
  client_id: string;
  client_name: string;
  asset_type: string;
  sequence_no: number;
  status: string;
  priority: string;
  brief_due_date: string | null;
  pic_due_date: string | null;
  pic_instruksi: string | null;
  sla_target_hours: string | null;
  revision_sla_target_hours: string | null;
  created_at: Date;
}

/**
 * listMyAssets returns every Asset assigned to `actor`, across all Briefs/clients,
 * sorted by the EFFECTIVE due date (§3 Rule 2): the PIC's own due date from the
 * Leader when one is set, else the Brief's Due Date. No status filter — the PRD says "all
 * Assets assigned to them", so a done ([Approved]) Asset still appears (its status
 * badge tells the PIC it is finished). Due-date NULLs sort last; ties break by
 * creation order then Sequence #.
 *
 * MUST be given the service-role client (see the section header): the query is
 * hard-scoped to the caller's own `assigned_pic`, so service-role is safe and
 * avoids the O52 client-join row erasure that RLS would cause for Creative staff.
 */
export async function listMyAssets(sql: Queryable, actor: Actor): Promise<MyAssetQueueItem[]> {
  const rows = await sql<MyAssetQueueRow[]>`
    select a.id, a.brief_id, b.title as brief_title, sv.id as service_id, sv.client_id,
           c.toko as client_name, a.asset_type, a.sequence_no, a.status, b.priority,
           to_char(b.due_date, 'YYYY-MM-DD') as brief_due_date,
           to_char(i.due_date, 'YYYY-MM-DD') as pic_due_date,
           i.instruksi as pic_instruksi,
           a.sla_target_hours, a.revision_sla_target_hours, a.created_at
      from assets a
      join briefs b on b.id = a.brief_id
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
      left join brief_pic_instruksi i on i.brief_id = a.brief_id and i.pic_employee_id = a.assigned_pic
     where a.assigned_pic = ${actor.employeeId}
     order by (coalesce(i.due_date, b.due_date) is null) asc, coalesce(i.due_date, b.due_date) asc,
              a.created_at asc, a.sequence_no asc`;
  return rows.map((r) => ({
    id: r.id, briefId: r.brief_id, briefTitle: r.brief_title, serviceId: r.service_id,
    clientId: r.client_id, clientName: r.client_name, assetType: r.asset_type, sequenceNo: r.sequence_no,
    status: r.status, priority: r.priority,
    dueDate: r.pic_due_date ?? r.brief_due_date,
    briefDueDate: r.brief_due_date, picDueDate: r.pic_due_date, picInstruksi: r.pic_instruksi,
    slaTargetHours: numOrNull(r.sla_target_hours), revisionSlaHours: numOrNull(r.revision_sla_target_hours),
    createdAt: r.created_at,
  }));
}

// ---------------------------------------------------------------------------
// Approved Assets of one client (B-5 / K-3) — what the Ads picker reads.
//
// The Ads campaign page used to ask an Advertiser to TYPE `AST-202607-0001`
// from memory, and there was no way for them to find it: no list endpoint
// existed, and `canSeeAsset` refused the Ads division outright, so even the
// right id answered 403. Three locks, opened together (the picker is useless
// with any one of them still shut).
//
// SERVICE-ROLE, like listMyAssets — and for the same O52 reason: `assets` and
// `briefs` survive RLS on their own, but the `services`→`clients` join needed to
// scope by client has no execution-division arm and would erase every row for
// exactly the divisions that need this read. The difference from listMyAssets is
// that the scope here is a CALLER-SUPPLIED clientId, not the caller's own id, so
// the permission gate cannot be implicit: `canSeeAsset` is evaluated explicitly
// against the client's owning AM BEFORE any Asset row is read, and a caller who
// fails it gets 403 rather than an empty list (an empty list is indistinguishable
// from "this client has no approved Assets", and that ambiguity is what sends
// people back to the spreadsheet).
// ---------------------------------------------------------------------------

/** One selectable Approved Asset of a client — the picker's row (B-5). */
export interface ClientAssetOption {
  id: string; // AST-
  briefId: string; // the Creative Brief it came out of
  briefTitle: string;
  assetType: string;
  sequenceNo: number;
  outputLink: string;
  approvedAt: Date | null; // from the immutable log, never stored (house rule 4)
}

interface ClientAssetRow {
  id: string;
  brief_id: string;
  brief_title: string;
  asset_type: string;
  sequence_no: number;
  output_link: string | null;
  approved_at: Date | null;
}

/**
 * listApprovedAssetsForClient returns every `[Approved]` Asset belonging to a
 * client, newest approval first, optionally narrowed to ONE source Creative
 * Brief.
 *
 * `sourceBriefId` is how K-3's "the Ads brief points at the Creative brief it
 * came from" reaches this read: the caller passes the Ads Brief's
 * `source_creative_brief_id`, and an empty/absent value falls back to ALL of the
 * client's approved Assets — the fallback is deliberate, because a narrowed
 * picker that silently shows nothing is worse than a wide one.
 *
 * `approvedAt` is derived from the audit log (`transition:…->[Approved]`), not
 * stored — house rule 4. NULL only for a row approved before the log existed.
 *
 * MUST be given the service-role client (see the section header).
 */
export async function listApprovedAssetsForClient(
  sql: Queryable, actor: Actor, clientId: string, sourceBriefId?: string,
): Promise<ClientAssetOption[]> {
  const owner = await sql<{ assigned_am_id: string | null }[]>`
    select assigned_am_id from clients where id = ${clientId}`;
  if (owner.length === 0) {
    throw new NotFoundError(MSG_CLIENT_NOT_FOUND);
  }
  // The Asset's own division is Creative by construction (`lockAssetableBrief`
  // refuses to break down a non-Creative Brief), so that is what the division
  // arm of canSeeAsset is asked about here.
  if (!canSeeAsset(actor, owner[0].assigned_am_id ?? '', CREATIVE_DIVISION)) {
    throw new ForbiddenError(MSG_ASSET_FORBIDDEN);
  }
  const src = (sourceBriefId ?? '').trim();
  const rows = await sql<ClientAssetRow[]>`
    select a.id, a.brief_id, b.title as brief_title, a.asset_type, a.sequence_no, a.output_link,
           (select max(l.created_at) from audit_log l
             where l.entity_type = 'asset' and l.entity_id = a.id
               and l.action like ${'transition:%->' + STATUS_APPROVED}) as approved_at
      from assets a
      join briefs b on b.id = a.brief_id
      join services sv on sv.id = b.service_id
     where sv.client_id = ${clientId}
       and a.status = ${STATUS_APPROVED}
       and (${src}::text = '' or a.brief_id = ${src}::text)
     order by approved_at desc nulls last, a.brief_id asc, a.sequence_no asc`;
  return rows.map((r) => ({
    id: r.id, briefId: r.brief_id, briefTitle: r.brief_title, assetType: r.asset_type,
    sequenceNo: Number(r.sequence_no), outputLink: r.output_link ?? '', approvedAt: r.approved_at,
  }));
}

// --- Helpers ---

interface AssetRow {
  id: string;
  brief_id: string;
  asset_type: string;
  sequence_no: number;
  assigned_pic: string | null;
  output_link: string | null;
  status: string;
  sla_target_hours: string | null;
  revision_sla_target_hours: string | null;
  hours_logged: string | null;
  attributed_gmv: string | null;
  created_by: string;
  created_at: Date;
  assigned_division: string;
  assigned_am_id: string | null;
}

/**
 * assetSelect is the shared Asset read model.
 *
 * O52: the owning AM arrives through `private.brief_owner_am`, not through
 * `join services join clients`. Neither policy has an execution-division arm, so
 * that join returned zero rows for Creative staff/lead and `GET /assets/{id}`
 * answered **404 `[aset tidak ditemukan]`** for the division doing the work.
 * `assets` and `briefs` both survive RLS on their own; only `assigned_am_id`
 * ever needed a door.
 */
function assetSelect(sql: Queryable) {
  return sql`
    select a.id, a.brief_id, a.asset_type, a.sequence_no, a.assigned_pic, a.output_link, a.status,
           a.sla_target_hours, a.revision_sla_target_hours, a.hours_logged, a.attributed_gmv,
           a.created_by, a.created_at, b.assigned_division,
           private.brief_owner_am(a.brief_id) as assigned_am_id
      from assets a
      join briefs b on b.id = a.brief_id`;
}

const numOrNull = (v: string | null): number | null => (v === null ? null : Number(v));

function rowToAsset(r: AssetRow): Asset {
  return {
    id: r.id, briefId: r.brief_id, assetType: r.asset_type, sequenceNo: r.sequence_no,
    assignedPic: r.assigned_pic ?? '', outputLink: r.output_link ?? '', status: r.status,
    slaTargetHours: numOrNull(r.sla_target_hours), revisionSlaHours: numOrNull(r.revision_sla_target_hours),
    hoursLogged: numOrNull(r.hours_logged), attributedGmv: numOrNull(r.attributed_gmv),
    revisionCount: 0, revisionFlagged: false, createdBy: r.created_by, createdAt: r.created_at,
  };
}

/**
 * deriveAssetRevisionCount counts [In Review] → [Revision Requested] transitions (§6 Rule 2).
 * Via `private.task_transisi`: the AM writes that edge, so a direct `audit_log` read
 * under RLS told the PIC "0 revisi" next to a metrics panel saying otherwise.
 */
async function deriveAssetRevisionCount(sql: Queryable, assetId: string): Promise<number> {
  const action = `transition:${STATUS_IN_REVIEW}->${STATUS_REVISION_REQ}`;
  const rows = await sql<{ n: string }[]>`
    select count(*) as n from private.task_transisi('asset', ${[assetId]}) where action = ${action}`;
  return Number(rows[0].n);
}

// ---------------------------------------------------------------------------
// Daily Output (M7 §7) — auto-logged, no double entry.
//
// PRD §7 Rule 1: "Every Asset status transition auto-creates a Daily Output
// record for the PIC — no separate manual sheet, no double entry." Every Asset
// transition ALREADY appends an immutable `transition:[X]->[Y]` audit row (actor
// + timestamp). So Daily Output is NOT a typed-in table and NOT a nightly
// snapshot — it is a PURE DERIVED read-model over that immutable log (house rule
// #4: computed, read-only, always recomputable). Nothing is written here.
//
// Interpretations (mirrors the Go port, logged DECISIONS W2-M7-C2):
//   - Attribution ("for the PIC"): each entry is attributed to the Asset's
//     CURRENT Assigned PIC (§8 Rule 2 confirms — the Output Quantity KPI counts
//     [Approved] Assets per PIC even though the AM drives the approval). A
//     transition on an unassigned Asset belongs to no PIC and surfaces once claimed.
//   - Output Unit Type (§7 Rule 2 / §9.4): the Asset Type (the reliable per-row
//     "what output unit this is" signal); sub-team role granularity stays deferred.
//   - End-of-day lock (§7 Rule 3, "locks at 23:59 local" = WIB, O20): a DERIVED
//     boolean, true once the current WIB date has moved past the entry's WIB day.
//     Past days are immutable BY CONSTRUCTION (append-only log — no edit path).
//   - Output ID (§9.4, "auto-generated per transition"): the audit row's own id.
// ---------------------------------------------------------------------------

/** Milliseconds in one day — WIB has no DST, so +DAY_MS from a WIB midnight lands the next. */
const DAY_MS = 24 * 3600 * 1000;

/** One auto-logged Daily Output record (§9.4), derived from one Asset-transition audit row. */
export interface OutputEntry {
  outputId: number; // audit row id — one auto id per transition (§9.4)
  pic: string; // Asset's current Assigned PIC (§7 Rule 1)
  outputUnitType: string; // = Asset Type (§7 Rule 2 / §9.4)
  assetId: string;
  briefId: string;
  clientId: string;
  transition: string; // destination status, e.g. "[Approved]"
  timestamp: Date; // transition timestamp (absolute, UTC storage)
  dateWib: string; // WIB calendar-day bucket "YYYY-MM-DD" (O20)
  locked: boolean; // §7 Rule 3: the WIB day has ended
}

/** One PIC's auto-logged output for one WIB calendar day (the §7 Flow 2 dashboard view). */
export interface DailyOutputDay {
  pic: string;
  dateWib: string;
  locked: boolean;
  total: number; // all transition outputs that day
  approved: number; // [Approved] outputs — the Output Quantity KPI feed (§8 Rule 2)
  entries: OutputEntry[];
}

/**
 * dailyOutput returns one PIC's auto-logged Daily Output for the WIB calendar day
 * containing `day` (M7 §7). Recomputed entirely from the immutable audit log; it
 * writes nothing. Read gate (§9.1): the PIC themselves, the Creative Team Leader
 * (division-wide), OD, or Director — deliberately narrower than the client-facing
 * Asset read gate (Account / owning AM are NOT Daily-Output viewers). `now` is the
 * clock for the end-of-day lock (injectable for deterministic tests).
 */
export async function dailyOutput(
  sql: Queryable,
  actor: Actor,
  pic: string,
  day: Date = new Date(),
  now: Date = new Date(),
): Promise<DailyOutputDay> {
  const p = (pic ?? '').trim();
  if (p === '') {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  if (!canSeeDailyOutput(actor, p)) {
    throw new ForbiddenError(MSG_DAILY_OUTPUT_FORBIDDEN);
  }

  // Bucket the target day to WIB (O20). The UTC window for WIB day D is
  // [D 00:00 WIB, D+1 00:00 WIB) — so a transition at 01:30 WIB (the previous UTC
  // date) still lands in day D, the 00:00–07:00 WIB edge the bucketing must get right.
  const dayMid = tz.date(day);
  const nextMid = new Date(dayMid.getTime() + DAY_MS);
  const dateWib = tz.dateString(day);
  const locked = dayLocked(dayMid, now);

  // O52 (b): this runs under RLS. `join services` erased every row for the Creative
  // PIC, and `audit_log_select` hides the AM-driven transitions ([Approved] among
  // them), so both answers come through `private.*`.
  const rows = await sql<
    { id: string; action: string; created_at: Date; asset_id: string; brief_id: string; asset_type: string; client_id: string }[]
  >`
    select al.log_id as id, al.action, al.created_at, a.id as asset_id, a.brief_id, a.asset_type,
           private.brief_client_id(a.brief_id) as client_id
      from private.task_transisi('asset',
             array(select x.id::text from assets x where x.assigned_pic = ${p})) al
      join assets a on a.id = al.entity_id
     where al.created_at >= ${dayMid} and al.created_at < ${nextMid}
     order by al.created_at asc, al.log_id asc`;

  const out: DailyOutputDay = { pic: p, dateWib, locked, total: 0, approved: 0, entries: [] };
  for (const r of rows) {
    const to = transitionTo(r.action);
    if (to === null) {
      continue;
    }
    out.entries.push({
      outputId: Number(r.id), pic: p, outputUnitType: r.asset_type,
      assetId: r.asset_id, briefId: r.brief_id, clientId: r.client_id,
      transition: to, timestamp: r.created_at, dateWib, locked,
    });
    out.total++;
    if (to === STATUS_APPROVED) {
      out.approved++;
    }
  }
  return out;
}

/**
 * canSeeDailyOutput is the §9.1 Daily-Output read gate: the PIC themselves, the
 * Creative Team Leader (division-wide), OD, or Director. Narrower than canSeeAsset
 * — Daily Output is a Creative-internal production feed, not client-facing.
 */
export function canSeeDailyOutput(actor: Actor, pic: string): boolean {
  if (permission.canReadAll(actor)) {
    return true; // OD / Director
  }
  if (permission.isSpv(actor, CREATIVE_DIVISION)) {
    return true; // Creative Team Leader
  }
  return actor.employeeId === pic; // own
}

/**
 * dayLocked reports whether the WIB day whose midnight is dayMid has ended
 * relative to now (§7 Rule 3): locked once the current WIB date is past that day.
 * Today's day is still open; future days are not locked.
 */
function dayLocked(dayMid: Date, now: Date): boolean {
  return tz.date(now).getTime() > dayMid.getTime();
}

/** transitionTo extracts the destination state from a "transition:A->B" audit action. */
function transitionTo(action: string): string | null {
  const prefix = 'transition:';
  if (!action.startsWith(prefix)) {
    return null;
  }
  const rest = action.slice(prefix.length);
  const idx = rest.indexOf('->');
  if (idx < 0) {
    return null;
  }
  return rest.slice(idx + 2);
}

// ---------------------------------------------------------------------------
// Hours Logged end-of-day reminder (M7 §5 Rule 2 / M7-OA-2, DECISIONS O29 /
// W3-CAT-1 — the one event the catalog freeze opened for). Hours Logged stays
// optional and non-punitive — this sweep only nudges completion, never blocks or
// scores. Pattern mirrored field-for-field from finance.scanReminders (M5 §6): a
// sweep safe on every dashboard load AND a nightly cron, each candidate re-checked
// and fire-once-guarded inside its own row-locked transaction so concurrent scans
// never double-emit.
//
// "Active" (per the cluster brief): the Asset has an assigned PIC AND its status
// is neither terminal ([Approved]) nor [Blocked] (paused on an external dependency
// — no work happening to log hours against). Every other status counts as active.
//
// "Logged today": Hours Logged (logHours) is a single overwrite-and-audit figure,
// not a per-day table — so "logged today" is read like Daily Output, from the
// immutable log: at least one `hours_logged` audit row inside the target WIB day.
//
// Dedup: assets.hours_reminder_sent_at (migration 0031) stores the last reminder's
// timestamp. A candidate is skipped only while that timestamp's WIB day is still
// today's; once the WIB day moves on, the guard reopens — a PIC who still hasn't
// logged gets reminded again the next day, but never twice within one WIB day.
// ---------------------------------------------------------------------------

/** The synthetic actor id the automated sweep records (never a recipient — notifyActor false). */
const HOURS_REMINDER_SYSTEM_ACTOR = 'SYSTEM';

/** Active for the reminder sweep: not terminal ([Approved]), not paused ([Blocked]). */
function isHoursReminderActiveStatus(status: string): boolean {
  return status !== STATUS_APPROVED && status !== STATUS_BLOCKED;
}

/** What one scanHoursReminders pass fired. */
export interface ScanHoursReminderResult {
  remindersSent: number;
}

/**
 * scanHoursReminders finds every active Asset (assigned PIC, non-terminal,
 * non-blocked) whose PIC has not logged Hours on it for the WIB calendar day
 * containing `now`, and emits HoursLoggedReminder to that PIC — at most once per
 * (Asset, WIB day). Safe on every dashboard load and on a nightly cron. Each
 * candidate is re-checked and fired inside its own row-locked transaction.
 */
export async function scanHoursReminders(sql: Sql, now: Date = new Date()): Promise<ScanHoursReminderResult> {
  const today = tz.date(now);
  const res: ScanHoursReminderResult = { remindersSent: 0 };

  const candidates = await sql<{ id: string }[]>`
    select id from assets
     where assigned_pic is not null and assigned_pic <> ''
       and status not in (${STATUS_APPROVED}, ${STATUS_BLOCKED})`;
  for (const { id } of candidates) {
    if (await fireHoursReminder(sql, id, now, today)) {
      res.remindersSent++;
    }
  }
  return res;
}

/**
 * fireHoursReminder re-checks and fires one Asset's reminder inside a row-locked
 * transaction (finance fireOverdue precedent). It stamps hours_reminder_sent_at
 * with the scan's own `now` (not SQL now()) so the fire-once day comparison stays
 * consistent with the clock the scan was run against (deterministic under tests).
 * Returns true iff a reminder was emitted.
 */
async function fireHoursReminder(sql: Sql, assetId: string, now: Date, today: Date): Promise<boolean> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<{ status: string; assigned_pic: string | null; hours_reminder_sent_at: Date | null }[]>`
      select status, assigned_pic, hours_reminder_sent_at from assets where id = ${assetId} for update`;
    if (rows.length === 0) {
      return false; // raced away (no asset delete path exists, so this is defensive)
    }
    const r = rows[0];
    if (!isHoursReminderActiveStatus(r.status) || !r.assigned_pic) {
      return false; // moved to approved/blocked or unassigned since candidates were listed
    }
    if (r.hours_reminder_sent_at !== null && tz.date(r.hours_reminder_sent_at).getTime() >= today.getTime()) {
      return false; // already reminded for this WIB day (or a later one)
    }
    if (await hoursLoggedOnDay(tx, assetId, today)) {
      return false; // PIC already logged Hours today — nothing to nudge
    }

    await notification.emit(ex.notify, {
      event: notification.EVENTS.HoursLoggedReminder,
      entityType: 'asset', entityId: assetId, actor: HOURS_REMINDER_SYSTEM_ACTOR,
      explicitRecipients: [r.assigned_pic], notifyActor: false,
    });
    await tx`update assets set hours_reminder_sent_at = ${now} where id = ${assetId}`;
    return true;
  });
}

/**
 * hoursLoggedOnDay reports whether the PIC logged Hours (logHours' audit action
 * "hours_logged") on this Asset within the WIB calendar day containing `day` — the
 * same UTC window as dailyOutput (O20): [day 00:00 WIB, day+1 00:00 WIB).
 */
async function hoursLoggedOnDay(tx: Queryable, assetId: string, day: Date): Promise<boolean> {
  const dayMid = tz.date(day);
  const nextMid = new Date(dayMid.getTime() + DAY_MS);
  const rows = await tx<{ n: string }[]>`
    select count(*) as n from audit_log
     where entity_type = 'asset' and entity_id = ${assetId} and action = 'hours_logged'
       and created_at >= ${dayMid} and created_at < ${nextMid}`;
  return Number(rows[0].n) > 0;
}

/** canRunHoursReminderScan: Creative (any level) or Director may trigger the scan on demand. */
export function canRunHoursReminderScan(actor: Actor): boolean {
  if (actor.role.director) {
    return true;
  }
  return permission.inDivision(actor, CREATIVE_DIVISION);
}

/**
 * runHoursReminderScan is the authorised entry point for the scan endpoint: it
 * applies the §9.1 gate (Creative division / Director) then runs the sweep.
 */
export async function runHoursReminderScan(sql: Sql, actor: Actor, now: Date = new Date()): Promise<ScanHoursReminderResult> {
  if (!canRunHoursReminderScan(actor)) {
    throw new ForbiddenError(MSG_HOURS_REMINDER_SCAN_FORBIDDEN);
  }
  return scanHoursReminders(sql, now);
}
