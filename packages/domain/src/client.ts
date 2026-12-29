/**
 * Client Record domain service (M4) — the lock matrix (§4), the integrity
 * contract over a born Client Record. Ported from Go's `internal/module4_client`.
 *
 * The Client Record is born at closing (sales.close) with identity/baseline
 * inherited-locked from the winning attempt's Qualified form, the Service set,
 * and the OD-1 fields (Sales PIC / Commission & Payment PIC / Sales Allocation).
 * This module is the ONLY write path onto that row post-close, and it blocks
 * every edit the lock matrix does not permit — each permitted change is audited
 * before→after (house rule #3), never a silent update.
 *
 * Lock matrix (M4 §4), by field → who may edit post-close:
 *   - Profile (Nama PIC, Toko, Kota, Link Toko, Kategori): Account Lead / OD /
 *     Director — correction only, logged (M4-OA-4).
 *   - GMV baseline: OD / Director only (exceptional correction), logged.
 *   - Target GMV, Marketing Budget: Account (staff or lead) / Director — revisable
 *     during the engagement, logged (M4-OA-6).
 *   - Sales PIC, Commission & Payment PIC: Sales Lead / Director — reassign, logged.
 *   - Client ID, Origin Campaign, Sales Allocation, Total Sales, Service List:
 *     NOT editable here (immutable / system-computed / Void-Service path M4-OA-5).
 *
 * House rules honored: locked/system fields are unreachable (blocked server-side
 * with the verbatim BI message); every permitted edit appends an audit row; money
 * fields go through @cdps/core money; permission predicates mirror the §4 matrix.
 *
 * Also here now: the payment-intent handoff write (§5 — see setPaymentIntent) and
 * the §6 visibility read model (row scope enforced by RLS).
 *
 * Reference: archive/backend-go/internal/module4_client/{edit,locks,reads,intent}.go.
 */

import { bi, money, notification, page, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import * as keyset from './keyset';
import * as finance from './finance';
import { withLeadTeam } from './leadteam';
import { laporanPenahanTutup, msgTutupTertahan } from './pdt-wajib';

/** Authenticated employee + resolved role (from @cdps/core permission). */
export type Actor = permission.Actor;

export const SALES_DIVISION = 'Sales';
export const ACCOUNT_DIVISION = 'Account';

// ---------------------------------------------------------------------------
// Verbatim BI messages (M4 §4). Module-local per bi.ts scope note.
// ---------------------------------------------------------------------------

/** The actor's role may not edit this field (lock matrix §4). */
export const MSG_FIELD_ROLE_DENIED = '[anda tidak memiliki akses untuk mengubah field ini]';
/** The field is immutable / system-computed and cannot be edited here (§4). */
export const MSG_FIELD_LOCKED = '[field ini terkunci dan tidak dapat diubah]';
/**
 * The payment-intent handoff is past Sales' control — the scheme now belongs to
 * Finance (M5 §8.3). NOT a PRD-verbatim string: the PRD states the rule but no
 * message. Ported byte-for-byte from Go `module4_client.MsgIntentLocked`, which
 * was approved under the W1-09/W1-14 engineering-authored-BI precedent and is
 * logged in `docs/DECISIONS.md` (Decided 2026-07-10, W1-13) — so this is a port
 * of an approved string, not a new one.
 */
export const MSG_INTENT_LOCKED =
  '[transaksi sudah diverifikasi, perubahan skema pembayaran selanjutnya melalui Finance]';
/**
 * PX-M2a §4b — satu klien hanya boleh mendaftarkan SATU toko aktif per
 * platform (ketokan Hans + Nerissa, 2026-09-12; klien dengan 2 platform tetap
 * punya 2 baris — itu normal). Ditegakkan DI DOMAIN, belum di DB: Postgres
 * tidak punya UNIQUE "NOT VALID" (hanya CHECK/FK), dan live punya baris kembar
 * hari ini (lihat docs/DECISIONS.md 2026-09-12) — memasang UNIQUE sekarang
 * akan menggagalkan migrasi. Tiket pemasangan UNIQUE parsial menyusul setelah
 * baris kembar dibersihkan (butuh konfirmasi manusia, lihat berkas yang sama).
 */
export const MSG_PLATFORM_DUPLIKAT =
  '[klien ini sudah punya toko aktif di platform tersebut — nonaktifkan dulu sebelum menambah yang baru]';

/**
 * G1-00 lanjutan — kosakata `client_platforms.platform`, SAMA PERSIS dengan
 * CHECK `ck_client_platforms_platform` (migrasi `20261209010000_o77_...sql`,
 * yang mengikuti PRD M0 §4.3 verbatim). Ditegakkan di sini karena CHECK-nya
 * memvalidasi setiap INSERT baru: tanpa gerbang domain, nilai di luar daftar
 * ini keluar sebagai SQLSTATE 23514 mentah — 500 dengan pesan Postgres, bukan
 * pesan BI `[...]` (melanggar aturan rumah #5).
 *
 * **O77 DITUTUP (2026-09-24):** migrasi `20261010010000` sempat mengganti
 * `Others` dengan `Blibli` di CHECK, mengutip PDT-22 — padahal PDT-22
 * menyebut Blibli sebagai CONTOH platform tanpa parser (bersama
 * Tokopedia/Lazada), bukan sebagai pilihan Platform List. `Others` yang PRD
 * minta sejak awal tidak pernah dicabut di sana. Pemilik memilih "Others
 * only" — CHECK dikembalikan mengikuti PRD, `Blibli` dicabut dari kosakata
 * ini (istilah PDT-22 untuk platform tanpa parser tetap sah, itu pernyataan
 * berbeda dari kosakata kolom ini).
 *
 * Kosakata ini juga yang dicerminkan `PLATFORM_OPTIONS` di
 * `web-internal/src/lib/clients.ts`. Menambah nilai baru berarti mengubah
 * CHECK, konstanta ini, dan `PLATFORM_OPTIONS` sekaligus — bukan salah
 * satunya.
 */
export const PLATFORM_VOCAB = ['Shopee', 'TikTok Shop', 'Tokopedia', 'Lazada', 'Others'] as const;

export const MSG_PLATFORM_TIDAK_VALID = '[platform tidak valid]';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Mandatory-field / bad-value gate failure (carries the exact global BI message). */
export class IncompleteError extends Error {
  constructor() {
    super(bi.INCOMPLETE_DATA);
    this.name = 'ClientIncompleteError';
  }
}

/** Requested client does not exist (→ 404). */
export class NotFoundError extends Error {
  constructor(message = 'client not found') {
    super(message);
    this.name = 'ClientNotFoundError';
  }
}

/**
 * The actor's role may not perform the requested edit/action (verbatim BI, →
 * 403). Defaults to the field-edit message; the Void-Service path passes the
 * generic transition-denied message instead (it is a state transition).
 */
export class ForbiddenError extends Error {
  constructor(message = MSG_FIELD_ROLE_DENIED) {
    super(message);
    this.name = 'ClientForbiddenError';
  }
}

/** The requested field is immutable / system-computed (verbatim BI, → 409). */
export class LockedFieldError extends Error {
  constructor() {
    super(MSG_FIELD_LOCKED);
    this.name = 'LockedFieldError';
  }
}

/**
 * A Service state transition was requested from a state that does not allow it —
 * e.g. Hold from a Service that is not [In Execution], or Resume from one that is
 * not [On Hold] (verbatim BI, → 409). Distinct from LockedFieldError so the
 * message names the real problem (a bad transition, not a locked field).
 */
export class ServiceStateError extends Error {
  constructor(message = bi.TRANSITION_NOT_ALLOWED) {
    super(message);
    this.name = 'ServiceStateError';
  }
}

/**
 * The payment-intent handoff has already passed out of Sales' control — Finance
 * recorded a verification, or the Transaction left `[Menunggu Verifikasi]`
 * (verbatim BI, → 409). Distinct from LockedFieldError: this one points the
 * caller at `finance.changeScheme` (M5-OA-6) rather than saying "immutable".
 */
export class IntentLockedError extends Error {
  constructor() {
    super(MSG_INTENT_LOCKED);
    this.name = 'IntentLockedError';
  }
}

/** PX-M2a §4b — the client already has an active platform row for this platform (→ 409). */
export class PlatformDuplicateError extends Error {
  constructor() {
    super(MSG_PLATFORM_DUPLIKAT);
    this.name = 'ClientPlatformDuplicateError';
  }
}

/** Platform di luar `PLATFORM_VOCAB` (→ 400, bukan 23514 mentah dari CHECK DB). */
export class PlatformInvalidError extends Error {
  constructor() {
    super(MSG_PLATFORM_TIDAK_VALID);
    this.name = 'ClientPlatformInvalidError';
  }
}

// ---------------------------------------------------------------------------
// Lock-matrix authorization predicates (M4 §4).
// ---------------------------------------------------------------------------

/** Profile corrections: Account Lead, OD, or Director (M4-OA-4). */
export function canEditProfile(actor: Actor): boolean {
  return actor.role.director || actor.role.od ||
    (permission.inDivision(actor, ACCOUNT_DIVISION) && actor.role.level === permission.LevelSpv);
}

/** GMV baseline: OD or Director only (exceptional correction). */
export function canEditBaseline(actor: Actor): boolean {
  return actor.role.director || actor.role.od;
}

/** Target GMV / Marketing Budget: Account (any level) or Director (M4-OA-6). */
export function canEditAccountRevisable(actor: Actor): boolean {
  return actor.role.director || permission.inDivision(actor, ACCOUNT_DIVISION);
}

/** Sales / Commission PIC reassign: Sales Lead or Director. */
export function canReassignPic(actor: Actor): boolean {
  return actor.role.director ||
    (permission.inDivision(actor, SALES_DIVISION) && actor.role.level === permission.LevelSpv);
}

// ---------------------------------------------------------------------------
// Field registry — the lock matrix as data.
// ---------------------------------------------------------------------------

type FieldKind = 'text' | 'money' | 'employee';

interface FieldSpec {
  column: string;
  kind: FieldKind;
  authorize: (actor: Actor) => boolean;
}

/** The editable fields and their §4 matrix cell. Keys are the wire patch names. */
const FIELDS: Record<string, FieldSpec> = {
  namaPic: { column: 'nama_pic', kind: 'text', authorize: canEditProfile },
  toko: { column: 'toko', kind: 'text', authorize: canEditProfile },
  kota: { column: 'kota', kind: 'text', authorize: canEditProfile },
  linkToko: { column: 'link_toko', kind: 'text', authorize: canEditProfile },
  kategori: { column: 'kategori', kind: 'text', authorize: canEditProfile },
  gmvBaseline: { column: 'gmv_baseline', kind: 'money', authorize: canEditBaseline },
  targetGmv: { column: 'target_gmv', kind: 'money', authorize: canEditAccountRevisable },
  marketingBudget: { column: 'marketing_budget', kind: 'money', authorize: canEditAccountRevisable },
  salesPicId: { column: 'sales_pic_id', kind: 'employee', authorize: canReassignPic },
  commissionPaymentPicId: { column: 'commission_payment_pic_id', kind: 'employee', authorize: canReassignPic },
};

/** normalizeValue validates a patch value by kind and returns its stored form. */
function normalizeValue(kind: FieldKind, raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new IncompleteError();
  }
  const v = raw.trim();
  if (v === '') {
    throw new IncompleteError();
  }
  if (kind === 'money') {
    let amt: money.Money;
    try {
      amt = money.parse(v);
    } catch {
      throw new IncompleteError();
    }
    if (amt < 0n) {
      throw new IncompleteError();
    }
    return money.decimal(amt);
  }
  return v;
}

