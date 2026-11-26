/**
 * PR-B — RLS `creative_tahap_tugas_select` (migrasi 20261230040000). Himpunan
 * baris yang dikembalikan RLS per peran lewat `withClaims` — bukan predikat TS.
 * Namespace `ZTR-`. Dilewati tanpa DATABASE_URL.
 */
import { createClient, withClaims, type Sql } from '@cdps/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const claims = (o: { employeeId: string; division?: string; level?: string; od?: boolean }): string =>
  JSON.stringify({ app_metadata: { employee_id: o.employeeId, division: o.division ?? '', level: o.level ?? '', od: o.od ?? false, director: false } });

async function tahapTerlihat(c: Parameters<typeof claims>[0]): Promise<string[]> {
  const rows = await withClaims(sql, claims(c), (tx) =>
    tx<{ tahap: string }[]>`select tahap from creative_tahap_tugas where id like 'CTT-ZTR-%' order by tahap`);
  return rows.map((r) => r.tahap);
}

beforeAll(async () => {
  if (!sql) return;
  const emp = async (id: string, division: string, level: string): Promise<void> => {
    const jab = `ZTR-${division}-${level}`;
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${id}, ${id + '@mea.id'}, ${division}, ${jab}, true, 'EMP-ZTR-SEED') on conflict (employee_id) do nothing`;
    await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
      values (${division}, ${jab}, ${division}, ${level}, 'EMP-ZTR-SEED') on conflict (divisi, jabatan) do nothing`;
  };
  for (const [id, d, l] of [['EMP-ZTR-CC', 'Creative', 'staff'], ['EMP-ZTR-CC2', 'Creative', 'staff'], ['EMP-ZTR-CS', 'Creative', 'staff'],
    ['EMP-ZTR-SMO', 'Creative', 'staff'], ['EMP-ZTR-LEAD', 'Creative', 'lead']] as const) await emp(id, d, l);
  await sql`insert into creative_peran_pic (employee_id, peran, created_by, updated_by) values
    ('EMP-ZTR-CC', 'content_creator', 'x', 'x'), ('EMP-ZTR-CC2', 'content_creator', 'x', 'x'),
    ('EMP-ZTR-CS', 'content_strategist', 'x', 'x'), ('EMP-ZTR-SMO', 'smo', 'x', 'x')
    on conflict do nothing`;
  await sql`insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values ('CLI-ZTR-0001', 'PIC', 'Toko ZTR', 'Jakarta', 'x', 'Fashion', 0, 0, 'EMP-ZTR-S', 'EMP-ZTR-S', now(), 'EMP-ZTR-AM', 'EMP-ZTR-SEED') on conflict (id) do nothing`;
  await sql`insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule, status, created_by)
    values ('SVC-ZTR-0001', 'CLI-ZTR-0001', 'MS', 1, 'Jasa', 0, 'none', '[Briefed]', 'EMP-ZTR-SEED') on conflict (id) do nothing`;
  await sql`insert into briefs (id, service_id, title, status, assigned_division, deliverable_type, quantity_target, priority, recurring, created_by)
    values ('BRF-ZTR-0001', 'SVC-ZTR-0001', 'b', '[To Do]', 'Creative', 'Video', 1, 'High', false, 'EMP-ZTR-SEED') on conflict (id) do nothing`;
  await sql`insert into assets (id, brief_id, asset_type, sequence_no, status, created_by)
    values ('AST-ZTR-0001', 'BRF-ZTR-0001', 'Video', 1, '[To Do]', 'EMP-ZTR-SEED') on conflict (id) do nothing`;
  await sql`insert into creative_tahap_tugas (id, brief_id, asset_id, tahap, pic_employee_id, created_by) values
    ('CTT-ZTR-0001', 'BRF-ZTR-0001', 'AST-ZTR-0001', 'script', 'EMP-ZTR-CC', 'EMP-ZTR-LEAD'),
    ('CTT-ZTR-0002', 'BRF-ZTR-0001', null, 'content_idea', 'EMP-ZTR-SMO', 'EMP-ZTR-LEAD'),
    ('CTT-ZTR-0003', 'BRF-ZTR-0001', 'AST-ZTR-0001', 'shooting', 'EMP-ZTR-CC2', 'EMP-ZTR-LEAD')
    on conflict (id) do nothing`;
});

afterAll(async () => {
  if (!sql) return;
  await sql`delete from creative_tahap_tugas where id like 'CTT-ZTR-%'`;
  await sql`delete from assets where id like 'AST-ZTR-%'`;
  await sql`delete from briefs where id like 'BRF-ZTR-%'`;
  await sql`delete from services where id like 'SVC-ZTR-%'`;
  await sql`delete from clients where id like 'CLI-ZTR-%'`;
  await sql`delete from creative_peran_pic where employee_id like 'EMP-ZTR-%'`;
  // Pegawai + role_mapping seed harus ikut dibersihkan: `EMP-ZTR-LEAD` (lead
  // Creative) yang tertinggal ikut terhitung "lead divisi Creative" di tes
  // lain (internaltask.test.ts — penerima reminder jatuh tempo).
  await sql`delete from employees where employee_id like 'EMP-ZTR-%' and created_by = 'EMP-ZTR-SEED'`;
  await sql`delete from role_mappings where created_by = 'EMP-ZTR-SEED'`;
  await sql.end();
});

dDb('PR-B — creative_tahap_tugas_select', () => {
  it('PIC hanya miliknya', async () => {
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-CC', division: 'Creative', level: 'staff' })).toEqual(['script']);
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-CC2', division: 'Creative', level: 'staff' })).toEqual(['shooting']);
  });
  it('Content Strategist: script/guideline; SMO: posting/idea', async () => {
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-CS', division: 'Creative', level: 'staff' })).toEqual(['script']);
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-SMO', division: 'Creative', level: 'staff' })).toEqual(['content_idea']);
  });
  it('Leader, AM pemilik, Account lead, OD: semua; divisi lain: nol', async () => {
    const semua = ['content_idea', 'script', 'shooting'];
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-LEAD', division: 'Creative', level: 'lead' })).toEqual(semua);
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-AM', division: 'Account', level: 'staff' })).toEqual(semua);
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-AL', division: 'Account', level: 'lead' })).toEqual(semua);
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-OD', od: true })).toEqual(semua);
    expect(await tahapTerlihat({ employeeId: 'EMP-ZTR-K', division: 'KOL', level: 'staff' })).toEqual([]);
  });
});
