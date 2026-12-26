/**
 * Auth read model — the `/me` surface consumed by web-internal's auth-context.
 *
 * CDPS auth itself is owned by Supabase GoTrue (password login issues the JWT;
 * our custom_access_token_hook injects the five CDPS claims — see
 * supabase/migrations/20260723071013_supabase_auth.sql). The @cdps/api route
 * layer verifies that JWT and resolves an `Actor` from its claims
 * (`permission.actorFromClaims`). This module adds the one piece the token does
 * NOT carry: the human-facing employee profile (nama / email / divisi /
 * jabatan), read from the `employees` table.
 *
 * `getMe` returns the exact wire shape web-internal expects (MeResponse):
 * `{ employee: { employee_id, nama, email, divisi, jabatan }, role }`, where
 * `role` is the JWT-resolved permission.Role. Kept snake_case here because this
 * IS the public auth contract (mirrors the Go backend's `MeResponse`).
 */
import bcrypt from 'bcryptjs';
import { permission } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';

type Actor = permission.Actor;

/** Employee profile as returned on the /me surface (snake_case wire contract). */
export interface MeEmployee {
  employee_id: string;
  nama: string;
  email: string;
  divisi: string;
  jabatan: string;
  /**
   * True when the account is linked to Jarvis/HRIS (`employees.jarvis_id`):
   * it signs in with the HRIS password, so the UI hides "Ganti Password"
   * (keputusan 2026-12-15) and the change/reset endpoints refuse it.
   */
  hris_connected: boolean;
}

/** BI message for any password change/reset on an HRIS-connected account. */
export const MSG_HRIS_PASSWORD = '[akun terhubung ke HRIS, ganti password lewat HRIS]';

/**
 * isHrisConnected — whether this employee signs in through Jarvis (HRIS
 * password). Their local GoTrue password is never used, so changing or
 * resetting it in CDPS would be meaningless; callers refuse with
 * MSG_HRIS_PASSWORD.
 */
export async function isHrisConnected(sql: Queryable, employeeId: string): Promise<boolean> {
  const rows = await sql<{ c: boolean }[]>`
    select (jarvis_id is not null) as c from employees where employee_id = ${employeeId}`;
  return rows[0]?.c === true;
}

/** The /me payload: profile + the JWT-resolved role. */
export interface Me {
  employee: MeEmployee;
  role: permission.Role;
}

/** Raised when the actor's employee row is absent or deactivated — the caller
 *  maps it to a 401 (`[sesi tidak valid, silahkan login kembali]`): a valid
 *  token whose employee no longer exists/active is not a usable session. */
