/**
 * Account & Service domain service (M6). Ported from Go's
 * `internal/module6_account/*`. One module namespace, per the TS-port convention
 * (finance.ts / sales.ts cover a whole module in one file).
 *
 * Cluster 1 — Client intake & AM assignment (§3): once Finance's routing gate
 * releases a paid client to Account (M5 §5, released_to_account_at IS NOT NULL),
 * the client enters the Unassigned Intake Queue until SPV/Head Account manually
 * assigns an Account Manager (§3 Rule 2 — not round-robin, not self-claim).
 * Exactly one AM owns the whole client relationship (M6-OA-6); reassignment
 * (§3 Rule 3) is the only way to change it and requires a logged reason.
 *
 * Cluster 2 — Strategy & Plan (§2/§4): the plan-gated execution path. A
 * Strategy & Plan (STR-) is drafted by the owning AM for each Service whose
 * effective `requires_strategy_plan` flag is Yes (1:1), runs the STR- machine
 * ([Strategy Drafting] → [Strategy Submitted for Approval] → [Strategy
 * Approved]), and on approval drives the parent Service [Awaiting Onboarding] →
 * [Strategy Approved] in the SAME transaction — unlocking Brief creation.
 *
 * House rules honoured here (mirroring the Go source):
 *   - assignment is a RELATIONSHIP (a current-AM pointer on the Client Record),
 *     not a lifecycle status, so it is written by a plain guarded UPDATE, never
 *     the state-machine engine (there is no "assignment" status machine);
 *   - a status field is only ever written through the transition engine (never a
 *     raw UPDATE); the STR- ID is minted only after mandatory-field validation;
 *   - revision count is DERIVED from the immutable audit log, never stored;
 *   - every assignment / edit / transition appends an immutable before→after
 *     audit row (house rule #3); history lives in the audit log;
 *   - the read/write authority split mirrors M4 §6 / the global role matrix.
 *
 * Deferred to later clusters (same file): Briefs (§5/§6), Brief review, and
 * Complaints (§8).
 *
 * Reference: archive/backend-go/internal/module6_account/{account,strategy}.go.
 */

import { bi, division, money, notification, permission, statemachine } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import { onBriefReachedTerminal, validateBriefApproval } from './board';
import * as stage from './stage';
import { withLeadTeam } from './leadteam';
import { canAssignPic, isiPicBriefBilaKosong, validatePicForDivision } from './task';
import {
  effectiveGate,
  MSG_TIER_LOCKED,
  TIER_PLAN_WAJIB,
  type GateDecision,
  type PlanTier,
} from './plangate_rules';

/** Authenticated employee + resolved role (from @cdps/core permission). */
export type Actor = permission.Actor;

/** The CDPS division that owns intake & AM assignment. */
export const ACCOUNT_DIVISION = 'Account';

// ---------------------------------------------------------------------------
// Verbatim BI messages (M6 §3). Each mirrors a Go sentinel error 1:1; the
// strings follow the W1-09 precedent (logged in DECISIONS.md).
// ---------------------------------------------------------------------------

/** Actor may not read the Account intake queue / workload (not SPV/Head Account, OD or Director). */
export const MSG_INTAKE_FORBIDDEN = '[anda tidak memiliki akses ke antrean intake Account]';
/** Actor may not assign/reassign an AM (only SPV/Head Account or Director; §3 Rule 2). */
export const MSG_ASSIGN_FORBIDDEN = '[anda tidak memiliki akses untuk menugaskan Account Manager]';
/** Client does not exist OR is not yet released to Account (M5 §5 Rule 2 → invisible). */
export const MSG_NOT_FOUND = '[klien tidak ditemukan]';
/** AssignAM on a client that already has an AM — use reassignment (§3 Rule 3). */
export const MSG_ALREADY_ASSIGNED = '[klien sudah memiliki Account Manager, gunakan reassignment]';
/** ReassignAM on a client that has no AM yet — assign first. */
export const MSG_NOT_ASSIGNED = '[klien belum memiliki Account Manager]';
/** The chosen assignee is not an active Account-division staff. */
export const MSG_INVALID_AM = '[Account Manager tidak valid: harus staff divisi Account yang aktif]';
/** Reassignment target equals the current AM (no-op rejected). */
export const MSG_SAME_AM = '[Account Manager tujuan sama dengan yang sekarang]';
/** Reassignment reason is mandatory (§3 Rule 3, logged). */
export const MSG_REASON_REQUIRED = '[alasan reassignment wajib diisi]';
/** LSEB-52: PIC KOL kosong pada Assign KOL (→ 400). Kandidat tak valid memakai pesan Kelola Task. */
export const MSG_INVALID_KOL_PIC = '[PIC KOL tidak valid: harus staff divisi KOL yang aktif]';

// ---------------------------------------------------------------------------
// Errors — each carries the verbatim BI message. Status mapping follows the
// Fase 1 REST-conventional normalization (see apps/api http.ts): validation →
// 400, forbidden → 403, not-found → 404, lifecycle conflict → 409.
// ---------------------------------------------------------------------------

/** Bad/missing input on an assign/reassign call (→ 400): invalid AM, missing reason. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountValidationError';
  }
}

/** The actor's role may not perform the requested read/action (verbatim BI, → 403). */
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountForbiddenError';
  }
}

/** The client does not exist or is not yet released to Account (verbatim BI, → 404). */
export class NotFoundError extends Error {
  constructor(message = MSG_NOT_FOUND) {
    super(message);
    this.name = 'AccountNotFoundError';
  }
}

/** The assignment state forbids the action (already/not assigned, same AM) (→ 409). */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountConflictError';
  }
}

// ---------------------------------------------------------------------------
// Authorization predicates (M6 §3).
// ---------------------------------------------------------------------------

/**
 * canManageAssignment is the §3 Rule 2 write gate: SPV/Head Account (Account
 * lead) or Director. OD (read-only) and any staff/AM are denied.
 */
export function canManageAssignment(a: Actor): boolean {
  return permission.isSpv(a, ACCOUNT_DIVISION);
}

/**
 * canReadIntake is the §3 Rule 1 read gate: SPV/Head Account, plus OD/Director
 * (read-everywhere). Individual AMs (Account staff) and other divisions cannot
 * see the unassigned queue.
 */
export function canReadIntake(a: Actor): boolean {
  return permission.canReadDivision(a, ACCOUNT_DIVISION);
}

// ---------------------------------------------------------------------------
// Read models (§3 Rule 1 / Rule 5).
// ---------------------------------------------------------------------------

/**
 * IntakeService is one Service the client bought, shown inline on its intake row
 * so SPV sees *what* was bought (§3 Flow 2 "services bought"), not just a count.
 */
export interface IntakeService {
  serviceId: string;
  name: string;
  /** LSEB-52: PIC Advertiser default layanan ini ('' = belum ditugaskan). */
  assignedAdvertiserId: string;
  /** Nama tampilan PIC Advertiser ('' bila belum ditugaskan). */
  assignedAdvertiserNama: string;
}

/**
 * IntakeClient is one row of the Unassigned Intake Queue (§3 Rule 1) — the slim
 * projection SPV needs to pick an AM (client profile, services bought, and when
 * it was released).
 */
export interface IntakeClient {
  clientId: string;
  namaPic: string;
  toko: string;
  kota: string;
  kategori: string;
  serviceCount: number;
  /** Services bought, oldest Service ID first; empty array (never absent) when none. */
  services: IntakeService[];
  releasedToAccountAt: Date | null;
  /** LSEB-52: PIC KOL default klien ('' = belum ditugaskan). */
  assignedKolId: string;
  /** Nama tampilan PIC KOL ('' bila belum ditugaskan). */
  assignedKolNama: string;
}

/**
 * AMWorkload is one AM's active-client count for the SPV dashboard (§3 Rule 5).
 * It is a soft signal only — no hard capacity cap (M6-OA-2).
 */
export interface AMWorkload {
  amEmployeeId: string;
  activeClientCount: number;
  /**
   * The active clients behind `activeClientCount` (Yulianti 2026-11-25: the count
   * on "Beban Kerja AM" opens this list). Same predicate as the count, so
   * `clients.length === activeClientCount` always; ordered by store name.
   * Empty array (never absent) is impossible here — an AM only appears with ≥1.
   */
  clients: AMWorkloadClient[];
}

/** One active client on an AM's workload list — just enough to link to `/clients/{id}`. */
export interface AMWorkloadClient {
  clientId: string;
  toko: string;
}

/** Assignment reports the outcome of an assign / reassign action. */
export interface Assignment {
  clientId: string;
  previousAm?: string;
  assignedAm: string;
  assignedBy: string;
  reason?: string;
}

/**
 * intakeQueue returns every released-but-unassigned client (§3 Rule 1), oldest
 * release first so the longest-waiting client surfaces at the top. Read gate:
 * SPV/Head Account or OD/Director.
 */
export async function intakeQueue(sql: Queryable, actor: Actor): Promise<IntakeClient[]> {
  if (!canReadIntake(actor)) {
    throw new ForbiddenError(MSG_INTAKE_FORBIDDEN);
  }
  const rows = await sql<
    {
      id: string; nama_pic: string; toko: string; kota: string; kategori: string;
      service_count: string; released_to_account_at: Date | null;
      services: { service_id: string; name: string; advertiser_id: string | null; advertiser_nama: string | null }[] | null;
      assigned_kol_id: string | null; assigned_kol_nama: string | null;
    }[]
  >`
    -- SVC tagihan komisi (renewal jenis bayar_komisi) bukan layanan yang
    -- dibeli/di-onboard — dikecualikan (Yulianti 2026-11-25). Jenis lain tetap.
    -- LSEB-52: PIC Advertiser default per layanan + PIC KOL default per klien.
    select c.id, c.nama_pic, c.toko, c.kota, c.kategori,
           (select count(*) from services s where s.client_id = c.id and not s.tagihan_komisi) as service_count,
           (select json_agg(json_build_object(
                     'service_id', s.id, 'name', s.name,
                     'advertiser_id', s.assigned_advertiser_id,
                     'advertiser_nama', case when s.assigned_advertiser_id is null then null
                                             else private.employee_display_name(s.assigned_advertiser_id) end)
                   order by s.id)
              from services s where s.client_id = c.id and not s.tagihan_komisi) as services,
           c.released_to_account_at,
           c.assigned_kol_id,
           case when c.assigned_kol_id is null then null
                else private.employee_display_name(c.assigned_kol_id) end as assigned_kol_nama
      from clients c
     where c.released_to_account_at is not null
       and c.assigned_am_id is null
       and c.dormant_at is null
     order by c.released_to_account_at asc, c.id asc`;
  return rows.map((r) => ({
    clientId: r.id, namaPic: r.nama_pic, toko: r.toko, kota: r.kota, kategori: r.kategori,
    serviceCount: Number(r.service_count),
    services: (r.services ?? []).map((sv) => ({
      serviceId: sv.service_id, name: sv.name,
      assignedAdvertiserId: sv.advertiser_id ?? '', assignedAdvertiserNama: sv.advertiser_nama ?? '',
    })),
    releasedToAccountAt: r.released_to_account_at,
    assignedKolId: r.assigned_kol_id ?? '',
    assignedKolNama: r.assigned_kol_nama ?? '',
  }));
}

/**
 * workload returns each AM's active-client count (§3 Rule 5), highest first,
 * plus the clients behind that count (2026-11-27, so the count is clickable).
 * "Active" = a released, non-dormant client currently owned by that AM. Read
 * gate: SPV/Head Account or OD/Director.
 */
export async function workload(sql: Queryable, actor: Actor): Promise<AMWorkload[]> {
  if (!canReadIntake(actor)) {
    throw new ForbiddenError(MSG_INTAKE_FORBIDDEN);
  }
  // One pass, one predicate: the list is aggregated in the SAME group as the
  // count, so the number on the dashboard and the list it opens can never drift.
  const rows = await sql<
    { assigned_am_id: string; active_count: string; clients: { client_id: string; toko: string }[] }[]
  >`
    select assigned_am_id, count(*) as active_count,
           json_agg(json_build_object('client_id', id, 'toko', toko) order by toko asc, id asc) as clients
      from clients
     where assigned_am_id is not null
       and released_to_account_at is not null
       and dormant_at is null
     group by assigned_am_id
     order by active_count desc, assigned_am_id asc`;
  return rows.map((r) => ({
    amEmployeeId: r.assigned_am_id,
    activeClientCount: Number(r.active_count),
    clients: (r.clients ?? []).map((c) => ({ clientId: c.client_id, toko: c.toko })),
  }));
}

// ---------------------------------------------------------------------------
// Assign / reassign (transactional; §3 Rules 2–4).
// ---------------------------------------------------------------------------

/** The row read under lock by the assignment gates. */
interface LockedClient {
  released: boolean;
  current: string | null;
}

/**
 * lockClientForAssignment takes the row lock and reads the two fields the
 * assignment gates need: whether the client is released to Account, and its
 * current AM pointer. A missing client is reported as not-found.
 */
