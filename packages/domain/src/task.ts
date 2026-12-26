/**
 * Task Execution domain service (M12). Ported from Go's
 * `internal/module12_task/*`.
 *
 * "Task" is a ROLE, not an entity (DATA_MODEL §1): the Brief itself plays it for
 * single-unit divisions (Ads / BRF-as-task, M12 §5.3b), and M7's Creative Asset
 * (AST-) plugs into this SAME engine as a second task source (the canonical
 * brief_task machine, STATE_MACHINES §7 — an Asset is not a different lifecycle,
 * only a different row it is stored on). M9's Creator Booking becomes a third
 * source when M9 is ported. Storage/shape differences are captured in a
 * `TaskSource`; the lifecycle, gates, block queue and metric math are shared.
 *
 * Module 12 owns the DIVISION-side execution edges of the brief_task machine that
 * M6 deliberately left undriven (W2-M6-C4 deferral):
 *   [To Do]              → [In Progress]   (PIC starts — startTask)
 *   [In Progress]        → [Submitted]     (PIC submits — submitTask)
 *   [Revision Requested] → [In Progress]   (PIC reworks — reworkTask)
 *   [In Progress]        → [Blocked]       (SPV/Lead only — approveBlockRequest)
 *   [Blocked]            → [In Progress]   (SPV/Lead only — resumeTask)
 * The AM-side review edges ([Submitted]→[In Review]→[Approved]/[Revision
 * Requested]) stay in `account` (M6 §7) — this module never drives them.
 *
 * House rules honoured here:
 *   - a status column is ONLY ever written through the transition engine (never a
 *     raw UPDATE); when a Brief FIRST leaves [To Do], its parent Service advances
 *     [Briefed] → [In Execution] in the same transaction via account.onBriefLeavesToDo
 *     (M6 §5 Flow 3);
 *   - PIC and SLA Target are plain audited field writes (a relationship / input,
 *     not a lifecycle status), mirroring the AM-assignment pattern;
 *   - every computed field (turnaround, speed score, revision count) is DERIVED
 *     from the immutable transition log, never stored (house rules 3/4).
 *
 * Reference: archive/backend-go/internal/module12_task/{source,task,assign,block,metrics}.go.
 */

import { bi, division, notification, permission, statemachine, storeops, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import * as qcNotify from './creative-qc-notify';
import { withLeadTeam } from './leadteam';
import { onBriefLeavesToDo } from './account';
import { ADS_DIVISION, validateBriefSubmit } from './ads';
import { ConflictError as BoardConflictError, onBriefReachedTerminal, validateBriefApproval } from './board';

/** Authenticated employee + resolved role. */
export type Actor = permission.Actor;

export const ACCOUNT_DIVISION = 'Account';
export const DIVISION_LIVE_STREAM = 'Live Stream';

// brief_task status labels (STATE_MACHINES §7).
export const STATUS_TODO = '[To Do]';
export const STATUS_IN_PROGRESS = '[In Progress]';
export const STATUS_SUBMITTED = '[Submitted]';
export const STATUS_IN_REVIEW = '[In Review]';
export const STATUS_APPROVED = '[Approved]';
export const STATUS_REVISION_REQ = '[Revision Requested]';
export const STATUS_BLOCKED = '[Blocked]';
export const STATUS_VENDOR_DISPATCHED = '[Dispatched to Vendor]';

const MACHINE_BRIEF_TASK = 'brief_task';

/** §2 Rule 15 Quality-review auto-flag threshold (working default, O8). */
const REVISION_FLAG_THRESHOLD = 3;

// --- Verbatim BI messages (M12). Each mirrors a Go sentinel 1:1. ---

export const MSG_TASK_NOT_FOUND = '[task tidak ditemukan]';
export const MSG_TASK_VIEW_FORBIDDEN = '[anda tidak memiliki akses ke task ini]';
export const MSG_EXEC_FORBIDDEN = '[anda tidak memiliki akses untuk mengerjakan task ini]';
export const MSG_ASSIGN_FORBIDDEN =
  '[anda tidak memiliki akses untuk menugaskan PIC atau menetapkan SLA task ini]';
export const MSG_NOT_A_TASK = '[brief ini bukan task yang dieksekusi, di-dispatch ke vendor]';
export const MSG_INVALID_PIC = '[PIC tidak valid: harus staff divisi tujuan yang aktif]';
export const MSG_INVALID_SLA = '[target SLA harus lebih dari 0 jam]';
export const MSG_BLOCK_REQUEST_FORBIDDEN = '[anda tidak memiliki akses untuk mengajukan permintaan block task ini]';
export const MSG_BLOCK_DECIDE_FORBIDDEN = '[anda tidak memiliki akses untuk memutuskan permintaan block]';
export const MSG_BLOCK_REASON_REQUIRED = '[alasan permintaan block wajib diisi]';
export const MSG_BLOCK_REQUEST_NOT_FOUND = '[permintaan block tidak ditemukan]';
export const MSG_BLOCK_REQUEST_CLOSED = '[permintaan block sudah diproses]';
/** An Asset cannot be submitted without an output link (M7 §4 Rule 3, verbatim PRD). */
export const MSG_OUTPUT_LINK_REQUIRED = '[link output wajib diisi sebelum submit]';
/** M16 §2 Rule 11 / LT-26 — a Brief may not enter [Submitted] before its stage pipeline reaches a terminal state. */
export const MSG_STAGE_NOT_COMPLETE = '[tahapan produksi brief ini belum mencapai tahap akhir]';
/**
 * BRIEF-KEMBALI-SIKLUS (2026-09-30, butir 2): Brief yang dikembalikan ke AM
 * berstatus HOLD — pekerjaannya ada di tangan AM sampai dikirim ulang.
 */
export const MSG_BRIEF_DITAHAN = '[brief sedang dikembalikan ke AM (Hold) — tunggu AM mengirim ulang brief]';

// ---------------------------------------------------------------------------
// Task sources (§ source.go). One registered canonical-Task row type each; only
// storage/shape differs, the lifecycle + gates + metrics are shared.
// ---------------------------------------------------------------------------

/** A registered canonical-Task row type (Brief-as-task or Creative Asset). */
export interface TaskSource {
  entityType: 'brief' | 'asset';
  table: 'briefs' | 'assets';
  /**
   * The output-link column written atomically when the row enters [Submitted]
   * (Asset output link, M7 §4 Rule 3; Brief-as-task link hasil, 2026-12-16).
   */
  submitLinkCol?: string;
  /**
   * Whether the link is MANDATORY for a row of the given division. Absent ⇒
   * always mandatory (Asset). Present ⇒ an empty link is accepted (and the
   * stored link is left untouched) unless this returns true.
   */
  submitLinkRequired?: (division: string) => boolean;
  /** Block-request queue backing this source. */
  blockTable: string;
  blockFkCol: string;
  blockIdPrefix: string;
}

/**
 * Divisions whose Brief-as-task MUST carry a "Link hasil pengerjaan" before
 * [In Progress] → [Submitted] (keputusan 2026-12-16-link-hasil-brief-task —
 * Meryntan, Lead AI Optimizer, 15 Des 2026; diperluas oleh Yohan 16 Des 2026
 * 19:33 WIB: WAJIB untuk SEMUA divisi eksekusi). "Divisi eksekusi" = divisi
 * registry M16 yang boleh menerima Brief (`division.briefAssignableNames()`,
 * sama dengan `account.BRIEF_ASSIGNABLE_DIVISIONS`), jadi divisi baru yang
 * briefAssignable otomatis ikut wajib. Brief dengan label divisi di luar
 * registry (data lama) tetap opsional.
 */
export const BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS: readonly string[] = division.briefAssignableNames();

/** briefOutputLinkRequired — is a link mandatory when submitting a Brief of this division? */
export function briefOutputLinkRequired(division: string): boolean {
  return BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS.includes(division);
}

/**
 * The Brief-as-task source (Ads / single-unit). Parent = Service. Submit takes
 * an optional output link (`briefs.output_link`), mandatory for every execution
 * division (BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS).
 */
export const SOURCE_BRIEF: TaskSource = {
  entityType: 'brief', table: 'briefs', submitLinkCol: 'output_link', submitLinkRequired: briefOutputLinkRequired,
  blockTable: 'brief_block_requests', blockFkCol: 'brief_id', blockIdPrefix: 'BBR',
};
/** The Creative Asset source (M7). Parent = Brief (roll-up, M7 §2); submit requires an output link. */
export const SOURCE_ASSET: TaskSource = {
  entityType: 'asset', table: 'assets', submitLinkCol: 'output_link',
  blockTable: 'asset_block_requests', blockFkCol: 'asset_id', blockIdPrefix: 'ABR',
};

// --- Errors (task-scoped; mapped in apps/api http.ts). ---

/** Bad/missing input (→ 400): invalid PIC, non-positive SLA, missing block reason. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TaskValidationError';
  }
}
/** The actor's role may not perform the requested read/action (→ 403). */
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TaskForbiddenError';
  }
}
/** The referenced task / block request does not exist (→ 404). */
export class NotFoundError extends Error {
  constructor(message = MSG_TASK_NOT_FOUND) {
    super(message);
    this.name = 'TaskNotFoundError';
  }
}
/** A lifecycle conflict (→ 409): off-machine brief, closed block request, blocked edge. */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TaskConflictError';
  }
}

// ---------------------------------------------------------------------------
// Authorization predicates.
// ---------------------------------------------------------------------------

interface TaskRow {
  entityId: string;
  serviceId: string;
  parentBriefId: string; // "" for a Brief-as-task; the parent Brief for an Asset
  division: string;
  assignedPic: string;
  status: string;
  ownerAm: string;
}

/**
 * canExecute is the §2 Rule 1 execution gate: Director always; otherwise the
 * actor must belong to the Brief's target division (staff or lead). Where a PIC
 * is assigned, only that PIC or the division lead may drive it; an unassigned
 * Task may be driven by any staff/lead of the division (claim model). The AM and
 * other divisions are denied — the AM's authority is the review edges (M6 §7).
 */
export function canExecute(actor: Actor, r: { division: string; assignedPic: string }): boolean {
  if (actor.role.director) {
    return true;
  }
  if (
    !permission.inDivision(actor, r.division) ||
    (!permission.hasDivisionLevel(actor))
  ) {
    return false;
  }
  if (r.assignedPic !== '') {
    // SPV se-divisi; Lead (tim, 2026-12-15) bila PIC-nya anggota timnya.
    return actor.employeeId === r.assignedPic || actor.role.level === permission.LevelSpv
      || permission.isTeamLeadOf(actor, r.assignedPic);
  }
  return true;
}

/** canManageTask is the §5.3 write gate: the target division's Lead/SPV, or Director. */
export function canManageTask(actor: Actor, division: string): boolean {
  return permission.isSpv(actor, division);
}

/**
 * canAssignPic: siapa yang boleh menetapkan/mengganti PIC Task. = `canManageTask`
 * (lead/SPV divisi tujuan, Director) PLUS Head of Account (lead/SPV Account)
 * untuk Brief divisi **Ads** — permintaan Tim OD 2026-11-24, keputusan
 * `docs/decisions/2026-11-27-pic-ads-head-of-account.md`. Sengaja HANYA PIC:
 * SLA dan keputusan block tetap milik lead divisi (`canManageTask`).
 */