// ---------------------------------------------------------------------------
// Edit (transactional).
// ---------------------------------------------------------------------------

/** A partial edit of a Client Record — only lock-matrix-editable fields. */
export interface ClientPatch {
  namaPic?: string;
  toko?: string;
  kota?: string;
  linkToko?: string;
  kategori?: string;
  gmvBaseline?: string;
  targetGmv?: string;
  marketingBudget?: string;
  salesPicId?: string;
  commissionPaymentPicId?: string;
}

/**
 * updateClient applies a lock-matrix-checked edit to a born Client Record (M4
 * §4). Every field in the patch is validated against the matrix BEFORE any write:
 * a field not in the registry is locked/system-computed (LockedFieldError); a
 * field the actor's role may not edit is denied (ForbiddenError); a bad value is
 * IncompleteError. The whole patch is atomic — a single rejected field rolls back
 * all of it — and each applied change appends a before→after audit row (house
 * rule #3). An empty patch is IncompleteError.
 */
export async function updateClient(sql: Sql, actor: Actor, clientId: string, patch: ClientPatch): Promise<void> {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [string, string][];
  if (entries.length === 0) {
    throw new IncompleteError();
  }

  // Validate + authorize every field first (atomic all-or-nothing, no writes yet).
  const planned: { key: string; spec: FieldSpec; stored: string }[] = [];
  for (const [key, raw] of entries) {
    const spec = FIELDS[key];
    if (!spec) {
      throw new LockedFieldError(); // unknown / immutable / system-computed field
    }
    if (!spec.authorize(actor)) {
      throw new ForbiddenError();
    }
    planned.push({ key, spec, stored: normalizeValue(spec.kind, raw) });
  }

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<Record<string, string | null>[]>`
      select nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
             marketing_budget, sales_pic_id, commission_payment_pic_id
      from clients where id = ${clientId} for update`;
    if (rows.length === 0) {
      throw new NotFoundError();
    }
    const before = rows[0];

    for (const { key, spec, stored } of planned) {
      await tx`update clients set ${tx(spec.column)} = ${stored} where id = ${clientId}`;
      await ex.audit.insertAudit({
        entityType: 'client', entityId: clientId, actorEmployeeId: actor.employeeId,
        action: 'client_field_edited', beforeJson: { field: key, value: before[spec.column] },
        afterJson: { field: key, value: stored }, createdBy: actor.employeeId,
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Platform List (M4 §3/§4) — the client's platforms are a Qualified-captured list
// correctable post-close by Account Lead / OD / Director (same §4 cell as the
// profile fields). Each platform is a client_platforms row (born at closing with
// the primary platform); this is add / correct / deactivate over that list.
// ---------------------------------------------------------------------------

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A new platform on the client's Platform List. */
export interface PlatformInput {
  platform: string;
  storeLink?: string;
  managedSince?: string; // YYYY-MM-DD
}

/** A correction to one platform (any subset; `active:false` deactivates it). */
export interface PlatformPatch {
  storeLink?: string;
  managedSince?: string; // YYYY-MM-DD
  active?: boolean;
}

function validDateOpt(s: string | undefined): void {
  if (s !== undefined && s.trim() !== '' && !RE_DATE.test(s.trim())) {
    throw new IncompleteError();
  }
}

/**
 * addPlatform appends a platform to a client's Platform List (M4 §3/§4). Account
 * Lead / OD / Director only. `platform` is mandatory; the row is born active and
 * the add is audited. Returns the new platform row id.
 */
export async function addPlatform(sql: Sql, actor: Actor, clientId: string, input: PlatformInput): Promise<number> {
  if (!canEditProfile(actor)) {
    throw new ForbiddenError();
  }
  const platform = (input.platform ?? '').trim();
  if (platform === '') {
    throw new IncompleteError();
  }
  // Gerbang kosakata SEBELUM transaksi — CHECK DB akan menolak nilai yang sama,
  // tapi sebagai SQLSTATE 23514 mentah tanpa pesan BI (lihat PLATFORM_VOCAB).
  if (!(PLATFORM_VOCAB as readonly string[]).includes(platform)) {
    throw new PlatformInvalidError();
  }
  validDateOpt(input.managedSince);

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const exists = await tx<{ id: string }[]>`select id from clients where id = ${clientId} for update`;
    if (exists.length === 0) {
      throw new NotFoundError();
    }
    // PX-M2a §4b — one active platform row per (client, platform). Checked
    // inside the same transaction that inserts, so two concurrent adds cannot
    // both pass the check (the earlier `for update` on `clients` already
    // serializes writers for this client).
    const dup = await tx<{ id: string }[]>`
      select id from client_platforms where client_id = ${clientId} and platform = ${platform} and active`;
    if (dup.length > 0) {
      throw new PlatformDuplicateError();
    }
    const rows = await tx<{ id: string }[]>`
      insert into client_platforms (client_id, platform, store_link, managed_since, active, created_by)
      values (${clientId}, ${platform}, ${nullTrim(input.storeLink)}, ${nullTrim(input.managedSince)}, true, ${actor.employeeId})
      returning id`;
    // A bigint IDENTITY comes back from postgres.js as a string; the API wants a number.
    const id = Number(rows[0].id);
    await ex.audit.insertAudit({
      entityType: 'client', entityId: clientId, actorEmployeeId: actor.employeeId,
      action: 'platform_added', beforeJson: null,
      afterJson: { platform_id: id, platform, store_link: nullTrim(input.storeLink) }, createdBy: actor.employeeId,
    });
    return id;
  });
}

/**
 * updatePlatform corrects one platform on a client's list (M4 §4): store link,
 * managed-since, or the active flag (deactivation = removal from the list, never
 * a delete). Account Lead / OD / Director only; at least one field; audited
 * before→after. The platform must belong to the client.
 */
export async function updatePlatform(
  sql: Sql,
  actor: Actor,
  clientId: string,
  platformId: number,
  patch: PlatformPatch,
): Promise<void> {
  if (!canEditProfile(actor)) {
    throw new ForbiddenError();
  }
  const setsLink = patch.storeLink !== undefined;
  const setsSince = patch.managedSince !== undefined;
  const setsActive = patch.active !== undefined;
  if (!setsLink && !setsSince && !setsActive) {
    throw new IncompleteError();
  }
  validDateOpt(patch.managedSince);

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<{ store_link: string | null; managed_since: Date | null; active: boolean }[]>`
      select store_link, managed_since, active
      from client_platforms where id = ${platformId} and client_id = ${clientId} for update`;
    if (rows.length === 0) {
      throw new NotFoundError('platform not found');
    }
    const before = rows[0];

    if (setsLink) {
      await tx`update client_platforms set store_link = ${nullTrim(patch.storeLink)} where id = ${platformId}`;
    }
    if (setsSince) {
      await tx`update client_platforms set managed_since = ${nullTrim(patch.managedSince)} where id = ${platformId}`;
    }
    if (setsActive) {
      await tx`update client_platforms set active = ${patch.active as boolean} where id = ${platformId}`;
    }
    await ex.audit.insertAudit({
      entityType: 'client', entityId: clientId, actorEmployeeId: actor.employeeId,
      action: 'platform_updated', beforeJson: { platform_id: platformId, ...before },
      afterJson: {
        platform_id: platformId,
        ...(setsLink ? { store_link: nullTrim(patch.storeLink) } : {}),
        ...(setsSince ? { managed_since: nullTrim(patch.managedSince) } : {}),
        ...(setsActive ? { active: patch.active } : {}),
      },
      createdBy: actor.employeeId,
    });
  });
}