async function lockClientForAssignment(tx: Queryable, clientId: string): Promise<LockedClient> {
  const rows = await tx<{ released_to_account_at: Date | null; assigned_am_id: string | null }[]>`
    select released_to_account_at, assigned_am_id from clients where id = ${clientId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError();
  }
  return { released: rows[0].released_to_account_at !== null, current: rows[0].assigned_am_id };
}

/**
 * validateAMCandidate enforces that the chosen assignee is an ACTIVE employee
 * whose resolved CDPS division is Account and whose level is staff (§3 Rule 2 —
 * an AM is Account staff; Lead/SPV are the assigners, not candidates). It
 * mirrors the divisi+jabatan → division join used by auth.ResolveActor.
 */
async function validateAMCandidate(tx: Queryable, amId: string): Promise<void> {
  const rows = await tx<{ status_aktif: number | boolean; division: string | null; level: string | null }[]>`
    select e.status_aktif, rm.division, rm.level
      from employees e
      left join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
     where e.employee_id = ${amId}`;
  if (rows.length === 0) {
    throw new ValidationError(MSG_INVALID_AM);
  }
  const r = rows[0];
  const active = r.status_aktif === true || r.status_aktif === 1;
  if (!active || r.division !== ACCOUNT_DIVISION || r.level !== permission.LevelStaff) {
    throw new ValidationError(MSG_INVALID_AM);
  }
}

/**
 * assignAM assigns an AM to a released, currently-unassigned client (§3 Rules
 * 2–4). One AM owns the entire client relationship (M6-OA-6). The pointer write
 * and its immutable audit row commit together.
 */
export async function assignAM(sql: Sql, actor: Actor, clientId: string, amId: string): Promise<Assignment> {
  if (!canManageAssignment(actor)) {
    throw new ForbiddenError(MSG_ASSIGN_FORBIDDEN);
  }
  const am = (amId ?? '').trim();
  if (am === '') {
    throw new ValidationError(MSG_INVALID_AM);
  }

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { released, current } = await lockClientForAssignment(tx, clientId);
    if (!released) {
      throw new NotFoundError();
    }
    if (current !== null) {
      throw new ConflictError(MSG_ALREADY_ASSIGNED);
    }
    await validateAMCandidate(tx, am);

    await tx`update clients set assigned_am_id = ${am} where id = ${clientId}`;
    await ex.audit.insertAudit({
      entityType: 'client', entityId: clientId, actorEmployeeId: actor.employeeId, action: 'am_assigned',
      beforeJson: { assigned_am_id: null },
      afterJson: { assigned_am_id: am, assigned_by: actor.employeeId },
      createdBy: actor.employeeId,
    });
    return { clientId, assignedAm: am, assignedBy: actor.employeeId };
  });
}

/**
 * reassignAM moves a client from its current AM to a new one (§3 Rule 3,
 * M6-OA-6 coverage mechanism). Reason is mandatory and logged. The target must
 * be a valid, active Account AM and differ from the current owner.
 */
export async function reassignAM(
  sql: Sql,
  actor: Actor,
  clientId: string,
  newAmId: string,
  reason: string,
): Promise<Assignment> {
  if (!canManageAssignment(actor)) {
    throw new ForbiddenError(MSG_ASSIGN_FORBIDDEN);
  }
  const newAm = (newAmId ?? '').trim();
  if (newAm === '') {
    throw new ValidationError(MSG_INVALID_AM);
  }
  const why = (reason ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_REASON_REQUIRED);
  }

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { released, current } = await lockClientForAssignment(tx, clientId);
    if (!released) {
      throw new NotFoundError();
    }
    if (current === null) {
      throw new ConflictError(MSG_NOT_ASSIGNED);
    }
    if (current === newAm) {
      throw new ConflictError(MSG_SAME_AM);
    }
    await validateAMCandidate(tx, newAm);

    await tx`update clients set assigned_am_id = ${newAm} where id = ${clientId}`;
    await ex.audit.insertAudit({
      entityType: 'client', entityId: clientId, actorEmployeeId: actor.employeeId, action: 'am_reassigned',
      beforeJson: { assigned_am_id: current },
      afterJson: { assigned_am_id: newAm, assigned_by: actor.employeeId, reason: why },
      createdBy: actor.employeeId,
    });
    return { clientId, previousAm: current, assignedAm: newAm, assignedBy: actor.employeeId, reason: why };
  });
}

// ---------------------------------------------------------------------------
// LSEB-52 — Assign Advertiser (per layanan) & Assign KOL (per klien) dari
// Antrean Intake (request Yulianti Handayani 2026-12-14, instruksi pemilik
// 2026-12-17; docs/decisions/2026-12-17-intake-assign-advertiser-kol.md).
//
// Sama seperti AM, ini RELASI (penunjuk PIC default), bukan status: ditulis
// lewat UPDATE terjaga + baris audit immutable, tanpa mesin status. Bedanya
// dengan AM: penugasan ini TIDAK mengeluarkan klien dari Antrean Intake (yang
// mengeluarkan tetap hanya Assign AM), boleh diganti kapan saja (tercatat
// sebelum→sesudah), dan berlaku juga sesudah AM ditunjuk.
//
// Cara ia "meneruskan antrean" ke akun PIC TIDAK membuat jalur baca kedua:
// PIC default dipakai di satu-satunya titik lahir Brief (`insertBrief`) dan
// mengisi Brief terbuka yang belum ber-PIC lewat primitif yang sudah ada
// (`task.isiPicBriefBilaKosong`) — jadi Brief itu muncul di antrean PIC lewat
// `assigned_pic` seperti Brief yang ditetapkan dari Kelola Task. PIC Brief yang
// sudah terisi tidak pernah ditimpa; penggantian per Brief tetap Kelola Task.
// ---------------------------------------------------------------------------

/** Divisi CDPS PIC Advertiser (cermin `ads.ADS_DIVISION`). */
export const INTAKE_ADS_DIVISION = 'Ads';
/** Divisi CDPS PIC KOL (cermin `kol.KOL_DIVISION`). */
export const INTAKE_KOL_DIVISION = 'KOL';

/** Aktor tidak berwenang menugaskan Advertiser dari Antrean Intake (→ 403). */
export const MSG_ASSIGN_ADVERTISER_FORBIDDEN = '[anda tidak memiliki akses untuk menugaskan Advertiser]';
/** Aktor tidak berwenang menugaskan KOL dari Antrean Intake (→ 403). */
export const MSG_ASSIGN_KOL_FORBIDDEN = '[anda tidak memiliki akses untuk menugaskan KOL]';
/** Peran tidak punya daftar klien advertiser (→ 403). */
export const MSG_KLIEN_ADVERTISER_FORBIDDEN = '[anda tidak memiliki akses ke daftar klien advertiser]';
/** Tidak ada pasangan layanan → advertiser yang dikirim (→ 400). */
export const MSG_ADVERTISER_ASSIGNMENT_EMPTY = '[pilih minimal satu layanan beserta advertiser-nya]';
/** Layanan yang dikirim bukan layanan (non-komisi) milik klien ini, atau terkirim dua kali (→ 400). */
export const MSG_ADVERTISER_SERVICE_INVALID = '[layanan tidak valid untuk klien ini]';

/** Status Brief yang tidak lagi menerima PIC default (selesai / di-dispatch ke vendor). */
const BRIEF_STATUS_TANPA_PIC_DEFAULT = ['[Approved]', '[Dispatched to Vendor]'];

/**
 * canAssignIntakeAdvertiser — gerbang Assign Advertiser. SENGAJA = gerbang
 * Tetapkan PIC Brief Ads di Kelola Task (`task.canAssignPic(actor, 'Ads')`):
 * Director, SPV yang mencakup divisi Ads (utama/tambahan), dan SPV/Head of
 * Account (keputusan 2026-11-27 pic-ads-head-of-account). Satu jawaban untuk
 * "siapa boleh menunjuk Advertiser", di mana pun tombolnya berada.
 */
export function canAssignIntakeAdvertiser(a: Actor): boolean {
  return canAssignPic(a, INTAKE_ADS_DIVISION);
}

/**
 * canAssignIntakeKol — gerbang Assign KOL = `task.canAssignPic(actor, 'KOL')`:
 * Director atau SPV yang mencakup divisi KOL (utama/tambahan, keputusan
 * 2026-12-16 SPV multi-divisi). OD tidak pernah (read-only).
 */
export function canAssignIntakeKol(a: Actor): boolean {
  return canAssignPic(a, INTAKE_KOL_DIVISION);
}

/** Satu pasangan layanan → advertiser pada Assign Advertiser. */
export interface AdvertiserAssignmentInput {
  serviceId: string;
  advertiserId: string;
}

/** Hasil Assign Advertiser per layanan. */
export interface AdvertiserAssignmentResult {
  serviceId: string;
  previousAdvertiser: string | null;
  assignedAdvertiser: string;
}

/** Hasil Assign Advertiser (semua layanan dalam satu transaksi). */
export interface IntakeAdvertiserAssignment {
  clientId: string;
  assignments: AdvertiserAssignmentResult[];
  /** Brief Ads terbuka yang belum ber-PIC dan kini terisi PIC default. */
  briefsFilled: number;
  assignedBy: string;
}

/** Hasil Assign KOL (level klien). */
export interface IntakeKolAssignment {
  clientId: string;
  previousKol: string | null;
  assignedKol: string;
  briefsFilled: number;
  assignedBy: string;
}

/**
 * isiBriefTerbukaTanpaPic mengisi PIC Brief TERBUKA divisi `division` yang
 * belum ber-PIC pada layanan-layanan `serviceIds` — lewat primitif
 * `task.isiPicBriefBilaKosong` (tidak menimpa, diaudit `pic_assigned`).
 */
async function isiBriefTerbukaTanpaPic(
  tx: Queryable, actor: Actor, serviceIds: string[], division: string, picId: string,
): Promise<number> {
  if (serviceIds.length === 0) return 0;
  const rows = await tx<{ id: string }[]>`
    select b.id from briefs b
     where b.service_id = any(${serviceIds}::text[])
       and b.assigned_division = ${division}
       and b.assigned_pic is null
       and b.status <> all(${BRIEF_STATUS_TANPA_PIC_DEFAULT}::text[])
     order by b.id asc`;
  let n = 0;
  for (const r of rows) {
    if (await isiPicBriefBilaKosong(tx, r.id, picId, actor, 'antrean_intake')) n += 1;
  }
  return n;
}

/**
 * assignIntakeAdvertisers menetapkan PIC Advertiser default PER LAYANAN untuk
 * klien yang sudah dirilis ke Account (request Yulianti: satu klien bisa punya
 * beberapa layanan iklan di platform berbeda, masing-masing advertiser-nya).
 * "Satu PIC untuk semua layanan" = UI mengirim advertiser yang sama untuk
 * setiap layanan. Advertiser wajib staff Ads aktif (validator Kelola Task).
 * Semua layanan + auditnya + pengisian Brief terbuka commit dalam satu transaksi.
 */
export async function assignIntakeAdvertisers(
  sql: Sql, actor: Actor, clientId: string, items: AdvertiserAssignmentInput[],
): Promise<IntakeAdvertiserAssignment> {
  if (!canAssignIntakeAdvertiser(actor)) {
    throw new ForbiddenError(MSG_ASSIGN_ADVERTISER_FORBIDDEN);
  }
  const list = (items ?? []).map((it) => ({
    serviceId: (it?.serviceId ?? '').trim(), advertiserId: (it?.advertiserId ?? '').trim(),
  }));
  if (list.length === 0) {
    throw new ValidationError(MSG_ADVERTISER_ASSIGNMENT_EMPTY);
  }
  const seen = new Set<string>();
  for (const it of list) {
    if (it.serviceId === '' || seen.has(it.serviceId)) {
      throw new ValidationError(MSG_ADVERTISER_SERVICE_INVALID);
    }
    if (it.advertiserId === '') {
      throw new ValidationError(MSG_ADVERTISER_ASSIGNMENT_EMPTY);
    }
    seen.add(it.serviceId);
  }

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { released } = await lockClientForAssignment(tx, clientId);
    if (!released) {
      throw new NotFoundError();
    }
    const ids = list.map((it) => it.serviceId);
    const svc = await tx<{ id: string; assigned_advertiser_id: string | null }[]>`
      select id, assigned_advertiser_id from services
       where client_id = ${clientId} and id = any(${ids}::text[]) and not tagihan_komisi
       order by id for update`;
    if (svc.length !== list.length) {
      throw new ValidationError(MSG_ADVERTISER_SERVICE_INVALID);
    }
    for (const adv of new Set(list.map((it) => it.advertiserId))) {
      await validatePicForDivision(tx, adv, INTAKE_ADS_DIVISION);
    }
    const current = new Map(svc.map((r) => [r.id, r.assigned_advertiser_id]));
    const assignments: AdvertiserAssignmentResult[] = [];
    let briefsFilled = 0;
    for (const it of list) {
      const prev = current.get(it.serviceId) ?? null;
      if (prev !== it.advertiserId) {
        await tx`update services set assigned_advertiser_id = ${it.advertiserId} where id = ${it.serviceId}`;
        await ex.audit.insertAudit({
          entityType: 'service', entityId: it.serviceId, actorEmployeeId: actor.employeeId,
          action: 'advertiser_assigned',
          beforeJson: { assigned_advertiser_id: prev },
          afterJson: { assigned_advertiser_id: it.advertiserId, assigned_by: actor.employeeId, via: 'antrean_intake' },
          createdBy: actor.employeeId,
        });
      }
      briefsFilled += await isiBriefTerbukaTanpaPic(tx, actor, [it.serviceId], INTAKE_ADS_DIVISION, it.advertiserId);
      assignments.push({ serviceId: it.serviceId, previousAdvertiser: prev, assignedAdvertiser: it.advertiserId });
    }
    const baru = new Set(assignments.filter((a) => a.previousAdvertiser !== a.assignedAdvertiser).map((a) => a.assignedAdvertiser));
    for (const adv of baru) {
      await notifyAdvertiserDitugaskan(tx, actor, clientId, adv);
    }
    return { clientId, assignments, briefsFilled, assignedBy: actor.employeeId };
  });
}

/**
 * notifyAdvertiserDitugaskan — lonceng ke advertiser yang BARU ditetapkan
 * (katalog v34, 2026-12-23). Satu notifikasi per advertiser per klien, walau ia
 * menerima beberapa layanan sekaligus. Tujuannya `/ads`: daftar "Klien yang
 * ditugaskan ke saya" di sana memuat klien ini sebelum Brief-nya ada.
 *
 * Guard katalog sama dengan `task.notifyPicDitugaskan`: kode yang ter-deploy
 * sebelum migrasinya tidak boleh menggagalkan penugasan.
 */
async function notifyAdvertiserDitugaskan(tx: Queryable, actor: Actor, clientId: string, advertiserId: string): Promise<void> {
  const event = notification.EVENTS.AdvertiserDitugaskan;
  const terdaftar = await tx<{ ok: number }[]>`select 1 as ok from notif_events where event_type = ${event}`;
  if (terdaftar.length === 0) {
    return;
  }
  const info = await tx<{ toko: string }[]>`select toko from clients where id = ${clientId}`;
  const q = new URLSearchParams({ klien: info[0]?.toko ?? clientId });
  await notification.emit(executors(tx).notify, {
    event, entityType: 'client', entityId: clientId, actor: actor.employeeId,
    deepLink: `/ads?${q.toString()}`,
    explicitRecipients: [advertiserId],
  });
}

/** Status layanan yang tidak lagi butuh advertiser. */
const SERVICE_STATUS_SELESAI = ['[Done]', '[Cancelled — Service Voided]'];

/** Satu layanan pada daftar penugasan advertiser. */
export interface PenugasanLayanan {
  serviceId: string;
  name: string;
  assignedAdvertiserId: string;
  assignedAdvertiserNama: string;
}

/** Satu klien pada daftar penugasan advertiser (klien yang sudah ber-AM). */
export interface PenugasanAdvertiserKlien {
  clientId: string;
  toko: string;
  namaPic: string;
  amNama: string;
  services: PenugasanLayanan[];
}

/**
 * daftarPenugasanAdvertiser — klien yang SUDAH ber-AM beserta advertiser tiap
 * layanannya, supaya penugasan tetap bisa dibuat/diganti setelah klien keluar
 * dari Antrean Intake (2026-12-23). Tulisannya tetap `assignIntakeAdvertisers`.
 * Klien yang belum punya advertiser sama sekali tampil lebih dulu. Gerbang = yang boleh menugaskan.
 */
export async function daftarPenugasanAdvertiser(sql: Queryable, actor: Actor): Promise<PenugasanAdvertiserKlien[]> {
  if (!canAssignIntakeAdvertiser(actor)) {
    throw new ForbiddenError(MSG_ASSIGN_ADVERTISER_FORBIDDEN);
  }
  const rows = await sql<{
    id: string; toko: string; nama_pic: string; am_nama: string | null;
    services: { service_id: string; name: string; advertiser_id: string | null; advertiser_nama: string | null }[];
  }[]>`
    select c.id, c.toko, c.nama_pic, private.employee_display_name(c.assigned_am_id) as am_nama,
           json_agg(json_build_object(
             'service_id', s.id, 'name', s.name, 'advertiser_id', s.assigned_advertiser_id,
             'advertiser_nama', case when s.assigned_advertiser_id is null then null
                                     else private.employee_display_name(s.assigned_advertiser_id) end)
             order by s.id) as services
      from clients c
      join services s on s.client_id = c.id and not s.tagihan_komisi
                     and s.status <> all(${SERVICE_STATUS_SELESAI}::text[])
     where c.released_to_account_at is not null and c.assigned_am_id is not null and c.dormant_at is null
     group by c.id
     order by bool_and(s.assigned_advertiser_id is null) desc, c.toko asc, c.id asc`;
  return rows.map((r) => ({
    clientId: r.id, toko: r.toko, namaPic: r.nama_pic, amNama: r.am_nama ?? '',
    services: r.services.map((s) => ({
      serviceId: s.service_id, name: s.name,
      assignedAdvertiserId: s.advertiser_id ?? '', assignedAdvertiserNama: s.advertiser_nama ?? '',
    })),
  }));
}

/** Satu klien yang dipegang seorang advertiser, termasuk sebelum Brief-nya ada. */
export interface KlienAdvertiser {
  clientId: string;
  toko: string;
  amNama: string;
  layanan: string[];
  advertiserNama: string[];
  /** Jumlah Brief Ads klien ini (di luar yang batal). 0 = AM belum mengirim Brief. */
  jumlahBrief: number;
  /** Riset terakhir klien ini oleh siapa pun (ISO), `null` = belum pernah. */
  risetShopeeTerakhir: string | null;
  risetTiktokTerakhir: string | null;
}

/**
 * klienAdvertiser — "Klien yang ditugaskan ke saya" di `/ads` (2026-12-23).
 * Staff Ads: hanya penugasannya sendiri. SPV Ads, Director, OD: semua klien yang
 * punya advertiser. Peran lain ditolak.
 */
export async function klienAdvertiser(sql: Queryable, actor: Actor): Promise<KlienAdvertiser[]> {
  const semua = permission.canReadAll(actor) || permission.isSpv(actor, INTAKE_ADS_DIVISION);
  if (!semua && !(permission.inDivision(actor, INTAKE_ADS_DIVISION) && permission.isStaffOrTeamLead(actor))) {
    throw new ForbiddenError(MSG_KLIEN_ADVERTISER_FORBIDDEN);
  }
  const rows = await sql<{
    id: string; toko: string; am_nama: string | null; layanan: string[]; advertiser_nama: string[];
    jumlah_brief: string; riset_shopee: Date | null; riset_tiktok: Date | null;
  }[]>`
    select c.id, c.toko,
           case when c.assigned_am_id is null then null else private.employee_display_name(c.assigned_am_id) end as am_nama,
           array_agg(s.name order by s.id) as layanan,
           array_agg(distinct coalesce(private.employee_display_name(s.assigned_advertiser_id), s.assigned_advertiser_id)) as advertiser_nama,
           (select count(*) from briefs b join services sb on sb.id = b.service_id
             where sb.client_id = c.id and b.assigned_division = ${INTAKE_ADS_DIVISION}
               and b.status <> '[Cancelled — Service Voided]') as jumlah_brief,
           (select max(r.created_at) from screening_run r where r.client_id = c.id and r.jenis = 'screening') as riset_shopee,
           (select max(r.created_at) from adsscanner_run r where r.client_id = c.id) as riset_tiktok
      from clients c
      join services s on s.client_id = c.id and not s.tagihan_komisi
                     and s.status <> all(${SERVICE_STATUS_SELESAI}::text[])
                     and s.assigned_advertiser_id is not null
                     and (${semua} or s.assigned_advertiser_id = ${actor.employeeId})
     where c.released_to_account_at is not null and c.dormant_at is null
     group by c.id
     order by c.toko asc, c.id asc`;
  return rows.map((r) => ({
    clientId: r.id, toko: r.toko, amNama: r.am_nama ?? '', layanan: r.layanan, advertiserNama: r.advertiser_nama,
    jumlahBrief: Number(r.jumlah_brief),
    risetShopeeTerakhir: r.riset_shopee ? r.riset_shopee.toISOString() : null,
    risetTiktokTerakhir: r.riset_tiktok ? r.riset_tiktok.toISOString() : null,
  }));
}

/**
 * assignIntakeKol menetapkan PIC KOL default SATU KALI pada level klien (PIC
 * KOL bertanggung jawab atas klien secara keseluruhan, seperti AM). PIC wajib
 * staff KOL aktif (validator Kelola Task). Brief KOL terbuka tanpa PIC di semua
 * layanan klien ikut terisi.
 */
export async function assignIntakeKol(
  sql: Sql, actor: Actor, clientId: string, kolId: string,
): Promise<IntakeKolAssignment> {
  if (!canAssignIntakeKol(actor)) {
    throw new ForbiddenError(MSG_ASSIGN_KOL_FORBIDDEN);
  }
  const kol = (kolId ?? '').trim();
  if (kol === '') {
    throw new ValidationError(MSG_INVALID_KOL_PIC);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<{ released_to_account_at: Date | null; assigned_kol_id: string | null }[]>`
      select released_to_account_at, assigned_kol_id from clients where id = ${clientId} for update`;
    if (rows.length === 0 || rows[0].released_to_account_at === null) {
      throw new NotFoundError();
    }
    await validatePicForDivision(tx, kol, INTAKE_KOL_DIVISION);
    const prev = rows[0].assigned_kol_id;
    if (prev !== kol) {
      await tx`update clients set assigned_kol_id = ${kol} where id = ${clientId}`;
      await ex.audit.insertAudit({
        entityType: 'client', entityId: clientId, actorEmployeeId: actor.employeeId, action: 'kol_assigned',
        beforeJson: { assigned_kol_id: prev },
        afterJson: { assigned_kol_id: kol, assigned_by: actor.employeeId, via: 'antrean_intake' },
        createdBy: actor.employeeId,
      });
    }
    const svc = await tx<{ id: string }[]>`select id from services where client_id = ${clientId} order by id`;
    const briefsFilled = await isiBriefTerbukaTanpaPic(tx, actor, svc.map((s) => s.id), INTAKE_KOL_DIVISION, kol);
    return { clientId, previousKol: prev, assignedKol: kol, briefsFilled, assignedBy: actor.employeeId };
  });
}

/**
 * defaultBriefPic — PIC awal Brief baru dari penugasan Antrean Intake:
 * Brief Ads → advertiser default layanannya; Brief KOL → PIC KOL default
 * kliennya. Hanya dipakai bila orang itu MASIH lolos validator Kelola Task
 * (staff aktif divisi tujuan) — orang yang sudah pindah/nonaktif diabaikan
 * diam-diam dan Brief lahir tanpa PIC seperti sebelum LSEB-52 (bukan galat:
 * AM tidak boleh terhalang membuat Brief karena data PIC default basi).
 */
export async function defaultBriefPic(tx: Queryable, serviceId: string, division: string): Promise<string | null> {
  if (division !== INTAKE_ADS_DIVISION && division !== INTAKE_KOL_DIVISION) {
    return null;
  }
  const rows = division === INTAKE_ADS_DIVISION
    ? await tx<{ pic: string | null }[]>`select assigned_advertiser_id as pic from services where id = ${serviceId}`
    : await tx<{ pic: string | null }[]>`
        select c.assigned_kol_id as pic from clients c where c.id = private.service_client_id(${serviceId})`;
  const pic = rows[0]?.pic ?? null;
  if (!pic) {
    return null;
  }
  try {
    await validatePicForDivision(tx, pic, division);
    return pic;
  } catch {
    return null;
  }
}

// ===========================================================================
// Cluster 2 — Strategy & Plan (§2 / §4), the plan-gated execution path.
// Ported from archive/backend-go/internal/module6_account/strategy.go.
// ===========================================================================

/** STR- machine states (STATE_MACHINES §6a) and the parent-Service targets. */
export const STRATEGY_STATUS_DRAFTING = '[Strategy Drafting]';
export const STRATEGY_STATUS_SUBMITTED = '[Strategy Submitted for Approval]';
export const STRATEGY_STATUS_APPROVED = '[Strategy Approved]';

// A-3: exported because the STRG- path (`strategi.approveStrategi`) drives the
// SAME two Service states in the SAME transaction. Re-declaring the literals in
// strategi.ts would be a second copy of a state name — the "two doors, one lock"
// defect class the STRG- module header warned about, one level down.
export const SERVICE_STATUS_AWAITING_ONBOARDING = '[Awaiting Onboarding]';
export const SERVICE_STATUS_STRATEGY_APPROVED = '[Strategy Approved]';

/** State-machine names (mirror the SQL seed / Go config.go). */
const MACHINE_STRATEGY_PLAN = 'strategy_plan';
export const MACHINE_SERVICE = 'service';

/**
 * The M6 §4 "Divisions Involved" multi-select set, in canonical order (used both
 * to validate input and to store it deterministically as a ", "-joined string).
 * Kept to these four ONLY because `TASK_CATALOG` below has no `Account`/`Ops`
 * entry — widening this set would crash `normalizeTasks`' sort comparator
 * (`TASK_CATALOG[a.divisi].findIndex(...)`) on the legacy STR- path. Brief
 * assignment (PC-8 has two more legitimate divisions, Account/Ops) uses
 * `BRIEF_ASSIGNABLE_DIVISIONS` below instead — the two lists diverge on
 * purpose, not by omission.
 */
export const ALLOWED_DIVISIONS: readonly string[] = division.kuotaSatuanNames();

/**
 * Divisions a Brief may be assigned to (PC-8, both the manual STR- path and the
 * M6B one-click inherit). Two more than `ALLOWED_DIVISIONS`: `Account`/`Ops` are
 * legitimate Plan-row PIC divisions (Module 6B PC-8) that do their own internal
 * work rather than the four with a TASK_CATALOG entry — a Brief assigned to
 * either is read via the generic `/tasks` division queue, not a dedicated
 * division board (owner decision, docs/DECISIONS.md 2026-08-27).
 */
export const BRIEF_ASSIGNABLE_DIVISIONS: readonly string[] = division.briefAssignableNames();

/**
 * QA revisi 2026-08-12 — the ±20% tolerance band the AM may adjust the client's
 * target GMV within before Head/SPV sign-off is required (DECISIONS.md
 * 2026-08-12). Measured against `clients.target_gmv`, the expectation Sales
 * captured at intake.
 */
export const GMV_TOLERANCE = 0.2;

/** The three states of the GMV adjustment gate (mirrors the DB CHECK). */
export const GMV_ADJ_IN_TOLERANCE = 'dalam_toleransi';
export const GMV_ADJ_PENDING = 'menunggu_persetujuan';
export const GMV_ADJ_APPROVED = 'disetujui';

/**
 * The fixed per-division task-satuan catalog (QA revisi 2026-08-12). Each
 * involved division commits to unit-of-work quotas that the AM later turns into
 * Briefs (M6B P3: Briefs are created manually from the plan). `money: true`
 * marks a Rupiah amount (Ads spend) rather than a plain count.
 */
export const TASK_CATALOG: Record<
  string,
  { readonly jenis: string; readonly label: string; readonly money?: boolean }[]
> = {
  Creative: [
    { jenis: 'video_seller', label: 'Jumlah video seller' },
    { jenis: 'sku_optimize', label: 'Jumlah SKU optimize' },
  ],
  KOL: [
    { jenis: 'video_creator', label: 'Jumlah video creator' },
    { jenis: 'live_stream_creator', label: 'Jumlah live stream creator' },
  ],
  Ads: [{ jenis: 'ads_spent', label: 'Ads spent (Rp)', money: true }],
  'Live Stream': [{ jenis: 'live_stream', label: 'Jumlah live stream' }],
  // M17 — dua deliverable divisi AI Optimizer. `jenis` sengaja TIDAK memakai
  // `sku_optimize` (sudah dipakai Creative): kuota per divisi disimpan per
  // (divisi, jenis), dan nama yang sama di dua divisi membuat laporan yang
  // menjumlahkan per `jenis` diam-diam mencampur pekerjaan dua tim.
  // `division.registry` menuntut baris ini ada — `punyaKuotaSatuan: true` tanpa
  // entri di sini akan meng-crash comparator `normalizeTasks`.
  'AI Optimizer': [
    { jenis: 'sku_optimize_ai', label: 'Jumlah SKU optimize (AI)' },
    { jenis: 'ai_video', label: 'Jumlah AI video' },
  ],
  // M18 — tiga pekerjaan Store Operation, DIRATIFIKASI pemilik 2026-09-02 dan
  // sudah jadi jenis baris Plan sejak itu (`plantask.PLAN_TASK_CATALOG`). Yang
  // ditambahkan di sini adalah sisi KOMITMEN-nya: kuota yang AM janjikan di
  // Strategi, dijoin ke baris Plan lewat `jenis` yang SAMA (jembatan
  // `division.test.ts`) — jadi tiga nama ini tidak boleh menyimpang seurut pun.
  //
  // Urutannya penting: entri ini WAJIB ada sebelum `punyaKuotaSatuan` dibalik,
  // dan keduanya di commit yang sama. Membalik flag lebih dulu meng-crash
  // comparator `normalizeTasks` di `TASK_CATALOG[a.divisi].findIndex(...)` atas
  // `undefined` — peringatannya sudah ditulis di `packages/core/src/division.ts`.
  'Store Operation': [
    { jenis: 'banding_pelanggaran', label: 'Jumlah banding pelanggaran' },
    { jenis: 'setup_promo_toko', label: 'Jumlah setup promo toko' },
    { jenis: 'qc_konten_toko', label: 'Jumlah QC konten toko' },
  ],
};

/** One planned unit-of-work quota for a division (jumlah is exact numeric-as-string). */
export interface DivisionTask {
  divisi: string;
  jenis: string;
  jumlah: string;
}

/** The value type postgres.js `sql.json` accepts (jsonb serializer) — see plan.ts. */
type JsonParam = Parameters<TransactionSql['json']>[0];

// --- Verbatim BI messages (M6 §2/§4). Each mirrors a Go sentinel 1:1. ---

/** The referenced Service does not exist. */
export const MSG_SERVICE_NOT_FOUND = '[layanan tidak ditemukan]';
/** The referenced Strategy & Plan does not exist. */
export const MSG_STRATEGY_NOT_FOUND = '[Strategy & Plan tidak ditemukan]';
/** Actor is not the AM who owns this Service's client (§4 Rule 1). */
export const MSG_NOT_OWNER_AM =
  '[hanya Account Manager pemilik klien yang dapat mengelola Strategy & Plan layanan ini]';
/** Service's effective plan flag is No — no Strategy exists (§4 Rule 6). */
export const MSG_NOT_PLAN_GATED = '[layanan ini tidak memerlukan Strategy & Plan]';
/** A Strategy can only be drafted for an Awaiting-Onboarding Service. */
export const MSG_SERVICE_NOT_AWAITING =
  '[Strategy & Plan hanya dapat dibuat saat layanan berstatus Awaiting Onboarding]';
/** A Strategy already exists for this Service (1:1, §4 Rule 1). */
export const MSG_STRATEGY_EXISTS = '[Strategy & Plan untuk layanan ini sudah ada]';
/** Draft edits allowed only in [Strategy Drafting]. */
export const MSG_NOT_DRAFT = '[Strategy & Plan hanya dapat diubah saat berstatus Strategy Drafting]';
/** Actor may not approve / request revision (not Account lead / Director). */
export const MSG_APPROVE_FORBIDDEN =
  '[anda tidak memiliki akses untuk menyetujui atau meminta revisi Strategy & Plan]';
/** Revision notes are mandatory when requesting a revision (§4 Rule 4). */
export const MSG_REVISION_NOTES_REQUIRED = '[catatan revisi wajib diisi]';
/** Divisions Involved contains a value outside the allowed set. */
export const MSG_INVALID_DIVISIONS = '[divisi yang terlibat tidak valid]';

/**
 * K-1 (ketokan pemilik 2026-09-07, opsi B): AM memilih DIVISI tujuan, bukan nama
 * staff. Yang membagi pekerjaan ke PIC adalah lead divisi itu, lewat
 * `task.assignPic` / `task.assignAssetPic` — pintu yang sudah ada dan sudah
 * digerbangi `canManageTask` (lead/SPV divisi tujuan atau Director).
 *
 * Pesannya menyebut SIAPA yang menetapkannya, bukan cuma "tidak boleh": seorang
 * AM yang membaca "PIC tidak valid" akan mencoba nama lain. Yang perlu dia tahu
 * adalah bahwa langkah itu bukan langkahnya lagi.
 */
export const MSG_PIC_BUKAN_WEWENANG_AM =
  '[PIC ditetapkan lead divisi tujuan setelah Brief diterima, bukan saat Brief dibuat]';
/** Actor may not read this Strategy & Plan (not owner AM / Account lead / OD / Director). */
export const MSG_STRATEGY_FORBIDDEN = '[anda tidak memiliki akses ke Strategy & Plan ini]';
/** M6C Rule 1: `ditentukan_am` tier with no recorded G-B decision blocks Brief creation. */
export const MSG_PLAN_DETERMINATION_REQUIRED =
  '[penentuan kebutuhan Plan wajib diselesaikan sebelum Brief dapat dibuat]';
/** A plan-gated Service must reach [Strategy Approved] before any Brief (§6 guard). */
export const MSG_STRATEGY_REQUIRED =
  '[layanan ini wajib memiliki Strategy & Plan yang disetujui sebelum dibuatkan Brief]';
/** Actor may not override this Service's plan-flag (M6-OA-1). */
export const MSG_OVERRIDE_FORBIDDEN =
  '[anda tidak memiliki akses untuk mengubah kebutuhan Strategy & Plan layanan ini]';
/** The override reason is mandatory (M6-OA-1 "logged reason"). */
export const MSG_OVERRIDE_REASON_REQUIRED = '[alasan perubahan kebutuhan Strategy & Plan wajib diisi]';
/** The plan-flag may only be overridden while the Service is [Awaiting Onboarding]. */
export const MSG_OVERRIDE_NOT_AWAITING =
  '[kebutuhan Strategy & Plan hanya dapat diubah saat layanan berstatus Awaiting Onboarding]';
/**
 * The path cannot be switched once a Strategi (STRG-) on the Service's contract
 * is submitted, active or under revision (B1–B3). Not `strategi.MSG_STRATEGI_EXISTS`
 * — that one refuses a SECOND Strategi; this one refuses a path change.
 */
export const MSG_STRATEGI_EXISTS =
  '[layanan ini sudah punya Strategi (STRG-) yang diajukan/aktif — jalur tidak bisa diubah]';
/** A structured Target KPI value (GMV/ROAS/CTR/CVR) or a task quota is not a valid number. */
export const MSG_INVALID_KPI = '[nilai Target KPI tidak valid]';
/** A division task-satuan references a division/jenis outside TASK_CATALOG. */
export const MSG_INVALID_TASK = '[task satuan divisi tidak valid]';
/** A task-satuan targets a division not in Divisi Terlibat. */
export const MSG_TASK_DIVISION_NOT_INVOLVED = '[task satuan hanya untuk divisi yang terlibat]';
/** Adjusting target GMV beyond ±20% of the client's figure needs a written reason. */
export const MSG_GMV_ADJUSTMENT_REASON_REQUIRED =
  '[penyesuaian target GMV di luar toleransi 20% wajib disertai alasan]';
/** A Plan with a pending (out-of-tolerance) GMV adjustment cannot be submitted yet (§ QA revisi). */
export const MSG_GMV_ADJUSTMENT_PENDING =
  '[penyesuaian target GMV di luar toleransi 20% menunggu persetujuan Head/SPV]';
/** approveGmvAdjustment on a Plan whose GMV is not awaiting approval. */
export const MSG_GMV_ADJUSTMENT_NOT_PENDING =
  '[tidak ada penyesuaian target GMV yang menunggu persetujuan]';
/** Actor may not approve a GMV adjustment (not Account lead / Director). */
export const MSG_GMV_APPROVE_FORBIDDEN =
  '[anda tidak memiliki akses untuk menyetujui penyesuaian target GMV]';

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

// --- Types ---

/**
 * The Strategy & Plan content fields (M6 §9.3 + QA revisi 2026-08-12).
 * `targetKpi` is now an optional free-text catatan; the mandatory KPI is the four
 * structured points below. `targetGmv` defaults to the client's `target_gmv` when
 * omitted; adjusting it beyond ±20% requires `gmvAdjustmentReason`.
 */
export interface StrategyInput {
  objective: string;
  targetKpi?: string;
  targetGmv?: string | null;
  targetRoas?: string | null;
  targetCtr?: string | null;
  targetCvr?: string | null;
  gmvAdjustmentReason?: string | null;
  divisionTasks?: DivisionTask[];
  divisionsInvolved: string[];
  plannedBriefOutline: string;
  timelineStart: string; // YYYY-MM-DD
  timelineEnd: string; // YYYY-MM-DD
}

/** A Strategy & Plan record. */
export interface Strategy {
  id: string;
  serviceId: string;
  objective: string;
  targetKpi: string;
  /** Structured Target KPI (QA revisi). GMV is Rp; the rest are ratios/percents. */
  targetGmv: string | null;
  targetRoas: string | null;
  targetCtr: string | null;
  targetCvr: string | null;
  /** The client's target GMV snapshot the ±20% band is measured against. */
  clientTargetGmv: string | null;
  gmvAdjustmentStatus: string;
  gmvAdjustmentReason: string | null;
  gmvAdjustmentApprovedBy: string | null;
  divisionTasks: DivisionTask[];
  divisionsInvolved: string[];
  plannedBriefOutline: string;
  timelineStart: string;
  timelineEnd: string;
  status: string;
  approvedBy: string;
  revisionNotes: string;
  revisionCount: number;
  createdBy: string;
  createdAt: Date;
}

/**
 * The outcome of a per-engagement plan-flag override (M6-OA-1). Both the
 * effective value and the underlying pin are returned so the caller can show
 * whether/how the catalog default was overridden.
 */
export interface StrategyRequirement {
  serviceId: string;
  requiresStrategyPlan: boolean; // effective value after override
  pinnedRequirement: boolean; // the immutable MSL pin
  overridden: boolean; // true once an explicit override is set
  setBy: string;
  reason: string;
}

// --- Authorization ---

/**
 * canApproveStrategy is the §4 Rule 4 gate: Account lead (SPV/Head Account) or
 * Director (isLead grants Directors lead authority everywhere).
 */
export function canApproveStrategy(a: Actor): boolean {
  return permission.isSpv(a, ACCOUNT_DIVISION);
}

// --- Input validation ---

/** The normalized, validated content of a Strategy submission. */
interface NormalizedStrategy {
  /** ", "-joined canonical divisions string, as stored. */
  divisions: string;
  /** the involved-division set, for task-scope validation. */
  involved: Set<string>;
  kpi: { gmv: string | null; roas: string | null; ctr: string | null; cvr: string | null };
  tasks: DivisionTask[];
}

/** parseKpiNum trims and validates a non-negative numeric string, or null when blank. */
function parseKpiNum(v: string | null | undefined): string | null {
  const s = (v ?? '').toString().trim();
  if (s === '') return null;
  if (!/^\d+(\.\d+)?$/.test(s)) {
    throw new ValidationError(MSG_INVALID_KPI);
  }
  return s;
}

/**
 * normalizeTasks validates each division task against TASK_CATALOG, rejects any
 * division not in `involved` (Divisi Terlibat), dedups, and returns the list in
 * canonical (division, then catalog) order. Blank rows are dropped, not rejected,
 * so the form can send an empty row per catalog slot without failing.
 */
function normalizeTasks(raw: DivisionTask[], involved: Set<string>): DivisionTask[] {
  const out: DivisionTask[] = [];
  const seen = new Set<string>();
  for (const t of raw) {
    const divisi = (t?.divisi ?? '').trim();
    const jenis = (t?.jenis ?? '').trim();
    const jumlah = (t?.jumlah ?? '').toString().trim();
    if (divisi === '' && jenis === '' && jumlah === '') continue;
    const catalog = TASK_CATALOG[divisi];
    if (!catalog || !catalog.some((c) => c.jenis === jenis)) {
      throw new ValidationError(MSG_INVALID_TASK);
    }
    if (!involved.has(divisi)) {
      throw new ValidationError(MSG_TASK_DIVISION_NOT_INVOLVED);
    }
    if (!/^\d+(\.\d+)?$/.test(jumlah)) {
      throw new ValidationError(MSG_INVALID_TASK);
    }
    const key = `${divisi}|${jenis}`;
    if (seen.has(key)) {
      throw new ValidationError(MSG_INVALID_TASK);
    }
    seen.add(key);
    out.push({ divisi, jenis, jumlah });
  }
  out.sort((a, b) => {
    const dd =
      ALLOWED_DIVISIONS.indexOf(a.divisi as (typeof ALLOWED_DIVISIONS)[number]) -
      ALLOWED_DIVISIONS.indexOf(b.divisi as (typeof ALLOWED_DIVISIONS)[number]);
    if (dd !== 0) return dd;
    return (
      TASK_CATALOG[a.divisi].findIndex((c) => c.jenis === a.jenis) -
      TASK_CATALOG[b.divisi].findIndex((c) => c.jenis === b.jenis)
    );
  });
  return out;
}

/**
 * normalizeAndValidate checks mandatory fields, validates the timeline as a valid
 * date range (start <= end), canonicalizes Divisions Involved against
 * ALLOWED_DIVISIONS (dedup, canonical order), parses the four structured KPI
 * points, and validates the per-division task-satuan. `targetKpi` is no longer
 * mandatory (QA revisi): the structured GMV/ROAS/CTR/CVR replace it as the KPI.
 */
function normalizeAndValidate(input: StrategyInput): NormalizedStrategy {
  const objective = (input.objective ?? '').trim();
  const outline = (input.plannedBriefOutline ?? '').trim();
  const start = (input.timelineStart ?? '').trim();
  const end = (input.timelineEnd ?? '').trim();
  if (
    objective === '' || outline === '' || start === '' || end === '' ||
    (input.divisionsInvolved ?? []).length === 0
  ) {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  // Timeline must be valid dates with start <= end (§9.3).
  if (!RE_DATE.test(start) || !RE_DATE.test(end)) {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  // Validate + canonicalize the multi-select against the allowed set.
  const want = new Set<string>();
  for (const raw of input.divisionsInvolved) {
    const d = (raw ?? '').trim();
    if (d === '' || !ALLOWED_DIVISIONS.includes(d as (typeof ALLOWED_DIVISIONS)[number])) {
      throw new ValidationError(MSG_INVALID_DIVISIONS);
    }
    want.add(d);
  }
  const divisions = ALLOWED_DIVISIONS.filter((d) => want.has(d)).join(', ');
  const kpi = {
    gmv: parseKpiNum(input.targetGmv),
    roas: parseKpiNum(input.targetRoas),
    ctr: parseKpiNum(input.targetCtr),
    cvr: parseKpiNum(input.targetCvr),
  };
  const tasks = normalizeTasks(input.divisionTasks ?? [], want);
  return { divisions, involved: want, kpi, tasks };
}

/**
 * gmvGate resolves the ±20% tolerance status of the AM's `targetGmv` against the
 * client's expectation (`clientTargetGmv`). A client target of 0/null means Sales
 * recorded no expectation, so there is no baseline and any figure is in tolerance
 * (no gate — division-by-zero is never surfaced, house rule #7). Out of tolerance
 * requires a reason, thrown here when absent.
 */
function gmvGate(
  targetGmv: string | null,
  clientTargetGmv: string | null,
  reason: string,
): { status: string; reason: string | null } {
  const client = clientTargetGmv === null ? 0 : Number(clientTargetGmv);
  const target = targetGmv === null ? client : Number(targetGmv);
  if (!(client > 0)) {
    return { status: GMV_ADJ_IN_TOLERANCE, reason: null };
  }
  const deviation = Math.abs(target - client) / client;
  if (deviation <= GMV_TOLERANCE + 1e-9) {
    return { status: GMV_ADJ_IN_TOLERANCE, reason: null };
  }
  const why = (reason ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_GMV_ADJUSTMENT_REASON_REQUIRED);
  }
  return { status: GMV_ADJ_PENDING, reason: why };
}

/** parseTasks tolerates postgres.js returning a jsonb column parsed or as text. */
function parseTasks(v: unknown): DivisionTask[] {
  const arr = typeof v === 'string' ? (JSON.parse(v || '[]') as unknown) : v;
  return Array.isArray(arr) ? (arr as DivisionTask[]) : [];
}

/** numOrNull normalizes a postgres numeric (string|null) to string|null. */
function numOrNull(v: string | number | null | undefined): string | null {
  return v === null || v === undefined ? null : String(v);
}

/** splitDivisions parses a stored ", "-joined divisions string back to a list. */
function splitDivisions(s: string): string[] {
  if ((s ?? '').trim() === '') {
    return [];
  }
  return s.split(', ').filter((p) => p !== '');
}

/**
 * effectiveRequiresPlan resolves the execution gate.
 *
 * Since M6C the answer is no longer "override, else the pin": the catalog carries
 * a three-value TIER, and for the middle tier (`ditentukan_am`) the gate is the
 * AM's recorded G-B decision. Precedence is override (M6-OA-1) → recorded
 * decision → tier, and the resolution itself lives in `plangate_rules.ts` so
 * this file and the M6C module cannot drift apart.
 *
 * `pin` is still passed because the two locked tiers are bound to it by DB CHECK
 * (`ck_services_tier_matches_flag`); it is the fallback when a row predates the
 * tier column, which the migration's backfill makes impossible but which costs
 * nothing to tolerate.
 */
function effectiveRequiresPlan(
  pin: boolean,
  override: boolean | null,
  tier?: string | null,
  gateDecision?: string | null,
): boolean {
  if (!tier) return override === null ? pin : override;
  return effectiveGate({
    tier: tier as PlanTier,
    override: override ?? null,
    keputusanAm: (gateDecision ?? null) as GateDecision | null,
  }).requiresPlan;
}

/**
 * planDeterminationPending is M6C Rule 1: a `ditentukan_am` Service with no G-B
 * answer yet is not Direct, it is UNANSWERED — and Brief creation is blocked
 * until the form is filled. Treating it as Direct is the exact failure M6C §1 is
 * written against, because "no Plan" is the cheaper answer and nothing else
 * checks it.
 */
function planDeterminationPending(
  override: boolean | null,
  tier: string | null,
  gateDecision: string | null,
): boolean {
  if (!tier) return false;
  return effectiveGate({
    tier: tier as PlanTier,
    override: override ?? null,
    keputusanAm: gateDecision as GateDecision | null,
  }).perluPenentuan;
}

/** dateStr normalizes a postgres `date` value (string or Date) to YYYY-MM-DD. */
function dateStr(v: string | Date): string {
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
}

// --- Create / edit draft ---

/**
 * createStrategy drafts a Strategy & Plan for a plan-gated Service (§4 Rules 1,
 * 6). Only the owning AM (or Director), only while the Service is [Awaiting
 * Onboarding], only once (1:1). The STR- ID is minted after validation passes.
 */
export async function createStrategy(
  sql: Sql,
  actor: Actor,
  serviceId: string,
  input: StrategyInput,
): Promise<Strategy> {
  const norm = normalizeAndValidate(input);
  const now = new Date();

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<
      {
        status: string; requires_strategy_plan: boolean; requires_strategy_plan_override: boolean | null;
        assigned_am_id: string | null; target_gmv: string | null;
      }[]
    >`
      select sv.status, sv.requires_strategy_plan, sv.requires_strategy_plan_override,
             c.assigned_am_id, c.target_gmv
        from services sv join clients c on c.id = sv.client_id
       where sv.id = ${serviceId} for update`;
    if (rows.length === 0) {
      throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
    }
    const svc = rows[0];
    // Owner AM only — except Director (full access, precedent W1-13).
    if (!actor.role.director && svc.assigned_am_id !== actor.employeeId) {
      throw new ForbiddenError(MSG_NOT_OWNER_AM);
    }
    if (!effectiveRequiresPlan(svc.requires_strategy_plan, svc.requires_strategy_plan_override)) {
      throw new ConflictError(MSG_NOT_PLAN_GATED);
    }
    if (svc.status !== SERVICE_STATUS_AWAITING_ONBOARDING) {
      throw new ConflictError(MSG_SERVICE_NOT_AWAITING);
    }
    const existing = await tx<{ id: string }[]>`select id from strategy_plans where service_id = ${serviceId}`;
    if (existing.length > 0) {
      throw new ConflictError(MSG_STRATEGY_EXISTS);
    }

    // GMV anchors on the client's expectation Sales captured at intake; the AM's
    // figure defaults to it and may move within ±20% freely (Rule QA revisi).
    const clientTargetGmv = numOrNull(svc.target_gmv);
    const targetGmv = norm.kpi.gmv ?? clientTargetGmv;
    const gate = gmvGate(targetGmv, clientTargetGmv, input.gmvAdjustmentReason ?? '');
    const targetKpi = (input.targetKpi ?? '').trim();

    const id = await ex.ident.identNext('STR', now);
    await tx`
      insert into strategy_plans
        (id, service_id, objective, target_kpi, divisions_involved, planned_brief_outline,
         timeline_start, timeline_end, status, created_by,
         target_gmv, target_roas, target_ctr, target_cvr, client_target_gmv,
         gmv_adjustment_status, gmv_adjustment_reason, division_tasks)
      values (${id}, ${serviceId}, ${input.objective.trim()}, ${targetKpi}, ${norm.divisions},
        ${input.plannedBriefOutline.trim()}, ${input.timelineStart.trim()}, ${input.timelineEnd.trim()},
        ${STRATEGY_STATUS_DRAFTING}, ${actor.employeeId},
        ${targetGmv}, ${norm.kpi.roas}, ${norm.kpi.ctr}, ${norm.kpi.cvr}, ${clientTargetGmv},
        ${gate.status}, ${gate.reason}, ${tx.json(norm.tasks as unknown as JsonParam)})`;
    await ex.audit.insertAudit({
      entityType: 'strategy_plan', entityId: id, actorEmployeeId: actor.employeeId, action: 'create',
      beforeJson: null,
      afterJson: {
        status: STRATEGY_STATUS_DRAFTING, service_id: serviceId,
        target_gmv: targetGmv, client_target_gmv: clientTargetGmv, gmv_adjustment_status: gate.status,
      },
      createdBy: actor.employeeId,
    });
    return {
      id, serviceId, objective: input.objective.trim(), targetKpi,
      targetGmv, targetRoas: norm.kpi.roas, targetCtr: norm.kpi.ctr, targetCvr: norm.kpi.cvr,
      clientTargetGmv, gmvAdjustmentStatus: gate.status, gmvAdjustmentReason: gate.reason,
      gmvAdjustmentApprovedBy: null, divisionTasks: norm.tasks,
      divisionsInvolved: splitDivisions(norm.divisions), plannedBriefOutline: input.plannedBriefOutline.trim(),
      timelineStart: input.timelineStart.trim(), timelineEnd: input.timelineEnd.trim(),
      status: STRATEGY_STATUS_DRAFTING, approvedBy: '', revisionNotes: '', revisionCount: 0,
      createdBy: actor.employeeId, createdAt: now,
    };
  });
}

/**
 * updateDraft edits a Strategy's content while it is still in draft. Only the
 * owning AM (or Director), only in [Strategy Drafting].
 */
export async function updateDraft(sql: Sql, actor: Actor, strategyId: string, input: StrategyInput): Promise<void> {
  const norm = normalizeAndValidate(input);
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const locked = await lockStrategy(tx, strategyId);
    if (!actor.role.director && locked.ownerAm !== actor.employeeId) {
      throw new ForbiddenError(MSG_NOT_OWNER_AM);
    }
    if (locked.status !== STRATEGY_STATUS_DRAFTING) {
      throw new ConflictError(MSG_NOT_DRAFT);
    }
    // The ±20% baseline is the snapshot taken at draft time, not a re-read of the
    // client (the client's figure could drift; the yardstick must not). Any draft
    // edit re-opens the gate — `gmv_adjustment_approved_by` is cleared, so an
    // out-of-tolerance figure needs Head/SPV sign-off again.
    const targetGmv = norm.kpi.gmv ?? locked.clientTargetGmv;
    const gate = gmvGate(targetGmv, locked.clientTargetGmv, input.gmvAdjustmentReason ?? '');
    const targetKpi = (input.targetKpi ?? '').trim();
    await tx`
      update strategy_plans set objective=${input.objective.trim()}, target_kpi=${targetKpi},
        divisions_involved=${norm.divisions}, planned_brief_outline=${input.plannedBriefOutline.trim()},
        timeline_start=${input.timelineStart.trim()}, timeline_end=${input.timelineEnd.trim()},
        target_gmv=${targetGmv}, target_roas=${norm.kpi.roas}, target_ctr=${norm.kpi.ctr},
        target_cvr=${norm.kpi.cvr}, gmv_adjustment_status=${gate.status},
        gmv_adjustment_reason=${gate.reason}, gmv_adjustment_approved_by=null,
        division_tasks=${tx.json(norm.tasks as unknown as JsonParam)}
       where id=${strategyId}`;
    await ex.audit.insertAudit({
      entityType: 'strategy_plan', entityId: strategyId, actorEmployeeId: actor.employeeId, action: 'update_draft',
      beforeJson: null,
      afterJson: {
        objective: input.objective.trim(), divisions_involved: norm.divisions,
        target_gmv: targetGmv, gmv_adjustment_status: gate.status,
      },
      createdBy: actor.employeeId,
    });
  });
}

// --- Lifecycle transitions ---

/**
 * submitStrategy moves the Plan [Strategy Drafting] → [Strategy Submitted for
 * Approval] (§4 Rule 3). Owning AM (or Director). Driven through the engine; the
 * returned TransitionResult renders via the shared transitionResponse (an
 * invalid edge → 409, nothing written).
 */
export async function submitStrategy(
  sql: Sql,
  actor: Actor,
  strategyId: string,
): Promise<statemachine.TransitionResult> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const locked = await lockStrategy(tx, strategyId);
    if (!actor.role.director && locked.ownerAm !== actor.employeeId) {
      throw new ForbiddenError(MSG_NOT_OWNER_AM);
    }
    // QA revisi: an out-of-tolerance GMV adjustment must be cleared by Head/SPV
    // before the Plan can be submitted — the gate blocks here, not the machine.
    if (locked.gmvAdjustmentStatus === GMV_ADJ_PENDING) {
      throw new ConflictError(MSG_GMV_ADJUSTMENT_PENDING);
    }
    return statemachine.transition(ex.sm, {
      machine: MACHINE_STRATEGY_PLAN, entityType: 'strategy_plan', table: 'strategy_plans',
      entityId: strategyId, to: STRATEGY_STATUS_SUBMITTED, actor,
    });
  });
}

/**
 * approveGmvAdjustment clears a pending (out-of-tolerance) GMV adjustment (QA
 * revisi). Account lead (SPV / Head of Account) or Director only — the "ACC
 * Head/SPV" gate. The before→after edit is audit-logged (the "ada lognya"
 * requirement); no new notification event is minted (the catalog is a frozen
 * invariant pending sign-off), the SPV sees the pending status on the queue.
 */
export async function approveGmvAdjustment(sql: Sql, actor: Actor, strategyId: string): Promise<void> {
  if (!canApproveStrategy(actor)) {
    throw new ForbiddenError(MSG_GMV_APPROVE_FORBIDDEN);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const locked = await lockStrategy(tx, strategyId);
    if (locked.gmvAdjustmentStatus !== GMV_ADJ_PENDING) {
      throw new ConflictError(MSG_GMV_ADJUSTMENT_NOT_PENDING);
    }
    await tx`
      update strategy_plans
         set gmv_adjustment_status=${GMV_ADJ_APPROVED}, gmv_adjustment_approved_by=${actor.employeeId}
       where id=${strategyId}`;
    await ex.audit.insertAudit({
      entityType: 'strategy_plan', entityId: strategyId, actorEmployeeId: actor.employeeId,
      action: 'gmv_adjustment_approved',
      beforeJson: { gmv_adjustment_status: GMV_ADJ_PENDING },
      afterJson: { gmv_adjustment_status: GMV_ADJ_APPROVED, approved_by: actor.employeeId },
      createdBy: actor.employeeId,
    });
  });
}

/**
 * approveStrategy approves a submitted Plan (§4 Rule 4). Account lead / Director
 * only. On approval the STR- transitions to [Strategy Approved] AND the parent
 * Service is driven [Awaiting Onboarding] → [Strategy Approved] in the SAME
 * transaction (§4 Rule 3); Approved By is recorded. An invalid edge (e.g. the
 * Plan is still Drafting) rolls back everything (ConflictError, nothing moves).
 *
 * ## ⛔ UNREACHABLE since 2026-09-08 — the `STR-` write path is retired
 *
 * Owner's ketokan: `STRG-` (`strategi.approveStrategi`) is canonical. Every door
 * to this function was removed in that commit — `POST /strategies/{id}/approve`
 * answers 410, and the buttons on `/persetujuan` and `/account/strategies/{id}`
 * are gone. See `apps/api/src/lib/retired-str.ts` for the full reasoning.
 *
 * It is kept, not deleted, for two reasons. Its tests document how the two
 * historical `STR-` records in production reached `[Strategy Approved]`, and
 * deleting the function would delete that record of how the money path actually
 * ran. And the second leg below is the exact shape `strategi.ts` had to copy —
 * reading it is how the next person understands why the STRG- version drives n
 * Services instead of one.
 *
 * Do NOT wire a new route to this. Two live writers to `services.status` is the
 * defect this retirement closed, and it was measured, not theoretical: with both
 * paths live, approving the STRG- first made this function fail with
 * `[transisi status tidak diizinkan]` and roll the whole approval back.
 */
export async function approveStrategy(sql: Sql, actor: Actor, strategyId: string): Promise<void> {
  if (!canApproveStrategy(actor)) {
    throw new ForbiddenError(MSG_APPROVE_FORBIDDEN);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const locked = await lockStrategy(tx, strategyId);
    // 1) STR- [Strategy Submitted for Approval] → [Strategy Approved].
    const sres = await statemachine.transition(ex.sm, {
      machine: MACHINE_STRATEGY_PLAN, entityType: 'strategy_plan', table: 'strategy_plans',
      entityId: strategyId, to: STRATEGY_STATUS_APPROVED, actor,
    });
    if (!sres.ok) {
      throw transitionError(sres);
    }
    // 2) Parent Service [Awaiting Onboarding] → [Strategy Approved], same tx (§4 Rule 3).
    const svcRes = await statemachine.transition(ex.sm, {
      machine: MACHINE_SERVICE, entityType: 'service', table: 'services',
      entityId: locked.serviceId, to: SERVICE_STATUS_STRATEGY_APPROVED, actor,
    });
    if (!svcRes.ok) {
      throw transitionError(svcRes);
    }
    // 3) Record Approved By.
    await tx`update strategy_plans set approved_by=${actor.employeeId} where id=${strategyId}`;
    await ex.audit.insertAudit({
      entityType: 'strategy_plan', entityId: strategyId, actorEmployeeId: actor.employeeId, action: 'strategy_approved',
      beforeJson: null, afterJson: { approved_by: actor.employeeId, service_id: locked.serviceId },
      createdBy: actor.employeeId,
    });
  });
}

/**
 * requestRevision sends a submitted Plan back to [Strategy Drafting] (§4 Rule 4).
 * Account lead / Director only; revision notes mandatory. Revision count is
 * DERIVED from the audit log (the count of these revision transitions).
 */
export async function requestRevision(sql: Sql, actor: Actor, strategyId: string, notes: string): Promise<void> {
  const why = (notes ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_REVISION_NOTES_REQUIRED);
  }
  if (!canApproveStrategy(actor)) {
    throw new ForbiddenError(MSG_APPROVE_FORBIDDEN);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    await lockStrategy(tx, strategyId);
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_STRATEGY_PLAN, entityType: 'strategy_plan', table: 'strategy_plans',
      entityId: strategyId, to: STRATEGY_STATUS_DRAFTING, actor,
    });
    if (!res.ok) {
      throw transitionError(res);
    }
    // Latest revision note for display; the immutable per-event record is the
    // audit row below (revision count derives from these).
    await tx`update strategy_plans set revision_notes=${why} where id=${strategyId}`;
    await ex.audit.insertAudit({
      entityType: 'strategy_plan', entityId: strategyId, actorEmployeeId: actor.employeeId, action: 'revision_requested',
      beforeJson: null, afterJson: { revision_notes: why }, createdBy: actor.employeeId,
    });
  });
}

// --- Reads ---

/**
 * getStrategy returns one Strategy & Plan with its derived revision count, if the
 * actor may see it (owning AM, or Account lead / OD / Director).
 */
export async function getStrategy(sql: Queryable, actor: Actor, strategyId: string): Promise<Strategy> {
  const { strategy, ownerAm } = await loadStrategy(sql, strategyId);
  if (!(permission.canReadDivision(actor, ACCOUNT_DIVISION) || ownerAm === actor.employeeId)) {
    throw new ForbiddenError(MSG_STRATEGY_FORBIDDEN);
  }
  strategy.revisionCount = await deriveRevisionCount(sql, strategyId);
  return strategy;
}

/**
 * listStrategies returns the Strategies visible to the actor (§3 visibility):
 * Account lead / OD / Director see all; an Account staff AM sees those on clients
 * they own; anyone else is forbidden.
 */
export async function listStrategies(sql: Queryable, actor0: Actor): Promise<Strategy[]> {
  const actor = await withLeadTeam(sql, actor0);
  // Lead (tim, 2026-12-15): AM pemilik = diri sendiri + anggota tim aktif.
  const ownerIds = [actor.employeeId, ...(actor.teamMemberIds ?? [])];
  const cols = strategyCols(sql);
  let rows: StrategyRow[];
  if (permission.canReadDivision(actor, ACCOUNT_DIVISION)) {
    rows = await sql<StrategyRow[]>`select ${cols} from strategy_plans sp order by sp.id desc`;
  } else if ((permission.inDivision(actor, ACCOUNT_DIVISION) && permission.isStaffOrTeamLead(actor)) || permission.isTeamLead(actor)) {
    rows = await sql<StrategyRow[]>`
      select ${cols} from strategy_plans sp
        join services sv on sv.id = sp.service_id
        join clients c on c.id = sv.client_id
       where c.assigned_am_id = any(${ownerIds}::text[])
       order by sp.id desc`;
  } else {
    throw new ForbiddenError(MSG_STRATEGY_FORBIDDEN);
  }
  return rows.map(rowToStrategy);
}

/** One Strategy & Plan waiting on the Head of Account's call — either a fresh submission or a pending GMV adjustment. */
export interface PendingStrategyReview {
  strategyId: string;
  serviceId: string;
  clientId: string;
  toko: string;
  namaPic: string;
  status: string;
  gmvAdjustmentStatus: string;
  createdBy: string;
  createdByNama: string;
  createdAt: Date;
}

/**
 * pendingStrategyReviews lists every Strategy & Plan `canApproveStrategy` may
 * still act on — [Strategy Submitted for Approval], or an out-of-tolerance GMV
 * adjustment stuck at `menunggu_persetujuan` — oldest first. The "Perlu
 * Persetujuan Saya" queue for Account lead / Director. `strategy_plans_select`
 * RLS also lets the owning AM read their own row (so they can watch it), but
 * this is an approval queue, not a visibility list — gates explicitly and
 * returns empty for anyone who cannot actually decide.
 */
export async function pendingStrategyReviews(sql: Queryable, actor: Actor): Promise<PendingStrategyReview[]> {
  if (!canApproveStrategy(actor)) return [];
  const rows = await sql<{
    id: string; service_id: string; client_id: string; toko: string; nama_pic: string;
    status: string; gmv_adjustment_status: string; created_by: string; created_by_nama: string | null; created_at: Date;
  }[]>`
    select sp.id, sp.service_id, sv.client_id, c.toko, c.nama_pic, sp.status, sp.gmv_adjustment_status,
           sp.created_by, private.employee_display_name(sp.created_by) as created_by_nama, sp.created_at
      from strategy_plans sp
      join services sv on sv.id = sp.service_id
      join clients c on c.id = sv.client_id
     where sp.status = ${STRATEGY_STATUS_SUBMITTED} or sp.gmv_adjustment_status = ${GMV_ADJ_PENDING}
     order by sp.created_at asc, sp.id asc`;
  return rows.map((r) => ({
    strategyId: r.id, serviceId: r.service_id, clientId: r.client_id, toko: r.toko, namaPic: r.nama_pic,
    status: r.status, gmvAdjustmentStatus: r.gmv_adjustment_status,
    createdBy: r.created_by, createdByNama: r.created_by_nama ?? r.created_by, createdAt: r.created_at,
  }));
}

// ---------------------------------------------------------------------------
// The AM's Service queue (§3 Rule 4) — the only door into §4/§5.
//
// §3 Rule 4: "Once assigned, the client and all its Services move from the
// Unassigned queue into that AM's personal queue; every Service still starts at
// [Awaiting Onboarding]". That personal queue had no read model at all: the
// intake queue (§3 Rule 1) lists only clients still WITHOUT an AM and goes blind
// the moment one is assigned, and every §4/§5 door (createStrategy /
// setStrategyRequirement / createBrief) is keyed by a Service ID the AM had no
// way to obtain — `clientDetailToWire` carries `services[].id` but the client
// page never rendered it, so onboarding was unreachable in the UI even though
// every write endpoint behind it worked.
//
// A FACT-ONLY projection on purpose: which step comes next is presentation, and
// deriving it here would put a second copy of the §4/§5 gate order next to the
// one the write paths already enforce. The FE renders the call-to-action from
// these fields (`nextOnboardingStep`, unit-tested there); the server keeps
// deciding what is actually allowed.
// ---------------------------------------------------------------------------

/** Actor may not read the Account service queue (not Account, OD or Director). */
export const MSG_SERVICE_QUEUE_FORBIDDEN = '[anda tidak memiliki akses ke antrean layanan Account]';

/**
 * ServiceQueueRow is one Service in an AM's personal queue, joined to the client
 * it belongs to plus the two facts that decide what may happen next: the
 * EFFECTIVE plan gate (override ∨ MSL pin, M6-OA-1) and the Strategy & Plan
 * behind it, if any. `briefCount` distinguishes "briefed" from "not started"
 * without a second round-trip.
 */
export interface ServiceQueueRow {
  serviceId: string;
  clientId: string;
  toko: string;
  namaPic: string;
  name: string;
  status: string;
  /** effective gate: the M6-OA-1 override if set, else the pinned MSL flag. */
  requiresStrategyPlan: boolean;
  /** the immutable MSL pin, so the UI can show that the default was overridden. */
  pinnedRequiresStrategyPlan: boolean;
  overridden: boolean;
  /** M6C: the catalog tier pinned at closing — which of the three paths applies. */
  planTier: PlanTier;
  /** the recorded G-B decision, null when the middle tier is still unanswered. */
  gateDecision: GateDecision | null;
  /** true when the tier is `ditentukan_am` and nobody has answered G-B yet. */
  planDeterminationPending: boolean;
  assignedAmId: string | null;
  strategyId: string | null;
  strategyStatus: string | null;
  /**
   * A-3 — the STRG- (M6A) path, alongside the legacy STR- pair above. Null when
   * the Service's contract carries no Strategi (or the Service carries no
   * contract). Explicit null, never omitted: "no Strategi yet" is exactly the
   * state the onboarding UI has to react to, same reasoning as `strategyId`.
   *
   * It is the contract's Strategi, not the Service's — since O57 one STRG-
   * covers every Service the agreement holds.
   */
  strategiId: string | null;
  strategiStatus: string | null;
  /**
   * A-4 — the agreement covering this Service (O57), null when it has none.
   * Since the closing mints it (`sales.close`), the Service knows it from birth;
   * exposing it here is what lets the Strategi form show the window as READ-ONLY
   * instead of asking the AM to retype a number the negotiation already settled.
   */
  contractId: string | null;
  briefCount: number;
  /** the client's target GMV — the anchor + ±20% baseline for a new Strategy (QA revisi). */
  clientTargetGmv: string | null;
  releasedToAccountAt: Date | null;
  /**
   * LSEB-48 — Riset Awal klien sudah disubmit (tingkat klien, O57). Syarat
   * `createStrategi`; UI memakainya untuk mengunci tombol Buat Strategi dan
   * mengarahkan AM ke "Mulai Riset & Interview". Definisi sama dengan
   * `strategi.risetAwalSelesai`.
   */
  risetAwalSelesai: boolean;
}

interface ServiceQueueDbRow {
  id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  name: string;
  status: string;
  requires_strategy_plan: boolean;
  requires_strategy_plan_override: boolean | null;
  plan_tier: string;
  gate_decision: string | null;
  assigned_am_id: string | null;
  strategy_id: string | null;
  strategy_status: string | null;
  strategi_id: string | null;
  strategi_status: string | null;
  contract_id: string | null;
  brief_count: string;
  client_target_gmv: string | null;
  released_to_account_at: Date | null;
  riset_awal_selesai: boolean;
}

function rowToServiceQueue(r: ServiceQueueDbRow): ServiceQueueRow {
  return {
    serviceId: r.id,
    clientId: r.client_id,
    toko: r.toko,
    namaPic: r.nama_pic,
    name: r.name,
    status: r.status,
    requiresStrategyPlan: effectiveRequiresPlan(
      r.requires_strategy_plan, r.requires_strategy_plan_override, r.plan_tier, r.gate_decision,
    ),
    pinnedRequiresStrategyPlan: r.requires_strategy_plan,
    overridden: r.requires_strategy_plan_override !== null,
    planTier: r.plan_tier as PlanTier,
    gateDecision: r.gate_decision as GateDecision | null,
    planDeterminationPending: planDeterminationPending(
      r.requires_strategy_plan_override, r.plan_tier, r.gate_decision,
    ),
    assignedAmId: r.assigned_am_id,
    strategyId: r.strategy_id,
    strategyStatus: r.strategy_status,
    strategiId: r.strategi_id,
    strategiStatus: r.strategi_status,
    contractId: r.contract_id,
    briefCount: Number(r.brief_count),
    clientTargetGmv: numOrNull(r.client_target_gmv),
    releasedToAccountAt: r.released_to_account_at,
    risetAwalSelesai: r.riset_awal_selesai === true,
  };
}

/**
 * The projection shared by the queue list and the single-Service read.
 *
 * A-3 note on the two `strategi_*` columns: they are correlated subqueries and
 * NOT a join, because a contract accumulates archived versions (Rule 13) and a
 * join would return the Service once per version — silently multiplying every
 * queue row. The ordering picks the live one: `Aktif` first, then the highest
 * version in flight.
 */
function serviceQueueCols(sql: Queryable) {
  return sql`sv.id, sv.client_id, sv.contract_id, c.toko, c.nama_pic, sv.name, sv.status,
    sv.requires_strategy_plan, sv.requires_strategy_plan_override, sv.plan_tier,
    (select g.keputusan_am from service_plan_gate g where g.service_id = sv.id) as gate_decision,
    c.assigned_am_id,
    sp.id as strategy_id, sp.status as strategy_status,
    (select s.id from strategi s where s.contract_id = payung_contract_of(sv.contract_id)
      order by (s.status = 'Aktif') desc, s.versi_no desc limit 1) as strategi_id,
    (select s.status from strategi s where s.contract_id = payung_contract_of(sv.contract_id)
      order by (s.status = 'Aktif') desc, s.versi_no desc limit 1) as strategi_status,
    (select count(*) from briefs b where b.service_id = sv.id) as brief_count,
    c.target_gmv as client_target_gmv,
    c.released_to_account_at,
    exists (select 1 from interview i
              join interview_riset_awal ra on ra.interview_id = i.id
             where i.client_id = sv.client_id and ra.status = 'Selesai') as riset_awal_selesai`;
}

/**
 * serviceQueue returns the Services visible to the actor, longest-waiting client
 * first (same ordering rationale as `intakeQueue`). Scope mirrors
 * `listStrategies` exactly (§3 visibility): Account lead / OD / Director see all,
 * an Account-staff AM sees the Services of the clients they own, anyone else is
 * forbidden. Status filtering stays in the UI — one honest list, filtered where
 * it is displayed (same as the Strategy inbox toggle), rather than a second
 * server-side notion of "still open" that could drift from the §4/§5 gates.
 *
 * RLS is the second wall, not the first: an Account lead only sees these rows at
 * all because of the division arms added in 20260805060000; before that this
 * read returned an empty list for the very role §3 Rule 1 puts in charge.
 *
 * Satu pengecualian yang BUKAN filter status: SVC `tagihan_komisi` (lahir dari
 * renewal jenis `bayar_komisi`) adalah tagihan, bukan layanan yang di-onboard —
 * ia tidak pernah masuk antrean ini (Yulianti 2026-11-25).
 */
export async function serviceQueue(sql: Queryable, actor0: Actor): Promise<ServiceQueueRow[]> {
  const actor = await withLeadTeam(sql, actor0);
  // Lead (tim, 2026-12-15): AM pemilik = diri sendiri + anggota tim aktif.
  const ownerIds = [actor.employeeId, ...(actor.teamMemberIds ?? [])];
  const cols = serviceQueueCols(sql);
  let rows: ServiceQueueDbRow[];
  if (permission.canReadDivision(actor, ACCOUNT_DIVISION)) {
    // Services of clients Finance has not released yet are still Sales/Finance
    // stage work (M5 §5) — they are not in anybody's Account queue.
    rows = await sql<ServiceQueueDbRow[]>`
      select ${cols}
        from services sv
        join clients c on c.id = sv.client_id
        left join strategy_plans sp on sp.service_id = sv.id
       where c.released_to_account_at is not null
         and not sv.tagihan_komisi
       order by c.released_to_account_at asc, sv.id asc`;
  } else if ((permission.inDivision(actor, ACCOUNT_DIVISION) && permission.isStaffOrTeamLead(actor)) || permission.isTeamLead(actor)) {
    rows = await sql<ServiceQueueDbRow[]>`
      select ${cols}
        from services sv
        join clients c on c.id = sv.client_id
        left join strategy_plans sp on sp.service_id = sv.id
       where c.assigned_am_id = any(${ownerIds}::text[])
         and not sv.tagihan_komisi
       order by c.released_to_account_at asc, sv.id asc`;
  } else {
    throw new ForbiddenError(MSG_SERVICE_QUEUE_FORBIDDEN);
  }
  return rows.map(rowToServiceQueue);
}

/**
 * getService returns one Service with the same facts as a queue row — what the
 * Service hub page needs in order to show the REAL execution path instead of
 * guessing it from whether a Strategy row happens to exist (a plan-gated Service
 * that has not been drafted yet looks Direct under that guess, so the page
 * offered a Brief form the server was always going to reject with
 * MSG_STRATEGY_REQUIRED).
 *
 * Read gate identical to `listServiceBriefs`, the sibling read on that same page:
 * the owning AM, Account lead, OD or Director.
 *
 * NOTE on the status an outsider actually gets: over HTTP the read runs under
 * `readAsActor`, so RLS removes the row before this gate is reached and the caller
 * sees 404, not 403. That is the stricter answer (existence is not disclosed) and
 * it is deliberate — the ForbiddenError below is what a privileged/service-role
 * caller (and therefore the integration tests) hits. Do not "fix" the 404.
 */
export async function getService(sql: Queryable, actor: Actor, serviceId: string): Promise<ServiceQueueRow> {
  const cols = serviceQueueCols(sql);
  const rows = await sql<ServiceQueueDbRow[]>`
    select ${cols}
      from services sv
      join clients c on c.id = sv.client_id
      left join strategy_plans sp on sp.service_id = sv.id
     where sv.id = ${serviceId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
  }
  const row = rowToServiceQueue(rows[0]);
  if (!(permission.canReadDivision(actor, ACCOUNT_DIVISION) || row.assignedAmId === actor.employeeId)) {
    throw new ForbiddenError(MSG_SERVICE_QUEUE_FORBIDDEN);
  }
  return row;
}