export function canAssignPic(actor: Actor, division: string): boolean {
  return canManageTask(actor, division) || (division === ADS_DIVISION && permission.isSpv(actor, ACCOUNT_DIVISION));
}

/**
 * klaimPicBilaKosong — model KLAIM (W2-M12-C1 butir 4): sebelum ber-PIC, staff
 * divisi tujuan boleh mengambil Brief sendiri (Mulai Kerjakan / Terima). Dulu
 * pengambilan itu TIDAK mencatat siapa pengambilnya, jadi `assigned_pic` tetap
 * NULL dan PIC tampil "—" di mana-mana (bug laporan Tim OD 2026-11-24). Helper
 * ini mengisi `assigned_pic` = pengambil, hanya bila (1) Brief belum ber-PIC dan
 * (2) aktor STAFF divisi tujuan Brief itu (cermin `validatePicForDivision`: PIC
 * = staff divisi tujuan). Lead/Director yang menekan Mulai tidak menjadi PIC —
 * mereka menetapkan PIC lewat Kelola Task. Diaudit `pic_assigned` (via
 * `ambil_sendiri`), sama dengan jalur `assign`. Wajib dipanggil di dalam
 * transaksi pemanggil.
 */
export async function klaimPicBilaKosong(tx: Queryable, actor: Actor, briefId: string): Promise<boolean> {
  const rows = await tx<{ assigned_division: string }[]>`
    select assigned_division from briefs where id = ${briefId} for update`;
  const r = rows[0];
  if (
    !r || actor.employeeId === '' ||
    !permission.inDivision(actor, r.assigned_division) || !permission.isStaffOrTeamLead(actor)
  ) {
    return false;
  }
  return isiPicBriefBilaKosong(tx, briefId, actor.employeeId, actor, 'ambil_sendiri');
}

/**
 * isiPicBriefBilaKosong mengisi `briefs.assigned_pic` = `picId` HANYA bila Brief
 * belum ber-PIC — PIC yang sudah terisi tidak pernah ditimpa (penggantian tetap
 * lewat Kelola Task / `assignPic`). Diaudit `pic_assigned` dengan `via` sebagai
 * jejak jalurnya (`ambil_sendiri`, `coordinator_booking`). Pemanggil wajib sudah
 * memvalidasi `picId` (staff aktif divisi tujuan) dan memanggilnya di dalam
 * transaksinya sendiri. Dipakai `klaimPicBilaKosong` dan jalur Coordinator
 * booking KOL (`kol.createBooking` / `kol.assignCoordinator`, keputusan
 * 2026-12-15 pic-brief-kol-dari-coordinator).
 */
export async function isiPicBriefBilaKosong(
  tx: Queryable, briefId: string, picId: string, actor: Actor, via: string,
): Promise<boolean> {
  const pic = (picId ?? '').trim();
  if (pic === '') {
    return false;
  }
  const rows = await tx<{ assigned_pic: string | null }[]>`
    select assigned_pic from briefs where id = ${briefId} for update`;
  const r = rows[0];
  if (!r || (r.assigned_pic ?? '') !== '') {
    return false;
  }
  await tx`update briefs set assigned_pic = ${pic} where id = ${briefId}`;
  await executors(tx).audit.insertAudit({
    entityType: SOURCE_BRIEF.entityType, entityId: briefId, actorEmployeeId: actor.employeeId, action: 'pic_assigned',
    beforeJson: { assigned_pic: null },
    afterJson: { assigned_pic: pic, assigned_by: actor.employeeId, via },
    createdBy: actor.employeeId,
  });
  return true;
}

/** canRequestBlock (§5.3a): the target division's staff/lead, the owning AM, or Director. */
export function canRequestBlock(actor: Actor, r: { division: string; ownerAm: string }): boolean {
  if (actor.role.director) {
    return true;
  }
  if (actor.employeeId === r.ownerAm) {
    return true;
  }
  return (
    permission.inDivision(actor, r.division) &&
    (permission.hasDivisionLevel(actor))
  );
}

/** canViewTask is the §6/§9.1 read predicate (mirrors account.canSeeBrief). */
export function canViewTask(actor: Actor, ownerAm: string, division: string): boolean {
  if (permission.canReadAll(actor)) {
    return true; // OD / Director
  }
  if (permission.canReadDivision(actor, ACCOUNT_DIVISION)) {
    return true; // Account lead (division-wide)
  }
  if (actor.employeeId === ownerAm) {
    return true; // owning AM
  }
  return (
    permission.inDivision(actor, division) &&
    (permission.hasDivisionLevel(actor))
  );
}

// ---------------------------------------------------------------------------
// Row locking.
// ---------------------------------------------------------------------------

/**
 * lockTask row-locks a Task row of the given source and returns the fields the
 * gates need. For a Brief-as-task parentBriefId is "" and serviceId is the
 * Brief's own Service; for an Asset parentBriefId is the owning Brief (roll-up
 * target), division/ownerAM are inherited from that Brief, and status is the
 * Asset's own. A missing row is NotFoundError.
 */
async function lockTask(tx: Queryable, src: TaskSource, id: string): Promise<TaskRow> {
  if (src.table === 'assets') {
    const rows = await tx<
      { service_id: string; brief_id: string; assigned_division: string; assigned_pic: string | null; status: string; assigned_am_id: string | null }[]
    >`
      select b.service_id, a.brief_id, b.assigned_division, a.assigned_pic, a.status, c.assigned_am_id
        from assets a
        join briefs b on b.id = a.brief_id
        join services sv on sv.id = b.service_id
        join clients c on c.id = sv.client_id
       where a.id = ${id} for update`;
    if (rows.length === 0) {
      throw new NotFoundError();
    }
    const r = rows[0];
    return {
      entityId: id, serviceId: r.service_id, parentBriefId: r.brief_id, division: r.assigned_division,
      assignedPic: r.assigned_pic ?? '', status: r.status, ownerAm: r.assigned_am_id ?? '',
    };
  }
  const rows = await tx<
    { service_id: string; assigned_division: string; assigned_pic: string | null; status: string; assigned_am_id: string | null }[]
  >`
    select b.service_id, b.assigned_division, b.assigned_pic, b.status, c.assigned_am_id
      from briefs b
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
     where b.id = ${id} for update`;
  if (rows.length === 0) {
    throw new NotFoundError();
  }
  const r = rows[0];
  return {
    entityId: id, serviceId: r.service_id, parentBriefId: '', division: r.assigned_division,
    assignedPic: r.assigned_pic ?? '', status: r.status, ownerAm: r.assigned_am_id ?? '',
  };
}

/**
 * transitionError maps a rejected engine transition to the task error taxonomy:
 * a role gate → ForbiddenError (403), any other rejection → ConflictError (409).
 */
function transitionError(res: statemachine.TransitionResult & { ok: false }): Error {
  return res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
}

// ---------------------------------------------------------------------------
// Execution edges (§3) — startTask / submitTask / reworkTask.
// ---------------------------------------------------------------------------

/**
 * startTask drives a Brief-as-task [To Do] → [In Progress] (§3 step 2, the moment
 * the Turnaround clock starts, §2 Rule 4). This is the only edge that makes a
 * Brief leave [To Do], so the parent Service advances [Briefed] → [In Execution]
 * (M6 §5 Flow 3) atomically here.
 */
export function startTask(sql: Sql, actor: Actor, briefId: string): Promise<statemachine.TransitionResult> {
  return driveExecEdge(sql, actor, SOURCE_BRIEF, briefId, STATUS_TODO, STATUS_IN_PROGRESS, '');
}

/**
 * submitTask drives a Brief-as-task [In Progress] → [Submitted] (§3 step 3).
 * `outputLink` = "Link hasil pengerjaan", written atomically with the move;
 * mandatory for BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS (else
 * `[link output wajib diisi sebelum submit]`), optional only for legacy
 * division labels outside the registry. A resubmit after rework may replace it (not frozen before [Approved]).
 */
export function submitTask(sql: Sql, actor: Actor, briefId: string, outputLink = ''): Promise<statemachine.TransitionResult> {
  return driveExecEdge(sql, actor, SOURCE_BRIEF, briefId, STATUS_IN_PROGRESS, STATUS_SUBMITTED, outputLink);
}

/**
 * reworkTask drives a Brief-as-task [Revision Requested] → [In Progress] (§3 step
 * 5). The cumulative Turnaround timer keeps running (Rule 5 — revision rounds
 * never reset it); the Service is already [In Execution], so no hook fires.
 */
export function reworkTask(sql: Sql, actor: Actor, briefId: string): Promise<statemachine.TransitionResult> {
  return driveExecEdge(sql, actor, SOURCE_BRIEF, briefId, STATUS_REVISION_REQ, STATUS_IN_PROGRESS, '');
}

/** startAsset drives a Creative Asset [To Do] → [In Progress] (M7 §4 Flow 1). */
export function startAsset(sql: Sql, actor: Actor, assetId: string): Promise<statemachine.TransitionResult> {
  return driveExecEdge(sql, actor, SOURCE_ASSET, assetId, STATUS_TODO, STATUS_IN_PROGRESS, '');
}

/**
 * submitAsset drives a Creative Asset [In Progress] → [Submitted] (M7 §4 Flow 2).
 * Submission requires an output link (§4 Rule 3) — written atomically with the move.
 */
export function submitAsset(sql: Sql, actor: Actor, assetId: string, outputLink: string): Promise<statemachine.TransitionResult> {
  return driveExecEdge(sql, actor, SOURCE_ASSET, assetId, STATUS_IN_PROGRESS, STATUS_SUBMITTED, outputLink);
}

/** reworkAsset drives a Creative Asset [Revision Requested] → [In Progress] (M7 §6 Flow 2). */
export function reworkAsset(sql: Sql, actor: Actor, assetId: string): Promise<statemachine.TransitionResult> {
  return driveExecEdge(sql, actor, SOURCE_ASSET, assetId, STATUS_REVISION_REQ, STATUS_IN_PROGRESS, '');
}

/**
 * execEdgeTx is the shared, gated engine driver for the division-side edges of
 * any source — the transaction BODY, so a caller already holding a transaction
 * (C2's batch primitives) can drive many edges inside ONE transaction instead of
 * one-transaction-per-edge. requireFrom pins the expected current state so Start
 * and Rework stay distinct even though both target [In Progress]; a wrong source
 * state is rejected (nothing changes). submitLink is persisted when a link-carrying
 * source enters [Submitted] (Asset §4 Rule 3; Brief-as-task 2026-12-16). After the move, effects
 * propagate atomically: a Brief-as-task leaving [To Do] advances its Service; an
 * Asset transition recomputes its parent Brief's roll-up (which itself advances
 * the Service) — UNLESS `opts.propagate` is explicitly `false` (a batch caller
 * that recomputes the roll-up ONCE after its whole loop, not per row). (The M8
 * Ads pre-[Submitted] submit guard is deferred until M8 is ported — nil-safe.)
 */
