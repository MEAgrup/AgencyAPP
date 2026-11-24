/**
 * PR-A — arm RLS rantai QC Creative (migrasi 20261230030000).
 *
 * Yang di-assert adalah HIMPUNAN BARIS yang dikembalikan RLS per peran lewat
 * `withClaims` (SET LOCAL ROLE authenticated + klaim JWT sungguhan), bukan
 * predikat TS — pelajaran B-4: predikat lolos + RLS kosong = halaman "belum ada
 * data" tanpa galat.
 *
 *   - SMO (peran aktif) melihat aset Brief Creative milik rekan (Boy #4).
 *   - Staff Content Creator biasa TIDAK melihat aset rekan.
 *   - Store Operation melihat HANYA aset yang pernah diteruskan AM.
 *   - Riwayat QC (`asset_qc_langkah`) terlihat persis untuk yang melihat asetnya.
 *   - Peran tim (`creative_peran_pic`) terbaca Creative/Account/OD, tidak divisi lain.
 *
 * Dilewati tanpa DATABASE_URL. Namespace `ZQR-`.
 */
import { createClient, withClaims, type Sql } from '@cdps/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const SMO = 'EMP-ZQR-SMO';
const CC = 'EMP-ZQR-CC';
const CC2 = 'EMP-ZQR-CC2';
const SO = 'EMP-ZQR-SO';
const AM = 'EMP-ZQR-AM';

const AST_CC = 'AST-ZQR-0001'; // PIC CC, tidak diteruskan
const AST_CC2 = 'AST-ZQR-0002'; // PIC CC2, diteruskan ke Store Ops
const SEMUA = [AST_CC, AST_CC2];

const claims = (o: { employeeId: string; division?: string; level?: string; od?: boolean }): string =>
  JSON.stringify({ app_metadata: { employee_id: o.employeeId, division: o.division ?? '', level: o.level ?? '', od: o.od ?? false, director: false } });
type Claim = Parameters<typeof claims>[0];

async function terlihat(claim: Claim, table: 'assets' | 'asset_qc_langkah'): Promise<string[]> {
  const rows = await withClaims(sql, claims(claim), (tx) =>
    table === 'assets'
      ? tx<{ id: string }[]>`select id from assets where id like 'AST-ZQR-%' order by id`
      : tx<{ id: string }[]>`select distinct asset_id as id from asset_qc_langkah where asset_id like 'AST-ZQR-%' order by 1`,
  );
  return rows.map((r) => r.id);
}

beforeAll(async () => {
  if (!sql) return;
  const emp = async (id: string, division: string, level: string): Promise<void> => {
    const jab = `ZQR-${division}-${level}`;
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${id}, ${id + '@mea.id'}, ${division}, ${jab}, true, 'EMP-ZQR-SEED') on conflict (employee_id) do nothing`;
    await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
      values (${division}, ${jab}, ${division}, ${level}, 'EMP-ZQR-SEED') on conflict (divisi, jabatan) do nothing`;
  };
  await emp(SMO, 'Creative', 'staff');
  await emp(CC, 'Creative', 'staff');
  await emp(CC2, 'Creative', 'staff');
  await emp(SO, 'Store Operation', 'staff');
  await sql`insert into creative_peran_pic (employee_id, peran, aktif, created_by, updated_by)
    values (${SMO}, 'smo', true, 'EMP-ZQR-SEED', 'EMP-ZQR-SEED'),
           (${CC}, 'content_creator', true, 'EMP-ZQR-SEED', 'EMP-ZQR-SEED'),
           (${CC2}, 'content_creator', true, 'EMP-ZQR-SEED', 'EMP-ZQR-SEED')
    on conflict (employee_id, peran) do update set aktif = true`;
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                         sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values ('CLI-ZQR-0001', 'PIC', 'Toko ZQR', 'Jakarta', 'https://t.example', 'Fashion', 0, 0,
            'EMP-ZQR-SALES', 'EMP-ZQR-SALES', now(), ${AM}, 'EMP-ZQR-SEED') on conflict (id) do nothing`;
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule, status, created_by)
    values ('SVC-ZQR-0001', 'CLI-ZQR-0001', 'MS-ZQR', 1, 'Jasa', 0, 'none', '[Briefed]', 'EMP-ZQR-SEED') on conflict (id) do nothing`;
  await sql`
    insert into briefs (id, service_id, title, status, assigned_division, deliverable_type, quantity_target, priority, recurring, created_by)
    values ('BRF-ZQR-0001', 'SVC-ZQR-0001', 'brief', '[To Do]', 'Creative', 'Product Video', 2, 'High', false, 'EMP-ZQR-SEED')
    on conflict (id) do nothing`;
  for (const [id, seq, pic] of [[AST_CC, 1, CC], [AST_CC2, 2, CC2]] as const) {
    await sql`insert into assets (id, brief_id, asset_type, sequence_no, assigned_pic, status, created_by)
      values (${id}, 'BRF-ZQR-0001', 'Product Video', ${seq}, ${pic}, '[In Review]', 'EMP-ZQR-SEED') on conflict (id) do nothing`;
  }
  // Satu langkah per aset: AST_CC lolos SMO; AST_CC2 diteruskan AM ke Store Ops.
  // (append-only — baris tetap ada antar-run, isinya deterministik)
  const ada = await sql`select 1 from asset_qc_langkah where asset_id = ${AST_CC2} and keputusan = 'teruskan_store_ops'`;
  if (ada.length === 0) {
    await sql`insert into asset_qc_langkah (asset_id, langkah, keputusan, actor_id) values
      (${AST_CC}, 'smo_qc', 'lolos', ${SMO}),
      (${AST_CC2}, 'am_review', 'teruskan_store_ops', ${AM})`;
  }
});