/**
 * guardBriefCreation is the §6 data-dependent guard the Brief-creation cluster
 * must call BEFORE driving a Service's [Awaiting Onboarding] → [Briefed] edge. A
 * plan-gated Service still at [Awaiting Onboarding] has not cleared its Strategy
 * gate, so Brief creation is rejected (ConflictError, MSG_STRATEGY_REQUIRED).
 * Direct Services (flag = No), or plan-gated Services already past [Strategy
 * Approved], pass. A missing Service is NotFoundError.
 *
 * ## A-3 — the STRG- arm, and why the Service status alone is not enough
 *
 * `strategi.approveStrategi` now drives the same Service edge (M6A §5.7), so in
 * the normal order of events the status check below already passes. The second
 * arm — an `Aktif` STRG- on the Service's own contract — covers the order that
 * ISN'T normal: a Service attached to a contract whose Strategi was approved
 * EARLIER never sat at the approval moment, so nothing was there to move its
 * status. Reading only the status would leave that Service locked out of Brief
 * creation forever with a message telling the AM to get an approval they already
 * have.
 *
 * One Strategi covers n Services through the contract (O57), which is why the
 * arm is a contract-scoped EXISTS and not a per-Service join.
 */
export async function guardBriefCreation(sql: Queryable, serviceId: string): Promise<void> {
  const rows = await sql<
    {
      status: string;
      requires_strategy_plan: boolean;
      requires_strategy_plan_override: boolean | null;
      plan_tier: string | null;
      keputusan_am: string | null;
      strategi_aktif: boolean;
    }[]
  >`
    select sv.status, sv.requires_strategy_plan, sv.requires_strategy_plan_override,
           sv.plan_tier, g.keputusan_am,
           exists (
             select 1 from strategi s
              where s.contract_id = payung_contract_of(sv.contract_id) and s.status = 'Aktif'
           ) as strategi_aktif
      from services sv
      left join service_plan_gate g on g.service_id = sv.id
     where sv.id = ${serviceId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
  }
  const svc = rows[0];
  // M6C Rule 1: the middle tier must be ANSWERED before any Brief. This is a
  // distinct rejection from MSG_STRATEGY_REQUIRED — the AM's next action is
  // "fill the G-B form", not "get the Strategy approved", and one message that
  // covers both would send them to the wrong screen.
  if (
    planDeterminationPending(
      svc.requires_strategy_plan_override,
      svc.plan_tier,
      svc.keputusan_am,
    )
  ) {
    throw new ConflictError(MSG_PLAN_DETERMINATION_REQUIRED);
  }
  if (
    effectiveRequiresPlan(
      svc.requires_strategy_plan,
      svc.requires_strategy_plan_override,
      svc.plan_tier,
      svc.keputusan_am,
    ) &&
    svc.status === SERVICE_STATUS_AWAITING_ONBOARDING &&
    !svc.strategi_aktif
  ) {
    throw new ConflictError(MSG_STRATEGY_REQUIRED);
  }
}

/**
 * setStrategyRequirement overrides a Service's "Requires Strategy Plan" flag for
 * this engagement (M6-OA-1). The pinned MSL flag is never mutated; an explicit
 * per-Service override column supersedes it. Permitted for the owning AM, the
 * Account lead/SPV, or a Director — but only the lead/SPV or a Director may turn
 * the Plan OFF (de-escalation, M6C Rule 12). Only while the Service is still [Awaiting
 * Onboarding] and before any Strategy & Plan exists (exempting a drafted Plan
 * would orphan it). An audited before→after field edit (+ reason), not a machine.
 */
export async function setStrategyRequirement(
  sql: Sql,
  actor: Actor,
  serviceId: string,
  requires: boolean,
  reason: string,
): Promise<StrategyRequirement> {
  const why = (reason ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_OVERRIDE_REASON_REQUIRED);
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<
      {
        status: string;
        requires_strategy_plan: boolean;
        requires_strategy_plan_override: boolean | null;
        plan_tier: string | null;
        contract_id: string | null;
        keputusan_am: string | null;
        assigned_am_id: string | null;
      }[]
    >`
      select sv.status, sv.requires_strategy_plan, sv.requires_strategy_plan_override, sv.plan_tier,
             sv.contract_id, g.keputusan_am, c.assigned_am_id
        from services sv
        join clients c on c.id = sv.client_id
        left join service_plan_gate g on g.service_id = sv.id
       where sv.id = ${serviceId} for update of sv, c`;
    if (rows.length === 0) {
      throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
    }
    const svc = rows[0];
    // M6-OA-1: owning AM OR Account lead/SPV OR Director. OD is read-only.
    const isOwnerAm = svc.assigned_am_id === actor.employeeId;
    if (!(permission.isSpv(actor, ACCOUNT_DIVISION) || isOwnerAm)) {
      throw new ForbiddenError(MSG_OVERRIDE_FORBIDDEN);
    }
    if (svc.status !== SERVICE_STATUS_AWAITING_ONBOARDING) {
      throw new ConflictError(MSG_OVERRIDE_NOT_AWAITING);
    }
    const existing = await tx<{ id: string }[]>`select id from strategy_plans where service_id = ${serviceId}`;
    if (existing.length > 0) {
      throw new ConflictError(MSG_STRATEGY_EXISTS);
    }
    // Since STR- retired (2026-09-08) the live Strategy is STRG-, keyed by the
    // contract — the strategy_plans check above alone never sees it. Once a
    // Strategi is submitted, active or under revision, flipping the path would
    // detach the Service from a Plan someone is reviewing or has agreed. A bare
    // Draft does not bind yet; it is named in the audit so nobody loses it.
    const strategi = svc.contract_id === null ? [] : await tx<{ id: string; status: string }[]>`
      select id, status from strategi where contract_id = payung_contract_of(${svc.contract_id}) order by id`;
    // strategi.STRATEGI_DIAJUKAN / Aktif / STRATEGI_DRAFT_REVISI (account never imports strategi).
    if (strategi.some((r) => ['Diajukan', 'Aktif', 'Draft Revisi'].includes(r.status))) {
      throw new ConflictError(MSG_STRATEGI_EXISTS);
    }
    // M6C S4: `plan_wajib` is locked on — the catalog decided, no manual answer —
    // KECUALI untuk SPV/Head Account atau Director pada kasus khusus (keputusan
    // pemilik 2026-12-17, LSEB-48, menutup open item JALUR-PLAN-WAJIB-DIRECT).
    // AM/staff tetap ditolak dengan pesan yang sama seperti sebelumnya; alasan
    // wajib (di atas) dan audit `strategy_requirement_override` (di bawah) sama
    // dengan override lain.
    if (!requires && svc.plan_tier === TIER_PLAN_WAJIB
        && !(actor.role.director || permission.isSpv(actor, ACCOUNT_DIVISION))) {
      throw new ConflictError(MSG_TIER_LOCKED);
    }
    // Dropping the Plan is a de-escalation, and de-escalation is SPV/Head Account
    // or Director authority (M6C Rule 12) — the owning AM may still ADD a Plan.
    // Same predicate as `plangate.canApproveDeescalation`, which cannot be
    // imported here (plangate imports account).
    if (!requires && !(actor.role.director || permission.isSpv(actor, ACCOUNT_DIVISION))) {
      throw new ForbiddenError(MSG_OVERRIDE_FORBIDDEN);
    }
    const strategiDraftId = strategi.find((r) => r.status === 'Draft')?.id ?? null;

    // `before` is what the gate actually enforced, not the bare MSL pin: on a
    // tiered Service the pin alone misreads a G-B `butuh_plan` as Direct.
    const before = effectiveRequiresPlan(
      svc.requires_strategy_plan,
      svc.requires_strategy_plan_override,
      svc.plan_tier,
      svc.keputusan_am,
    );
    await tx`update services set requires_strategy_plan_override = ${requires} where id = ${serviceId}`;
    await ex.audit.insertAudit({
      entityType: 'service', entityId: serviceId, actorEmployeeId: actor.employeeId,
      action: 'strategy_requirement_override',
      beforeJson: { requires_strategy_plan: before },
      afterJson: {
        requires_strategy_plan: requires, set_by: actor.employeeId, reason: why,
        ...(strategiDraftId === null ? {} : { strategi_draft_id: strategiDraftId }),
      },
      createdBy: actor.employeeId,
    });
    return {
      serviceId, requiresStrategyPlan: requires, pinnedRequirement: svc.requires_strategy_plan,
      overridden: true, setBy: actor.employeeId, reason: why,
    };
  });
}

// --- Helpers ---

interface StrategyRow {
  id: string;
  service_id: string;
  objective: string;
  target_kpi: string;
  divisions_involved: string;
  planned_brief_outline: string;
  timeline_start: string | Date;
  timeline_end: string | Date;
  status: string;
  approved_by: string;
  revision_notes: string;
  created_by: string;
  created_at: Date;
  target_gmv: string | null;
  target_roas: string | null;
  target_ctr: string | null;
  target_cvr: string | null;
  client_target_gmv: string | null;
  gmv_adjustment_status: string;
  gmv_adjustment_reason: string | null;
  gmv_adjustment_approved_by: string | null;
  division_tasks: unknown;
}

function rowToStrategy(r: StrategyRow): Strategy {
  return {
    id: r.id, serviceId: r.service_id, objective: r.objective, targetKpi: r.target_kpi ?? '',
    targetGmv: numOrNull(r.target_gmv), targetRoas: numOrNull(r.target_roas),
    targetCtr: numOrNull(r.target_ctr), targetCvr: numOrNull(r.target_cvr),
    clientTargetGmv: numOrNull(r.client_target_gmv), gmvAdjustmentStatus: r.gmv_adjustment_status,
    gmvAdjustmentReason: r.gmv_adjustment_reason ?? null,
    gmvAdjustmentApprovedBy: r.gmv_adjustment_approved_by ?? null, divisionTasks: parseTasks(r.division_tasks),
    divisionsInvolved: splitDivisions(r.divisions_involved), plannedBriefOutline: r.planned_brief_outline,
    timelineStart: dateStr(r.timeline_start), timelineEnd: dateStr(r.timeline_end), status: r.status,
    approvedBy: r.approved_by, revisionNotes: r.revision_notes, revisionCount: 0,
    createdBy: r.created_by, createdAt: r.created_at,
  };
}

/** The full projection for a Strategy read — shared by loadStrategy and listStrategies. */
function strategyCols(sql: Queryable) {
  return sql`sp.id, sp.service_id, sp.objective, sp.target_kpi, sp.divisions_involved,
    sp.planned_brief_outline, sp.timeline_start, sp.timeline_end, sp.status,
    coalesce(sp.approved_by,'') as approved_by, coalesce(sp.revision_notes,'') as revision_notes,
    sp.created_by, sp.created_at,
    sp.target_gmv, sp.target_roas, sp.target_ctr, sp.target_cvr, sp.client_target_gmv,
    sp.gmv_adjustment_status, sp.gmv_adjustment_reason, sp.gmv_adjustment_approved_by, sp.division_tasks`;
}

interface LockedStrategy {
  status: string;
  ownerAm: string | null;
  serviceId: string;
  clientTargetGmv: string | null;
  gmvAdjustmentStatus: string;
}

/** lockStrategy takes the row lock and returns the fields the write gates need. */
async function lockStrategy(tx: Queryable, strategyId: string): Promise<LockedStrategy> {
  const rows = await tx<
    {
      status: string; service_id: string; assigned_am_id: string | null;
      client_target_gmv: string | null; gmv_adjustment_status: string;
    }[]
  >`
    select sp.status, sp.service_id, c.assigned_am_id, sp.client_target_gmv, sp.gmv_adjustment_status
      from strategy_plans sp
      join services sv on sv.id = sp.service_id
      join clients c on c.id = sv.client_id
     where sp.id = ${strategyId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_STRATEGY_NOT_FOUND);
  }
  return {
    status: rows[0].status, ownerAm: rows[0].assigned_am_id, serviceId: rows[0].service_id,
    clientTargetGmv: numOrNull(rows[0].client_target_gmv), gmvAdjustmentStatus: rows[0].gmv_adjustment_status,
  };
}