async function execEdgeTx(
  tx: Queryable,
  actor0: Actor,
  src: TaskSource,
  id: string,
  requireFrom: string,
  to: string,
  submitLink: string,
  opts?: { propagate?: boolean },
): Promise<statemachine.TransitionResult> {
  // Lead (tim, 2026-12-15): `canExecute` butuh tim termuat untuk lengan PIC anggota tim.
  const actor = await withLeadTeam(tx, actor0);
  const ex = executors(tx);
  const r = await lockTask(tx, src, id);
  if (r.status === STATUS_VENDOR_DISPATCHED) {
    throw new ConflictError(MSG_NOT_A_TASK);
  }
  if (!canExecute(actor, r)) {
    throw new ForbiddenError(MSG_EXEC_FORBIDDEN);
  }
  if (r.status !== requireFrom) {
    throw new ConflictError(bi.TRANSITION_NOT_ALLOWED); // pin the source state
  }
  // BRIEF-KEMBALI-SIKLUS: Brief yang sedang dikembalikan ke AM (HOLD) tidak
  // boleh digerakkan divisi. Hanya Brief-as-task — Aset punya jalurnya sendiri
  // dan batch-nya tidak boleh gagal setengah karena satu induk ditahan.
  if (src.table === 'briefs') {
    const st = await tx<{ s: string | null }[]>`select private.brief_intake_state(${id}) as s`;
    if (st[0]?.s === 'dikembalikan') {
      throw new ConflictError(MSG_BRIEF_DITAHAN);
    }
  }
  // §4 Rule 3 (M8): an Ads Brief-as-task cannot submit until its Ad Campaign is
  // complete (≥1 linked Creative Asset). No-op for non-Ads divisions and Assets.
  if (to === STATUS_SUBMITTED && src.table === 'briefs') {
    await validateBriefSubmit(tx, id, r.division);
    await validateStageComplete(tx, id); // M16 §2 Rule 11 (LT-26) — one-way guard, see comment on the function
  }
  // Link gate: a link-carrying source persists its output link in the same
  // transaction as the move into [Submitted]. Mandatory for Asset (§4 Rule 3)
  // and for Brief-as-task of BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS; for any
  // other Brief an empty link is accepted and the stored one is left as is.
  if (to === STATUS_SUBMITTED && src.submitLinkCol) {
    const link = (submitLink ?? '').trim();
    const required = src.submitLinkRequired ? src.submitLinkRequired(r.division) : true;
    if (link === '') {
      if (required) {
        throw new ValidationError(MSG_OUTPUT_LINK_REQUIRED);
      }
    } else {
      await tx`update ${tx(src.table)} set ${tx(src.submitLinkCol)} = ${link} where id = ${id}`;
    }
  }
  const res = await statemachine.transition(ex.sm, {
    machine: MACHINE_BRIEF_TASK, entityType: src.entityType, table: src.table, entityId: id, to, actor,
  });
  if (!res.ok) {
    throw transitionError(res);
  }
  // Ambil sendiri Brief tanpa PIC → pengambil tercatat sebagai PIC.
  if (src.table === 'briefs' && requireFrom === STATUS_TODO && to === STATUS_IN_PROGRESS) {
    await klaimPicBilaKosong(tx, actor, id);
  }
  if (opts?.propagate ?? true) {
    await propagate(tx, actor, src, r);
    // PR-A: aset Creative disubmit → antrean QC SMO (pintu tunggal; batch
    // memancarkan sekali di execAssetBatch).
    if (to === STATUS_SUBMITTED && src.table === 'assets' && r.division === 'Creative') {
      await qcNotify.notifyMasukQcSmo(tx, actor, r.parentBriefId);
    }
  }
  return res;
}

/** driveExecEdge opens its own transaction around execEdgeTx — every existing single-edge caller (startAsset/submitAsset/reworkAsset/…) is unchanged. */
async function driveExecEdge(
  sql: Sql,
  actor: Actor,
  src: TaskSource,
  id: string,
  requireFrom: string,
  to: string,
  submitLink: string,
): Promise<statemachine.TransitionResult> {
  return withTransaction(sql, (tx) => execEdgeTx(tx, actor, src, id, requireFrom, to, submitLink));
}

/**
 * validateStageComplete is the M16 §2 Rule 11 (LT-26) guard: a Brief may not
 * enter [Submitted] before its `production_stage` reaches the stage pipeline's
 * TERMINAL state (`sm_terminal_states`, keyed by the pipeline's `machine_name`).
 * Enforced ONE-WAY here — the stage machine (`stage.ts`) never drives this
 * `status` column itself (aturan rumah #2); this is the single place the two
 * machines' progress is compared. A Brief with no pipeline at all
 * (`stage_pipeline_code` null — Rule 12, e.g. Store Operation) is unrestricted:
 * there is nothing to finish. Queries `stage_pipeline`/`sm_terminal_states`
 * directly rather than importing `stage.ts`, to keep this module's only
 * dependency on M16 a plain read (no cross-module coupling for one guard).
 */
async function validateStageComplete(tx: Queryable, briefId: string): Promise<void> {
  const rows = await tx<{ stage_pipeline_code: string | null; production_stage: string | null; machine_name: string | null }[]>`
    select b.stage_pipeline_code, b.production_stage, sp.machine_name
      from briefs b
      left join stage_pipeline sp on sp.code = b.stage_pipeline_code
     where b.id = ${briefId}`;
  if (rows.length === 0) {
    return; // not-found is handled by the caller's own lockTask read
  }
  const r = rows[0];
  if (r.stage_pipeline_code === null || r.machine_name === null) {
    return; // Rule 12 — divisi tanpa pipeline, nol tahapan untuk diselesaikan
  }
  const terminal = await tx<{ n: string }[]>`
    select count(*) as n from sm_terminal_states where machine = ${r.machine_name} and state = ${r.production_stage}`;
  if (Number(terminal[0].n) === 0) {
    throw new ConflictError(MSG_STAGE_NOT_COMPLETE);
  }
}

/**
 * propagate fires the parent-side effect of a Task transition, in the same
 * transaction. A Brief-as-task advances its Service on leaving [To Do]; an Asset
 * recomputes its parent Brief's roll-up (which subsumes the Service advance).
 */
async function propagate(tx: Queryable, actor: Actor, src: TaskSource, r: TaskRow): Promise<void> {
  if (src.table === 'assets') {
    await recomputeBriefRollup(tx, actor, r.parentBriefId);
    return;
  }
  if (r.status === STATUS_TODO) {
    await onBriefLeavesToDo(tx, actor, r.serviceId); // §5 Flow 3 (idempotent)
  }
}

// ---------------------------------------------------------------------------
// Batch execution (C2, Revisi Sales/Creative/Performa) — submit/start many
// Assets of one Brief in a single screen instead of one submit-link prompt
// per Asset. Creative-only surface (C3), but written division-generic like
// the rest of this file — nothing here assumes `division === 'Creative'`.
// ---------------------------------------------------------------------------

/**
 * The same BI strings as `creative.MSG_ASSET_NOT_FOUND` / `MSG_BRIEF_NOT_FOUND`
 * — NOT imported from `creative.ts`, because `creative.ts` imports
 * `recomputeBriefRollup` FROM this file; importing back would be a cycle. Kept
 * byte-identical to their creative.ts originals (creative.test.ts / task.test.ts
 * each assert against their own exported constant, so a hand-edit that lets
 * the two drift apart fails a test, not silently).
 */
const MSG_BATCH_ASSET_NOT_FOUND = '[aset tidak ditemukan]';
const MSG_BATCH_BRIEF_NOT_FOUND = '[brief tidak ditemukan]';

/** One requested line for `submitAssetBatch` — an Asset id + its output link. */
export interface AssetExecLine {
  assetId: string;
  outputLink?: string;
}

/** The verdict for one row of a batch, applied or not. */
export interface AssetExecRowResult {
  rowNumber: number;
  assetId: string;
  sequenceNo: number;
  applied: boolean;
  fromStatus: string;
  toStatus: string;
  reason: string;
}

/** The full report of one `submitAssetBatch`/`startAssetBatch` call. */
export interface AssetExecBatchReport {
  applied: number;
  rejected: number;
  briefId: string;
  briefStatus: string;
  rows: AssetExecRowResult[];
  rejections: AssetExecRowResult[];
}

/** One locked Asset row, as read for batch verdict + execution. */
interface BatchAssetRow {
  assetId: string;
  sequenceNo: number;
  status: string;
  assignedPic: string;
  division: string;
}

/**
 * lockBriefAssetsForBatch locks the Brief first (`for update`, same first-lock
 * as `creative.lockAssetableBrief` — a fan-out and a bulk-submit on the same
 * Brief now serialize instead of interleaving), then locks exactly the
 * requested Assets that belong to it, in `sequence_no` order — every batch
 * primitive in the system takes its locks in this same order.
 */
async function lockBriefAssetsForBatch(
  tx: Queryable,
  briefId: string,
  assetIds: readonly string[],
): Promise<{ briefStatus: string; assets: Map<string, BatchAssetRow> }> {
  const brief = await tx<{ status: string }[]>`select status from briefs where id = ${briefId} for update`;
  if (brief.length === 0) {
    throw new NotFoundError(MSG_BATCH_BRIEF_NOT_FOUND);
  }
  const rows = await tx<
    { id: string; sequence_no: number; status: string; assigned_pic: string | null; assigned_division: string }[]
  >`
    select a.id, a.sequence_no, a.status, a.assigned_pic, b.assigned_division
      from assets a
      join briefs b on b.id = a.brief_id
     where a.brief_id = ${briefId} and a.id = any(${assetIds})
     order by a.sequence_no asc
     for update`;
  const assets = new Map<string, BatchAssetRow>();
  for (const r of rows) {
    assets.set(r.id, {
      assetId: r.id, sequenceNo: Number(r.sequence_no), status: r.status,
      assignedPic: r.assigned_pic ?? '', division: r.assigned_division,
    });
  }
  return { briefStatus: brief[0].status, assets };
}

/**
 * verdictFor is the pure-read judgment shared by both batch doors: does this
 * asset (belonging to the given Brief) actually exist, may this actor drive
 * it, is it in the expected source state, and — submit only — does it carry
 * a non-blank output link? All four are readable from the already-locked
 * row + line, never a write.
 */
function verdictFor(
  actor: Actor,
  asset: BatchAssetRow | undefined,
  requireFrom: string,
  to: string,
  outputLink: string | undefined,
): { ok: true } | { ok: false; reason: string } {
  if (asset === undefined) {
    return { ok: false, reason: MSG_BATCH_ASSET_NOT_FOUND };
  }
  if (!canExecute(actor, asset)) {
    return { ok: false, reason: MSG_EXEC_FORBIDDEN };
  }
  if (asset.status !== requireFrom) {
    return { ok: false, reason: bi.TRANSITION_NOT_ALLOWED };
  }
  if (to === STATUS_SUBMITTED && (outputLink ?? '').trim() === '') {
    return { ok: false, reason: MSG_OUTPUT_LINK_REQUIRED };
  }
  return { ok: true };
}

/**
 * execAssetBatch is the shared three-phase engine for `submitAssetBatch` /
 * `startAssetBatch`: (1) judge every row under the lock — pure reads only;
 * (2) any rejection → return the report AS-IS, nothing written (an import
 * door commits row-by-row because a rejection there is a business outcome
 * only discoverable by trying to write; here every rejection reason is
 * knowable in advance, so a half-submitted Brief is a worse failure mode
 * than "fix row 7 and resubmit"); (3) all clean → drive every edge with
 * `propagate:false` and recompute the Brief roll-up exactly ONCE at the end,
 * not once per row.
 */
