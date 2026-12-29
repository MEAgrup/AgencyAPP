/**
 * Tests for the M4 Client Record lock matrix.
 *
 * - Unit: the §4 authorization predicates + the pre-DB gate (empty patch, a
 *   locked/system field, an unauthorized field, a bad value — all reject before
 *   any DB access).
 * - Integration (skipped unless DATABASE_URL is set): the atomic edit + audit
 *   against a migrated Postgres, over a Client Record born from the closing
 *   pipeline. Ids namespaced `ZZ-`; afterEach deletes what it made.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { money, page, permission } from '@cdps/core';
import { createClient, withClaims, type Sql } from '@cdps/db';
import { finance, leads, sales } from './index';
import {
  addPlatform,
  canEditAccountRevisable,
  canEditBaseline,
  canEditProfile,
  canApproveClosure,
  canApproveHold,
  canApproveVoid,
  canRequestClosure,
  canRequestHold,
  canRequestVoid,
  canReassignPic,
  canSetPaymentIntent,
  canVoidService,
  editableFields,
  ForbiddenError,
  requestClosure,
  approveClosure,
  rejectClosure,
  pendingClosureRequests,
  requestHold,
  approveHold,
  rejectHold,
  IncompleteError,
  INTENT_DI_BELAKANG,
  INTENT_LUNAS,
  INTENT_SEBAGIAN,
  INTENT_TERMIN,
  IntentLockedError,
  isEditableField,
  listClients,
  LockedFieldError,
  MSG_INTENT_LOCKED,
  MSG_PLATFORM_TIDAK_VALID,
  MSG_SERVICE_CLOSURE_BRIEFS_INCOMPLETE,
  NotFoundError,
  parseListFilter,
  PLATFORM_VOCAB,
  PlatformDuplicateError,
  PlatformInvalidError,
  pendingVoidRequests,
  requestVoid,
  approveVoid,
  rejectVoid,
  resumeService,
  ServiceStateError,
  setPaymentIntent,
  STATUS_RILIS_DIRILIS,
  STATUS_RILIS_MENUNGGU,
  URUT_TERLAMA,
  type Actor,
  type ClientListFilter,
  type ClientPatch,
  updateClient,
  updatePlatform,
  voidService,
} from './client';

const budi = (): Actor => ({
  employeeId: 'ZZ-BUDI', divisi: 'Sales', role: permission.makeRole({ division: 'Sales', level: 'staff' }),
});
const salesLead = (): Actor => ({
  employeeId: 'ZZ-SLEAD', divisi: 'Sales', role: permission.makeRole({ division: 'Sales', level: 'spv' }),
});
const accountStaff = (): Actor => ({
  employeeId: 'ZZ-AM', divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'staff' }),
});
const accountLead = (): Actor => ({
  employeeId: 'ZZ-ALEAD', divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'spv' }),
});
const od = (): Actor => ({ employeeId: 'ZZ-OD', divisi: 'Management', role: permission.makeRole({ od: true }) });
const director = (): Actor => ({ employeeId: 'ZZ-DIR', divisi: 'Management', role: permission.makeRole({ director: true }) });

// ---------------------------------------------------------------------------
// Unit: lock-matrix authorization predicates (§4).
// ---------------------------------------------------------------------------
describe('lock-matrix predicates', () => {
  it('profile: Account Lead / OD / Director only', () => {
    expect(canEditProfile(accountLead())).toBe(true);
    expect(canEditProfile(od())).toBe(true);
    expect(canEditProfile(director())).toBe(true);
    expect(canEditProfile(accountStaff())).toBe(false);
    expect(canEditProfile(budi())).toBe(false);
  });
  it('GMV baseline: OD / Director only', () => {
    expect(canEditBaseline(od())).toBe(true);
    expect(canEditBaseline(director())).toBe(true);
    expect(canEditBaseline(accountLead())).toBe(false);
  });
  it('Target GMV / Marketing Budget: any Account or Director', () => {
    expect(canEditAccountRevisable(accountStaff())).toBe(true);
    expect(canEditAccountRevisable(accountLead())).toBe(true);
    expect(canEditAccountRevisable(director())).toBe(true);
    expect(canEditAccountRevisable(budi())).toBe(false);
    expect(canEditAccountRevisable(od())).toBe(false);
  });
  it('PIC reassign: Sales Lead / Director only', () => {
    expect(canReassignPic(salesLead())).toBe(true);
    expect(canReassignPic(director())).toBe(true);
    expect(canReassignPic(budi())).toBe(false);
    expect(canReassignPic(accountLead())).toBe(false);
  });
  it('Void Service: SPV/Account Lead / Director only', () => {
    expect(canVoidService(accountLead())).toBe(true);
    expect(canVoidService(director())).toBe(true);
    expect(canVoidService(accountStaff())).toBe(false);
    expect(canVoidService(budi())).toBe(false);
  });
  it('Hold Service (T-2b): request = owner AM / lead / Director; approve = lead / Director', () => {
    // Request: owning AM (staff) yes, a non-owner staff no, lead/Director yes.
    expect(canRequestHold(accountStaff(), 'ZZ-AM')).toBe(true); // accountStaff employeeId = ZZ-AM (owner)
    expect(canRequestHold(accountStaff(), 'ZZ-SOMEONE')).toBe(false); // not the owner
    expect(canRequestHold(accountLead(), 'ZZ-AM')).toBe(true);
    expect(canRequestHold(director(), 'ZZ-AM')).toBe(true);
    expect(canRequestHold(budi(), 'ZZ-AM')).toBe(false); // Sales cannot
    // Approve: Head of Account (lead) / Director only.
    expect(canApproveHold(accountLead())).toBe(true);
    expect(canApproveHold(director())).toBe(true);
    expect(canApproveHold(accountStaff())).toBe(false);
    expect(canApproveHold(budi())).toBe(false);
  });
  it('Void Service (T-2d): request = owner AM / lead / Director; approve = Head of Account (lead) / Director', () => {
    // Identical shape to canRequestHold/canApproveHold.
    expect(canRequestVoid(accountStaff(), 'ZZ-AM')).toBe(true);
    expect(canRequestVoid(accountStaff(), 'ZZ-SOMEONE')).toBe(false);
    expect(canRequestVoid(accountLead(), 'ZZ-AM')).toBe(true);
    expect(canRequestVoid(director(), 'ZZ-AM')).toBe(true);
    expect(canRequestVoid(budi(), 'ZZ-AM')).toBe(false);
    expect(canApproveVoid(accountLead())).toBe(true);
    expect(canApproveVoid(director())).toBe(true);
    expect(canApproveVoid(accountStaff())).toBe(false);
    expect(canApproveVoid(budi())).toBe(false);
  });
});

describe('field registry', () => {
  it('exposes the ten editable fields and rejects locked/system ones', () => {
    expect(editableFields()).toContain('targetGmv');
    expect(editableFields()).toHaveLength(10);
    expect(isEditableField('targetGmv')).toBe(true);
    expect(isEditableField('totalSales')).toBe(false);
    expect(isEditableField('clientId')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Unit: pre-DB gate (no DB).
// ---------------------------------------------------------------------------
describe('updateClient gate (no DB)', () => {
  const noSql = null as unknown as Sql;

  it('rejects an empty patch', async () => {
    await expect(updateClient(noSql, accountLead(), 'CLI-x', {})).rejects.toBeInstanceOf(IncompleteError);
  });
  it('rejects a locked / system field (not in the registry)', async () => {
    await expect(updateClient(noSql, director(), 'CLI-x', { totalSales: '1' } as unknown as ClientPatch))
      .rejects.toBeInstanceOf(LockedFieldError);
  });
  it('rejects a field the role may not edit', async () => {
    await expect(updateClient(noSql, accountStaff(), 'CLI-x', { toko: 'X' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateClient(noSql, budi(), 'CLI-x', { targetGmv: '1000' })).rejects.toBeInstanceOf(ForbiddenError);
  });
  it('rejects a bad value (empty string / unparseable money)', async () => {
    await expect(updateClient(noSql, accountLead(), 'CLI-x', { toko: '  ' })).rejects.toBeInstanceOf(IncompleteError);
    await expect(updateClient(noSql, accountStaff(), 'CLI-x', { targetGmv: 'abc' })).rejects.toBeInstanceOf(IncompleteError);
  });
});

describe('platform gate (no DB)', () => {
  const noSql = null as unknown as Sql;

  it('addPlatform: profile authority + mandatory platform + valid date', async () => {
    await expect(addPlatform(noSql, budi(), 'CLI-x', { platform: 'Shopee' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addPlatform(noSql, accountLead(), 'CLI-x', { platform: '  ' })).rejects.toBeInstanceOf(IncompleteError);
    await expect(addPlatform(noSql, accountLead(), 'CLI-x', { platform: 'Shopee', managedSince: '01-2026' }))
      .rejects.toBeInstanceOf(IncompleteError);
  });

  // O77 — gerbang kosakata. Tanpa ini, nilai di luar daftar lolos domain dan
  // baru mati di CHECK `ck_client_platforms_platform` sebagai SQLSTATE 23514:
  // 500 berpesan Postgres, bukan 400 berpesan BI (aturan rumah #5).
  it('addPlatform: platform di luar PLATFORM_VOCAB ditolak dengan pesan BI, bukan dilempar ke CHECK DB', async () => {
    // 'Blibli' sempat ada di CHECK (sebelum O77 ditutup) tapi TIDAK PERNAH di
    // M0 §4.3 — sekarang di luar kosakata, persis pilihan yang dulu diterima
    // CHECK tapi tak terjangkau dropdown.
    await expect(addPlatform(noSql, accountLead(), 'CLI-x', { platform: 'Blibli' }))
      .rejects.toBeInstanceOf(PlatformInvalidError);
    await expect(addPlatform(noSql, accountLead(), 'CLI-x', { platform: 'Bukalapak' }))
      .rejects.toBeInstanceOf(PlatformInvalidError);
    // Pencocokan persis: casing dan spasi bukan urusan penebak.
    await expect(addPlatform(noSql, accountLead(), 'CLI-x', { platform: 'shopee' }))
      .rejects.toBeInstanceOf(PlatformInvalidError);
    await expect(addPlatform(noSql, accountLead(), 'CLI-x', { platform: 'Blibli' }))
      .rejects.toThrow(MSG_PLATFORM_TIDAK_VALID);
    // Gerbang kosakata dilewati untuk nilai sah — yang gagal berikutnya adalah
    // tanggal, membuktikan penolakan di atas memang dari kosakata, bukan efek
    // samping `noSql`.
    for (const p of PLATFORM_VOCAB) {
      await expect(addPlatform(noSql, accountLead(), 'CLI-x', { platform: p, managedSince: '01-2026' }))
        .rejects.toBeInstanceOf(IncompleteError);
    }
  });

  it('PLATFORM_VOCAB = kosakata CHECK ck_client_platforms_platform (O77 ditutup — Others, bukan Blibli)', () => {
    expect([...PLATFORM_VOCAB]).toEqual(['Shopee', 'TikTok Shop', 'Tokopedia', 'Lazada', 'Others']);
  });

  it('updatePlatform: profile authority + at least one field', async () => {
    await expect(updatePlatform(noSql, budi(), 'CLI-x', 1, { active: false })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updatePlatform(noSql, accountLead(), 'CLI-x', 1, {})).rejects.toBeInstanceOf(IncompleteError);
  });

  it('voidService: Account-Lead authority + mandatory reason', async () => {
    await expect(voidService(noSql, budi(), 'SVC-x', 'salah input')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(voidService(noSql, accountStaff(), 'SVC-x', 'salah input')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(voidService(noSql, accountLead(), 'SVC-x', '  ')).rejects.toBeInstanceOf(IncompleteError);
  });
});

// ---------------------------------------------------------------------------
// Unit: payment-intent handoff authority + option validation (M4 §5).
// ---------------------------------------------------------------------------
describe('payment-intent authority (§5 Flow 1)', () => {
  it('the client PIC (identity) or a Director — never another salesperson', () => {
    expect(canSetPaymentIntent(budi(), 'ZZ-BUDI')).toBe(true);
    expect(canSetPaymentIntent(director(), 'ZZ-BUDI')).toBe(true);
    // Another Sales staff, and a Sales LEAD who is not this client's PIC: denied.
    // §5 Flow 1 names "the Sales PIC", and §4 treats Sales PIC / Sales Lead as
    // separate authorities — so this is identity, not level (W1-13).
    expect(canSetPaymentIntent(budi(), 'ZZ-OTHER')).toBe(false);
    expect(canSetPaymentIntent(salesLead(), 'ZZ-BUDI')).toBe(false);
    // Other divisions, and read-only OD, are denied even for their "own" id.
    expect(canSetPaymentIntent(accountStaff(), 'ZZ-AM')).toBe(false);
    expect(canSetPaymentIntent(accountLead(), 'ZZ-ALEAD')).toBe(false);
    expect(canSetPaymentIntent(od(), 'ZZ-OD')).toBe(false);
  });

  it('rejects a scheme outside the four §5 Rule 2 options before touching the DB', async () => {
    const noSql = null as unknown as Sql;
    for (const bad of ['', '  ', 'Termin', '[Bayar Sebulan Sekali]', '[Lunas]']) {
      await expect(setPaymentIntent(noSql, budi(), 'CLI-x', bad)).rejects.toBeInstanceOf(IncompleteError);
    }
  });

  it('the four options are exactly the M5 scheme strings (no drift between modules)', () => {
    expect([INTENT_LUNAS, INTENT_SEBAGIAN, INTENT_TERMIN, INTENT_DI_BELAKANG]).toEqual([
      finance.SCHEME_LUNAS, finance.SCHEME_SEBAGIAN, finance.SCHEME_TERMIN, finance.SCHEME_DI_BELAKANG,
    ]);
  });
});

// ---------------------------------------------------------------------------
// Integration (real Postgres).
// ---------------------------------------------------------------------------
describe('canApproveClosure (2026-12-29: SPV Account)', () => {
  const aktor = (r: Partial<permission.Role>, extra: Partial<Actor> = {}): Actor =>
    ({ employeeId: 'ZZ-X', role: permission.makeRole(r), ...extra });
  it('SPV Account, SPV yang merangkap Account, dan Director boleh', () => {
    expect(canApproveClosure(accountLead())).toBe(true);
    expect(canApproveClosure(aktor({ division: 'Ads', level: 'spv', spvDivisiTambahan: ['Account'] }))).toBe(true);
    expect(canApproveClosure(director())).toBe(true);
  });
  it('staff, Lead tim, SPV divisi lain, dan OD tidak boleh', () => {
    const lead = aktor({ division: 'Account', level: 'lead' }, { teamMemberIds: ['ZZ-AM'] });
    expect(canRequestClosure(lead, 'ZZ-AM')).toBe(true);
    for (const a of [accountStaff(), lead, salesLead(), budi(), od(), aktor({ level: 'spv' })]) {
      expect(canApproveClosure(a)).toBe(false);
    }
  });
});

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);

let sql: Sql;
if (URL) {
  sql = createClient(URL);
}

let seq = 0;
const uniquePhone = (): string => `0815${String(Date.now()).slice(-6)}${String(seq++).padStart(3, '0')}`;
const uniqueSvc = (): string => `SVC-ZZ-M4-${seq++}`;

/**
 * Highest `audit_log` / `notifications` id BEFORE the action under test, so a
 * count can be scoped to "rows this test just wrote".
 *
 * WHY THIS IS NEEDED (same reasoning as `auditWatermark` in admin.test.ts).
 * `audit_log` is append-only by design — house rule #3, enforced by a
 * `forbid_mutation` trigger that blocks DELETE — so `afterEach` cannot clean
 * it. The synthetic ids here (`SVC-HOLD-n`, `SVC-CLOSE-n`) come from a
 * module-level `seq` that RESTARTS at 0 every process, while `afterEach` drops
 * the `services` rows that used them. The id is therefore reused by the next
 * run, its service row is gone, but its audit and notification rows are not.
 * Counting by `entity_id` alone then passes on a freshly rebuilt database and
 * fails on every run after it (`expected 5 to be 1`) — a phantom failure that
 * says nothing about the code under test. Scope the count instead.
 */
