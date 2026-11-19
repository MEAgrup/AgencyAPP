// Typed wrapper over lib/api.ts for Module 7 (Creative Workspace) endpoints.
//
// Per fe_briefs/m7.md, M7 is SPLIT across two backend packages/routers that the
// Creative FE workspace must both call for one full Asset lifecycle:
//   - module7_creative (creative_handlers.go / asset.go / review.go / hours.go /
//     daily_output.go / reminder.go): the Asset ENTITY — create/list/get, AM-side
//     review/approve/request-revision, Hours Logged, Daily Output, reminder scan.
//   - module12_task (task_handlers.go / task.go / block.go / metrics.go): the
//     Asset EXECUTION edges (start/submit/rework/resume/assign-pic/sla/
//     revision-sla/block-request/block-decide/metrics) that PIC & SPV/Lead use to
//     actually run the revision loop. Without these the loop cannot be driven
//     from FE (AM can only approve/request-revision; PIC does the work).
//
// Shapes mirror the backend structs EXACTLY as documented in m7.md (json tags
// read from source, not invented). Per house convention (CONVENTIONS.md §8),
// this module's lib file owns its own copy of shared-shape entities (Brief,
// TransitionResult, etc.) rather than importing another module's lib file —
// same pattern already used between lib/account.ts and lib/tasks.ts.
//
// Money-ish raw numbers (attributed_gmv) are NOT pre-formatted by the backend
// (asset.go says it's a bare *float64) — format with lib/money.ts in the page.
// Everything else here is either a plain string/number/bool or a pre-formatted
// display string explicitly called out below (e.g. Metrics.*_display).

import { api } from '@/lib/api';
import type { AuditEntry, Role } from '@/lib/types';

// ---------------------------------------------------------------------------
// Entity shapes
// ---------------------------------------------------------------------------

// module6_account.Brief (borrowed read — GET /briefs/{id} is called out narratively
// in m7.md §4 point 2: FE needs quantity_target for the "N dari M dibuat" progress
// bar, since that field lives on Brief, not Asset). Shape mirrors lib/account.ts's
// Brief / lib/tasks.ts's Brief (same backend struct), duplicated locally per
// house convention rather than cross-importing another module's lib file.
// Rumahnya `@/lib/brief` sejak 2026-09-08. Bentuk lama di berkas ini KETINGGALAN
// tujuh field (A-req-1/2/3 + dua kolom tahapan M16): halaman Creative membacanya
// sebagai `undefined` sementara `shape-parity` tetap hijau, karena parity hanya
// mengenal bentuk `account.ts`. Itu persis kelas cacat yang penyatuan ini tutup.
import type { Brief } from '@/lib/brief';
export type { Brief };

// module7_creative.Asset (asset.go:141-156). Pointer/omitempty fields are
// optional — they can be ABSENT from JSON (not null) when unset.
export interface Asset {
  id: string;
  brief_id: string;
  asset_type: string;
  sequence_no: number;
  assigned_pic?: string;
  output_link?: string;
  status: string;
  sla_target_hours?: number;
  revision_sla_target_hours?: number;
  hours_logged?: number;
  attributed_gmv?: number;
  revision_count: number;
  revision_flagged: boolean;
  created_by: string;
  created_at: string;
}

// module7_creative.daily_output.go:78-85
export interface DailyOutputEntry {
  output_id: number;
  pic: string;
  output_unit_type: string;
  asset_id: string;
  brief_id: string;
  client_id: string;
  transition: string;
  timestamp: string;
  date_wib: string;
  locked: boolean;
}

export interface DailyOutputDay {
  pic: string;
  date_wib: string;
  locked: boolean;
  total: number;
  approved_count: number;
  entries: DailyOutputEntry[];
}

// module12_task/metrics.go:45-69. ALL fields present (no omitempty on the
// pointers) — a null metric arrives as JSON `null`, unlike the Asset entity's
// omitempty convention. *_display strings are PRE-FORMATTED ("85.42%" | "N/A" |
// "—") — render verbatim, never reformat or recompute.
export interface Metrics {
  brief_id: string; // NB: this is actually the Asset id per m7.md note
  status: string;
  sla_target_hours: number | null;
  turnaround_hours: number | null;
  revision_turnaround_hours: number | null;
  speed_score_pct: number | null;
  speed_score_display: string;
  revision_sla_target_hours: number | null;
  revision_speed_score_pct: number | null;
  revision_speed_score_display: string;
  revision_count: number;
  revision_flagged: boolean;
  approved_at: string | null;
  approved_period_wib: string;
}

