/**
 * Tests for M12 Task Execution (task.ts).
 *
 * - Unit: the pure computeMetrics core (turnaround with blocked intervals
 *   excluded, uncapped speed score, N/A / "—" rendering, revision count + flag,
 *   revision turnaround) with controlled timestamps; plus the §2/§5.3 predicates.
 * - Integration (skipped unless DATABASE_URL is set): the division-side exec
 *   edges (+ Service [In Execution] advance), PIC/SLA assignment, the block
 *   request queue with its notifications, and taskMetrics recompute-from-log.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { bi, division, permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  approveBlockRequest,
  assignAssetPic,
  assignPic,
  BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS,
  briefOutputLinkRequired,
  canExecute,
  canManageTask,
  canRequestBlock,
  canViewTask,
  computeMetrics,
  ConflictError,
  ForbiddenError,
  MSG_EXEC_FORBIDDEN,
  MSG_OUTPUT_LINK_REQUIRED,
  NotFoundError,
  pendingBlockRequests,
  rejectBlockRequest,
  resumeTask,
  reworkTask,
  setSlaTarget,
  startAssetBatch,
  startTask,
  submitAssetBatch,
  submitBlockRequest,
  submitTask,
  taskMetrics,
  ValidationError,
  type Actor,
  type Transition,
} from './task';

const creativeStaff = (id = 'ZZ-C'): Actor => ({
  employeeId: id, divisi: 'Creative', role: permission.makeRole({ division: 'Creative', level: 'staff' }),
});
const creativeLead = (id = 'ZZ-CLEAD'): Actor => ({
  employeeId: id, divisi: 'Creative', role: permission.makeRole({ division: 'Creative', level: 'spv' }),
});
const aiOptStaff = (id = 'ZZ-AIO'): Actor => ({
  employeeId: id, divisi: 'AI Optimizer', role: permission.makeRole({ division: 'AI Optimizer', level: 'staff' }),
});
const storeOpsStaff = (id = 'ZZ-SO'): Actor => ({
  employeeId: id, divisi: 'Store Operation', role: permission.makeRole({ division: 'Store Operation', level: 'staff' }),
});
const adsStaff = (id = 'ZZ-A'): Actor => ({
  employeeId: id, divisi: 'Ads', role: permission.makeRole({ division: 'Ads', level: 'staff' }),
});
const accountLead = (): Actor => ({
  employeeId: 'ZZ-ALEAD', divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'spv' }),
});
const am = (id = 'ZZ-SINTA'): Actor => ({
  employeeId: id, divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'staff' }),
});
const od = (): Actor => ({ employeeId: 'ZZ-OD', divisi: 'Management', role: permission.makeRole({ od: true }) });
const director = (): Actor => ({ employeeId: 'ZZ-DIR', divisi: 'Management', role: permission.makeRole({ director: true }) });

// ---------------------------------------------------------------------------
// Unit: pure computeMetrics (§5.1) with controlled timestamps.
// ---------------------------------------------------------------------------
const t = (h: number): Date => new Date(Date.UTC(2026, 6, 1, h, 0, 0));
const ev = (to: string, h: number): Transition => ({ to, at: t(h) });

describe('computeMetrics (§5.1/§5.2)', () => {
  it('turnaround = first In Progress → first Approved, blocked intervals excluded', () => {
    const m = computeMetrics(
      [ev('[In Progress]', 0), ev('[Blocked]', 2), ev('[In Progress]', 5), ev('[Submitted]', 6), ev('[In Review]', 7), ev('[Approved]', 8)],
      10,
    );
    // Span 0→8 = 8h; minus the 2→5 blocked interval (3h) = 5h.
    expect(m.turnaroundHours).toBe(5);
    expect(m.speedScorePct).toBe(50); // 5 / 10 * 100
    expect(m.speedScoreDisplay).toBe('50.00%');
    expect(m.approvedPeriodWib).toBe('2026-07');
  });

  it('speed score is uncapped (Rule 12) and can exceed 100%', () => {
    const m = computeMetrics([ev('[In Progress]', 0), ev('[Approved]', 30)], 10);
    expect(m.speedScorePct).toBe(300);
    expect(m.speedScoreDisplay).toBe('300.00%');
  });

  it('renders N/A before approval or with no SLA, and "—" on a zero SLA', () => {
    expect(computeMetrics([ev('[In Progress]', 0)], 10).speedScoreDisplay).toBe('N/A'); // not approved
    expect(computeMetrics([ev('[In Progress]', 0), ev('[Approved]', 5)], null).speedScoreDisplay).toBe('N/A'); // no SLA
    expect(computeMetrics([ev('[In Progress]', 0), ev('[Approved]', 5)], 0).speedScoreDisplay).toBe('—'); // div-by-zero
  });

  it('counts revisions, flags at ≥3, and measures the latest revision turnaround', () => {
    const m = computeMetrics(
      [
        ev('[In Progress]', 0), ev('[Submitted]', 2), ev('[In Review]', 3), ev('[Revision Requested]', 4),
        ev('[In Progress]', 5), ev('[Submitted]', 8), ev('[In Review]', 9), ev('[Revision Requested]', 10),
        ev('[In Progress]', 11), ev('[Submitted]', 14), ev('[In Review]', 15), ev('[Revision Requested]', 16),
      ],
      10,
    );
    expect(m.revisionCount).toBe(3);
    expect(m.revisionFlagged).toBe(true);
    expect(m.turnaroundHours).toBeNull(); // never approved
  });

  it('revision turnaround = latest Revision Requested → next Submitted', () => {
    const m = computeMetrics([ev('[Revision Requested]', 4), ev('[Submitted]', 9)], 10);
    expect(m.revisionTurnaroundHours).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// M16 §6 (LT-30/LT-31) — AM review latency split out of turnaroundHours.
// ---------------------------------------------------------------------------
describe('computeMetrics — M16 §6 AM review latency split (LT-30/LT-31)', () => {
  const d = (day: number, h: number): Date => new Date(Date.UTC(2026, 7, day, h, 0, 0)); // Aug 2026

  it('matches the PRD §6.2 worked example exactly (SLA 24h)', () => {
    // Mon 09:00 In Progress → Tue 09:00 Submitted (24h kerja, tepat target) →
    // Thu 09:00 AM opens In Review (48h AM belum buka) → Thu 11:00 Approved (2h review).
    const evs: Transition[] = [
      { to: '[In Progress]', at: d(3, 9) },
      { to: '[Submitted]', at: d(4, 9) },
      { to: '[In Review]', at: d(6, 9) },
      { to: '[Approved]', at: d(6, 11) },
    ];
    const m = computeMetrics(evs, 24);
    expect(m.turnaroundHours).toBe(74); // UNCHANGED basis — PRD §6.3 continuity
    expect(m.speedScorePct).toBeCloseTo((74 / 24) * 100, 6); // old basis, still 308.33% — untouched
    expect(m.turnaroundKerjaHours).toBe(24);
    expect(m.waktuAmBelumBukaHours).toBe(48);
    expect(m.waktuAmReviewHours).toBe(2);
    expect(m.speedScoreKerjaPct).toBe(100);
    expect(m.speedScoreKerjaDisplay).toBe('100.00%');
  });

  it('sums the AM-wait windows across EVERY revision cycle, not just the first', () => {
    const evs: Transition[] = [
      ev('[In Progress]', 0), ev('[Submitted]', 2), ev('[In Review]', 3), ev('[Revision Requested]', 4),
      ev('[In Progress]', 5), ev('[Submitted]', 8), ev('[In Review]', 9), ev('[Approved]', 10),
    ];
    const m = computeMetrics(evs, 100);
    expect(m.waktuAmBelumBukaHours).toBe(2); // (3-2) + (9-8)
    expect(m.waktuAmReviewHours).toBe(2); // (4-3) + (10-9)
    expect(m.turnaroundKerjaHours).toBe(6); // span 0→10 (10h) minus both (2h+2h)
  });

  it('is null before approval, same gate as turnaroundHours', () => {
    const m = computeMetrics([ev('[In Progress]', 0), ev('[Submitted]', 2)], 24);
    expect(m.turnaroundHours).toBeNull();
    expect(m.turnaroundKerjaHours).toBeNull();
    expect(m.waktuAmBelumBukaHours).toBeNull();
    expect(m.waktuAmReviewHours).toBeNull();
    expect(m.speedScoreKerjaDisplay).toBe('N/A');
  });

  it('subtracts [Blocked] from turnaroundKerjaHours too (same span turnaroundHours uses)', () => {
    const evs: Transition[] = [
      ev('[In Progress]', 0), ev('[Blocked]', 2), ev('[In Progress]', 5),
      ev('[Submitted]', 6), ev('[In Review]', 7), ev('[Approved]', 8),
    ];
    const m = computeMetrics(evs, 10);
    expect(m.turnaroundHours).toBe(5); // 8-0 minus 3h blocked
    expect(m.waktuAmBelumBukaHours).toBe(1); // 7-6
    expect(m.waktuAmReviewHours).toBe(1); // 8-7
    expect(m.turnaroundKerjaHours).toBe(3); // 5-1-1
  });
});

describe('task predicates', () => {
  const row = { division: 'Creative', assignedPic: '', ownerAm: 'ZZ-SINTA' };
  it('canExecute: division staff/lead (or the assigned PIC); AM + other divisions denied', () => {
    expect(canExecute(creativeStaff(), row)).toBe(true); // unassigned → any division staff
    expect(canExecute(director(), row)).toBe(true);
    expect(canExecute(adsStaff(), row)).toBe(false);
    expect(canExecute(am(), row)).toBe(false);
    // Assigned to a specific PIC → only that PIC or the division lead.
    const assigned = { division: 'Creative', assignedPic: 'ZZ-C', ownerAm: 'ZZ-SINTA' };
    expect(canExecute(creativeStaff('ZZ-C'), assigned)).toBe(true);
    expect(canExecute(creativeStaff('ZZ-OTHER'), assigned)).toBe(false);
    expect(canExecute(creativeLead(), assigned)).toBe(true);
  });
  it('canManageTask: division lead / Director only', () => {
    expect(canManageTask(creativeLead(), 'Creative')).toBe(true);
    expect(canManageTask(director(), 'Creative')).toBe(true);
    expect(canManageTask(creativeStaff(), 'Creative')).toBe(false);
  });
  it('canRequestBlock: division staff/lead, owning AM, or Director', () => {
    expect(canRequestBlock(creativeStaff(), row)).toBe(true);
    expect(canRequestBlock(am(), row)).toBe(true); // owning AM
    expect(canRequestBlock(adsStaff(), row)).toBe(false);
  });
  it('canViewTask: OD/Director/Account-lead/owner-AM/target-division', () => {
    expect(canViewTask(od(), 'ZZ-SINTA', 'Creative')).toBe(true);
    expect(canViewTask(accountLead(), 'ZZ-SINTA', 'Creative')).toBe(true);
    expect(canViewTask(am(), 'ZZ-SINTA', 'Creative')).toBe(true);
    expect(canViewTask(creativeStaff(), 'ZZ-SINTA', 'Creative')).toBe(true);
    expect(canViewTask(adsStaff(), 'ZZ-SINTA', 'Creative')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Integration (real Postgres).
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
async function insertService(id: string, clientId: string, status: string): Promise<void> {
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${id}, ${clientId}, 'MSV-X', 1, 'Svc', '10000000.00', 'rule', ${status}, false, 'ZZ-TEST')`;
}
async function insertBrief(id: string, svcId: string, division: string, status: string, pic: string | null): Promise<void> {
  await sql`
    insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, deliverable_type,
      quantity_target, priority, recurring, created_by)
    values (${id}, ${svcId}, 'Brief', ${status}, ${division}, ${pic}, 'Video', 1, 'High', false, 'ZZ-TEST')`;
}
async function registerStaff(id: string, division: string, level: string): Promise<void> {
  const jab = `ZZ-${division}-${level}`;
  await sql`
    insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${id}, ${id + '@mea.id'}, ${division}, ${jab}, true, 'ZZ-TEST') on conflict (employee_id) do nothing`;
  await sql`
    insert into role_mappings (divisi, jabatan, division, level, created_by)
    values (${division}, ${jab}, ${division}, ${level}, 'ZZ-TEST') on conflict (divisi, jabatan) do nothing`;
}

/** A released client + [Briefed] service + a [To Do] Creative brief. Returns ids. */
async function briefFixture(status = '[To Do]', pic: string | null = null, division = 'Creative'): Promise<{ briefId: string; svcId: string }> {
  const clientId = uid('CLI');
  const svcId = uid('SVC');
  const briefId = uid('BRF');
  await insertClient(clientId, 'ZZ-SINTA');
  await insertService(svcId, clientId, '[Briefed]');
  await insertBrief(briefId, svcId, division, status, pic);
  return { briefId, svcId };
}