/** nullTrim stores an empty/absent optional string as SQL NULL. */
function nullTrim(s: string | undefined): string | null {
  return s && s.trim() !== '' ? s.trim() : null;
}

/** editableFields lists the lock-matrix-editable field keys (for the API/UI). */
export function editableFields(): string[] {
  return Object.keys(FIELDS);
}

/** isEditableField reports whether a field key is editable via the lock matrix. */
export function isEditableField(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIELDS, key);
}

// ---------------------------------------------------------------------------
// Void Service + cascade (M4-OA-5 / STATE_MACHINES §6). A Sales-input error on
// the Service List is corrected NOT by a silent edit but by voiding the Service
// (SPV/Account Lead approval, logged) — which cascade-cancels its child Briefs
// that are not yet [Approved]. The Transaction Total Agreed Value stays immutable
// (house rule); the voided Service is excluded from commission achievement
// (finance.commissionAchievement) so no commission accrues for undelivered work.
// ---------------------------------------------------------------------------

/** Terminal Service statuses (a voided/done Service cannot be re-voided). */
export const SERVICE_VOIDED = '[Cancelled — Service Voided]';
export const SERVICE_DONE = 'Done';
/**
 * Refund layanan (keputusan 2026-12-11 `refund-layanan`) — terminal, sejajar
 * Voided. Ditulis HANYA oleh `refund.approveRefund` (Finance/Director).
 */
export const SERVICE_REFUNDED = '[Cancelled — Service Refunded]';
/** Status pengajuan RFD yang masih terbuka — cermin `refund.STATUS_RFD_MENUNGGU`. */
const RFD_MENUNGGU = '[Menunggu Verifikasi]';
export const MSG_REFUND_PENDING =
  '[layanan ini sedang dalam pengajuan refund, tunggu keputusan Finance]';

/**
 * assertNoPendingRefund — selama ada RFD `[Menunggu Verifikasi]` untuk layanan
 * ini, Void (instan maupun dua-langkah), Hold, dan Selesai diblok supaya status
 * layanan tidak berpindah di bawah pengajuan yang sedang ditinjau Finance
 * (keputusan 2026-12-11 `refund-layanan` §Hold). Dipanggil SESUDAH baris
 * layanan dikunci `FOR UPDATE`, jadi tidak balapan dengan `refund.requestRefund`
 * (yang mengunci baris yang sama).
 */
async function assertNoPendingRefund(tx: Queryable, serviceId: string): Promise<void> {
  const rows = await tx<{ id: string }[]>`
    select id from service_refund_requests where service_id = ${serviceId} and status = ${RFD_MENUNGGU} limit 1`;
  if (rows.length > 0) throw new ServiceStateError(MSG_REFUND_PENDING);
}
/** A Brief already [Approved] is NOT cascade-cancelled (STATE_MACHINES §6). */
export const BRIEF_APPROVED = '[Approved]';

/** canVoidService: SPV/Account Lead or Director (M4-OA-5). */
export function canVoidService(actor: Actor): boolean {
  return actor.role.director ||
    (permission.inDivision(actor, ACCOUNT_DIVISION) && actor.role.level === permission.LevelSpv);
}

/**
 * The result of a void: the service, the child briefs that were cancelled, and
 * the ones deliberately LEFT ALONE because they are already [Approved].
 *
 * `skippedApprovedBriefs` is not bookkeeping — it is the answer to "what did this
 * void NOT undo", which is the one thing the person who just voided a Service
 * needs to see. Go reports it (`skipped_approved_briefs`) and the client renders
 * it; omitting it made the list render as `undefined`.
 */
export interface VoidResult {
  serviceId: string;
  voidedBriefs: string[];
  skippedApprovedBriefs: string[];
}

/**
 * The cascade shared by every code path that actually flips a Service to
 * [Cancelled — Service Voided]: child Briefs not yet [Approved] (nor already
 * voided) follow the Service into Voided; a Brief already [Approved] is left
 * alone and reported back (`skippedApprovedBriefs`) so the actor can see what
 * survived. Extracted from `voidService`'s original inline loop (T-2d, owner
 * decision `docs/DECISIONS.md` 2026-09-28 "VOID-DUA-LANGKAH DIPUTUS") so both
 * the untouched instant-void path below (the three pre-execution states) and
 * the new two-step `approveVoid` (§ below, [In Execution] / [On Hold]) drive
 * the exact same cascade — pure extraction, no behavior change. Cascade only
 * runs at the moment a Service really becomes Voided, never at request time.
 */
export async function cascadeVoidBriefs(
  ex: ReturnType<typeof executors>, tx: Queryable, serviceId: string, actor: Actor,
): Promise<{ voidedBriefs: string[]; skippedApprovedBriefs: string[] }> {
  const briefs = await tx<{ id: string; status: string }[]>`
    select id, status from briefs where service_id = ${serviceId} for update`;
  const voidedBriefs: string[] = [];
  const skippedApprovedBriefs: string[] = [];
  for (const b of briefs) {
    if (b.status === BRIEF_APPROVED) {
      // Approved work is not undone by voiding the Service — it is reported back
      // so the actor can see what survived (Go's SkippedApproved).
      skippedApprovedBriefs.push(b.id);
      continue;
    }
    if (b.status === SERVICE_VOIDED) {
      continue; // already cancelled by an earlier pass
    }
    const bres = await statemachine.transition(ex.sm, {
      machine: 'brief_task', entityType: 'brief', table: 'briefs', entityId: b.id, to: SERVICE_VOIDED, actor,
    });
    if (!bres.ok) {
      throw new Error(`void cascade ${b.id} -> ${SERVICE_VOIDED} failed: ${bres.message}`);
    }
    voidedBriefs.push(b.id);
  }
  return { voidedBriefs, skippedApprovedBriefs };
}

/**
 * voidService voids a Service INSTANTLY (M4-OA-5) and cascade-cancels its child
 * Briefs that are not yet [Approved]. SPV/Account Lead or Director only, reason
 * mandatory, fully audited. The Service and each affected Brief move to
 * [Cancelled — Service Voided] through the engine (the division-specific
 * Account-Lead gate is a code guard here, stricter than the engine's
 * division-agnostic requireLead). An already voided/Done Service cannot be
 * re-voided (LockedFieldError).
 *
 * **Scope narrowed 2026-09-28 (T-2d, "VOID-DUA-LANGKAH DIPUTUS"):** this instant
 * path now only ever succeeds from the THREE pre-execution states
 * (`[Awaiting Onboarding]`, `[Strategy Approved]`, `[Briefed]`) — the owner's
 * decision left those three untouched deliberately. `[In Execution]` and
 * `[On Hold]` no longer have a direct edge to Voided (`sm_edges` removed it for
 * `[In Execution]`, and never had one for `[On Hold]`); a Service in either of
 * those two now goes through `requestVoid` → `approveVoid`/`rejectVoid` below.
 * The engine enforces this — `statemachine.transition` simply fails for a
 * Service in one of those two states, same as any other blocked edge.
 */
export async function voidService(sql: Sql, actor: Actor, serviceId: string, reason: string): Promise<VoidResult> {
  if (!canVoidService(actor)) {
    throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  }
  const why = (reason ?? '').trim();
  if (why === '') {
    throw new IncompleteError();
  }

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await tx<{ id: string; status: string; client_id: string }[]>`
      select id, status, client_id from services where id = ${serviceId} for update`;
    if (svc.length === 0) {
      throw new NotFoundError('service not found');
    }
    if (svc[0].status === SERVICE_VOIDED || svc[0].status === SERVICE_DONE || svc[0].status === SERVICE_REFUNDED) {
      throw new LockedFieldError(); // already terminal — nothing to void
    }
    await assertNoPendingRefund(tx, serviceId);

    const sres = await statemachine.transition(ex.sm, {
      machine: 'service', entityType: 'service', table: 'services', entityId: serviceId, to: SERVICE_VOIDED, actor,
    });
    if (!sres.ok) {
      throw new LockedFieldError();
    }

    const { voidedBriefs, skippedApprovedBriefs } = await cascadeVoidBriefs(ex, tx, serviceId, actor);

    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_voided', beforeJson: { status: svc[0].status },
      afterJson: {
        status: SERVICE_VOIDED, reason: why, voided_briefs: voidedBriefs,
        skipped_approved_briefs: skippedApprovedBriefs,
      },
      createdBy: actor.employeeId,
    });
    return { serviceId, voidedBriefs, skippedApprovedBriefs };
  });
}

// ---------------------------------------------------------------------------
// Hold Service — TWO-STEP (T-2 / RM-2 + T-2b, owner decision 2026-08-14). A
// running Service is paused ("On Hold") when a client asks to suspend delivery,
// but only through an approval: the AM REQUESTS ([In Execution] → [Hold
// Requested]) and the Head of Account APPROVES ([Hold Requested] → [On Hold]) or
// REJECTS (→ back to [In Execution]). Resume ([On Hold] → [In Execution]) is the
// Head's too. `[Hold Requested]` is still "active" — the client keeps getting
// recaps until the hold is actually approved.
//
// The point of [On Hold] is RM-2: a Client whose services are ALL On Hold is no
// longer active, so the weekly-recap job (`wrr_monday_job`) stops opening recaps
// for it (the exclusion lives in that SQL job) — but it STAYS in the Client
// Health report with a hold note. A hold does NOT cascade to child Briefs/Assets/
// Campaigns: it only suspends the recap/scoring obligation.
//
// Each step appends to audit_log and (T-2c) emits a v8 notification: request →
// Head of Account; approve/reject/resume → the owning AM.
// ---------------------------------------------------------------------------

