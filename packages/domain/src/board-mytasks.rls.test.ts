/**
 * Task Saya (M11 §5.4) lewat jalur API yang sebenarnya — `withClaims`, role
 * `authenticated`, RLS MENYALA. Keluhan Meryntan 15-12-2026: staff divisi
 * eksekusi yang sudah ditetapkan sebagai PIC melihat "Tidak ada task" karena
 * `board.myTasks` meng-INNER JOIN `services` hanya demi `client_id`, padahal
 * `services_select` tidak punya lengan untuk divisi eksekusi (O52 (b), terkunci).
 * Tes service-role di `board.test.ts` buta terhadap kelas cacat ini.
 *
 * Namespace `MTR-` / `ZZ-*-STAFF`. Dilewati tanpa DATABASE_URL.
 */
import { permission } from '@cdps/core';
import { createClient, withClaims, type Sql } from '@cdps/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { myTasks, type Actor } from './board';

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const staff = (division: string, id: string): Actor => ({
  employeeId: id, divisi: division, role: permission.makeRole({ division, level: 'staff' }),
});
/** Persis amplop klaim yang diterbitkan `actorClaims` di apps/api. */
const claims = (a: Actor): string => JSON.stringify({
  app_metadata: {
    employee_id: a.employeeId, division: a.role.division, level: a.role.level,
    od: a.role.od, director: a.role.director,
  },
});

const AIO = staff('AI Optimizer', 'ZZ-AIO-STAFF');
const CRE = staff('Creative', 'ZZ-CRE-STAFF');
const KOL = staff('KOL', 'ZZ-KOL-STAFF');

async function cleanup(): Promise<void> {
  await sql`delete from creator_bookings where id like 'MTR-%'`;
  await sql`delete from assets where id like 'MTR-%'`;
  await sql`delete from briefs where id like 'MTR-%'`;
  await sql`delete from services where id like 'MTR-%'`;
  await sql`delete from clients where id like 'MTR-%'`;
  await sql`delete from employees where employee_id like 'ZZ-%-STAFF' and created_by = 'MTR-SEED'`;
}

beforeAll(async () => {
  if (!sql) return;
  await cleanup();
  for (const a of [AIO, CRE, KOL]) {
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${a.employeeId}, ${a.employeeId}, ${a.employeeId.toLowerCase() + '@mea.id'}, ${a.role.division}, 'Staff', true, 'MTR-SEED')
      on conflict (employee_id) do nothing`;
  }
  await sql`insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values ('MTR-CLI-1', 'PIC', 'Toko MTR', 'Bandung', 'link', 'Fashion', '0.00', '0.00', '0.00',
      'ZZ-MTR-SALES', 'ZZ-MTR-SALES', now(), 'ZZ-MTR-AM', 'ZZ-MTR-AM')`;
  await sql`insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values ('MTR-SVC-1', 'MTR-CLI-1', 'MSV-X', 1, 'Svc', '0.00', 'rule', '[In Execution]', false, 'ZZ-MTR-AM')`;
  const brief = async (id: string, division: string, pic: string | null): Promise<void> => {
    await sql`insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, deliverable_type,
        quantity_target, due_date, priority, recurring, created_by)
      values (${id}, 'MTR-SVC-1', 'Brief', '[Submitted]', ${division}, ${pic}, 'Deliverable',
        1, '2099-12-31', 'High', false, 'ZZ-MTR-AM')`;
  };
  await brief('MTR-BRF-AIO', 'AI Optimizer', AIO.employeeId);
  await brief('MTR-BRF-CRE', 'Creative', null);
  await brief('MTR-BRF-KOL', 'KOL', null);
  await sql`insert into assets (id, brief_id, asset_type, sequence_no, assigned_pic, status, created_by)
    values ('MTR-AST-1', 'MTR-BRF-CRE', 'Video', 1, ${CRE.employeeId}, '[In Progress]', 'ZZ-MTR-AM')`;
  await sql`insert into creator_bookings (id, brief_id, creator_name, platform, source_pool, agreed_rate,
      status, assigned_coordinator, created_by)
    values ('MTR-BKG-1', 'MTR-BRF-KOL', 'Creator', 'TikTok', 'Ad-hoc New', '0.00', '[Content In Progress]',
      ${KOL.employeeId}, 'ZZ-MTR-AM')`;
});

afterAll(async () => {
  if (!sql) return;
  await cleanup();
  await sql.end();
});

const asActor = (a: Actor) => withClaims(sql, claims(a), (tx) => myTasks(tx, a, ''));

dDb('Task Saya via withClaims (RLS menyala) — staff divisi eksekusi yang menjadi PIC', () => {
  it('AI Optimizer: Brief yang PIC-nya dia muncul, client_id terisi', async () => {
    const cards = await asActor(AIO);
    expect(cards.map((c) => c.id)).toEqual(['MTR-BRF-AIO']);
    expect(cards[0].clientId).toBe('MTR-CLI-1');
  });

  it('Creative: Asset yang PIC-nya dia muncul, client_id terisi', async () => {
    const cards = await asActor(CRE);
    expect(cards.map((c) => c.id)).toEqual(['MTR-AST-1']);
    expect(cards[0].clientId).toBe('MTR-CLI-1');
  });

  it('KOL: Booking yang Coordinator-nya dia muncul, client_id terisi', async () => {
    const cards = await asActor(KOL);
    expect(cards.map((c) => c.id)).toEqual(['MTR-BKG-1']);
    expect(cards[0].clientId).toBe('MTR-CLI-1');
  });

  it('kontrol negatif (O52 b): staff yang sama TIDAK mendapat baris services/clients', async () => {
    for (const a of [AIO, CRE, KOL]) {
      const [svc, cli] = await withClaims(sql, claims(a), async (tx) => [
        await tx`select id from services where id like 'MTR-%'`,
        await tx`select id from clients where id like 'MTR-%'`,
      ]);
      expect(svc).toHaveLength(0);
      expect(cli).toHaveLength(0);
    }
  });
});