const briefStatus = async (id: string): Promise<string> =>
  (await sql<{ status: string }[]>`select status from briefs where id = ${id}`)[0].status;
const svcStatus = async (id: string): Promise<string> =>
  (await sql<{ status: string }[]>`select status from services where id = ${id}`)[0].status;
const notifCount = async (recipient: string, event: string, entityId: string): Promise<number> =>
  Number((await sql<{ n: string }[]>`
    select count(*) as n from notifications
    where recipient_employee_id = ${recipient} and event_type = ${event} and entity_id = ${entityId}`)[0].n);

async function insertAsset(
  id: string, briefId: string, sequenceNo: number, status: string, pic: string | null = null,
): Promise<void> {
  await sql`
    insert into assets (id, brief_id, asset_type, sequence_no, assigned_pic, status, created_by)
    values (${id}, ${briefId}, 'Video', ${sequenceNo}, ${pic}, ${status}, 'ZZ-TEST')`;
}
const assetStatus = async (id: string): Promise<string> =>
  (await sql<{ status: string }[]>`select status from assets where id = ${id}`)[0].status;
const assetOutputLink = async (id: string): Promise<string | null> =>
  (await sql<{ output_link: string | null }[]>`select output_link from assets where id = ${id}`)[0].output_link;
const assetTransitionAuditCount = async (id: string): Promise<number> =>
  Number((await sql<{ n: string }[]>`
    select count(*) as n from audit_log
     where entity_type = 'asset' and entity_id = ${id} and action like 'transition:%'`)[0].n);