export const SERVICE_ON_HOLD = '[On Hold]';
export const SERVICE_IN_EXECUTION = '[In Execution]';
export const SERVICE_HOLD_REQUESTED = '[Hold Requested]';

/** canRequestHold: the owning AM, an Account lead, or Director may REQUEST a hold. */
export function canRequestHold(actor: Actor, ownerAm: string): boolean {
  if (actor.role.director) return true;
  if (permission.inDivision(actor, ACCOUNT_DIVISION)) {
    if (actor.role.level === permission.LevelSpv) return true;
    if (actor.employeeId === ownerAm) return true; // owning AM
  }
  // Lead (tim, 2026-12-15): klien yang AM-nya anggota timnya.
  return permission.isTeamLeadOf(actor, ownerAm);
}

/** canApproveHold: Head of Account (Account Lead) or Director — approve / reject / resume. */
export function canApproveHold(actor: Actor): boolean {
  return actor.role.director ||
    (permission.inDivision(actor, ACCOUNT_DIVISION) && actor.role.level === permission.LevelSpv);
}

/** A service row with its owning AM (for hold gating + notif recipients). */
async function lockServiceWithOwner(tx: Queryable, serviceId: string): Promise<{ status: string; ownerAm: string }> {
  const rows = await tx<{ status: string; owner_am: string | null }[]>`
    select s.status, c.assigned_am_id as owner_am
      from services s join clients c on c.id = s.client_id
     where s.id = ${serviceId} for update of s`;
  if (rows.length === 0) throw new NotFoundError('service not found');
  return { status: rows[0].status, ownerAm: rows[0].owner_am ?? '' };
}

async function moveService(ex: ReturnType<typeof executors>, serviceId: string, to: string, actor: Actor): Promise<void> {
  const res = await statemachine.transition(ex.sm, {
    machine: 'service', entityType: 'service', table: 'services', entityId: serviceId, to, actor,
  });
  if (!res.ok) throw new ServiceStateError();
}

/**
 * requestHold moves a Service [In Execution] → [Hold Requested] (T-2b). The owning
 * AM / Account lead / Director, reason mandatory, audited; notifies Head of
 * Account. A Service not [In Execution] is rejected (ServiceStateError → 409).
 */
export async function requestHold(sql: Sql, actor0: Actor, serviceId: string, reason: string): Promise<void> {
  const actor = await withLeadTeam(sql, actor0);
  const why = (reason ?? '').trim();
  if (why === '') throw new IncompleteError();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (!canRequestHold(actor, svc.ownerAm)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
    await assertNoPendingRefund(tx, serviceId);
    if (svc.status !== SERVICE_IN_EXECUTION) throw new ServiceStateError();
    await moveService(ex, serviceId, SERVICE_HOLD_REQUESTED, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_hold_requested', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_HOLD_REQUESTED, reason: why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceHoldRequested,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId, division: ACCOUNT_DIVISION,
    });
  });
}

/**
 * approveHold moves a Service [Hold Requested] → [On Hold] (T-2b). Head of Account
 * / Director. Audited; notifies the owning AM. A Service not [Hold Requested] is
 * rejected (ServiceStateError → 409).
 */
export async function approveHold(sql: Sql, actor: Actor, serviceId: string): Promise<void> {
  if (!canApproveHold(actor)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (svc.status !== SERVICE_HOLD_REQUESTED) throw new ServiceStateError();
    await moveService(ex, serviceId, SERVICE_ON_HOLD, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_held', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_ON_HOLD }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceHeld,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: svc.ownerAm === '' ? [] : [svc.ownerAm],
    });
  });
}

/**
 * rejectHold moves a Service [Hold Requested] → [In Execution] (T-2b) — the Head
 * declines the AM's hold request. Head of Account / Director. Audited; notifies
 * the owning AM. A Service not [Hold Requested] is rejected (ServiceStateError → 409).
 */
export async function rejectHold(sql: Sql, actor: Actor, serviceId: string, reason: string): Promise<void> {
  if (!canApproveHold(actor)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  const why = (reason ?? '').trim();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (svc.status !== SERVICE_HOLD_REQUESTED) throw new ServiceStateError();
    await moveService(ex, serviceId, SERVICE_IN_EXECUTION, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_hold_rejected', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_IN_EXECUTION, reason: why === '' ? null : why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceHoldRejected,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: svc.ownerAm === '' ? [] : [svc.ownerAm],
    });
  });
}

/** One Service sitting in [Hold Requested], waiting on the Head of Account's call. */
export interface PendingHoldRequest {
  serviceId: string;
  clientId: string;
  toko: string;
  namaPic: string;
  serviceName: string;
  ownerAm: string | null;
  ownerAmNama: string;
  /**
   * When the hold was ASKED FOR. Sourced from the `service_hold_requested` audit
   * row, falling back to the Service's birth timestamp: `services` has no
   * `updated_at` column and never did (`20260722053923_wave1_money_path.sql`),
   * so the original `select s.updated_at` here made this whole queue answer 500
   * — the reason `/persetujuan` renders per-section errors and this section was
   * always one of them.
   */
  updatedAt: Date;
  /**
   * The MANDATORY reason the AM typed on `requestHold`. It is only ever written
   * to the audit row (`service_hold_requested`.after_json.reason) — services has
   * no column for it — so the queue reads it back from there. Without it the Head
   * is asked to approve a pause with no stated cause, which is the one fact the
   * decision actually turns on. Empty string when the audit row is unreadable
   * (RLS: a requester outside the approver's division) — render `—`, never a lie.
   */
  reason: string;
  requestedBy: string;
  requestedByNama: string;
}

/**
 * pendingHoldRequests lists every Service in [Hold Requested], oldest first —
 * the "Perlu Persetujuan Saya" queue for Head of Account / Director
 * (`canApproveHold`'s exact set). Row read itself is RLS-scoped
 * (`services_select`'s Account-lead-division arm already covers this), but an
 * owning AM would ALSO pass that RLS arm for their own client — this is an
 * approval queue, not a visibility list, so it gates explicitly and returns
 * empty for anyone who cannot actually decide.
 */
export async function pendingHoldRequests(sql: Queryable, actor: Actor): Promise<PendingHoldRequest[]> {
  if (!canApproveHold(actor)) return [];
  const rows = await sql<{
    id: string; client_id: string; toko: string; nama_pic: string; name: string;
    assigned_am_id: string | null; owner_am_nama: string | null; updated_at: Date;
    reason: string | null; requested_by: string | null; requested_by_nama: string | null;
  }[]>`
    select s.id, s.client_id, c.toko, c.nama_pic, s.name, c.assigned_am_id,
           private.employee_display_name(c.assigned_am_id) as owner_am_nama,
           coalesce(req.created_at, s.created_at) as updated_at,
           req.reason, req.actor_employee_id as requested_by,
           private.employee_display_name(req.actor_employee_id) as requested_by_nama
      from services s
      join clients c on c.id = s.client_id
      -- The stated cause of the pause. LATERAL + limit 1 = the LATEST request:
      -- a Service can be held, resumed and held again, and the Head must read
      -- the reason for the request in front of them, not the first one ever.
      left join lateral (
        select a.after_json->>'reason' as reason, a.actor_employee_id, a.created_at
          from audit_log a
         where a.entity_type = 'service' and a.entity_id = s.id
           and a.action = 'service_hold_requested'
         order by a.created_at desc, a.id desc
         limit 1
      ) req on true
     where s.status = ${SERVICE_HOLD_REQUESTED}
     order by coalesce(req.created_at, s.created_at) asc, s.id asc`;
  return rows.map((r) => ({
    serviceId: r.id, clientId: r.client_id, toko: r.toko, namaPic: r.nama_pic, serviceName: r.name,
    ownerAm: r.assigned_am_id, ownerAmNama: r.owner_am_nama ?? '', updatedAt: r.updated_at,
    reason: r.reason ?? '', requestedBy: r.requested_by ?? '',
    requestedByNama: r.requested_by_nama ?? '',
  }));
}

/**
 * resumeService moves a Service [On Hold] → [In Execution] (T-2b). Head of Account
 * / Director. Audited; notifies the owning AM. A Service not [On Hold] is rejected
 * (ServiceStateError → 409).
 */
export async function resumeService(sql: Sql, actor: Actor, serviceId: string, reason: string): Promise<void> {
  if (!canApproveHold(actor)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  const why = (reason ?? '').trim();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (svc.status !== SERVICE_ON_HOLD) throw new ServiceStateError();
    await moveService(ex, serviceId, SERVICE_IN_EXECUTION, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_resumed', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_IN_EXECUTION, reason: why === '' ? null : why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceResumed,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: svc.ownerAm === '' ? [] : [svc.ownerAm],
    });
  });
}