afterAll(async () => {
  if (!sql) return;
  await sql`delete from assets where id like 'AST-ZQR-%'`;
  await sql`delete from briefs where id like 'BRF-ZQR-%'`;
  await sql`delete from services where id like 'SVC-ZQR-%'`;
  await sql`delete from clients where id like 'CLI-ZQR-%'`;
  await sql.end();
});

dDb('PR-A — assets_select arm SMO & Store Operation', () => {
  it('SMO melihat semua aset Brief Creative, termasuk milik rekan', async () => {
    expect(await terlihat({ employeeId: SMO, division: 'Creative', level: 'staff' }, 'assets')).toEqual(SEMUA);
  });
  it('Content Creator biasa hanya melihat asetnya sendiri — bukan aset rekan', async () => {
    expect(await terlihat({ employeeId: CC, division: 'Creative', level: 'staff' }, 'assets')).toEqual([AST_CC]);
  });
  it('SMO yang perannya dicabut kehilangan arm-nya', async () => {
    await sql`update creative_peran_pic set aktif = false where employee_id = ${SMO} and peran = 'smo'`;
    try {
      expect(await terlihat({ employeeId: SMO, division: 'Creative', level: 'staff' }, 'assets')).toEqual([]);
    } finally {
      await sql`update creative_peran_pic set aktif = true where employee_id = ${SMO} and peran = 'smo'`;
    }
  });
  it('Store Operation melihat HANYA aset yang pernah diteruskan kepadanya', async () => {
    expect(await terlihat({ employeeId: SO, division: 'Store Operation', level: 'staff' }, 'assets')).toEqual([AST_CC2]);
  });
  it('divisi lain (KOL) tetap tertutup', async () => {
    expect(await terlihat({ employeeId: 'EMP-ZQR-KOL', division: 'KOL', level: 'staff' }, 'assets')).toEqual([]);
  });
});

dDb('PR-A — asset_qc_langkah_select & creative_peran_pic_select', () => {
  it('riwayat QC mengikuti visibilitas aset', async () => {
    expect(await terlihat({ employeeId: SMO, division: 'Creative', level: 'staff' }, 'asset_qc_langkah')).toEqual(SEMUA);
    expect(await terlihat({ employeeId: CC, division: 'Creative', level: 'staff' }, 'asset_qc_langkah')).toEqual([AST_CC]);
    expect(await terlihat({ employeeId: SO, division: 'Store Operation', level: 'staff' }, 'asset_qc_langkah')).toEqual([AST_CC2]);
    expect(await terlihat({ employeeId: AM, division: 'Account', level: 'staff' }, 'asset_qc_langkah')).toEqual(SEMUA);
    expect(await terlihat({ employeeId: 'EMP-ZQR-KOL', division: 'KOL', level: 'staff' }, 'asset_qc_langkah')).toEqual([]);
  });
  it('peran tim terbaca Creative/Account/OD, tidak oleh divisi lain', async () => {
    const baca = async (c: Claim): Promise<number> =>
      (await withClaims(sql, claims(c), (tx) =>
        tx<{ n: string }[]>`select count(*) as n from creative_peran_pic where employee_id like 'EMP-ZQR-%'`))
        .map((r) => Number(r.n))[0];
    expect(await baca({ employeeId: CC, division: 'Creative', level: 'staff' })).toBe(3);
    expect(await baca({ employeeId: AM, division: 'Account', level: 'staff' })).toBe(3);
    expect(await baca({ employeeId: 'EMP-ZQR-OD', od: true })).toBe(3);
    expect(await baca({ employeeId: 'EMP-ZQR-KOL', division: 'KOL', level: 'staff' })).toBe(0);
  });
  it('authenticated tidak bisa menulis tabel baru (nol write policy)', async () => {
    await expect(withClaims(sql, claims({ employeeId: SMO, division: 'Creative', level: 'staff' }), (tx) =>
      tx`insert into asset_qc_langkah (asset_id, langkah, keputusan, actor_id) values (${AST_CC}, 'smo_qc', 'lolos', ${SMO})`,
    )).rejects.toThrow();
    await expect(withClaims(sql, claims({ employeeId: SMO, division: 'Creative', level: 'lead' }), (tx) =>
      tx`insert into creative_peran_pic (employee_id, peran, created_by, updated_by) values (${CC}, 'smo', 'x', 'x')`,
    )).rejects.toThrow();
  });
});