export class NotFoundError extends Error {
  constructor(message = 'employee not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** LT-61: an employee Actor called a vendor-only surface (`GET /vendor/me`,
 *  `GET /vendor/briefs`). Distinct from `NotFoundError`: the session itself is
 *  valid, it is simply the wrong realm for this endpoint. */
export const MSG_NOT_VENDOR_ACCOUNT = '[akun ini bukan akun vendor]';

/**
 * getMe reads the actor's active employee row and combines it with the role
 * already resolved from the JWT claims. Only active employees resolve — a
 * deactivated/banned account (HRIS off-boarding → GoTrue ban) has no live
 * session even if it presents an unexpired token.
 */
export async function getMe(sql: Queryable, actor: Actor): Promise<Me> {
  const rows = await sql<MeEmployee[]>`
    select employee_id, nama, email, divisi, jabatan, (jarvis_id is not null) as hris_connected
    from employees
    where employee_id = ${actor.employeeId} and status_aktif = true`;
  if (rows.length === 0) {
    throw new NotFoundError();
  }
  return { employee: rows[0], role: actor.role };
}

/**
 * Vendor profile as returned on the vendor `/me` surface (LT-61 FE). Kept
 * snake_case for the same reason as `MeEmployee` — this IS the public wire
 * contract, not a domain shape @/lib/wire.ts translates. Deliberately narrow:
 * `vendors.catatan_kinerja` is MEA-internal performance notes about the
 * vendor (M6A §7) and must never reach the vendor whose performance it
 * describes.
 */
export interface VendorMe {
  vendor_id: string;
  nama_vendor: string;
}

/**
 * getVendorMe reads the calling vendor's own profile (LT-61). Unlike `getMe`,
 * no separate active-account check is needed here: `vendor_claims` (migration
 * 20260903010000) already omits the JWT's `vendor_id` claim entirely for a
 * `vendor_accounts.status_aktif = false` account, so a deactivated vendor
 * never resolves to a vendor Actor in the first place (see
 * `apps/api/src/lib/auth.ts` `requireActor`).
 */
export async function getVendorMe(sql: Queryable, actor: Actor): Promise<VendorMe> {
  const rows = await sql<{ id: string; nama_vendor: string }[]>`
    select id, nama_vendor from vendors where id = ${actor.vendorId ?? actor.employeeId}`;
  if (rows.length === 0) {
    throw new NotFoundError();
  }
  return { vendor_id: rows[0].id, nama_vendor: rows[0].nama_vendor };
}

// ---------------------------------------------------------------------------
// Password management (O44(c)) — ported from archive/backend-go/internal/auth/local.go.
//
// WHERE THE PASSWORD ACTUALLY LIVES. On this stack the authority is GoTrue
// (`auth.users.encrypted_password`); `employee_credentials` is only the transit
// table the importer seeds GoTrue from (OQ-3). Porting Go's ChangePassword
// verbatim would therefore be a BUG: it would rewrite a hash nobody logs in
// with, and the user's real password would not change.
//
// So the split is:
//   - the GoTrue side lives in the route layer (`apps/api/src/lib/gotrue.ts`),
//     because it is an HTTP call, not SQL;
//   - this module owns the POLICY (length rules + exact BI strings), the
//     Director/Lead AUTHORIZATION matrix, the credential read model, and the
//     DB-side effects — each through the SECURITY DEFINER RPCs that already
//     exist for exactly this purpose (`clear_must_change_password`,
//     `admin_set_employee_password`).
//
// Lockout is deliberately NOT ported: on the Go stack CDPS counted failed
// attempts itself, but here GoTrue owns login, so it owns rate limiting. The
// `[akun terkunci ...]` string is therefore unused rather than reimplemented —
// a second, weaker lockout would only give a false sense of coverage.
// ---------------------------------------------------------------------------

/** Minimum password length, in CHARACTERS (Go: MinPasswordLen). */
export const MIN_PASSWORD_LEN = 8;
/**
 * Maximum password length, in BYTES (Go: MaxPasswordBytes). This is bcrypt's
 * input limit — a longer input is silently truncated, so it is rejected up front
 * rather than accepted with a surprise.
 */
export const MAX_PASSWORD_BYTES = 72;
/** bcrypt cost, matching the importer and Go's bcrypt.DefaultCost. */
const BCRYPT_COST = 10;

/** Exact BI messages — ported verbatim from the Go handlers. Do NOT reword. */
export const MSG_PASSWORD_INCOMPLETE = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';
export const MSG_PASSWORD_WEAK = '[password minimal 8 karakter]';
export const MSG_PASSWORD_TOO_LONG = '[password maksimal 72 karakter]';
export const MSG_OLD_PASSWORD_MISMATCH = '[password lama tidak sesuai]';
export const MSG_SET_PASSWORD_DENIED = '[anda tidak memiliki akses untuk mengatur password karyawan ini]';
export const MSG_EMPLOYEE_NOT_FOUND = '[karyawan tidak ditemukan]';

/** NEW string — no Go precedent (Go never had per-IP login throttling). M15-C2
 *  follow-up, spec §5.2 OQ-5, DECISIONS.md O64 (2026-08-31). Reworded F-2
 *  (2026-09-14, DECISIONS.md): names the way out, since the bucket is now
 *  shared per email+IP rather than IP alone — a blocked office NAT egress
 *  needs to know "wait" is the fix, not "something is wrong with the network". */
export const MSG_LOGIN_RATE_LIMITED =
  '[terlalu banyak percobaan login gagal untuk akun ini, silahkan tunggu 15 menit lalu coba lagi]';

/** Password fails the length policy (carries the verbatim BI message). */
export class PasswordPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthPasswordPolicyError';
  }
}

/** The supplied current password is wrong (→ 401). */
export class OldPasswordError extends Error {
  constructor() {
    super(MSG_OLD_PASSWORD_MISMATCH);
    this.name = 'AuthOldPasswordError';
  }
}

/** Actor may not manage this employee's password (→ 403). */
export class ForbiddenError extends Error {
  constructor(message = MSG_SET_PASSWORD_DENIED) {
    super(message);
    this.name = 'AuthForbiddenError';
  }
}

