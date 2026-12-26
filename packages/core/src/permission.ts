/**
 * CDPS role model and the global permission matrix from PERMISSIONS.md.
 *
 * Ported 1:1 from archive/backend-go/internal/core/permission/permission.go.
 *
 * Universal pattern:
 *   - Staff        = own data only
 *   - Lead         = own data + anggota tim yang ditugaskan (lintas divisi)
 *                    — keputusan 2026-12-15, tabel `lead_team_members`
 *   - SPV          = division-wide (own division) — perilaku "Lead" sebelum
 *                    2026-12-15
 *   - OD           = read-only everywhere + manages OKR; sejak 2026-12-26
 *                    pengecualian sempit: mengelola layered SPV/Lead per karyawan
 *   - Director     = full view + manage employees / role mappings / layered roles
 *
 * OD and Director are layered roles on top of a normal employee account.
 *
 * These are pure predicates (no DB access). Per SUPABASE_MIGRATION_TECH_APPENDIX
 * §B.4 they are evaluated from the resolved JWT `app_metadata` claim in the API
 * route handler for UX/early validation, and re-implemented identically in
 * RLS (SQL) as the real enforcement layer — the two sides must never diverge.
 */

/** Division seniority level from role_mappings. */
export const LevelStaff = 'staff';
export const LevelLead = 'lead';
/**
 * Supervisor (keputusan 2026-12-15): cakupan SE-DIVISI — persis perilaku
 * `lead` sebelum 2026-12-15. Diberikan per orang lewat layered role `spv`.
 */
export const LevelSpv = 'spv';

/** Resolved CDPS role for an authenticated employee. */
export interface Role {
  division: string; // CDPS division from role mapping (may be "" if unmapped)
  level: string; // staff | lead (tim) | spv (se-divisi)
  od: boolean; // layered read-only-everywhere role
  director: boolean; // layered full-access role
  /**
   * Layered `sales_admin` (feedback Sales Admin 2026-11-18, DECISIONS
   * 2026-11-24). Per-ORANG, CDPS-lokal (`employee_layered_roles`), kebal sinkron
   * HRIS. Sengaja SEMPIT — lihat `isSalesAdmin`. Opsional: hanya hadir (true)
   * pada akun yang memegangnya, supaya bentuk Role semua akun lain tidak berubah.
   */
  salesAdmin?: boolean;
  /**
   * SPV multi-divisi (keputusan 2026-12-16, migrasi 20270101100000): divisi
   * SPV TAMBAHAN di luar `division`. Hanya hadir (non-kosong) bila level =
   * `spv`; tidak pernah memuat `division`. Aktor dengan divisi tambahan D
   * diperlakukan persis seperti SPV asli divisi D — lihat `inDivision` dan
   * `isSpvOf`. Opsional supaya bentuk Role akun lain tidak berubah.
   */
  spvDivisiTambahan?: readonly string[];
}

/**
 * Authenticated employee plus resolved role, threaded through the engine and
 * handlers.
 *
 * `vendorId` (LT-61) marks the second, structurally separate case: a Live
 * Stream vendor account, never an HRIS-synced employee. A vendor Actor's
 * `employeeId` holds the vendor's own `vendors.id` (e.g. "VND-202608-0001") —
 * merely a non-empty, human-legible, guaranteed-non-HRIS-colliding identifier
 * for `sm_transition`/`audit_log`, which require a non-empty actor id — and
 * `role` is always `makeRole({})` (every field empty/false). Every OTHER gate
 * in the system keys off `role.division`/`role.director`/`role.od`/`isSpv`,
 * so a vendor Actor is a no-op everywhere except the few call sites that
 * explicitly check `vendorId` (packages/domain/src/livestream.ts). See
 * docs/prd/CDPS_Module10_Addendum_LT61_Vendor_Portal_Spec.md.
 *
 * `clientContactId`/`clientId` (M15-C2) mark the THIRD, equally separate case:
 * a Client Portal contact, never an employee or a vendor. A client-contact
 * Actor's `employeeId` holds `client_contacts.auth_user_id` (a uuid — client
 * contacts have no ID-prefix registry entry, docs/M15C2_CLIENT_PORTAL_SECURITY_SPEC.md
 * §3.1) and `role` is always `makeRole({})`, same no-op-everywhere-else
 * property as a vendor Actor. `clientId` is the one addition neither employee
 * nor vendor Actors carry: the Client this contact is scoped to, needed for
 * per-Client data isolation (spec §4.3) since — unlike a vendor, which is
 * globally one row — a Client can have MANY contacts, so "which Client" is
 * not recoverable from `employeeId` alone.
 */