const briefTransitionAuditCount = async (id: string): Promise<number> =>
  Number((await sql<{ n: string }[]>`
    select count(*) as n from audit_log
     where entity_type = 'brief' and entity_id = ${id} and action like 'transition:%'`)[0].n);

afterAll(async () => {
  if (sql) await sql.end();
});
afterEach(async () => {
  if (!sql) return;
  // notifications + audit_log are append-only; never cleaned (assertions scope by entity id).
  await sql`delete from brief_block_requests where created_by like 'ZZ-%'`;
  await sql`delete from asset_block_requests where created_by like 'ZZ-%'`;
  await sql`delete from assets where created_by like 'ZZ-%'`;
  await sql`delete from briefs where created_by like 'ZZ-%'`;
  await sql`delete from services where created_by like 'ZZ-%'`;
  await sql`delete from contracts where created_by like 'ZZ-%'`;
  await sql`delete from clients where created_by like 'ZZ-%'`;
  await sql`delete from employees where created_by like 'ZZ-%'`;
  await sql`delete from role_mappings where created_by like 'ZZ-%'`;
});

describeDb('execution edges (§3)', () => {
  it('startTask [To Do]→[In Progress] advances the parent Service to [In Execution]', async () => {
    const { briefId, svcId } = await briefFixture();
    expect((await startTask(sql, creativeStaff(), briefId)).ok).toBe(true);
    expect(await briefStatus(briefId)).toBe('[In Progress]');
    expect(await svcStatus(svcId)).toBe('[In Execution]');
  });

  // Bug Tim OD 2026-11-24 (b): Advertiser mengambil brief sendiri → PIC "—".
  // Akar: model klaim mengizinkan Start tanpa PIC tapi tidak mencatat pengambil.
  it('ambil sendiri: staff yang Start Brief tanpa PIC tercatat sebagai PIC (diaudit); PIC lama tidak ditimpa; lead tidak jadi PIC', async () => {
    const { briefId } = await briefFixture('[To Do]', null, 'Ads');
    await startTask(sql, adsStaff('ZZ-A'), briefId);
    expect((await sql<{ assigned_pic: string }[]>`select assigned_pic from briefs where id=${briefId}`)[0].assigned_pic).toBe('ZZ-A');
    const audit = await sql<{ after_json: { via: string; assigned_pic: string } }[]>`
      select after_json from audit_log where entity_type='brief' and entity_id=${briefId} and action='pic_assigned'`;
    expect(audit.map((a) => [a.after_json.assigned_pic, a.after_json.via])).toEqual([['ZZ-A', 'ambil_sendiri']]);

    // Sudah ber-PIC → tidak ditimpa (PIC sendiri yang Start).
    const pinned = await briefFixture('[To Do]', 'ZZ-A2', 'Ads');
    await startTask(sql, adsStaff('ZZ-A2'), pinned.briefId);
    expect((await sql<{ assigned_pic: string }[]>`select assigned_pic from briefs where id=${pinned.briefId}`)[0].assigned_pic).toBe('ZZ-A2');

    // Director yang Start tidak menjadi PIC (PIC = staff divisi tujuan).
    const byDir = await briefFixture('[To Do]', null, 'Ads');
    await startTask(sql, director(), byDir.briefId);
    expect((await sql<{ assigned_pic: string | null }[]>`select assigned_pic from briefs where id=${byDir.briefId}`)[0].assigned_pic).toBeNull();
  });

  it('submit + rework cycle stays on the same brief', async () => {
    const { briefId } = await briefFixture();
    await startTask(sql, creativeStaff(), briefId);
    expect((await submitTask(sql, creativeStaff(), briefId, 'https://drive.google.com/hasil')).ok).toBe(true);
    expect(await briefStatus(briefId)).toBe('[Submitted]');
    // Drive to Revision Requested via the AM review edges is M6; here set it directly is not allowed —
    // instead verify rework from a Revision-Requested fixture.
    const rr = await briefFixture('[Revision Requested]');
    expect((await reworkTask(sql, creativeStaff(), rr.briefId)).ok).toBe(true);
    expect(await briefStatus(rr.briefId)).toBe('[In Progress]');
  });

  it('§2 Rule 1 exec gate: division staff/Director allowed; AM + other divisions denied', async () => {
    for (const actor of [creativeStaff(), director()]) {
      const { briefId } = await briefFixture();
      await expect(startTask(sql, actor, briefId)).resolves.toBeTruthy();
    }
    for (const actor of [am(), adsStaff(), accountLead()]) {
      const { briefId } = await briefFixture();
      await expect(startTask(sql, actor, briefId)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('a wrong source state is a conflict; a vendor-dispatched brief is not a task', async () => {
    const { briefId } = await briefFixture('[In Progress]');
    await expect(startTask(sql, creativeStaff(), briefId)).rejects.toBeInstanceOf(ConflictError); // not [To Do]
    const ls = await briefFixture('[Dispatched to Vendor]');
    await expect(startTask(sql, creativeStaff(), ls.briefId)).rejects.toBeInstanceOf(ConflictError);
    await expect(startTask(sql, creativeStaff(), 'BRF-GHOST-0')).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Link hasil pengerjaan Brief-as-task (keputusan 2026-12-16, Meryntan 15-12).
// ---------------------------------------------------------------------------
describe('BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS', () => {
  it('wajib untuk SEMUA divisi eksekusi (= divisi yang boleh menerima Brief; keputusan Yohan 16-12)', () => {
    expect(BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS).toEqual(division.briefAssignableNames());
    for (const d of ['AI Optimizer', 'Store Operation', 'Creative', 'Ads', 'KOL', 'Live Stream']) {
      expect(briefOutputLinkRequired(d)).toBe(true);
    }
    expect(briefOutputLinkRequired('Divisi Lama Tak Terdaftar')).toBe(false);
  });
});

describeDb('submitTask — link hasil pengerjaan (2026-12-16)', () => {
  const briefLink = async (id: string): Promise<string | null> =>
    (await sql<{ output_link: string | null }[]>`select output_link from briefs where id = ${id}`)[0].output_link;

  it('AI Optimizer: submit dengan link → [Submitted] dan link tersimpan (di-trim)', async () => {
    const { briefId } = await briefFixture('[In Progress]', 'ZZ-AIO', 'AI Optimizer');
    expect((await submitTask(sql, aiOptStaff(), briefId, '  https://drive.google.com/x  ')).ok).toBe(true);
    expect(await briefStatus(briefId)).toBe('[Submitted]');
    expect(await briefLink(briefId)).toBe('https://drive.google.com/x');
  });

  it('AI Optimizer: tanpa link → MSG_OUTPUT_LINK_REQUIRED, status tetap [In Progress], nol transisi', async () => {
    const { briefId } = await briefFixture('[In Progress]', 'ZZ-AIO', 'AI Optimizer');
    const before = await briefTransitionAuditCount(briefId);
    for (const link of [undefined, '', '   ']) {
      await expect(submitTask(sql, aiOptStaff(), briefId, link)).rejects.toMatchObject({ message: MSG_OUTPUT_LINK_REQUIRED });
      await expect(submitTask(sql, aiOptStaff(), briefId, link)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await briefStatus(briefId)).toBe('[In Progress]');
    expect(await briefLink(briefId)).toBeNull();
    expect(await briefTransitionAuditCount(briefId)).toBe(before);
  });

  it('Store Operation: link juga wajib (semua divisi eksekusi) — tanpa link ditolak; dengan link tersimpan', async () => {
    const a = await briefFixture('[In Progress]', 'ZZ-SO', 'Store Operation');
    await expect(submitTask(sql, storeOpsStaff(), a.briefId)).rejects.toMatchObject({ message: MSG_OUTPUT_LINK_REQUIRED });
    expect(await briefStatus(a.briefId)).toBe('[In Progress]');
    expect(await briefLink(a.briefId)).toBeNull();
    const b = await briefFixture('[In Progress]', 'ZZ-SO', 'Store Operation');
    expect((await submitTask(sql, storeOpsStaff(), b.briefId, 'https://docs.google.com/y')).ok).toBe(true);
    expect(await briefLink(b.briefId)).toBe('https://docs.google.com/y');
  });

  it('rework → submit ulang dengan link baru: link terganti (tidak beku sebelum [Approved])', async () => {
    const { briefId } = await briefFixture('[Revision Requested]', 'ZZ-AIO', 'AI Optimizer');
    await sql`update briefs set output_link = 'https://drive.google.com/lama' where id = ${briefId}`;
    expect((await reworkTask(sql, aiOptStaff(), briefId)).ok).toBe(true);
    expect((await submitTask(sql, aiOptStaff(), briefId, 'https://drive.google.com/baru')).ok).toBe(true);
    expect(await briefStatus(briefId)).toBe('[Submitted]');
    expect(await briefLink(briefId)).toBe('https://drive.google.com/baru');
  });
});

describeDb('submitAssetBatch / startAssetBatch (C2, Revisi Sales/Creative/Performa)', () => {
  it('atomicity: one bad row rejects the WHOLE batch — nothing written, not even the good rows', async () => {
    const { briefId } = await briefFixture('[In Progress]');
    const ready = [uid('AST'), uid('AST'), uid('AST'), uid('AST')];
    for (const [i, id] of ready.entries()) {
      await insertAsset(id, briefId, i + 1, '[In Progress]', 'ZZ-C');
    }
    const stillTodo = uid('AST');
    await insertAsset(stillTodo, briefId, 5, '[To Do]', 'ZZ-C');

    const lines = [...ready, stillTodo].map((assetId) => ({ assetId, outputLink: 'https://drive/x' }));
    const report = await submitAssetBatch(sql, creativeStaff('ZZ-C'), briefId, lines);
    expect(report.applied).toBe(0);
    expect(report.rejected).toBe(1);
    expect(report.rows).toHaveLength(5);
    expect(report.rejections).toHaveLength(1);
    expect(report.rejections[0].assetId).toBe(stillTodo);
    expect(report.rejections[0].reason).toBe(bi.TRANSITION_NOT_ALLOWED);

    // Re-read all five: zero moved, zero link written, zero new transition row.
    for (const id of ready) {
      expect(await assetStatus(id)).toBe('[In Progress]');
      expect(await assetOutputLink(id)).toBeNull();
      expect(await assetTransitionAuditCount(id)).toBe(0);
    }
    expect(await assetStatus(stillTodo)).toBe('[To Do]');
    expect(await briefStatus(briefId)).toBe('[In Progress]'); // roll-up never ran
  });

  it('one rejection case per BI constant, asserted against the exported constant', async () => {
    const { briefId } = await briefFixture('[In Progress]');

    // Not found — id belongs to a different Brief entirely.
    const other = await briefFixture('[In Progress]');
    const foreignAsset = uid('AST');
    await insertAsset(foreignAsset, other.briefId, 1, '[In Progress]', 'ZZ-C');
    const notFound = await submitAssetBatch(sql, creativeStaff('ZZ-C'), briefId, [{ assetId: foreignAsset, outputLink: 'x' }]);
    expect(notFound.rejections[0].reason).toBe('[aset tidak ditemukan]');

    // Forbidden — an Ads staff cannot execute a Creative asset.
    const forbiddenAsset = uid('AST');
    await insertAsset(forbiddenAsset, briefId, 1, '[In Progress]', null);
    const forbidden = await submitAssetBatch(sql, adsStaff(), briefId, [{ assetId: forbiddenAsset, outputLink: 'x' }]);
    expect(forbidden.rejections[0].reason).toBe(MSG_EXEC_FORBIDDEN);

    // Wrong source state — still [To Do].
    const todoAsset = uid('AST');
    await insertAsset(todoAsset, briefId, 2, '[To Do]', 'ZZ-C');
    const wrongState = await submitAssetBatch(sql, creativeStaff('ZZ-C'), briefId, [{ assetId: todoAsset, outputLink: 'x' }]);
    expect(wrongState.rejections[0].reason).toBe(bi.TRANSITION_NOT_ALLOWED);

    // Blank output link.
    const noLinkAsset = uid('AST');
    await insertAsset(noLinkAsset, briefId, 3, '[In Progress]', 'ZZ-C');
    const noLink = await submitAssetBatch(sql, creativeStaff('ZZ-C'), briefId, [{ assetId: noLinkAsset, outputLink: '  ' }]);
    expect(noLink.rejections[0].reason).toBe(MSG_OUTPUT_LINK_REQUIRED);
  });

  it('§2 Rule 1 exec gate applies per row, not to the whole call: Director always allowed', async () => {
    const { briefId } = await briefFixture('[In Progress]');
    const id = uid('AST');
    await insertAsset(id, briefId, 1, '[In Progress]', 'ZZ-C');
    const report = await submitAssetBatch(sql, director(), briefId, [{ assetId: id, outputLink: 'https://drive/x' }]);
    expect(report.applied).toBe(1);
    expect(await assetStatus(id)).toBe('[Submitted]');
  });

  it('clean batch of N applies all N, writes exactly N asset audit rows (not one shared row), and turnaround differs per asset', async () => {
    const { briefId } = await briefFixture('[In Progress]');
    const ids = [uid('AST'), uid('AST'), uid('AST')];
    for (const [i, id] of ids.entries()) {
      await insertAsset(id, briefId, i + 1, '[To Do]', 'ZZ-C');
    }
    // Start them at DIFFERENT times (own transactions) so each has its own
    // [In Progress] timestamp — proves a later batch submit doesn't collapse
    // per-asset turnaround to one shared number (M7 §5 Rule 1 / Speed Score).
    for (const id of ids) {
      const r = await startAssetBatch(sql, creativeStaff('ZZ-C'), briefId, [id]);
      expect(r.applied).toBe(1);
    }
    const startedAt = new Map<string, Date>();
    for (const id of ids) {
      const [row] = await sql<{ created_at: Date }[]>`
        select created_at from audit_log
         where entity_type = 'asset' and entity_id = ${id} and action = 'transition:[To Do]->[In Progress]'`;
      startedAt.set(id, row.created_at);
      // Space them out so the timestamps are unambiguously distinct even on a fast machine.
      await new Promise((r2) => setTimeout(r2, 5));
    }
    expect(new Set([...startedAt.values()].map((d) => d.getTime())).size).toBe(ids.length);

    const lines = ids.map((assetId) => ({ assetId, outputLink: 'https://drive/x' }));
    const report = await submitAssetBatch(sql, creativeStaff('ZZ-C'), briefId, lines);
    expect(report.applied).toBe(ids.length);
    expect(report.rejected).toBe(0);
    expect(report.rows.map((r) => r.sequenceNo)).toEqual([1, 2, 3]);

    for (const id of ids) {
      expect(await assetStatus(id)).toBe('[Submitted]');
      expect(await assetTransitionAuditCount(id)).toBe(2); // start + submit, PER asset
    }
    // The [In Progress] timestamps recorded above still differ — the submit
    // batch didn't rewrite or collapse them.
    expect(new Set([...startedAt.values()].map((d) => d.getTime())).size).toBe(ids.length);

    // All 3 of 3 assets reached [Submitted] -> the Brief roll-up follows, in
    // ONE chain of transitions (no duplicate [In Progress]->[Submitted] hop).
    expect(await briefStatus(briefId)).toBe('[Submitted]');
    expect(await briefTransitionAuditCount(briefId)).toBe(1);
  });

  it('startAssetBatch drives [To Do] -> [In Progress] only — never auto-advances to [Submitted]', async () => {
    const { briefId } = await briefFixture('[In Progress]');
    const id = uid('AST');
    await insertAsset(id, briefId, 1, '[To Do]', 'ZZ-C');
    const report = await startAssetBatch(sql, creativeStaff('ZZ-C'), briefId, [id]);
    expect(report.applied).toBe(1);
    expect(await assetStatus(id)).toBe('[In Progress]');
  });

  it('rejects an empty batch and an unknown Brief without touching anything', async () => {
    const { briefId } = await briefFixture('[In Progress]');
    await expect(submitAssetBatch(sql, creativeStaff('ZZ-C'), briefId, [])).rejects.toBeInstanceOf(ValidationError);
    await expect(submitAssetBatch(sql, creativeStaff('ZZ-C'), 'BRF-GHOST-0', [{ assetId: 'AST-GHOST-0' }]))
      .rejects.toBeInstanceOf(NotFoundError);
  });
});

describeDb('assign PIC + set SLA (§5.3)', () => {
  it('the division lead assigns an active division-staff PIC (audited); bad PIC rejected', async () => {
    const { briefId } = await briefFixture();
    await registerStaff('ZZ-C', 'Creative', 'staff');
    await expect(assignPic(sql, creativeStaff(), briefId, 'ZZ-C')).rejects.toBeInstanceOf(ForbiddenError); // staff cannot assign
    await assignPic(sql, creativeLead(), briefId, 'ZZ-C');
    expect((await sql<{ assigned_pic: string }[]>`select assigned_pic from briefs where id=${briefId}`)[0].assigned_pic).toBe('ZZ-C');
    // An Ads staff is not a valid Creative PIC.
    await registerStaff('ZZ-A', 'Ads', 'staff');
    await expect(assignPic(sql, creativeLead(), briefId, 'ZZ-A')).rejects.toBeInstanceOf(ValidationError);
    await expect(assignPic(sql, creativeLead(), briefId, '  ')).rejects.toBeInstanceOf(ValidationError);
  });

  // Tim OD 2026-11-24 (a): Head of Account boleh menetapkan/mengganti PIC Ads —
  // HANYA PIC Brief Ads; SLA tetap lead divisi, Brief divisi lain tetap tertutup.
  it('Head of Account menetapkan & mengganti PIC Ads (diaudit); tidak untuk Creative dan tidak untuk SLA', async () => {
    const { briefId } = await briefFixture('[To Do]', null, 'Ads');
    await registerStaff('ZZ-A', 'Ads', 'staff');
    await registerStaff('ZZ-A2', 'Ads', 'staff');
    await assignPic(sql, accountLead(), briefId, 'ZZ-A');
    await assignPic(sql, accountLead(), briefId, 'ZZ-A2'); // ganti
    expect((await sql<{ assigned_pic: string }[]>`select assigned_pic from briefs where id=${briefId}`)[0].assigned_pic).toBe('ZZ-A2');
    const audit = await sql<{ n: string }[]>`
      select count(*) as n from audit_log where entity_type='brief' and entity_id=${briefId} and action='pic_assigned'`;
    expect(Number(audit[0].n)).toBe(2);
    // PIC tetap wajib staff Ads aktif.
    await registerStaff('ZZ-C', 'Creative', 'staff');
    await expect(assignPic(sql, accountLead(), briefId, 'ZZ-C')).rejects.toBeInstanceOf(ValidationError);
    // AM biasa (bukan Head of Account) ditolak; SLA tetap bukan hak Head of Account.
    await expect(assignPic(sql, am(), briefId, 'ZZ-A')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setSlaTarget(sql, accountLead(), briefId, 24)).rejects.toBeInstanceOf(ForbiddenError);
    // Brief Creative tidak ikut terbuka.
    const crea = await briefFixture();
    await expect(assignPic(sql, accountLead(), crea.briefId, 'ZZ-C')).rejects.toBeInstanceOf(ForbiddenError);
  });

  // Keluhan (c) Meryntan 15-12-2026: Tetapkan PIC tidak membunyikan lonceng PIC.
  // Katalog v32 `m12.task.pic_ditugaskan`, hanya ke PIC BARU.
  const PIC_EVENT = 'm12.task.pic_ditugaskan';
  const aiOptLead = (): Actor => ({
    employeeId: 'ZZ-AILEAD', divisi: 'AI Optimizer', role: permission.makeRole({ division: 'AI Optimizer', level: 'spv' }),
  });
  const picNotifs = async (entityId: string) => sql<{ recipient_employee_id: string; entity_type: string; deep_link: string }[]>`
    select recipient_employee_id, entity_type, deep_link from notifications
     where event_type = ${PIC_EVENT} and entity_id = ${entityId}`;

  it('Tetapkan PIC Brief (Lead AI Optimizer) → tepat 1 notifikasi ke PIC baru, entity brief, link /tasks/{id}', async () => {
    const { briefId } = await briefFixture('[To Do]', null, 'AI Optimizer');
    await registerStaff('ZZ-STAFF', 'AI Optimizer', 'staff');
    await assignPic(sql, aiOptLead(), briefId, 'ZZ-STAFF');
    const rows = await picNotifs(briefId);
    expect(rows).toHaveLength(1);
    expect(rows[0].recipient_employee_id).toBe('ZZ-STAFF');
    expect(rows[0].entity_type).toBe('brief');
    expect(rows[0].deep_link.startsWith(`/tasks/${briefId}?`)).toBe(true);
    expect(rows[0].deep_link).toContain('judul=Brief');
  });

  it('Tetapkan PIC Asset (lead Creative) → 1 notifikasi ke PIC aset, entity asset', async () => {
    const { briefId } = await briefFixture('[In Progress]');
    const assetId = uid('AST');
    await insertAsset(assetId, briefId, 1, '[To Do]');
    await registerStaff('ZZ-C', 'Creative', 'staff');
    await assignAssetPic(sql, creativeLead(), assetId, 'ZZ-C');
    const rows = await picNotifs(assetId);
    expect(rows).toHaveLength(1);
    expect(rows[0].recipient_employee_id).toBe('ZZ-C');
    expect(rows[0].entity_type).toBe('asset');
  });

  it('PIC yang sama ditetapkan dua kali → notifikasi kedua tidak terkirim; ganti PIC → hanya PIC baru', async () => {
    const { briefId } = await briefFixture();
    await registerStaff('ZZ-C', 'Creative', 'staff');
    await registerStaff('ZZ-C2', 'Creative', 'staff');
    await assignPic(sql, creativeLead(), briefId, 'ZZ-C');
    await assignPic(sql, creativeLead(), briefId, 'ZZ-C');
    expect(await notifCount('ZZ-C', PIC_EVENT, briefId)).toBe(1);
    await assignPic(sql, creativeLead(), briefId, 'ZZ-C2');
    expect(await notifCount('ZZ-C2', PIC_EVENT, briefId)).toBe(1);
    expect(await notifCount('ZZ-C', PIC_EVENT, briefId)).toBe(1); // PIC lama tidak diberi tahu
  });

  it('penetapan ditolak (PIC bukan staff divisi / aktor tak berhak) → nol notifikasi', async () => {
    const { briefId } = await briefFixture();
    await registerStaff('ZZ-A', 'Ads', 'staff');
    await registerStaff('ZZ-C', 'Creative', 'staff');
    await expect(assignPic(sql, creativeLead(), briefId, 'ZZ-A')).rejects.toBeInstanceOf(ValidationError);
    await expect(assignPic(sql, creativeStaff(), briefId, 'ZZ-C')).rejects.toBeInstanceOf(ForbiddenError);
    expect(await picNotifs(briefId)).toHaveLength(0);
  });

  it('the division lead sets a positive SLA target (audited); non-positive rejected', async () => {
    const { briefId } = await briefFixture();
    await expect(setSlaTarget(sql, creativeLead(), briefId, 0)).rejects.toBeInstanceOf(ValidationError);
    await setSlaTarget(sql, creativeLead(), briefId, 48);
    expect(Number((await sql<{ sla_target_hours: string }[]>`select sla_target_hours from briefs where id=${briefId}`)[0].sla_target_hours)).toBe(48);
    await expect(setSlaTarget(sql, creativeStaff(), briefId, 24)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('block workflow (§5.3a)', () => {
  it('staff requests, lead approves → [Blocked], resume → [In Progress]; requester notified', async () => {
    const { briefId } = await briefFixture();
    await registerStaff('ZZ-CLEAD', 'Creative', 'lead'); // a recipient for the submitted event
    await startTask(sql, creativeStaff(), briefId); // [In Progress]
    const req = await submitBlockRequest(sql, creativeStaff(), briefId, 'menunggu aset klien');
    expect(req.status).toBe('pending');
    expect(await notifCount('ZZ-CLEAD', 'm12.block_request.submitted', briefId)).toBe(1);
    // A staff member cannot decide a request.
    await expect(approveBlockRequest(sql, creativeStaff(), briefId, req.id)).rejects.toBeInstanceOf(ForbiddenError);
    await approveBlockRequest(sql, creativeLead(), briefId, req.id);
    expect(await briefStatus(briefId)).toBe('[Blocked]');
    expect(await notifCount('ZZ-C', 'm12.block_request.decided', briefId)).toBe(1); // requester notified
    // A resolved request cannot be decided again.
    await expect(approveBlockRequest(sql, creativeLead(), briefId, req.id)).rejects.toBeInstanceOf(ConflictError);
    // Resume back to [In Progress].
    expect((await resumeTask(sql, creativeLead(), briefId)).ok).toBe(true);
    expect(await briefStatus(briefId)).toBe('[In Progress]');
  });

  it('reject closes the request without moving the task; reason mandatory', async () => {
    const { briefId } = await briefFixture();
    await startTask(sql, creativeStaff(), briefId);
    await expect(submitBlockRequest(sql, creativeStaff(), briefId, '  ')).rejects.toBeInstanceOf(ValidationError);
    const req = await submitBlockRequest(sql, creativeStaff(), briefId, 'alasan');
    await rejectBlockRequest(sql, creativeLead(), briefId, req.id);
    expect(await briefStatus(briefId)).toBe('[In Progress]'); // unchanged
    await expect(approveBlockRequest(sql, creativeLead(), briefId, 'BBR-GHOST-0')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('pendingBlockRequests: a division lead sees own-division pending, others see none', async () => {
    const { briefId } = await briefFixture();
    await startTask(sql, creativeStaff(), briefId);
    await submitBlockRequest(sql, creativeStaff(), briefId, 'x');
    expect((await pendingBlockRequests(sql, creativeLead())).some((r) => r.entityId === briefId)).toBe(true);
    expect((await pendingBlockRequests(sql, adsStaff())).some((r) => r.entityId === briefId)).toBe(false);
    expect((await pendingBlockRequests(sql, director())).some((r) => r.entityId === briefId)).toBe(true);
  });
});

describeDb('taskMetrics (recompute-from-log)', () => {
  it('reflects status + SLA, N/A until approved, and the read gate', async () => {
    const { briefId } = await briefFixture();
    await setSlaTarget(sql, creativeLead(), briefId, 24);
    await startTask(sql, creativeStaff(), briefId);
    const m = await taskMetrics(sql, creativeStaff(), briefId);
    expect(m.status).toBe('[In Progress]');
    expect(m.slaTargetHours).toBe(24);
    expect(m.turnaroundHours).toBeNull(); // not approved yet
    expect(m.speedScoreDisplay).toBe('N/A');
    expect(m.revisionCount).toBe(0);
    // Read gate: an unrelated Ads staff cannot view a Creative task.
    await expect(taskMetrics(sql, adsStaff(), briefId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(taskMetrics(sql, creativeStaff(), 'BRF-GHOST-0')).rejects.toBeInstanceOf(NotFoundError);
  });
});
