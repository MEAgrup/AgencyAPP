// M21 Tugas Grok Bot (`GBT-`) — penghubung task + chat ke Grok Bot MEA.
//
// Spesifikasi: docs/prd/CDPS_Module21_Tugas_Grok_Bot.md (plan v4
// docs/plan/PLAN_TUGAS_GROK_BOT.md §7–§10). Pola: internaltask.ts.
//
// ---------------------------------------------------------------------------
// TIGA JALUR MASUK KE MODUL INI
// ---------------------------------------------------------------------------
//  1. User (JWT): create / list / get / draft* / kirimFeedback / terimaHasil /
//     batalkan / setMembers. Gerbang = PRD §6.1, cermin 1:1 RLS
//     `grok_tasks_select`.
//  2. Bot (MCP, service-role): toolGet / toolPostMessage / toolSubmitResult.
//     Otorisasi Bot = bearer server (route) + `run_id` HIDUP (gerbang di sini,
//     sekaligus heartbeat lease — plan §9).
//  3. Sistem: claimAndDispatch (pemicu kejadian) + sweep (cadangan per jam).
//     Webhook dikirim lewat port `send` yang diinjeksi — domain tidak pernah
//     memanggil `fetch` sendiri.
//
// URUTAN LOCK: selalu `grok_tasks` (FOR UPDATE) dulu, baru `grok_runs`.
// Satu-satunya pengecualian adalah klaim antrean (FOR UPDATE SKIP LOCKED pada
// run, tanpa lock tugas), yang tidak pernah menunggu lock lain.

import { bi, grokbot as core, ident, notification, page, permission, statemachine } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import * as keyset from './keyset';

export type Actor = permission.Actor;
export type GrokConfig = core.GrokConfig;

const GBT_PREFIX: ident.Prefix = 'GBT';
export const MACHINE = 'grok_task';
const ENTITY_TYPE = 'grok_task';
const TABLE = 'grok_tasks';

/** Aktor audit/notifikasi untuk edge SISTEM (tool call Bot, sweeper, dispatch). */
export const SISTEM = 'SISTEM';
/** `created_by` pesan yang ditulis Bot. */
export const BOT_AUTHOR = 'GROKBOT';
const SYSTEM_ACTOR: Actor = { employeeId: SISTEM, role: permission.makeRole({ director: true }) };

export const STATUS_ANTRE = '[Antre]';
export const STATUS_DIPROSES = '[Diproses]';
export const STATUS_MENUNGGU_USER = '[Menunggu User]';
export const STATUS_HASIL_SIAP = '[Hasil Siap]';
export const STATUS_REVISI = '[Revisi]';
export const STATUS_GAGAL = '[Gagal]';
export const STATUS_SELESAI = '[Selesai]';
export const STATUS_DIBATALKAN = '[Dibatalkan]';

export const STATUSES = [
  STATUS_ANTRE, STATUS_DIPROSES, STATUS_MENUNGGU_USER, STATUS_HASIL_SIAP,
  STATUS_REVISI, STATUS_GAGAL, STATUS_SELESAI, STATUS_DIBATALKAN,
] as const;

const TERMINAL = new Set<string>([STATUS_SELESAI, STATUS_DIBATALKAN]);
/** Status tempat tombol "Kirim feedback" aktif (PRD Rule 3). */
export const FEEDBACK_STATUSES = new Set<string>([STATUS_MENUNGGU_USER, STATUS_HASIL_SIAP, STATUS_GAGAL]);

const ACTIVE_RUN = ['antre', 'dikirim', 'berjalan'] as const;
const INFLIGHT_RUN = ['dikirim', 'berjalan'] as const;

// Pesan BI (PRD §5.1) — persis.
export const MSG_LINK_INVALID = core.MSG_LINK_INVALID;
export const MSG_BUKAN_PENULIS = '[hanya pembuat atau kolaborator tugas yang bisa menulis catatan]';
export const MSG_STATUS_KIRIM = '[kirim feedback hanya bisa saat status Menunggu User, Hasil Siap, atau Gagal]';
export const MSG_BATCH_KOSONG = '[minimal satu catatan feedback untuk dikirim]';
export const MSG_BUKAN_PEMBUAT_TERIMA = '[hanya pembuat tugas yang bisa menerima hasil]';
export const MSG_TERIMA_STATUS = '[hasil hanya bisa diterima saat status Hasil Siap]';
export const MSG_ALASAN_WAJIB = '[alasan pembatalan wajib diisi]';
export const MSG_TERMINAL = '[tugas sudah selesai atau dibatalkan]';
export const MSG_RUN_TIDAK_AKTIF = core.MSG_RUN_TIDAK_AKTIF;
export const MSG_KOLABORATOR_INVALID = '[kolaborator tidak valid — harus karyawan aktif]';

const MAX_LINKS = 20;
const MAX_MEMBERS = 20;

// ---------------------------------------------------------------------------
// Errors (nama dipetakan apps/api/src/lib/http.ts STATUS_BY_ERROR_NAME)
// ---------------------------------------------------------------------------
export class ValidationError extends Error {
  constructor(message: string = bi.INCOMPLETE_DATA) { super(message); this.name = 'GrokTaskValidationError'; }
}
export class ForbiddenError extends Error {
  constructor(message: string = bi.TRANSITION_ROLE_DENIED) { super(message); this.name = 'GrokTaskForbiddenError'; }
}
export class NotFoundError extends Error {
  constructor(message = 'tugas Grok Bot tidak ditemukan') { super(message); this.name = 'GrokTaskNotFoundError'; }
}
export class ConflictError extends Error {
  constructor(message: string = bi.TRANSITION_NOT_ALLOWED) { super(message); this.name = 'GrokTaskConflictError'; }
}
/** Tool call Bot ditolak: run mati / lease lewat / batas tool call. Kode MCP `run_tidak_aktif`. */
export class RunInactiveError extends Error {
  readonly kode: string;
  constructor(kode = 'run_tidak_aktif') { super(MSG_RUN_TIDAK_AKTIF); this.name = 'GrokRunInactiveError'; this.kode = kode; }
}

// ---------------------------------------------------------------------------
// Gerbang izin — PRD §6.1, cermin 1:1 `grok_tasks_select`.
// ---------------------------------------------------------------------------
interface Scope { createdBy: string; division: string; memberIds: readonly string[] }

function isExternal(a: Actor): boolean {
  return permission.isVendorActor(a) || permission.isClientContactActor(a);
}

/** canView: OD/Director ∨ lead divisi beku ∨ pembuat ∨ kolaborator. */
export function canView(a: Actor, t: Scope): boolean {
  if (isExternal(a)) return false;
  if (permission.canReadDivision(a, t.division) && (permission.canReadAll(a) || t.division !== '')) return true;
  return a.employeeId === t.createdBy || t.memberIds.includes(a.employeeId);
}

/** canWriteFeedback: pembuat ∨ kolaborator. Lead divisi TIDAK otomatis (K-3). OD murni tidak menulis. */
export function canWriteFeedback(a: Actor, t: Scope): boolean {
  if (isExternal(a) || !permission.canWrite(a)) return false;
  return a.employeeId === t.createdBy || t.memberIds.includes(a.employeeId);
}

/** canAccept: pembuat saja. */
export function canAccept(a: Actor, t: Scope): boolean {
  return !isExternal(a) && permission.canWrite(a) && a.employeeId === t.createdBy;
}

/** canCancel: pembuat ∨ isLead(divisi beku) — Director selalu. */
export function canCancel(a: Actor, t: Scope): boolean {
  if (isExternal(a) || !permission.canWrite(a)) return false;
  if (a.employeeId === t.createdBy) return true;
  return t.division !== '' ? permission.isSpv(a, t.division) : a.role.director;
}

/** canManageMembers: pembuat saja. */
export function canManageMembers(a: Actor, t: Scope): boolean {
  return !isExternal(a) && permission.canWrite(a) && a.employeeId === t.createdBy;
}

