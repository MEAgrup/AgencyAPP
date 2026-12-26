/**
 * E2E keputusan 2026-12-26 — OD dan HR mengangkat SPV/Lead per karyawan.
 * Request → JWT → route handler → domain → Postgres.
 */
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type Sql } from '@cdps/db';

import { GET as layeredGet, POST as layeredPost } from '../app/api/v1/admin/layered-roles/route';
import { GET as pickerGet } from '../app/api/v1/admin/layered-roles/employees/route';
import { GET as teamGet, POST as teamPost } from '../app/api/v1/admin/lead-team/route';
import { GET as leadsGet } from '../app/api/v1/admin/lead-team/leads/route';
import { GET as mappingGet, POST as mappingPost } from '../app/api/v1/admin/role-mappings/route';
import { DELETE as mappingDelete } from '../app/api/v1/admin/role-mappings/[id]/route';

const SECRET = 'e2e-od-hr-leadership-secret';
const URL_DB = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL_DB);
let sql: Sql;
if (URL_DB) sql = createClient(URL_DB);

const id = (n: string) => 'ZZE64-' + n;
const tokens = new Map<string, string>();

async function sign(n: string): Promise<void> {
  const [r] = await sql<{ c: Record<string, unknown> }[]>`select public.employee_claims(${id(n)}) as c`;
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const head = enc({ alg: 'HS256', typ: 'JWT' });
  const payload = enc({ app_metadata: r!.c, exp: Math.floor(Date.now() / 1000) + 3600 });
  const sig = createHmac('sha256', SECRET).update(head + '.' + payload).digest('base64url');
  tokens.set(n, head + '.' + payload + '.' + sig);
}