// ---------------------------------------------------------------------------
// Void Service — TWO-STEP (T-2d, owner decision `docs/DECISIONS.md` 2026-09-28
// "VOID-DUA-LANGKAH DIPUTUS"). Mirrors T-2b Hold Service PERSIS: staff
// REQUESTS ([In Execution] → [Void Requested] or [On Hold] → [Void Requested],
// `require_lead=false`), Head of Account (Account Lead) or Director APPROVES
// (→ [Cancelled — Service Voided], cascading to child Briefs same as the old
// instant void) or REJECTS (→ back to whichever of the two states it came
// from). Owner's own words: "yg bisa void service Account Head (Anthy), bisa
// diajukan oleh staff tapi persetujuan akhir harus dari anthy" — requester =
// owning AM / Account lead / Director (`canRequestVoid`, identical shape to
// `canRequestHold`); approver = Head of Account / Director (`canApproveVoid`,
// identical shape to `canApproveHold`).
//
// Origin scope is DELIBERATELY narrow: only `[In Execution]` (the normal case,
// replacing the old direct edge) and `[On Hold]` (brand new — no void edge
// existed for it before) become two-step. The THREE pre-execution states
// (`[Awaiting Onboarding]`, `[Strategy Approved]`, `[Briefed]`) are OUT OF
// SCOPE — `canVoidService`/`voidService` above are UNCHANGED for them.
//
// THE ONE GENUINELY NEW MECHANISM HERE (no direct precedent, though the
// pattern it borrows is precedented): `[Void Requested]` pools requests from
// TWO different origins, so a plain `require_lead` reject edge back to a fixed
// state cannot work — one `[Void Requested]` row rejected the wrong way would
// silently resurrect a Service into the wrong state. `rejectVoid` instead
// reads the LATEST `service_void_requested` audit row for this Service
// (`before_json->>'status'`) to recover which of the two origins it actually
// came from, then validates that value is one of the two legal origins before
// transitioning — defense against a corrupt/unexpected audit trail. Reading
// the latest matching audit row to recover a fact `services` itself has no
// column for is the SAME technique `pendingHoldRequests`'s LATERAL join
// already uses for `reason` (and Paket V's `salesperf.loadVoidTimestamps`
// uses for `after_json->>'status'`) — not a new idea, just the first time this
// codebase needs it to pick a TRANSITION TARGET rather than display text.
//
// Cascade to child Briefs (`cascadeVoidBriefs`, shared with the untouched
// instant `voidService`) now happens ONLY at approve time — the moment the
// Service actually becomes Voided — never at request time, since a request
// that gets rejected must leave every child Brief exactly as it was.
//
// Each step appends to audit_log and emits a v20 notification: request → Head
// of Account (`leadsOfDivision`, mirrors Hold's request event); approve/
// reject → the owning AM (`explicit`, mirrors Hold's approve/reject events).
// Migration `20261211010000_t2d_void_twostep.sql`.
// ---------------------------------------------------------------------------

export const SERVICE_VOID_REQUESTED = '[Void Requested]';

/** canRequestVoid: the owning AM, an Account lead, or Director may REQUEST a void. */
export function canRequestVoid(actor: Actor, ownerAm: string): boolean {
  if (actor.role.director) return true;
  if (permission.inDivision(actor, ACCOUNT_DIVISION)) {
    if (actor.role.level === permission.LevelSpv) return true;
    if (actor.employeeId === ownerAm) return true; // owning AM
  }
  // Lead (tim, 2026-12-15): klien yang AM-nya anggota timnya.
  return permission.isTeamLeadOf(actor, ownerAm);
}

/** canApproveVoid: Head of Account (Account Lead) or Director — approve / reject. */
export function canApproveVoid(actor: Actor): boolean {
  return actor.role.director ||
    (permission.inDivision(actor, ACCOUNT_DIVISION) && actor.role.level === permission.LevelSpv);
}

/**
 * requestVoid moves a Service [In Execution] → [Void Requested] OR
 * [On Hold] → [Void Requested] (T-2d) — the two legal origins. The owning AM /
 * Account lead / Director, reason mandatory, audited; notifies Head of
 * Account. A Service in neither origin state is rejected (ServiceStateError →
 * 409). `beforeJson.status` here is exactly what `approveVoid`/`rejectVoid`
 * later read back to recover which origin this request came from — it is not
 * incidental bookkeeping.
 */
export async function requestVoid(sql: Sql, actor0: Actor, serviceId: string, reason: string): Promise<void> {
  const actor = await withLeadTeam(sql, actor0);
  const why = (reason ?? '').trim();
  if (why === '') throw new IncompleteError();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (!canRequestVoid(actor, svc.ownerAm)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
    await assertNoPendingRefund(tx, serviceId);
    if (svc.status !== SERVICE_IN_EXECUTION && svc.status !== SERVICE_ON_HOLD) throw new ServiceStateError();
    await moveService(ex, serviceId, SERVICE_VOID_REQUESTED, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_void_requested', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_VOID_REQUESTED, reason: why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceVoidRequested,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId, division: ACCOUNT_DIVISION,
    });
  });
}

/**
 * approveVoid moves a Service [Void Requested] → [Cancelled — Service Voided]
 * (T-2d), Head of Account / Director, and runs the SAME cascade
 * (`cascadeVoidBriefs`) the old instant `voidService` ran — child Briefs not
 * yet [Approved] follow it into Voided, [Approved] ones are left standing and
 * reported back. Audited; notifies the owning AM. A Service not
 * [Void Requested] is rejected (ServiceStateError → 409).
 */
export async function approveVoid(sql: Sql, actor: Actor, serviceId: string): Promise<VoidResult> {
  if (!canApproveVoid(actor)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (svc.status !== SERVICE_VOID_REQUESTED) throw new ServiceStateError();
    await moveService(ex, serviceId, SERVICE_VOIDED, actor);
    const { voidedBriefs, skippedApprovedBriefs } = await cascadeVoidBriefs(ex, tx, serviceId, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_voided', beforeJson: { status: svc.status },
      afterJson: {
        status: SERVICE_VOIDED, voided_briefs: voidedBriefs,
        skipped_approved_briefs: skippedApprovedBriefs,
      },
      createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceVoided,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: svc.ownerAm === '' ? [] : [svc.ownerAm],
    });
    return { serviceId, voidedBriefs, skippedApprovedBriefs };
  });
}

/**
 * rejectVoid moves a Service [Void Requested] back to whichever of the two
 * legal origins ([In Execution] or [On Hold]) it actually came from (T-2d) —
 * the Head declines the request. Head of Account / Director. The origin is
 * recovered from the LATEST `service_void_requested` audit row's
 * `before_json.status` (see the block comment above); if that row is missing
 * or its value is not one of the two legal origins, this throws rather than
 * guessing a target — the state machine only ever reaches [Void Requested]
 * through that exact audit-writing transition, so either case means the audit
 * trail is corrupt, not that a default is safe. Audited; notifies the owning
 * AM. A Service not [Void Requested] is rejected (ServiceStateError → 409).
 */
export async function rejectVoid(sql: Sql, actor: Actor, serviceId: string, reason: string): Promise<void> {
  if (!canApproveVoid(actor)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  const why = (reason ?? '').trim();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (svc.status !== SERVICE_VOID_REQUESTED) throw new ServiceStateError();

    const originRows = await tx<{ status: string | null }[]>`
      select a.before_json->>'status' as status
        from audit_log a
       where a.entity_type = 'service' and a.entity_id = ${serviceId}
         and a.action = 'service_void_requested'
       order by a.created_at desc, a.id desc
       limit 1`;
    const origin = originRows[0]?.status ?? null;
    if (origin !== SERVICE_IN_EXECUTION && origin !== SERVICE_ON_HOLD) {
      throw new Error(
        `rejectVoid: could not recover a valid origin state for service ${serviceId} ` +
        `(service_void_requested audit lookback returned ${origin === null ? 'no row' : JSON.stringify(origin)})`,
      );
    }

    await moveService(ex, serviceId, origin, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_void_rejected', beforeJson: { status: svc.status },
      afterJson: { status: origin, reason: why === '' ? null : why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceVoidRejected,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: svc.ownerAm === '' ? [] : [svc.ownerAm],
    });
  });
}

/** One Service sitting in [Void Requested], waiting on the Head of Account's call. */
export interface PendingVoidRequest {
  serviceId: string;
  clientId: string;
  toko: string;
  namaPic: string;
  serviceName: string;
  ownerAm: string | null;
  ownerAmNama: string;
  updatedAt: Date;
  /** The MANDATORY reason typed on `requestVoid` (audit-only, mirrors PendingHoldRequest). */
  reason: string;
  requestedBy: string;
  requestedByNama: string;
  /**
   * Which state this request came FROM — `[In Execution]` or `[On Hold]` —
   * read back from the SAME audit row `rejectVoid` uses to recover its reject
   * target (§ block comment above). Not cosmetic: voiding a Service that was
   * actively running is a different decision from voiding one already paused,
   * and `[Void Requested]` alone no longer tells the approver which one this
   * is. Empty string only if the audit row is unreadable (RLS) or missing.
   */
  originStatus: string;
}

/**
 * pendingVoidRequests lists every Service in [Void Requested], oldest first —
 * the "Perlu Persetujuan Saya" queue for Head of Account / Director
 * (`canApproveVoid`'s exact set). Mirrors `pendingHoldRequests` exactly,
 * including the RLS caveat: an owning AM would ALSO pass the read-scope RLS
 * arm for their own client, but this is an approval queue, not a visibility
 * list, so it gates explicitly and returns empty for anyone who cannot
 * actually decide.
 */
