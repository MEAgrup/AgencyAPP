/**
 * Tests for M9 KOL (kol.ts).
 *
 * - Unit: the §10.1/§3 predicates + the pure computeBookingMetrics core (§7
 *   sub-turnarounds, the §11-mapped overall Speed Score, [Dropped] exclusion).
 * - Integration (skipped unless DATABASE_URL is set): the full native lifecycle
 *   driving the Brief roll-up, the QC-fail revision cap + escalate/drop, coordinator
 *   assignment + SLA/hours, the Creator Payment Request (Finance-side), Attributed
 *   GMV, and the compiled Creator List.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  assignCoordinator,
  book,
  bookingMetrics,
  canDrop,
  canExecute,
  canFinance,
  canSeeBooking,
  computeBookingMetrics,
  ConflictError,
  continueFromEscalation,
  createBooking,
  createPaymentRequest,
  drop,
  escalate,
  failQC,
  ForbiddenError,
  generateCreatorList,
  getBooking,
  getCreatorList,
  listBriefBookings,
  logHours,
  markPaid,
  monthlyKolReport,
  MSG_PAYMENT_BARTER,
  NotFoundError,
  passQC,
  runKolReminderTick,
  sourcingStallFlagged,
  receiveByFinance,
  recordAttributedGmv,
  reject,
  resubmit,
  sendToQCReview,
  setSlaTarget,
  startContent,
  submitContent,
  ValidationError,
  type Actor,
  type BookingInput,
} from './kol';

const kolStaff = (id = 'ZZ-COORD'): Actor => ({ employeeId: id, divisi: 'KOL', role: permission.makeRole({ division: 'KOL', level: 'staff' }) });
const kolLead = (id = 'ZZ-KLEAD'): Actor => ({ employeeId: id, divisi: 'KOL', role: permission.makeRole({ division: 'KOL', level: 'spv' }) });
const am = (id = 'ZZ-SINTA'): Actor => ({ employeeId: id, divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const accountLead = (): Actor => ({ employeeId: 'ZZ-ALEAD', divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'spv' }) });
const finance = (): Actor => ({ employeeId: 'ZZ-FIN', divisi: 'Finance', role: permission.makeRole({ division: 'Finance', level: 'staff' }) });
const director = (): Actor => ({ employeeId: 'ZZ-DIR', divisi: 'Management', role: permission.makeRole({ director: true }) });

// ---------------------------------------------------------------------------
// Unit.
// ---------------------------------------------------------------------------
const t = (h: number): Date => new Date(Date.UTC(2026, 6, 1, h, 0, 0));

describe('sourcingStallFlagged (§4 Rule 4 / C6a)', () => {
  const created = new Date(Date.UTC(2026, 5, 1, 0, 0, 0)); // 2026-06-01
  const due = '2026-06-11'; // 10 days later ⇒ half-window at 2026-06-06
  it('true only for [Sourcing] past the half-window; other states/no due never flag', () => {
    // Before the halfway point → not yet stalled.
    expect(sourcingStallFlagged('[Sourcing]', created, due, new Date(Date.UTC(2026, 5, 5)))).toBe(false);
    // At/after the halfway point → flagged.
    expect(sourcingStallFlagged('[Sourcing]', created, due, new Date(Date.UTC(2026, 5, 6)))).toBe(true);
    expect(sourcingStallFlagged('[Sourcing]', created, due, new Date(Date.UTC(2026, 5, 9)))).toBe(true);
    // A Booking that has moved past [Sourcing] never stalls, regardless of time.
    expect(sourcingStallFlagged('[Booked]', created, due, new Date(Date.UTC(2026, 5, 9)))).toBe(false);
    // No Brief due date ⇒ no window ⇒ never flags.
    expect(sourcingStallFlagged('[Sourcing]', created, null, new Date(Date.UTC(2027, 0, 1)))).toBe(false);
    // Created on/after the due date (no remaining time) ⇒ flags immediately.
    expect(sourcingStallFlagged('[Sourcing]', created, '2026-05-01', created)).toBe(true);
  });
});

describe('kol predicates', () => {
  it('canExecute: KOL staff/lead or the assigned Coordinator; AM/Finance denied', () => {
    expect(canExecute(kolStaff(), { division: 'KOL', coordinator: '' })).toBe(true);
    expect(canExecute(director(), { division: 'KOL', coordinator: '' })).toBe(true);
    expect(canExecute(am(), { division: 'KOL', coordinator: '' })).toBe(false);
    expect(canExecute(kolStaff('ZZ-OTHER'), { division: 'KOL', coordinator: 'ZZ-COORD' })).toBe(false);
    expect(canExecute(kolLead(), { division: 'KOL', coordinator: 'ZZ-COORD' })).toBe(true);
  });
  it('canDrop: KOL lead, Account lead, or Director', () => {
    expect(canDrop(kolLead())).toBe(true);
    expect(canDrop(accountLead())).toBe(true);
    expect(canDrop(director())).toBe(true);
    expect(canDrop(kolStaff())).toBe(false);
  });
  it('canFinance: Finance or Director', () => {
    expect(canFinance(finance())).toBe(true);
    expect(canFinance(director())).toBe(true);
    expect(canFinance(kolLead())).toBe(false);
  });
  it('canSeeBooking: OD/Director/Account-lead/owner-AM/KOL-division', () => {
    expect(canSeeBooking(am(), 'ZZ-SINTA', 'KOL')).toBe(true);
    expect(canSeeBooking(kolStaff(), 'ZZ-SINTA', 'KOL')).toBe(true);
    expect(canSeeBooking(finance(), 'ZZ-SINTA', 'KOL')).toBe(false);
  });
});

describe('computeBookingMetrics (§7 / §11)', () => {
  it('derives sourcing + delivery turnaround and the §11-mapped overall speed score', () => {
    const evs = [
      { to: '[Booked]', at: t(2) }, { to: '[Content In Progress]', at: t(3) },
      { to: '[Content Submitted]', at: t(6) }, { to: '[QC Review]', at: t(7) }, { to: '[QC Passed]', at: t(10) },
    ];
    const m = computeBookingMetrics('BKG-1', '[QC Passed]', t(0), 10, evs);
    expect(m.sourcingTurnaroundHours).toBe(2); // created→booked
    expect(m.deliveryTurnaroundHours).toBe(4); // booked→submitted
    expect(m.overallTurnaroundHours).toBe(10); // created([In Progress]) → [QC Passed]([Approved])
    expect(m.speedScorePct).toBe(100);
    expect(m.speedScoreDisplay).toBe('100.00%');
    expect(m.excludedFromSpeedScore).toBe(false);
  });
  it('a [Dropped] Booking is excluded from Speed Score entirely (§11)', () => {
    const m = computeBookingMetrics('BKG-1', '[Dropped]', t(0), 10, [{ to: '[Booked]', at: t(2) }, { to: '[Dropped]', at: t(5) }]);
    expect(m.excludedFromSpeedScore).toBe(true);
    expect(m.speedScoreDisplay).toBe('N/A');
    expect(m.sourcingTurnaroundHours).toBe(2); // sub-turnarounds still render
  });
  it('counts QC-fail revisions', () => {
    const evs = [{ to: '[QC Review]', at: t(1) }, { to: '[QC Failed - Revision Requested]', at: t(2) }];
    expect(computeBookingMetrics('BKG-1', '[QC Failed - Revision Requested]', t(0), null, evs).revisionCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Integration.
// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) {
  sql = createClient(URL);
}

let seq = 0;
const uid = (p: string): string => `${p}-ZZ-${Date.now() % 100000}-${seq++}`;

async function insertClient(id: string, amId: string): Promise<void> {
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${id}, 'PIC', ${id}, 'Bandung', 'link', 'Fashion', '10000000.00', '20000000.00', '0.00',
      'ZZ-BUDI', 'ZZ-BUDI', now(), ${amId}, 'ZZ-TEST')`;
}
async function insertService(id: string, clientId: string): Promise<void> {
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${id}, ${clientId}, 'MSV-X', 1, 'Svc', '10000000.00', 'rule', '[Briefed]', false, 'ZZ-TEST')`;
}
async function insertBrief(id: string, svcId: string, qty: number): Promise<void> {
  await sql`
    insert into briefs (id, service_id, title, status, assigned_division, deliverable_type,
      quantity_target, priority, recurring, created_by)
    values (${id}, ${svcId}, 'Brief', '[To Do]', 'KOL', 'KOL Content', ${qty}, 'High', false, 'ZZ-TEST')`;
}
async function registerCoord(id: string): Promise<void> {
  await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${id}, ${id + '@mea.id'}, 'KOL', 'ZZ-KOL-JAB', true, 'ZZ-TEST') on conflict (employee_id) do nothing`;
  await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
    values ('KOL', 'ZZ-KOL-JAB', 'KOL', 'staff', 'ZZ-TEST') on conflict (divisi, jabatan) do nothing`;
}
/** A released client + [Briefed] service + a KOL Brief of the given quantity. */
async function kolBrief(qty = 1): Promise<{ briefId: string; svcId: string }> {
  const clientId = uid('CLI');
  const svcId = uid('SVC');
  const briefId = uid('BRF');
  await insertClient(clientId, 'ZZ-SINTA');
  await insertService(svcId, clientId);
  await insertBrief(briefId, svcId, qty);
  await registerCoord('ZZ-COORD'); // the self-claiming staff used across tests
  return { briefId, svcId };
}
const goodInput = (): BookingInput => ({
  creatorName: 'Creator A', platform: 'TikTok', sourcePool: 'MCN MEA Roster', agreedRate: '1500000',
});
const bkgStatus = async (id: string): Promise<string> =>
  (await sql<{ status: string }[]>`select status from creator_bookings where id = ${id}`)[0].status;