/** loadStrategy reads one Strategy (no lock) plus its owning AM, for the read path. */
async function loadStrategy(sql: Queryable, strategyId: string): Promise<{ strategy: Strategy; ownerAm: string | null }> {
  const rows = await sql<(StrategyRow & { assigned_am_id: string | null })[]>`
    select ${strategyCols(sql)}, c.assigned_am_id
      from strategy_plans sp
      join services sv on sv.id = sp.service_id
      join clients c on c.id = sv.client_id
     where sp.id = ${strategyId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_STRATEGY_NOT_FOUND);
  }
  return { strategy: rowToStrategy(rows[0]), ownerAm: rows[0].assigned_am_id };
}

/**
 * deriveRevisionCount counts revision-request transitions in the immutable audit
 * log (§4 Rule 4 — revision count is derived, never a stored tally). The engine
 * writes the action `transition:<from>-><to>` (SQL sm_transition), so we count
 * the [Strategy Submitted for Approval] → [Strategy Drafting] edge.
 */
async function deriveRevisionCount(sql: Queryable, strategyId: string): Promise<number> {
  const action = `transition:${STRATEGY_STATUS_SUBMITTED}->${STRATEGY_STATUS_DRAFTING}`;
  const rows = await sql<{ n: string }[]>`
    select count(*) as n from audit_log
     where entity_type = 'strategy_plan' and entity_id = ${strategyId} and action = ${action}`;
  return Number(rows[0].n);
}

/**
 * transitionError maps a rejected engine transition to the account error taxonomy:
 * a role gate → ForbiddenError (403), any other rejection (blocked edge / not
 * found) → ConflictError (409). Both carry the engine's verbatim BI message.
 */
function transitionError(res: statemachine.TransitionResult & { ok: false }): Error {
  if (res.code === 'role_denied') {
    return new ForbiddenError(res.message);
  }
  return new ConflictError(res.message);
}

// ===========================================================================
// Cluster 3 — Service → Brief breakdown (§5) and dispatch (§6).
// Ported from archive/backend-go/internal/module6_account/brief.go.
// ===========================================================================

/** Brief lifecycle + Service target states (STATE_MACHINES §6/§7). */
export const BRIEF_STATUS_TODO = '[To Do]';
/** Off-machine marker for a Live Stream Brief (§6 Rule 2) — tracked in M10, not the Kanban. */
export const BRIEF_STATUS_VENDOR_DISPATCHED = '[Dispatched to Vendor]';
export const BRIEF_STATUS_SUBMITTED = '[Submitted]';
export const BRIEF_STATUS_IN_REVIEW = '[In Review]';
export const BRIEF_STATUS_APPROVED = '[Approved]';
export const BRIEF_STATUS_REVISION_REQ = '[Revision Requested]';

const SERVICE_STATUS_BRIEFED = '[Briefed]';
const SERVICE_STATUS_IN_EXECUTION = '[In Execution]';

/**
 * isServiceBriefable — a Brief may only be born on the live path (§5). Terminal
 * Services ([Done] / [Voided]) reject. One definition shared by `createBrief` and
 * M6B one-click inheritance so both agree on which Services can still be briefed.
 */
export function isServiceBriefable(status: string): boolean {
  return (
    status === SERVICE_STATUS_AWAITING_ONBOARDING ||
    status === SERVICE_STATUS_STRATEGY_APPROVED ||
    status === SERVICE_STATUS_BRIEFED ||
    status === SERVICE_STATUS_IN_EXECUTION
  );
}

/** The outsourced-vendor division (§6 Rule 2). */
export const DIVISION_LIVE_STREAM = 'Live Stream';
/** §7 Rule 4 / M6-OA-3: a Brief crossing 3 revisions is surfaced for SPV visibility. */
const BRIEF_REVISION_FLAG_THRESHOLD = 3;

const MACHINE_BRIEF_TASK = 'brief_task';

export const ALLOWED_PRIORITIES = new Set(['Low', 'Medium', 'High']);

// --- Verbatim BI messages (M6 §5/§6/§7). Each mirrors a Go sentinel 1:1. ---

export const MSG_BRIEF_NOT_FOUND = '[brief tidak ditemukan]';
export const MSG_BRIEF_FORBIDDEN = '[anda tidak memiliki akses ke brief ini]';
export const MSG_BRIEF_CREATE_FORBIDDEN =
  '[hanya Account Manager pemilik klien yang dapat membuat Brief untuk layanan ini]';
export const MSG_SERVICE_NOT_BRIEFABLE = '[brief tidak dapat dibuat untuk layanan pada status ini]';
export const MSG_INVALID_DIVISION = '[divisi tujuan tidak valid]';
export const MSG_INVALID_PRIORITY = '[prioritas tidak valid]';
export const MSG_BRIEF_STRATEGY_MISMATCH =
  '[Strategy ID brief harus menunjuk Strategy & Plan yang disetujui untuk layanan ini]';
export const MSG_BRIEF_STRATEGY_NOT_ALLOWED = '[layanan Direct tidak boleh memiliki Strategy ID pada brief]';
/** A-req-1 — cermin `ck_briefs_jendela_urut`; DB adalah dindingnya, ini pesannya. */
export const MSG_BRIEF_JENDELA_TIDAK_URUT =
  '[tanggal mulai brief harus sebelum atau sama dengan tanggal akhir]';
/** A-req-1 — cermin `ck_briefs_budget_non_negatif`. */
export const MSG_BRIEF_BUDGET_NEGATIF = '[budget brief tidak boleh negatif]';
/** A-req-2 — Brief Creative sumber (K-3) tidak ada. */
export const MSG_BRIEF_SUMBER_TIDAK_ADA = '[brief creative sumber tidak ditemukan]';
/**
 * A-req-2 — Brief sumber milik klien lain. BUKAN penolakan kosmetik: sejak B-5
 * `assets_select` punya lengan `jwt_division() = 'Ads'` yang **buta klien**, jadi
 * satu-satunya yang mempersempit picker aset adalah kolom ini. Membiarkannya
 * menunjuk Brief klien lain berarti membuka aset klien itu di picker.
 */
export const MSG_BRIEF_SUMBER_KLIEN_LAIN = '[brief creative sumber harus milik klien yang sama]';
/** A-req-2 — hanya Brief divisi Creative yang punya aset untuk disaring. */
export const MSG_BRIEF_SUMBER_BUKAN_CREATIVE = '[brief sumber harus brief divisi Creative]';
export const MSG_QUEUE_FORBIDDEN = '[anda tidak memiliki akses ke antrean brief divisi ini]';
export const MSG_BRIEF_REVIEW_FORBIDDEN =
  '[hanya Account Manager pemilik klien yang dapat mereview Brief layanan ini]';
/** M7 §2 — guards the explicit AM approve edge; see `validateAllAssetsApproved`. */
export const MSG_BRIEF_ASSETS_NOT_APPROVED =
  '[brief belum dapat disetujui, semua aset kreatif harus berstatus Approved terlebih dahulu]';

// --- Types ---

/**
 * The M6 §9.4 Brief fields (mandatory: title, division, deliverableType,
 * quantityTarget, dueDate, priority).
 *
 * ⚠️ `assignedPic` is no longer accepted from this input (K-1, 2026-09-07) —
 * `validateBrief` rejects a non-empty value with `MSG_PIC_BUKAN_WEWENANG_AM`.
 * The field is kept because `insertBrief` is shared with the M6B inheritance
 * path and the column itself is still written, later, by `task.assignPic` (lead
 * of the target division). Removing it here would only move the same
 * always-empty value into a positional argument.
 */
export interface BriefInput {
  title: string;
  strategyId?: string;
  assignedDivision: string;
  assignedPic?: string;
  deliverableType: string;
  quantityTarget: number;
  dueDate: string; // YYYY-MM-DD
  priority: string;
  recurring?: boolean;
  recurringFrequency?: string;
  recurringCount?: number;
  recurringEndDate?: string; // YYYY-MM-DD
  instructions?: string;
  referenceAttachments?: string;
  isAddendum?: boolean;
  /**
   * A-req-1 (KOL #1) — jendela campaign sebagai KOLOM, bukan teks yang nyangkut
   * di `instructions` (di situ ia tidak bisa diurutkan, dibandingkan, atau jadi
   * sumber pengingat). Kolomnya sudah ada sejak F-4 (`20260922100200`), jadi ini
   * murni membuka jalur TS-nya — nol migrasi.
   *
   * `''`/undefined = tidak diisi. `brief-inherit.planRowToBriefInput` (M6B)
   * sudah siap memproyeksikannya dari `plan.tanggal_mulai`/`tanggal_akhir`.
   */
  tanggalMulai?: string;
  tanggalAkhir?: string;
  /** A-req-1 — budget Brief, string desimal rupiah. Diturunkan `plan_row.budget`. */
  budget?: string | null;
  /**
   * A-req-2 (ketokan K-3) — Brief Creative yang jadi SUMBER aset Brief Ads ini.
   * Sisi BACA-nya sudah lengkap (`ads.ts` + `wire.ts` + AssetPicker, Jalur B);
   * ini sisi tulisnya. Begitu kolomnya terisi, filter picker aset hidup tanpa
   * satu baris pun berubah di jalur baca.
   */
  sourceCreativeBriefId?: string | null;
  /**
   * LSEB-28 — "Jenis Kebutuhan Creative" (`script` | `content_idea`). WAJIB
   * di form Buat Brief bila Divisi Tujuan = Creative; ditolak untuk divisi
   * lain. Jalur pewarisan Plan (M6B) tidak mengisinya ⇒ NULL = perilaku lama.
   */
  creativeNeedType?: string | null;
}

/** LSEB-28 — nilai sah "Jenis Kebutuhan Creative". */
export const CREATIVE_NEED_TYPES = ['script', 'content_idea'] as const;
export type CreativeNeedType = (typeof CREATIVE_NEED_TYPES)[number];
export const CREATIVE_NEED_LABEL: Record<CreativeNeedType, string> = { script: 'Script', content_idea: 'Content Idea' };
export const MSG_JENIS_KEBUTUHAN_CREATIVE_TIDAK_VALID = '[Jenis Kebutuhan Creative tidak valid, pilih Script atau Content Idea]';
export const MSG_JENIS_KEBUTUHAN_CREATIVE_BUKAN_CREATIVE = '[Jenis Kebutuhan Creative hanya untuk Brief divisi Creative]';

export function isCreativeNeedType(v: string): v is CreativeNeedType {
  return (CREATIVE_NEED_TYPES as readonly string[]).includes(v);
}

/** A Brief record (BRF-). */
export interface Brief {
  id: string;
  serviceId: string;
  strategyId: string;
  assignedDivision: string;
  assignedPic: string;
  deliverableType: string;
  quantityTarget: number;
  dueDate: string;
  priority: string;
  recurring: boolean;
  recurringFrequency: string;
  recurringCount: number;
  recurringEndDate: string;
  instructions: string;
  referenceAttachments: string;
  title: string;
  status: string;
  revisionCount: number;
  /** Derived §7 Rule 4 / M6-OA-3 flag (revisionCount >= 3), set where the count is derived. */
  revisionFlagged: boolean;
  createdBy: string;
  createdAt: Date;
  /** M16 — pipeline resolved at birth (stage.resolvePipeline). Null = divisi tanpa pipeline (Rule 12). */
  stagePipelineCode: string | null;
  /** M16 — tahap aktif mesin tahapan. Ditulis HANYA lewat sm_transition (stage.ts) setelah pengisian awal ini. */
  productionStage: string | null;
  /**
   * Klien di balik Brief ini (Creative #3). Lewat `private.brief_client_id`,
   * BUKAN `join services` — lihat briefCols. '' kalau Service/klien tak ada.
   */
  clientId: string;
  /** Nama toko klien (`clients.toko`). '' kalau klien tak ada. */
  clientNama: string;
  /**
   * A-req-1 — jendela campaign. `''` kalau tidak diisi (bukan kunci yang
   * hilang: kunci HILANG lebih berbahaya daripada null, O43).
   */
  tanggalMulai: string;
  tanggalAkhir: string;
  /** A-req-1 — budget, string desimal rupiah; `null` kalau tidak diisi. */
  budget: string | null;
  /** A-req-2 — Brief Creative sumber (K-3); `null` kalau tidak ditunjuk. */
  sourceCreativeBriefId: string | null;
  /** LSEB-28 — Jenis Kebutuhan Creative; `null` = Brief lama / divisi lain. */
  creativeNeedType: CreativeNeedType | null;
  /**
   * A-req-3 — jumlah unit kerja anak (Asset / Campaign / Booking / Sesi Live),
   * pada SETIAP baca Brief termasuk baris antrean divisi. Dihitung lewat
   * `private.brief_jumlah_anak`, BUKAN `count(*)` langsung: `briefCols` dibaca
   * di bawah RLS, dan subquery yang dipersempit policy pembacanya mengembalikan
   * angka yang SALAH tanpa galat apa pun (seorang staff Creative akan melihat 1
   * untuk Brief berisi 12 Asset).
   *
   * `0` untuk divisi tanpa tabel anak (mis. Store Operation) — bukan null, biar
   * pemanggil tidak perlu menebak antara "belum dipecah" dan "tidak punya".
   */
  jumlahAnak: number;
  /**
   * Nama PIC yang dipegangi Brief ini. '' kalau `assigned_pic` NULL; kalau
   * terisi tapi karyawannya hilang, `private.employee_display_name` jatuh ke
   * employee_id-nya — sebuah id masih lebih berguna daripada kolom kosong.
   */
  assignedPicNama: string;
  /**
   * BRIEF-KEMBALI-SIKLUS (2026-09-30) — status intake turunan lewat
   * `private.brief_intake_state`: `menunggu` (belum/akan dinilai ulang divisi),
   * `diterima`, atau `dikembalikan` (= HOLD, menunggu revisi AM). Nol kolom
   * tersimpan; `status` mesin `brief_task` tidak disentuh.
   */
  intakeState: BriefIntakeState;
  /**
   * Link hasil pengerjaan (keputusan 2026-12-16-link-hasil-brief-task) —
   * ditulis engine M12 saat [In Progress]→[Submitted]. `null` = belum ada.
   * Hanya dibaca permukaan internal; portal klien tidak memilih kolom ini.
   */
  outputLink: string | null;
}

/** Status intake turunan sebuah Brief (lihat `Brief.intakeState`). */
export type BriefIntakeState = 'menunggu' | 'diterima' | 'dikembalikan';

// --- Input validation ---

/**
 * budgetOrNull menormalkan budget ke bentuk desimal yang `numeric(18,2)` terima,
 * atau `null`. Lewat `money` supaya '5000000' dan '5000000.00' menghasilkan
 * baris yang identik — dua bentuk dari satu angka adalah cara paling mudah
 * membuat laporan yang membandingkannya jadi salah.
 */
function budgetOrNull(v: string | null | undefined): string | null {
  const t = (v ?? '').toString().trim();
  return t === '' ? null : money.decimal(money.parse(t));
}

/**
 * guardSourceCreativeBrief menjaga penunjuk K-3: Brief sumber harus ADA, milik
 * KLIEN YANG SAMA, dan divisi Creative.
 *
 * Gerbang klien bukan kosmetik. Sejak B-5, `assets_select` punya lengan
 * `jwt_division() = 'Ads'` yang **buta klien** — divisi Ads melihat SELURUH
 * aset. Jadi satu-satunya yang mempersempit picker aset adalah kolom ini, dan
 * membiarkannya menunjuk Brief klien lain berarti membuka aset klien itu di
 * picker seorang Ads. Dibaca lewat `private.brief_client_id` dan bukan
 * `join services` — jalur ini juga dipanggil dari konteks divisi eksekusi, dan
 * join itu MEMBUANG barisnya (perangkap O52), bukan mengosongkan kolomnya.
 */
async function guardSourceCreativeBrief(
  tx: Queryable,
  serviceId: string,
  sourceBriefId: string,
): Promise<void> {
  const rows = await tx<{ assigned_division: string; client_id: string | null }[]>`
    select b.assigned_division, private.brief_client_id(b.id) as client_id
      from briefs b where b.id = ${sourceBriefId}`;
  if (rows.length === 0) {
    throw new ValidationError(MSG_BRIEF_SUMBER_TIDAK_ADA);
  }
  if (rows[0].assigned_division !== 'Creative') {
    throw new ValidationError(MSG_BRIEF_SUMBER_BUKAN_CREATIVE);
  }
  const target = await tx<{ client_id: string | null }[]>`
    select private.service_client_id(${serviceId}) as client_id`;
  const sumberKlien = rows[0].client_id;
  const targetKlien = target[0]?.client_id ?? null;
  if (sumberKlien === null || targetKlien === null || sumberKlien !== targetKlien) {
    throw new ValidationError(MSG_BRIEF_SUMBER_KLIEN_LAIN);
  }
}

/** validateBrief checks the §9.4 mandatory fields BEFORE any id is minted. */
function validateBrief(input: BriefInput): void {
  const title = (input.title ?? '').trim();
  const deliverable = (input.deliverableType ?? '').trim();
  const due = (input.dueDate ?? '').trim();
  const division = (input.assignedDivision ?? '').trim();
  const priority = (input.priority ?? '').trim();
  if (title === '' || deliverable === '' || due === '' || (input.quantityTarget ?? 0) <= 0 || division === '') {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  if (!BRIEF_ASSIGNABLE_DIVISIONS.includes(division as (typeof BRIEF_ASSIGNABLE_DIVISIONS)[number])) {
    throw new ValidationError(MSG_INVALID_DIVISION);
  }
  if (priority === '') {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  if (!ALLOWED_PRIORITIES.has(priority)) {
    throw new ValidationError(MSG_INVALID_PRIORITY);
  }
  if (!RE_DATE.test(due) || Number.isNaN(Date.parse(`${due}T00:00:00Z`))) {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  // K-1 — `assignedPic` TIDAK BOLEH datang dari jalur ini lagi. Sebelum ini
  // `validateBrief` tidak memeriksanya sama sekali, jadi menghapus picker-nya di
  // UI saja akan menyisakan pintu yang terbuka lebar: `POST /services/{id}/briefs`
  // dengan `assigned_pic` masih akan diterima dan disimpan, dan K-1 akan berlaku
  // hanya bagi orang yang memakai form. Ditolak, bukan diabaikan diam-diam —
  // sebuah field yang dikirim lalu dibuang tanpa kabar adalah cara paling pasti
  // membuat pemanggil percaya PIC-nya sudah tersimpan.
  //
  // Kolomnya sendiri TETAP HIDUP: `task.assignPic` (lead/SPV divisi tujuan, gate
  // `canManageTask`) yang mengisinya, dan `ads.canFileWeeklyReport` ikut
  // membacanya. Yang ditutup di sini hanya pintu masuk sisi AM.
  if ((input.assignedPic ?? '').trim() !== '') {
    throw new ValidationError(MSG_PIC_BUKAN_WEWENANG_AM);
  }
  // A-req-1 — cermin `ck_briefs_jendela_urut` + `ck_briefs_budget_non_negatif`.
  // DB tetap dindingnya; ini yang mengubah pelanggarannya jadi pesan BI alih-alih
  // galat constraint mentah (kelas cacat sendiri, CLAUDE.md #5). Keduanya
  // OPSIONAL: satu tanggal saja sah, dan CHECK-nya juga mengizinkannya.
  const mulai = (input.tanggalMulai ?? '').trim();
  const akhir = (input.tanggalAkhir ?? '').trim();
  for (const d of [mulai, akhir]) {
    if (d !== '' && (!RE_DATE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`)))) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
  }
  if (mulai !== '' && akhir !== '' && mulai > akhir) {
    throw new ValidationError(MSG_BRIEF_JENDELA_TIDAK_URUT);
  }
  const budget = (input.budget ?? '').toString().trim();
  if (budget !== '') {
    // Dibandingkan lewat `money.parse` (sen-eksak) dan bukan Number, supaya
    // aturannya sama dengan setiap perbandingan rupiah lain di repo ini.
    if (Number.isNaN(Number(budget))) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (money.parse(budget) < 0n) {
      throw new ValidationError(MSG_BRIEF_BUDGET_NEGATIF);
    }
  }
  // Recurring toggle: when on, its sub-fields become mandatory (§9.4).
  if (input.recurring) {
    const freq = (input.recurringFrequency ?? '').trim();
    const end = (input.recurringEndDate ?? '').trim();
    if (freq === '' || (input.recurringCount ?? 0) <= 0 || end === '') {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (!RE_DATE.test(end) || Number.isNaN(Date.parse(`${end}T00:00:00Z`))) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
  }
}