export interface Actor {
  employeeId: string;
  nama?: string;
  email?: string;
  divisi?: string; // raw HRIS division
  jabatan?: string; // raw HRIS jabatan
  role: Role;
  vendorId?: string; // LT-61: set ONLY for a Live Stream vendor Actor.
  clientContactId?: string; // M15-C2: set ONLY for a Client Portal contact Actor.
  clientId?: string; // M15-C2: the Client `clientContactId` is scoped to.
  /**
   * Keputusan 2026-12-15: employee_id anggota tim AKTIF milik seorang Lead
   * (`lead_team_members`). TIDAK berasal dari JWT — dibaca dari tabel per
   * permintaan oleh domain (`leadteam.withLeadTeam`) supaya perubahan tim
   * berlaku tanpa refresh token. `undefined` = belum dimuat ⇒ setiap gerbang
   * tim fail-closed (false).
   */
  teamMemberIds?: readonly string[];
}

/** isVendorActor reports whether `a` is a vendor Actor (LT-61), not an employee. */
export function isVendorActor(a: Actor): boolean {
  return !!a.vendorId;
}

/** isClientContactActor reports whether `a` is a Client Portal contact Actor (M15-C2). */
export function isClientContactActor(a: Actor): boolean {
  return !!a.clientContactId;
}

/** Convenience constructor filling optional fields. */
export function makeRole(partial: Partial<Role>): Role {
  return {
    division: partial.division ?? '',
    level: partial.level ?? '',
    od: partial.od ?? false,
    director: partial.director ?? false,
    ...(partial.salesAdmin ? { salesAdmin: true } : {}),
    ...(partial.spvDivisiTambahan && partial.spvDivisiTambahan.length > 0
      ? { spvDivisiTambahan: [...partial.spvDivisiTambahan] }
      : {}),
  };
}

/**
 * isSalesAdmin — layered `sales_admin` (DECISIONS 2026-11-24, feedback Sales
 * Admin 2026-11-18). Kapabilitas SEMPIT, BUKAN level:
 *
 *   - BACA seluruh `clients`, `client_platforms`, `contracts` (cermin arm RLS
 *     `jwt_is_sales_admin()` di ketiga policy SELECT itu);
 *   - TULIS jendela kontrak (`contract.createContract`/`updateContract`) untuk
 *     klien mana pun.
 *
 * TIDAK memberi: approval negosiasi, reassign PIC, edit profil/baseline/target
 * klien, verifikasi Finance, Kinerja Sales, attach/detach Service ke kontrak,
 * data divisi lain, atau apa pun milik OD/Director. Karena itu ia sengaja TIDAK
 * dibaca oleh `isSpv`/`canReadAll`/`canReadDivision` — setiap gerbang yang
 * menghormatinya harus memanggil fungsi ini secara eksplisit.
 */
export function isSalesAdmin(a: Actor): boolean {
  return a.role.salesAdmin === true;
}

/**
 * isSpv — otoritas SE-DIVISI (keputusan 2026-12-15; dulu bernama `isLead`).
 * Directors carry it everywhere. OD does NOT (read-only). Divisi kosong tidak
 * pernah cocok (invarian `jwt_division() <> ''`).
 */
export function isSpv(a: Actor, division: string): boolean {
  if (a.role.director) {
    return true;
  }
  return isSpvOf(a, division);
}

/**
 * spvDivisions — semua divisi yang dicakup SPV (utama + tambahan, keputusan
 * 2026-12-16). Kosong bila level bukan `spv` atau divisi utama kosong.
 * Cermin SQL `jwt_divisions()` untuk aktor ber-level spv.
 */