/**
 * The target employee does not exist (→ 404). Distinct from `NotFoundError`,
 * which means "the CALLER's own employee row is gone" and maps to 401.
 */
export class EmployeeNotFoundError extends Error {
  constructor() {
    super(MSG_EMPLOYEE_NOT_FOUND);
    this.name = 'AuthEmployeeNotFoundError';
  }
}

/** Too many login attempts from this IP within the window (→ 429). */
export class RateLimitedError extends Error {
  constructor() {
    super(MSG_LOGIN_RATE_LIMITED);
    this.name = 'AuthRateLimitedError';
  }
}

const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 10;
const LOGIN_RATE_LIMIT_WINDOW_MINUTES = 15;

/**
 * Normalizes an email into the rate-limit bucket key the same way on every
 * call site (lowercased, trimmed) — otherwise "Sales@x" and "sales@x" would
 * silently get separate budgets.
 */
function rateLimitEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * assertLoginNotRateLimited — spec M15-C2 §5.2 (OQ-5: 10 attempts/15min),
 * applied UNIFORMLY to every `POST /auth/login` attempt regardless of which
 * realm ultimately resolves (employee / LT-61 vendor / M15-C2 client-contact).
 *
 * F-2 (2026-09-14, DECISIONS.md), field complaint from Account: *"Saat
 * terjadi kendala jaringan ketika login, sistem menampilkan 'percobaan masuk
 * terlalu banyak'."* Root cause was the BUCKET, not the message: the original
 * single `check_login_rate_limit` (a) keyed on IP alone, so one office NAT
 * egress shared one 10-attempt budget across every employee behind it, and
 * (b) recorded EVERY checked attempt including successful logins, since it
 * ran before `passwordGrant` even knew the outcome.
 *
 * Fixed by splitting into two functions and moving the call sites:
 *   1. This one — a PURE READ (`login_rate_limit_check`), called BEFORE
 *      `passwordGrant` so a brute-forcer is still stopped before bcrypt's
 *      cost runs, but it never itself consumes budget.
 *   2. `recordFailedLoginAttempt` below — called AFTER `passwordGrant`
 *      throws, so a successful login records nothing at all.
 * Keyed on email+IP (`rateLimitEmailKey`), not IP alone, so a shared office
 * egress no longer throttles every employee behind it for one person's typos.
 *
 * DB-backed (20260906010000 + 20261020010000_feedback_lapangan_20260914.sql),
 * not in-memory: `apps/api` runs as Vercel serverless functions, where an
 * in-process counter would not reliably survive between invocations.
 */
export async function assertLoginNotRateLimited(sql: Queryable, ipAddress: string, email: string): Promise<void> {
  const rows = await sql<{ allowed: boolean }[]>`
    select public.login_rate_limit_check(
      ${ipAddress}, ${rateLimitEmailKey(email)}, ${LOGIN_RATE_LIMIT_MAX_ATTEMPTS}, ${LOGIN_RATE_LIMIT_WINDOW_MINUTES}
    ) as allowed`;
  if (rows[0]?.allowed !== true) {
    throw new RateLimitedError();
  }
}

/**
 * recordFailedLoginAttempt — the write half of the F-2 split (see
 * `assertLoginNotRateLimited`'s doc comment). Call this ONLY when
 * `passwordGrant` (or the realm resolution after it) has actually failed —
 * never on a successful login, and never before the outcome is known.
 */
export async function recordFailedLoginAttempt(sql: Queryable, ipAddress: string, email: string): Promise<void> {
  await sql`
    select public.login_rate_limit_record_failure(
      ${ipAddress}, ${rateLimitEmailKey(email)}, ${LOGIN_RATE_LIMIT_WINDOW_MINUTES}
    )`;
}

/**
 * validatePassword enforces the length policy: minimum in characters (so a
 * multi-byte password is not judged by its byte count), maximum in BYTES (so
 * bcrypt never truncates silently). Mirrors Go's validatePassword.
 */
export function validatePassword(password: string): void {
  if ([...password].length < MIN_PASSWORD_LEN) {
    throw new PasswordPolicyError(MSG_PASSWORD_WEAK);
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new PasswordPolicyError(MSG_PASSWORD_TOO_LONG);
  }
}