const auditWatermark = async (): Promise<string> =>
  (await sql<{ max: string }[]>`select coalesce(max(id), 0)::text as max from audit_log`)[0].max;
const notifWatermark = async (): Promise<string> =>
  (await sql<{ max: string }[]>`select coalesce(max(id), 0)::text as max from notifications`)[0].max;

/** Close a deal (Budi solo, Lunas) and return the born client id. */
async function closedClient(): Promise<string> {
  const svc = uniqueSvc();
  await sql`insert into master_services (id, created_by) values (${svc}, 'ZZ-ADMIN')`;
  await sql`
    insert into master_service_versions
      (service_id, version_no, name, standard_price, commission_rule, active, effective_from, pricing_mode, created_by)
    values (${svc}, 1, ${'Svc ' + svc}, '9000000.00', '10% of standard price', true, '2020-01-01', 'flat', 'ZZ-ADMIN')`;
  const { attempt } = await leads.register(sql, budi(), { leadName: 'Alpha Digital', phoneNumber: uniquePhone() });
  await sales.markContacted(sql, budi(), attempt.id);
  await sales.submitQualifiedForm(sql, budi(), attempt.id, {
    namaPic: 'Ibu Alpha', toko: 'Alpha Digital', kota: 'Jakarta', linkToko: 'https://shopee/alpha',
    kategori: 'Fashion', platform: 'Shopee', gmvBaseline: '50000000', targetGmv: '80000000',
    services: [{ masterServiceId: svc, quantity: 1 }],
  });
  await sales.submitNegotiation(sql, budi(), attempt.id, [], true);
  const res = await sales.close(sql, budi(), attempt.id, {
    contractAttachment: 'https://drive/spk-test.pdf',
    catatanClosing: 'Catatan closing test',
    parties: { primarySalespersonId: 'ZZ-BUDI', allocations: [{ salespersonId: 'ZZ-BUDI', basisPoints: 10000 }] },
    paymentScheme: sales.PAYMENT_SCHEME_LUNAS,
  });
  return res.clientId;
}