export function spvDivisions(a: Actor): string[] {
  if (a.role.level !== LevelSpv || a.role.division === '') {
    return [];
  }
  const extra = (a.role.spvDivisiTambahan ?? []).filter((d) => d !== '' && d !== a.role.division);
  return [a.role.division, ...extra];
}

/**
 * isSpvOf — SPV (BUKAN Director) yang mencakup `division`, lewat divisi utama
 * atau divisi tambahan. Pengganti pola `level === spv && role.division === X`.
 */
export function isSpvOf(a: Actor, division: string): boolean {
  return division !== '' && spvDivisions(a).includes(division);
}

/**
 * inDivision — aktor bertindak sebagai anggota `division`: divisi utamanya,
 * atau divisi SPV tambahan (keputusan 2026-12-16: SPV dengan divisi tambahan
 * D = SPV asli D). Pengganti `role.division === X`; untuk aktor tanpa divisi
 * tambahan nilainya IDENTIK dengan kesamaan itu (cermin SQL `x = ANY
 * (jwt_divisions())`).
 */
export function inDivision(a: Actor, division: string): boolean {
  return a.role.division === division || isSpvOf(a, division);
}

/**
 * isTeamLead — aktor ber-level `lead` (cakupan TIM). Tidak memberi apa pun
 * se-divisi; pakai `isTeamLeadOf` untuk gerbang per entitas.
 */
export function isTeamLead(a: Actor): boolean {
  return a.role.level === LevelLead;
}

/**
 * isTeamLeadOf — Lead yang `employeeId`-nya anggota tim aktifnya. Fail-closed
 * bila tim belum dimuat (`teamMemberIds` undefined) atau id kosong.
 */
export function isTeamLeadOf(a: Actor, employeeId: string | null | undefined): boolean {
  if (!isTeamLead(a) || !employeeId) {
    return false;
  }
  return (a.teamMemberIds ?? []).includes(employeeId);
}

/** isTeamLeadOfAny — `isTeamLeadOf` untuk salah satu dari beberapa PIC. */
export function isTeamLeadOfAny(a: Actor, employeeIds: ReadonlyArray<string | null | undefined>): boolean {
  return employeeIds.some((id) => isTeamLeadOf(a, id));
}

/**
 * isStaffOrTeamLead — level `staff` atau `lead`. Keputusan 2026-12-15: Lead
 * melihat/mengerjakan DATANYA SENDIRI persis seperti staff (Lead ⊇ staff),
 * plus anggota tim. Pengganti pola lama `level === staff` pada cabang
 * "milik sendiri" — sebelumnya lead lolos lewat cabang se-divisi; kini cabang
 * itu milik SPV, jadi cabang milik-sendiri wajib menerima lead juga.
 */
export function isStaffOrTeamLead(a: Actor): boolean {
  return a.role.level === LevelStaff || a.role.level === LevelLead;
}

/**
 * hasDivisionLevel — aktor punya level berdivisi yang dikenal (staff, lead,
 * atau spv). Pengganti pola lama `level === staff || level === lead`: SPV
 * tetap anggota divisinya dan mengerjakan pekerjaan staff.
 */
export function hasDivisionLevel(a: Actor): boolean {
  return a.role.level === LevelStaff || a.role.level === LevelLead || a.role.level === LevelSpv;
}

/**
 * canWrite reports whether the actor may perform write actions at all.
 * OD is read-only; a pure-OD account (no division write scope) cannot write.
 * Directors can always write. Staff/Lead write within their scope.
 */
export function canWrite(a: Actor): boolean {
  if (a.role.director) {
    return true;
  }
  // A layered OD with an underlying division account still writes from the
  // division scope; only actions attempted "as OD" are read-only. Here we
  // simply require some division scope to exist.
  return a.role.division !== '';
}

/**
 * canManageAdmin reports whether the actor may manage employees, role mappings
 * and layered roles. Director only.
 */
export function canManageAdmin(a: Actor): boolean {
  return a.role.director;
}

/**
 * Divisi CDPS yang memikul pekerjaan HR. Nilai ini ada di SINI, bukan di
 * `domain/admin.ts`, karena sejak 2026-09-14 ia dipakai DUA modul domain yang
 * tidak saling impor (`admin` untuk mutasi/tambah karyawan, `auth` untuk reset
 * password sementara). Satu salinan di core menghindari keduanya menyimpan
 * jawaban sendiri atas pertanyaan yang sama.
 */