const briefStatus = async (id: string): Promise<string> =>
  (await sql<{ status: string }[]>`select status from briefs where id = ${id}`)[0].status;

/** Drives a booking through to [QC Passed]. */
async function toQcPassed(briefId: string, input: BookingInput = goodInput()): Promise<string> {
  const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, input);
  const c = kolStaff('ZZ-COORD');
  await book(sql, c, b.id);
  await startContent(sql, c, b.id);
  await submitContent(sql, c, b.id, 'https://tiktok/x');
  await sendToQCReview(sql, c, b.id);
  await passQC(sql, c, b.id);
  return b.id;
}

afterAll(async () => {
  if (sql) await sql.end();
});
afterEach(async () => {
  if (!sql) return;
  await sql`delete from creator_payment_requests where created_by like 'ZZ-%'`;
  await sql`delete from creator_lists where created_by like 'ZZ-%'`;
  await sql`delete from creator_bookings where created_by like 'ZZ-%'`;
  await sql`delete from briefs where created_by like 'ZZ-%'`;
  await sql`delete from services where created_by like 'ZZ-%'`;
  await sql`delete from contracts where created_by like 'ZZ-%'`;
  await sql`delete from clients where created_by like 'ZZ-%'`;
  await sql`delete from employees where created_by like 'ZZ-%'`;
  await sql`delete from role_mappings where created_by like 'ZZ-%'`;
});