afterAll(async () => {
  if (sql) await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`delete from briefs where created_by like 'ZZ-%'`;
  // Verifications reference both transactions and installments — clear them first
  // or the deletes below trip the FKs.
  await sql`delete from payment_verifications where created_by like 'ZZ-%'`;
  await sql`delete from installments where created_by like 'ZZ-%'`;
  await sql`delete from transactions where created_by like 'ZZ-%'`;
  await sql`delete from services where created_by like 'ZZ-%'`;
  await sql`delete from client_platforms where created_by like 'ZZ-%'`;
  await sql`delete from client_sales_allocations where created_by like 'ZZ-%'`;
  await sql`delete from contracts where created_by like 'ZZ-%'`;
  await sql`delete from clients where created_by like 'ZZ-%'`;
  await sql`delete from negotiation_proposal_lines where created_by like 'ZZ-%'`;
  await sql`delete from negotiation_proposals where created_by like 'ZZ-%'`;
  await sql`delete from qualified_form_services where created_by like 'ZZ-%'`;
  await sql`delete from qualified_forms where created_by like 'ZZ-%'`;
  await sql`delete from prospect_attempts where created_by like 'ZZ-%'`;
  await sql`delete from leads where created_by like 'ZZ-%'`;
  await sql`delete from master_service_versions where created_by like 'ZZ-%'`;
  await sql`delete from master_services where created_by like 'ZZ-%'`;
});