async function execAssetBatch(
  sql: Sql,
  actor: Actor,
  briefId: string,
  requireFrom: string,
  to: string,
  lines: readonly { assetId: string; outputLink?: string }[],
): Promise<AssetExecBatchReport> {
  if (lines.length === 0) {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  return withTransaction(sql, async (tx) => {
    const { briefStatus, assets } = await lockBriefAssetsForBatch(tx, briefId, lines.map((l) => l.assetId));

    const rows: AssetExecRowResult[] = lines.map((line, i) => {
      const asset = assets.get(line.assetId);
      const verdict = verdictFor(actor, asset, requireFrom, to, line.outputLink);
      return {
        rowNumber: i + 1,
        assetId: line.assetId,
        sequenceNo: asset?.sequenceNo ?? 0,
        applied: verdict.ok,
        fromStatus: asset?.status ?? '',
        toStatus: verdict.ok ? to : '',
        reason: verdict.ok ? '' : verdict.reason,
      };
    });
    const rejections = rows.filter((r) => !r.applied);
    if (rejections.length > 0) {
      return { applied: 0, rejected: rejections.length, briefId, briefStatus, rows, rejections };
    }

    for (const line of lines) {
      await execEdgeTx(tx, actor, SOURCE_ASSET, line.assetId, requireFrom, to, line.outputLink ?? '', { propagate: false });
    }
    await recomputeBriefRollup(tx, actor, briefId);
    if (to === STATUS_SUBMITTED) {
      const div = await tx<{ d: string }[]>`select assigned_division as d from briefs where id = ${briefId}`;
      if (div[0]?.d === 'Creative') {
        await qcNotify.notifyMasukQcSmo(tx, actor, briefId); // PR-A: satu emisi per batch
      }
    }
    const after = await tx<{ status: string }[]>`select status from briefs where id = ${briefId}`;
    return { applied: rows.length, rejected: 0, briefId, briefStatus: after[0].status, rows, rejections: [] };
  });
}

/**
 * submitAssetBatch drives many `[In Progress]` Assets of one Brief to
 * `[Submitted]` in one screen (C3 "Submit Output Massal") instead of one
 * `window.prompt` per Asset. Never creates an Asset — `createAssetBatch`
 * remains the only door that allocates a Sequence # / spends `quantity_target`;
 * this only moves Assets that already exist.
 */
export function submitAssetBatch(
  sql: Sql, actor: Actor, briefId: string, lines: readonly AssetExecLine[],
): Promise<AssetExecBatchReport> {
  return execAssetBatch(sql, actor, briefId, STATUS_IN_PROGRESS, STATUS_SUBMITTED, lines);
}

/**
 * startAssetBatch drives many `[To Do]` Assets of one Brief to `[In Progress]`
 * — a deliberately SEPARATE door from `submitAssetBatch`, not a single click
 * to `[Submitted]`: M7 §5 Rule 1 defines Turnaround as `[Submitted]` minus
 * `[In Progress]`, and that timestamp pair feeds Speed Score (§8 Rule 1,
 * RM-9a — 28.5% of M14 Creative). Auto-starting on submit would set both
 * timestamps to the same instant and make Turnaround (and Speed Score)
 * meaningless forever.
 */
export function startAssetBatch(
  sql: Sql, actor: Actor, briefId: string, assetIds: readonly string[],
): Promise<AssetExecBatchReport> {
  return execAssetBatch(sql, actor, briefId, STATUS_TODO, STATUS_IN_PROGRESS, assetIds.map((assetId) => ({ assetId })));
}

// ---------------------------------------------------------------------------
// Assign PIC + Set SLA (§5.3 / §2 Rule 10) — plain audited field writes.
// ---------------------------------------------------------------------------

/**
 * assignPic sets the Task's accountable staff member (§5.3, §2 Rule 1). Target
 * division Lead/SPV (or Director) only. The PIC must be an active STAFF member of
 * the Brief's target division. A Live Stream / vendor-dispatched Brief is not an
 * execution Task and is rejected.
 */
export function assignPic(sql: Sql, actor: Actor, briefId: string, picId: string): Promise<void> {
  return assign(sql, actor, SOURCE_BRIEF, briefId, picId);
}

/** assignAssetPic assigns the accountable Creative staff on an Asset (M7 §9.3 / §3 Rule 3). */
export function assignAssetPic(sql: Sql, actor: Actor, assetId: string, picId: string): Promise<void> {
  return assign(sql, actor, SOURCE_ASSET, assetId, picId);
}

async function assign(sql: Sql, actor: Actor, src: TaskSource, id: string, picId: string): Promise<void> {
  const pic = (picId ?? '').trim();
  if (pic === '') {
    throw new ValidationError(MSG_INVALID_PIC);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockTask(tx, src, id);
    if (r.status === STATUS_VENDOR_DISPATCHED || r.division === DIVISION_LIVE_STREAM) {
      throw new ConflictError(MSG_NOT_A_TASK);
    }
    if (!canAssignPic(actor, r.division)) {
      throw new ForbiddenError(MSG_ASSIGN_FORBIDDEN);
    }
    await validatePicForDivision(tx, pic, r.division);
    await tx`update ${tx(src.table)} set assigned_pic = ${pic} where id = ${id}`;
    await ex.audit.insertAudit({
      entityType: src.entityType, entityId: id, actorEmployeeId: actor.employeeId, action: 'pic_assigned',
      beforeJson: { assigned_pic: r.assignedPic || null },
      afterJson: { assigned_pic: pic, assigned_by: actor.employeeId }, createdBy: actor.employeeId,
    });
    if (pic !== r.assignedPic) {
      await notifyPicDitugaskan(tx, actor, src, id, pic);
    }
  });
}

/**
 * notifyPicDitugaskan — lonceng ke PIC BARU saat Kelola Task › Tetapkan/Ganti PIC
 * (keluhan Meryntan 15-12-2026 (c); katalog v32,
 * `docs/decisions/2026-12-16-notifikasi-pic-task-ditetapkan.md`). Dipanggil di
 * transaksi `assign`, sesudah update + audit, jadi penolakan apa pun di atasnya
 * berarti nol notifikasi. PIC yang sama dengan sebelumnya disaring pemanggil;
 * aktor yang menetapkan dirinya sendiri disaring `notify_emit` (`notifyActor`
 * default false).
 *
 * Deep link `/tasks/{id}?klien=…&judul=…` membawa nama toko + judul Brief supaya
 * inbox bisa menampilkannya (`notificationDetail`); tujuannya tetap diturunkan
 * dari `(entity_type, entity_id)` di web-internal.
 *
 * Guard katalog: `notify_emit` MELEMPAR `unknown event` bila `notif_events` belum
 * berisi event ini, dan lemparan itu menggagalkan seluruh transaksi Tetapkan PIC.
 * Kode bisa ter-deploy sebelum migrasi `20261231200000` diterapkan ke produksi;
 * selama jeda itu penetapan PIC harus tetap jalan, tanpa notifikasi. Begitu
 * migrasinya diterapkan, cek ini selalu lolos (gate CI/db-rebuild menjamin event
 * terdaftar di DB yang dibangun ulang).
 */
async function notifyPicDitugaskan(tx: Queryable, actor: Actor, src: TaskSource, id: string, pic: string): Promise<void> {
  const event = notification.EVENTS.TaskPicDitugaskan;
  const terdaftar = await tx<{ ok: number }[]>`select 1 as ok from notif_events where event_type = ${event}`;
  if (terdaftar.length === 0) {
    return;
  }
  const info = src.table === 'assets'
    ? await tx<{ judul: string; klien: string }[]>`
        select b.title as judul, c.toko as klien
          from assets a
          join briefs b on b.id = a.brief_id
          join services sv on sv.id = b.service_id
          join clients c on c.id = sv.client_id
         where a.id = ${id}`
    : await tx<{ judul: string; klien: string }[]>`
        select b.title as judul, c.toko as klien
          from briefs b
          join services sv on sv.id = b.service_id
          join clients c on c.id = sv.client_id
         where b.id = ${id}`;
  const q = new URLSearchParams();
  if (info[0]?.klien) q.set('klien', info[0].klien);
  if (info[0]?.judul) q.set('judul', info[0].judul);
  const qs = q.toString();
  await notification.emit(executors(tx).notify, {
    event, entityType: src.entityType, entityId: id, actor: actor.employeeId,
    deepLink: `/tasks/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`,
    explicitRecipients: [pic],
  });
}

/**
 * setSlaTarget sets the Task-level SLA Target in hours (§2 Rule 10, §5.3). Target
 * division Lead/SPV (or Director) only; must be > 0. Distinct from the Brief-level
 * due_date (client-facing DATE); this is the internal yardstick Speed Score
 * measures against. Never auto-defaulted or backfilled; changes are audited.
 */
export function setSlaTarget(sql: Sql, actor: Actor, briefId: string, hours: number): Promise<void> {
  return setSla(sql, actor, SOURCE_BRIEF, briefId, 'sla_target_hours', 'sla_target_set', hours);
}

/** setAssetSla sets an Asset's SLA Target in hours (§5.3). Target division Lead/SPV or Director. */
export function setAssetSla(sql: Sql, actor: Actor, assetId: string, hours: number): Promise<void> {
  return setSla(sql, actor, SOURCE_ASSET, assetId, 'sla_target_hours', 'sla_target_set', hours);
}

/**
 * setAssetRevisionSla sets an Asset's Revision SLA Target (M7-OA-3 / §9.3) — the
 * separate, shorter target each revision round is measured against, feeding
 * revision_speed_score. Distinct from the original SLA; same write gate.
 */
export function setAssetRevisionSla(sql: Sql, actor: Actor, assetId: string, hours: number): Promise<void> {
  return setSla(sql, actor, SOURCE_ASSET, assetId, 'revision_sla_target_hours', 'revision_sla_target_set', hours);
}

async function setSla(
  sql: Sql,
  actor: Actor,
  src: TaskSource,
  id: string,
  col: string,
  action: string,
  hours: number,
): Promise<void> {
  if (!(hours > 0)) {
    throw new ValidationError(MSG_INVALID_SLA);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockTask(tx, src, id);
    if (r.status === STATUS_VENDOR_DISPATCHED || r.division === DIVISION_LIVE_STREAM) {
      throw new ConflictError(MSG_NOT_A_TASK);
    }
    if (!canManageTask(actor, r.division)) {
      throw new ForbiddenError(MSG_ASSIGN_FORBIDDEN);
    }
    const prev = await tx<Record<string, string | null>[]>`select ${tx(col)} as v from ${tx(src.table)} where id = ${id}`;
    const before = prev[0].v === null ? null : Number(prev[0].v);
    await tx`update ${tx(src.table)} set ${tx(col)} = ${hours} where id = ${id}`;
    await ex.audit.insertAudit({
      entityType: src.entityType, entityId: id, actorEmployeeId: actor.employeeId, action,
      beforeJson: { [col]: before }, afterJson: { [col]: hours }, createdBy: actor.employeeId,
    });
  });
}