/**
 * validateCreativeNeedType — LSEB-28: form Buat Brief (jalur manual
 * `createBrief`) WAJIB memilih Jenis Kebutuhan Creative bila Divisi Tujuan =
 * Creative, dan menolaknya untuk divisi lain (ditolak, bukan dibuang diam-diam —
 * pola K-1 `assignedPic`). Dipanggil HANYA dari `createBrief`: jalur pewarisan
 * Plan (M6B) tidak punya field ini dan Brief-nya lahir NULL (= perilaku lama).
 */
export function validateCreativeNeedType(input: BriefInput): void {
  const v = (input.creativeNeedType ?? '').trim();
  if ((input.assignedDivision ?? '').trim() !== 'Creative') {
    if (v !== '') throw new ValidationError(MSG_JENIS_KEBUTUHAN_CREATIVE_BUKAN_CREATIVE);
    return;
  }
  if (v === '') throw new ValidationError(bi.INCOMPLETE_DATA);
  if (!isCreativeNeedType(v)) throw new ValidationError(MSG_JENIS_KEBUTUHAN_CREATIVE_TIDAK_VALID);
}

function needTypeOrNull(v: string | null | undefined): CreativeNeedType | null {
  const t = (v ?? '').trim();
  return isCreativeNeedType(t) ? t : null;
}