describeDb('updateClient (lock matrix, M4 §4)', () => {
  const field = async (clientId: string, col: string): Promise<string | null> =>
    (await sql<Record<string, string | null>[]>`select ${sql(col)} as v from clients where id = ${clientId}`)[0].v as string | null;

  it('Account Lead corrects a profile field, logged before→after', async () => {
    const id = await closedClient();
    await updateClient(sql, accountLead(), id, { toko: 'Alpha Digital (koreksi)' });
    expect(await field(id, 'toko')).toBe('Alpha Digital (koreksi)');

    const audit = await sql<{ before_json: { value: string }; after_json: { value: string } }[]>`
      select before_json, after_json from audit_log
      where entity_id = ${id} and action = 'client_field_edited' order by id desc limit 1`;
    expect(audit[0].before_json.value).toBe('Alpha Digital');
    expect(audit[0].after_json.value).toBe('Alpha Digital (koreksi)');
  });

  it('Account (staff) revises Target GMV + Marketing Budget', async () => {
    const id = await closedClient();
    await updateClient(sql, accountStaff(), id, { targetGmv: '120000000', marketingBudget: '15000000' });
    expect(await field(id, 'target_gmv')).toBe('120000000.00');
    expect(await field(id, 'marketing_budget')).toBe('15000000.00');
  });

  it('only OD/Director may correct the GMV baseline', async () => {
    const id = await closedClient();
    await expect(updateClient(sql, accountLead(), id, { gmvBaseline: '60000000' })).rejects.toBeInstanceOf(ForbiddenError);
    await updateClient(sql, od(), id, { gmvBaseline: '60000000' });
    expect(await field(id, 'gmv_baseline')).toBe('60000000.00');
  });

  it('Sales Lead reassigns the Sales PIC + Commission PIC', async () => {
    const id = await closedClient();
    await updateClient(sql, salesLead(), id, { salesPicId: 'ZZ-NEWSALES', commissionPaymentPicId: 'ZZ-NEWSALES' });
    expect(await field(id, 'sales_pic_id')).toBe('ZZ-NEWSALES');
    expect(await field(id, 'commission_payment_pic_id')).toBe('ZZ-NEWSALES');
  });

  it('a Sales staff cannot edit a profile field (locked after Qualified)', async () => {
    const id = await closedClient();
    await expect(updateClient(sql, budi(), id, { toko: 'X' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await field(id, 'toko')).toBe('Alpha Digital'); // unchanged
  });

  it('an unauthorized field in a multi-field patch rolls back the whole edit', async () => {
    const id = await closedClient();
    // accountStaff may edit targetGmv but NOT toko → the whole patch is rejected.
    await expect(updateClient(sql, accountStaff(), id, { targetGmv: '120000000', toko: 'X' }))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect(await field(id, 'target_gmv')).toBe('80000000.00'); // unchanged (atomic)
  });

  it('404s on an unknown client', async () => {
    await expect(updateClient(sql, accountLead(), 'CLI-000000-0000', { toko: 'X' }))
      .rejects.toBeInstanceOf(NotFoundError);
  });
});

describeDb('Platform List (M4 §3/§4)', () => {
  const primaryPlatformId = async (clientId: string): Promise<number> =>
    Number((await sql<{ id: string }[]>`select id from client_platforms where client_id = ${clientId} order by id limit 1`)[0].id);

  it('Account Lead adds a platform (born active), logged; appears on the record', async () => {
    const id = await closedClient();
    const pid = await addPlatform(sql, accountLead(), id, { platform: 'TikTok Shop', storeLink: 'https://tokopedia/x', managedSince: '2026-05-01' });
    expect(pid).toBeGreaterThan(0);

    const rows = await sql<{ platform: string; active: boolean }[]>`
      select platform, active from client_platforms where client_id = ${id} order by id`;
    expect(rows.map((r) => r.platform)).toEqual(['Shopee', 'TikTok Shop']);
    expect(rows[1].active).toBe(true);

    const audit = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_id = ${id} and action = 'platform_added'`;
    expect(audit[0].n).toBe(1);
  });

  it('a Sales staff cannot add a platform', async () => {
    const id = await closedClient();
    await expect(addPlatform(sql, budi(), id, { platform: 'Lazada' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('OD deactivates a platform (removal from the list, not a delete), logged', async () => {
    const id = await closedClient();
    const pid = await primaryPlatformId(id);
    await updatePlatform(sql, od(), id, pid, { active: false });

    const row = await sql<{ active: boolean }[]>`select active from client_platforms where id = ${pid}`;
    expect(row[0].active).toBe(false); // row still exists

    const audit = await sql<{ before_json: { active: boolean }; after_json: { active: boolean } }[]>`
      select before_json, after_json from audit_log
      where entity_id = ${id} and action = 'platform_updated' order by id desc limit 1`;
    expect(audit[0].before_json.active).toBe(true);
    expect(audit[0].after_json.active).toBe(false);
  });

  it('corrects a store link', async () => {
    const id = await closedClient();
    const pid = await primaryPlatformId(id);
    await updatePlatform(sql, accountLead(), id, pid, { storeLink: 'https://shopee/alpha-baru' });
    const row = await sql<{ store_link: string | null }[]>`select store_link from client_platforms where id = ${pid}`;
    expect(row[0].store_link).toBe('https://shopee/alpha-baru');
  });

  it('404s updating a platform that does not belong to the client', async () => {
    const id = await closedClient();
    await expect(updatePlatform(sql, accountLead(), id, 99999999, { active: false }))
      .rejects.toBeInstanceOf(NotFoundError);
  });

  // PX-M2a §4b — one active platform row per (client, platform). Ketokan Hans +
  // Nerissa 2026-09-12: "kunci sekarang, bersihkan kemudian" — enforced in the
  // domain (client_platforms cannot carry a NOT VALID unique index yet, live has
  // duplicate rows already; see docs/DECISIONS.md).
  it('rejects a second ACTIVE platform row for a platform the client already has', async () => {
    const id = await closedClient(); // born with an active 'Shopee' row
    await expect(addPlatform(sql, accountLead(), id, { platform: 'Shopee' }))
      .rejects.toBeInstanceOf(PlatformDuplicateError);
  });

  it('allows a second platform row once the first is deactivated (not a live duplicate)', async () => {
    const id = await closedClient();
    const pid = await primaryPlatformId(id);
    await updatePlatform(sql, accountLead(), id, pid, { active: false });
    const newPid = await addPlatform(sql, accountLead(), id, { platform: 'Shopee' });
    expect(newPid).toBeGreaterThan(0);
  });
});

describeDb('voidService (M4-OA-5)', () => {
  const serviceOf = async (clientId: string): Promise<string> =>
    (await sql<{ id: string }[]>`select id from services where client_id = ${clientId} limit 1`)[0].id;
  const transactionOf = async (clientId: string): Promise<string> =>
    (await sql<{ id: string }[]>`select id from transactions where client_id = ${clientId} limit 1`)[0].id;

  /** Seed a Brief on a service at `status` (stub table, brief_task machine). */
  async function seedBrief(serviceId: string, status: string, n: number): Promise<string> {
    const id = `BRF-ZZ-${seq++}-${n}`;
    await sql`insert into briefs (id, service_id, title, status, created_by) values (${id}, ${serviceId}, ${'Brief ' + n}, ${status}, 'ZZ-ADMIN')`;
    return id;
  }

  it('voids a Service and cascade-cancels child Briefs not yet [Approved]', async () => {
    const clientId = await closedClient();
    const svc = await serviceOf(clientId);
    const todo = await seedBrief(svc, '[To Do]', 1);
    const done = await seedBrief(svc, '[Approved]', 2);

    const res = await voidService(sql, accountLead(), svc, 'salah input layanan');
    expect(res.voidedBriefs).toEqual([todo]);
    // The [Approved] brief is REPORTED, not silently dropped: "what did this void
    // not undo" is what the actor needs to see afterwards (Go's SkippedApproved).
    expect(res.skippedApprovedBriefs).toEqual([done]);

    const svcRow = await sql<{ status: string }[]>`select status from services where id = ${svc}`;
    expect(svcRow[0].status).toBe('[Cancelled — Service Voided]');
    const todoRow = await sql<{ status: string }[]>`select status from briefs where id = ${todo}`;
    expect(todoRow[0].status).toBe('[Cancelled — Service Voided]');
    const doneRow = await sql<{ status: string }[]>`select status from briefs where id = ${done}`;
    expect(doneRow[0].status).toBe('[Approved]'); // Approved brief untouched

    const audit = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_id = ${svc} and action = 'service_voided'`;
    expect(audit[0].n).toBe(1);

    // Both lists are recorded in the immutable trail, so the report is
    // reconstructible from the log alone (house rule #3/#4).
    const [row] = await sql<{ after_json: { voided_briefs: string[]; skipped_approved_briefs: string[] } }[]>`
      select after_json from audit_log
      where entity_id = ${svc} and action = 'service_voided'`;
    expect(row.after_json.voided_briefs).toEqual([todo]);
    expect(row.after_json.skipped_approved_briefs).toEqual([done]);
  });

  it('a voided Service is excluded from commission achievement (still-immutable total)', async () => {
    const clientId = await closedClient();
    const trx = await transactionOf(clientId);
    const svc = await serviceOf(clientId);

    const before = await finance.commissionAchievement(sql, trx);
    expect(money.parse(before.totalDealCommission)).toBe(money.parse('900000')); // 10% of 9.000.000

    await voidService(sql, accountLead(), svc, 'salah input');
    const after = await finance.commissionAchievement(sql, trx);
    expect(money.parse(after.totalDealCommission)).toBe(0n); // voided service excluded

    // The Transaction total stays immutable.
    const t = await sql<{ total_agreed_value: string }[]>`select total_agreed_value from transactions where id = ${trx}`;
    expect(money.parse(t[0].total_agreed_value)).toBe(money.parse('9000000'));
  });

  it('cannot re-void an already-voided Service, and rejects non-Account-Lead', async () => {
    const clientId = await closedClient();
    const svc = await serviceOf(clientId);
    await expect(voidService(sql, budi(), svc, 'x')).rejects.toBeInstanceOf(ForbiddenError);
    await voidService(sql, accountLead(), svc, 'x');
    await expect(voidService(sql, accountLead(), svc, 'lagi')).rejects.toBeInstanceOf(LockedFieldError);
  });

  it('404s on an unknown service', async () => {
    await expect(voidService(sql, accountLead(), 'SVC-000000-0000', 'x')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describeDb('Hold Service two-step (T-2b / RM-2)', () => {
  const serviceOf = async (clientId: string): Promise<string> =>
    (await sql<{ id: string }[]>`select id from services where client_id = ${clientId} limit 1`)[0].id;
  const statusOf = async (svc: string): Promise<string> =>
    (await sql<{ status: string }[]>`select status from services where id = ${svc}`)[0].status;

  /** A fresh [In Execution] service on the client, whose AM is set to ZZ-AM (the accountStaff owner). */
  async function inExecService(clientId: string): Promise<string> {
    await sql`update clients set assigned_am_id = 'ZZ-AM' where id = ${clientId}`;
    const id = `SVC-HOLD-${seq++}`;
    await sql`insert into services (id, client_id, master_service_id, master_version_no, name,
        standard_price, commission_rule, status, requires_strategy_plan, created_by)
      values (${id}, ${clientId}, 'MSV-X', 1, 'Full Mgmt', '10000000.00', 'rule', '[In Execution]', false, 'ZZ-ADMIN')`;
    return id;
  }

  it('AM requests → [Hold Requested]: owner gate + mandatory reason + audit + notif to Head', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    // Sales cannot request; reason mandatory.
    await expect(requestHold(sql, budi(), svc, 'jeda')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requestHold(sql, accountStaff(), svc, '   ')).rejects.toBeInstanceOf(IncompleteError);
    // Owning AM (ZZ-AM) requests.
    await requestHold(sql, accountStaff(), svc, 'klien minta jeda');
    expect(await statusOf(svc)).toBe('[Hold Requested]');
    const audit = await sql<{ after_json: { reason: string; status: string } }[]>`
      select after_json from audit_log where entity_id = ${svc} and action = 'service_hold_requested' order by id desc limit 1`;
    expect(audit[0].after_json.status).toBe('[Hold Requested]');
    expect(audit[0].after_json.reason).toBe('klien minta jeda');
  });

  it('Head approves [Hold Requested] → [On Hold]; staff cannot approve; notifies owner AM', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await requestHold(sql, accountStaff(), svc, 'jeda');
    await expect(approveHold(sql, accountStaff(), svc)).rejects.toBeInstanceOf(ForbiddenError);
    const awm = await auditWatermark();
    const nwm = await notifWatermark();
    await approveHold(sql, accountLead(), svc);
    expect(await statusOf(svc)).toBe('[On Hold]');
    const audit = await sql<{ n: string }[]>`
      select count(*) as n from audit_log
       where id > ${awm} and entity_id = ${svc} and action = 'service_held'`;
    expect(Number(audit[0].n)).toBe(1);
    // Notif to the owning AM (explicit recipient ZZ-AM) — deterministic.
    const notif = await sql<{ n: string }[]>`
      select count(*) as n from notifications
       where id > ${nwm} and entity_id = ${svc}
         and event_type = 'service_held' and recipient_employee_id = 'ZZ-AM'`;
    expect(Number(notif[0].n)).toBe(1);
  });

  it('Head rejects [Hold Requested] → [In Execution]', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await requestHold(sql, accountStaff(), svc, 'jeda');
    await rejectHold(sql, director(), svc, 'belum perlu');
    expect(await statusOf(svc)).toBe('[In Execution]');
  });

  it('resume returns [On Hold] → [In Execution]; wrong-state moves rejected (409)', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    // Approve without a request is a wrong-state error; resume before hold too.
    await expect(approveHold(sql, accountLead(), svc)).rejects.toBeInstanceOf(ServiceStateError);
    await expect(resumeService(sql, accountLead(), svc, '')).rejects.toBeInstanceOf(ServiceStateError);
    await requestHold(sql, accountStaff(), svc, 'jeda');
    await approveHold(sql, accountLead(), svc);
    await resumeService(sql, director(), svc, '');
    expect(await statusOf(svc)).toBe('[In Execution]');
  });

  it('a fresh [Awaiting Onboarding] service cannot be requested for hold (409)', async () => {
    const clientId = await closedClient();
    const svc = await serviceOf(clientId); // [Awaiting Onboarding]
    await sql`update clients set assigned_am_id = 'ZZ-AM' where id = ${clientId}`;
    await expect(requestHold(sql, accountStaff(), svc, 'x')).rejects.toBeInstanceOf(ServiceStateError);
  });

  it('hold does NOT cascade to child Briefs', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    const brief = `BRF-HOLD-${seq++}`;
    await sql`insert into briefs (id, service_id, title, status, created_by)
      values (${brief}, ${svc}, 'Brief hold', '[To Do]', 'ZZ-ADMIN')`;
    await requestHold(sql, accountStaff(), svc, 'jeda');
    await approveHold(sql, accountLead(), svc);
    const b = await sql<{ status: string }[]>`select status from briefs where id = ${brief}`;
    expect(b[0].status).toBe('[To Do]'); // untouched by the hold
  });
});

describeDb('Void Service two-step (T-2d, docs/DECISIONS.md 2026-09-28)', () => {
  const serviceOf = async (clientId: string): Promise<string> =>
    (await sql<{ id: string }[]>`select id from services where client_id = ${clientId} limit 1`)[0].id;
  const statusOf = async (svc: string): Promise<string> =>
    (await sql<{ status: string }[]>`select status from services where id = ${svc}`)[0].status;

  /** A fresh [In Execution] service on the client, whose AM is set to ZZ-AM (the accountStaff owner). */
  async function inExecService(clientId: string): Promise<string> {
    await sql`update clients set assigned_am_id = 'ZZ-AM' where id = ${clientId}`;
    const id = `SVC-VOID-${seq++}`;
    await sql`insert into services (id, client_id, master_service_id, master_version_no, name,
        standard_price, commission_rule, status, requires_strategy_plan, created_by)
      values (${id}, ${clientId}, 'MSV-X', 1, 'Full Mgmt', '10000000.00', 'rule', '[In Execution]', false, 'ZZ-ADMIN')`;
    return id;
  }

  /** Seed a Brief on a service at `status` (stub table, brief_task machine). */
  async function seedBrief(serviceId: string, status: string, n: number): Promise<string> {
    const id = `BRF-VOID-${seq++}-${n}`;
    await sql`insert into briefs (id, service_id, title, status, created_by) values (${id}, ${serviceId}, ${'Brief ' + n}, ${status}, 'ZZ-ADMIN')`;
    return id;
  }

  it('staff requests → [Void Requested]: owner gate + mandatory reason + audit (before_json origin) + notif to Head', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await expect(requestVoid(sql, budi(), svc, 'salah input')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requestVoid(sql, accountStaff(), svc, '   ')).rejects.toBeInstanceOf(IncompleteError);
    await requestVoid(sql, accountStaff(), svc, 'klien batal jasa');
    expect(await statusOf(svc)).toBe('[Void Requested]');
    const audit = await sql<{ after_json: { reason: string; status: string }; before_json: { status: string } }[]>`
      select after_json, before_json from audit_log
       where entity_id = ${svc} and action = 'service_void_requested' order by id desc limit 1`;
    expect(audit[0].after_json.status).toBe('[Void Requested]');
    expect(audit[0].after_json.reason).toBe('klien batal jasa');
    // The origin `rejectVoid` will later read back to recover its target.
    expect(audit[0].before_json.status).toBe('[In Execution]');
  });

  it('only [In Execution] / [On Hold] may be requested for void — the three pre-execution states (and terminal states) cannot', async () => {
    const clientId = await closedClient();
    const svc = await serviceOf(clientId); // born [Awaiting Onboarding]
    await sql`update clients set assigned_am_id = 'ZZ-AM' where id = ${clientId}`;
    for (const bad of ['[Awaiting Onboarding]', '[Strategy Approved]', '[Briefed]', 'Done', '[Cancelled — Service Voided]']) {
      await sql`update services set status = ${bad} where id = ${svc}`;
      await expect(requestVoid(sql, accountStaff(), svc, 'x')).rejects.toBeInstanceOf(ServiceStateError);
    }
  });

  it('Head approves [Void Requested] → Voided; staff cannot approve; cascades child Briefs (skips [Approved]); notifies owner AM', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    const todo = await seedBrief(svc, '[To Do]', 1);
    const done = await seedBrief(svc, '[Approved]', 2);
    await requestVoid(sql, accountStaff(), svc, 'batal');
    await expect(approveVoid(sql, accountStaff(), svc)).rejects.toBeInstanceOf(ForbiddenError);
    const awm = await auditWatermark();
    const nwm = await notifWatermark();
    const res = await approveVoid(sql, accountLead(), svc);
    expect(await statusOf(svc)).toBe('[Cancelled — Service Voided]');
    expect(res.voidedBriefs).toEqual([todo]);
    expect(res.skippedApprovedBriefs).toEqual([done]);
    const todoRow = await sql<{ status: string }[]>`select status from briefs where id = ${todo}`;
    expect(todoRow[0].status).toBe('[Cancelled — Service Voided]');
    const doneRow = await sql<{ status: string }[]>`select status from briefs where id = ${done}`;
    expect(doneRow[0].status).toBe('[Approved]'); // untouched, same as voidService's cascade
    const audit = await sql<{ n: string }[]>`
      select count(*) as n from audit_log
       where id > ${awm} and entity_id = ${svc} and action = 'service_voided'`;
    expect(Number(audit[0].n)).toBe(1);
    const notif = await sql<{ n: string }[]>`
      select count(*) as n from notifications
       where id > ${nwm} and entity_id = ${svc}
         and event_type = 'service_voided' and recipient_employee_id = 'ZZ-AM'`;
    expect(Number(notif[0].n)).toBe(1);
  });

  it('approve/reject require [Void Requested] (409 otherwise)', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await expect(approveVoid(sql, accountLead(), svc)).rejects.toBeInstanceOf(ServiceStateError);
    await expect(rejectVoid(sql, accountLead(), svc, '')).rejects.toBeInstanceOf(ServiceStateError);
  });

  it('rejectVoid: permission gate (staff cannot reject)', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await requestVoid(sql, accountStaff(), svc, 'batal');
    await expect(rejectVoid(sql, accountStaff(), svc, 'x')).rejects.toBeInstanceOf(ForbiddenError);
  });

  // --- THE critical multi-origin correctness tests: prove rejectVoid recovers
  // the REAL origin from the audit-log lookback rather than defaulting to one
  // fixed state. [Void Requested] pools requests from TWO different origins —
  // a reject that silently always landed on [In Execution] would pass every
  // OTHER test in this file yet corrupt every rejected On-Hold void in
  // production, so these two are checked in opposite directions.

  it('rejectVoid recovers [In Execution] when that was the origin', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await requestVoid(sql, accountStaff(), svc, 'batal jasa');
    expect(await statusOf(svc)).toBe('[Void Requested]');
    const nwm = await notifWatermark();
    await rejectVoid(sql, director(), svc, 'belum yakin');
    expect(await statusOf(svc)).toBe('[In Execution]');
    const audit = await sql<{ after_json: { status: string; reason: string | null } }[]>`
      select after_json from audit_log
       where entity_id = ${svc} and action = 'service_void_rejected' order by id desc limit 1`;
    expect(audit[0].after_json.status).toBe('[In Execution]');
    expect(audit[0].after_json.reason).toBe('belum yakin');
    const notif = await sql<{ n: string }[]>`
      select count(*) as n from notifications
       where id > ${nwm} and entity_id = ${svc}
         and event_type = 'service_void_rejected' and recipient_employee_id = 'ZZ-AM'`;
    expect(Number(notif[0].n)).toBe(1);
  });

  it('rejectVoid recovers [On Hold] when that was the origin — NOT [In Execution]', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId); // born [In Execution]
    await sql`update services set status = '[On Hold]' where id = ${svc}`; // fixture: now On Hold
    await requestVoid(sql, accountStaff(), svc, 'batal jasa saat hold');
    expect(await statusOf(svc)).toBe('[Void Requested]');
    await rejectVoid(sql, director(), svc, '');
    // The one assertion that actually proves the audit-log lookback works: a
    // reject that silently defaulted to [In Execution] would pass every other
    // test here and fail only this one.
    expect(await statusOf(svc)).toBe('[On Hold]');
    const audit = await sql<{ after_json: { status: string; reason: string | null } }[]>`
      select after_json from audit_log
       where entity_id = ${svc} and action = 'service_void_rejected' order by id desc limit 1`;
    expect(audit[0].after_json.status).toBe('[On Hold]');
    expect(audit[0].after_json.reason).toBeNull(); // '' normalized to null, same as rejectHold
  });

  it('pendingVoidRequests surfaces originStatus per row and gates to Head of Account / Director', async () => {
    const clientId = await closedClient();
    const svcExec = await inExecService(clientId);
    await requestVoid(sql, accountStaff(), svcExec, 'dari in execution');
    const svcHold = await inExecService(clientId);
    await sql`update services set status = '[On Hold]' where id = ${svcHold}`;
    await requestVoid(sql, accountStaff(), svcHold, 'dari on hold');

    expect(await pendingVoidRequests(sql, accountStaff())).toEqual([]); // approval queue, not read-scope
    const rows = await pendingVoidRequests(sql, accountLead());
    const rowExec = rows.find((r) => r.serviceId === svcExec);
    const rowHold = rows.find((r) => r.serviceId === svcHold);
    expect(rowExec).toBeDefined();
    expect(rowExec!.originStatus).toBe('[In Execution]');
    expect(rowExec!.reason).toBe('dari in execution');
    expect(rowExec!.ownerAm).toBe('ZZ-AM');
    expect(rowHold).toBeDefined();
    expect(rowHold!.originStatus).toBe('[On Hold]');
    expect(rowHold!.reason).toBe('dari on hold');
  });
});