/**
 * validatePicForDivision enforces the chosen PIC is an ACTIVE employee whose
 * resolved CDPS division equals the Brief's target division and whose level is
 * staff (§2 Rule 1). Mirrors auth.ResolveActor's divisi+jabatan → division join.
 */
export async function validatePicForDivision(tx: Queryable, picId: string, division: string): Promise<void> {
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
  if (!active || r.division !== division || r.level !== permission.LevelStaff) {
    throw new ValidationError(MSG_INVALID_PIC);
  }
}

// ---------------------------------------------------------------------------
// [Blocked] workflow (§2 Rule 8 / §5.3a) — request/approval queue.
// ---------------------------------------------------------------------------

/** One pending/resolved block request on a Task. */
export interface BlockRequest {
  id: string;
  entityId: string;
  reason: string;
  status: string;
  requestedBy: string;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

/**
 * submitBlockRequest files a pending block request on a Brief-as-task (§5.3a).
 * Staff / the AM may request; only SPV/Lead may action it. Does NOT change the
 * Task status. Division leads are notified (EvBlockRequestSubmitted).
 */
export function submitBlockRequest(sql: Sql, actor: Actor, briefId: string, reason: string): Promise<BlockRequest> {
  return submitBlockReq(sql, actor, SOURCE_BRIEF, briefId, reason);
}

/** submitAssetBlockRequest files a pending block request on a Creative Asset (§5.3a). */
export function submitAssetBlockRequest(sql: Sql, actor: Actor, assetId: string, reason: string): Promise<BlockRequest> {
  return submitBlockReq(sql, actor, SOURCE_ASSET, assetId, reason);
}

async function submitBlockReq(sql: Sql, actor: Actor, src: TaskSource, id: string, reason: string): Promise<BlockRequest> {
  const why = (reason ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_BLOCK_REASON_REQUIRED);
  }
  const now = new Date();
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockTask(tx, src, id);
    if (r.status === STATUS_VENDOR_DISPATCHED) {
      throw new ConflictError(MSG_NOT_A_TASK);
    }
    if (!canRequestBlock(actor, r)) {
      throw new ForbiddenError(MSG_BLOCK_REQUEST_FORBIDDEN);
    }
    const reqId = await ex.ident.identNext(src.blockIdPrefix, now);
    await tx`
      insert into ${tx(src.blockTable)} (id, ${tx(src.blockFkCol)}, reason, status, requested_by, created_by)
      values (${reqId}, ${id}, ${why}, 'pending', ${actor.employeeId}, ${actor.employeeId})`;
    await ex.audit.insertAudit({
      entityType: src.entityType, entityId: id, actorEmployeeId: actor.employeeId, action: 'block_request_submitted',
      beforeJson: null, afterJson: { request_id: reqId, reason: why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.BlockRequestSubmitted, entityType: src.entityType, entityId: id,
      actor: actor.employeeId, division: r.division,
    });
    return { id: reqId, entityId: id, reason: why, status: 'pending', requestedBy: actor.employeeId, resolvedBy: null, resolvedAt: null, createdAt: now };
  });
}

/**
 * approveBlockRequest approves a pending request and drives the Brief-as-task into
 * [Blocked] via the engine (SPV/Lead-only edge, §2 Rule 8) — the clock pauses on
 * entry (Rule 7). The requester is notified (EvBlockRequestDecided).
 */
export function approveBlockRequest(sql: Sql, actor: Actor, briefId: string, reqId: string): Promise<void> {
  return decideBlockRequest(sql, actor, SOURCE_BRIEF, briefId, reqId, true);
}

/** rejectBlockRequest rejects a pending request without touching the Task status. */
export function rejectBlockRequest(sql: Sql, actor: Actor, briefId: string, reqId: string): Promise<void> {
  return decideBlockRequest(sql, actor, SOURCE_BRIEF, briefId, reqId, false);
}

/** approveAssetBlockRequest approves a pending Asset request, driving it into [Blocked] + roll-up. */
export function approveAssetBlockRequest(sql: Sql, actor: Actor, assetId: string, reqId: string): Promise<void> {
  return decideBlockRequest(sql, actor, SOURCE_ASSET, assetId, reqId, true);
}

/** rejectAssetBlockRequest rejects a pending Asset request without touching its status. */
export function rejectAssetBlockRequest(sql: Sql, actor: Actor, assetId: string, reqId: string): Promise<void> {
  return decideBlockRequest(sql, actor, SOURCE_ASSET, assetId, reqId, false);
}

async function decideBlockRequest(sql: Sql, actor0: Actor, src: TaskSource, id: string, reqId: string, approve: boolean): Promise<void> {
  const actor = await withLeadTeam(sql, actor0);
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockTask(tx, src, id);
    const reqRows = await tx<{ status: string; requested_by: string }[]>`
      select status, requested_by from ${tx(src.blockTable)}
       where id = ${reqId} and ${tx(src.blockFkCol)} = ${id} for update`;
    // SPV se-divisi, atau Lead (tim) atas permintaan anggota timnya — tetapi
    // tidak atas permintaannya sendiri.
    const pengaju = reqRows[0]?.requested_by ?? '';
    if (!(permission.isSpv(actor, r.division)
          || (pengaju !== actor.employeeId && permission.isTeamLeadOf(actor, pengaju)))) {
      throw new ForbiddenError(MSG_BLOCK_DECIDE_FORBIDDEN);
    }
    if (reqRows.length === 0) {
      throw new NotFoundError(MSG_BLOCK_REQUEST_NOT_FOUND);
    }
    if (reqRows[0].status !== 'pending') {
      throw new ConflictError(MSG_BLOCK_REQUEST_CLOSED);
    }
    const newStatus = approve ? 'approved' : 'rejected';
    if (approve) {
      const res = await statemachine.transition(ex.sm, {
        machine: MACHINE_BRIEF_TASK, entityType: src.entityType, table: src.table, entityId: id, to: STATUS_BLOCKED, actor,
      });
      if (!res.ok) {
        throw transitionError(res);
      }
      if (src.table === 'assets') {
        await recomputeBriefRollup(tx, actor, r.parentBriefId); // Asset → [Blocked] recomputes the Brief roll-up
      }
    }
    await tx`
      update ${tx(src.blockTable)} set status = ${newStatus}, resolved_by = ${actor.employeeId}, resolved_at = now()
       where id = ${reqId}`;
    await ex.audit.insertAudit({
      entityType: src.entityType, entityId: id, actorEmployeeId: actor.employeeId, action: `block_request_${newStatus}`,
      beforeJson: null, afterJson: { request_id: reqId }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.BlockRequestDecided, entityType: src.entityType, entityId: id,
      actor: actor.employeeId, explicitRecipients: [reqRows[0].requested_by],
    });
  });
}

/**
 * resumeTask drives a Brief-as-task [Blocked] → [In Progress] (§3 step 6),
 * resuming the clock. SPV/Lead-only (Director allowed). Blocked time is excluded
 * from Turnaround (Rule 7).
 */
export function resumeTask(sql: Sql, actor: Actor, briefId: string): Promise<statemachine.TransitionResult> {
  return resume(sql, actor, SOURCE_BRIEF, briefId);
}

/** resumeAsset drives a Creative Asset [Blocked] → [In Progress] and recomputes the Brief roll-up. */
export function resumeAsset(sql: Sql, actor: Actor, assetId: string): Promise<statemachine.TransitionResult> {
  return resume(sql, actor, SOURCE_ASSET, assetId);
}

async function resume(sql: Sql, actor: Actor, src: TaskSource, id: string): Promise<statemachine.TransitionResult> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockTask(tx, src, id);
    if (!permission.isSpv(actor, r.division)) {
      throw new ForbiddenError(MSG_BLOCK_DECIDE_FORBIDDEN);
    }
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_BRIEF_TASK, entityType: src.entityType, table: src.table, entityId: id, to: STATUS_IN_PROGRESS, actor,
    });
    if (!res.ok) {
      throw transitionError(res);
    }
    if (src.table === 'assets') {
      await recomputeBriefRollup(tx, actor, r.parentBriefId);
    }
    return res;
  });
}

/** One open block request surfaced in the SPV/Lead approval queue (§6.2). */
export interface PendingBlockRequest {
  id: string;
  source: string; // "brief" (asset source plugs in with M7)
  entityId: string;
  division: string;
  clientId: string;
  toko: string;
  reason: string;
  requestedBy: string;
  requestedByNama: string;
  createdAt: Date;
}

/**
 * pendingBlockRequests returns every pending block request the actor may ACTION as
 * SPV/Lead. A division lead sees only their own division's pending requests, a
 * Director sees all, and any other actor sees an empty queue. (The Asset-source
 * union is deferred with M7.)
 *
 * O52 (b): client id/name and requester name come through `private.*`. The Team
 * Portal reads this under RLS, where a `services`/`clients` join has no arm for an
 * execution-division SPV and emptied the queue of the very person who must decide.
 */
export async function pendingBlockRequests(sql: Queryable, actor0: Actor): Promise<PendingBlockRequest[]> {
  // Lead (tim, 2026-12-15): permintaan yang diajukan anggota timnya.
  const actor = await withLeadTeam(sql, actor0);
  const briefRows = await sql<
    { id: string; entity_id: string; division: string; client_id: string; toko: string; reason: string; requested_by: string; requested_by_nama: string | null; created_at: Date }[]
  >`
    select r.id, r.brief_id as entity_id, b.assigned_division as division,
           private.brief_client_id(b.id) as client_id, private.brief_client_toko(b.id) as toko, r.reason,
           r.requested_by, private.employee_display_name(r.requested_by) as requested_by_nama, r.created_at
      from brief_block_requests r
      join briefs b on b.id = r.brief_id
     where r.status = 'pending'
     order by r.created_at asc, r.id asc`;
  const assetRows = await sql<
    { id: string; entity_id: string; division: string; client_id: string; toko: string; reason: string; requested_by: string; requested_by_nama: string | null; created_at: Date }[]
  >`
    select r.id, r.asset_id as entity_id, b.assigned_division as division,
           private.brief_client_id(b.id) as client_id, private.brief_client_toko(b.id) as toko, r.reason,
           r.requested_by, private.employee_display_name(r.requested_by) as requested_by_nama, r.created_at
      from asset_block_requests r
      join assets a on a.id = r.asset_id
      join briefs b on b.id = a.brief_id
     where r.status = 'pending'
     order by r.created_at asc, r.id asc`;
  const rows = [
    ...briefRows.map((r) => ({ ...r, source: 'brief' })),
    ...assetRows.map((r) => ({ ...r, source: 'asset' })),
  ];
  return rows
    .filter((r) => permission.isSpv(actor, r.division) || permission.isTeamLeadOf(actor, r.requested_by))
    .map((r) => ({
      id: r.id, source: r.source, entityId: r.entity_id, division: r.division, clientId: r.client_id, toko: r.toko,
      reason: r.reason, requestedBy: r.requested_by, requestedByNama: r.requested_by_nama ?? r.requested_by,
      createdAt: r.created_at,
    }));
}

// ---------------------------------------------------------------------------
// Brief → Asset roll-up (M7 §2). A Creative Brief's status is a roll-up of its
// child Assets, recomputed forward-only through the engine after every Asset move.
// ---------------------------------------------------------------------------

