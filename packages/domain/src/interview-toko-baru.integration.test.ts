/**
 * LSEB-53 — penanda "Toko Baru" + baseline toko baru.
 * Skipped unless DATABASE_URL is set. Fixture rows are namespaced CLI-ZZTB-.
 */
import { createClient, type Sql } from '@cdps/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import * as interview from './interview';
import { getBaseline, submitBaseline } from './riset-awal';
import type { Actor } from './account';

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const actor = (employeeId: string, division: string, level: string, extra: { od?: boolean; director?: boolean } = {}): Actor => ({
  employeeId,
  role: permission.makeRole({ division, level, ...extra }),
});
const OWNER = actor('EMP-0001', 'Account', 'staff');

const CLIENTS = {
  baru0: 'CLI-ZZTB-0001',
  baru1: 'CLI-ZZTB-0002',
  baru2: 'CLI-ZZTB-0003',
  lama0: 'CLI-ZZTB-0004',
};
const ALL = Object.values(CLIENTS);
const platforms = new Map<string, number>();

async function cleanup() {
  await sql`delete from interview where client_id in ${sql(ALL)}`;
  await sql`delete from client_platforms where client_id in ${sql(ALL)}`;
  await sql`delete from clients where id in ${sql(ALL)}`;
}

beforeAll(async () => {
  if (!sql) return;
  await cleanup();
  for (const c of ALL) {
    await sql`insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                                   sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
              values (${c}, 'PIC', 'Toko', 'Jakarta', 'https://t.example', 'Fashion', 0, 0,
                      'EMP-0006', 'EMP-0006', 'EMP-0001', 'EMP-0001')`;
    const p = await sql<{ id: string }[]>`insert into client_platforms (client_id, platform, active, created_by)
              values (${c}, 'Lazada', true, 'EMP-0001') returning id`;
    platforms.set(c, Number(p[0].id));
  }
});

afterAll(async () => {
  if (!sql) return;
  await cleanup();
  await sql.end();
});

const hist = (g: number) => ({ key: '', label: '', gmv: g, order: 1, flag: 'normal' as const });

async function b15(itv: string): Promise<string | null> {
  const v = await getBaseline(sql, OWNER, itv);
  const f = v.isian.find((x) => x.fieldKey === 'B1-5');
  return f?.nilaiUang == null ? null : String(f.nilaiUang);
}

dDb('LSEB-53 Toko Baru', () => {
  it('sesi baru default bukan toko baru; centang tersimpan + audit', async () => {
    const d = await interview.createInterview(sql, OWNER, { clientId: CLIENTS.baru0 });
    expect(d.interview.tokoBaru).toBe(false);
    const after = await interview.setTokoBaru(sql, OWNER, d.interview.id, true);
    expect(after.interview.tokoBaru).toBe(true);
    const audit = await sql<{ n: string }[]>`select count(*) as n from audit_log where entity_id = ${d.interview.id} and action = 'toko_baru'`;
    expect(Number(audit[0].n)).toBe(1);
  });

  it('toko baru 0 bulan: entri manual kosong lolos, AOV & Omzet diusulkan 0', async () => {
    const rows = await sql<{ id: string }[]>`select id from interview where client_id = ${CLIENTS.baru0}`;
    const id = rows[0].id;
    await submitBaseline(sql, OWNER, id, {
      clientPlatformId: platforms.get(CLIENTS.baru0)!,
      manual: { gmvBulan: null, order: null, aov: null, skuTotal: null, belanjaIklan: null, roas: null },
    });
    const v = await getBaseline(sql, OWNER, id);
    expect(v.isian.find((x) => x.fieldKey === 'B2-9')?.nilaiUang?.toString()).toBe('0');
    expect(await b15(id)).toBe('0');
    expect((await interview.getInterview(sql, OWNER, id)).interview.tokoBaru).toBe(true);
  });

  it('toko baru 1 bulan data → Omzet 3 bulan = GMV bulan itu', async () => {
    const d = await interview.createInterview(sql, OWNER, { clientId: CLIENTS.baru1 });
    await interview.setTokoBaru(sql, OWNER, d.interview.id, true);
    await submitBaseline(sql, OWNER, d.interview.id, {
      clientPlatformId: platforms.get(CLIENTS.baru1)!,
      manual: { gmvBulan: 0, order: 0, aov: 0, skuTotal: 3, belanjaIklan: 0, roas: 0, hist: [hist(5_000_000)] },
    });
    expect(await b15(d.interview.id)).toBe(String(5_000_000 * 100));
  });

  it('toko baru 2 bulan data → Omzet 3 bulan = jumlah 2 bulan', async () => {
    const d = await interview.createInterview(sql, OWNER, { clientId: CLIENTS.baru2 });
    await interview.setTokoBaru(sql, OWNER, d.interview.id, true);
    await submitBaseline(sql, OWNER, d.interview.id, {
      clientPlatformId: platforms.get(CLIENTS.baru2)!,
      manual: { gmvBulan: 0, order: 0, aov: 0, skuTotal: 3, belanjaIklan: 0, roas: 0, hist: [hist(3_000_000), hist(4_000_000)] },
    });
    expect(await b15(d.interview.id)).toBe(String(7_000_000 * 100));
  });

  it('toko lama: entri manual kosong tetap ditolak; GMV/bulan tetap × 3; toko_baru=false', async () => {
    const d = await interview.createInterview(sql, OWNER, { clientId: CLIENTS.lama0 });
    await expect(
      submitBaseline(sql, OWNER, d.interview.id, {
        clientPlatformId: platforms.get(CLIENTS.lama0)!,
        manual: { gmvBulan: null, order: null, aov: null, skuTotal: null, belanjaIklan: null, roas: null },
      }),
    ).rejects.toThrow();
    await submitBaseline(sql, OWNER, d.interview.id, {
      clientPlatformId: platforms.get(CLIENTS.lama0)!,
      manual: { gmvBulan: 2_000_000, order: 10, aov: 0, skuTotal: 3, belanjaIklan: 0, roas: 0 },
    });
    expect(await b15(d.interview.id)).toBe(String(6_000_000 * 100));
    expect((await interview.getInterview(sql, OWNER, d.interview.id)).interview.tokoBaru).toBe(false);
  });
});
