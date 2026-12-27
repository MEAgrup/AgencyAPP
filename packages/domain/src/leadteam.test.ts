/**
 * Keputusan 2026-12-15 — Lead = cakupan TIM, SPV = cakupan SE-DIVISI.
 *
 * Domain: layered `spv`/`lead` (Direktur, OD, HR), penugasan anggota tim
 * (Direktur / OD / HR / SPV sedivisi; SPV beda divisi, Lead, staff ditolak),
 * Level Akses di direktori (turunan employee_claims), `withLeadTeam`, dan satu
 * gerbang aksi ber-tim (Penugasan) ujung ke ujung. Baris `ZZT-` dibersihkan.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  attachEmployeeAccess,
  ForbiddenError,
  listEmployees,
  listLeadTeamMembers,
  listLeads,
  MSG_LAYERED_ROLE_DENIED,
  MSG_LEADERSHIP_ROLE_DENIED,
  MSG_LEAD_TEAM_DENIED,
  MSG_LEAD_TEAM_NOT_LEAD,
  MSG_LEAD_TEAM_SELF,
  setLayeredRole,
  setLeadTeamMember,
  ValidationError,
} from './admin';
import { withLeadTeam } from './leadteam';
import * as internaltask from './internaltask';

type Actor = permission.Actor;

const url = process.env.DATABASE_URL;
const sql: Sql | null = url ? createClient(url) : null;
const describeDb = url ? describe : describe.skip;

const mk = (id: string, division: string, level: string, extra: Partial<permission.Role> = {}): Actor => ({
  employeeId: id,
  role: permission.makeRole({ division, level, ...extra }),
});
const director = (): Actor => mk('ZZT-DIR', '', '', { director: true });
const od = (): Actor => mk('ZZT-OD', '', '', { od: true });
const hrStaff = (): Actor => mk('ZZT-HR', 'HR', 'staff');
const spvAccount = (): Actor => mk('ZZT-SPVACC', 'Account', 'spv');
const spvKol = (): Actor => mk('ZZT-SPVKOL', 'KOL', 'spv');

const LEAD = 'ZZT-LEAD';
const AM = 'ZZT-AM';
const KOL = 'ZZT-KOL';
const SO = 'ZZT-SO';

afterAll(async () => {
  if (sql) await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`delete from lead_team_members where lead_employee_id like 'ZZT-%'`;
  await sql`delete from internal_tasks where created_by like 'ZZT-%'`;
  await sql`delete from employee_layered_roles where employee_id like 'ZZT-%'`;
  await sql`delete from employees where employee_id like 'ZZT-%'`;
  await sql`delete from role_mappings where created_by = 'ZZT-SEED'`;
});

async function seed(): Promise<void> {
  const s = sql!;
  await s`
    insert into role_mappings (divisi, jabatan, division, level, created_by) values
      ('ZZT-ACC', 'ZZT-AM', 'Account', 'staff', 'ZZT-SEED'),
      ('ZZT-KOLD', 'ZZT-KOLJ', 'KOL', 'staff', 'ZZT-SEED'),
      ('ZZT-SOD', 'ZZT-SOJ', 'Store Operation', 'staff', 'ZZT-SEED')
    on conflict (divisi, jabatan) do nothing`;
  await s`
    insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by) values
      (${LEAD}, 'ZZT Lead', 'zzt.lead@zz.local', 'ZZT-ACC', 'ZZT-AM', true, 'ZZT-DIR'),
      (${AM},   'ZZT Am',   'zzt.am@zz.local',   'ZZT-ACC', 'ZZT-AM', true, 'ZZT-DIR'),
      (${KOL},  'ZZT Kol',  'zzt.kol@zz.local',  'ZZT-KOLD', 'ZZT-KOLJ', true, 'ZZT-DIR'),
      (${SO},   'ZZT So',   'zzt.so@zz.local',   'ZZT-SOD', 'ZZT-SOJ', true, 'ZZT-DIR')`;
}

async function auditCount(entityId: string, entityType: string): Promise<number> {
  const r = await sql!<{ n: number }[]>`
    select count(*)::int as n from audit_log where entity_type = ${entityType} and entity_id = ${entityId}`;
  return r[0].n;
}

describeDb('layered spv / lead (Direktur, OD, HR)', () => {
  it('Direktur mengaktifkan spv dan lead; spv menang; beraudit', async () => {
    await seed();
    const before = await auditCount(LEAD, 'layered_role');
    await setLayeredRole(sql!, director(), LEAD, 'lead', true);
    let [c] = await sql!<{ level: string }[]>`select public.employee_claims(${LEAD})->>'level' as level`;
    expect(c.level).toBe('lead');
    await setLayeredRole(sql!, director(), LEAD, 'spv', true);
    [c] = await sql!<{ level: string }[]>`select public.employee_claims(${LEAD})->>'level' as level`;
    expect(c.level).toBe('spv');
    expect(await auditCount(LEAD, 'layered_role')).toBe(before + 2);
    await setLayeredRole(sql!, director(), LEAD, 'spv', false);
    [c] = await sql!<{ level: string }[]>`select public.employee_claims(${LEAD})->>'level' as level`;
    expect(c.level).toBe('lead');
  });

  it('SPV ditolak; OD dan HR tetap tidak boleh memberi OD/Direktur', async () => {
    await seed();
    for (const role of ['spv', 'lead']) {
      await expect(setLayeredRole(sql!, spvAccount(), LEAD, role, true)).rejects.toThrow(MSG_LEADERSHIP_ROLE_DENIED);
    }
    await expect(setLayeredRole(sql!, spvAccount(), LEAD, 'spv', true)).rejects.toBeInstanceOf(ForbiddenError);
    for (const a of [od(), hrStaff()]) {
      for (const role of ['od', 'director']) {
        await expect(setLayeredRole(sql!, a, LEAD, role, true)).rejects.toThrow(MSG_LAYERED_ROLE_DENIED);
      }
    }
  });
});

describeDb('anggota tim Lead', () => {
  it('Direktur menambah anggota lintas divisi; SPV sedivisi boleh; SPV beda divisi/Lead/staff ditolak', async () => {
    await seed();
    await setLayeredRole(sql!, director(), LEAD, 'lead', true);
    const before = await auditCount(LEAD, 'lead_team_member');

    await setLeadTeamMember(sql!, director(), LEAD, KOL, true);
    await setLeadTeamMember(sql!, spvAccount(), LEAD, SO, true);
    expect(await auditCount(LEAD, 'lead_team_member')).toBe(before + 2);

    for (const a of [spvKol(), mk(LEAD, 'Account', 'lead'), mk(AM, 'Account', 'staff')]) {
      await expect(setLeadTeamMember(sql!, a, LEAD, AM, true)).rejects.toThrow(MSG_LEAD_TEAM_DENIED);
    }

    const rows = await listLeadTeamMembers(sql!, director(), LEAD);
    expect(rows.map((r) => r.memberEmployeeId).sort()).toEqual([KOL, SO]);
    expect(rows.find((r) => r.memberEmployeeId === KOL)?.memberDivision).toBe('KOL');

    // Nonaktifkan, bukan hapus; idempoten.
    await setLeadTeamMember(sql!, director(), LEAD, KOL, false);
    await setLeadTeamMember(sql!, director(), LEAD, KOL, false);
    const after = await listLeadTeamMembers(sql!, mk(LEAD, 'Account', 'lead'), LEAD);
    expect(after.find((r) => r.memberEmployeeId === KOL)?.aktif).toBe(false);
    expect(await auditCount(LEAD, 'lead_team_member')).toBe(before + 3);
  });

  it('validasi: Lead harus berlevel lead; tidak boleh diri sendiri', async () => {
    await seed();
    await expect(setLeadTeamMember(sql!, director(), LEAD, AM, true)).rejects.toThrow(MSG_LEAD_TEAM_NOT_LEAD);
    await setLayeredRole(sql!, director(), LEAD, 'lead', true);
    await expect(setLeadTeamMember(sql!, director(), LEAD, LEAD, true)).rejects.toThrow(MSG_LEAD_TEAM_SELF);
    await expect(setLeadTeamMember(sql!, director(), LEAD, '', true)).rejects.toBeInstanceOf(ValidationError);
  });

  it('listLeads: SPV hanya melihat Lead sedivisi; Lead hanya dirinya; staff ditolak', async () => {
    await seed();
    await setLayeredRole(sql!, director(), LEAD, 'lead', true);
    expect((await listLeads(sql!, spvAccount())).some((l) => l.employeeId === LEAD)).toBe(true);
    expect((await listLeads(sql!, spvKol())).some((l) => l.employeeId === LEAD)).toBe(false);
    expect((await listLeads(sql!, mk(LEAD, 'Account', 'lead'))).map((l) => l.employeeId)).toEqual([LEAD]);
    await expect(listLeads(sql!, mk(AM, 'Account', 'staff'))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('Level Akses direktori diturunkan dari employee_claims + jumlah anggota', async () => {
    await seed();
    await setLayeredRole(sql!, director(), LEAD, 'lead', true);
    await setLeadTeamMember(sql!, director(), LEAD, KOL, true);
    const rows = (await listEmployees(sql!)).filter((e) => e.employeeId.startsWith('ZZT-'));
    const withAkses = await attachEmployeeAccess(sql!, rows);
    const lead = withAkses.find((e) => e.employeeId === LEAD)!;
    expect(lead.akses?.level).toBe('lead');
    expect(lead.akses?.jumlahAnggotaTim).toBe(1);
    expect(withAkses.find((e) => e.employeeId === AM)?.akses?.level).toBe('staff');
  });
});

describeDb('withLeadTeam + gerbang aksi ber-tim (Penugasan)', () => {
  it('memuat tim dari tabel; Lead menugaskan anggota lintas divisi, bukan non-anggota', async () => {
    await seed();
    await setLayeredRole(sql!, director(), LEAD, 'lead', true);
    await setLeadTeamMember(sql!, director(), LEAD, KOL, true);
    const lead = mk(LEAD, 'Account', 'lead');

    const loaded = await withLeadTeam(sql!, lead);
    expect(loaded.teamMemberIds).toEqual([KOL]);
    expect(await withLeadTeam(sql!, spvAccount())).toEqual(spvAccount()); // non-lead: tanpa query

    const t = await internaltask.createTask(sql!, lead, { judul: 'ZZT tugas', assigneeId: KOL, dueDate: '2099-01-31' });
    expect(t.assigneeDivision).toBe('KOL');
    await expect(
      internaltask.createTask(sql!, lead, { judul: 'ZZT x', assigneeId: AM, dueDate: '2099-01-31' }),
    ).rejects.toThrow();

    // Lead membatalkan tugas anggota tim; Lead lain (tanpa tim) tidak bisa melihatnya.
    const cancelled = await internaltask.cancelTask(sql!, lead, t.id, 'tidak jadi');
    expect(cancelled.status).toBe('[Dibatalkan]');
    await expect(internaltask.getTask(sql!, mk(AM, 'Account', 'lead'), t.id)).rejects.toThrow();
  });
});