/** The forward brief_task path the roll-up walks (Brief-level revision is per-Asset, so excluded). */
const ROLLUP_CHAIN = [STATUS_TODO, STATUS_IN_PROGRESS, STATUS_SUBMITTED, STATUS_IN_REVIEW, STATUS_APPROVED];

// Status terminal seorang Booking KOL (creator_booking, STATE_MACHINES §8) —
// dibutuhkan `diagnoseBriefRollup` untuk menghitung "n selesai" pada Brief KOL.
// Literal, bukan import dari `kol.ts`: `kol` sudah meng-import modul ini, dan
// import balik akan menjadikannya siklus.
const BKG_TERMINAL_PASSED = '[QC Passed]';
const BKG_TERMINAL_DROPPED = '[Dropped]';

function chainRank(status: string): number {
  return ROLLUP_CHAIN.indexOf(status);
}

/**
 * recomputeBriefRollup recomputes a Brief's roll-up status from its Assets and
 * drives it FORWARD through the engine, inside the caller's transaction (M7 §2).
 * Called after every Asset transition (exec edges here, review edges in creative.ts).
 * Idempotent and forward-only; when the Brief first leaves [To Do] the parent
 * Service advances to [In Execution]. Defensive no-ops on a Brief with no Assets,
 * an off-machine Brief, or one already terminal / off the chain. (The M11
 * Blocking-Dependency gate on the final [Approved] edge is deferred until M11.)
 */
export async function recomputeBriefRollup(tx: Queryable, actor: Actor, briefId: string): Promise<void> {
  if (briefId === '') {
    return;
  }
  const rows = await tx<{ status: string; assigned_division: string; service_id: string; quantity_target: number }[]>`
    select status, assigned_division, service_id, quantity_target from briefs where id = ${briefId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError();
  }
  const { status, service_id, quantity_target } = rows[0];
  const statuses = (await tx<{ status: string }[]>`select status from assets where brief_id = ${briefId}`).map((a) => a.status);
  if (statuses.length === 0) {
    return; // no Assets yet
  }
  await driveRollupChain(tx, actor, briefId, service_id, status, rollupTarget(statuses, quantity_target));
}

/**
 * recomputeSkuBriefRollup — padanan Store Operation (M18 §8), anaknya
 * `store_ops_skus`. Dipanggil sesudah setiap transisi baris SKU.
 *
 * Ia hidup DI SINI, bukan di `storeops.ts`, karena `diagnoseBriefRollup` di bawah
 * harus tahu bentuk rollup ketiga divisi sekaligus dan `storeops` sudah
 * meng-import modul ini — import balik akan menjadikannya siklus. Presedennya
 * literal `BKG_TERMINAL_*` di atas, yang ada karena alasan yang persis sama.
 * Kosakata state-nya diambil dari `@cdps/core` (`storeops.SKU_STATES` dkk),
 * bukan dieja ulang: core tidak pernah meng-import domain, jadi itu aman.
 */
export async function recomputeSkuBriefRollup(tx: Queryable, actor: Actor, briefId: string): Promise<void> {
  if (briefId === '') {
    return;
  }
  const rows = await tx<{ status: string; service_id: string; quantity_target: number }[]>`
    select status, service_id, quantity_target from briefs where id = ${briefId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError();
  }
  const statuses = (await tx<{ status: string }[]>`select status from store_ops_skus where brief_id = ${briefId}`)
    .map((r) => r.status);
  if (statuses.length === 0) {
    return; // belum dipecah jadi baris SKU
  }
  await driveRollupChain(
    tx, actor, briefId, rows[0].service_id, rows[0].status,
    skuRollupTarget(statuses, rows[0].quantity_target),
  );
}

/**
 * driveRollupChain menjalankan SATU jalan maju di rantai `brief_task`, dari
 * status Brief sekarang sampai `targetStatus`. Ia adalah bagian yang IDENTIK di
 * setiap rollup divisi — gerbang Blocking Dependency M11, transisi lewat engine,
 * `onBriefLeavesToDo` pada edge pertama, notifikasi AM per-edge, dan
 * `onBriefReachedTerminal` di ujung.
 *
 * Diekstrak saat M18 datang: menyalinnya untuk ketiga kalinya berarti tiga
 * tempat yang harus ingat bahwa `BoardConflictError` di edge terakhir DITELAN
 * (defer), dan dua di antaranya pasti lupa. Yang berbeda antar divisi cuma dua —
 * dari tabel anak mana status dibaca, dan bagaimana himpunan status itu dipetakan
 * ke satu target — dan keduanya tinggal di pemanggilnya.
 *
 * Forward-only dan idempoten: target di belakang status sekarang = nol langkah.
 */
async function driveRollupChain(
  tx: Queryable,
  actor: Actor,
  briefId: string,
  serviceId: string,
  fromStatus: string,
  targetStatus: string,
): Promise<void> {
  let cur = chainRank(fromStatus);
  if (cur < 0) {
    return; // off the roll-up chain (e.g. [Dispatched to Vendor])
  }
  const tgt = chainRank(targetStatus);
  const service_id = serviceId;
  const ex = executors(tx);
  while (cur < tgt) {
    const from = ROLLUP_CHAIN[cur];
    const to = ROLLUP_CHAIN[cur + 1];
    // M11 §2 Rule 7 / §6.3 Blocking gate on the final [Approved] edge. On the
    // roll-up path the gate DEFERS silently: while a Blocking Dependency's Source
    // is not yet terminal, leave the Brief at [In Review] and let the triggering
    // child Asset transition (already applied earlier in this tx) commit — the PIC
    // may keep working the Brief; only the transition to the locked gate is refused
    // (§2 Rule 7). Only the board ConflictError defers; any other error propagates.
    // Mirrors the Go oracle (module12_task/rollup.go: errors.As(BlockedError) →
    // return nil) and DECISIONS W3-M11-C1. The M6 AM explicit-approval path
    // (account.ts) still throws, surfacing the gate to the AM. It resolves
    // naturally on the next Asset event or the AM's approve once the Source closes.
    if (to === STATUS_APPROVED) {
      try {
        await validateBriefApproval(tx, briefId);
      } catch (e) {
        if (e instanceof BoardConflictError) {
          return; // deferred — Brief stays [In Review]; the child transition stays committed.
        }
        throw e;
      }
    }
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_BRIEF_TASK, entityType: 'brief', table: 'briefs', entityId: briefId, to, actor,
    });
    if (!res.ok) {
      throw transitionError(res);
    }
    if (from === STATUS_TODO) {
      await onBriefLeavesToDo(tx, actor, service_id); // §5 Flow 3
    }
    // B-1b / katalog v15: beri tahu AM pemilik klien. Sampai sekarang katalog
    // memberi tahu AM saat divisi MENERIMA atau MENGEMBALIKAN brief — dan tidak
    // pernah lagi. Divisi bilang "sudah beres", AM melihat status yang tidak
    // pernah berubah, dan keduanya benar (keluhan Account #3 & #4).
    //
    // Dipancarkan DI DALAM loop, per-edge, bukan sekali di akhir: rollup bisa
    // melompati beberapa edge dalam satu pemanggilan (mis. [To Do] langsung ke
    // [In Review] ketika seluruh Aset di-submit massal), dan AM tetap berhak
    // tahu bahwa gilirannya sudah datang.
    await notifyAmOnRollupEdge(tx, actor, briefId, to);
    // M11 §5.5: on reaching terminal, fire EvDependencySatisfied once per sourced Dependency.
    if (to === STATUS_APPROVED) {
      await onBriefReachedTerminal(tx, actor, briefId);
    }
    cur++;
  }
}

/**
 * notifyAmOnRollupEdge fires the two B-1b events as a Brief's roll-up crosses
 * the edges the AM actually cares about (katalog v15, terdaftar di F-3):
 *
 *   -> [In Review]  `BriefSiapReviewAm`  "lolos QC internal divisi, giliranmu"
 *   -> [Approved]   `BriefSelesai`       "rollup-nya menutup, brief ini selesai"
 *
 * Only those two. The intermediate edges ([To Do]->[In Progress]->[Submitted])
 * are the division's own progress and would be noise in the AM's inbox — the
 * complaint was silence at the HANDOFF points, not a missing activity feed.
 *
 * Recipient resolution: both events use the `explicit` resolver, so the owning
 * AM is passed in — read through `private.brief_owner_am`, NOT a
 * `join services join clients`. That join has no execution-division RLS arm and
 * would return zero rows for the very divisions whose transitions trigger this
 * (the O52 trap; same door `creative.assetSelect` uses). A Brief with no
 * resolvable owner emits nothing rather than emitting to nobody.
 *
 * `notifyActor` stays false (the default): when the AM is the one driving the
 * edge, telling them what they just did is noise.
 *
 * Exported so `kol.recomputeBriefRollup` uses the SAME function rather than a
 * second copy — two rollups that notify differently is precisely the drift that
 * made this bug hard to see in the first place.
 */
export async function notifyAmOnRollupEdge(tx: Queryable, actor: Actor, briefId: string, to: string): Promise<void> {
  const event = to === STATUS_IN_REVIEW
    ? notification.EVENTS.BriefSiapReviewAm
    : to === STATUS_APPROVED
      ? notification.EVENTS.BriefSelesai
      : '';
  if (event === '') {
    return;
  }
  const owner = await tx<{ owner_am: string | null }[]>`
    select private.brief_owner_am(${briefId}) as owner_am`;
  const ownerAm = owner[0]?.owner_am ?? '';
  if (ownerAm === '') {
    return; // no resolvable owning AM — emit nothing rather than to nobody
  }
  await notification.emit(executors(tx).notify, {
    event, entityType: 'brief', entityId: briefId, actor: actor.employeeId,
    explicitRecipients: [ownerAm],
  });
}

// ---------------------------------------------------------------------------
// Diagnosis roll-up (B-1a) — kenapa Brief ini BELUM bergerak.
//
// Aturan kerja: **ketiadaan yang diam tidak bisa dibedakan dari kerusakan.**
// `recomputeBriefRollup` punya EMPAT jalan keluar yang tidak meninggalkan jejak
// apa pun, dan ketiganya terlihat identik dari halaman: status Brief tidak
// berubah, tanpa galat, tanpa penjelasan.
//
//   1. `statuses.length === 0`          — belum ada Aset/Booking sama sekali
//   2. `created < quantity_target`      — `rollupTarget`'s `allExist` gagal, jadi
//                                          Brief "12 video" dengan 3 Aset yang
//                                          SEMUANYA selesai tetap [In Progress]
//                                          SELAMANYA (kandidat terkuat keluhan
//                                          Account #3 & #4)
//   3. `chainRank(status) < 0`          — status Brief keluar dari rantai
//                                          5-state ⇒ rollup mati PERMANEN
//   4. `BoardConflictError` yang ditelan — Blocking Dependency M11 belum puas
//
// Yang dibangun BUKAN perubahan semantik rollup-nya (itu keputusan yang belum
// diketok; mengubah `allExist` diam-diam akan menggeser setiap metrik turunan
// yang bergantung padanya). Yang dibangun adalah **membuat keempat sebab itu
// bisa dibaca**, diturunkan on-demand dan nol yang disimpan (aturan rumah #4).
// ---------------------------------------------------------------------------