describeDb('Close Service two-step (O75)', () => {
  const CLOSE_DIRECTOR = 'ZZ-CLOSE-DIR';
  const serviceOf = async (clientId: string): Promise<string> =>
    (await sql<{ id: string }[]>`select id from services where client_id = ${clientId} limit 1`)[0].id;
  const statusOf = async (svc: string): Promise<string> =>
    (await sql<{ status: string }[]>`select status from services where id = ${svc}`)[0].status;

  /** A fresh [In Execution] service on the client, whose AM is set to ZZ-AM (the accountStaff owner). */
  async function inExecService(clientId: string): Promise<string> {
    await sql`update clients set assigned_am_id = 'ZZ-AM' where id = ${clientId}`;
    const id = `SVC-CLOSE-${seq++}`;
    await sql`insert into services (id, client_id, master_service_id, master_version_no, name,
        standard_price, commission_rule, status, requires_strategy_plan, created_by)
      values (${id}, ${clientId}, 'MSV-X', 1, 'Full Mgmt', '10000000.00', 'rule', '[In Execution]', false, 'ZZ-ADMIN')`;
    return id;
  }

  // Karyawan sungguhan untuk penerima notifikasi dan jalur baca RLS. Gerbang
  // peran membaca Actor; resolver notifikasi membaca DB.
  const DIV = 'ZZ-CLOSE-DIV';
  const org = (x: string) => `ZZ-CLOSE-${x}`;
  const SPV = org('SPV');
  const RANGKAP = org('RANGKAP');
  const ORANG: [string, string, string | null, boolean?][] = [
    [CLOSE_DIRECTOR, 'Staf Lain', 'director'],
    [org('AM'), 'Staf', null],
    [SPV, 'Staf', 'spv'],
    [RANGKAP, 'Staf Lain', 'spv'],
    [org('SPVLAIN'), 'Staf Lain', 'spv'],
    [org('NONAKTIF'), 'Staf', 'spv', false],
    [org('LEAD'), 'Staf', 'lead'],
    [org('JABLEAD'), 'Kepala', null],
  ];
  const ids = ORANG.map(([id]) => id);

  const bersihkan = async () => {
    await sql`delete from lead_team_members where lead_employee_id = any(${ids})`;
    await sql`delete from spv_divisi_tambahan where employee_id = any(${ids})`;
    await sql`delete from employee_layered_roles where employee_id = any(${ids})`;
    await sql`delete from employees where employee_id = any(${ids})`;
    await sql`delete from role_mappings where divisi = ${DIV}`;
  };
  /** Actor persis seperti yang dibawa JWT karyawan itu. */
  const aktorDb = async (id: string): Promise<Actor> =>
    permission.actorFromClaims((await sql<{ c: unknown }[]>`select public.employee_claims(${id}) as c`)[0].c);
  /** Jalur baca API (`readAsActor`): di bawah RLS. */
  const antreanRls = async (id: string) => {
    const c = (await sql<{ c: unknown }[]>`select public.employee_claims(${id}) as c`)[0].c;
    return withClaims(sql, JSON.stringify({ app_metadata: c }), (tx) =>
      pendingClosureRequests(tx, permission.actorFromClaims(c)));
  };

  beforeAll(async () => {
    if (!sql) return;
    await bersihkan();
    await sql`insert into role_mappings (divisi, jabatan, division, level, created_by) values
      (${DIV}, 'Staf', 'Account', 'staff', 'SYSTEM'),
      (${DIV}, 'Kepala', 'Account', 'lead', 'SYSTEM'),
      (${DIV}, 'Staf Lain', 'Creative', 'staff', 'SYSTEM')`;
    for (const [id, jabatan, role, aktif] of ORANG) {
      await sql`
        insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${id}, ${id}, ${id.toLowerCase() + '@mea.co.id'}, ${DIV}, ${jabatan}, ${aktif ?? true}, 'SYSTEM')`;
      if (role) {
        await sql`insert into employee_layered_roles (employee_id, role, enabled, created_by) values (${id}, ${role}, true, 'SYSTEM')`;
      }
    }
    await sql`insert into spv_divisi_tambahan (employee_id, divisi, created_by) values (${RANGKAP}, 'Account', 'SYSTEM')`;
    await sql`insert into lead_team_members (lead_employee_id, member_employee_id, created_by) values (${org('LEAD')}, ${org('AM')}, 'SYSTEM')`;
  });

  afterAll(async () => {
    if (!sql) return;
    // `notifications` deliberately left alone — append-only, same as pdt.test.ts.
    await bersihkan();
  });

  it('AM requests → [Closure Requested]: owner gate + mandatory reason + audit + notif to SPV Account only', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    // Sales cannot request; reason mandatory.
    await expect(requestClosure(sql, budi(), svc, 'tuntas')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requestClosure(sql, accountStaff(), svc, '   ')).rejects.toBeInstanceOf(IncompleteError);
    // Owning AM (ZZ-AM) requests — zero Briefs is vacuously closeable.
    const nwm = await notifWatermark();
    await requestClosure(sql, accountStaff(), svc, 'seluruh deliverable selesai');
    expect(await statusOf(svc)).toBe('[Closure Requested]');
    const audit = await sql<{ after_json: { reason: string; status: string } }[]>`
      select after_json from audit_log where entity_id = ${svc} and action = 'service_closure_requested' order by id desc limit 1`;
    expect(audit[0].after_json.status).toBe('[Closure Requested]');
    expect(audit[0].after_json.reason).toBe('seluruh deliverable selesai');
    const notif = await sql<{ r: string }[]>`
      select recipient_employee_id as r from notifications
       where id > ${nwm} and entity_id = ${svc}
         and event_type = 'service_closure_requested' and recipient_employee_id = any(${ids})
       order by 1`;
    // Bukan Director, SPV divisi lain, SPV nonaktif, Lead, atau jabatan lead.
    expect(notif.map((n) => n.r)).toEqual([RANGKAP, SPV].sort());
  });

  it('an active Brief that is not [Approved] blocks the request; [Approved]/voided Briefs do not', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    const brief = `BRF-CLOSE-${seq++}`;
    await sql`insert into briefs (id, service_id, title, status, created_by)
      values (${brief}, ${svc}, 'Brief belum selesai', '[To Do]', 'ZZ-ADMIN')`;
    await expect(requestClosure(sql, accountStaff(), svc, 'x')).rejects.toThrow(MSG_SERVICE_CLOSURE_BRIEFS_INCOMPLETE);
    await sql`update briefs set status = '[Cancelled — Service Voided]' where id = ${brief}`;
    // Voided doesn't count as "active" — closeable now with zero active Briefs.
    await requestClosure(sql, accountStaff(), svc, 'brief dibatalkan');
    expect(await statusOf(svc)).toBe('[Closure Requested]');
  });

  it('SPV Account approves [Closure Requested] → Done (terminal); others cannot', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await requestClosure(sql, accountStaff(), svc, 'tuntas');
    for (const a of [accountStaff(), salesLead(), od(), await aktorDb(org('LEAD'))]) {
      await expect(approveClosure(sql, a, svc)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(rejectClosure(sql, a, svc, 'x')).rejects.toBeInstanceOf(ForbiddenError);
    }
    const awm = await auditWatermark();
    const nwm = await notifWatermark();
    await approveClosure(sql, accountLead(), svc);
    expect(await statusOf(svc)).toBe('Done');
    const audit = await sql<{ n: string }[]>`
      select count(*) as n from audit_log
       where id > ${awm} and entity_id = ${svc} and action = 'service_closed'`;
    expect(Number(audit[0].n)).toBe(1);
    const notif = await sql<{ n: string }[]>`
      select count(*) as n from notifications
       where id > ${nwm} and entity_id = ${svc}
         and event_type = 'service_closed' and recipient_employee_id = 'ZZ-AM'`;
    expect(Number(notif[0].n)).toBe(1);
  });

  it('SPV Account rejects [Closure Requested] → [In Execution]; Director keeps the override', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await requestClosure(sql, accountStaff(), svc, 'tuntas');
    await rejectClosure(sql, accountLead(), svc, 'belum lengkap');
    expect(await statusOf(svc)).toBe('[In Execution]');
    await requestClosure(sql, accountStaff(), svc, 'tuntas lagi');
    await approveClosure(sql, director(), svc);
    expect(await statusOf(svc)).toBe('Done');
  });

  it('SPV Account may decide their own request (same as Hold/Void)', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    const spv = await aktorDb(SPV);
    await requestClosure(sql, spv, svc, 'saya yang menutup');
    await approveClosure(sql, spv, svc);
    expect(await statusOf(svc)).toBe('Done');
  });

  it('under RLS, SPV Account (primary or additional division) sees the queue with its reason', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await sql`update clients set assigned_am_id = ${org('AM')} where id = ${clientId}`;
    const nwm = await notifWatermark();
    await requestClosure(sql, await aktorDb(org('AM')), svc, 'kontrak habis');
    const leadNotif = await sql`
      select 1 from notifications where id > ${nwm} and entity_id = ${svc} and recipient_employee_id = ${org('LEAD')}`;
    expect(leadNotif).toHaveLength(0);
    for (const id of [SPV, RANGKAP]) {
      const mine = (await antreanRls(id)).find((r) => r.serviceId === svc);
      expect(mine?.reason).toBe('kontrak habis');
      expect(mine?.requestedBy).toBe(org('AM'));
    }
    expect(await antreanRls(org('AM'))).toEqual([]);
    expect(await antreanRls(org('LEAD'))).toEqual([]);
    await approveClosure(sql, await aktorDb(RANGKAP), svc);
    expect(await statusOf(svc)).toBe('Done');
  });

  it('wrong-state moves are rejected (409): approve without a request, request on non-[In Execution]', async () => {
    const clientId = await closedClient();
    const svc = await serviceOf(clientId); // [Awaiting Onboarding]
    await sql`update clients set assigned_am_id = 'ZZ-AM' where id = ${clientId}`;
    await expect(approveClosure(sql, director(), svc)).rejects.toBeInstanceOf(ServiceStateError);
    await expect(requestClosure(sql, accountStaff(), svc, 'x')).rejects.toBeInstanceOf(ServiceStateError);
  });

  it('pendingClosureRequests lists for SPV Account and Director only', async () => {
    const clientId = await closedClient();
    const svc = await inExecService(clientId);
    await requestClosure(sql, accountStaff(), svc, 'tuntas');
    expect(await pendingClosureRequests(sql, accountStaff())).toEqual([]);
    expect(await pendingClosureRequests(sql, salesLead())).toEqual([]);
    expect((await pendingClosureRequests(sql, director())).some((r) => r.serviceId === svc)).toBe(true);
    const rows = await pendingClosureRequests(sql, accountLead());
    const mine = rows.find((r) => r.serviceId === svc);
    expect(mine).toBeDefined();
    expect(mine!.reason).toBe('tuntas');
    expect(mine!.ownerAm).toBe('ZZ-AM');
  });
});