// module12_task/block.go:26-35
export interface BlockRequest {
  id: string;
  entity_id: string;
  reason: string;
  status: string;
  requested_by: string;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

// Transition bodies are `{ok, from, to}` (apps/api http.ts transitionResponse).
// Used by review/approve/request-revision/start/submit/rework/resume; read them
// through lib/transition.ts, which also tolerates the retired Go casing.
import type { TransitionResult } from '@/lib/transition';
export type { TransitionResult };

export interface HoursResult {
  id: string;
  hours_logged: number;
}

export interface AssignPICResult {
  id: string;
  assigned_pic: string;
}

export interface SLAResult {
  id: string;
  sla_target_hours: number;
}

export interface RevisionSLAResult {
  id: string;
  revision_sla_target_hours: number;
}

export interface BlockDecisionResult {
  id: string;
  request_id: string;
  status: string;
}

export interface ReminderScanResult {
  reminders_sent: number;
}

// ---------------------------------------------------------------------------
// Const enums (verbatim BI strings, STATE_MACHINES §7 / m7.md §2) — do not rename.
// ---------------------------------------------------------------------------

export const ASSET_STATUSES = [
  '[To Do]',
  '[In Progress]',
  '[Submitted]',
  '[In Review]',
  '[Approved]',
  '[Revision Requested]',
  '[Blocked]',
] as const;

export const ASSET_SUBMITTED = '[Submitted]';
export const ASSET_IN_REVIEW = '[In Review]';

// ---------------------------------------------------------------------------
// Role helpers — UX gating ONLY (CLAUDE.md #6). Server is always the final
// authority; these merely hide/disable controls a role clearly cannot use.
// Duplicated locally per house convention (mirrors lib/account.ts's helpers).
// ---------------------------------------------------------------------------

export function isDirector(role: Role | null): boolean {
  return !!role?.director;
}

/** OD is read-only across every M7/M12 write endpoint — hide all action buttons. */
export function isODOnly(role: Role | null): boolean {
  return !!role?.od && !role?.director;
}

/**
 * The CDPS division string, verbatim from `role_mappings` (domain
 * `creative.CREATIVE_DIVISION`). Exported because the PIC picker asks the server
 * for this division by name — a typo there yields an empty dropdown, not an error.
 */
export const CREATIVE_DIVISION = 'Creative';

export function isCreativeDivision(role: Role | null): boolean {
  // Backend sends Role.Division verbatim from role_mappings — canonical value is
  // capitalized "Creative" (module7_creative/asset.go:42), case-sensitive.
  return !!role && role.division === CREATIVE_DIVISION;
}

export function isCreativeLead(role: Role | null): boolean {
  return isCreativeDivision(role) && role?.level === 'lead';
}

export function isCreativeStaff(role: Role | null): boolean {
  return isCreativeDivision(role) && role?.level === 'staff';
}

export function isAccountRole(role: Role | null): boolean {
  // Canonical backend value is "Account" (module6_account/account.go:39), case-sensitive.
  return !!role && role.division === 'Account';
}

// ---------------------------------------------------------------------------
// module7_creative — Asset entity + AM review + Hours + Daily Output + reminders
// ---------------------------------------------------------------------------

/**
 * One fan-out line: how many units of the Brief go to which PIC (M7 §3 Rule 4).
 * `assigned_pic` omitted = self-claim for Creative staff / general queue for a lead.
 */
export interface AssetAssignmentInput {
  assigned_pic?: string;
  quantity: number;
  /** Instruksi khusus PIC baris ini (Leader saja; butuh assigned_pic). */
  instruksi?: string | null;
  /** Due date khusus PIC baris ini, YYYY-MM-DD (Leader saja; butuh assigned_pic). */
  due_date?: string | null;
}

/**
 * Fan out a Brief by quantity per PIC — "10 video ke A, 10 ke B", or all of them
 * to one person. Sequence #s are allocated server-side from the Brief's free
 * slots, and the batch is all-or-nothing.
 */
export function createAssetBatch(briefId: string, rows: AssetAssignmentInput[]): Promise<{ data: Asset[] }> {
  return api.post<{ data: Asset[] }>(`/briefs/${briefId}/assets/batch`, { rows });
}

/**
 * Instruksi + due date PER PIC pada sebuah Brief (permintaan Creative
 * 2026-11-19). Leader/AM/OD/Director menerima semua PIC; staff hanya miliknya.
 * `due_date` = due date efektif (khusus PIC, kalau tidak Due Date Brief).
 */
export interface PicInstruksi {
  brief_id: string;
  pic_employee_id: string;
  pic_nama: string;
  instruksi: string | null;
  pic_due_date: string | null;
  brief_due_date: string | null;
  due_date: string | null;
  updated_by: string;
  updated_at: string;
}

export function listPicInstruksi(briefId: string): Promise<{ data: PicInstruksi[] }> {
  return api.get<{ data: PicInstruksi[] }>(`/briefs/${briefId}/pic-instruksi`);
}

/** Badan PUT /briefs/{id}/pic-instruksi. Kosongkan keduanya = kembali ke brief umum. */
export interface PicInstruksiInput {
  pic_employee_id: string;
  instruksi: string | null;
  due_date: string | null;
}

/** Leader Creative / Director: tulis atau revisi instruksi + due date satu PIC. */
export function setPicInstruksi(briefId: string, body: PicInstruksiInput): Promise<PicInstruksi> {
  return api.put<PicInstruksi>(`/briefs/${briefId}/pic-instruksi`, body);
}

export function listBriefAssets(briefId: string): Promise<{ data: Asset[] }> {
  return api.get<{ data: Asset[] }>(`/briefs/${briefId}/assets`);
}

// ---------------------------------------------------------------------------
// Diagnosis rollup Brief (B-1a) — kenapa Brief ini belum bergerak.
//
// `GET /briefs/{id}/rollup`. Semuanya turunan, nol yang disimpan, dan nol efek
// samping — aman dipanggil setiap kali halaman dimuat.
// ---------------------------------------------------------------------------

/** Sebab tunggal yang paling menghalangi rollup sebuah Brief. */
export type RollupBlocker =
  | 'selesai'
  | 'nol_unit'
  | 'unit_belum_lengkap'
  | 'di_luar_rantai'
  | 'menunggu_dependency'
  | 'menunggu_pekerjaan';

/** Diagnosis rollup satu Brief — setiap kunci selalu ada. */
export interface BriefRollupDiagnosis {
  brief_id: string;
  status: string;
  created: number;
  target: number;
  done: number;
  blocker: RollupBlocker;
  rollup_target: string;
}

export function getBriefRollup(briefId: string): Promise<BriefRollupDiagnosis> {
  return api.get<BriefRollupDiagnosis>(`/briefs/${briefId}/rollup`);
}

/**
 * Kalimat yang dibaca orangnya. Dipisah dari komponen supaya bisa diuji, dan
 * ditulis SEBAGAI SEBAB + AKIBAT: "belum lengkap" saja tidak memberi tahu
 * kenapa statusnya tidak bergerak, dan itulah keluhannya (Account #3 & #4).
 *
 * `null` untuk `selesai` — supaya pemanggil tidak bisa merender kotak kosong.
 */
export function pesanBlocker(d: BriefRollupDiagnosis, satuan = 'unit'): string | null {
  const sisa = Math.max(0, d.target - d.created);
  switch (d.blocker) {
    case 'selesai':
      return null;
    case 'nol_unit':
      return `Belum ada ${satuan} sama sekali untuk Brief ini, jadi statusnya belum bisa bergerak. Target: ${d.target}.`;
    case 'unit_belum_lengkap':
      return (
        `Status Brief tidak akan tertutup sebelum SELURUH ${d.target} ${satuan} dibuat — ` +
        `${sisa} lagi belum ada (${d.done} dari ${d.created} yang sudah dibuat selesai). ` +
        `Menyelesaikan yang ada saja tidak menggerakkan statusnya.`
      );
    case 'di_luar_rantai':
      return (
        `Status Brief (${d.status}) berada di luar rantai rollup, jadi rollup-nya BERHENTI PERMANEN — ` +
        `tidak ada peristiwa ${satuan} yang akan memperbaikinya. Perlu tindakan AM/SPV.`
      );
    case 'menunggu_dependency':
      return (
        `Seluruh ${d.target} ${satuan} sudah selesai, tapi Brief ini menunggu Blocking Dependency (M11) ` +
        `yang sumbernya belum selesai. Statusnya akan menutup sendiri begitu sumbernya tutup.`
      );
    case 'menunggu_pekerjaan':
      return `${d.done} dari ${d.target} ${satuan} selesai — sisanya masih dikerjakan.`;
  }
}

// ---------------------------------------------------------------------------
// Aset [Approved] milik satu klien (B-5 / K-3) — sumber data `AssetPicker`.
//
// Sampai B-5, halaman kampanye Ads meminta Advertiser MENGETIK `AST-202607-0001`
// dari ingatan, dan tidak ada satu pun cara untuk menemukannya: nol endpoint
// daftar, dan `creative.canSeeAsset` menolak divisi Ads sama sekali sehingga
// menebak ID yang benar pun tetap 403.
// ---------------------------------------------------------------------------

/** Satu baris pilihan di picker aset (`GET /clients/{id}/assets`). */
export interface ClientAssetOption {
  id: string; // AST-
  brief_id: string; // Brief Creative asalnya
  brief_title: string;
  asset_type: string;
  sequence_no: number;
  output_link: string;
  /** Waktu disetujui, diturunkan dari audit log — `null` hanya untuk baris pra-log. */
  approved_at: string | null;
}

/**
 * Aset `[Approved]` milik satu klien, approval terbaru lebih dulu.
 *
 * `sourceBriefId` menyempitkan ke SATU Brief Creative sumber (K-3: brief Ads
 * menunjuk brief Creative asalnya, kolom `briefs.source_creative_brief_id`).
 * Kosong ⇒ seluruh aset `[Approved]` milik klien itu — fallback ini disengaja:
 * picker yang menyempit lalu diam-diam kosong lebih buruk daripada picker lebar.
 */
export function listClientApprovedAssets(
  clientId: string,
  sourceBriefId?: string,
): Promise<{ data: ClientAssetOption[] }> {
  const q = sourceBriefId ? `?source_brief=${encodeURIComponent(sourceBriefId)}` : '';
  return api.get<{ data: ClientAssetOption[] }>(`/clients/${clientId}/assets${q}`);
}

// ---------------------------------------------------------------------------
// Submit Output Massal (C2/C3, Revisi Sales/Creative/Performa) — submit/start
// many Assets of one Brief at once, replacing one window.prompt per Asset.
// ---------------------------------------------------------------------------

/** One requested line: an Asset id + (submit only) its output link. */
export interface AssetExecLine {
  asset_id: string;
  output_link?: string;
}

/** One row's verdict in a batch report — every key always present. */
export interface AssetExecRowResult {
  row_number: number;
  asset_id: string;
  sequence_no: number;
  applied: boolean;
  from_status: string;
  to_status: string;
  reason: string;
}

/** The full report of one submit-batch/start-batch/review-batch/approve-batch call. */
export interface AssetExecBatchReport {
  applied: number;
  rejected: number;
  brief_id: string;
  brief_status: string;
  rows: AssetExecRowResult[];
  rejections: AssetExecRowResult[];
}

/** Submit many [In Progress] Assets to [Submitted] at once. All-or-nothing —
 *  see AssetExecBatchReport.rejections for what to fix and resubmit. */
export function submitAssetBatch(briefId: string, lines: AssetExecLine[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/submit-batch`, { rows: lines });
}

/** Start many [To Do] Assets ([In Progress]) at once — a separate action from
 *  submit (Turnaround/Speed Score depend on the two timestamps staying distinct). */
export function startAssetBatch(briefId: string, assetIds: string[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/start-batch`, {
    rows: assetIds.map((asset_id) => ({ asset_id })),
  });
}

// ---------------------------------------------------------------------------
// Review & Approve Massal (C4, Revisi Sales/Creative/Performa) — the AM's side
// of the batch screen: review many [Submitted] Assets, approve many
// [In Review] Assets, one screen instead of one window.prompt per Asset.
// ---------------------------------------------------------------------------

/** Review many [Submitted] Assets ([In Review]) at once. All-or-nothing. */
export function reviewAssetBatch(briefId: string, assetIds: string[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/review-batch`, {
    rows: assetIds.map((asset_id) => ({ asset_id })),
  });
}

/** Approve many [In Review] Assets ([Approved]) at once — a separate door from
 *  review (§4 Flow 3: review and approve are distinct actions). All-or-nothing. */
export function approveAssetBatch(briefId: string, assetIds: string[]): Promise<AssetExecBatchReport> {
  return api.post<AssetExecBatchReport>(`/briefs/${briefId}/assets/approve-batch`, {
    rows: assetIds.map((asset_id) => ({ asset_id })),
  });
}

/** distributeLinks' result: what actually landed on rows, and what didn't fit. */
export interface DistributeLinksResult {
  /** Up to `rowCount` links, in paste order — index i goes to submittable row i. */
  links: string[];
  /** Total non-blank lines found in the pasted text. */
  totalPasted: number;
  /** How many pasted links had no row left to go to (`totalPasted - links.length`, floored at 0). */
  leftover: number;
}

/**
 * distributeLinks (C3) splits pasted text into one link per line — trimmed,
 * blank lines dropped, capped at `rowCount` — so pasting 30 links into a
 * textarea fills 30 submit rows in one paste instead of one field at a time.
 * Pure and DOM-free on purpose: this repo tests UI logic this way (no jsdom
 * dependency), not by simulating the paste event itself.
 */
export function distributeLinks(pasted: string, rowCount: number): DistributeLinksResult {
  const all = pasted
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const links = all.slice(0, Math.max(0, rowCount));
  return { links, totalPasted: all.length, leftover: Math.max(0, all.length - rowCount) };
}

// module7_creative.MyAssetQueueItem — the personal Asset queue (M7 §3 Rule 2:
// "all Assets assigned to them, across all Briefs/clients, sorted by due date").
// due_date / sla_* arrive as JSON `null` when unset (not omitted) — this is a
// list read-model, not the Asset entity's omitempty shape.
export interface MyAssetQueueItem {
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
  /** Due date EFEKTIF: due date khusus PIC dari Leader bila ada, kalau tidak Due Date Brief. */
  due_date: string | null;
  brief_due_date: string | null;
  /** null ⇒ ikut Due Date Brief. */
  pic_due_date: string | null;
  /** Instruksi khusus untuk saya dari Leader; null ⇒ tidak ada. */
  pic_instruksi: string | null;
  sla_target_hours: number | null;
  revision_sla_target_hours: number | null;
  created_at: string;
}

/**
 * The caller's personal Asset queue across every Brief/client (M7 §3 Rule 2).
 * Self-scoped server-side — always returns only the logged-in PIC's own Assets.
 */
export function listMyAssets(): Promise<{ data: MyAssetQueueItem[] }> {
  return api.get<{ data: MyAssetQueueItem[] }>('/assets/mine');
}

export function getAsset(id: string): Promise<Asset> {
  return api.get<Asset>(`/assets/${id}`);
}

// GET /briefs/{id} — borrowed M6 read, explicitly sanctioned by m7.md §4 point 2
// (FE needs quantity_target for the Brief -> Asset breakdown progress bar).
export function getBrief(id: string): Promise<Brief> {
  return api.get<Brief>(`/briefs/${id}`);
}

export function reviewAsset(id: string): Promise<TransitionResult> {
  return api.post<TransitionResult>(`/assets/${id}/review`);
}

export function approveAsset(id: string): Promise<TransitionResult> {
  return api.post<TransitionResult>(`/assets/${id}/approve`);
}

export function requestAssetRevision(id: string, feedback: string): Promise<TransitionResult> {
  return api.post<TransitionResult>(`/assets/${id}/request-revision`, { feedback });
}

export function logHours(id: string, hours: number): Promise<HoursResult> {
  return api.post<HoursResult>(`/assets/${id}/hours`, { hours });
}

export function getDailyOutput(picId: string, date?: string): Promise<DailyOutputDay> {
  const q = date ? `?date=${encodeURIComponent(date)}` : '';
  return api.get<DailyOutputDay>(`/daily-output/${encodeURIComponent(picId)}${q}`);
}

export function scanAssetReminders(): Promise<ReminderScanResult> {
  return api.post<ReminderScanResult>('/assets/reminders/scan');
}

// GET /api/v1/audit?entity_type=asset&entity_id={id} — generic audit endpoint
// (m7.md §2 + §6.7): NOT gated per-entity like GetAsset/ListBriefAssets, only
// requires login. Used to surface Revision Feedback (not a Asset column — only
// in the audit log, action == "revision_feedback", after.feedback) and, as a
// fallback heuristic, to detect an unresolved block-request for this Asset
// (m7.md §5: no GET list endpoint exists for pending block requests).
// Response envelope assumed `{data: AuditEntry[]}` to match every other list
// endpoint's convention in this codebase; not explicitly pinned down in m7.md.
export function getAssetAudit(assetId: string): Promise<{ data: AuditEntry[] }> {
  return api.get<{ data: AuditEntry[] }>(`/audit?entity_type=asset&entity_id=${encodeURIComponent(assetId)}`);
}

/** Latest revision feedback text (if any) recorded in the audit trail for this Asset. */
export function latestRevisionFeedback(audit: AuditEntry[]): { feedback: string; actor: string; at: string } | null {
  let latest: { feedback: string; actor: string; at: string } | null = null;
  for (const entry of audit) {
    if (entry.action !== 'revision_feedback') continue;
    const after = entry.after_json;
    const feedback =
      after && typeof after === 'object' && typeof (after as Record<string, unknown>).feedback === 'string'
        ? ((after as Record<string, unknown>).feedback as string)
        : null;
    if (!feedback) continue;
    latest = { feedback, actor: entry.actor_employee_id, at: entry.created_at };
  }
  return latest;
}

// ---------------------------------------------------------------------------
// Pending block-request heuristic (duplicated locally per house convention —
// see lib/block-requests.ts for the original pattern this mirrors). Scans the
// audit trail for a block-request action not yet followed by an approve/reject
// action referencing the same request id.
// ---------------------------------------------------------------------------

const BLOCK_ID_KEYS = ['request_id', 'block_request_id', 'req_id', 'id'];

function extractBlockId(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as Record<string, unknown>;
  for (const key of BLOCK_ID_KEYS) {
    const value = obj[key];
    if (typeof value === 'string' || typeof value === 'number') return String(value);
  }
  return null;
}

function isBlockRequestAction(action: string): boolean {
  const a = action.toLowerCase();
  return a.includes('block') && a.includes('request') && !a.includes('approve') && !a.includes('reject');
}

function isBlockDecisionAction(action: string): boolean {
  const a = action.toLowerCase();
  return a.includes('block') && (a.includes('approve') || a.includes('reject'));
}

export interface PendingAssetBlockRequest {
  id: string;
  requestedBy: string;
  requestedAt: string;
  reason: string;
}

export function findPendingBlockRequest(audit: AuditEntry[]): PendingAssetBlockRequest | null {
  const resolvedIds = new Set<string>();
  for (const entry of audit) {
    if (!isBlockDecisionAction(entry.action)) continue;
    const id = extractBlockId(entry.after_json) ?? extractBlockId(entry.before_json);
    if (id) resolvedIds.add(id);
  }

  let pending: PendingAssetBlockRequest | null = null;
  for (const entry of audit) {
    if (!isBlockRequestAction(entry.action)) continue;
    const id = extractBlockId(entry.after_json) ?? extractBlockId(entry.before_json);
    if (!id || resolvedIds.has(id)) continue;
    const after = entry.after_json;
    const reason =
      after && typeof after === 'object' && typeof (after as Record<string, unknown>).reason === 'string'
        ? ((after as Record<string, unknown>).reason as string)
        : '';
    pending = { id, requestedBy: entry.actor_employee_id, requestedAt: entry.created_at, reason };
  }
  return pending;
}

// ---------------------------------------------------------------------------
// module12_task — Asset execution edges (start/submit/rework/resume/assign-pic/
// sla/revision-sla/block-request/block-decide/metrics). Scoped to Asset only
// (no Brief-as-task branch here — that belongs to lib/tasks.ts's M12 workspace).
// ---------------------------------------------------------------------------

export function startAsset(id: string): Promise<TransitionResult> {
  return api.post<TransitionResult>(`/assets/${id}/start`);
}

// Submit REQUIRES output_link (m7.md §1.2 task.go:101).
export function submitAsset(id: string, outputLink: string): Promise<TransitionResult> {
  return api.post<TransitionResult>(`/assets/${id}/submit`, { output_link: outputLink });
}

export function reworkAsset(id: string): Promise<TransitionResult> {
  return api.post<TransitionResult>(`/assets/${id}/rework`);
}

export function resumeAsset(id: string): Promise<TransitionResult> {
  return api.post<TransitionResult>(`/assets/${id}/resume`);
}

export function assignAssetPic(id: string, picId: string): Promise<AssignPICResult> {
  return api.post<AssignPICResult>(`/assets/${id}/assign-pic`, { pic_id: picId });
}

export function setAssetSLA(id: string, hours: number): Promise<SLAResult> {
  return api.post<SLAResult>(`/assets/${id}/sla`, { hours });
}

export function setAssetRevisionSLA(id: string, hours: number): Promise<RevisionSLAResult> {
  return api.post<RevisionSLAResult>(`/assets/${id}/revision-sla`, { hours });
}

export function requestAssetBlock(id: string, reason: string): Promise<BlockRequest> {
  return api.post<BlockRequest>(`/assets/${id}/block-request`, { reason });
}

export function approveAssetBlock(id: string, reqId: string): Promise<BlockDecisionResult> {
  return api.post<BlockDecisionResult>(`/assets/${id}/block-requests/${reqId}/approve`);
}

export function rejectAssetBlock(id: string, reqId: string): Promise<BlockDecisionResult> {
  return api.post<BlockDecisionResult>(`/assets/${id}/block-requests/${reqId}/reject`);
}

export function getAssetMetrics(id: string): Promise<Metrics> {
  return api.get<Metrics>(`/assets/${id}/metrics`);
}

// ---------------------------------------------------------------------------
// Cross-module borrowed read used ONLY as the Creative workspace landing queue.
// GET /divisions/{division}/brief-queue is an M6-owned endpoint (not in m7.md's
// own endpoint table) — it is already reused across module lib files the same
// way (lib/account.ts and lib/tasks.ts both call it independently). m7.md §5
// itself names this exact workaround ("dari modul lain / M6") for the fact that
// M7 has NO dedicated queue/aggregate endpoint of its own. Flagged as a
// cross-module dependency in the build notes — not a fabricated endpoint.
// ---------------------------------------------------------------------------

export function listCreativeBriefQueue(): Promise<{ data: Brief[] }> {
  // Division segment must match backend allowedDivisions verbatim (case-sensitive
  // "Creative" — module6_account/strategy.go:51 / module7_creative/asset.go:42).
  return api.get<{ data: Brief[] }>('/divisions/Creative/brief-queue');
}

// PATCH is not exposed by lib/api.ts (only get/post/put/delete). M7 has no PATCH
// endpoint in scope today, so no local patch() helper is needed — kept out
// intentionally (see lib/clients.ts for the pattern if a future ticket adds one).

// ---------------------------------------------------------------------------
// Instruksi + due date per PIC (permintaan Creative 2026-11-19) — helper murni.
// ---------------------------------------------------------------------------

/** Pesan server yang sama (`creative.MSG_PIC_INSTRUKSI_BUTUH_PIC`), dicek lebih awal di form. */
export const MSG_PIC_INSTRUKSI_BUTUH_PIC = '[instruksi dan due date per PIC hanya dapat diisi bila PIC dipilih]';

/** Satu baris form Assign Team, apa adanya dari input. */
export interface AssignRowDraft {
  assigned_pic: string;
  quantity: string;
  instruksi: string;
  due_date: string;
}

/**
 * Baris form → badan batch. Instruksi/due date yang kosong TIDAK dikirim sama
 * sekali (kunci absen = "jangan sentuh instruksi PIC yang sudah ada"), supaya
 * meng-assign unit tambahan ke PIC yang sama tidak menghapus instruksinya.
 */
export function assignRowToInput(r: AssignRowDraft): AssetAssignmentInput {
  const out: AssetAssignmentInput = { assigned_pic: r.assigned_pic || undefined, quantity: Number(r.quantity) };
  const instruksi = r.instruksi.trim();
  const due = r.due_date.trim();
  if (instruksi !== '') out.instruksi = instruksi;
  if (due !== '') out.due_date = due;
  return out;
}

/** Instruksi/due date diisi tapi PIC kosong ⇒ pesan error baris; selain itu null. */
export function assignRowPicNoteError(r: AssignRowDraft): string | null {
  const adaCatatan = r.instruksi.trim() !== '' || r.due_date.trim() !== '';
  return adaCatatan && r.assigned_pic === '' ? MSG_PIC_INSTRUKSI_BUTUH_PIC : null;
}

/**
 * Label due date untuk PIC: due date khusus PIC bila Leader mengisinya, kalau
 * tidak Due Date Brief (fallback), kalau tidak '—'.
 */
export function dueDatePicLabel(x: { due_date: string | null; pic_due_date: string | null }): string {
  if (!x.due_date) return '—';
  return x.pic_due_date ? `${x.due_date} (khusus PIC)` : `${x.due_date} (Due Date Brief)`;
}