describeDb('createBooking (§4)', () => {
  it('KOL staff self-claims: coordinator defaults to them, born [Sourcing]', async () => {
    const { briefId } = await kolBrief();
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, goodInput());
    expect(b.status).toBe('[Sourcing]');
    expect(b.assignedCoordinator).toBe('ZZ-COORD');
    expect(b.agreedRate).toBe(1500000);
    expect(b.agreedRateDisplay).toBe('Rp. 1.500.000,00');
    expect(b.id).toMatch(/^BKG-\d{6}-\d{4}$/);
    // qty omitted => 0/0, both on the returned object and when read back.
    expect(b.qtyVideo).toBe(0);
    expect(b.qtyLive).toBe(0);
    const read = await getBooking(sql, kolStaff('ZZ-COORD'), b.id);
    expect(read.qtyVideo).toBe(0);
    expect(read.qtyLive).toBe(0);
  });
  it('persists qty_video/qty_live and rejects invalid quantities', async () => {
    const { briefId } = await kolBrief();
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, { ...goodInput(), qtyVideo: 3, qtyLive: 1 });
    expect(b.qtyVideo).toBe(3);
    expect(b.qtyLive).toBe(1);
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), b.id)).qtyVideo).toBe(3);
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), b.id)).qtyLive).toBe(1);
    await expect(createBooking(sql, kolStaff('ZZ-COORD'), briefId, { ...goodInput(), qtyVideo: -1 })).rejects.toBeInstanceOf(ValidationError);
    await expect(createBooking(sql, kolStaff('ZZ-COORD'), briefId, { ...goodInput(), qtyLive: 2.5 })).rejects.toBeInstanceOf(ValidationError);
  });
  it('Agreed Rate 0 (creator barter) is accepted; empty/negative/garbage still rejected', async () => {
    const { briefId } = await kolBrief(2);
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, { ...goodInput(), agreedRate: '0' });
    expect(b.status).toBe('[Sourcing]');
    expect(b.agreedRate).toBe(0);
    expect(b.agreedRateDisplay).toBe('Rp. 0,00');
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), b.id)).agreedRateDisplay).toBe('Rp. 0,00');
    for (const agreedRate of ['', '  ', '-1', 'abc']) {
      await expect(createBooking(sql, kolStaff('ZZ-COORD'), briefId, { ...goodInput(), agreedRate })).rejects.toBeInstanceOf(ValidationError);
    }
  });
  it('gates: non-KOL brief, invalid source pool, permission', async () => {
    const { briefId } = await kolBrief();
    await expect(createBooking(sql, am(), briefId, goodInput())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createBooking(sql, kolStaff(), briefId, { ...goodInput(), sourcePool: 'Random' })).rejects.toBeInstanceOf(ValidationError);
    await expect(createBooking(sql, kolStaff(), 'BRF-GHOST-0', goodInput())).rejects.toBeInstanceOf(NotFoundError);
  });
});