/** canCreate: karyawan dengan hak tulis (OD murni & aktor eksternal ditolak). */
export function canCreate(a: Actor): boolean {
  return !isExternal(a) && permission.canWrite(a) && a.employeeId !== '';
}

// ---------------------------------------------------------------------------
// Read model
// ---------------------------------------------------------------------------
export interface GrokTask {
  id: string;
  judul: string;
  instruksi: string;
  status: string;
  createdBy: string;
  pembuatNama: string | null;
  division: string;
  runSeq: number;
  pesanSeq: number;
  batchSeq: number;
  revisiKe: number;
  hasilVersi: number;
  hasilDiterimaVersi: number | null;
  dimulaiPada: Date | null;
  hasilSiapPada: Date | null;
  selesaiPada: Date | null;
  dibatalkanPada: Date | null;
  gagalPada: Date | null;
  alasanPembatalan: string;
  alasanGagal: string;
  jumlahDraft: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface GrokLink { urutan: number; url: string; label: string }
export interface GrokMember { employeeId: string; nama: string | null; addedBy: string; createdAt: Date }
export interface GrokDraft { id: number; isi: string; createdBy: string; createdAt: Date; updatedAt: Date }
export interface GrokMessage {
  seq: number;
  runId: string | null;
  batchNo: number | null;
  peran: 'user' | 'bot' | 'sistem';
  jenis: string;
  isi: string;
  createdBy: string;
  createdAt: Date;
}
export interface GrokResult {
  versi: number;
  runId: string;
  ringkasan: string;
  markdown: string;
  linkArtefak: string | null;
  createdAt: Date;
}
export interface GrokRun {
  id: string;
  runNo: number;
  event: 'brief' | 'feedback';
  batchNo: number | null;
  attempt: number;
  status: string;
  leaseUntil: Date | null;
  dispatchedAt: Date | null;
  dispatchHttpStatus: number | null;
  dispatchError: string | null;
  startedAt: Date | null;
  lastHeartbeatAt: Date | null;
  toolCalls: number;
  finishedAt: Date | null;
  finishReason: string | null;
  createdAt: Date;
}
export interface GrokPermissions {
  tulisCatatan: boolean;
  kirimFeedback: boolean;
  terima: boolean;
  batal: boolean;
  kelolaKolaborator: boolean;
}
export interface GrokTaskDetail {
  task: GrokTask;
  links: GrokLink[];
  members: GrokMember[];
  results: GrokResult[];
  runs: GrokRun[];
  izin: GrokPermissions;
}

type Row = Record<string, unknown>;
const TASK_COLS = `t.id, t.judul, t.instruksi, t.status, t.created_by, e.nama as pembuat_nama, t.division,
  t.run_seq, t.pesan_seq, t.batch_seq, t.revisi_ke, t.hasil_versi, t.hasil_diterima_versi,
  t.dimulai_pada, t.hasil_siap_pada, t.selesai_pada, t.dibatalkan_pada, t.gagal_pada,
  t.alasan_pembatalan, t.alasan_gagal, t.created_at, t.updated_at,
  (select count(*) from grok_task_drafts d where d.task_id = t.id)::int as jumlah_draft`;

function d(v: unknown): Date | null { return v == null ? null : new Date(v as string); }

function toTask(r: Row): GrokTask {
  return {
    id: r.id as string,
    judul: r.judul as string,
    instruksi: r.instruksi as string,
    status: r.status as string,
    createdBy: r.created_by as string,
    pembuatNama: (r.pembuat_nama as string | null) ?? null,
    division: r.division as string,
    runSeq: Number(r.run_seq),
    pesanSeq: Number(r.pesan_seq),
    batchSeq: Number(r.batch_seq),
    revisiKe: Number(r.revisi_ke),
    hasilVersi: Number(r.hasil_versi),
    hasilDiterimaVersi: r.hasil_diterima_versi == null ? null : Number(r.hasil_diterima_versi),
    dimulaiPada: d(r.dimulai_pada),
    hasilSiapPada: d(r.hasil_siap_pada),
    selesaiPada: d(r.selesai_pada),
    dibatalkanPada: d(r.dibatalkan_pada),
    gagalPada: d(r.gagal_pada),
    alasanPembatalan: r.alasan_pembatalan as string,
    alasanGagal: r.alasan_gagal as string,
    jumlahDraft: Number(r.jumlah_draft ?? 0),
    createdAt: new Date(r.created_at as string),
    updatedAt: new Date(r.updated_at as string),
  };
}

function toRun(r: Row): GrokRun {
  return {
    id: r.id as string,
    runNo: Number(r.run_no),
    event: r.event as 'brief' | 'feedback',
    batchNo: r.batch_no == null ? null : Number(r.batch_no),
    attempt: Number(r.attempt),
    status: r.status as string,
    leaseUntil: d(r.lease_until),
    dispatchedAt: d(r.dispatched_at),
    dispatchHttpStatus: r.dispatch_http_status == null ? null : Number(r.dispatch_http_status),
    dispatchError: (r.dispatch_error as string | null) ?? null,
    startedAt: d(r.started_at),
    lastHeartbeatAt: d(r.last_heartbeat_at),
    toolCalls: Number(r.tool_calls),
    finishedAt: d(r.finished_at),
    finishReason: (r.finish_reason as string | null) ?? null,
    createdAt: new Date(r.created_at as string),
  };
}

function toMessage(r: Row): GrokMessage {
  return {
    seq: Number(r.seq),
    runId: (r.run_id as string | null) ?? null,
    batchNo: r.batch_no == null ? null : Number(r.batch_no),
    peran: r.peran as GrokMessage['peran'],
    jenis: r.jenis as string,
    isi: r.isi as string,
    createdBy: r.created_by as string,
    createdAt: new Date(r.created_at as string),
  };
}

function toResult(r: Row): GrokResult {
  return {
    versi: Number(r.versi),
    runId: r.run_id as string,
    ringkasan: r.ringkasan as string,
    markdown: r.markdown as string,
    linkArtefak: (r.link_artefak as string | null) ?? null,
    createdAt: new Date(r.created_at as string),
  };
}

async function selectTask(q: Queryable, id: string, lock = false): Promise<GrokTask | null> {
  const rows = lock
    ? await q<Row[]>`select ${q.unsafe(TASK_COLS)} from grok_tasks t left join employees e on e.employee_id = t.created_by
                       where t.id = ${id} for update of t`
    : await q<Row[]>`select ${q.unsafe(TASK_COLS)} from grok_tasks t left join employees e on e.employee_id = t.created_by
                       where t.id = ${id}`;
  return rows.length === 0 ? null : toTask(rows[0]);
}

async function memberIds(q: Queryable, id: string): Promise<string[]> {
  const rows = await q<{ employee_id: string }[]>`select employee_id from grok_task_members where task_id = ${id} order by employee_id`;
  return rows.map((r) => r.employee_id);
}

async function loadScoped(q: Queryable, actor: Actor, id: string, lock = false): Promise<{ task: GrokTask; scope: Scope }> {
  const task = await selectTask(q, id, lock);
  if (!task) throw new NotFoundError();
  const scope: Scope = { createdBy: task.createdBy, division: task.division, memberIds: await memberIds(q, id) };
  if (!canView(actor, scope)) throw new ForbiddenError();
  return { task, scope };
}

function permissionsFor(actor: Actor, task: GrokTask, scope: Scope): GrokPermissions {
  const open = !TERMINAL.has(task.status);
  const writer = canWriteFeedback(actor, scope);
  return {
    tulisCatatan: open && writer,
    kirimFeedback: open && writer && FEEDBACK_STATUSES.has(task.status),
    terima: canAccept(actor, scope) && task.status === STATUS_HASIL_SIAP,
    batal: open && canCancel(actor, scope),
    kelolaKolaborator: open && canManageMembers(actor, scope),
  };
}

// ---------------------------------------------------------------------------
// Helpers transaksi
// ---------------------------------------------------------------------------
function fromEngine(res: statemachine.TransitionResult): never {
  if (res.ok) throw new ConflictError();
  throw res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
}

async function transition(tx: TransactionSql, id: string, to: string, actor: Actor): Promise<void> {
  const res = await statemachine.transition(executors(tx).sm, {
    machine: MACHINE, entityType: ENTITY_TYPE, table: TABLE, entityId: id, to, actor,
  });
  if (!res.ok) fromEngine(res);
}

async function nextSeq(tx: TransactionSql, taskId: string): Promise<number> {
  const r = await tx<{ pesan_seq: number }[]>`update grok_tasks set pesan_seq = pesan_seq + 1 where id = ${taskId} returning pesan_seq`;
  return Number(r[0].pesan_seq);
}

async function insertMessage(
  tx: TransactionSql,
  m: { taskId: string; runId: string | null; batchNo: number | null; peran: GrokMessage['peran']; jenis: string; isi: string; clientMessageId?: string | null; createdBy: string },
  now: Date,
): Promise<number> {
  const seq = await nextSeq(tx, m.taskId);
  await tx`
    insert into grok_messages (task_id, seq, run_id, batch_no, peran, jenis, isi, client_message_id, created_by, created_at)
    values (${m.taskId}, ${seq}, ${m.runId}, ${m.batchNo}, ${m.peran}, ${m.jenis}, ${m.isi},
            ${m.clientMessageId ?? null}, ${m.createdBy}, ${now})`;
  return seq;
}

/** newRun: run `antre` baru (run_no = run_seq + 1). Partial UNIQUE menolak run aktif kedua. */
async function newRun(
  tx: TransactionSql, taskId: string, event: 'brief' | 'feedback', batchNo: number | null, attempt: number, now: Date,
): Promise<string> {
  const t = await tx<{ run_seq: number }[]>`update grok_tasks set run_seq = run_seq + 1 where id = ${taskId} returning run_seq`;
  try {
    const r = await tx<{ id: string }[]>`
      insert into grok_runs (task_id, run_no, event, batch_no, attempt, status, created_at)
      values (${taskId}, ${t[0].run_seq}, ${event}, ${batchNo}, ${attempt}, 'antre', ${now})
      returning id`;
    return r[0].id;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new ConflictError(MSG_STATUS_KIRIM);
    throw e;
  }
}

async function recipients(q: Queryable, taskId: string, createdBy: string): Promise<string[]> {
  return [createdBy, ...(await memberIds(q, taskId))];
}

async function emit(tx: TransactionSql, event: notification.EventType, task: { id: string; createdBy: string; division: string }): Promise<void> {
  await notification.emit(executors(tx).notify, {
    event, entityType: ENTITY_TYPE, entityId: task.id, actor: SISTEM,
    division: task.division, explicitRecipients: await recipients(tx, task.id, task.createdBy),
    deepLink: `/grok-bot/${task.id}`,
  });
}

async function audit(tx: TransactionSql, taskId: string, actor: string, action: string, before: unknown, after: unknown): Promise<void> {
  await executors(tx).audit.insertAudit({
    entityType: ENTITY_TYPE, entityId: taskId, actorEmployeeId: actor, action,
    beforeJson: before as never, afterJson: after as never, createdBy: actor,
  });
}

/** failTask: edge 8 → [Gagal] (SISTEM). Pemanggil sudah memegang lock tugas. */
async function failTask(tx: TransactionSql, task: GrokTask, alasan: string, now: Date): Promise<void> {
  await insertMessage(tx, { taskId: task.id, runId: null, batchNo: null, peran: 'sistem', jenis: 'sistem', isi: alasan, createdBy: SISTEM }, now);
  await tx`update grok_tasks set gagal_pada = ${now}, alasan_gagal = ${alasan} where id = ${task.id}`;
  await transition(tx, task.id, STATUS_GAGAL, SYSTEM_ACTOR);
  await emit(tx, notification.EVENTS.GrokGagal, task);
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------
export interface CreateInput {
  judul?: string;
  instruksi?: string;
  links?: { url?: string; label?: string }[];
  kolaborator?: string[];
}

async function validateMembers(q: Queryable, ids: readonly string[], exclude: string): Promise<string[]> {
  const uniq = [...new Set(ids.map((s) => (s ?? '').trim()).filter((s) => s !== '' && s !== exclude))];
  if (uniq.length > MAX_MEMBERS) throw new ValidationError(MSG_KOLABORATOR_INVALID);
  if (uniq.length === 0) return [];
  const rows = await q<{ employee_id: string }[]>`
    select employee_id from employees where employee_id in ${q(uniq)} and status_aktif = true`;
  if (rows.length !== uniq.length) throw new ValidationError(MSG_KOLABORATOR_INVALID);
  return uniq.sort();
}

/**
 * create: brief disubmit ⇒ tugas `[Antre]` + run `brief` antre. Pemanggil
 * (route) memanggil `claimAndDispatch` SETELAH commit — pemicu (a).
 */
export async function create(sql: Sql, actor: Actor, input: CreateInput, now = new Date()): Promise<GrokTask> {
  if (!canCreate(actor)) throw new ForbiddenError();
  const judul = (input.judul ?? '').trim();
  const instruksi = (input.instruksi ?? '').trim();
  if (judul === '' || instruksi === '') throw new ValidationError();
  const links = (input.links ?? []).map((l) => ({ url: (l?.url ?? '').trim(), label: (l?.label ?? '').trim() }))
    .filter((l) => l.url !== '' || l.label !== '');
  if (links.length > MAX_LINKS || links.some((l) => !core.isHttpUrl(l.url))) throw new ValidationError(MSG_LINK_INVALID);

  return withTransaction(sql, async (tx) => {
    const members = await validateMembers(tx, input.kolaborator ?? [], actor.employeeId);
    const ex = executors(tx);
    const id = await ex.ident.identNext(GBT_PREFIX, now);
    await tx`
      insert into grok_tasks (id, judul, instruksi, status, created_by, division, created_at, updated_at)
      values (${id}, ${judul}, ${instruksi}, ${STATUS_ANTRE}, ${actor.employeeId}, ${actor.role.division}, ${now}, ${now})`;
    let urutan = 0;
    for (const l of links) {
      urutan += 1;
      await tx`insert into grok_task_links (task_id, urutan, url, label, created_at) values (${id}, ${urutan}, ${l.url}, ${l.label}, ${now})`;
    }
    for (const m of members) {
      await tx`insert into grok_task_members (task_id, employee_id, added_by, created_at) values (${id}, ${m}, ${actor.employeeId}, ${now})`;
    }
    await newRun(tx, id, 'brief', null, 1, now);
    await audit(tx, id, actor.employeeId, 'grok_tugas_dibuat', null, {
      judul, division: actor.role.division, links: links.length, kolaborator: members, status: STATUS_ANTRE,
    });
    return (await selectTask(tx, id))!;
  });
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------
export interface ListFilter { status?: string; mine?: boolean }

/** list: tugas yang boleh dilihat aktor (scope di SQL, cermin RLS), terbaru dulu, keyset page. */
export async function list(
  sql: Queryable, actor: Actor, filter: ListFilter = {}, req: page.PageRequest | null = null,
): Promise<page.Page<GrokTask>> {
  if (isExternal(actor)) throw new ForbiddenError();
  const me = actor.employeeId;
  const readAll = permission.canReadAll(actor);
  const lead = actor.role.level === permission.LevelSpv && actor.role.division !== '';
  const own = sql`(t.created_by = ${me} or exists (select 1 from grok_task_members m where m.task_id = t.id and m.employee_id = ${me}))`;
  const scope = filter.mine ? own : readAll ? sql`true` : lead ? sql`(t.division = any(${permission.spvDivisions(actor)}::text[]) or ${own})` : own;
  const status = (filter.status ?? '').trim();
  const b = page.sqlBounds(req);
  const rows = await sql<(Row & page.CursorRow)[]>`
    select ${sql.unsafe(TASK_COLS)}, ${keyset.cursorAt(sql, 't')}
      from grok_tasks t left join employees e on e.employee_id = t.created_by
     where ${scope}
       and ${status === '' ? sql`true` : sql`t.status = ${status}`}
       and ${keyset.after(sql, 't', b)}
     order by t.created_at desc, t.id desc
     limit ${b.limit}::bigint`;
  return page.paginate(rows, req, toTask);
}

/** get: detail + izin aktor. */
export async function get(sql: Queryable, actor: Actor, id: string): Promise<GrokTaskDetail> {
  const { task, scope } = await loadScoped(sql, actor, id);
  const links = await sql<Row[]>`select urutan, url, label from grok_task_links where task_id = ${id} order by urutan`;
  const members = await sql<Row[]>`
    select m.employee_id, e.nama, m.added_by, m.created_at from grok_task_members m
      left join employees e on e.employee_id = m.employee_id where m.task_id = ${id} order by m.employee_id`;
  const results = await sql<Row[]>`select versi, run_id, ringkasan, markdown, link_artefak, created_at
      from grok_results where task_id = ${id} order by versi desc`;
  const runs = await sql<Row[]>`select * from grok_runs where task_id = ${id} order by run_no desc`;
  return {
    task,
    links: links.map((r) => ({ urutan: Number(r.urutan), url: r.url as string, label: r.label as string })),
    members: members.map((r) => ({
      employeeId: r.employee_id as string, nama: (r.nama as string | null) ?? null,
      addedBy: r.added_by as string, createdAt: new Date(r.created_at as string),
    })),
    results: results.map(toResult),
    runs: runs.map(toRun),
    izin: permissionsFor(actor, task, scope),
  };
}

/** listMessages: pesan dengan seq > afterSeq, urut seq. */
export async function listMessages(sql: Queryable, actor: Actor, id: string, afterSeq = 0): Promise<GrokMessage[]> {
  await loadScoped(sql, actor, id);
  const rows = await sql<Row[]>`select seq, run_id, batch_no, peran, jenis, isi, created_by, created_at
      from grok_messages where task_id = ${id} and seq > ${Math.max(0, Math.floor(afterSeq) || 0)} order by seq`;
  return rows.map(toMessage);
}

/** listDrafts: catatan draft (semua pembaca tugas boleh melihat). */
export async function listDrafts(sql: Queryable, actor: Actor, id: string): Promise<GrokDraft[]> {
  await loadScoped(sql, actor, id);
  const rows = await sql<Row[]>`select id, isi, created_by, created_at, updated_at from grok_task_drafts where task_id = ${id} order by id`;
  return rows.map(toDraft);
}

// ---------------------------------------------------------------------------
// Draft catatan (mutable, tanpa webhook)
// ---------------------------------------------------------------------------
function cleanIsi(isi: string | undefined): string {
  const s = (isi ?? '').trim();
  if (s === '' || s.length > core.LIMITS.isiMax) throw new ValidationError();
  return s;
}

async function writerGate(tx: TransactionSql, actor: Actor, id: string): Promise<GrokTask> {
  const { task, scope } = await loadScoped(tx, actor, id, true);
  if (!canWriteFeedback(actor, scope)) throw new ForbiddenError(MSG_BUKAN_PENULIS);
  if (TERMINAL.has(task.status)) throw new ConflictError(MSG_TERMINAL);
  return task;
}

export async function createDraft(sql: Sql, actor: Actor, id: string, isi: string, now = new Date()): Promise<GrokDraft> {
  const s = cleanIsi(isi);
  return withTransaction(sql, async (tx) => {
    await writerGate(tx, actor, id);
    const r = await tx<Row[]>`insert into grok_task_drafts (task_id, isi, created_by, created_at, updated_at)
        values (${id}, ${s}, ${actor.employeeId}, ${now}, ${now}) returning id, isi, created_by, created_at, updated_at`;
    return { id: Number(r[0].id), isi: s, createdBy: actor.employeeId, createdAt: now, updatedAt: now };
  });
}

export async function updateDraft(sql: Sql, actor: Actor, id: string, draftId: number, isi: string, now = new Date()): Promise<GrokDraft> {
  const s = cleanIsi(isi);
  return withTransaction(sql, async (tx) => {
    await writerGate(tx, actor, id);
    const r = await tx<Row[]>`update grok_task_drafts set isi = ${s}, updated_at = ${now}
        where id = ${draftId} and task_id = ${id} returning id, created_by, created_at`;
    if (r.length === 0) throw new NotFoundError('catatan tidak ditemukan');
    return { id: draftId, isi: s, createdBy: r[0].created_by as string, createdAt: new Date(r[0].created_at as string), updatedAt: now };
  });
}

export async function deleteDraft(sql: Sql, actor: Actor, id: string, draftId: number): Promise<void> {
  await withTransaction(sql, async (tx) => {
    await writerGate(tx, actor, id);
    const r = await tx`delete from grok_task_drafts where id = ${draftId} and task_id = ${id} returning id`;
    if (r.length === 0) throw new NotFoundError('catatan tidak ditemukan');
  });
}

// ---------------------------------------------------------------------------
// Kirim feedback — 1 batch = 1 run (edge 4 / 7 / 9) — pemicu (b)
// ---------------------------------------------------------------------------
export interface KirimFeedbackResult { task: GrokTask; batchNo: number; runId: string; jumlahCatatan: number }

/** Status saat Bot sedang bekerja: balasan disimpan sebagai catatan (draft) untuk batch berikutnya. */
export const BUSY_STATUSES = new Set<string>([STATUS_ANTRE, STATUS_DIPROSES, STATUS_REVISI]);

/** Kunci idempoten balasan disimpan di `grok_messages.client_message_id` dengan awalan ini
 *  supaya tidak pernah bertabrakan dengan `client_message_id` milik Bot. */
const USER_KEY_PREFIX = 'u:';
const CLIENT_KEY_RE = /^[A-Za-z0-9_-]{8,62}$/;
export const MSG_CLIENT_KEY = '[kunci balasan tidak valid, muat ulang halaman lalu coba lagi]';

/**
 * sendBatchTx — inti "Kirim feedback": seluruh draft (+ balasan baru bila ada) ⇒
 * SATU batch ⇒ SATU run (edge 4 / 7 / 9). Pemanggil sudah memegang lock tugas
 * dan sudah memastikan status ∈ FEEDBACK_STATUSES. Dispatch dilakukan pemanggil
 * SETELAH commit (route user / route MCP), jadi batas run aktif (partial UNIQUE)
 * dan batas dispatch per jam (`claimAndDispatch`) tetap berlaku.
 */
async function sendBatchTx(
  tx: TransactionSql,
  task: GrokTask,
  actor: Actor,
  opts: { balasan?: { isi: string; clientMessageId: string }; otomatis?: boolean },
  now: Date,
): Promise<KirimFeedbackResult> {
  const id = task.id;
  const drafts = await tx<{ id: number; isi: string; created_by: string }[]>`
    select id, isi, created_by from grok_task_drafts where task_id = ${id} order by id for update`;
  const jumlahCatatan = drafts.length + (opts.balasan ? 1 : 0);
  if (jumlahCatatan === 0 && task.status !== STATUS_GAGAL) throw new ValidationError(MSG_BATCH_KOSONG);

  const b = await tx<{ batch_seq: number }[]>`update grok_tasks set batch_seq = batch_seq + 1 where id = ${id} returning batch_seq`;
  const batchNo = Number(b[0].batch_seq);
  const jenis = task.status === STATUS_HASIL_SIAP ? 'revisi' : 'jawaban';
  if (task.status === STATUS_GAGAL) {
    await insertMessage(tx, { taskId: id, runId: null, batchNo: null, peran: 'sistem', jenis: 'sistem', isi: 'Dicoba ulang oleh pengguna.', createdBy: actor.employeeId }, now);
  }
  if (opts.otomatis) {
    await insertMessage(tx, {
      taskId: id, runId: null, batchNo: null, peran: 'sistem', jenis: 'sistem',
      isi: `${drafts.length} catatan tertunda dikirim otomatis ke Grok Bot.`, createdBy: SISTEM,
    }, now);
  }
  for (const dr of drafts) {
    await insertMessage(tx, { taskId: id, runId: null, batchNo, peran: 'user', jenis, isi: dr.isi, createdBy: dr.created_by }, now);
  }
  if (opts.balasan) {
    await insertMessage(tx, {
      taskId: id, runId: null, batchNo, peran: 'user', jenis, isi: opts.balasan.isi,
      clientMessageId: opts.balasan.clientMessageId, createdBy: actor.employeeId,
    }, now);
  }
  await tx`delete from grok_task_drafts where task_id = ${id}`;

  let to = STATUS_ANTRE;
  if (task.status === STATUS_HASIL_SIAP) {
    to = STATUS_REVISI;
    await tx`update grok_tasks set revisi_ke = revisi_ke + 1 where id = ${id}`;
  }
  const runId = await newRun(tx, id, 'feedback', batchNo, 1, now);
  await transition(tx, id, to, actor);
  await audit(tx, id, actor.employeeId, 'grok_feedback_dikirim', { status: task.status }, {
    status: to, batch_no: batchNo, jumlah_catatan: jumlahCatatan, run_id: runId,
    ...(opts.balasan ? { balasan_langsung: true } : {}),
    ...(opts.otomatis ? { otomatis: true } : {}),
  });
  return { task: (await selectTask(tx, id))!, batchNo, runId, jumlahCatatan };
}

export async function kirimFeedback(sql: Sql, actor: Actor, id: string, now = new Date()): Promise<KirimFeedbackResult> {
  return withTransaction(sql, async (tx) => {
    const task = await writerGate(tx, actor, id);
    if (!FEEDBACK_STATUSES.has(task.status)) throw new ConflictError(MSG_STATUS_KIRIM);
    return sendBatchTx(tx, task, actor, {}, now);
  });
}

// ---------------------------------------------------------------------------
// Balas — satu langkah (keputusan pemilik 2026-11-11, "balas langsung")
// ---------------------------------------------------------------------------
export type BalasResult =
  | { mode: 'terkirim'; duplikat: boolean; task: GrokTask; batchNo: number; runId: string | null; jumlahCatatan: number }
  | { mode: 'catatan'; duplikat: boolean; task: GrokTask; draft: GrokDraft };

/**
 * balas — balasan pengguna di halaman tugas.
 *  - Status Menunggu User / Hasil Siap / Gagal ⇒ LANGSUNG jadi batch feedback
 *    (draft tertunda ikut di batch yang sama) + run baru, satu transaksi.
 *  - Status Antre / Diproses / Revisi (Bot sedang bekerja) ⇒ disimpan sebagai
 *    catatan; dikirim otomatis saat Bot bertanya (lihat `toolPostMessage`) atau
 *    ikut terkirim pada balasan berikutnya.
 * Idempoten per `clientKey`: kunci yang sama tidak pernah membuat batch/run kedua.
 */
export async function balas(sql: Sql, actor: Actor, id: string, isi: string, clientKey: string, now = new Date()): Promise<BalasResult> {
  const s = cleanIsi(isi);
  const key = (clientKey ?? '').trim();
  if (!CLIENT_KEY_RE.test(key)) throw new ValidationError(MSG_CLIENT_KEY);
  const cmid = USER_KEY_PREFIX + key;
  return withTransaction(sql, async (tx) => {
    const task = await writerGate(tx, actor, id);

    // Ulangan kunci yang sudah terkirim ⇒ jawab dengan batch yang sama, tanpa run baru.
    const prior = await tx<{ batch_no: number | null; peran: string; created_by: string }[]>`
      select batch_no, peran, created_by from grok_messages where task_id = ${id} and client_message_id = ${cmid}`;
    if (prior.length > 0) {
      if (prior[0].peran !== 'user' || prior[0].created_by !== actor.employeeId || prior[0].batch_no == null) {
        throw new ConflictError(MSG_CLIENT_KEY);
      }
      const batchNo = Number(prior[0].batch_no);
      const run = await tx<{ id: string }[]>`
        select id from grok_runs where task_id = ${id} and batch_no = ${batchNo} order by run_no limit 1`;
      const n = await tx<{ n: number }[]>`
        select count(*)::int as n from grok_messages where task_id = ${id} and batch_no = ${batchNo}`;
      return { mode: 'terkirim', duplikat: true, task, batchNo, runId: run[0]?.id ?? null, jumlahCatatan: Number(n[0].n) };
    }

    if (FEEDBACK_STATUSES.has(task.status)) {
      const r = await sendBatchTx(tx, task, actor, { balasan: { isi: s, clientMessageId: cmid } }, now);
      return { mode: 'terkirim', duplikat: false, task: r.task, batchNo: r.batchNo, runId: r.runId, jumlahCatatan: r.jumlahCatatan };
    }
    if (!BUSY_STATUSES.has(task.status)) throw new ConflictError(MSG_STATUS_KIRIM);

    // Bot sedang bekerja ⇒ catatan. Ulangan (isi identik dari penulis yang sama
    // yang masih tertunda) tidak menggandakan catatan.
    const same = await tx<Row[]>`
      select id, isi, created_by, created_at, updated_at from grok_task_drafts
       where task_id = ${id} and created_by = ${actor.employeeId} and isi = ${s} order by id limit 1`;
    if (same.length > 0) {
      return { mode: 'catatan', duplikat: true, task, draft: toDraft(same[0]) };
    }
    const r = await tx<Row[]>`insert into grok_task_drafts (task_id, isi, created_by, created_at, updated_at)
        values (${id}, ${s}, ${actor.employeeId}, ${now}, ${now}) returning id, isi, created_by, created_at, updated_at`;
    return { mode: 'catatan', duplikat: false, task, draft: toDraft(r[0]) };
  });
}

function toDraft(r: Row): GrokDraft {
  return {
    id: Number(r.id), isi: r.isi as string, createdBy: r.created_by as string,
    createdAt: new Date(r.created_at as string), updatedAt: new Date(r.updated_at as string),
  };
}

// ---------------------------------------------------------------------------
// Terima / Batal / Kolaborator
// ---------------------------------------------------------------------------
export async function terimaHasil(sql: Sql, actor: Actor, id: string, now = new Date()): Promise<GrokTask> {
  return withTransaction(sql, async (tx) => {
    const { task, scope } = await loadScoped(tx, actor, id, true);
    if (!canAccept(actor, scope)) throw new ForbiddenError(MSG_BUKAN_PEMBUAT_TERIMA);
    if (TERMINAL.has(task.status)) throw new ConflictError(MSG_TERMINAL);
    if (task.status !== STATUS_HASIL_SIAP) throw new ConflictError(MSG_TERIMA_STATUS);
    await tx`update grok_tasks set selesai_pada = ${now}, hasil_diterima_versi = hasil_versi where id = ${id}`;
    await transition(tx, id, STATUS_SELESAI, actor);
    await audit(tx, id, actor.employeeId, 'grok_hasil_diterima', { status: task.status }, { status: STATUS_SELESAI, versi: task.hasilVersi });
    return (await selectTask(tx, id))!;
  });
}

export interface BatalResult { task: GrokTask; slotDilepas: boolean }

export async function batalkan(sql: Sql, actor: Actor, id: string, alasan: string, now = new Date()): Promise<BatalResult> {
  const why = (alasan ?? '').trim();
  if (why === '') throw new ValidationError(MSG_ALASAN_WAJIB);
  return withTransaction(sql, async (tx) => {
    const { task, scope } = await loadScoped(tx, actor, id, true);
    if (!canCancel(actor, scope)) throw new ForbiddenError();
    if (TERMINAL.has(task.status)) throw new ConflictError(MSG_TERMINAL);
    const runs = await tx<{ id: string; status: string }[]>`
      update grok_runs set status = 'dibatalkan', finished_at = ${now}, finish_reason = 'tugas dibatalkan'
       where task_id = ${id} and status in ${tx(ACTIVE_RUN as unknown as string[])} returning id, status`;
    await insertMessage(tx, { taskId: id, runId: null, batchNo: null, peran: 'sistem', jenis: 'sistem', isi: `Tugas dibatalkan: ${why}`, createdBy: actor.employeeId }, now);
    await tx`update grok_tasks set dibatalkan_pada = ${now}, alasan_pembatalan = ${why} where id = ${id}`;
    await transition(tx, id, STATUS_DIBATALKAN, actor);
    await audit(tx, id, actor.employeeId, 'grok_tugas_dibatalkan', { status: task.status }, {
      status: STATUS_DIBATALKAN, alasan: why, run_dibatalkan: runs.map((r) => r.id),
    });
    return { task: (await selectTask(tx, id))!, slotDilepas: runs.length > 0 };
  });
}

export async function setMembers(sql: Sql, actor: Actor, id: string, employeeIds: string[], now = new Date()): Promise<GrokMember[]> {
  return withTransaction(sql, async (tx) => {
    const { task, scope } = await loadScoped(tx, actor, id, true);
    if (!canManageMembers(actor, scope)) throw new ForbiddenError();
    if (TERMINAL.has(task.status)) throw new ConflictError(MSG_TERMINAL);
    const next = await validateMembers(tx, employeeIds ?? [], task.createdBy);
    const before = scope.memberIds;
    const removed = before.filter((m) => !next.includes(m));
    const added = next.filter((m) => !before.includes(m));
    if (removed.length > 0) await tx`delete from grok_task_members where task_id = ${id} and employee_id in ${tx(removed)}`;
    for (const m of added) {
      await tx`insert into grok_task_members (task_id, employee_id, added_by, created_at) values (${id}, ${m}, ${actor.employeeId}, ${now})`;
    }
    if (removed.length > 0 || added.length > 0) {
      await audit(tx, id, actor.employeeId, 'grok_kolaborator_diubah', { kolaborator: before }, { kolaborator: next });
    }
    const rows = await tx<Row[]>`select m.employee_id, e.nama, m.added_by, m.created_at from grok_task_members m
        left join employees e on e.employee_id = m.employee_id where m.task_id = ${id} order by m.employee_id`;
    return rows.map((r) => ({
      employeeId: r.employee_id as string, nama: (r.nama as string | null) ?? null,
      addedBy: r.added_by as string, createdAt: new Date(r.created_at as string),
    }));
  });
}

// ---------------------------------------------------------------------------
// Tool Bot (MCP) — gerbang run_id hidup = heartbeat (plan §9)
// ---------------------------------------------------------------------------
interface GateResult { task: GrokTask; run: GrokRun }

async function runTaskId(q: Queryable, runId: string): Promise<{ taskId: string; status: string } | null> {
  if (!core.isUuid(runId)) return null;
  const r = await q<{ task_id: string; status: string }[]>`select task_id, status from grok_runs where id = ${runId}`;
  return r.length === 0 ? null : { taskId: r[0].task_id, status: r[0].status };
}

async function gate(tx: TransactionSql, cfg: GrokConfig, runId: string, now: Date): Promise<GateResult> {
  const ref = await runTaskId(tx, runId);
  if (!ref) throw new RunInactiveError();
  const task = await selectTask(tx, ref.taskId, true);
  if (!task || TERMINAL.has(task.status)) throw new RunInactiveError();
  const lease = new Date(now.getTime() + cfg.leaseSeconds * 1000);
  const rows = await tx<Row[]>`
    update grok_runs
       set status = 'berjalan', started_at = coalesce(started_at, ${now}), last_heartbeat_at = ${now},
           lease_until = ${lease}, tool_calls = tool_calls + 1
     where id = ${runId} and status in ('dikirim', 'berjalan') and lease_until > ${now}
     returning *`;
  if (rows.length === 0) throw new RunInactiveError();
  const run = toRun(rows[0]);
  if (run.toolCalls > cfg.maxToolCallsPerRun) throw new RunInactiveError('batas_tool_call');
  if (task.status === STATUS_ANTRE) {
    await tx`update grok_tasks set dimulai_pada = coalesce(dimulai_pada, ${now}) where id = ${task.id}`;
    await transition(tx, task.id, STATUS_DIPROSES, SYSTEM_ACTOR); // edge 1
    task.status = STATUS_DIPROSES;
  } else if (task.status === STATUS_REVISI) {
    await transition(tx, task.id, STATUS_DIPROSES, SYSTEM_ACTOR); // edge 2
    task.status = STATUS_DIPROSES;
  } else if (task.status !== STATUS_DIPROSES) {
    throw new RunInactiveError();
  }
  return { task, run };
}

export interface ToolGetResult {
  taskId: string;
  status: string;
  judul: string;
  instruksi: string;
  revisiKe: number;
  batchTerakhir: number;
  linkReferensi: GrokLink[];
  pesan: GrokMessage[];
  hasilTerakhir: GrokResult | null;
  pesanSeqTerakhir: number;
}

export async function toolGet(sql: Sql, cfg: GrokConfig, args: core.GetArgs, now = new Date()): Promise<ToolGetResult> {
  return withTransaction(sql, async (tx) => {
    const { task } = await gate(tx, cfg, args.runId, now);
    const links = await tx<Row[]>`select urutan, url, label from grok_task_links where task_id = ${task.id} order by urutan`;
    const msgs = await tx<Row[]>`select seq, run_id, batch_no, peran, jenis, isi, created_by, created_at
        from grok_messages where task_id = ${task.id} and seq > ${args.sinceSeq} order by seq`;
    const res = await tx<Row[]>`select versi, run_id, ringkasan, markdown, link_artefak, created_at
        from grok_results where task_id = ${task.id} order by versi desc limit 1`;
    return {
      taskId: task.id,
      status: task.status,
      judul: task.judul,
      instruksi: core.wrapData(task.instruksi),
      revisiKe: task.revisiKe,
      batchTerakhir: task.batchSeq,
      linkReferensi: links.map((r) => ({ urutan: Number(r.urutan), url: r.url as string, label: r.label as string })),
      pesan: msgs.map(toMessage).map((m) => (m.peran === 'user' ? { ...m, isi: core.wrapData(m.isi) } : m)),
      hasilTerakhir: res.length === 0 ? null : toResult(res[0]),
      pesanSeqTerakhir: task.pesanSeq,
    };
  });
}

export interface ToolPostResult { seq: number; duplikat: boolean; statusTugas: string; runSelesai: boolean; slotDilepas: boolean }

async function existingMessage(q: Queryable, taskId: string, cmid: string): Promise<{ seq: number; run_id: string | null } | null> {
  const r = await q<{ seq: number; run_id: string | null }[]>`
    select seq, run_id from grok_messages where task_id = ${taskId} and client_message_id = ${cmid}`;
  return r.length === 0 ? null : { seq: Number(r[0].seq), run_id: r[0].run_id };
}

async function statusOf(q: Queryable, taskId: string): Promise<string> {
  const r = await q<{ status: string }[]>`select status from grok_tasks where id = ${taskId}`;
  return r[0]?.status ?? '';
}

export async function toolPostMessage(sql: Sql, cfg: GrokConfig, args: core.PostMessageArgs, now = new Date()): Promise<ToolPostResult> {
  // Dedupe SEBELUM gerbang: pengulangan panggilan yang jawabannya hilang tetap
  // idempoten walau run-nya sudah selesai karena panggilan pertama.
  const ref = await runTaskId(sql, args.runId);
  if (!ref) throw new RunInactiveError();
  const dup = await existingMessage(sql, ref.taskId, args.clientMessageId);
  if (dup) {
    return { seq: dup.seq, duplikat: true, statusTugas: await statusOf(sql, ref.taskId), runSelesai: ref.status !== 'berjalan', slotDilepas: false };
  }
  return withTransaction(sql, async (tx) => {
    const { task, run } = await gate(tx, cfg, args.runId, now);
    const again = await existingMessage(tx, task.id, args.clientMessageId);
    if (again) return { seq: again.seq, duplikat: true, statusTugas: task.status, runSelesai: false, slotDilepas: false };
    const seq = await insertMessage(tx, {
      taskId: task.id, runId: run.id, batchNo: null, peran: 'bot', jenis: args.jenis, isi: args.isi,
      clientMessageId: args.clientMessageId, createdBy: BOT_AUTHOR,
    }, now);
    if (args.jenis === 'progres') {
      return { seq, duplikat: false, statusTugas: task.status, runSelesai: false, slotDilepas: false };
    }
    await tx`update grok_runs set status = 'selesai', finished_at = ${now}, finish_reason = ${args.jenis} where id = ${run.id}`;
    await transition(tx, task.id, STATUS_MENUNGGU_USER, SYSTEM_ACTOR); // edge 3
    await emit(tx, notification.EVENTS.GrokPertanyaan, task);
    // Catatan yang ditulis selama Bot bekerja dikirim OTOMATIS sebagai batch
    // berikutnya (edge 4, aktor SISTEM). Run baru berstatus `antre`; route MCP
    // men-dispatch-nya setelah commit karena slotDilepas = true. Hanya di sini
    // (pertanyaan/kendala) — bukan di Hasil Siap / Gagal, lihat
    // docs/decisions/2026-11-11-grokbot-balas-langsung.md.
    const ada = await tx<{ n: number }[]>`select count(*)::int as n from grok_task_drafts where task_id = ${task.id}`;
    if (Number(ada[0].n) > 0) {
      const fb = await sendBatchTx(tx, { ...task, status: STATUS_MENUNGGU_USER }, SYSTEM_ACTOR, { otomatis: true }, now);
      return { seq, duplikat: false, statusTugas: fb.task.status, runSelesai: true, slotDilepas: true };
    }
    return { seq, duplikat: false, statusTugas: STATUS_MENUNGGU_USER, runSelesai: true, slotDilepas: true };
  });
}

export interface ToolSubmitResult { versi: number; duplikat: boolean; statusTugas: string; runSelesai: true; slotDilepas: boolean }

export async function toolSubmitResult(sql: Sql, cfg: GrokConfig, args: core.SubmitResultArgs, now = new Date()): Promise<ToolSubmitResult> {
  const ref = await runTaskId(sql, args.runId);
  if (!ref) throw new RunInactiveError();
  const prior = await sql<{ versi: number }[]>`select versi from grok_results where run_id = ${args.runId}`;
  if (prior.length > 0) {
    return { versi: Number(prior[0].versi), duplikat: true, statusTugas: await statusOf(sql, ref.taskId), runSelesai: true, slotDilepas: false };
  }
  return withTransaction(sql, async (tx) => {
    const { task, run } = await gate(tx, cfg, args.runId, now);
    const dup = await existingMessage(tx, task.id, args.clientMessageId);
    if (dup) throw new RunInactiveError('client_message_id_dipakai');
    const v = await tx<{ hasil_versi: number }[]>`
      update grok_tasks set hasil_versi = hasil_versi + 1, hasil_siap_pada = ${now} where id = ${task.id} returning hasil_versi`;
    const versi = Number(v[0].hasil_versi);
    await tx`insert into grok_results (task_id, versi, run_id, ringkasan, markdown, link_artefak, created_at)
        values (${task.id}, ${versi}, ${run.id}, ${args.ringkasan}, ${args.markdown}, ${args.linkArtefak}, ${now})`;
    await insertMessage(tx, {
      taskId: task.id, runId: run.id, batchNo: null, peran: 'bot', jenis: 'hasil',
      isi: args.ringkasan !== '' ? args.ringkasan : `Hasil versi ${versi}`, clientMessageId: args.clientMessageId, createdBy: BOT_AUTHOR,
    }, now);
    await tx`update grok_runs set status = 'selesai', finished_at = ${now}, finish_reason = 'hasil' where id = ${run.id}`;
    await transition(tx, task.id, STATUS_HASIL_SIAP, SYSTEM_ACTOR); // edge 5
    await emit(tx, notification.EVENTS.GrokHasilSiap, task);
    return { versi, duplikat: false, statusTugas: STATUS_HASIL_SIAP, runSelesai: true, slotDilepas: true };
  });
}

/** logToolCall: jejak operasional tanpa body (append-only). Tidak pernah melempar. */
export async function logToolCall(
  sql: Queryable,
  e: { runId: string | null; taskId: string | null; tool: string; ok: boolean; kode: string; ukuranArg: number; durasiMs: number },
): Promise<void> {
  try {
    await sql`insert into grok_tool_calls (run_id, task_id, tool, ok, kode, ukuran_arg, durasi_ms)
      values (${(e.runId ?? '').slice(0, 64) || null}, ${e.taskId}, ${e.tool.slice(0, 64)}, ${e.ok},
              ${e.kode.slice(0, 64)}, ${e.ukuranArg}, ${e.durasiMs})`;
  } catch {
    /* log tidak boleh menggagalkan tool call */
  }
}

/** taskIdOfRun: untuk log route (tanpa gerbang). */
export async function taskIdOfRun(sql: Queryable, runId: string): Promise<string | null> {
  return (await runTaskId(sql, runId))?.taskId ?? null;
}

// ---------------------------------------------------------------------------
// Dispatch (pemicu kejadian) — port webhook diinjeksi
// ---------------------------------------------------------------------------
export interface DispatchResponse { status: number | null; error?: string }
export type WebhookSender = (payload: Record<string, unknown>) => Promise<DispatchResponse>;

export interface DispatchSummary { dikirim: number; ditolak: number; gagalKirim: number }

interface Claimed { runId: string; taskId: string; payload: Record<string, unknown> }

async function claimOne(sql: Sql, cfg: GrokConfig, now: Date): Promise<Claimed | null> {
  return withTransaction(sql, async (tx) => {
    // Satu pengklaim pada satu waktu: hitungan slot & klaim harus atomik.
    await tx`select pg_advisory_xact_lock(hashtext('grok_dispatch'))`;
    const inflight = await tx<{ n: number }[]>`
      select count(*)::int as n from grok_runs where status in ('dikirim', 'berjalan') and lease_until > ${now}`;
    if (inflight[0].n >= cfg.maxInflight) return null;
    const hourAgo = new Date(now.getTime() - 3600_000);
    const perHour = await tx<{ n: number }[]>`select count(*)::int as n from grok_runs where dispatched_at > ${hourAgo} and dispatched_at <= ${now}`;
    if (perHour[0].n >= cfg.maxDispatchPerHour) return null;
    const rows = await tx<Row[]>`
      select r.* from grok_runs r where r.status = 'antre'
       order by r.created_at, r.run_no for update skip locked limit 1`;
    if (rows.length === 0) return null;
    const run = toRun(rows[0]);
    const taskId = rows[0].task_id as string;
    const lease = new Date(now.getTime() + cfg.leaseSeconds * 1000);
    await tx`update grok_runs set status = 'dikirim', lease_until = ${lease}, dispatched_at = ${now} where id = ${run.id}`;
    const t = await tx<{ judul: string; revisi_ke: number }[]>`select judul, revisi_ke from grok_tasks where id = ${taskId}`;
    let sejak = 0;
    if (run.batchNo !== null) {
      const m = await tx<{ s: number | null }[]>`select min(seq) as s from grok_messages where task_id = ${taskId} and batch_no = ${run.batchNo}`;
      sejak = m[0].s == null ? 0 : Number(m[0].s) - 1;
    }
    await audit(tx, taskId, SISTEM, 'grok_run_dikirim', null, { run_id: run.id, run_no: run.runNo, attempt: run.attempt });
    return {
      runId: run.id,
      taskId,
      payload: core.buildWebhookPayload({
        event: run.event, taskId, runId: run.id, runNo: run.runNo, attempt: run.attempt, batchNo: run.batchNo,
        judul: t[0].judul, revisiKe: Number(t[0].revisi_ke), pesanSejakSeq: sejak, now,
      }),
    };
  });
}

/**
 * claimAndDispatch: ambil run `antre` tertua selama slot global tersedia, POST
 * webhook (lewat `send`), catat hasilnya. 200 TIDAK mengubah status tugas (F2).
 * 401/403 ⇒ `[Gagal]` langsung; non-2xx lain / jaringan ⇒ `gagal_kirim`
 * (diambil sweeper berikutnya).
 */
export async function claimAndDispatch(sql: Sql, cfg: GrokConfig, send: WebhookSender, now = new Date()): Promise<DispatchSummary> {
  const sum: DispatchSummary = { dikirim: 0, ditolak: 0, gagalKirim: 0 };
  for (let i = 0; i < 20; i++) {
    const c = await claimOne(sql, cfg, now);
    if (!c) break;
    let res: DispatchResponse;
    try {
      res = await send(c.payload);
    } catch (e) {
      res = { status: null, error: e instanceof Error ? e.message : String(e) };
    }
    const code = res.status;
    if (code !== null && code >= 200 && code < 300) {
      await sql`update grok_runs set dispatch_http_status = ${code} where id = ${c.runId}`;
      sum.dikirim += 1;
    } else if (code === 401 || code === 403) {
      await withTransaction(sql, async (tx) => {
        const task = await selectTask(tx, c.taskId, true);
        const r = await tx`update grok_runs set status = 'gagal', dispatch_http_status = ${code}, finished_at = ${now},
              finish_reason = 'webhook ditolak' where id = ${c.runId} and status in ('dikirim', 'berjalan') returning id`;
        if (task && r.length > 0 && [STATUS_ANTRE, STATUS_REVISI, STATUS_DIPROSES].includes(task.status)) {
          await failTask(tx, task, core.msgWebhookDitolak(code), now);
        }
      });
      sum.ditolak += 1;
    } else {
      const err = core.redactError(res.error ?? (code === null ? 'tanpa respons' : `HTTP ${code}`));
      await sql`update grok_runs set status = 'gagal_kirim', dispatch_http_status = ${code}, dispatch_error = ${err},
            finished_at = ${now}, finish_reason = 'gagal kirim' where id = ${c.runId} and status = 'dikirim'`;
      sum.gagalKirim += 1;
    }
  }
  return sum;
}

// ---------------------------------------------------------------------------
// Sweeper cadangan (plan §9, R-3)
// ---------------------------------------------------------------------------
export interface SweepResult {
  idle: boolean;
  alasan: 'di_luar_jendela' | 'tanpa_pekerjaan' | null;
  stuck: number;
  diulang: number;
  gagal: number;
  dispatch: DispatchSummary | null;
}

/** retryOrFail: run baru `attempt+1`, atau edge 8 bila percobaan habis. Lock tugas sudah dipegang. */
async function retryOrFail(tx: TransactionSql, cfg: GrokConfig, task: GrokTask, old: GrokRun, now: Date): Promise<'diulang' | 'gagal' | 'lewat'> {
  if (![STATUS_ANTRE, STATUS_REVISI, STATUS_DIPROSES].includes(task.status)) return 'lewat';
  const active = await tx`select 1 from grok_runs where task_id = ${task.id} and status in ${tx(ACTIVE_RUN as unknown as string[])}`;
  if (active.length > 0) return 'lewat';
  if (old.attempt >= cfg.maxAttempts) {
    await failTask(tx, task, core.msgPercobaanHabis(cfg.maxAttempts), now);
    return 'gagal';
  }
  await newRun(tx, task.id, old.event, old.batchNo, old.attempt + 1, now);
  await audit(tx, task.id, SISTEM, 'grok_run_diulang', { run_id: old.id, status: old.status }, { attempt: old.attempt + 1 });
  return 'diulang';
}

/**
 * sweep: `send = null` (webhook belum dikonfigurasi) tetap menandai stuck /
 * mengulang / menggagalkan, tetapi TIDAK mendispatch — run tetap `antre` dan
 * tidak membakar percobaan.
 */
export async function sweep(sql: Sql, cfg: GrokConfig, send: WebhookSender | null, now = new Date()): Promise<SweepResult> {
  if (!core.inSweepWindow(now, cfg)) {
    return { idle: true, alasan: 'di_luar_jendela', stuck: 0, diulang: 0, gagal: 0, dispatch: null };
  }
  const pending = await sql<{ n: number }[]>`
    select count(*)::int as n from grok_runs where status in ('antre', 'dikirim', 'berjalan', 'gagal_kirim')`;
  if (pending[0].n === 0) {
    return { idle: true, alasan: 'tanpa_pekerjaan', stuck: 0, diulang: 0, gagal: 0, dispatch: null };
  }
  const out: SweepResult = { idle: false, alasan: null, stuck: 0, diulang: 0, gagal: 0, dispatch: null };

  // (i) stuck: lease lewat.
  const stuck = await sql<{ id: string; task_id: string }[]>`
    select id, task_id from grok_runs where status in ('dikirim', 'berjalan') and lease_until < ${now} order by created_at`;
  // (ii) gagal_kirim yang belum diulang.
  const gk = await sql<{ id: string; task_id: string }[]>`
    select id, task_id from grok_runs where status = 'gagal_kirim' order by created_at`;

  for (const [list, from, to] of [[stuck, INFLIGHT_RUN, 'stuck'], [gk, ['gagal_kirim'], 'gagal']] as const) {
    for (const s of list) {
      await withTransaction(sql, async (tx) => {
        const task = await selectTask(tx, s.task_id, true);
        if (!task) return;
        const rows = await tx<Row[]>`
          update grok_runs set status = ${to}, finished_at = coalesce(finished_at, ${now}),
                 finish_reason = ${to === 'stuck' ? 'lease habis' : 'gagal kirim — diulang sweeper'}
           where id = ${s.id} and status in ${tx(from as unknown as string[])}
             and (${to} <> 'stuck' or lease_until < ${now})
           returning *`;
        if (rows.length === 0) return;
        const old = toRun(rows[0]);
        if (to === 'stuck') {
          out.stuck += 1;
          await audit(tx, task.id, SISTEM, 'grok_run_stuck', { run_id: old.id, status: from[0] }, { status: 'stuck' });
        }
        const r = await retryOrFail(tx, cfg, task, old, now);
        if (r === 'diulang') out.diulang += 1;
        if (r === 'gagal') out.gagal += 1;
      });
    }
  }

  out.dispatch = send ? await claimAndDispatch(sql, cfg, send, now) : null;
  await withTransaction(sql, async (tx) => {
    await executors(tx).audit.insertAudit({
      entityType: 'grok_sweeper', entityId: 'tick', actorEmployeeId: SISTEM, action: 'grok_sweep',
      beforeJson: null, afterJson: { ...out } as never, createdBy: SISTEM,
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Status antrean (observabilitas, plan §12)
// ---------------------------------------------------------------------------
export interface QueueStatus {
  antre: number;
  inflight: number;
  gagalKirim: number;
  stuck24j: number;
  gagal24j: number;
  usiaRunTertuaDetik: number | null;
  tickTerakhir: Date | null;
}

export async function queueStatus(sql: Queryable, now = new Date()): Promise<QueueStatus> {
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const r = await sql<Row[]>`
    select
      count(*) filter (where status = 'antre')::int as antre,
      count(*) filter (where status in ('dikirim', 'berjalan'))::int as inflight,
      count(*) filter (where status = 'gagal_kirim')::int as gagal_kirim,
      count(*) filter (where status = 'stuck' and finished_at > ${dayAgo})::int as stuck,
      count(*) filter (where status = 'gagal' and finished_at > ${dayAgo})::int as gagal,
      min(created_at) filter (where status in ('antre', 'dikirim', 'berjalan')) as tertua
    from grok_runs`;
  const t = await sql<{ at: Date | null }[]>`
    select max(created_at) as at from audit_log where entity_type = 'grok_sweeper' and action = 'grok_sweep'`;
  const tertua = r[0].tertua == null ? null : new Date(r[0].tertua as string);
  return {
    antre: Number(r[0].antre),
    inflight: Number(r[0].inflight),
    gagalKirim: Number(r[0].gagal_kirim),
    stuck24j: Number(r[0].stuck),
    gagal24j: Number(r[0].gagal),
    usiaRunTertuaDetik: tertua ? Math.max(0, Math.floor((now.getTime() - tertua.getTime()) / 1000)) : null,
    tickTerakhir: t[0].at == null ? null : new Date(t[0].at),
  };
}