describeDb('listClients (M4 §6)', () => {
  it('returns the client roster newest-first with sales PIC', async () => {
    const clientId = await closedClient();
    const rows = (await listClients(sql)).rows;
    const mine = rows.find((r) => r.id === clientId);
    expect(mine).toBeDefined();
    expect(mine!.toko).toBe('Alpha Digital');
    expect(mine!.salesPicId).toBe('ZZ-BUDI');
    expect(mine!.paymentIntent).toBe(sales.PAYMENT_SCHEME_LUNAS);
  });
});

describeDb('listClients — durasi kontrak terbaru (FS-5b)', () => {
  it('carries the latest contract window; null when the client has none', async () => {
    // `closedClient()`'s fixture service has no `durasi_bulan` (a one-off
    // service) so `sales.close()` prints no `contracts` row for it — exactly
    // the "belum ada kontrak" case `ContractSection.tsx` already renders.
    // The contract here is inserted directly, same as `reads_rls.test.ts`,
    // to test the roster projection in isolation from the closing pipeline.
    const withCtr = await closedClient();
    await sql`insert into contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, created_by)
      values (${`CTR-ZZ-${seq++}`}, ${withCtr}, 12, '2026-01-01', '2027-01-01', 'ZZ-ADMIN')`;
    const noCtr = await closedClient();

    const rows = (await listClients(sql)).rows;

    const withRow = rows.find((r) => r.id === withCtr);
    expect(withRow).toBeDefined();
    expect(withRow!.contractDurasiBulan).toBe(12);
    expect(withRow!.contractTanggalMulai).toBe('2026-01-01');
    expect(withRow!.contractTanggalAkhir).toBe('2027-01-01');

    const noRow = rows.find((r) => r.id === noCtr);
    expect(noRow).toBeDefined();
    expect(noRow!.contractDurasiBulan).toBeNull();
    expect(noRow!.contractTanggalMulai).toBeNull();
    expect(noRow!.contractTanggalAkhir).toBeNull();
  });

  it('picks the newest window (tanggal_mulai desc) when a client has more than one contract', async () => {
    const clientId = await closedClient();
    await sql`insert into contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, created_by)
      values (${`CTR-ZZ-${seq++}`}, ${clientId}, 3, '2025-01-01', '2025-04-01', 'ZZ-ADMIN')`;
    await sql`insert into contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, created_by)
      values (${`CTR-ZZ-${seq++}`}, ${clientId}, 12, '2026-01-01', '2027-01-01', 'ZZ-ADMIN')`;

    const row = (await listClients(sql)).rows.find((r) => r.id === clientId);
    expect(row!.contractDurasiBulan).toBe(12);
    expect(row!.contractTanggalMulai).toBe('2026-01-01');
  });
});