function req(n: string, path: string, method = 'GET', body?: unknown): Request {
  return new Request('http://localhost/api/v1' + path, {
    method,
    headers: { authorization: 'Bearer ' + tokens.get(n), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const setRole = (actor: string, target: string, role: string, enabled: boolean) =>
  layeredPost(req(actor, '/admin/layered-roles', 'POST', { employee_id: id(target), role, enabled }));
const setTeam = (actor: string, lead: string, member: string, aktif: boolean) =>
  teamPost(req(actor, '/admin/lead-team', 'POST', { lead_employee_id: id(lead), member_employee_id: id(member), aktif }));

async function level(n: string): Promise<string> {
  const [r] = await sql<{ level: string }[]>`select public.employee_claims(${id(n)})->>'level' as level`;
  return r!.level;
}

async function clean(): Promise<void> {
  await sql`delete from lead_team_members where lead_employee_id like 'ZZE64-%' or member_employee_id like 'ZZE64-%'`;
  await sql`delete from employee_layered_roles where employee_id like 'ZZE64-%'`;
  await sql`delete from employees where employee_id like 'ZZE64-%'`;
  await sql`delete from role_mappings where created_by = 'ZZE64-SEED'`;
}

dDb('OD/HR mengangkat SPV/Lead (E2E)', () => {
  beforeAll(async () => {
    process.env.SUPABASE_JWT_SECRET = SECRET;
    await clean();
    await sql`
      insert into role_mappings (divisi, jabatan, division, level, created_by) values
        ('ZZE64-HR', 'Staff', 'HR', 'staff', 'ZZE64-SEED'),
        ('ZZE64-SALES', 'Staff', 'Sales', 'staff', 'ZZE64-SEED'),
        ('ZZE64-SALES', 'HEAD OF SALES', 'Sales', 'spv', 'ZZE64-SEED'),
        ('ZZE64-ACCOUNT', 'HEAD OF ACCOUNT', 'Account', 'spv', 'ZZE64-SEED')`;
    const people: [string, string, string][] = [
      ['DIR', 'ZZE64-SALES', 'Staff'],
      ['OD', 'ZZE64-NONE', 'None'],
      ['HR', 'ZZE64-HR', 'Staff'],
      ['SPVSALES', 'ZZE64-SALES', 'Staff'],
      ['HEADSALES', 'ZZE64-SALES', 'HEAD OF SALES'],
      ['HEADACC', 'ZZE64-ACCOUNT', 'HEAD OF ACCOUNT'],
      ['STAFF', 'ZZE64-SALES', 'Staff'],
      ['TARGET', 'ZZE64-SALES', 'Staff'],
      ['MEMBER', 'ZZE64-SALES', 'Staff'],
    ];
    for (const [n, d, j] of people) {
      await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${id(n)}, ${id(n)}, ${n.toLowerCase() + '@zze64.local'}, ${d}, ${j}, true, 'ZZE64-SEED')`;
    }
    await sql`insert into employee_layered_roles (employee_id, role, enabled, created_by) values
      (${id('DIR')}, 'director', true, 'ZZE64-SEED'),
      (${id('OD')}, 'od', true, 'ZZE64-SEED'),
      (${id('SPVSALES')}, 'spv', true, 'ZZE64-SEED')`;
    for (const [n] of people) await sign(n);
  });

  afterAll(async () => {
    if (!sql) return;
    await clean();
    await sql.end();
  });

  it.each(['DIR', 'OD', 'HR'])('%s dapat mengangkat, mengubah, dan mencabut Lead/SPV serta mengatur tim', async (actor) => {
    const picker = await pickerGet(req(actor, '/admin/layered-roles/employees'));
    expect(picker.status).toBe(200);
    const picked = (await picker.json()) as { data: Record<string, unknown>[] };
    const target = picked.data.find((e) => e.employee_id === id('TARGET'));
    expect(target).toBeDefined();
    expect(target).not.toHaveProperty('email');
    expect((await mappingGet(req(actor, '/admin/role-mappings'))).status).toBe(200);
    expect((await layeredGet(req(actor, '/admin/layered-roles'))).status).toBe(200);

    expect((await setRole(actor, 'TARGET', 'lead', true)).status).toBe(200);
    expect(await level('TARGET')).toBe('lead');

    const leads = await leadsGet(req(actor, '/admin/lead-team/leads'));
    expect(leads.status).toBe(200);
    const leadBody = (await leads.json()) as { data: { employee_id: string }[] };
    expect(leadBody.data.map((l) => l.employee_id)).toContain(id('TARGET'));

    expect((await setTeam(actor, 'TARGET', 'MEMBER', true)).status).toBe(200);
    const team = await teamGet(req(actor, '/admin/lead-team?lead_employee_id=' + id('TARGET')));
    expect(team.status).toBe(200);
    const teamBody = (await team.json()) as { data: { member_employee_id: string; aktif: boolean }[] };
    expect(teamBody.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ member_employee_id: id('MEMBER'), aktif: true }),
    ]));
    expect((await setTeam(actor, 'TARGET', 'MEMBER', false)).status).toBe(200);

    expect((await setRole(actor, 'TARGET', 'spv', true)).status).toBe(200);
    expect((await setRole(actor, 'TARGET', 'lead', false)).status).toBe(200);
    expect(await level('TARGET')).toBe('spv');
    expect((await setRole(actor, 'TARGET', 'spv', false)).status).toBe(200);
    expect(await level('TARGET')).toBe('staff');

    const audit = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log
       where actor_employee_id = ${id(actor)} and entity_type = 'layered_role' and entity_id = ${id('TARGET')}`;
    expect(audit[0]!.n).toBeGreaterThanOrEqual(4);
  });

  it.each(['SPVSALES', 'HEADSALES', 'HEADACC', 'STAFF'])('%s ditolak 403 untuk mengangkat atau mencabut SPV/Lead', async (actor) => {
    for (const role of ['spv', 'lead']) {
      expect((await setRole(actor, 'TARGET', role, true)).status).toBe(403);
    }
    expect((await setRole('DIR', 'TARGET', 'lead', true)).status).toBe(200);
    try {
      expect((await setRole(actor, 'TARGET', 'lead', false)).status).toBe(403);
      expect(await level('TARGET')).toBe('lead');
    } finally {
      expect((await setRole('DIR', 'TARGET', 'lead', false)).status).toBe(200);
    }
    expect((await pickerGet(req(actor, '/admin/layered-roles/employees'))).status).toBe(403);
    expect((await layeredGet(req(actor, '/admin/layered-roles'))).status).toBe(403);
  });

  it('staff dan SPV lintas divisi ditolak 403 saat mengatur tim; SPV sedivisi tetap boleh', async () => {
    expect((await setRole('DIR', 'TARGET', 'lead', true)).status).toBe(200);
    try {
      expect((await setTeam('STAFF', 'TARGET', 'MEMBER', true)).status).toBe(403);
      expect((await setTeam('HEADACC', 'TARGET', 'MEMBER', true)).status).toBe(403);
      expect((await setTeam('SPVSALES', 'TARGET', 'MEMBER', true)).status).toBe(200);
      expect((await setTeam('SPVSALES', 'TARGET', 'MEMBER', false)).status).toBe(200);
    } finally {
      expect((await setRole('DIR', 'TARGET', 'lead', false)).status).toBe(200);
    }
  });

  it.each(['OD', 'HR'])('%s tetap ditolak 403 untuk pemetaan global, peran OD/Direktur, akun Direktur, dan diri sendiri', async (actor) => {
    const mapping = { divisi: 'ZZE64-SALES', jabatan: 'Staff', division: 'HR', level: 'spv' };
    expect((await mappingPost(req(actor, '/admin/role-mappings', 'POST', mapping))).status).toBe(403);
    const [m] = await sql<{ id: string }[]>`select id from role_mappings where divisi = 'ZZE64-SALES' and jabatan = 'Staff'`;
    const mid = String(m!.id);
    expect((await mappingDelete(
      req(actor, '/admin/role-mappings/' + mid, 'DELETE'),
      { params: Promise.resolve({ id: mid }) },
    )).status).toBe(403);

    for (const role of ['od', 'director', 'sales_admin']) {
      expect((await setRole(actor, 'TARGET', role, true)).status).toBe(403);
      expect((await setRole(actor, 'DIR', role, false)).status).toBe(403);
    }
    expect((await setRole(actor, 'DIR', 'spv', true)).status).toBe(403);
    expect((await setRole(actor, 'DIR', 'lead', false)).status).toBe(403);
    expect((await setRole(actor, actor, 'spv', true)).status).toBe(403);

    expect((await setRole('DIR', 'DIR', 'lead', true)).status).toBe(200);
    try {
      expect((await setTeam(actor, 'DIR', 'MEMBER', true)).status).toBe(403);
    } finally {
      expect((await setRole('DIR', 'DIR', 'lead', false)).status).toBe(200);
    }
    expect(await level('TARGET')).toBe('staff');
  });

  it('Direktur tetap dapat mengubah peran OD dan pemetaan global', async () => {
    expect((await setRole('DIR', 'TARGET', 'od', true)).status).toBe(200);
    expect((await setRole('DIR', 'TARGET', 'od', false)).status).toBe(200);
    const res = await mappingPost(req('DIR', '/admin/role-mappings', 'POST', {
      divisi: 'ZZE64-SALES', jabatan: 'Staff', division: 'Sales', level: 'staff',
    }));
    expect(res.status).toBe(200);
  });
});