export async function pendingVoidRequests(sql: Queryable, actor: Actor): Promise<PendingVoidRequest[]> {
  if (!canApproveVoid(actor)) return [];
  const rows = await sql<{
    id: string; client_id: string; toko: string; nama_pic: string; name: string;
    assigned_am_id: string | null; owner_am_nama: string | null; updated_at: Date;
    reason: string | null; requested_by: string | null; requested_by_nama: string | null;
    origin_status: string | null;
  }[]>`
    select s.id, s.client_id, c.toko, c.nama_pic, s.name, c.assigned_am_id,
           private.employee_display_name(c.assigned_am_id) as owner_am_nama,
           coalesce(req.created_at, s.created_at) as updated_at,
           req.reason, req.actor_employee_id as requested_by,
           private.employee_display_name(req.actor_employee_id) as requested_by_nama,
           req.origin_status
      from services s
      join clients c on c.id = s.client_id
      -- Same LATERAL + latest-row pattern as pendingHoldRequests, plus
      -- before_json status — the origin rejectVoid would recover for this
      -- exact row, surfaced here so the approver sees it too.
      left join lateral (
        select a.after_json->>'reason' as reason, a.before_json->>'status' as origin_status,
               a.actor_employee_id, a.created_at
          from audit_log a
         where a.entity_type = 'service' and a.entity_id = s.id
           and a.action = 'service_void_requested'
         order by a.created_at desc, a.id desc
         limit 1
      ) req on true
     where s.status = ${SERVICE_VOID_REQUESTED}
     order by coalesce(req.created_at, s.created_at) asc, s.id asc`;
  return rows.map((r) => ({
    serviceId: r.id, clientId: r.client_id, toko: r.toko, namaPic: r.nama_pic, serviceName: r.name,
    ownerAm: r.assigned_am_id, ownerAmNama: r.owner_am_nama ?? '', updatedAt: r.updated_at,
    reason: r.reason ?? '', requestedBy: r.requested_by ?? '',
    requestedByNama: r.requested_by_nama ?? '', originStatus: r.origin_status ?? '',
  }));
}

// ---------------------------------------------------------------------------
// Close Service — TWO-STEP (O75, owner decision 2026-09-18). `[In Execution] →
// Done` existed in `sm_edges` since the machine was born but had NO caller — no
// Service could ever reach a terminal state. Mirrors T-2b Hold exactly: the
// owning Account/AM REQUESTS ([In Execution] → [Closure Requested]), the
// approver APPROVES (→ Done, terminal) or REJECTS (→ [In Execution]).
//
// Approver since 2026-12-29 (docs/decisions/2026-12-29-penutupan-service-disetujui-spv-account.md):
// SPV Account. O75 had made it Director only; the owner moved it to SPV
// Account, so the gate now has Hold's and Void's shape (SPV Account OR
// Director).
//
// Minimum gate (owner's own words): "seluruh Brief aktif sudah selesai".
// Checked at REQUEST time and re-checked at APPROVE time (a request does not
// freeze Briefs — one could regress between the two steps), against the same
// `[Approved]`/voided vocabulary `voidService` already uses. A Service with
// zero Briefs trivially passes (nothing to be incomplete).
//
// Each step appends to audit_log and emits a v19 notification: request →
// SPV Account holders only (`spvAccountIds`); approve/reject → the owning AM.
// ---------------------------------------------------------------------------

export const SERVICE_CLOSURE_REQUESTED = '[Closure Requested]';

/** No active (non-voided) Brief on this Service may be anything but [Approved]. */
export const MSG_SERVICE_CLOSURE_BRIEFS_INCOMPLETE =
  '[seluruh Brief aktif pada Service ini harus berstatus Approved sebelum penutupan bisa diajukan]';

/** canRequestClosure: the owning AM, an Account lead, or Director may REQUEST closure. */
export function canRequestClosure(actor: Actor, ownerAm: string): boolean {
  if (actor.role.director) return true;
  if (permission.inDivision(actor, ACCOUNT_DIVISION)) {
    if (actor.role.level === permission.LevelSpv) return true;
    if (actor.employeeId === ownerAm) return true; // owning AM
  }
  // Lead (tim, 2026-12-15): klien yang AM-nya anggota timnya.
  return permission.isTeamLeadOf(actor, ownerAm);
}

/**
 * canApproveClosure: SPV Account (primary or additional SPV division) or
 * Director (2026-12-29, supersedes O75's Director-only approver). Director
 * stays as the usual override. A team Lead, staff and OD cannot decide. Like
 * Hold and Void, an approver may decide their own request.
 */
export function canApproveClosure(actor: Actor): boolean {
  return permission.isSpv(actor, ACCOUNT_DIVISION);
}

/**
 * Active employees who hold SPV Account, the recipients of
 * `service_closure_requested`. Candidates come from `private.atasan_divisi`
 * (NOTIF-ATASAN 2026-12-25) with no staff attached, then are narrowed to real
 * SPVs by the gate's own predicate (that function also returns people whose
 * job title maps to `lead`, who cannot decide). Directors are not notified.
 */
async function spvAccountIds(tx: Queryable): Promise<string[]> {
  const rows = await tx<{ c: unknown }[]>`
    select public.employee_claims(t.id) as c
      from private.atasan_divisi(${ACCOUNT_DIVISION}, array[]::text[]) as t(id)
     order by t.id`;
  return rows
    .map((r) => permission.actorFromClaims(r.c))
    .filter((a) => permission.isSpvOf(a, ACCOUNT_DIVISION))
    .map((a) => a.employeeId);
}

/** Every active (non-voided) Brief on the Service must already be [Approved]. */
async function assertBriefsCloseable(tx: Queryable, serviceId: string): Promise<void> {
  const briefs = await tx<{ id: string; status: string }[]>`
    select id, status from briefs where service_id = ${serviceId} for update`;
  const notReady = briefs.some((b) => b.status !== BRIEF_APPROVED && b.status !== SERVICE_VOIDED);
  if (notReady) {
    throw new ServiceStateError(MSG_SERVICE_CLOSURE_BRIEFS_INCOMPLETE);
  }
}

/**
 * assertLaporanPdtTerbit is the PDT-WAJIB-STRG gate (owner decision 2026-12-23):
 * a Service that uses a STRG- cannot be closed while one of its mandatory
 * monthly Laporan PDT is not yet published. Services without a STRG-, or created
 * before the rule, always pass (the rule lives in `pdt-wajib.ts`).
 */
async function assertLaporanPdtTerbit(tx: Queryable, serviceId: string): Promise<void> {
  const penahan = await laporanPenahanTutup(tx, serviceId);
  if (penahan.length > 0) throw new ServiceStateError(msgTutupTertahan(penahan));
}

/**
 * requestClosure moves a Service [In Execution] → [Closure Requested] (O75). The
 * owning AM / Account lead / Director, reason mandatory, audited; notifies
 * SPV Account holders. Blocked (ServiceStateError) if any active Brief is not yet
 * [Approved], if a mandatory Laporan PDT is not yet published (PDT-WAJIB-STRG),
 * or if the Service is not [In Execution].
 */
export async function requestClosure(sql: Sql, actor0: Actor, serviceId: string, reason: string): Promise<void> {
  const actor = await withLeadTeam(sql, actor0);
  const why = (reason ?? '').trim();
  if (why === '') throw new IncompleteError();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (!canRequestClosure(actor, svc.ownerAm)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
    await assertNoPendingRefund(tx, serviceId);
    if (svc.status !== SERVICE_IN_EXECUTION) throw new ServiceStateError();
    await assertBriefsCloseable(tx, serviceId);
    await assertLaporanPdtTerbit(tx, serviceId);
    await moveService(ex, serviceId, SERVICE_CLOSURE_REQUESTED, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_closure_requested', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_CLOSURE_REQUESTED, reason: why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceClosureRequested,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: await spvAccountIds(tx),
    });
  });
}

/**
 * approveClosure moves a Service [Closure Requested] → Done (O75), terminal.
 * SPV Account / Director. Re-checks the Brief gate and the Laporan PDT gate (either may
 * have regressed since the request, e.g. a report withdrawn). Audited; notifies the owning AM. A Service not [Closure Requested]
 * is rejected (ServiceStateError → 409).
 */
export async function approveClosure(sql: Sql, actor: Actor, serviceId: string): Promise<void> {
  if (!canApproveClosure(actor)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (svc.status !== SERVICE_CLOSURE_REQUESTED) throw new ServiceStateError();
    await assertBriefsCloseable(tx, serviceId);
    await assertLaporanPdtTerbit(tx, serviceId);
    await moveService(ex, serviceId, SERVICE_DONE, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_closed', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_DONE }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceClosed,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: svc.ownerAm === '' ? [] : [svc.ownerAm],
    });
  });
}

/**
 * rejectClosure moves a Service [Closure Requested] → [In Execution] (O75) — the
 * approver (SPV Account / Director) declines the closure request. Audited; notifies the
 * owning AM. A Service not [Closure Requested] is rejected (ServiceStateError → 409).
 */
export async function rejectClosure(sql: Sql, actor: Actor, serviceId: string, reason: string): Promise<void> {
  if (!canApproveClosure(actor)) throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
  const why = (reason ?? '').trim();
  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockServiceWithOwner(tx, serviceId);
    if (svc.status !== SERVICE_CLOSURE_REQUESTED) throw new ServiceStateError();
    await moveService(ex, serviceId, SERVICE_IN_EXECUTION, actor);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'service_closure_rejected', beforeJson: { status: svc.status },
      afterJson: { status: SERVICE_IN_EXECUTION, reason: why === '' ? null : why }, createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.ServiceClosureRejected,
      entityType: 'service', entityId: serviceId, actor: actor.employeeId,
      explicitRecipients: svc.ownerAm === '' ? [] : [svc.ownerAm],
    });
  });
}

/** One Service sitting in [Closure Requested], waiting on the approver's call. */
export interface PendingClosureRequest {
  serviceId: string;
  clientId: string;
  toko: string;
  namaPic: string;
  serviceName: string;
  ownerAm: string | null;
  ownerAmNama: string;
  updatedAt: Date;
  /** The MANDATORY reason the AM typed on `requestClosure` (audit-only, mirrors PendingHoldRequest). */
  reason: string;
  requestedBy: string;
  requestedByNama: string;
}