describeDb('listClients — pencarian nama klien / nama toko', () => {
  // Kolom toko/nama_pic ditulis langsung (seperti assigned_am_id di atas) supaya
  // pencarian diuji terpisah dari pipeline closing. Token unik per baris agar
  // tidak bertabrakan dengan klien lain di DB uji.
  const tag = `zqx${Date.now()}`;
  const label = async (toko: string, namaPic: string): Promise<string> => {
    const id = await closedClient();
    await sql`update clients set toko = ${toko}, nama_pic = ${namaPic} where id = ${id}`;
    return id;
  };
  const ids = async (q?: string): Promise<string[]> =>
    (await listClients(sql, undefined, q)).rows.map((r) => r.id);

  it('mencocokkan nama toko dan nama klien, tanpa membedakan huruf besar/kecil', async () => {
    const byToko = await label(`Toko ${tag} Jaya`, 'Siti');
    const byNama = await label('Gerai Lain', `Budi ${tag}`);
    const other = await label('Gerai Lain', 'Siti');

    const found = await ids(tag.toUpperCase());
    expect(found).toEqual(expect.arrayContaining([byToko, byNama]));
    expect(found).not.toContain(other);
  });

  it('spasi / string kosong / undefined = tanpa filter', async () => {
    const a = await label(`Toko ${tag} A`, 'Siti');
    for (const q of [undefined, '', '   ']) {
      expect(await ids(q)).toContain(a);
    }
  });

  it('menganggap % dan _ sebagai teks biasa, bukan wildcard', async () => {
    const plain = await label(`Toko ${tag} ab`, 'Siti');
    const literal = await label(`Toko ${tag} 100%_promo`, 'Siti');

    expect(await ids(`${tag} 100%_`)).toEqual([literal]);
    expect(await ids(`${tag} 100%`)).toEqual([literal]);
    expect(await ids(`%`)).toEqual(expect.arrayContaining([literal])); // hanya baris ber-'%'
    expect(await ids(`${tag} %`)).toEqual([]); // '%' bukan wildcard
    expect(await ids(`${tag} a_`)).not.toContain(plain);
  });

  it('bekerja bersama paginasi keyset', async () => {
    const a = await label(`Toko ${tag} P1`, 'Siti');
    const b = await label(`Toko ${tag} P2`, 'Siti');
    await label('Gerai Lain', 'Siti');

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard++) {
      const p: page.Page<{ id: string }> = await listClients(
        sql,
        { limit: 1, cursor: cursor === null ? null : page.decodeCursor(cursor) },
        `${tag} P`,
      );
      seen.push(...p.rows.map((r) => r.id));
      if (p.nextCursor === null) break;
      cursor = p.nextCursor;
    }
    expect(seen).toEqual([b, a]); // terbaru dulu
  });
});