/** Kenapa roll-up sebuah Brief belum menutup — satu sebab, yang paling menghalangi. */
export type RollupBlocker =
  | 'selesai'              // sudah di [Approved]; tidak ada yang menghalangi
  | 'nol_unit'             // belum ada Aset/Booking satu pun
  | 'unit_belum_lengkap'   // created < quantity_target ⇒ rollup TIDAK AKAN menutup
  | 'di_luar_rantai'       // status Brief di luar rantai 5-state ⇒ rollup mati permanen
  | 'menunggu_dependency'  // Blocking Dependency M11 belum puas
  | 'menunggu_pekerjaan';  // unit lengkap, tapi masih ada yang dikerjakan

/** Diagnosis roll-up satu Brief (B-1a). Semuanya turunan; nol yang disimpan. */
export interface BriefRollupDiagnosis {
  briefId: string;
  status: string;
  /** Aset/Booking yang sudah dibuat. */
  created: number;
  /** Quantity/Target Brief. */
  target: number;
  /** Unit yang sudah mencapai status terminalnya. */
  done: number;
  blocker: RollupBlocker;
  /** Status yang AKAN dicapai rollup dari unit yang ada sekarang. */
  rollupTarget: string;
}

/**
 * diagnoseBriefRollup menjawab "kenapa Brief ini belum bergerak", untuk Brief
 * divisi mana pun — anaknya `assets` (Creative/Ads), `creator_bookings` (KOL),
 * ATAU `store_ops_skus` (Store Operation, M18). Sebuah Brief tidak pernah punya
 * lebih dari satu jenis, jadi yang dipakai adalah himpunan yang tidak kosong;
 * kalau ketiganya kosong, `nol_unit`.
 *
 * Urutan pemeriksaan = urutan seberapa menghalangi, bukan urutan kode di
 * `recomputeBriefRollup`: `di_luar_rantai` lebih dulu karena ia mematikan rollup
 * PERMANEN (tidak ada peristiwa Aset yang bisa memperbaikinya), lalu
 * `unit_belum_lengkap` karena ia tidak akan pernah sembuh sendiri tanpa ada yang
 * membuat unit sisanya, baru `menunggu_dependency` (sembuh saat Source-nya
 * tutup) dan `menunggu_pekerjaan` (sembuh sendiri).
 *
 * Murni-baca: nol transisi, nol audit, nol notifikasi. Aman dipanggil dari
 * jalur GET.
 */
export async function diagnoseBriefRollup(sql: Queryable, briefId: string): Promise<BriefRollupDiagnosis> {
  const rows = await sql<{ status: string; quantity_target: number }[]>`
    select status, quantity_target from briefs where id = ${briefId}`;
  if (rows.length === 0) {
    throw new NotFoundError();
  }
  const status = rows[0].status;
  const target = Number(rows[0].quantity_target);
  const assets = (await sql<{ status: string }[]>`select status from assets where brief_id = ${briefId}`).map((r) => r.status);
  const bookings = (await sql<{ status: string }[]>`select status from creator_bookings where brief_id = ${briefId}`).map((r) => r.status);
  const skus = (await sql<{ status: string }[]>`select status from store_ops_skus where brief_id = ${briefId}`).map((r) => r.status);
  // Sebuah Brief tidak pernah punya lebih dari satu jenis anak (divisinya yang
  // menentukan), jadi yang dipakai adalah himpunan yang tidak kosong.
  const jenis: 'asset' | 'booking' | 'sku' =
    assets.length > 0 ? 'asset' : bookings.length > 0 ? 'booking' : skus.length > 0 ? 'sku' : 'asset';
  const statuses = jenis === 'booking' ? bookings : jenis === 'sku' ? skus : assets;
  const created = statuses.length;
  // "Selesai" per anaknya: Aset di [Approved]; Booking di [QC Passed] atau
  // [Dropped] (M9 — Dropped dikecualikan dari Speed Score, bukan menggantung);
  // baris SKU di [Terupload] ATAU [Dievaluasi] — K-6: gambar sudah naik adalah
  // selesainya produksi, evaluasi CTR/CVR datang ~30 hari kemudian dan tidak
  // boleh membuat baris yang sudah tayang terlihat seperti belum dikerjakan.
  const done = jenis === 'booking'
    ? statuses.filter((st) => st === BKG_TERMINAL_PASSED || st === BKG_TERMINAL_DROPPED).length
    : jenis === 'sku'
      ? statuses.filter((st) => storeops.produksiSelesai(st)).length
      : statuses.filter((st) => st === STATUS_APPROVED).length;
  const tgt = created === 0
    ? status
    : jenis === 'sku' ? skuRollupTarget(statuses, target) : rollupTarget(statuses, target);

  const blocker: RollupBlocker = status === STATUS_APPROVED
    ? 'selesai'
    : chainRank(status) < 0
      ? 'di_luar_rantai'
      : created === 0
        ? 'nol_unit'
        : !(target > 0 && created >= target)
          ? 'unit_belum_lengkap'
          : await hasUnsatisfiedBlockingDependency(sql, briefId)
            ? 'menunggu_dependency'
            : 'menunggu_pekerjaan';
  return { briefId, status, created, target, done, blocker, rollupTarget: tgt };
}

/**
 * hasUnsatisfiedBlockingDependency mengulangi pertanyaan `validateBriefApproval`
 * TANPA melemparkan apa pun — jalur diagnosis tidak boleh punya efek samping,
 * dan `validateBriefApproval` hanya bisa menjawab lewat exception. Ia hanya
 * ditanya ketika unitnya sudah lengkap, jadi ini bukan jalur panas.
 */
async function hasUnsatisfiedBlockingDependency(sql: Queryable, briefId: string): Promise<boolean> {
  try {
    await validateBriefApproval(sql, briefId);
    return false;
  } catch (e) {
    if (e instanceof BoardConflictError) {
      return true;
    }
    throw e;
  }
}

/**
 * skuRollupTarget memetakan status baris SKU Store Operation ke target Brief-nya
 * (M18 §8). Bentuknya sama dengan `rollupTarget`, dengan DUA perbedaan yang
 * keduanya berasal dari ketokan:
 *
 * 1. **Selesai berarti `[Terupload]`, bukan `[Dievaluasi]`** (K-6). Menunggu
 *    evaluasi berarti menahan Brief ~30 hari setelah pekerjaannya betul-betul
 *    selesai — dan lead time produksi divisi ini akan memuat waktu tunggu pasar.
 *    `storeops.produksiSelesai` yang memutuskan, satu tempat.
 * 2. **Nol jalur otomatis ke `[Approved]`.** Baris SKU tidak punya state
 *    "disetujui AM" seperti Asset; persetujuan terjadi pada BRIEF-nya, lewat
 *    `account.approveBrief`. Jadi rollup berhenti di `[In Review]` — giliran AM —
 *    dan tidak pernah menutup Brief atas nama AM.
 *
 * `[Gagal Upload]` sengaja tidak diperlakukan istimewa: ia bukan "selesai",
 * jadi ia MENAHAN rollup dan tetap terlihat sebagai penghambat. Itu memang yang
 * diinginkan — SKU yang gagal upload belum menghasilkan apa pun untuk klien.
 */
function skuRollupTarget(statuses: string[], expected: number): string {
  const created = statuses.length;
  let anyStarted = false;
  let allSelesai = true;
  for (const st of statuses) {
    if (st !== storeops.SKU_INITIAL_STATE) anyStarted = true;
    if (!storeops.produksiSelesai(st)) allSelesai = false;
  }
  const allExist = expected > 0 && created >= expected;
  if (allExist && allSelesai) {
    return STATUS_IN_REVIEW;
  }
  if (anyStarted) {
    return STATUS_IN_PROGRESS;
  }
  return STATUS_TODO;
}

/** rollupTarget maps the child Asset statuses (+ expected count) to the Brief's target status (M7 §2). */
function rollupTarget(statuses: string[], expected: number): string {
  const created = statuses.length;
  let anyStarted = false;
  let allApproved = true;
  let allExactlySubmitted = true;
  let anyWorking = false;
  for (const st of statuses) {
    if (st !== STATUS_TODO) anyStarted = true;
    if (st !== STATUS_APPROVED) allApproved = false;
    if (st !== STATUS_SUBMITTED) allExactlySubmitted = false;
    if (st === STATUS_TODO || st === STATUS_IN_PROGRESS || st === STATUS_BLOCKED) anyWorking = true;
  }
  const allExist = expected > 0 && created >= expected;
  if (allExist && allApproved) {
    return STATUS_APPROVED;
  }
  if (allExist && !anyWorking) {
    return allExactlySubmitted ? STATUS_SUBMITTED : STATUS_IN_REVIEW;
  }
  if (anyStarted) {
    return STATUS_IN_PROGRESS;
  }
  return STATUS_TODO;
}

// ---------------------------------------------------------------------------
// Computed metrics (§5.1/§5.2) — DERIVED purely from the transition log.
// ---------------------------------------------------------------------------

/** The read-only computed view of one Task (§5.1). Nulls = Not-Applicable. */
export interface Metrics {
  briefId: string;
  status: string;
  slaTargetHours: number | null;
  turnaroundHours: number | null;
  revisionTurnaroundHours: number | null;
  speedScorePct: number | null;
  speedScoreDisplay: string; // "112.50%" | "N/A" | "—"
  // Revision SLA / revision speed score (M7-OA-3): the diagnostic parallel measured
  // against the SEPARATE, shorter revision SLA. Null / "N/A" for a Brief-as-task
  // (no revision SLA) or before any revision round.
  revisionSlaTargetHours: number | null;
  revisionSpeedScorePct: number | null;
  revisionSpeedScoreDisplay: string;
  revisionCount: number;
  revisionFlagged: boolean;
  approvedAt: Date | null;
  approvedPeriodWib: string; // "YYYY-MM" (WIB), "" if not approved
  // --- M16 §6 / LT-30 — AM review latency, split out of turnaroundHours. ---
  // `turnaroundHours` above is UNCHANGED (PRD §6.3 cutover: kept byte-identical
  // so historical PERF- snapshots stay reproducible, and shown side-by-side in
  // FE for 1-2 periods). These three are the new numbers layered on top, all
  // from the SAME log, all null under the same gate as turnaroundHours (no
  // first [In Progress] / first [Approved] pair yet).
  /** turnaroundHours MINUS the AM wait window (waktuAmBelumBuka + waktuAmReview) — division Speed Score basis from now on (§6.2). */
  turnaroundKerjaHours: number | null;
  /** [Submitted] → [In Review] — PURE AM latency (the only one of the three that gets a KPI weight, §6.4). */
  waktuAmBelumBukaHours: number | null;
  /** [In Review] → [Approved] — may include client consultation time; diagnostic, never weighted. */
  waktuAmReviewHours: number | null;
  /** turnaroundKerjaHours ÷ sla (Rule 12 math, same as speedScorePct) — the number M14 division Speed Score components read from now on (§6.2/LT-31). `speedScorePct` above is kept UNCHANGED for the side-by-side display. */
  speedScoreKerjaPct: number | null;
  speedScoreKerjaDisplay: string;
}

/** One status change: the state entered and when. */
export interface Transition {
  to: string;
  at: Date;
}