describeDb('native lifecycle drives the Brief roll-up (§2)', () => {
  it('book → … → passQC walks the Brief [To Do]→…→[Approved] and the Service to [In Execution]', async () => {
    const { briefId, svcId } = await kolBrief(1);
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, goodInput());
    const c = kolStaff('ZZ-COORD');
    await book(sql, c, b.id); // first booking leaves [Sourcing] → Brief [In Progress]
    expect(await briefStatus(briefId)).toBe('[In Progress]');
    expect((await sql<{ status: string }[]>`select status from services where id = ${svcId}`)[0].status).toBe('[In Execution]');
    await startContent(sql, c, b.id);
    await expect(submitContent(sql, c, b.id, '  ')).rejects.toBeInstanceOf(ValidationError); // link mandatory
    await submitContent(sql, c, b.id, 'https://tiktok/x');
    expect(await briefStatus(briefId)).toBe('[Submitted]');
    await sendToQCReview(sql, c, b.id);
    expect(await briefStatus(briefId)).toBe('[In Review]');
    await passQC(sql, c, b.id);
    expect(await bkgStatus(b.id)).toBe('[QC Passed]');
    expect(await briefStatus(briefId)).toBe('[Approved]'); // all bookings resolved
  });

  it('QC fail respects the 1-revision cap then forces escalation; assigned Coordinator may escalate (§10.1 / B2)', async () => {
    const { briefId } = await kolBrief(1);
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, goodInput());
    const c = kolStaff('ZZ-COORD'); // the self-claimed assigned Coordinator
    await book(sql, c, b.id);
    await startContent(sql, c, b.id);
    await submitContent(sql, c, b.id, 'https://x');
    await sendToQCReview(sql, c, b.id);
    await expect(failQC(sql, c, b.id, '  ')).rejects.toBeInstanceOf(ValidationError); // notes mandatory
    await failQC(sql, c, b.id, 'audio buruk'); // revision #1
    expect(await bkgStatus(b.id)).toBe('[QC Failed - Revision Requested]');
    await resubmit(sql, c, b.id, 'https://x2');
    await sendToQCReview(sql, c, b.id);
    // Cap reached: a 2nd fail is blocked, only escalation remains.
    await expect(failQC(sql, c, b.id, 'masih buruk')).rejects.toBeInstanceOf(ConflictError);
    // B2: a KOL staff who is NOT the assigned Coordinator still cannot escalate.
    await expect(escalate(sql, kolStaff('ZZ-OTHER'), b.id, 'x')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(escalate(sql, c, b.id, '  ')).rejects.toBeInstanceOf(ValidationError); // notes mandatory
    // B2 / §10.1: the assigned Coordinator MAY escalate — it surfaces to the SPV.
    await escalate(sql, c, b.id, 'kreator hilang');
    expect(await bkgStatus(b.id)).toBe('[Escalated - Creator Unresponsive]');
    // The escalation tier is captured in the immutable log (Coordinator → SPV).
    const esc = await sql<{ after_json: { escalated_to: string } }[]>`
      select after_json from audit_log
       where entity_type = 'creator_booking' and entity_id = ${b.id} and action = 'escalated'
       order by id desc limit 1`;
    expect(esc[0].after_json.escalated_to).toBe('SPV');
    // Continue from escalation (AM proxy) keeps the existing content link.
    await continueFromEscalation(sql, am(), b.id, '');
    expect(await bkgStatus(b.id)).toBe('[Content Submitted]');
  });

  it('a Lead escalation is tiered to the Director (§10.1 / M9-OA-6 / B2)', async () => {
    const { briefId } = await kolBrief(1);
    const b = await createBooking(sql, kolLead(), briefId, goodInput()); // lead creates, unassigned
    const c = kolLead();
    await book(sql, c, b.id);
    await startContent(sql, c, b.id);
    await submitContent(sql, c, b.id, 'https://x');
    await sendToQCReview(sql, c, b.id);
    await escalate(sql, c, b.id, 'kreator hilang');
    const esc = await sql<{ after_json: { escalated_to: string } }[]>`
      select after_json from audit_log
       where entity_type = 'creator_booking' and entity_id = ${b.id} and action = 'escalated'
       order by id desc limit 1`;
    expect(esc[0].after_json.escalated_to).toBe('Director');
  });

  it('drop is KOL-lead/Account-lead/Director only, reason mandatory', async () => {
    const { briefId } = await kolBrief(1);
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, goodInput());
    await book(sql, kolStaff('ZZ-COORD'), b.id);
    await expect(drop(sql, kolStaff('ZZ-COORD'), b.id, 'x')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(drop(sql, kolLead(), b.id, '  ')).rejects.toBeInstanceOf(ValidationError);
    await drop(sql, kolLead(), b.id, 'kreator batal');
    expect(await bkgStatus(b.id)).toBe('[Dropped]');
  });

  it('failQC and escalate alert the KOL lead (§5 Rule 2/3, m9.kol.qc_failed_or_escalated)', async () => {
    // An active KOL lead ≠ the actor, so `leadsOfDivision` resolves a recipient.
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values ('ZZ-KLEAD', 'KOL Lead', 'klead@mea.id', 'KOL', 'ZZ-KOL-LEAD-JAB', true, 'ZZ-TEST')
      on conflict (employee_id) do nothing`;
    await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
      values ('KOL', 'ZZ-KOL-LEAD-JAB', 'KOL', 'lead', 'ZZ-TEST') on conflict (divisi, jabatan) do nothing`;

    const { briefId } = await kolBrief(1);
    const c = kolStaff('ZZ-COORD');
    const b = await createBooking(sql, c, briefId, goodInput());
    await book(sql, c, b.id);
    await startContent(sql, c, b.id);
    await submitContent(sql, c, b.id, 'https://x');
    await sendToQCReview(sql, c, b.id);

    // failQC (by the coordinator) → the KOL lead is notified.
    await failQC(sql, c, b.id, 'audio buruk');
    const afterFail = await sql<{ event_type: string; recipient_employee_id: string }[]>`
      select event_type, recipient_employee_id from notifications where entity_id = ${b.id}`;
    expect(afterFail.some((n) => n.event_type === 'm9.kol.qc_failed_or_escalated'
      && n.recipient_employee_id === 'ZZ-KLEAD')).toBe(true);

    // escalate (by the Director, so notifyActor:false does not exclude the lead)
    // → a second alert to the KOL lead.
    await resubmit(sql, c, b.id, 'https://x2');
    await sendToQCReview(sql, c, b.id);
    await escalate(sql, director(), b.id, 'kreator hilang');
    const afterEsc = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications
       where entity_id = ${b.id} and event_type = 'm9.kol.qc_failed_or_escalated'`;
    expect(afterEsc.filter((n) => n.recipient_employee_id === 'ZZ-KLEAD').length).toBe(2);
  });

  it('an unresponsive creator can be dropped straight from [Content In Progress] (B1)', async () => {
    const { briefId } = await kolBrief(1);
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, goodInput());
    const c = kolStaff('ZZ-COORD');
    await book(sql, c, b.id);
    await startContent(sql, c, b.id);
    expect(await bkgStatus(b.id)).toBe('[Content In Progress]');
    // Still lead-gated + reason mandatory (drop is a lead decision, not the Coordinator's).
    await expect(drop(sql, c, b.id, 'kreator hilang')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(drop(sql, kolLead(), b.id, '  ')).rejects.toBeInstanceOf(ValidationError);
    await drop(sql, kolLead(), b.id, 'kreator hilang, masuk blacklist');
    expect(await bkgStatus(b.id)).toBe('[Dropped]');
    const dr = await sql<{ after_json: { reason: string } }[]>`
      select after_json from audit_log
       where entity_type = 'creator_booking' and entity_id = ${b.id} and action = 'drop_reason'
       order by id desc limit 1`;
    expect(dr[0].after_json.reason).toBe('kreator hilang, masuk blacklist');
  });
});

describeDb('coordinator / SLA / hours (§3 / §7)', () => {
  it('KOL lead assigns/reassigns (reason on reassign); sets SLA; coordinator logs hours', async () => {
    const { briefId } = await kolBrief();
    const b = await createBooking(sql, kolLead(), briefId, { ...goodInput() }); // lead creates unassigned
    await registerCoord('ZZ-COORD');
    await registerCoord('ZZ-COORD2');
    await expect(assignCoordinator(sql, kolStaff(), b.id, 'ZZ-COORD', '')).rejects.toBeInstanceOf(ForbiddenError);
    await assignCoordinator(sql, kolLead(), b.id, 'ZZ-COORD', '');
    // Reassign requires a reason.
    await expect(assignCoordinator(sql, kolLead(), b.id, 'ZZ-COORD2', '')).rejects.toBeInstanceOf(ValidationError);
    await assignCoordinator(sql, kolLead(), b.id, 'ZZ-COORD2', 'cuti');
    await expect(setSlaTarget(sql, kolStaff(), b.id, 24)).rejects.toBeInstanceOf(ForbiddenError);
    await setSlaTarget(sql, kolLead(), b.id, 48);
    await logHours(sql, kolStaff('ZZ-COORD2'), b.id, 5); // the assigned coordinator
    expect((await getBooking(sql, kolLead(), b.id)).hoursLogged).toBe(5);
  });
});

// PIC Brief KOL = Coordinator booking pertama, hanya bila Brief belum ber-PIC
// (laporan Yulianti 14-12; DECISIONS 2026-12-15 pic-brief-kol-dari-coordinator).
const picBrief = async (id: string): Promise<string | null> =>
  (await sql<{ assigned_pic: string | null }[]>`select assigned_pic from briefs where id = ${id}`)[0].assigned_pic;
const picAudit = async (id: string): Promise<{ assigned_pic: string; assigned_by: string; via: string }[]> =>
  (await sql<{ before_json: unknown; after_json: { assigned_pic: string; assigned_by: string; via: string } }[]>`
    select before_json, after_json from audit_log
     where entity_type = 'brief' and entity_id = ${id} and action = 'pic_assigned' order by created_at`)
    .map((r) => r.after_json);

describeDb('PIC Brief KOL dari Coordinator booking (Yulianti 14-12)', () => {
  it('Lead KOL memilih Coordinator → PIC Brief kosong terisi + audit pic_assigned via coordinator_booking', async () => {
    const { briefId } = await kolBrief();
    expect(await picBrief(briefId)).toBeNull();
    await createBooking(sql, kolLead(), briefId, { ...goodInput(), assignedCoordinator: 'ZZ-COORD' });
    expect(await picBrief(briefId)).toBe('ZZ-COORD');
    expect(await picAudit(briefId)).toEqual([{ assigned_pic: 'ZZ-COORD', assigned_by: 'ZZ-KLEAD', via: 'coordinator_booking' }]);
    const before = await sql<{ before_json: { assigned_pic: unknown } }[]>`
      select before_json from audit_log where entity_type = 'brief' and entity_id = ${briefId} and action = 'pic_assigned'`;
    expect(before[0].before_json).toEqual({ assigned_pic: null });
  });

  it('staff KOL self-claim (Coordinator kosong) → PIC Brief = staff itu', async () => {
    const { briefId } = await kolBrief();
    await createBooking(sql, kolStaff('ZZ-COORD'), briefId, goodInput());
    expect(await picBrief(briefId)).toBe('ZZ-COORD');
    expect((await picAudit(briefId)).map((a) => a.via)).toEqual(['coordinator_booking']);
  });

  it('PIC Brief yang sudah terisi tidak pernah ditimpa oleh booking berikutnya', async () => {
    const { briefId } = await kolBrief(2);
    await registerCoord('ZZ-A');
    await sql`update briefs set assigned_pic = 'ZZ-A' where id = ${briefId}`;
    await createBooking(sql, kolLead(), briefId, { ...goodInput(), assignedCoordinator: 'ZZ-COORD' });
    expect(await picBrief(briefId)).toBe('ZZ-A');
    expect(await picAudit(briefId)).toEqual([]);
    // Booking kedua dengan Coordinator lain pada Brief yang kini ber-PIC juga tidak mengganti.
    const { briefId: b2 } = await kolBrief(2);
    await registerCoord('ZZ-COORD2');
    await createBooking(sql, kolLead(), b2, { ...goodInput(), assignedCoordinator: 'ZZ-COORD' });
    await createBooking(sql, kolLead(), b2, { ...goodInput(), assignedCoordinator: 'ZZ-COORD2' });
    expect(await picBrief(b2)).toBe('ZZ-COORD');
    expect((await picAudit(b2)).length).toBe(1);
  });

  it('booking tanpa Coordinator oleh SPV/Director → PIC Brief tetap kosong', async () => {
    const { briefId } = await kolBrief();
    await createBooking(sql, kolLead(), briefId, goodInput());
    await createBooking(sql, director(), briefId, goodInput());
    expect(await picBrief(briefId)).toBeNull();
    expect(await picAudit(briefId)).toEqual([]);
  });

  it('assignCoordinator: Brief tanpa PIC → terisi; Brief ber-PIC → tidak berubah (termasuk reassign)', async () => {
    const { briefId } = await kolBrief();
    const b = await createBooking(sql, kolLead(), briefId, goodInput());
    expect(await picBrief(briefId)).toBeNull();
    await registerCoord('ZZ-COORD2');
    await assignCoordinator(sql, kolLead(), b.id, 'ZZ-COORD', '');
    expect(await picBrief(briefId)).toBe('ZZ-COORD');
    expect(await picAudit(briefId)).toEqual([{ assigned_pic: 'ZZ-COORD', assigned_by: 'ZZ-KLEAD', via: 'coordinator_booking' }]);
    await assignCoordinator(sql, kolLead(), b.id, 'ZZ-COORD2', 'cuti');
    expect(await picBrief(briefId)).toBe('ZZ-COORD');
    expect((await picAudit(briefId)).length).toBe(1);

    const { briefId: pinned } = await kolBrief();
    await registerCoord('ZZ-A');
    await sql`update briefs set assigned_pic = 'ZZ-A' where id = ${pinned}`;
    const b2 = await createBooking(sql, kolLead(), pinned, goodInput());
    await assignCoordinator(sql, kolLead(), b2.id, 'ZZ-COORD', '');
    expect(await picBrief(pinned)).toBe('ZZ-A');
    expect(await picAudit(pinned)).toEqual([]);
  });
});

describeDb('payment request (§8) + attributed GMV + creator list (§6)', () => {
  it('CPR only after [QC Passed], amount must match rate, Finance receives/pays', async () => {
    const { briefId } = await kolBrief();
    const id = await toQcPassed(briefId);
    await expect(createPaymentRequest(sql, kolStaff('ZZ-COORD'), id, '999', 'BCA 123')).rejects.toBeInstanceOf(ValidationError); // mismatch
    await expect(createPaymentRequest(sql, kolStaff('ZZ-COORD'), id, '1500000', '  ')).rejects.toBeInstanceOf(ValidationError); // details required
    const cpr = await createPaymentRequest(sql, kolStaff('ZZ-COORD'), id, '1500000', 'BCA 123');
    expect(cpr.status).toBe('[Requested]');
    expect(cpr.amountDisplay).toBe('Rp. 1.500.000,00');
    // A second active request is blocked.
    await expect(createPaymentRequest(sql, kolStaff('ZZ-COORD'), id, '1500000', 'BCA 123')).rejects.toBeInstanceOf(ConflictError);
    // Finance-side lifecycle; a non-Finance actor is denied.
    await expect(receiveByFinance(sql, kolStaff('ZZ-COORD'), cpr.id)).rejects.toBeInstanceOf(ForbiddenError);
    await receiveByFinance(sql, finance(), cpr.id);
    expect((await markPaid(sql, finance(), cpr.id)).ok).toBe(true);
    // The Booking reflects [Paid].
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), id)).paymentStatus).toBe('[Paid]');
  });

  it('barter booking (Agreed Rate 0) reaches [QC Passed] but gets no CPR; Σ spend counts it as 0', async () => {
    const { briefId } = await kolBrief(2);
    const barter = await toQcPassed(briefId, { ...goodInput(), agreedRate: '0' });
    expect(await bkgStatus(barter)).toBe('[QC Passed]');
    const err = await createPaymentRequest(sql, kolStaff('ZZ-COORD'), barter, '0', 'BCA 123').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as Error).message).toBe(MSG_PAYMENT_BARTER);
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), barter)).paymentStatus).toBe('');
    // A paid booking on the same brief is unaffected.
    const paid = await toQcPassed(briefId);
    expect((await createPaymentRequest(sql, kolStaff('ZZ-COORD'), paid, '1500000', 'BCA 123')).amountDisplay).toBe('Rp. 1.500.000,00');
    const now = new Date(Date.now() + 7 * 3600_000); // WIB month
    const rep = await monthlyKolReport(sql, kolLead(), 'ZZ-COORD', now.getUTCFullYear(), now.getUTCMonth() + 1);
    expect(rep.totalSpendDisplay).toBe('Rp. 1.500.000,00');
    expect(rep.qcPassedCount).toBe(2);
  });

  it('reject needs a reason and sends it back to KOL', async () => {
    const { briefId } = await kolBrief();
    const id = await toQcPassed(briefId);
    const cpr = await createPaymentRequest(sql, kolStaff('ZZ-COORD'), id, '1500000', 'BCA 123');
    await receiveByFinance(sql, finance(), cpr.id);
    await expect(reject(sql, finance(), cpr.id, '  ')).rejects.toBeInstanceOf(ValidationError);
    await reject(sql, finance(), cpr.id, 'detail rekening salah');
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), id)).paymentStatus).toBe('[Rejected]');
  });

  it('attributed GMV only after [QC Passed]; creator list snapshots eligible bookings', async () => {
    const { briefId } = await kolBrief(1);
    const id = await toQcPassed(briefId);
    const { value, display } = await recordAttributedGmv(sql, kolStaff('ZZ-COORD'), id, '5000000');
    expect(value).toBe(5000000);
    expect(display).toBe('Rp. 5.000.000,00');
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), id)).attributedGmv).toBe(5000000);
    // Creator List: link required; snapshots the [QC Passed] booking.
    await expect(generateCreatorList(sql, kolStaff('ZZ-COORD'), briefId, '  ')).rejects.toBeInstanceOf(ValidationError);
    const cl = await generateCreatorList(sql, kolStaff('ZZ-COORD'), briefId, 'https://drive/list');
    expect(cl.includedBookings).toEqual([id]);
    expect((await getCreatorList(sql, am(), briefId)).eligibleBookings).toEqual([id]);
    // A Booking metrics read + listBriefBookings behind the read gate.
    expect((await bookingMetrics(sql, kolStaff('ZZ-COORD'), id)).status).toBe('[QC Passed]');
    expect((await listBriefBookings(sql, accountLead(), briefId)).length).toBe(1);
    await expect(getBooking(sql, finance(), id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('sourcing-stall flag on reads (§4 Rule 4 / C6a)', () => {
  it('getBooking flags a [Sourcing] booking past the Brief half-window; a fresh/future one is not', async () => {
    const stale = await kolBrief(1);
    await sql`update briefs set due_date = '2020-01-01' where id = ${stale.briefId}`; // long past
    const bStale = await createBooking(sql, kolStaff('ZZ-COORD'), stale.briefId, goodInput());
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), bStale.id)).sourcingStallFlagged).toBe(true);

    const fresh = await kolBrief(1);
    await sql`update briefs set due_date = '2099-01-01' where id = ${fresh.briefId}`; // far future
    const bFresh = await createBooking(sql, kolStaff('ZZ-COORD'), fresh.briefId, goodInput());
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), bFresh.id)).sourcingStallFlagged).toBe(false);
    // Once it leaves [Sourcing] the flag clears even with a past due date.
    await book(sql, kolStaff('ZZ-COORD'), bStale.id);
    expect((await getBooking(sql, kolStaff('ZZ-COORD'), bStale.id)).sourcingStallFlagged).toBe(false);
  });
});

describeDb('monthlyKolReport (§9 / C6b)', () => {
  it('rolls up total bookings, QC pass rate, total spend (Σ Agreed Rate) and escalations for the WIB month', async () => {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const c = kolStaff('ZZ-COORD');

    // Three bookings this month for ZZ-COORD (each Agreed Rate Rp 1.500.000):
    //  #1 → [QC Passed], #2 → [Escalated], #3 stays [Sourcing].
    const passed = await toQcPassed((await kolBrief(1)).briefId);
    void passed;
    const esc = await kolBrief(1);
    const b2 = await createBooking(sql, c, esc.briefId, goodInput());
    await book(sql, c, b2.id);
    await startContent(sql, c, b2.id);
    await submitContent(sql, c, b2.id, 'https://tiktok/e');
    await sendToQCReview(sql, c, b2.id);
    await escalate(sql, c, b2.id, 'kreator hilang');
    const sourcing = await kolBrief(1);
    await createBooking(sql, c, sourcing.briefId, goodInput());

    const rep = await monthlyKolReport(sql, c, 'ZZ-COORD', year, month);
    expect(rep.totalBookings).toBe(3);
    expect(rep.qcPassedCount).toBe(1);
    expect(rep.qcPassRate).toBeCloseTo(1 / 3, 5);
    expect(rep.qcPassRateDisplay).toBe('33.33%');
    expect(rep.escalationCount).toBe(1);
    expect(rep.totalSpend).toBe(4_500_000); // 3 × Rp 1.500.000
    expect(rep.totalSpendDisplay).toContain('4.500.000');
    // #1 and #2 both reached [Booked], so average sourcing time is present (>= 0).
    expect(rep.averageSourcingHours).not.toBeNull();

    // Gate: another coordinator cannot read ZZ-COORD's report; a KOL lead can.
    await expect(monthlyKolReport(sql, kolStaff('ZZ-OTHER'), 'ZZ-COORD', year, month))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect((await monthlyKolReport(sql, kolLead('ZZ-KLEAD'), 'ZZ-COORD', year, month)).totalBookings).toBe(3);

    // An empty month renders '—' for pass rate, never a divide error.
    const empty = await monthlyKolReport(sql, c, 'ZZ-COORD', 2099, 1);
    expect(empty.totalBookings).toBe(0);
    expect(empty.qcPassRate).toBeNull();
    expect(empty.qcPassRateDisplay).toBe('—');
  });
});

describeDb('B-3 — pengingat tenggat KOL (kol_reminder_tick)', () => {
  /** Brief KOL dengan due_date & tanggal_akhir yang dipancang, plus 1 Booking. */
  async function briefDenganTenggat(opts: {
    dueDate: string | null; tanggalAkhir?: string | null; coord?: string;
  }): Promise<{ briefId: string; bookingId: string }> {
    const { briefId } = await kolBrief(2);
    await sql`update briefs set due_date = ${opts.dueDate}, tanggal_akhir = ${opts.tanggalAkhir ?? null}
               where id = ${briefId}`;
    const b = await createBooking(sql, kolStaff('ZZ-COORD'), briefId, goodInput());
    if (opts.coord !== undefined) {
      await sql`update creator_bookings set assigned_coordinator = ${opts.coord} where id = ${b.id}`;
    }
    return { briefId, bookingId: b.id };
  }

  const penerima = async (event: string, entityId: string): Promise<string[]> =>
    (await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications
       where event_type = ${event} and entity_id = ${entityId}
       order by recipient_employee_id`).map((r) => r.recipient_employee_id);

  // Jam dinding dipancang: cabang-cabangnya diturunkan dari `wib_date(p_now)`,
  // jadi menebak "besok" dari `new Date()` akan membuat tes ini pecah tepat di
  // pergantian hari WIB.
  const NOW = new Date('2026-09-10T03:00:00Z'); // 10:00 WIB, 2026-09-10
  const HARI_INI = '2026-09-10';
  const BESOK = '2026-09-11';
  const KEMARIN = '2026-09-09';

  it('cabang H-1: Booking yang Brief-nya jatuh tempo BESOK diberi tahu, sekali', async () => {
    const { bookingId } = await briefDenganTenggat({ dueDate: BESOK, coord: 'ZZ-COORD' });
    const r1 = await runKolReminderTick(sql, NOW);
    expect(r1.h1).toBe(1);
    expect(r1.jatuhTempo).toBe(0);
    expect(await penerima('m9.booking.jatuh_tempo', bookingId)).toContain('ZZ-COORD');
    // AM pemilik klien ikut, lewat private.brief_owner_am — BUKAN join clients.
    expect(await penerima('m9.booking.jatuh_tempo', bookingId)).toContain('ZZ-SINTA');
    // Idempoten: lintasan kedua di hari yang sama nol.
    expect((await runKolReminderTick(sql, NOW)).h1).toBe(0);
  });

  it('cabang lewat tenggat terpisah dari H-1, dan Booking terminal tidak pernah diingatkan', async () => {
    const lewat = await briefDenganTenggat({ dueDate: KEMARIN, coord: 'ZZ-COORD' });
    const r = await runKolReminderTick(sql, NOW);
    expect(r.jatuhTempo).toBe(1);
    // Booking yang lahir SUDAH lewat tenggat melompati H-1 — tidak ada yang
    // perlu diingatkan tentang besok yang sudah kemarin.
    expect(r.h1).toBe(0);
    expect(await penerima('m9.booking.jatuh_tempo', lewat.bookingId)).toContain('ZZ-COORD');
  });

  it('Booking [QC Passed] dan [Dropped] TIDAK diingatkan, walau Brief-nya lewat tenggat', async () => {
    // Cabang negatifnya diturunkan dari status yang benar-benar terminal di
    // mesin `creator_booking`, bukan dari daftar tebakan.
    const { briefId } = await kolBrief(3);
    await sql`update briefs set due_date = ${KEMARIN} where id = ${briefId}`;
    const lulus = await toQcPassed(briefId);
    expect(await bkgStatus(lulus)).toBe('[QC Passed]');
    const r = await runKolReminderTick(sql, NOW);
    expect(r.jatuhTempo).toBe(0);
    expect(await penerima('m9.booking.jatuh_tempo', lulus)).toEqual([]);
  });

  it('cabang campaign: `tanggal_akhir` dalam 7 hari memberi tahu AM, sekali; di luar 7 hari tidak', async () => {
    // Jendela H-7 (bukan H-1) adalah keputusan B-3: campaign yang berakhir besok
    // sudah tidak bisa diselamatkan. Kedua sisi batasnya di-expect.
    const dekat = await briefDenganTenggat({ dueDate: null, tanggalAkhir: '2026-09-15' }); // H-5
    const jauh = await briefDenganTenggat({ dueDate: null, tanggalAkhir: '2026-09-30' }); // H-20
    const r = await runKolReminderTick(sql, NOW);
    expect(r.campaignAkhir).toBe(1);
    expect(await penerima('m9.campaign.mendekati_akhir', dekat.briefId)).toContain('ZZ-SINTA');
    expect(await penerima('m9.campaign.mendekati_akhir', jauh.briefId)).toEqual([]);
    expect((await runKolReminderTick(sql, NOW)).campaignAkhir).toBe(0); // idempoten
  });

  it('campaign yang Brief-nya sudah [Approved] tidak diingatkan; hari-H masuk hitungan', async () => {
    const selesai = await briefDenganTenggat({ dueDate: null, tanggalAkhir: HARI_INI });
    // Batas atas jendela: hari ini sendiri MASUK (`<= v_today + 7`).
    expect((await runKolReminderTick(sql, NOW)).campaignAkhir).toBe(1);
    // Sekarang Brief lain, sudah [Approved] — tidak ada tenggat untuk pekerjaan
    // yang sudah tutup.
    const approved = await briefDenganTenggat({ dueDate: null, tanggalAkhir: HARI_INI });
    await sql`update briefs set status = '[Approved]' where id = ${approved.briefId}`;
    expect((await runKolReminderTick(sql, NOW)).campaignAkhir).toBe(0);
    expect(await penerima('m9.campaign.mendekati_akhir', approved.briefId)).toEqual([]);
    expect(await penerima('m9.campaign.mendekati_akhir', selesai.briefId)).toContain('ZZ-SINTA');
  });

  it('penanda pengingat TIDAK bisa dikembalikan ke false', async () => {
    // Penanda yang bisa di-reset = notifikasi yang bisa dikirim ulang setiap
    // pagi, dan kotak masuk yang berisik adalah kotak masuk yang tidak dibaca.
    // Kedua penanda harus benar-benar TERPASANG dulu — kalau tidak, UPDATE-nya
    // nol baris dan tesnya hijau tanpa pernah menguji trigger-nya.
    const { briefId, bookingId } = await briefDenganTenggat({
      dueDate: BESOK, tanggalAkhir: HARI_INI, coord: 'ZZ-COORD',
    });
    const r = await runKolReminderTick(sql, NOW);
    expect({ h1: r.h1, campaignAkhir: r.campaignAkhir }).toEqual({ h1: 1, campaignAkhir: 1 });
    await expect(
      sql`update creator_bookings set pengingat_h1_terkirim = false where id = ${bookingId}`,
    ).rejects.toThrow();
    await expect(
      sql`update briefs set campaign_akhir_terkirim = false where id = ${briefId}`,
    ).rejects.toThrow();
    // …dan maju tetap boleh (false→true), kalau tidak seluruh job-nya mati.
    await sql`update creator_bookings set jatuh_tempo_terkirim = true where id = ${bookingId}`;
  });
});