/**
 * canManagePasswords is the coarse gate: Director, a division Lead, atau orang
 * divisi HR may ever touch someone else's password. Mirrors Go's first check in
 * SetPassword / ListCredentials. The per-target check is `adminMayManage`.
 *
 * Lengan HR ditambahkan 2026-09-14 atas ketokan pemilik: OD/HR memikul
 * pemulihan akses tanpa email (password SEMENTARA + wajib ganti saat login
 * berikutnya), dan sebelumnya hanya bisa melakukannya lewat akun `director`
 * pinjaman. Gerbang ini KASAR dengan sengaja — batas sesungguhnya ada di
 * `adminMayManage`, dan di situlah pagar anti-eskalasinya berdiri.
 */
export function canManagePasswords(actor: Actor): boolean {
  return (
    actor.role.director ||
    actor.role.level === permission.LevelSpv ||
    permission.canManageHr(actor)
  );
}

/**
 * adminMayManage decides whether `actor` may set `targetId`'s password.
 *
 * Director → siapa pun.
 *
 * Orang divisi HR → siapa pun LINTAS divisi, karena itulah isi pekerjaannya
 * (ketokan pemilik 2026-09-14): pemulihan akses tidak bisa dibatasi pada satu
 * divisi kalau yang minta tolong bisa datang dari mana saja.
 *
 * Lead divisi lain → hanya karyawan yang divisi CDPS TERPETAKANNYA sama dengan
 * divisinya. Target tanpa mapping tetap Director-only: tanpa mapping tidak ada
 * divisi untuk dibandingkan.
 *
 * PAGAR YANG BERLAKU UNTUK SEMUANYA KECUALI DIRECTOR — dan sejak 2026-09-14 ia
 * dipindah ke ATAS supaya lengan HR ikut terkena, bukan hanya Lead: target yang
 * memegang layered `od` atau `director` TIDAK PERNAH bisa disetel passwordnya
 * oleh siapa pun selain Director. Tanpa pagar ini, melebarkan jalur password ke
 * HR sama saja memberi HR kunci akun Director — eskalasi lewat pengambilalihan
 * password, persis yang ditolak model ini sejak awal. Dengan pagar ini, akun
 * Yohan dan Nerissa tetap di luar jangkauan HR.
 *
 * Mirrors Go's adminMayManage. Takes the privileged client: it reads
 * `role_mappings` + `employee_layered_roles`, which are default-deny under RLS.
 */
export async function adminMayManage(sql: Queryable, actor: Actor, targetId: string): Promise<boolean> {
  const rows = await sql<{ divisi: string; jabatan: string }[]>`
    select divisi, jabatan from employees where employee_id = ${targetId}`;
  if (rows.length === 0) {
    throw new EmployeeNotFoundError();
  }
  if (actor.role.director) {
    return true;
  }
  // Pagar anti-eskalasi lebih dulu: berlaku untuk HR maupun Lead.
  const layered = await sql<{ n: number }[]>`
    select count(*)::int as n from employee_layered_roles
     where employee_id = ${targetId} and enabled = true and role in ('od', 'director')`;
  if (layered[0].n > 0) {
    return false;
  }
  if (permission.canManageHr(actor)) {
    return true;
  }
  if (permission.spvDivisions(actor).length === 0) {
    return false;
  }
  const mapped = await sql<{ division: string }[]>`
    select division from role_mappings
     where divisi = ${rows[0].divisi} and jabatan = ${rows[0].jabatan}`;
  return mapped.length > 0 && permission.isSpvOf(actor, mapped[0].division);
}

/**
 * setPassword sets a TEMPORARY password for another employee (B1 — the
 * no-email recovery path) and forces a change at next login.
 *
 * The whole DB effect goes through `admin_set_employee_password`, which writes
 * the hash into BOTH `employee_credentials` and `auth.users`, resets the lockout
 * counters, and deletes the target's GoTrue refresh tokens so old sessions
 * cannot outlive the reset.
 *
 * `sql` must be the privileged client (the RPC is service-role only).
 */