/**
 * pendingClosureRequests lists every Service in [Closure Requested], oldest
 * first — the approver's "Perlu Persetujuan Saya" queue (`canApproveClosure`'s
 * exact set). Row read itself is RLS-scoped; this gates explicitly and returns
 * empty for anyone who cannot actually decide (mirrors `pendingHoldRequests`).
 */
export async function pendingClosureRequests(sql: Queryable, actor: Actor): Promise<PendingClosureRequest[]> {
  if (!canApproveClosure(actor)) return [];
  const rows = await sql<{
    id: string; client_id: string; toko: string; nama_pic: string; name: string;
    assigned_am_id: string | null; owner_am_nama: string | null; updated_at: Date;
    reason: string | null; requested_by: string | null; requested_by_nama: string | null;
  }[]>`
    select s.id, s.client_id, c.toko, c.nama_pic, s.name, c.assigned_am_id,
           private.employee_display_name(c.assigned_am_id) as owner_am_nama,
           coalesce(req.created_at, s.created_at) as updated_at,
           req.reason, req.actor_employee_id as requested_by,
           private.employee_display_name(req.actor_employee_id) as requested_by_nama
      from services s
      join clients c on c.id = s.client_id
      left join lateral (
        select a.after_json->>'reason' as reason, a.actor_employee_id, a.created_at
          from audit_log a
         where a.entity_type = 'service' and a.entity_id = s.id
           and a.action = 'service_closure_requested'
         order by a.created_at desc, a.id desc
         limit 1
      ) req on true
     where s.status = ${SERVICE_CLOSURE_REQUESTED}
     order by coalesce(req.created_at, s.created_at) asc, s.id asc`;
  return rows.map((r) => ({
    serviceId: r.id, clientId: r.client_id, toko: r.toko, namaPic: r.nama_pic, serviceName: r.name,
    ownerAm: r.assigned_am_id, ownerAmNama: r.owner_am_nama ?? '', updatedAt: r.updated_at,
    reason: r.reason ?? '', requestedBy: r.requested_by ?? '',
    requestedByNama: r.requested_by_nama ?? '',
  }));
}

// ---------------------------------------------------------------------------
// Payment-intent handoff (M4 §5) — Sales → Admin & Finance.
//
// The Sales PIC's single client-level declaration that routes the Client Record
// into Finance's queue. A bridge, not a duplicate of M5: the scheme is stamped on
// BOTH `clients.payment_intent` (M4's own field) and the linked
// `transactions.payment_intent_scheme` (M5 §8.3 — "Set by Sales (Module 4 §5);
// changeable by Finance with logged reason") in ONE DB transaction, each with its
// own before→after audit row (house rule #3).
//
// Setting the intent does NOT confirm money received (§5 Rule 3) and does NOT
// release the client to Account — it only records which scheme Finance should
// expect to verify against. The Transaction is already in Finance's queue from
// the moment closing created it at `[Menunggu Verifikasi]` (M5 §3 Rule 1), so no
// routing write is needed here.
//
// No notification fires: M4 §5 Flow 2 says "system … notifies Finance", but the
// FROZEN notification catalog has no matching event and cannot be extended
// unilaterally. The deferral is the logged W1-13 decision (same precedent as
// W1-16's released-to-Account deferral) — nothing is functionally lost because
// the Transaction is already visible to Finance.
//
// Installment schedules for Termin / Bayar di Belakang are built through M5's
// `finance.createSchedule`; this module never creates installments.
//
// Port of archive/backend-go/internal/module4_client/intent.go.
// ---------------------------------------------------------------------------

/**
 * Payment Intent options — verbatim M4 §5 Rule 2 (`[Bayar Penuh (Lunas)]` is the
 * UI default; the other three are equally valid). These alias the M5 scheme
 * constants — the exact same stored string seen from two modules — rather than
 * re-typing them, so the two can never silently drift (mirrors how Go aliases
 * `module5_finance.Scheme*`).
 */
export const INTENT_LUNAS = finance.SCHEME_LUNAS;
export const INTENT_SEBAGIAN = finance.SCHEME_SEBAGIAN;
export const INTENT_TERMIN = finance.SCHEME_TERMIN;
export const INTENT_DI_BELAKANG = finance.SCHEME_DI_BELAKANG;

const VALID_INTENTS = new Set<string>([INTENT_LUNAS, INTENT_SEBAGIAN, INTENT_TERMIN, INTENT_DI_BELAKANG]);

/**
 * §5 Flow 1 authority: the client's Primary Sales PIC (identity match) or a
 * Director. Deliberately NOT level-gated — a Sales Lead who is not this client's
 * PIC is denied exactly like any other non-owning salesperson, because §5 Flow 1
 * names "the Sales PIC" specifically and the §4 lock matrix treats "Sales PIC"
 * and "Sales Lead" as separate authorities. Members of the Sales Allocation are
 * likewise denied (they get read access, not the handoff). Decided 2026-07-10
 * (W1-13) in `docs/DECISIONS.md`.
 */
export function canSetPaymentIntent(actor: Actor, salesPicId: string): boolean {
  if (actor.role.director) {
    return true;
  }
  return permission.inDivision(actor, SALES_DIVISION) && actor.employeeId === salesPicId;
}

/**
 * setPaymentIntent performs the M4 §5 handoff: the Primary Sales PIC (or a
 * Director) declares the payment scheme on the Client Record and its linked
 * Transaction.
 *
 * Blocked (IntentLockedError → 409) once Finance has recorded ANY verification or
 * the Transaction has moved off `[Menunggu Verifikasi]`: from that point the
 * scheme is Finance's, and `finance.changeScheme` (M5-OA-6) is the only path.
 * This module refuses rather than duplicating that logic.
 *
 * Both rows are locked FOR UPDATE before the checks so a concurrent Finance
 * verification cannot slip between the read and the write.
 */
export async function setPaymentIntent(
  sql: Sql,
  actor: Actor,
  clientId: string,
  intent: string,
): Promise<void> {
  if (!VALID_INTENTS.has(intent)) {
    throw new IncompleteError();
  }

  await withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<{ sales_pic_id: string | null; transaction_id: string | null; payment_intent: string | null }[]>`
      select sales_pic_id, transaction_id, payment_intent
        from clients where id = ${clientId} for update`;
    if (rows.length === 0) {
      throw new NotFoundError();
    }
    const { sales_pic_id: salesPicId, transaction_id: transactionId, payment_intent: beforeIntent } = rows[0];

    if (!canSetPaymentIntent(actor, salesPicId ?? '')) {
      throw new ForbiddenError(bi.TRANSITION_ROLE_DENIED);
    }
    if (transactionId === null || transactionId === '') {
      // Every client is born with a linked Transaction at closing (M4 §2), so
      // this guards a malformed/legacy row — not a reachable user path.
      throw new NotFoundError('client has no linked transaction');
    }

    const trxRows = await tx<{ payment_status: string; payment_intent_scheme: string }[]>`
      select payment_status, payment_intent_scheme
        from transactions where id = ${transactionId} for update`;
    if (trxRows.length === 0) {
      throw new NotFoundError('transaction not found');
    }
    const { payment_status: trxStatus, payment_intent_scheme: beforeScheme } = trxRows[0];
    if (trxStatus !== finance.PAYMENT_MENUNGGU) {
      throw new IntentLockedError();
    }

    const ver = await tx<{ n: string }[]>`
      select count(*)::text as n from payment_verifications where transaction_id = ${transactionId}`;
    if (ver[0].n !== '0') {
      throw new IntentLockedError();
    }

    await tx`update clients set payment_intent = ${intent} where id = ${clientId}`;
    await tx`update transactions set payment_intent_scheme = ${intent} where id = ${transactionId}`;

    await ex.audit.insertAudit({
      entityType: 'client', entityId: clientId, actorEmployeeId: actor.employeeId,
      action: 'payment_intent:set',
      beforeJson: { payment_intent: beforeIntent ?? '' },
      afterJson: { payment_intent: intent },
      createdBy: actor.employeeId,
    });
    await ex.audit.insertAudit({
      entityType: 'transaction', entityId: transactionId, actorEmployeeId: actor.employeeId,
      action: 'payment_intent_scheme:set',
      beforeJson: { payment_intent_scheme: beforeScheme },
      afterJson: { payment_intent_scheme: intent },
      createdBy: actor.employeeId,
    });
  });
}

// ---------------------------------------------------------------------------
// Visibility read (M4 §6). Row scope is enforced by RLS (own / allocation /
// division / OD / Director), as with the other reads — the domain shapes rows.
// ---------------------------------------------------------------------------