const MS_PER_HOUR = 3_600_000;

/**
 * computeMetrics is the pure core (exported for exhaustive unit testing). `evs`
 * MUST be in chronological (ascending) order; `sla` is the SLA Target in hours or
 * null. Turnaround = first [In Progress] → first [Approved], minus every [Blocked]
 * interval (Rule 7). Speed Score = turnaround ÷ SLA, uncapped (Rule 12); null SLA
 * → "N/A", zero SLA → "—" (house convention 7).
 */
export function computeMetrics(
  evs: Transition[],
  sla: number | null,
  revisionSla: number | null = null,
): Omit<Metrics, 'briefId' | 'status'> {
  let firstInProg: Date | null = null;
  let firstApproved: Date | null = null;
  let revisionCount = 0;
  for (const e of evs) {
    if (e.to === STATUS_IN_PROGRESS && firstInProg === null) {
      firstInProg = e.at;
    } else if (e.to === '[Approved]' && firstApproved === null) {
      firstApproved = e.at;
    } else if (e.to === STATUS_REVISION_REQ) {
      revisionCount++;
    }
  }
  let turnaroundHours: number | null = null;
  let turnaroundKerjaHours: number | null = null;
  let waktuAmBelumBukaHours: number | null = null;
  let waktuAmReviewHours: number | null = null;
  let approvedAt: Date | null = null;
  let approvedPeriodWib = '';
  if (firstInProg !== null && firstApproved !== null) {
    const blocked = intervalMs(evs, firstInProg, firstApproved, STATUS_BLOCKED);
    const totalMs = firstApproved.getTime() - firstInProg.getTime() - blocked;
    turnaroundHours = totalMs / MS_PER_HOUR;
    approvedAt = firstApproved;
    approvedPeriodWib = tz.dateString(firstApproved).slice(0, 7); // "YYYY-MM" (WIB), matches Go's "2006-01"

    // M16 §6 (LT-30) — same interval-sum SHAPE as blockedMs, on the two windows
    // that make up "waiting on/for the AM" (§6.2 table): [Submitted]→[In Review]
    // is pure AM latency, [In Review]→[Approved] may include client back-and-forth.
    // Both summed across EVERY submit/revision cycle within [firstInProg,
    // firstApproved) — a Brief with revision rounds waits on the AM more than
    // once, and each wait counts (mirrors how blockedMs already sums every
    // [Blocked] interval, not just the first).
    //
    // intervalMs closes each window at the IMMEDIATELY NEXT transition, whatever
    // it is — NOT "search ahead for a specific destination state". [In Review]
    // has two possible next states ([Approved] or [Revision Requested]), so
    // searching ahead for [Approved] specifically would skip straight past an
    // intervening revision round and attribute a much later Approved to an
    // earlier, unrelated review window. [Blocked] doesn't have this ambiguity
    // (its only edge is → [In Progress]), so this is a no-op change for it.
    const amBelumBukaMs = intervalMs(evs, firstInProg, firstApproved, STATUS_SUBMITTED);
    const amReviewMs = intervalMs(evs, firstInProg, firstApproved, STATUS_IN_REVIEW);
    waktuAmBelumBukaHours = amBelumBukaMs / MS_PER_HOUR;
    waktuAmReviewHours = amReviewMs / MS_PER_HOUR;
    turnaroundKerjaHours = (totalMs - amBelumBukaMs - amReviewMs) / MS_PER_HOUR;
  }
  const revisionTurnaroundHours = revisionTurnaround(evs);
  const [speedScorePct, speedScoreDisplay] = speedScore(turnaroundHours, sla);
  // M16 §6.2/LT-31 — the kerja-basis Speed Score division components read from
  // now on. Same `speedScore()` math as the (unchanged) line above, over
  // `turnaroundKerjaHours` instead of `turnaroundHours`.
  const [speedScoreKerjaPct, speedScoreKerjaDisplay] = speedScore(turnaroundKerjaHours, sla);
  // Revision speed score = revision turnaround ÷ revision SLA (M7-OA-3). Null revision
  // SLA (always for a Brief-as-task) → "N/A"; a zero revision SLA → "—".
  const [revisionSpeedScorePct, revisionSpeedScoreDisplay] = speedScore(revisionTurnaroundHours, revisionSla);
  return {
    slaTargetHours: sla, turnaroundHours, revisionTurnaroundHours, speedScorePct, speedScoreDisplay,
    revisionSlaTargetHours: revisionSla, revisionSpeedScorePct, revisionSpeedScoreDisplay,
    revisionCount, revisionFlagged: revisionCount >= REVISION_FLAG_THRESHOLD, approvedAt, approvedPeriodWib,
    turnaroundKerjaHours, waktuAmBelumBukaHours, waktuAmReviewHours, speedScoreKerjaPct, speedScoreKerjaDisplay,
  };
}

/**
 * intervalMs sums every `fromState` → next-transition interval that BEGINS
 * within [start, end) (capped at `end` if the next transition falls after it,
 * or never arrives). "Next transition" is deliberately the IMMEDIATELY
 * following event, not a search ahead for one particular destination state:
 * [Blocked] only ever resumes via [In Progress], so that reduces to the same
 * thing for the original use (turnaround's blocked-time exclusion), but
 * [In Review] can go to EITHER [Approved] or [Revision Requested] (M16 §6,
 * LT-30) — searching ahead for [Approved] specifically would skip straight
 * past an intervening revision round and misattribute a much later approval
 * to an earlier, unrelated review window.
 */
function intervalMs(evs: Transition[], start: Date, end: Date, fromState: string): number {
  let sum = 0;
  for (let i = 0; i < evs.length; i++) {
    if (evs[i].to !== fromState) {
      continue;
    }
    const tFrom = evs[i].at;
    if (tFrom.getTime() < start.getTime() || tFrom.getTime() >= end.getTime()) {
      continue;
    }
    const next = i + 1 < evs.length ? evs[i + 1].at : end;
    const tTo = next.getTime() > end.getTime() ? end.getTime() : next.getTime();
    sum += tTo - tFrom.getTime();
  }
  return sum;
}

/** revisionTurnaround returns the hours from the LATEST [Revision Requested] to the next [Submitted]. */
function revisionTurnaround(evs: Transition[]): number | null {
  let lastRev = -1;
  for (let i = 0; i < evs.length; i++) {
    if (evs[i].to === STATUS_REVISION_REQ) {
      lastRev = i;
    }
  }
  if (lastRev < 0) {
    return null;
  }
  for (let j = lastRev + 1; j < evs.length; j++) {
    if (evs[j].to === STATUS_SUBMITTED) {
      return (evs[j].at.getTime() - evs[lastRev].at.getTime()) / MS_PER_HOUR;
    }
  }
  return null;
}

/** speedScore applies Rule 12 with the house-convention rendering. */
function speedScore(turnaround: number | null, sla: number | null): [number | null, string] {
  if (sla === null || turnaround === null) {
    return [null, 'N/A']; // no SLA set (§5.3), or not yet approved
  }
  if (sla === 0) {
    return [null, '—']; // division-by-zero (house convention 7)
  }
  const pct = (turnaround / sla) * 100;
  return [pct, `${pct.toFixed(2)}%`];
}

/** transitionTarget extracts the destination state from a "transition:A->B" action. */
function transitionTarget(action: string): string | null {
  const prefix = 'transition:';
  if (!action.startsWith(prefix)) {
    return null;
  }
  const idx = action.indexOf('->', prefix.length);
  return idx < 0 ? null : action.slice(idx + 2);
}

/**
 * taskMetrics loads a Brief-as-task and returns its metrics, recomputed purely
 * from the immutable transition log (house rule 4), if the actor may view it
 * (§6/§9.1 read gate).
 */
export function taskMetrics(sql: Queryable, actor: Actor, briefId: string): Promise<Metrics> {
  return metricsFor(sql, actor, SOURCE_BRIEF, briefId);
}

/**
 * assetMetrics returns a Creative Asset's metrics (§5.1 + the Revision SLA /
 * revision_speed_score of M7-OA-3), recomputed purely from the log. Same read gate.
 */
export function assetMetrics(sql: Queryable, actor: Actor, assetId: string): Promise<Metrics> {
  return metricsFor(sql, actor, SOURCE_ASSET, assetId);
}

/**
 * metricsFor reads under RLS (`readAsActor`), so it touches only what the viewer's
 * policies let through and asks `private.*` for the two answers they do not (O52 b):
 *
 *   - the owning AM, via `private.brief_owner_am`. A `join services join clients`
 *     has no execution-division arm and erased the row: 404 for the PIC themselves.
 *   - the transition log, via `private.task_transisi`. `audit_log_select` is
 *     per-actor, so a direct read hides the AM's [In Review]/[Revision Requested]/
 *     [Approved] from the PIC (and the PIC's rows from the AM), and the panel would
 *     render WRONG numbers rather than fail.
 *
 * The log is read only after `canViewTask` has passed.
 */
async function metricsFor(sql: Queryable, actor: Actor, src: TaskSource, id: string): Promise<Metrics> {
  let division: string;
  let status: string;
  let sla: number | null;
  let revisionSla: number | null = null;
  let ownerAm: string;
  if (src.table === 'assets') {
    const rows = await sql<
      { assigned_division: string; status: string; sla_target_hours: string | null; revision_sla_target_hours: string | null; assigned_am_id: string | null }[]
    >`
      select b.assigned_division, a.status, a.sla_target_hours, a.revision_sla_target_hours,
             private.brief_owner_am(a.brief_id) as assigned_am_id
        from assets a
        join briefs b on b.id = a.brief_id
       where a.id = ${id}`;
    if (rows.length === 0) {
      throw new NotFoundError();
    }
    division = rows[0].assigned_division;
    status = rows[0].status;
    sla = rows[0].sla_target_hours === null ? null : Number(rows[0].sla_target_hours);
    revisionSla = rows[0].revision_sla_target_hours === null ? null : Number(rows[0].revision_sla_target_hours);
    ownerAm = rows[0].assigned_am_id ?? '';
  } else {
    const rows = await sql<
      { assigned_division: string; status: string; sla_target_hours: string | null; assigned_am_id: string | null }[]
    >`
      select b.assigned_division, b.status, b.sla_target_hours,
             private.brief_owner_am(b.id) as assigned_am_id
        from briefs b
       where b.id = ${id}`;
    if (rows.length === 0) {
      throw new NotFoundError();
    }
    division = rows[0].assigned_division;
    status = rows[0].status;
    sla = rows[0].sla_target_hours === null ? null : Number(rows[0].sla_target_hours);
    ownerAm = rows[0].assigned_am_id ?? '';
  }
  if (!canViewTask(actor, ownerAm, division)) {
    throw new ForbiddenError(MSG_TASK_VIEW_FORBIDDEN);
  }
  const entries = await sql<{ action: string; created_at: Date }[]>`
    select action, created_at from private.task_transisi(${src.entityType}, ${[id]}) order by log_id asc`;
  const evs: Transition[] = [];
  for (const e of entries) {
    const to = transitionTarget(e.action);
    if (to !== null) {
      evs.push({ to, at: e.created_at });
    }
  }
  const m = computeMetrics(evs, sla, revisionSla);
  return { briefId: id, status, ...m };
}