describeDb('listClients — keyset pagination (P2 §6)', () => {
  it('pages the roster and, unpaged, still returns everything', async () => {
    const a = await closedClient();
    const b = await closedClient();

    const unbounded = await listClients(sql);
    expect(unbounded.nextCursor).toBeNull(); // no request → everything, no "next"
    const allIds = unbounded.rows.map((r) => r.id);
    expect(allIds).toEqual(expect.arrayContaining([a, b]));

    // Walk it one row at a time: same rows, same order, none twice.
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 100; guard++) {
      const p: page.Page<{ id: string }> = await listClients(sql, {
        limit: 1, cursor: cursor === null ? null : page.decodeCursor(cursor),
      });
      seen.push(...p.rows.map((r) => r.id));
      if (p.nextCursor === null) break;
      cursor = p.nextCursor;
    }
    expect(seen).toEqual(allIds);
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describeDb('listClients — tanggal closing & status rilis (feedback OD 27-10-2026)', () => {
  // Dua klien closing di tanggal berbeda: satu dirilis, satu Menunggu Finance.
  // `created_at` digeser langsung (seperti label() di atas) supaya rentang
  // tanggal diuji terlepas dari jam dinding saat tes jalan.
  const tag = `zcl${Date.now()}`;
  const closedOn = async (iso: string, released: boolean): Promise<string> => {
    const id = await closedClient();
    await sql`update clients set toko = ${`Toko ${tag}`}, created_at = ${new Date(iso)},
      released_to_account_at = ${released ? new Date('2026-10-20T03:00:00Z') : null} where id = ${id}`;
    return id;
  };
  const ids = async (f: ClientListFilter, now?: Date): Promise<string[]> =>
    (await listClients(sql, undefined, tag, f, now)).rows.map((r) => r.id);

  it('tanggal closing = saat Closed-Success (= transactions.created_at, satu transaksi DB)', async () => {
    const id = await closedClient();
    const [t] = await sql<{ created_at: Date }[]>`
      select t.created_at from transactions t join clients c on c.transaction_id = t.id where c.id = ${id}`;
    const row = (await listClients(sql)).rows.find((r) => r.id === id);
    expect(row!.tanggalClosing).not.toBeNull();
    expect(row!.tanggalClosing!.getTime()).toBe(t.created_at.getTime());
  });

  it('klien yang tidak lahir dari closing CDPS: tanggal closing & lama menunggu null', async () => {
    const id = await closedClient();
    await sql`update clients set winning_attempt_id = null where id = ${id}`;
    const row = (await listClients(sql)).rows.find((r) => r.id === id);
    expect(row!.tanggalClosing).toBeNull();
    expect(row!.lamaMenungguHari).toBeNull();
    // Filter tanggal closing hanya untuk klien hasil closing.
    expect((await listClients(sql, undefined, undefined, { closingDari: '2000-01-01' })).rows.map((r) => r.id))
      .not.toContain(id);
  });

  it('lama menunggu (hari kalender WIB) hanya saat Menunggu Finance', async () => {
    const menunggu = await closedOn('2026-10-01T16:30:00Z', false); // 23.30 WIB 1 Okt
    const dirilis = await closedOn('2026-09-15T03:00:00Z', true);
    const now = new Date('2026-10-27T03:30:00Z'); // 10.30 WIB 27 Okt
    const rows = (await listClients(sql, undefined, tag, {}, now)).rows;
    expect(rows.find((r) => r.id === menunggu)!.lamaMenungguHari).toBe(26);
    expect(rows.find((r) => r.id === dirilis)!.lamaMenungguHari).toBeNull();
    expect(rows.find((r) => r.id === dirilis)!.tanggalClosing).not.toBeNull();
  });

  it('filter rentang tanggal closing: inklusif kedua ujung, dalam tanggal WIB', async () => {
    const a = await closedOn('2026-09-30T17:30:00Z', true); // 00.30 WIB 1 Okt
    const b = await closedOn('2026-10-10T16:59:00Z', false); // 23.59 WIB 10 Okt
    const c = await closedOn('2026-10-10T17:00:00Z', false); // 00.00 WIB 11 Okt

    expect(await ids({ closingDari: '2026-10-01', closingSampai: '2026-10-10' })).toEqual([b, a]);
    expect(await ids({ closingDari: '2026-10-11' })).toEqual([c]);
    expect(await ids({ closingSampai: '2026-09-30' })).toEqual([]);
  });

  it('filter status rilis: Menunggu Finance / Dirilis / semua', async () => {
    const rilis = await closedOn('2026-10-02T03:00:00Z', true);
    const tunggu = await closedOn('2026-10-05T03:00:00Z', false);
    expect(await ids({ statusRilis: STATUS_RILIS_MENUNGGU })).toEqual([tunggu]);
    expect(await ids({ statusRilis: STATUS_RILIS_DIRILIS })).toEqual([rilis]);
    expect(await ids({})).toEqual([tunggu, rilis]);
  });

  it('urut terlama = paling lama menunggu dulu, dan paginasi keyset tetap benar', async () => {
    const lama = await closedOn('2026-09-01T03:00:00Z', false);
    const tengah = await closedOn('2026-09-20T03:00:00Z', false);
    await closedOn('2026-09-10T03:00:00Z', true);
    const baru = await closedOn('2026-10-20T03:00:00Z', false);

    const f: ClientListFilter = { statusRilis: STATUS_RILIS_MENUNGGU, urut: URUT_TERLAMA };
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard++) {
      const p: page.Page<{ id: string }> = await listClients(
        sql, { limit: 1, cursor: cursor === null ? null : page.decodeCursor(cursor) }, tag, f,
      );
      seen.push(...p.rows.map((r) => r.id));
      if (p.nextCursor === null) break;
      cursor = p.nextCursor;
    }
    expect(seen).toEqual([lama, tengah, baru]);

    // Default (terbaru) dipaginasi + difilter rentang: urutan terbalik, tanpa duplikat.
    const seenDesc: string[] = [];
    cursor = null;
    for (let guard = 0; guard < 10; guard++) {
      const p: page.Page<{ id: string }> = await listClients(
        sql, { limit: 1, cursor: cursor === null ? null : page.decodeCursor(cursor) }, tag,
        { closingDari: '2026-09-15', statusRilis: STATUS_RILIS_MENUNGGU },
      );
      seenDesc.push(...p.rows.map((r) => r.id));
      if (p.nextCursor === null) break;
      cursor = p.nextCursor;
    }
    expect(seenDesc).toEqual([baru, tengah]);
  });

  it('nilai filter tidak valid ditolak dengan pesan BI baku', () => {
    for (const f of [
      { closingDari: '27-10-2026' }, { closingSampai: '2026-02-30' }, { statusRilis: 'released' }, { urut: 'asc' },
    ] as ClientListFilter[]) {
      expect(() => parseListFilter(f)).toThrow(IncompleteError);
      expect(() => parseListFilter(f)).toThrow('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
    }
    expect(() => parseListFilter({ closingDari: '', statusRilis: '', urut: '' })).not.toThrow();
  });
});

describeDb('setPaymentIntent — the M4 §5 handoff', () => {
  /** The client's stamped intent + its transaction's scheme, read straight from the rows. */
  const stamped = async (clientId: string): Promise<{ intent: string | null; scheme: string; trxId: string }> => {
    const c = await sql<{ payment_intent: string | null; transaction_id: string }[]>`
      select payment_intent, transaction_id from clients where id = ${clientId}`;
    const t = await sql<{ payment_intent_scheme: string }[]>`
      select payment_intent_scheme from transactions where id = ${c[0].transaction_id}`;
    return { intent: c[0].payment_intent, scheme: t[0].payment_intent_scheme, trxId: c[0].transaction_id };
  };

  it('stamps all four §5 Rule 2 options onto BOTH the client and its transaction', async () => {
    for (const intent of [INTENT_LUNAS, INTENT_SEBAGIAN, INTENT_TERMIN, INTENT_DI_BELAKANG]) {
      const id = await closedClient();
      await setPaymentIntent(sql, budi(), id, intent);
      const s = await stamped(id);
      expect(s.intent).toBe(intent);
      expect(s.scheme).toBe(intent); // one declaration, two rows — never allowed to diverge
    }
  });

  it('appends a before→after audit row on the client AND on the transaction', async () => {
    const id = await closedClient();
    const before = (await stamped(id)).intent; // born [Bayar Penuh (Lunas)] from closing
    await setPaymentIntent(sql, budi(), id, INTENT_TERMIN);
    const { trxId } = await stamped(id);

    const cAudit = await sql<{ before_json: { payment_intent: string }; after_json: { payment_intent: string } }[]>`
      select before_json, after_json from audit_log
      where entity_type = 'client' and entity_id = ${id} and action = 'payment_intent:set'
      order by id desc limit 1`;
    expect(cAudit).toHaveLength(1);
    expect(cAudit[0].before_json.payment_intent).toBe(before);
    expect(cAudit[0].after_json.payment_intent).toBe(INTENT_TERMIN);

    const tAudit = await sql<{ before_json: { payment_intent_scheme: string }; after_json: { payment_intent_scheme: string } }[]>`
      select before_json, after_json from audit_log
      where entity_type = 'transaction' and entity_id = ${trxId} and action = 'payment_intent_scheme:set'
      order by id desc limit 1`;
    expect(tAudit).toHaveLength(1);
    expect(tAudit[0].before_json.payment_intent_scheme).toBe(before);
    expect(tAudit[0].after_json.payment_intent_scheme).toBe(INTENT_TERMIN);
  });

  it('only the client PIC or a Director may set it; a denied attempt changes nothing', async () => {
    const id = await closedClient(); // PIC = ZZ-BUDI
    const born = (await stamped(id)).intent;
    const other = (): Actor => ({
      employeeId: 'ZZ-OTHERSALES', divisi: 'Sales', role: permission.makeRole({ division: 'Sales', level: 'staff' }),
    });
    for (const denied of [other(), salesLead(), accountStaff(), accountLead(), od()]) {
      await expect(setPaymentIntent(sql, denied, id, INTENT_TERMIN)).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect((await stamped(id)).intent).toBe(born); // untouched

    await setPaymentIntent(sql, director(), id, INTENT_TERMIN); // Director may
    expect((await stamped(id)).intent).toBe(INTENT_TERMIN);
  });

  it('is locked once Finance has recorded a verification — points at Finance, verbatim BI', async () => {
    const id = await closedClient();
    const { trxId } = await stamped(id);
    await sql`
      insert into payment_verifications (transaction_id, amount, received_date, verified_by, created_by)
      values (${trxId}, '5000000.00', '2026-06-01', 'ZZ-FIN', 'ZZ-FIN')`;

    await expect(setPaymentIntent(sql, budi(), id, INTENT_TERMIN)).rejects.toBeInstanceOf(IntentLockedError);
    await expect(setPaymentIntent(sql, budi(), id, INTENT_TERMIN)).rejects.toThrow(MSG_INTENT_LOCKED);
    // Not even a Director may reopen it — the scheme is Finance's now (M5-OA-6).
    await expect(setPaymentIntent(sql, director(), id, INTENT_TERMIN)).rejects.toBeInstanceOf(IntentLockedError);
  });

  it('is locked once the Transaction has left [Menunggu Verifikasi], even with zero verifications', async () => {
    const id = await closedClient();
    const { trxId } = await stamped(id);
    await sql`update transactions set payment_status = ${finance.PAYMENT_LUNAS} where id = ${trxId}`;
    const n = await sql<{ n: string }[]>`
      select count(*)::text as n from payment_verifications where transaction_id = ${trxId}`;
    expect(n[0].n).toBe('0'); // the status alone locks it — defensive, per the Go oracle

    await expect(setPaymentIntent(sql, budi(), id, INTENT_TERMIN)).rejects.toBeInstanceOf(IntentLockedError);
  });

  it('does NOT confirm money nor release the client to Account (§5 Rule 3/4)', async () => {
    const id = await closedClient();
    await setPaymentIntent(sql, budi(), id, INTENT_TERMIN);

    const c = await sql<{ released_to_account_at: Date | null; transaction_id: string }[]>`
      select released_to_account_at, transaction_id from clients where id = ${id}`;
    expect(c[0].released_to_account_at).toBeNull();

    const t = await sql<{ payment_status: string; released_to_account_at: Date | null }[]>`
      select payment_status, released_to_account_at from transactions where id = ${c[0].transaction_id}`;
    expect(t[0].payment_status).toBe(finance.PAYMENT_MENUNGGU); // still Finance's to verify
    expect(t[0].released_to_account_at).toBeNull();

    // And no installments were invented — Termin schedules are M5's job.
    const inst = await sql<{ n: string }[]>`
      select count(*)::text as n from installments where transaction_id = ${c[0].transaction_id}`;
    expect(inst[0].n).toBe('0');
  });

  it('404s on an unknown client', async () => {
    await expect(setPaymentIntent(sql, budi(), 'CLI-000000-0000', INTENT_TERMIN))
      .rejects.toBeInstanceOf(NotFoundError);
  });
});