/** One row in the client roster (M4 §6). */
export interface ClientListRow {
  id: string;
  toko: string;
  namaPic: string;
  kota: string;
  kategori: string;
  salesPicId: string;
  salesPicNama: string;
  assignedAmId: string | null;
  paymentIntent: string | null;
  releasedToAccountAt: Date | null;
  createdAt: Date;
  /**
   * FS-5b (feedback tim Sales 2026-09-09, lanjutan FS-5) — durasi kontrak yang
   * sedang berjalan, ringkas untuk daftar. FS-5 memberi jendela kontrak
   * lengkap ke Client Record (`ContractSection.tsx`); halaman roster
   * `/clients` sendiri tetap tidak menampilkannya sama sekali, dan itu justru
   * layar yang disebut pemilik. Kontrak TERBARU per klien (`tanggal_mulai
   * desc, id desc` — ordering yang sama dengan `listContractsForClient`),
   * bukan agregat: satu klien bisa punya banyak baris `contracts` (perpanjangan),
   * dan daftar hanya punya ruang untuk satu ringkasan.
   * `null` = klien ini belum punya kontrak (layanan sekali jadi tanpa durasi,
   * atau closing belum lahir) — dibedakan dari "0" secara eksplisit, bukan '—'
   * yang dipilih FE.
   */
  contractDurasiBulan: number | null;
  contractTanggalMulai: string | null;
  contractTanggalAkhir: string | null;
  /**
   * Feedback OD 27-10-2026 — saat closing (Closed-Success) klien ini. =
   * `clients.created_at`: `sales.close` melahirkan klien, transaksi, dan transisi
   * Closed-Success dalam SATU transaksi DB (`now()` sama). `null` = klien tidak
   * lahir dari closing CDPS (mis. Bridge MSDPS). DECISIONS 2026-10-27
   * "direktori-klien-tanggal-closing".
   */
  tanggalClosing: Date | null;
  /** Hari kalender WIB sejak closing — HANYA saat masih Menunggu Finance, selain itu `null`. */
  lamaMenungguHari: number | null;
}

/** Status Rilis di Direktori Klien: Menunggu Finance (`released_to_account_at` kosong) / Dirilis. */
export const STATUS_RILIS_MENUNGGU = 'menunggu_finance';
export const STATUS_RILIS_DIRILIS = 'dirilis';
/** Urutan roster: closing terbaru dulu (default) / terlama dulu (= paling lama menunggu). */
export const URUT_TERBARU = 'terbaru';
export const URUT_TERLAMA = 'terlama';

/** Filter server-side Direktori Klien (feedback OD 27-10-2026). Semua opsional. */
export interface ClientListFilter {
  /** `YYYY-MM-DD`, tanggal kalender WIB, inklusif. */
  closingDari?: string;
  /** `YYYY-MM-DD`, tanggal kalender WIB, inklusif. */
  closingSampai?: string;
  statusRilis?: string;
  urut?: string;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** WIB midnight of a `YYYY-MM-DD` as an instant; IncompleteError for anything else. */
function wibMidnight(ymd: string): Date {
  if (!YMD.test(ymd)) throw new IncompleteError();
  const t = new Date(`${ymd}T00:00:00+07:00`);
  // Round-trip guards impossible dates ('2026-02-30' rolls over in Date).
  if (Number.isNaN(t.getTime()) || tz.dateString(t) !== ymd) throw new IncompleteError();
  return t;
}

/** Rentang tanggal closing tanpa batas: sentinel jauh, supaya bind-nya tetap ber-tipe tanpa cabang SQL. */
const CLOSING_FROM_OPEN = new Date('0001-01-01T00:00:00.000Z');
const CLOSING_TO_OPEN = new Date('9999-12-31T23:59:59.999Z');

/** A validated ClientListFilter, as binds. */
interface ParsedClientListFilter {
  asc: boolean;
  statusRilis: string | null;
  filterByClosing: boolean;
  /** Inklusif: 00:00 WIB tanggal "dari". */
  closingFrom: Date;
  /** Eksklusif: 00:00 WIB sehari sesudah "sampai". */
  closingTo: Date;
}

/**
 * parseListFilter validates a ClientListFilter. Nilai tak dikenal / tanggal tak
 * valid ⇒ IncompleteError (400). Dipanggil route SEBELUM membuka koneksi
 * (galat parameter tidak perlu DB), dan lagi di listClients untuk pemanggil lain.
 * Tanpa batas = CLOSING_FROM_OPEN / CLOSING_TO_OPEN.
 */
export function parseListFilter(filter: ClientListFilter = {}): ParsedClientListFilter {
  const urut = filter.urut || URUT_TERBARU;
  if (urut !== URUT_TERBARU && urut !== URUT_TERLAMA) throw new IncompleteError();
  const statusRilis = filter.statusRilis || null;
  if (statusRilis !== null && statusRilis !== STATUS_RILIS_MENUNGGU && statusRilis !== STATUS_RILIS_DIRILIS) {
    throw new IncompleteError();
  }
  return {
    asc: urut === URUT_TERLAMA,
    statusRilis,
    filterByClosing: Boolean(filter.closingDari || filter.closingSampai),
    closingFrom: filter.closingDari ? wibMidnight(filter.closingDari) : CLOSING_FROM_OPEN,
    closingTo: filter.closingSampai
      ? new Date(wibMidnight(filter.closingSampai).getTime() + 24 * 60 * 60 * 1000)
      : CLOSING_TO_OPEN,
  };
}

/**
 * listClients returns the client roster (RLS-scoped per §6), newest first.
 *
 * `pageReq` (P2 §6) is the optional keyset page over the same `created_at desc,
 * id desc` ordering. Absent = unbounded, so any caller that needs the whole
 * roster (an aggregation, an export) keeps getting it; the request path passes
 * one.
 *
 * `filter` (feedback OD 27-10-2026): rentang tanggal closing, status rilis, dan
 * urutan. `urut = terlama` membalik keyset ke `created_at asc, id asc` — kolom
 * dan index yang sama, kursor yang sama bentuknya.
 */
export async function listClients(
  sql: Queryable,
  pageReq?: page.PageRequest,
  search?: string,
  filter: ClientListFilter = {},
  now: Date = new Date(),
): Promise<page.Page<ClientListRow>> {
  // Pencarian nama klien (nama_pic) / nama toko: substring, case-insensitive.
  // Metakarakter LIKE di-escape supaya '%' / '_' diketik apa adanya.
  const term = (search ?? '').trim();
  const pattern = term === '' ? null : `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const { asc, statusRilis, filterByClosing, closingFrom, closingTo } = parseListFilter(filter);
  const b = page.sqlBounds(pageReq, asc);
  // Dua fragmen statis (bukan CASE) supaya planner tetap memakai
  // idx_clients_created_at di kedua arah.
  const orderBy = asc ? sql`c.created_at asc, c.id asc` : sql`c.created_at desc, c.id desc`;
  const rows = await sql<
    {
      id: string; toko: string; nama_pic: string; kota: string; kategori: string;
      sales_pic_id: string; sales_pic_nama: string; assigned_am_id: string | null;
      payment_intent: string | null; released_to_account_at: Date | null; created_at: Date; cursor_at: string;
      contract_durasi_bulan: number | null;
      contract_tanggal_mulai: string | Date | null;
      contract_tanggal_akhir: string | Date | null;
      hasil_closing: boolean;
    }[]
  >`
    select c.id, c.toko, c.nama_pic, c.kota, c.kategori, c.sales_pic_id,
           private.employee_display_name(c.sales_pic_id) as sales_pic_nama, c.assigned_am_id,
           c.payment_intent, c.released_to_account_at, c.created_at, ${keyset.cursorAt(sql, 'c')},
           (c.winning_attempt_id is not null) as hasil_closing,
           ct.durasi_bulan as contract_durasi_bulan,
           ct.tanggal_mulai as contract_tanggal_mulai,
           ct.tanggal_akhir as contract_tanggal_akhir
    from clients c
    -- FS-5b: kontrak TERBARU klien ini, ordering sama dengan listContractsForClient
    -- (tanggal_mulai desc, id desc). RLS policy contracts_select tetap berlaku di
    -- sini (kueri ini jalan lewat readAsActor) -- pembaca yang boleh melihat baris
    -- clients tapi tidak diberi lengan di contracts_select (mis. Finance/Ads di luar
    -- klien miliknya) melihat kolom ini kosong, bukan galat.
    left join lateral (
      select ct.durasi_bulan, ct.tanggal_mulai, ct.tanggal_akhir
      from contracts ct
      where ct.client_id = c.id
      order by ct.tanggal_mulai desc, ct.id desc
      limit 1
    ) ct on true
    where ${keyset.after(sql, 'c', b, asc)}
      and (${pattern}::text is null or c.toko ilike ${pattern} or c.nama_pic ilike ${pattern})
      and (not ${filterByClosing}::boolean
           or (c.winning_attempt_id is not null
               and c.created_at >= ${closingFrom} and c.created_at < ${closingTo}))
      and (${statusRilis}::text is null
           or (${statusRilis}::text = ${STATUS_RILIS_MENUNGGU} and c.released_to_account_at is null)
           or (${statusRilis}::text = ${STATUS_RILIS_DIRILIS} and c.released_to_account_at is not null))
    order by ${orderBy}
    limit ${b.limit}::bigint`;
  const dateStr = (v: string | Date | null): string | null => {
    if (v === null) return null;
    return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  };
  return page.paginate(rows, pageReq, (r) => ({
    id: r.id, toko: r.toko, namaPic: r.nama_pic, kota: r.kota, kategori: r.kategori,
    salesPicId: r.sales_pic_id, salesPicNama: r.sales_pic_nama, assignedAmId: r.assigned_am_id,
    paymentIntent: r.payment_intent, releasedToAccountAt: r.released_to_account_at, createdAt: r.created_at,
    contractDurasiBulan: r.contract_durasi_bulan === null ? null : Number(r.contract_durasi_bulan),
    contractTanggalMulai: dateStr(r.contract_tanggal_mulai),
    contractTanggalAkhir: dateStr(r.contract_tanggal_akhir),
    tanggalClosing: r.hasil_closing ? r.created_at : null,
    lamaMenungguHari:
      r.hasil_closing && r.released_to_account_at === null ? Math.max(0, tz.daysBetween(r.created_at, now)) : null,
  }));
}

// Re-export a shared read (M4 basic Client Record) from the sales read model, so
// M4 callers have one import surface. The detail shape lives in `sales.getClient`.
export { getClient } from './sales';
export type { ClientDetail } from './sales';