/** orNull stores an empty/absent optional string as SQL NULL. */
function orNull(s: string | null | undefined): string | null {
  return s && s.trim() !== '' ? s.trim() : null;
}

/**
 * insertBrief is the single place a Brief ROW is born (§5 / M6-OA). Both the
 * manual STR- path (`createBrief`) and the M6B one-click inheritance
 * (`brief-inherit.ts::inheritBriefsFromPlan`) mint the BRF- id, insert the row,
 * and append the immutable `create` audit here — so a Brief can never be born two
 * subtly different ways (the O43 "second version of the same rule" class). The
 * caller has already run its own gate (STR- strategy gate, or the Plan-active
 * gate) and resolved `serviceId` / `strategyId` / `planRowId`; this helper does
 * NOT gate and assumes `input` is already validated (see `validateBrief`).
 *
 * `strategyId` (STR-, `strategy_plans`) and `planRowId` (M6B, `plan_row`) are the
 * two mutually-exclusive origins of a Brief: a manual Brief carries a strategy_id
 * or NULL, an inherited Brief carries a plan_row_id. See the migration
 * 20260818000000 for why they are separate columns.
 */
export async function insertBrief(
  tx: Queryable,
  actor: Actor,
  args: { serviceId: string; strategyId: string | null; planRowId: number | null; input: BriefInput; now: Date },
): Promise<Brief> {
  const ex = executors(tx);
  const { serviceId, strategyId, planRowId, input, now } = args;
  const id = await ex.ident.identNext('BRF', now);
  const birth = input.assignedDivision === DIVISION_LIVE_STREAM ? BRIEF_STATUS_VENDOR_DISPATCHED : BRIEF_STATUS_TODO;
  const recurring = input.recurring === true;
  const recCount = recurring && (input.recurringCount ?? 0) > 0 ? input.recurringCount! : null;

  // M16 (LT-20/§2 Rule 1/Rule 12) — resolve the ONE stage pipeline for this
  // (division, deliverable_type), purely from data (stage.resolvePipeline).
  // Divisi tanpa pipeline (mis. Store Operation) atau divisi tak terdaftar
  // menghasilkan keduanya NULL — Brief tetap lahir normal (Rule 12), tidak ada
  // gate di sini. `production_stage` diisi literal (initial_state pipeline)
  // di baris INI SAJA — bukan lewat sm_transition (baris pertama sebuah mesin
  // tidak "ditransisikan ke", pola yang sama dengan `status` di atas).
  const pipeline = await stage.resolvePipeline(tx, input.assignedDivision, input.deliverableType);

  await tx`
    insert into briefs
      (id, service_id, strategy_id, plan_row_id, assigned_division, assigned_pic, deliverable_type,
       quantity_target, due_date, priority, recurring, recurring_frequency, recurring_count,
       recurring_end_date, instructions, reference_attachments, title, status, created_by,
       stage_pipeline_code, production_stage,
       tanggal_mulai, tanggal_akhir, budget, source_creative_brief_id, creative_need_type)
    values (${id}, ${serviceId}, ${strategyId}, ${planRowId}, ${input.assignedDivision}, ${orNull(input.assignedPic)},
      ${input.deliverableType}, ${input.quantityTarget}, ${input.dueDate.trim()}, ${input.priority}, ${recurring},
      ${orNull(input.recurringFrequency)}, ${recCount}, ${orNull(input.recurringEndDate)},
      ${orNull(input.instructions)}, ${orNull(input.referenceAttachments)}, ${input.title.trim()}, ${birth},
      ${actor.employeeId}, ${pipeline?.code ?? null}, ${pipeline?.initialState ?? null},
      ${orNull(input.tanggalMulai)}, ${orNull(input.tanggalAkhir)},
      ${budgetOrNull(input.budget)}, ${orNull(input.sourceCreativeBriefId)},
      ${input.assignedDivision === 'Creative' ? needTypeOrNull(input.creativeNeedType) : null})`;
  await ex.audit.insertAudit({
    entityType: 'brief', entityId: id, actorEmployeeId: actor.employeeId, action: 'create',
    beforeJson: null,
    afterJson: {
      status: birth, service_id: serviceId, assigned_division: input.assignedDivision,
      ...(input.assignedDivision === 'Creative' && needTypeOrNull(input.creativeNeedType) !== null
        ? { creative_need_type: needTypeOrNull(input.creativeNeedType) } : {}),
      ...(planRowId !== null ? { plan_row_id: planRowId } : {}),
    },
    createdBy: actor.employeeId,
  });
  // LSEB-52 — PIC awal dari penugasan Antrean Intake (Advertiser per layanan /
  // KOL per klien). Hanya bila pemanggil tidak membawa PIC; diisi lewat primitif
  // yang sama dengan klaim/Coordinator (diaudit pic_assigned, tidak menimpa).
  let picAwal = (input.assignedPic ?? '').trim();
  if (picAwal === '') {
    const def = await defaultBriefPic(tx, serviceId, input.assignedDivision);
    if (def !== null && (await isiPicBriefBilaKosong(tx, id, def, actor, 'default_antrean_intake'))) {
      picAwal = def;
    }
  }

  // M16 §5.4/LT-27 — closes the long-standing gap: dispatching a Brief to a
  // division never notified anyone; the division had to poll its own queue
  // (`listDivisionQueue`). Fires for BOTH birth paths (manual + one-click
  // inheritance) since both funnel through this single Brief-birth point.
  await notification.emit(ex.notify, {
    event: notification.EVENTS.BriefDispatched, entityType: 'brief', entityId: id,
    actor: actor.employeeId, division: input.assignedDivision,
  });

  // The three identity fields (Creative #3) are read back through the SAME
  // `private.*` doors `briefCols` uses, rather than assembled from `input` here.
  // A second derivation is a second answer waiting to drift: this path knows the
  // PIC's id but not their name, and knows the Service but not the client — and
  // a Brief born with `clientNama: ''` would render a blank column on exactly
  // the screen this was meant to fix.
  const ident = await briefIdentity(tx, id);

  return {
    id, serviceId, strategyId: strategyId ?? '', assignedDivision: input.assignedDivision,
    assignedPic: picAwal, deliverableType: input.deliverableType,
    quantityTarget: input.quantityTarget, dueDate: input.dueDate.trim(), priority: input.priority,
    recurring, recurringFrequency: (input.recurringFrequency ?? '').trim(), recurringCount: recCount ?? 0,
    recurringEndDate: (input.recurringEndDate ?? '').trim(), instructions: (input.instructions ?? '').trim(),
    referenceAttachments: (input.referenceAttachments ?? '').trim(), title: input.title.trim(), status: birth,
    revisionCount: 0, revisionFlagged: false, createdBy: actor.employeeId, createdAt: now,
    stagePipelineCode: pipeline?.code ?? null, productionStage: pipeline?.initialState ?? null,
    clientId: ident.clientId, clientNama: ident.clientNama, assignedPicNama: ident.assignedPicNama,
    tanggalMulai: (input.tanggalMulai ?? '').trim(),
    tanggalAkhir: (input.tanggalAkhir ?? '').trim(),
    budget: budgetOrNull(input.budget),
    sourceCreativeBriefId: orNull(input.sourceCreativeBriefId),
    creativeNeedType: input.assignedDivision === 'Creative' ? needTypeOrNull(input.creativeNeedType) : null,
    // Brief yang baru lahir belum punya anak — nol, bukan hasil query.
    jumlahAnak: 0,
    // Brief yang baru lahir belum dinilai divisi.
    intakeState: 'menunggu',
    // Belum pernah disubmit.
    outputLink: null,
  };
}

/**
 * briefIdentity reads the client + PIC identity of one Brief through the same
 * `private.*` doors `briefCols` projects, for the paths that build a `Brief`
 * without going through `rowToBrief` (Brief birth). Keeping the expressions in
 * one place is the point — see briefCols for why they are functions and not
 * joins (O52).
 */
async function briefIdentity(
  sql: Queryable,
  briefId: string,
): Promise<{ clientId: string; clientNama: string; assignedPicNama: string }> {
  const rows = await sql<{
    client_id: string | null; client_nama: string | null; assigned_pic_nama: string | null;
  }[]>`
    select private.brief_client_id(b.id) as client_id,
           private.brief_client_toko(b.id) as client_nama,
           case when b.assigned_pic is null then null
                else private.employee_display_name(b.assigned_pic) end as assigned_pic_nama
      from briefs b where b.id = ${briefId}`;
  const r = rows[0];
  return {
    clientId: r?.client_id ?? '',
    clientNama: r?.client_nama ?? '',
    assignedPicNama: r?.assigned_pic_nama ?? '',
  };
}

/**
 * advanceServiceToBriefed drives a Service [Awaiting Onboarding] / [Strategy
 * Approved] → [Briefed] when its first Brief is created (§5 Flow 2). Idempotent:
 * a Service already [Briefed] / [In Execution] (or terminal) is a no-op, so it is
 * safe to call once per inherited row that shares a Service. Shared by M6B
 * one-click inheritance (`brief-inherit.ts`); `createBrief` inlines the same edge
 * off its already-locked Service row.
 */