export async function setPassword(
  sql: Sql,
  actor: Actor,
  targetId: string,
  tempPassword: string,
): Promise<void> {
  if (!canManagePasswords(actor)) {
    throw new ForbiddenError();
  }
  const target = targetId.trim();
  if (target === '' || tempPassword === '') {
    throw new PasswordPolicyError(MSG_PASSWORD_INCOMPLETE);
  }
  if (!(await adminMayManage(sql, actor, target))) {
    throw new ForbiddenError();
  }
  if (await isHrisConnected(sql, target)) {
    throw new PasswordPolicyError(MSG_HRIS_PASSWORD);
  }
  validatePassword(tempPassword);
  const hash = await bcrypt.hash(tempPassword, BCRYPT_COST);
  await withTransaction(sql, async (tx) => {
    const rows = await tx<{ ok: boolean }[]>`
      select public.admin_set_employee_password(${target}, ${hash}, ${actor.employeeId}) as ok`;
    if (rows[0]?.ok !== true) {
      throw new EmployeeNotFoundError();
    }
    // NOTE: the audit payload must never carry the password or its hash
    // (SUPABASE_MIGRATION_TECH_APPENDIX §B.3) — only the fact and the effect.
    await executors(tx).audit.insertAudit({
      entityType: 'employee_credential',
      entityId: target,
      actorEmployeeId: actor.employeeId,
      action: 'admin_set_password',
      beforeJson: null,
      afterJson: { must_change_password: true, sessions_revoked: true },
      createdBy: actor.employeeId,
    });
  });
}

/**
 * clearMustChangePassword records a SUCCESSFUL self-service password change:
 * flips the forced-change gate on both tables and stamps `password_changed_at`.
 *
 * Called AFTER GoTrue has accepted the new password — never before, or a failed
 * GoTrue call would leave the gate open with the old password still live. The
 * `employee_credentials.password_hash` is deliberately left stale: GoTrue is the
 * authority now, and the importer only ever reads that column for employees who
 * have no `auth_user_id` yet.
 */
export async function clearMustChangePassword(sql: Sql, actor: Actor): Promise<void> {
  await withTransaction(sql, async (tx) => {
    await tx`select public.clear_must_change_password(${actor.employeeId})`;
    await executors(tx).audit.insertAudit({
      entityType: 'employee_credential',
      entityId: actor.employeeId,
      actorEmployeeId: actor.employeeId,
      action: 'change_password',
      beforeJson: null,
      afterJson: { must_change_password: false },
      createdBy: actor.employeeId,
    });
  });
}

/** One row of the credential-status list (B1's admin view). */
export interface CredentialInfo {
  employeeId: string;
  nama: string;
  email: string;
  divisi: string;
  jabatan: string;
  hasPassword: boolean;
  mustChangePassword: boolean;
  lockedUntil: Date | null;
  passwordChangedAt: Date | null;
}

/**
 * listCredentials returns credential status for the employees this admin may
 * manage: Director → all active; division Lead → own mapped division only.
 * Mirrors Go's ListCredentials, including the `[]`-not-null empty result.
 *
 * Privileged client: it joins `role_mappings` and `employee_credentials`, both
 * default-deny under RLS. The gate is enforced here.
 */
export async function listCredentials(sql: Queryable, actor: Actor): Promise<CredentialInfo[]> {
  if (!canManagePasswords(actor)) {
    throw new ForbiddenError();
  }
  // Director sees every active employee; a Lead is filtered to their division.
  // `${null}` for a Director makes the predicate a no-op without branching SQL.
  // SPV multi-divisi (2026-12-16): semua divisi yang dicakup SPV; selain itu divisi utama.
  const spvDivs = permission.spvDivisions(actor);
  const scope = actor.role.director ? null : spvDivs.length > 0 ? spvDivs : [actor.role.division];
  const rows = await sql<
    {
      employee_id: string; nama: string; email: string; divisi: string; jabatan: string;
      has_password: boolean; must_change_password: boolean;
      locked_until: Date | null; password_changed_at: Date | null;
    }[]
  >`
    select e.employee_id, e.nama, e.email, e.divisi, e.jabatan,
           (c.employee_id is not null) as has_password,
           coalesce(c.must_change_password, false) as must_change_password,
           c.locked_until, c.password_changed_at
      from employees e
      left join role_mappings rm on rm.divisi = e.divisi and rm.jabatan = e.jabatan
      left join employee_credentials c on c.employee_id = e.employee_id
     where e.status_aktif
       and (${scope}::text[] is null or rm.division = any(${scope}::text[]))
     order by e.employee_id`;
  return rows.map((r) => ({
    employeeId: r.employee_id,
    nama: r.nama,
    email: r.email,
    divisi: r.divisi,
    jabatan: r.jabatan,
    hasPassword: r.has_password,
    mustChangePassword: r.must_change_password,
    lockedUntil: r.locked_until,
    passwordChangedAt: r.password_changed_at,
  }));
}
