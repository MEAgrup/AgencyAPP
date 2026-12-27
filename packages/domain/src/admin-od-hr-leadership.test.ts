/**
 * Keputusan 2026-12-26 — Direktur, OD, dan HR mengelola Layered Role SPV/Lead
 * per karyawan serta anggota Tim Lead. SPV/Head dan staff tidak.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  canManageLeadTeam,
  canWriteAdmin,
  deleteRoleMapping,
  ForbiddenError,
  listLeadershipEmployees,
  MSG_LAYERED_ROLE_DENIED,
  MSG_LEADERSHIP_DIRECTOR_DENIED,
  MSG_LEADERSHIP_INACTIVE,
  MSG_LEADERSHIP_ROLE_DENIED,
  MSG_LEADERSHIP_SELF_DENIED,
  MSG_ROLE_MAPPING_DENIED,
  setLayeredRole,
  setLeadTeamMember,
  upsertRoleMapping,
} from './admin';

type Actor = permission.Actor;
const P = 'ZZL64-';
const id = (n: string) => P + n;
const mk = (n: string, division: string, level: string, extra: Partial<permission.Role> = {}): Actor => ({
  employeeId: id(n),
  role: permission.makeRole({ division, level, ...extra }),
});

const allowed: [string, Actor][] = [
  ['Direktur', mk('DIR', '', '', { director: true })],
  ['OD murni', mk('OD', '', '', { od: true })],
  ['OD divisi HR', mk('ODHR', 'HR', 'staff', { od: true })],
  ['HR staff', mk('HR', 'HR', 'staff')],
  ['HR Lead', mk('HRLEAD', 'HR', 'lead')],
  ['HR SPV', mk('HRSPV', 'HR', 'spv')],
];
const denied: [string, Actor][] = [
  ['SPV Sales', mk('SPVSALES', 'Sales', 'spv')],
  ['SPV Account', mk('SPVACC', 'Account', 'spv')],
  ['Sales Head', { ...mk('HEAD', 'Sales', 'spv'), jabatan: 'HEAD OF SALES JASA' }],
  ['SPV dengan divisi tambahan HR', mk('SPVMULTI', 'Sales', 'spv', { spvDivisiTambahan: ['HR'] })],
  ['Lead Sales', mk('LEADSALES', 'Sales', 'lead')],
  ['Staff Sales', mk('STAFF', 'Sales', 'staff')],
  ['Sales Admin', mk('SALESADMIN', 'Sales', 'staff', { salesAdmin: true })],
  ['Divisi HRIS mentah HR tanpa pemetaan', { ...mk('RAW', '', ''), divisi: 'HR', jabatan: 'HR Head' }],
  ['Vendor', { ...mk('VENDOR', 'HR', 'staff', { od: true }), vendorId: 'VND-1' }],
  ['Kontak klien', { ...mk('CLIENT', 'HR', 'staff'), clientContactId: 'c-1' }],
];

describe('akses pengangkatan SPV/Lead — matriks peran', () => {
  it.each(allowed)('%s boleh mengelola SPV/Lead dan Tim Lead', (_name, a) => {
    expect(permission.canManageLeadershipRoles(a)).toBe(true);
    expect(canManageLeadTeam(a, 'Sales')).toBe(true);
    expect(canManageLeadTeam(a, 'Account')).toBe(true);
    // Pemetaan jabatan global tetap khusus Direktur.
    expect(canWriteAdmin(a)).toBe(a.role.director);
  });

  it.each(denied)('%s tidak boleh mengangkat SPV/Lead', (_name, a) => {
    expect(permission.canManageLeadershipRoles(a)).toBe(false);
  });

  it('SPV tetap hanya mengatur anggota tim Lead sedivisi; staff dan Lead tidak', () => {
    expect(canManageLeadTeam(mk('SPVSALES', 'Sales', 'spv'), 'Sales')).toBe(true);
    expect(canManageLeadTeam(mk('SPVSALES', 'Sales', 'spv'), 'Account')).toBe(false);
    expect(canManageLeadTeam(mk('STAFF', 'Sales', 'staff'), 'Sales')).toBe(false);
    expect(canManageLeadTeam(mk('LEADSALES', 'Sales', 'lead'), 'Sales')).toBe(false);
  });
});

const url = process.env.DATABASE_URL;
const sql: Sql | null = url ? createClient(url) : null;
const describeDb = url ? describe : describe.skip;

async function clean(): Promise<void> {
  if (!sql) return;
  await sql`delete from lead_team_members where lead_employee_id like 'ZZL64-%' or member_employee_id like 'ZZL64-%'`;
  await sql`delete from employee_layered_roles where employee_id like 'ZZL64-%'`;
  await sql`delete from employees where employee_id like 'ZZL64-%'`;
  await sql`delete from role_mappings where created_by = 'ZZL64-SEED'`;
}

afterAll(async () => {
  await clean();
  if (sql) await sql.end();
});

async function seed(): Promise<void> {
  if (!sql) return;
  await clean();
  const s = sql;
  await s`
    insert into role_mappings (divisi, jabatan, division, level, created_by) values
      ('ZZL64-HR', 'Staff', 'HR', 'staff', 'ZZL64-SEED'),
      ('ZZL64-HR', 'Lead', 'HR', 'lead', 'ZZL64-SEED'),
      ('ZZL64-HR', 'SPV', 'HR', 'spv', 'ZZL64-SEED'),
      ('ZZL64-SALES', 'Staff', 'Sales', 'staff', 'ZZL64-SEED')`;
  const people: [string, string, string][] = [
    ['DIR', 'ZZL64-SALES', 'Staff'],
    ['OD', 'ZZL64-NONE', 'None'],
    ['ODHR', 'ZZL64-HR', 'Staff'],
    ['HR', 'ZZL64-HR', 'Staff'],
    ['HRLEAD', 'ZZL64-HR', 'Lead'],
    ['HRSPV', 'ZZL64-HR', 'SPV'],
    ['TARGET', 'ZZL64-SALES', 'Staff'],
    ['MEMBER', 'ZZL64-SALES', 'Staff'],
    ['INACTIVE', 'ZZL64-SALES', 'Staff'],
  ];
  for (const [n, d, j] of people) {
    await s`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id(n)}, ${id(n)}, ${n.toLowerCase() + '@zzl64.local'}, ${d}, ${j}, ${n !== 'INACTIVE'}, 'ZZL64-SEED')`;
  }
  await s`insert into employee_layered_roles (employee_id, role, enabled, created_by) values
    (${id('DIR')}, 'director', true, 'ZZL64-SEED'),
    (${id('OD')}, 'od', true, 'ZZL64-SEED'),
    (${id('ODHR')}, 'od', true, 'ZZL64-SEED')`;
}

async function state(n: string): Promise<Record<string, boolean>> {
  const rows = await sql!<{ role: string; enabled: boolean }[]>`
    select role, enabled from employee_layered_roles where employee_id = ${id(n)} order by role`;
  return Object.fromEntries(rows.map((r) => [r.role, r.enabled]));
}

describeDb('akses pengangkatan SPV/Lead — database', () => {
  beforeEach(seed);

  it.each(allowed)('%s mengaktifkan, mengubah, mencabut SPV/Lead dan mengatur tim; beraudit', async (_n, a) => {
    const s = sql!;
    await setLayeredRole(s, a, id('TARGET'), 'lead', true);
    await setLeadTeamMember(s, a, id('TARGET'), id('MEMBER'), true);
    await setLeadTeamMember(s, a, id('TARGET'), id('MEMBER'), false);
    await setLayeredRole(s, a, id('TARGET'), 'spv', true);
    await setLayeredRole(s, a, id('TARGET'), 'lead', false);
    let [c] = await s<{ level: string }[]>`select public.employee_claims(${id('TARGET')})->>'level' as level`;
    expect(c!.level).toBe('spv');
    await setLayeredRole(s, a, id('TARGET'), 'spv', false);
    [c] = await s<{ level: string }[]>`select public.employee_claims(${id('TARGET')})->>'level' as level`;
    expect(c!.level).toBe('staff');
    expect(await state('TARGET')).toEqual({ lead: false, spv: false });
    const audit = await s<{ n: number }[]>`
      select count(*)::int as n from audit_log
       where actor_employee_id = ${a.employeeId} and entity_type = 'layered_role' and entity_id = ${id('TARGET')}`;
    expect(audit[0]!.n).toBeGreaterThanOrEqual(4);
  });

  it.each(denied)('%s ditolak saat mengaktifkan maupun mencabut', async (_n, a) => {
    const s = sql!;
    for (const role of ['spv', 'lead']) {
      for (const enabled of [true, false]) {
        await expect(setLayeredRole(s, a, id('TARGET'), role, enabled)).rejects.toThrow(MSG_LEADERSHIP_ROLE_DENIED);
      }
    }
    expect(await state('TARGET')).toEqual({});
    await expect(listLeadershipEmployees(s, a)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each(allowed.filter(([, a]) => !a.role.director))('%s tidak mendapat hak Direktur', async (_n, a) => {
    const s = sql!;
    for (const role of ['od', 'director', 'sales_admin']) {
      for (const enabled of [true, false]) {
        await expect(setLayeredRole(s, a, id('TARGET'), role, enabled)).rejects.toThrow(MSG_LAYERED_ROLE_DENIED);
      }
    }
    for (const role of ['spv', 'lead']) {
      await expect(setLayeredRole(s, a, id('DIR'), role, true)).rejects.toThrow(MSG_LEADERSHIP_DIRECTOR_DENIED);
      await expect(setLayeredRole(s, a, id('DIR'), role, false)).rejects.toThrow(MSG_LEADERSHIP_DIRECTOR_DENIED);
      await expect(setLayeredRole(s, a, a.employeeId, role, true)).rejects.toThrow(MSG_LEADERSHIP_SELF_DENIED);
    }
    await expect(setLayeredRole(s, a, id('INACTIVE'), 'lead', true)).rejects.toThrow(MSG_LEADERSHIP_INACTIVE);

    const mapping = { divisi: 'ZZL64-SALES', jabatan: 'Staff', division: 'HR', level: 'spv' };
    await expect(upsertRoleMapping(s, a, mapping)).rejects.toThrow(MSG_ROLE_MAPPING_DENIED);
    const [m] = await s<{ id: string }[]>`select id from role_mappings where divisi = 'ZZL64-SALES' and jabatan = 'Staff'`;
    await expect(deleteRoleMapping(s, a, String(m!.id))).rejects.toThrow(MSG_ROLE_MAPPING_DENIED);

    const dir = allowed[0]![1];
    await setLayeredRole(s, dir, id('DIR'), 'lead', true);
    await expect(setLeadTeamMember(s, a, id('DIR'), id('MEMBER'), true)).rejects.toThrow(MSG_LEADERSHIP_DIRECTOR_DENIED);
    await setLayeredRole(s, dir, id('TARGET'), 'lead', true);
    await expect(setLeadTeamMember(s, a, id('TARGET'), id('DIR'), true)).rejects.toThrow(MSG_LEADERSHIP_DIRECTOR_DENIED);
    if (a.employeeId !== id('HRSPV')) {
      await setLayeredRole(s, dir, a.employeeId, 'lead', true);
      await expect(setLeadTeamMember(s, a, a.employeeId, id('MEMBER'), true)).rejects.toThrow(MSG_LEADERSHIP_SELF_DENIED);
    }
    expect(await state('DIR')).toEqual({ director: true, lead: true });
  });

  it('token lama tidak berlaku setelah hak OD/HR dicabut atau akun nonaktif', async () => {
    const s = sql!;
    const o = allowed[1]![1];
    const h = allowed[3]![1];
    await s`update employee_layered_roles set enabled = false where employee_id = ${id('OD')} and role = 'od'`;
    await expect(setLayeredRole(s, o, id('TARGET'), 'lead', true)).rejects.toThrow(MSG_LEADERSHIP_ROLE_DENIED);
    await s`update employees set divisi = 'ZZL64-SALES', jabatan = 'Staff' where employee_id = ${id('HR')}`;
    await expect(setLayeredRole(s, h, id('TARGET'), 'lead', true)).rejects.toThrow(MSG_LEADERSHIP_ROLE_DENIED);
    await s`update employees set status_aktif = false where employee_id = ${id('ODHR')}`;
    await expect(setLayeredRole(s, allowed[2]![1], id('TARGET'), 'lead', true)).rejects.toThrow(MSG_LEADERSHIP_ROLE_DENIED);
    expect(await state('TARGET')).toEqual({});
  });

  it('HR staff mendapat daftar pilihan karyawan lintas divisi tanpa data kontak', async () => {
    const rows = await listLeadershipEmployees(sql!, allowed[3]![1]);
    const target = rows.find((r) => r.employeeId === id('TARGET'));
    expect(target).toMatchObject({ levelAkses: 'staff', aksesDirector: false, layeredLead: false });
    expect(target).not.toHaveProperty('email');
  });
});