export async function advanceServiceToBriefed(tx: Queryable, actor: Actor, serviceId: string): Promise<void> {
  const rows = await tx<{ status: string }[]>`select status from services where id = ${serviceId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
  }
  const status = rows[0].status;
  if (status !== SERVICE_STATUS_AWAITING_ONBOARDING && status !== SERVICE_STATUS_STRATEGY_APPROVED) {
    return;
  }
  const ex = executors(tx);
  const res = await statemachine.transition(ex.sm, {
    machine: MACHINE_SERVICE, entityType: 'service', table: 'services',
    entityId: serviceId, to: SERVICE_STATUS_BRIEFED, actor,
  });
  if (!res.ok) {
    throw transitionError(res);
  }
}

/**
 * createBrief breaks a Service down into one Brief for a target division (§5).
 * Owning AM (or Director) only; the Strategy gate is enforced by guardBriefCreation.
 * The first Brief advances the Service to [Briefed] in the same transaction. A
 * Live Stream Brief is born off-machine ([Dispatched to Vendor], §6 Rule 2).
 */
export async function createBrief(sql: Sql, actor: Actor, serviceId: string, input: BriefInput): Promise<Brief> {
  validateBrief(input);
  validateCreativeNeedType(input);
  const now = new Date();

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<
      { status: string; requires_strategy_plan: boolean; requires_strategy_plan_override: boolean | null; assigned_am_id: string | null }[]
    >`
      select sv.status, sv.requires_strategy_plan, sv.requires_strategy_plan_override, c.assigned_am_id
        from services sv join clients c on c.id = sv.client_id
       where sv.id = ${serviceId} for update`;
    if (rows.length === 0) {
      throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
    }
    const svc = rows[0];
    if (!actor.role.director && svc.assigned_am_id !== actor.employeeId) {
      throw new ForbiddenError(MSG_BRIEF_CREATE_FORBIDDEN);
    }
    // Briefable only on the live path; terminal Services (Done / Voided) reject.
    if (!isServiceBriefable(svc.status)) {
      throw new ConflictError(MSG_SERVICE_NOT_BRIEFABLE);
    }
    // §5 Rule 5 gate: plan-gated + still [Awaiting Onboarding] is rejected.
    await guardBriefCreation(tx, serviceId);
    // A-req-2 (K-3) — di dalam transaksi yang sama, jadi Brief sumber yang tidak
    // sah membatalkan seluruh pembuatan Brief alih-alih mendarat sebagai baris
    // yang menunjuk ke tempat yang salah.
    const sumber = (input.sourceCreativeBriefId ?? '').trim();
    if (sumber !== '') {
      await guardSourceCreativeBrief(tx, serviceId, sumber);
    }

    const planGated = effectiveRequiresPlan(svc.requires_strategy_plan, svc.requires_strategy_plan_override);
    const strategyId = await resolveBriefStrategy(tx, serviceId, planGated, (input.strategyId ?? '').trim());

    // Brief-birth (id + insert + create-audit) lives in the shared `insertBrief`;
    // the manual STR- path carries a strategy_id and no plan_row link.
    const brief = await insertBrief(tx, actor, { serviceId, strategyId, planRowId: null, input, now });
    const id = brief.id;

    // §5 Flow 2: the FIRST Brief advances the Service to [Briefed].
    if (svc.status === SERVICE_STATUS_AWAITING_ONBOARDING || svc.status === SERVICE_STATUS_STRATEGY_APPROVED) {
      const res = await statemachine.transition(ex.sm, {
        machine: MACHINE_SERVICE, entityType: 'service', table: 'services',
        entityId: serviceId, to: SERVICE_STATUS_BRIEFED, actor,
      });
      if (!res.ok) {
        throw transitionError(res);
      }
    }
    // §5 Rule 2 / M6-OA-5: a Brief beyond the approved outline is logged as a Plan addendum.
    if (planGated && input.isAddendum && strategyId !== null) {
      await ex.audit.insertAudit({
        entityType: 'strategy_plan', entityId: strategyId, actorEmployeeId: actor.employeeId, action: 'plan_addendum',
        beforeJson: null, afterJson: { brief_id: id, title: input.title.trim() }, createdBy: actor.employeeId,
      });
    }

    return brief;
  });
}

/**
 * resolveBriefStrategy returns the strategy_id to store for a new Brief. Direct
 * Service → NULL (a supplied id is rejected); plan-gated Service on the legacy
 * STR- path → must equal the Service's approved Strategy id (§5 Rule 2).
 *
 * ## A-3 — the second door, found by the seam test
 *
 * The `rows.length === 0` branch below used to read "unreachable past the guard,
 * defensive", and while `guardBriefCreation` only knew the STR- path that was
 * true. Opening the gate to an `Aktif` STRG- made it reachable AND load-bearing:
 * a plan-gated Service whose approval lives on the STRG- path has no
 * `strategy_plans` row at all, and never will — so the "defensive" throw became
 * the whole defect one layer down from the gate. Two independent doors on one
 * lock, exactly as the STRG- module header predicted.
 *
 * What a STRG--path Brief stores is NULL, and that is not a shrug: `strategy_id`
 * FKs to `strategy_plans`, so there is no id to point at. The M6B one-click
 * inheritance path already settled this convention — `brief-inherit.ts` writes
 * `strategyId: null` and links through `plan_row_id` instead. A manually created
 * Brief on the STRG- path has no Plan row either, so it carries neither link;
 * its provenance is the audit row and its Service's contract.
 *
 * Consequently a caller who DOES supply a `strategyId` here is naming an STR-
 * that does not exist — a mismatch, not an ignorable extra.
 */
async function resolveBriefStrategy(
  tx: Queryable,
  serviceId: string,
  planGated: boolean,
  inStrategyId: string,
): Promise<string | null> {
  if (!planGated) {
    if (inStrategyId !== '') {
      throw new ValidationError(MSG_BRIEF_STRATEGY_NOT_ALLOWED);
    }
    return null;
  }
  const rows = await tx<{ id: string; status: string }[]>`
    select id, status from strategy_plans where service_id = ${serviceId}`;
  if (rows.length === 0) {
    // A-3: no STR- row. Either the approval lives on the STRG- path (fine — the
    // gate already checked it is `Aktif`), or there is no approval anywhere and
    // the original defensive throw still applies.
    const strg = await tx<{ ada: boolean }[]>`
      select exists (
        select 1 from services sv join strategi s on s.contract_id = payung_contract_of(sv.contract_id)
         where sv.id = ${serviceId} and s.status = 'Aktif'
      ) as ada`;
    if (!strg[0]?.ada) {
      throw new ConflictError(MSG_STRATEGY_REQUIRED);
    }
    if (inStrategyId !== '') {
      throw new ValidationError(MSG_BRIEF_STRATEGY_MISMATCH);
    }
    return null;
  }
  if (rows[0].status !== STRATEGY_STATUS_APPROVED || inStrategyId !== rows[0].id) {
    throw new ValidationError(MSG_BRIEF_STRATEGY_MISMATCH);
  }
  return rows[0].id;
}

/**
 * onBriefLeavesToDo advances the parent Service [Briefed] → [In Execution] when
 * one of its Briefs leaves [To Do] (§5 Flow 3). The M12 Task machine calls this
 * inside its own transaction after moving a Brief out of [To Do]; idempotent (a
 * Service already [In Execution] is a no-op) and defensively no-ops otherwise.
 */
export async function onBriefLeavesToDo(tx: Queryable, actor: Actor, serviceId: string): Promise<void> {
  const rows = await tx<{ status: string }[]>`select status from services where id = ${serviceId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
  }
  if (rows[0].status !== SERVICE_STATUS_BRIEFED) {
    return; // already [In Execution], or not yet briefed — nothing to do
  }
  const ex = executors(tx);
  const res = await statemachine.transition(ex.sm, {
    machine: MACHINE_SERVICE, entityType: 'service', table: 'services',
    entityId: serviceId, to: SERVICE_STATUS_IN_EXECUTION, actor,
  });
  if (!res.ok) {
    throw transitionError(res);
  }
}

// --- Brief revisi (BRIEF-KEMBALI-SIKLUS, 2026-09-30) ---

/**
 * Field isi Brief yang boleh direvisi AM saat Brief dikembalikan divisi.
 * `undefined` = tidak diubah. Divisi, deliverable, service, dan recurring
 * SENGAJA tidak ada: divisi/deliverable menentukan pipeline tahapan yang sudah
 * lahir (`stage.resolvePipeline`), dan mengubahnya berarti Brief yang lain.
 */
export interface BriefRevisi {
  title?: string;
  instructions?: string;
  referenceAttachments?: string;
  dueDate?: string;
  quantityTarget?: number;
  priority?: string;
  tanggalMulai?: string;
  tanggalAkhir?: string;
  budget?: string | null;
}

export type BriefRevisiDiff = Record<string, { before: unknown; after: unknown }>;

/**
 * applyBriefRevisi menerapkan revisi isi Brief di transaksi pemanggil dan
 * mengembalikan HANYA field yang benar-benar berubah (before/after, kunci
 * snake_case kolomnya). Tidak menggerbang dan tidak menulis audit — pemanggilnya
 * (`brief-intake.kirimUlangBrief`) memegang gerbang AM dan menulis satu baris
 * audit untuk seluruh kiriman. Validasi = aturan `validateBrief` atas nilai
 * HASIL gabungan, supaya Brief yang direvisi tidak pernah lebih longgar dari
 * Brief yang lahir.
 */
export async function applyBriefRevisi(tx: Queryable, briefId: string, patch: BriefRevisi): Promise<BriefRevisiDiff> {
  const rows = await tx<{
    title: string; instructions: string | null; reference_attachments: string | null; due_date: string | Date;
    quantity_target: number; priority: string; tanggal_mulai: string | Date | null; tanggal_akhir: string | Date | null;
    budget: string | null;
  }[]>`
    select title, instructions, reference_attachments, due_date, quantity_target, priority,
           tanggal_mulai, tanggal_akhir, budget
      from briefs where id = ${briefId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  const cur = rows[0];
  const before: Record<string, string | number | null> = {
    title: cur.title,
    instructions: cur.instructions ?? '',
    reference_attachments: cur.reference_attachments ?? '',
    due_date: dateStr(cur.due_date),
    quantity_target: Number(cur.quantity_target),
    priority: cur.priority,
    tanggal_mulai: cur.tanggal_mulai === null ? '' : dateStr(cur.tanggal_mulai),
    tanggal_akhir: cur.tanggal_akhir === null ? '' : dateStr(cur.tanggal_akhir),
    budget: cur.budget === null ? null : money.decimal(money.parse(cur.budget)),
  };
  const next = { ...before };
  if (patch.title !== undefined) next.title = patch.title.trim();
  if (patch.instructions !== undefined) next.instructions = patch.instructions.trim();
  if (patch.referenceAttachments !== undefined) next.reference_attachments = patch.referenceAttachments.trim();
  if (patch.dueDate !== undefined) next.due_date = patch.dueDate.trim();
  if (patch.quantityTarget !== undefined) next.quantity_target = Number(patch.quantityTarget);
  if (patch.priority !== undefined) next.priority = patch.priority.trim();
  if (patch.tanggalMulai !== undefined) next.tanggal_mulai = patch.tanggalMulai.trim();
  if (patch.tanggalAkhir !== undefined) next.tanggal_akhir = patch.tanggalAkhir.trim();
  if (patch.budget !== undefined) {
    const t = (patch.budget ?? '').toString().trim();
    if (t !== '' && Number.isNaN(Number(t))) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    next.budget = budgetOrNull(t);
  }

  // Validasi atas nilai gabungan — cermin validateBrief.
  const title = String(next.title);
  const due = String(next.due_date);
  const qty = Number(next.quantity_target);
  const priority = String(next.priority);
  if (title === '' || due === '' || !Number.isInteger(qty) || qty <= 0 || priority === '') {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  if (!ALLOWED_PRIORITIES.has(priority)) {
    throw new ValidationError(MSG_INVALID_PRIORITY);
  }
  const mulai = String(next.tanggal_mulai);
  const akhir = String(next.tanggal_akhir);
  for (const d of [due, mulai, akhir]) {
    if (d !== '' && (!RE_DATE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`)))) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
  }
  if (mulai !== '' && akhir !== '' && mulai > akhir) {
    throw new ValidationError(MSG_BRIEF_JENDELA_TIDAK_URUT);
  }
  if (next.budget !== null && money.parse(String(next.budget)) < 0n) {
    throw new ValidationError(MSG_BRIEF_BUDGET_NEGATIF);
  }

  const diff: BriefRevisiDiff = {};
  for (const k of Object.keys(before)) {
    if (before[k] !== next[k]) {
      diff[k] = { before: before[k], after: next[k] };
    }
  }
  if (Object.keys(diff).length === 0) {
    return diff;
  }
  await tx`
    update briefs set
      title = ${title},
      instructions = ${orNull(String(next.instructions))},
      reference_attachments = ${orNull(String(next.reference_attachments))},
      due_date = ${due},
      quantity_target = ${qty},
      priority = ${priority},
      tanggal_mulai = ${mulai === '' ? null : mulai},
      tanggal_akhir = ${akhir === '' ? null : akhir},
      budget = ${next.budget}
     where id = ${briefId}`;
  return diff;
}

// --- Brief reads ---

/**
 * getBrief returns one Brief with its derived revision count + flag, if the actor
 * may see it (§6/§9.1): OD/Director everywhere; Account lead (division-wide); the
 * owning AM; and staff/lead of the Brief's target division.
 */
export async function getBrief(sql: Queryable, actor0: Actor, briefId: string): Promise<Brief> {
  const actor = await withLeadTeam(sql, actor0);
  const { brief, ownerAm } = await loadBrief(sql, briefId);
  if (!canSeeBrief(actor, ownerAm, brief.assignedDivision)) {
    throw new ForbiddenError(MSG_BRIEF_FORBIDDEN);
  }
  brief.revisionCount = await deriveBriefRevisionCount(sql, briefId);
  brief.revisionFlagged = brief.revisionCount >= BRIEF_REVISION_FLAG_THRESHOLD;
  return brief;
}

/** canSeeBrief is the shared §6/§9.1 read predicate. */
export function canSeeBrief(actor: Actor, ownerAm: string | null, division: string): boolean {
  if (permission.canReadAll(actor)) {
    return true; // OD / Director
  }
  if (permission.canReadDivision(actor, ACCOUNT_DIVISION)) {
    return true; // Account lead (division-wide)
  }
  if (actor.employeeId === ownerAm) {
    return true; // owning AM
  }
  if (permission.isTeamLeadOf(actor, ownerAm)) {
    return true; // Lead (tim, 2026-12-15): klien AM anggota tim
  }
  return (
    permission.inDivision(actor, division) &&
    (permission.hasDivisionLevel(actor))
  );
}

/**
 * listDivisionQueue returns the Brief queue for a target division (§6 Rule 1),
 * oldest first. Readable by staff/lead of that division, Account lead (monitor
 * dispatch, decision Nerissa 2026-07-12), and OD/Director.
 */
export async function listDivisionQueue(sql: Queryable, actor: Actor, division: string): Promise<Brief[]> {
  if (!BRIEF_ASSIGNABLE_DIVISIONS.includes(division as (typeof BRIEF_ASSIGNABLE_DIVISIONS)[number])) {
    throw new ValidationError(MSG_INVALID_DIVISION);
  }
  const allowed =
    permission.canReadAll(actor) ||
    permission.isSpv(actor, ACCOUNT_DIVISION) ||
    // Lead (tim, 2026-12-15): antrean divisi mana pun; RLS (briefs_lead_tim)
    // menyempitkan baris ke brief milik dirinya + anggota timnya.
    permission.isTeamLead(actor) ||
    (permission.inDivision(actor, division) &&
      (permission.hasDivisionLevel(actor)));
  if (!allowed) {
    throw new ForbiddenError(MSG_QUEUE_FORBIDDEN);
  }
  const rows = await sql<BriefRow[]>`
    select ${briefCols(sql)} from briefs b where b.assigned_division = ${division} order by b.id asc`;
  return rows.map(rowToBrief);
}

/**
 * listServiceBriefs returns all Briefs of a Service (§5 fan-out), readable by the
 * owning AM, Account lead, and OD/Director. Division staff use listDivisionQueue.
 */
export async function listServiceBriefs(sql: Queryable, actor: Actor, serviceId: string): Promise<Brief[]> {
  const owner = await sql<{ assigned_am_id: string | null }[]>`
    select c.assigned_am_id from services sv join clients c on c.id = sv.client_id where sv.id = ${serviceId}`;
  if (owner.length === 0) {
    throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
  }
  if (!(permission.canReadDivision(actor, ACCOUNT_DIVISION) || owner[0].assigned_am_id === actor.employeeId)) {
    throw new ForbiddenError(MSG_BRIEF_FORBIDDEN);
  }
  const rows = await sql<BriefRow[]>`
    select ${briefCols(sql)} from briefs b where b.service_id = ${serviceId} order by b.id asc`;
  return rows.map(rowToBrief);
}

// ===========================================================================
// Cluster 4 part A — Revision routing / AM-side review edges (§7).
// Ported from archive/backend-go/internal/module6_account/brief_review.go.
// ===========================================================================

/**
 * reviewBrief pulls a [Submitted] Brief into [In Review] (§6 Rule 1). Owning AM
 * (or Director). A wrong-state or Live Stream Brief is rejected by the engine.
 */
export async function reviewBrief(sql: Sql, actor: Actor, briefId: string): Promise<statemachine.TransitionResult> {
  return driveReviewEdge(sql, actor, briefId, BRIEF_STATUS_IN_REVIEW);
}

/**
 * approveBrief approves a Brief under review ([In Review] → [Approved], §6 Flow
 * 3). Owning AM (or Director). Gated on both the M11 Blocking-Dependency check
 * and, for a Creative Brief, an explicit check that every child Asset is
 * itself already `[Approved]` (M7 §2) — see `validateAllAssetsApproved`.
 */
export async function approveBrief(sql: Sql, actor: Actor, briefId: string): Promise<statemachine.TransitionResult> {
  return driveReviewEdge(sql, actor, briefId, BRIEF_STATUS_APPROVED);
}

/**
 * validateAllAssetsApproved guards the explicit AM approve edge (M7 §2): a
 * Creative Brief may reach `[Approved]` only once every one of its Assets
 * already has. `task.recomputeBriefRollup` only ever drives a Brief to
 * `[Approved]` once `rollupTarget` already sees all Assets `[Approved]`, so
 * the automatic roll-up path never needs this — but the AM's explicit
 * "Setujui" click on this page calls the engine directly and, until this
 * guard, never consulted the Asset table at all.
 *
 * Scoped to Creative on purpose: Assets are only ever created for a Creative
 * Brief (`creative.lockAssetableBrief` rejects any other division), so every
 * other division's Brief legitimately has zero rows here and must not be
 * blocked. KOL Bookings already auto-roll their Brief to `[Approved]` the
 * same way (`kol.ts`'s own copy of this chain), and Store Operation SKU rows
 * have no per-row "Approved" concept at all — `task.ts`'s `skuRollupTarget`
 * deliberately stops its auto-roll at `[In Review]` and relies on THIS exact
 * explicit call to close the Brief. Extending this guard to either would need
 * its own PRD-backed ticket, not a side effect of the Creative M7 §2 fix.
 *
 * `'Creative'` is a literal, not an import of `creative.CREATIVE_DIVISION`:
 * `creative.ts` already imports `task.ts`, which imports this module —
 * importing `creative.ts` back here would cycle.
 */
async function validateAllAssetsApproved(tx: Queryable, briefId: string): Promise<void> {
  const brief = await tx<{ assigned_division: string }[]>`select assigned_division from briefs where id = ${briefId}`;
  if (brief.length === 0 || brief[0].assigned_division !== 'Creative') {
    return;
  }
  const rows = await tx<{ status: string }[]>`select status from assets where brief_id = ${briefId}`;
  if (rows.length === 0 || rows.some((r) => r.status !== BRIEF_STATUS_APPROVED)) {
    throw new ConflictError(MSG_BRIEF_ASSETS_NOT_APPROVED);
  }
}

/** Shared owner-gated engine driver for the two no-notes AM review edges. */
async function driveReviewEdge(
  sql: Sql,
  actor: Actor,
  briefId: string,
  to: string,
): Promise<statemachine.TransitionResult> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    await lockBriefOwner(tx, actor, briefId);
    // M11 §6.3: a Blocking Dependency locks the Target Brief's final [Approved] edge
    // until its Source is terminal (throws a board ConflictError; nothing changes).
    if (to === BRIEF_STATUS_APPROVED) {
      await validateBriefApproval(tx, briefId);
      await validateAllAssetsApproved(tx, briefId);
    }
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_BRIEF_TASK, entityType: 'brief', table: 'briefs', entityId: briefId, to, actor,
    });
    // M11 §5.5: on reaching terminal, fire EvDependencySatisfied once per sourced Dependency.
    if (res.ok && to === BRIEF_STATUS_APPROVED) {
      await onBriefReachedTerminal(tx, actor, briefId);
    }
    return res;
  });
}

/**
 * requestBriefRevision sends a Brief under review back to the division with
 * mandatory written feedback ([In Review] → [Revision Requested], §7). Owning AM
 * (or Director). The counter derives from the audit log; on the exact 3rd
 * revision the SPV-visibility flag fires (§7 Rule 4 / M6-OA-3).
 */
export async function requestBriefRevision(
  sql: Sql,
  actor: Actor,
  briefId: string,
  feedback: string,
): Promise<statemachine.TransitionResult> {
  const why = (feedback ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_REVISION_NOTES_REQUIRED); // §7 Rule 2
  }
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const { division } = await lockBriefOwner(tx, actor, briefId);
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_BRIEF_TASK, entityType: 'brief', table: 'briefs',
      entityId: briefId, to: BRIEF_STATUS_REVISION_REQ, actor,
    });
    if (!res.ok) {
      return res;
    }
    // §7 Rule 2: the mandatory feedback recorded immutably in the audit log.
    await ex.audit.insertAudit({
      entityType: 'brief', entityId: briefId, actorEmployeeId: actor.employeeId, action: 'revision_feedback',
      beforeJson: null, afterJson: { feedback: why }, createdBy: actor.employeeId,
    });
    // §7 Rule 4 / M6-OA-3: fire the SPV-visibility flag on the exact crossing (once).
    const count = await deriveBriefRevisionCount(tx, briefId);
    if (count === BRIEF_REVISION_FLAG_THRESHOLD) {
      await notification.emit(ex.notify, {
        event: notification.EVENTS.RevisionCountFlag, entityType: 'brief', entityId: briefId,
        actor: actor.employeeId, division,
      });
    }
    return res;
  });
}

/**
 * lockBriefOwner row-locks a Brief and returns its (assigned_division, owner AM),
 * enforcing the §6 Rule 3 review gate: owning AM or Director only.
 */