export const HR_DIVISION = 'HR';

/**
 * canManageHr — boleh menjalankan pekerjaan roster HR: mutasi divisi/jabatan,
 * menambah karyawan, dan menyetel password SEMENTARA.
 *
 * Director selalu; selain itu SIAPA PUN di divisi `HR`, staff maupun lead.
 *
 * KENAPA STAFF IKUT, dan ini ketokan pemilik 2026-09-14. Sebelumnya gerbangnya
 * `lead` divisi HR saja. Tim OD MEA berisi tiga orang — satu lead dan DUA
 * staff — dan ketiganya memikul pekerjaan HR yang sama. Selama gerbangnya
 * lead-only, kedua staff itu hanya bisa bekerja lewat akun `director` yang
 * dipinjamkan ke mereka, yang justru memberi akses JAUH lebih luas daripada
 * yang mereka butuhkan (ubah data klien, kontrak, nominal). Melebarkan gerbang
 * sempit ini adalah cara MEMPERSEMPIT akses mereka secara keseluruhan.
 *
 * Yang TIDAK ikut melebar, dan sengaja: `canManageAdmin` (role mapping +
 * layered OD/Director) tetap Director-only. Sejak 2026-12-26 layered SPV/Lead
 * per karyawan memakai gerbang terpisah `canManageLeadershipRoles`. Itu yang menahan eskalasi — lihat
 * `admin.canManageEmployeeAssignment` dan `auth.adminMayManage`.
 */
export function canManageHr(a: Actor): boolean {
  return a.role.director || a.role.division === HR_DIVISION;
}

/**
 * canManageLeadershipRoles — keputusan 2026-12-26: Direktur, layered OD
 * (`role.od`), dan setiap karyawan divisi CDPS utama `HR` (level apa pun)
 * boleh mengelola layered `spv`/`lead` per karyawan dan anggota Tim Lead.
 *
 * TIDAK melebarkan `canManageAdmin`: pemetaan jabatan global serta layered
 * `od`/`director` tetap khusus Direktur. Level SPV/Lead, jabatan HRIS mentah,
 * dan divisi SPV tambahan tidak memberi hak ini.
 */
export function canManageLeadershipRoles(a: Actor): boolean {
  if (isVendorActor(a) || isClientContactActor(a)) return false;
  return a.role.director || a.role.od === true || a.role.division === HR_DIVISION;
}

/** canReadDivision reports read access to a division's data. */
export function canReadDivision(a: Actor, division: string): boolean {
  if (a.role.director || a.role.od) {
    return true;
  }
  return isSpv(a, division);
}

/** canReadAll reports cross-division read access (OD / Director). */
export function canReadAll(a: Actor): boolean {
  return a.role.director || a.role.od;
}

/**
 * The `app_metadata` claim shape injected into the JWT by the GoTrue
 * `custom_access_token_hook` (see migration 20260723071013 §2 `employee_claims`).
 * These five keys are the ONLY authorization inputs the API trusts — they are
 * produced fresh, server-side, from `employees`/`role_mappings`/
 * `employee_layered_roles` on every token issue.
 */
export interface AppMetadataClaims {
  employee_id: string;
  division?: string;
  level?: string;
  od?: boolean;
  director?: boolean;
  /** Layered `sales_admin` (migrasi 20261230010000). */
  sales_admin?: boolean;
  /** Divisi SPV tambahan (migrasi 20270101100000); hanya untuk level spv. */
  spv_divisi_tambahan?: string[];
}

/**
 * actorFromClaims rebuilds an Actor from the JWT `app_metadata` claim. It is the
 * API-side twin of Go's `auth.ResolveActor` and the SQL `employee_claims`
 * function: the same five fields, mapped identically. All three MUST stay in
 * lock-step (see HANDOFF_FASE1_SESI4 §7) — this is the only one exercised at
 * request time, so it is deliberately a pure, unit-tested function.
 *
 * It throws when `employee_id` is absent/empty: a token with no resolved CDPS
 * employee is unauthenticated for our purposes (the hook injects nothing, so
 * every RLS predicate already denies — the handler must reject up front too).
 * Unknown role strings map to empty scope (never elevated), mirroring the SQL
 * `coalesce(..., '')` and Go's `NullString` handling.
 */