async function lockBriefOwner(
  tx: Queryable,
  actor: Actor,
  briefId: string,
): Promise<{ division: string; ownerAm: string | null }> {
  const rows = await tx<{ assigned_division: string; assigned_am_id: string | null }[]>`
    select b.assigned_division, c.assigned_am_id
      from briefs b
      join services sv on sv.id = b.service_id
      join clients c on c.id = sv.client_id
     where b.id = ${briefId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  if (!actor.role.director && rows[0].assigned_am_id !== actor.employeeId) {
    throw new ForbiddenError(MSG_BRIEF_REVIEW_FORBIDDEN);
  }
  return { division: rows[0].assigned_division, ownerAm: rows[0].assigned_am_id };
}

// --- Brief helpers ---

interface BriefRow {
  id: string;
  service_id: string;
  strategy_id: string | null;
  assigned_division: string;
  assigned_pic: string | null;
  deliverable_type: string;
  quantity_target: number;
  due_date: string | Date;
  priority: string;
  recurring: boolean;
  recurring_frequency: string | null;
  recurring_count: number | null;
  recurring_end_date: string | Date | null;
  instructions: string | null;
  reference_attachments: string | null;
  title: string;
  status: string;
  created_by: string;
  created_at: Date;
  assigned_am_id?: string | null;
  stage_pipeline_code: string | null;
  production_stage: string | null;
  client_id: string | null;
  client_nama: string | null;
  assigned_pic_nama: string | null;
  tanggal_mulai: string | Date | null;
  tanggal_akhir: string | Date | null;
  budget: string | null;
  source_creative_brief_id: string | null;
  creative_need_type: string | null;
  jumlah_anak: number | string | null;
  intake_state: string | null;
  output_link: string | null;
}

/**
 * briefCols is the shared Brief column list (nested sql fragment).
 *
 * Feedback OD 2026-09-07 Creative #3: a division leader could not tell which
 * client a queued Brief belonged to — the column was the bare `service_id`. The
 * three identity columns are added HERE, to the shared list, rather than to the
 * one queue that reported it: `Brief` is one shape, and a field present on some
 * reads and absent on others is the class O43 defect (a MISSING key blanks the
 * page even though the route answered 200).
 *
 * They arrive through `private.*` SECURITY DEFINER functions, NOT through
 * `join services join clients join employees`. This read runs under RLS
 * (`readAsActor`) and its readers are the execution divisions, for whom all
 * three of those policies erase the row outright — O52, decided as option (b)
 * on 2026-08-07: answer the question through a function, never widen the policy.
 * Same door `assigned_am_id` already walks through in loadBrief.
 */
function briefCols(sql: Queryable) {
  return sql`b.id, b.service_id, b.strategy_id, b.assigned_division, b.assigned_pic, b.deliverable_type,
    b.quantity_target, b.due_date, b.priority, b.recurring, b.recurring_frequency, b.recurring_count,
    b.recurring_end_date, b.instructions, b.reference_attachments, b.title, b.status, b.created_by, b.created_at,
    b.stage_pipeline_code, b.production_stage,
    b.tanggal_mulai, b.tanggal_akhir, b.budget, b.source_creative_brief_id, b.creative_need_type,
    b.output_link,
    private.brief_jumlah_anak(b.id) as jumlah_anak,
    private.brief_intake_state(b.id) as intake_state,
    private.brief_client_id(b.id) as client_id,
    private.brief_client_toko(b.id) as client_nama,
    case when b.assigned_pic is null then null
         else private.employee_display_name(b.assigned_pic) end as assigned_pic_nama`;
}

function toIntakeState(v: string | null): BriefIntakeState {
  return v === 'diterima' || v === 'dikembalikan' ? v : 'menunggu';
}

function rowToBrief(r: BriefRow): Brief {
  return {
    id: r.id, serviceId: r.service_id, strategyId: r.strategy_id ?? '', assignedDivision: r.assigned_division,
    assignedPic: r.assigned_pic ?? '', deliverableType: r.deliverable_type, quantityTarget: r.quantity_target,
    dueDate: dateStr(r.due_date), priority: r.priority, recurring: r.recurring,
    recurringFrequency: r.recurring_frequency ?? '', recurringCount: r.recurring_count ?? 0,
    recurringEndDate: r.recurring_end_date === null ? '' : dateStr(r.recurring_end_date),
    instructions: r.instructions ?? '', referenceAttachments: r.reference_attachments ?? '', title: r.title,
    status: r.status, revisionCount: 0, revisionFlagged: false, createdBy: r.created_by, createdAt: r.created_at,
    stagePipelineCode: r.stage_pipeline_code, productionStage: r.production_stage,
    clientId: r.client_id ?? '', clientNama: r.client_nama ?? '',
    assignedPicNama: r.assigned_pic_nama ?? '',
    tanggalMulai: r.tanggal_mulai === null ? '' : dateStr(r.tanggal_mulai),
    tanggalAkhir: r.tanggal_akhir === null ? '' : dateStr(r.tanggal_akhir),
    budget: r.budget,
    sourceCreativeBriefId: r.source_creative_brief_id,
    creativeNeedType: needTypeOrNull(r.creative_need_type),
    jumlahAnak: Number(r.jumlah_anak ?? 0),
    intakeState: toIntakeState(r.intake_state),
    outputLink: r.output_link ?? null,
  };
}

/**
 * loadBrief reads one Brief (no lock) plus the owning AM, for the read path.
 *
 * O52: the owning AM comes from `private.brief_owner_am`, not from
 * `join services join clients`. Those two policies have no execution-division
 * arm, so the join dropped the row entirely and the page answered **404** for
 * the very division the Brief was assigned to — while `canSeeBrief` below was
 * saying yes. The Brief row itself survives RLS on its own (`briefs` has the
 * division arm), so the only thing that ever needed opening was this one column.
 */
async function loadBrief(sql: Queryable, briefId: string): Promise<{ brief: Brief; ownerAm: string | null }> {
  const rows = await sql<BriefRow[]>`
    select ${briefCols(sql)}, private.brief_owner_am(b.id) as assigned_am_id
      from briefs b
     where b.id = ${briefId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  return { brief: rowToBrief(rows[0]), ownerAm: rows[0].assigned_am_id ?? null };
}

/**
 * deriveBriefRevisionCount counts [In Review] → [Revision Requested] transitions
 * in the immutable audit log (§6 Rule 4 — derived, never stored).
 */
async function deriveBriefRevisionCount(sql: Queryable, briefId: string): Promise<number> {
  const action = `transition:${BRIEF_STATUS_IN_REVIEW}->${BRIEF_STATUS_REVISION_REQ}`;
  const rows = await sql<{ n: string }[]>`
    select count(*) as n from audit_log
     where entity_type = 'brief' and entity_id = ${briefId} and action = ${action}`;
  return Number(rows[0].n);
}

// ===========================================================================
// Cluster 4 part B — Complaint door #2 (§8), the AM-via-WhatsApp channel.
// Ported from archive/backend-go/internal/module6_account/complaint.go.
// ===========================================================================

/**
 * Complaint Source values (§9.5). Door #2 is the AM-via-WhatsApp channel (this
 * module); door #3 is the Client Portal form (`client-portal.ts`), which shares
 * `insertComplaint` below so both doors obey ONE set of complaint rules. Door #1
 * (Sales) has no wired value yet.
 */
export const COMPLAINT_SOURCE_WHATSAPP = 'WhatsApp (AM-logged)';
export const COMPLAINT_SOURCE_CLIENT_PORTAL = 'Client Portal';

export const COMPLAINT_SEVERITY_LOW = 'Low';
export const COMPLAINT_SEVERITY_MEDIUM = 'Medium';
export const COMPLAINT_SEVERITY_HIGH = 'High';

/** Complaint lifecycle states (STATE_MACHINES §11). */
export const COMPLAINT_STATUS_OPEN = '[Open]';
export const COMPLAINT_STATUS_IN_PROGRESS = '[In Progress]';
export const COMPLAINT_STATUS_RESOLVED = '[Resolved]';
export const COMPLAINT_STATUS_CLOSED = '[Closed]';

const MACHINE_COMPLAINT = 'complaint';
const ALLOWED_SEVERITIES = new Set([
  COMPLAINT_SEVERITY_LOW, COMPLAINT_SEVERITY_MEDIUM, COMPLAINT_SEVERITY_HIGH,
]);

/** The severity vocabulary, shared with door #3 so the portal cannot invent a fourth. */
export function isAllowedSeverity(severity: string): boolean {
  return ALLOWED_SEVERITIES.has(severity);
}

// --- Verbatim BI messages (M6 §8/§9.5). ---

export const MSG_COMPLAINT_NOT_FOUND = '[komplain tidak ditemukan]';
export const MSG_COMPLAINT_FORBIDDEN = '[anda tidak memiliki akses ke komplain ini]';
export const MSG_LOG_COMPLAINT_FORBIDDEN =
  '[hanya Account Manager pemilik klien yang dapat mencatat komplain untuk klien ini]';
export const MSG_COMPLAINT_MANAGE_FORBIDDEN = '[anda tidak memiliki akses untuk mengelola komplain ini]';
export const MSG_INVALID_SEVERITY = '[tingkat keparahan tidak valid]';
export const MSG_INVALID_RELATED_REF = '[referensi layanan atau brief tidak valid]';
export const MSG_RESOLUTION_NOTES_REQUIRED = '[catatan penyelesaian wajib diisi]';

// --- Types ---

/** The §9.5 caller-supplied Complaint fields (mandatory: description, severity). */
export interface ComplaintInput {
  description: string;
  severity: string;
  relatedRef?: string;
}

/** A Complaint record (CPL-). */
export interface Complaint {
  id: string;
  clientId: string;
  relatedRef: string;
  source: string;
  description: string;
  severity: string;
  status: string;
  assignedTo: string;
  resolutionNotes: string;
  createdBy: string;
  createdAt: Date;
}

/** canManageComplaint is the §8 Rule 4 / §9.1 write gate: owning AM, Account lead/SPV or Director. */
export function canManageComplaint(actor: Actor, ownerAm: string | null): boolean {
  return permission.isSpv(actor, ACCOUNT_DIVISION) || actor.employeeId === ownerAm
    || permission.isTeamLeadOf(actor, ownerAm); // Lead (tim, 2026-12-15)
}

/** canSeeComplaint is the §8 Rule 4 read predicate. */
export function canSeeComplaint(actor: Actor, ownerAm: string | null, relatedBriefDivision: string): boolean {
  if (permission.canReadAll(actor)) {
    return true; // OD / Director
  }
  if (permission.canReadDivision(actor, ACCOUNT_DIVISION)) {
    return true; // Account lead (division-wide)
  }
  if (actor.employeeId === ownerAm || permission.isTeamLeadOf(actor, ownerAm)) {
    return true; // owning AM / Lead (tim) atas AM anggota tim
  }
  return (
    relatedBriefDivision !== '' && permission.inDivision(actor, relatedBriefDivision) &&
    (permission.hasDivisionLevel(actor))
  );
}

function validateComplaint(input: ComplaintInput): void {
  if ((input.description ?? '').trim() === '' || (input.severity ?? '').trim() === '') {
    throw new ValidationError(bi.INCOMPLETE_DATA);
  }
  if (!ALLOWED_SEVERITIES.has(input.severity)) {
    throw new ValidationError(MSG_INVALID_SEVERITY);
  }
}

/**
 * The complaint INSERT itself — shared by every door (§8/§9.5).
 *
 * Extracted when the Client Portal became door #3 (M15 Rule 5). Its whole point
 * is that a portal-submitted complaint is "routed to the AM exactly like a
 * WhatsApp-sourced one — no separate workflow": the `CPL-` id, the birth status,
 * the AM assignment, the audit row and the notification all happen here, once.
 * A second copy in the portal module would be a second complaint policy, and the
 * first thing to drift would be the notification nobody notices is missing.
 *
 * The CALLER owns authorisation and the client-visibility check; this function
 * assumes both already passed. It does not validate severity either — door #2
 * validates through `validateComplaint`, door #3 through `isAllowedSeverity` —
 * because the two doors have genuinely different required-field rules (a client
 * may omit severity; an AM may not).
 */
export interface InsertComplaintArgs {
  clientId: string;
  source: string;
  description: string;
  severity: string;
  status: string;
  relatedRef?: string | null;
  /** The AM the complaint is routed to. Resolved from the client when omitted. */
  assignedTo?: string | null;
  /** Client Portal only (M15 Rule 5): which named contact pressed send. */
  submittingContactId?: string | null;
  /** Audit/notification actor: an employee id, or a contact id for door #3. */
  actorId: string;
  now?: Date;
}

export async function insertComplaint(tx: TransactionSql, args: InsertComplaintArgs): Promise<string> {
  const ex = executors(tx);
  const now = args.now ?? new Date();
  // Route to the owning AM. Door #2 already loaded it (and passes it in); door #3
  // has no employee context at all, so it is resolved here rather than making the
  // portal read `clients` — which would put an internal table in the portal's
  // query surface for no gain.
  let assignedTo = args.assignedTo ?? null;
  if (assignedTo == null) {
    const rows = await tx<{ assigned_am_id: string | null }[]>`
      select assigned_am_id from clients where id = ${args.clientId}`;
    assignedTo = rows[0]?.assigned_am_id ?? null;
  }
  const id = await ex.ident.identNext('CPL', now);
  await tx`
    insert into complaints
      (id, client_id, related_ref, source, description, severity, status, assigned_to,
       submitting_contact_id, created_by)
    values (${id}, ${args.clientId}, ${orNull(args.relatedRef ?? '')}, ${args.source},
      ${args.description}, ${args.severity}, ${args.status}, ${assignedTo},
      ${args.submittingContactId ?? null}, ${args.actorId})`;
  await ex.audit.insertAudit({
    entityType: 'complaint', entityId: id, actorEmployeeId: args.actorId, action: 'create',
    beforeJson: null,
    afterJson: {
      status: args.status, client_id: args.clientId, severity: args.severity, source: args.source,
      submitting_contact_id: args.submittingContactId ?? null,
    },
    createdBy: args.actorId,
  });
  // EvComplaintLogged (FROZEN catalog) → AM + SPV Account (explicitOrLeads).
  // Door #3 reuses it verbatim: an AM must not have to learn a second inbox to
  // find out a client complained, and the catalog stays at 67 events.
  await notification.emit(ex.notify, {
    event: notification.EVENTS.ComplaintLogged, entityType: 'complaint', entityId: id,
    actor: args.actorId, division: ACCOUNT_DIVISION,
    explicitRecipients: assignedTo ? [assignedTo] : [],
  });
  return id;
}

/**
 * logComplaint records a WhatsApp complaint against a released client (door #2,
 * §8). Owning AM (or Director) only; Source fixed to WhatsApp (AM-logged); CPL-
 * id minted after validation; assigned_to defaults to the owning AM; birth
 * status [Open]. Fires EvComplaintLogged → AM + SPV Account.
 */
export async function logComplaint(sql: Sql, actor: Actor, clientId: string, input: ComplaintInput): Promise<Complaint> {
  validateComplaint(input);
  const now = new Date();

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<{ released_to_account_at: Date | null; assigned_am_id: string | null }[]>`
      select released_to_account_at, assigned_am_id from clients where id = ${clientId} for update`;
    if (rows.length === 0 || rows[0].released_to_account_at === null) {
      throw new NotFoundError(MSG_NOT_FOUND); // missing or pre-release → invisible (M5 §5 Rule 2)
    }
    const ownerAm = rows[0].assigned_am_id;
    if (!actor.role.director && ownerAm !== actor.employeeId) {
      throw new ForbiddenError(MSG_LOG_COMPLAINT_FORBIDDEN);
    }
    const relatedRef = (input.relatedRef ?? '').trim();
    if (relatedRef !== '') {
      await validateRelatedRef(tx, clientId, relatedRef);
    }

    const id = await insertComplaint(tx, {
      clientId,
      source: COMPLAINT_SOURCE_WHATSAPP,
      description: input.description.trim(),
      severity: input.severity,
      status: COMPLAINT_STATUS_OPEN,
      relatedRef: relatedRef === '' ? null : relatedRef,
      assignedTo: ownerAm,
      actorId: actor.employeeId,
      now,
    });

    return {
      id, clientId, relatedRef, source: COMPLAINT_SOURCE_WHATSAPP, description: input.description.trim(),
      severity: input.severity, status: COMPLAINT_STATUS_OPEN, assignedTo: ownerAm ?? '', resolutionNotes: '',
      createdBy: actor.employeeId, createdAt: now,
    };
  });
}

/** startComplaint moves a Complaint [Open] → [In Progress] (§8 Rule 5). */
export async function startComplaint(sql: Sql, actor: Actor, complaintId: string): Promise<statemachine.TransitionResult> {
  return transitionComplaint(sql, actor, complaintId, COMPLAINT_STATUS_IN_PROGRESS, '', false);
}

/**
 * resolveComplaint moves a Complaint [In Progress] → [Resolved] (§8 Rule 5).
 * Resolution notes mandatory (§9.5).
 */
export async function resolveComplaint(
  sql: Sql,
  actor: Actor,
  complaintId: string,
  notes: string,
): Promise<statemachine.TransitionResult> {
  const why = (notes ?? '').trim();
  if (why === '') {
    throw new ValidationError(MSG_RESOLUTION_NOTES_REQUIRED);
  }
  return transitionComplaint(sql, actor, complaintId, COMPLAINT_STATUS_RESOLVED, why, true);
}

/** closeComplaint moves a Complaint [Resolved] → [Closed] (§8 Rule 5). */
export async function closeComplaint(sql: Sql, actor0: Actor, complaintId: string): Promise<statemachine.TransitionResult> {
  const actor = await withLeadTeam(sql, actor0);
  return transitionComplaint(sql, actor, complaintId, COMPLAINT_STATUS_CLOSED, '', false);
}

/** Shared owner/lead-gated engine driver for the CPL- status moves. */
async function transitionComplaint(
  sql: Sql,
  actor: Actor,
  complaintId: string,
  to: string,
  notes: string,
  storeNotes: boolean,
): Promise<statemachine.TransitionResult> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const ownerAm = await lockComplaintOwner(tx, complaintId);
    if (!canManageComplaint(actor, ownerAm)) {
      throw new ForbiddenError(MSG_COMPLAINT_MANAGE_FORBIDDEN);
    }
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_COMPLAINT, entityType: 'complaint', table: 'complaints', entityId: complaintId, to, actor,
    });
    if (!res.ok) {
      return res;
    }
    if (storeNotes) {
      await tx`update complaints set resolution_notes = ${notes} where id = ${complaintId}`;
      await ex.audit.insertAudit({
        entityType: 'complaint', entityId: complaintId, actorEmployeeId: actor.employeeId, action: 'resolution_notes',
        beforeJson: null, afterJson: { resolution_notes: notes }, createdBy: actor.employeeId,
      });
    }
    return res;
  });
}

/**
 * getComplaint returns one Complaint if the actor may see it (§8 Rule 4 / §9.1):
 * OD/Director everywhere; Account lead; the owning AM; and — when tied to a Brief
 * — that Brief's division staff/lead (read-only context).
 */
export async function getComplaint(sql: Queryable, actor0: Actor, complaintId: string): Promise<Complaint> {
  const actor = await withLeadTeam(sql, actor0);
  const { complaint, ownerAm, relatedBriefDivision } = await loadComplaint(sql, complaintId);
  if (!canSeeComplaint(actor, ownerAm, relatedBriefDivision)) {
    throw new ForbiddenError(MSG_COMPLAINT_FORBIDDEN);
  }
  return complaint;
}

/**
 * listClientComplaints returns a client's complaints (visibility follows the
 * client, §8 Rule 3): owning AM, Account lead, OD and Director.
 */
export async function listClientComplaints(sql: Queryable, actor: Actor, clientId: string): Promise<Complaint[]> {
  const rows = await sql<{ released_to_account_at: Date | null; assigned_am_id: string | null }[]>`
    select released_to_account_at, assigned_am_id from clients where id = ${clientId}`;
  if (rows.length === 0 || rows[0].released_to_account_at === null) {
    throw new NotFoundError(MSG_NOT_FOUND);
  }
  if (!(permission.canReadDivision(actor, ACCOUNT_DIVISION) || rows[0].assigned_am_id === actor.employeeId)) {
    throw new ForbiddenError(MSG_COMPLAINT_FORBIDDEN);
  }
  const list = await sql<ComplaintRow[]>`
    select ${complaintCols(sql)} from complaints c where c.client_id = ${clientId} order by c.id desc`;
  return list.map(rowToComplaint);
}

// --- Complaint helpers ---

interface ComplaintRow {
  id: string;
  client_id: string;
  related_ref: string | null;
  source: string;
  description: string;
  severity: string;
  status: string;
  assigned_to: string | null;
  resolution_notes: string | null;
  created_by: string;
  created_at: Date;
}

function complaintCols(sql: Queryable) {
  return sql`c.id, c.client_id, c.related_ref, c.source, c.description, c.severity, c.status,
    c.assigned_to, c.resolution_notes, c.created_by, c.created_at`;
}

function rowToComplaint(r: ComplaintRow): Complaint {
  return {
    id: r.id, clientId: r.client_id, relatedRef: r.related_ref ?? '', source: r.source,
    description: r.description, severity: r.severity, status: r.status, assignedTo: r.assigned_to ?? '',
    resolutionNotes: r.resolution_notes ?? '', createdBy: r.created_by, createdAt: r.created_at,
  };
}

/**
 * validateRelatedRef checks the optional Related Service/Brief points at a
 * Service OR a Brief of this client (§8 Rule 3).
 */
async function validateRelatedRef(tx: Queryable, clientId: string, ref: string): Promise<void> {
  const svc = await tx<{ one: number }[]>`select 1 as one from services where id = ${ref} and client_id = ${clientId}`;
  if (svc.length > 0) {
    return;
  }
  const brf = await tx<{ one: number }[]>`
    select 1 as one from briefs b join services sv on sv.id = b.service_id
     where b.id = ${ref} and sv.client_id = ${clientId}`;
  if (brf.length === 0) {
    throw new ValidationError(MSG_INVALID_RELATED_REF);
  }
}

/** lockComplaintOwner row-locks a Complaint and returns its owning AM. */
async function lockComplaintOwner(tx: Queryable, complaintId: string): Promise<string | null> {
  const rows = await tx<{ assigned_am_id: string | null }[]>`
    select c.assigned_am_id from complaints cp join clients c on c.id = cp.client_id
     where cp.id = ${complaintId} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_COMPLAINT_NOT_FOUND);
  }
  return rows[0].assigned_am_id;
}

/**
 * loadComplaint reads a Complaint plus the owning AM and, when the related ref is
 * a Brief, that Brief's division (for the §8 Rule 4 read predicate).
 */
async function loadComplaint(
  sql: Queryable,
  complaintId: string,
): Promise<{ complaint: Complaint; ownerAm: string | null; relatedBriefDivision: string }> {
  const rows = await sql<(ComplaintRow & { owner_am: string | null; brief_division: string | null })[]>`
    select ${complaintCols(sql)}, cl.assigned_am_id as owner_am, b.assigned_division as brief_division
      from complaints c
      join clients cl on cl.id = c.client_id
      left join briefs b on b.id = c.related_ref
     where c.id = ${complaintId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_COMPLAINT_NOT_FOUND);
  }
  return {
    complaint: rowToComplaint(rows[0]), ownerAm: rows[0].owner_am ?? null,
    relatedBriefDivision: rows[0].brief_division ?? '',
  };
}