export function actorFromClaims(claims: unknown): Actor {
  const m = (claims ?? {}) as Record<string, unknown>;
  const employeeId = typeof m.employee_id === 'string' ? m.employee_id : '';
  if (employeeId === '') {
    throw new Error('permission: app_metadata.employee_id missing — unresolved CDPS actor');
  }
  const division = typeof m.division === 'string' ? m.division : '';
  const rawLevel = typeof m.level === 'string' ? m.level : '';
  // Only the three known levels carry authority; anything else is empty scope.
  const level = rawLevel === LevelLead || rawLevel === LevelStaff || rawLevel === LevelSpv ? rawLevel : '';
  // Divisi SPV tambahan: hanya bermakna untuk spv dengan divisi utama (cermin
  // SQL `jwt_spv_divisi_tambahan()`); selain itu diabaikan, tidak pernah melebar.
  const extra =
    level === LevelSpv && division !== '' && Array.isArray(m.spv_divisi_tambahan)
      ? [...new Set(m.spv_divisi_tambahan.filter((d): d is string => typeof d === 'string' && d !== '' && d !== division))]
      : [];
  return {
    employeeId,
    role: {
      division,
      level,
      od: m.od === true,
      director: m.director === true,
      ...(m.sales_admin === true ? { salesAdmin: true } : {}),
      ...(extra.length > 0 ? { spvDivisiTambahan: extra } : {}),
    },
  };
}

/**
 * actorFromVendorClaims (LT-61) rebuilds a vendor Actor from the JWT
 * `app_metadata` claim on the OTHER branch `custom_access_token_hook` can take
 * (migration 20260903010000): a token resolved against `vendor_accounts`
 * instead of `employees`, carrying only `vendor_id` — never `employee_id`.
 *
 * Throws when `vendor_id` is absent/empty, mirroring `actorFromClaims`'s
 * unresolved-actor handling. Callers try `actorFromClaims` first and fall back
 * to this only when that throws (see apps/api/src/lib/auth.ts requireActor) —
 * a claim with neither key is unauthenticated either way.
 */
export function actorFromVendorClaims(claims: unknown): Actor {
  const m = (claims ?? {}) as Record<string, unknown>;
  const vendorId = typeof m.vendor_id === 'string' ? m.vendor_id : '';
  if (vendorId === '') {
    throw new Error('permission: app_metadata.vendor_id missing — unresolved vendor actor');
  }
  return { employeeId: vendorId, vendorId, role: makeRole({}) };
}

/**
 * actorFromClientContactClaims (M15-C2) rebuilds a Client Portal contact
 * Actor from the JWT `app_metadata` claim on the THIRD branch
 * `custom_access_token_hook` can take (migration 20260905010000): a token
 * resolved against `client_contacts` instead of `employees`/`vendor_accounts`,
 * carrying `client_contact_id` + `client_id` — never `employee_id`/`vendor_id`.
 *
 * Throws when either key is absent/empty, mirroring `actorFromClaims`/
 * `actorFromVendorClaims`'s unresolved-actor handling. Callers try
 * `actorFromClaims` then `actorFromVendorClaims` first and fall back to this
 * only when both throw (see apps/api/src/lib/auth.ts requireActor) — a claim
 * with none of the three keys is unauthenticated either way.
 */
export function actorFromClientContactClaims(claims: unknown): Actor {
  const m = (claims ?? {}) as Record<string, unknown>;
  const clientContactId = typeof m.client_contact_id === 'string' ? m.client_contact_id : '';
  const clientId = typeof m.client_id === 'string' ? m.client_id : '';
  if (clientContactId === '' || clientId === '') {
    throw new Error('permission: app_metadata.client_contact_id/client_id missing — unresolved client-contact actor');
  }
  return { employeeId: clientContactId, clientContactId, clientId, role: makeRole({}) };
}
