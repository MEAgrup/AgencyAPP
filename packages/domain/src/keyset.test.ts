/**
 * Pagination keyset pada presisi MIKRODETIK, untuk SEMUA pembacaan berkursor.
 *
 * `created_at` di Postgres berpresisi mikrodetik, `Date` JS hanya milidetik.
 * Kursor yang lewat `Date` menunjuk posisi yang sedikit lebih AWAL daripada
 * baris yang ditunjuknya, sehingga di urutan desc baris berikutnya yang masih
 * di milidetik yang sama terbuang, dan di urutan asc baris batasnya terulang.
 *
 * Fixture-nya sengaja deterministik: `created_at` ditulis sebagai teks
 * mikrodetik (tidak bergantung jam), memuat baris yang sama persis (satu
 * transaksi impor) dan baris yang berbeda hanya mikrodetik, dengan urutan id
 * yang TIDAK searah urutan waktu. Semua berjalan di satu transaksi yang selalu
 * di-rollback, jadi tidak meninggalkan apa pun untuk suite lain.
 *
 * Pembacaan berkursor BARU wajib ditambahkan ke `READS` di bawah.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { page, permission } from '@cdps/core';
import { createClient, type Queryable, type Sql } from '@cdps/db';
import { listCampaigns } from './campaign';
import { listClients, URUT_TERLAMA } from './client';
import { list as listGrokTasks } from './grokbot';
import { leadsDatabase, poolBoard } from './leads';
import { listRenewals } from './renewal';
import { listAttempts } from './sales';

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);
afterAll(async () => {
  if (URL) await sql.end();
});

// Staff: listCampaigns menyempit ke miliknya sendiri, jadi campaign suite lain tidak ikut.
const EMP = 'ZZKEYSET-MKT';
const ACTOR: permission.Actor = { employeeId: EMP, role: permission.makeRole({ division: 'Marketing', level: 'staff' }) };

/** [nomor id, created_at]. Urutan benar (desc): 7, 4, 2, 9, 5, 1, 3, 8, 6. */
const FIXTURE: readonly (readonly [number, string])[] = [
  [1, '2026-09-04 03:15:00.123456+00'], // tiga baris kembar persis: now() satu transaksi
  [5, '2026-09-04 03:15:00.123456+00'],
  [9, '2026-09-04 03:15:00.123456+00'],
  [2, '2026-09-04 03:15:00.123457+00'], // beda 1 mikrodetik
  [4, '2026-09-04 03:15:00.123999+00'], // ujung milidetik yang sama
  [3, '2026-09-04 03:15:00.123001+00'],
  [8, '2026-09-04 03:15:00.123000+00'], // tepat di milidetik bulat
  [7, '2026-09-04 03:15:00.124000+00'], // milidetik sesudahnya
  [6, '2026-09-04 03:15:00.122999+00'], // milidetik sebelumnya
];
const ORDER_DESC = [7, 4, 2, 9, 5, 1, 3, 8, 6];

const idOf = (prefix: string, n: number): string => `${prefix}-209912-${9000 + n}`;

async function seed(tx: Queryable): Promise<void> {
  await tx`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${EMP}, ${EMP}, 'zzkeyset@test.local', 'Marketing', 'Test', true, 'ZZKEYSET')`;
  for (const [n, at] of FIXTURE) {
    // `::text::timestamptz`: bind timestamptz langsung akan dibulatkan postgres.js ke milidetik.
    const ts = tx`${at}::text::timestamptz`;
    const lead = idOf('LEAD', n);
    const cli = idOf('CLI', n);
    await tx`insert into campaigns (id, name, channel, start_date, owner_employee_id, created_by, created_at)
      values (${idOf('CMP', n)}, 'zzkeyset', 'zz', '2026-09-01', ${EMP}, ${EMP}, ${ts})`;
    await tx`insert into leads (id, lead_name, phone_number, phone_norm, source, origin_division, record_status, created_by, created_at)
      values (${lead}, 'zzkeyset', ${`08999${n}`}, ${`628999${n}`}, 'ZZKEYSET', 'Sales', '[Pool]', ${EMP}, ${ts})`;
    await tx`insert into prospect_attempts (id, lead_id, owner_employee_id, status, created_by, created_at)
      values (${idOf('PRSP', n)}, ${lead}, ${EMP}, 'ZZKEYSET', ${EMP}, ${ts})`;
    await tx`insert into clients (id, toko, nama_pic, kota, kategori, link_toko, gmv_baseline, target_gmv,
        sales_pic_id, commission_payment_pic_id, created_by, created_at)
      values (${cli}, 'zzkeyset', 'zz', 'zz', 'zz', 'zz', 0, 0, ${EMP}, ${EMP}, ${EMP}, ${ts})`;
    await tx`insert into renewal_requests (id, client_id, jenis, proposed_by, status, created_by, created_at)
      values (${idOf('RNW', n)}, ${cli}, 'perpanjangan', ${EMP}, 'ZZKEYSET', ${EMP}, ${ts})`;
    await tx`insert into grok_tasks (id, judul, instruksi, created_by, created_at)
      values (${idOf('GBT', n)}, 'zzkeyset', 'zz', ${EMP}, ${ts})`;
  }
}

class Rollback extends Error {}

/** Jalankan `fn` di atas fixture, lalu SELALU rollback. */
async function withFixture(fn: (tx: Queryable) => Promise<void>): Promise<void> {
  try {
    await sql.begin(async (tx) => {
      await seed(tx);
      await fn(tx);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

type Read = (tx: Queryable, req?: page.PageRequest) => Promise<page.Page<{ id: string }>>;

/** Telusuri semua halaman persis seperti klien: hanya memegang string kursor. */
async function walk(tx: Queryable, read: Read, limit: number): Promise<string[]> {
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 50; guard++) {
    const p: page.Page<{ id: string }> = await read(tx, page.parseRequest(String(limit), cursor));
    seen.push(...p.rows.map((r) => r.id));
    if (p.nextCursor === null) return seen;
    cursor = p.nextCursor;
  }
  return seen; // kursor tidak pernah maju: biarkan perbandingan di bawah yang memerah
}

const READS: { name: string; prefix: string; read: Read; asc?: boolean }[] = [
  { name: 'campaign.listCampaigns', prefix: 'CMP', read: (tx, req) => listCampaigns(tx, ACTOR, req) },
  { name: 'leads.leadsDatabase', prefix: 'LEAD', read: (tx, req) => leadsDatabase(tx, { source: 'ZZKEYSET', page: req }) },
  { name: 'leads.poolBoard', prefix: 'LEAD', read: (tx, req) => poolBoard(tx, EMP, { source: 'ZZKEYSET', page: req }) },
  { name: 'sales.listAttempts', prefix: 'PRSP', read: (tx, req) => listAttempts(tx, { status: 'ZZKEYSET', page: req }) },
  { name: 'renewal.listRenewals', prefix: 'RNW', read: (tx, req) => listRenewals(tx, { status: 'ZZKEYSET', page: req }) },
  { name: 'grokbot.list', prefix: 'GBT', read: (tx, req) => listGrokTasks(tx, ACTOR, { mine: true }, req) },
  { name: 'client.listClients terbaru', prefix: 'CLI', read: (tx, req) => listClients(tx, req, 'zzkeyset') },
  { name: 'client.listClients terlama', prefix: 'CLI', read: (tx, req) => listClients(tx, req, 'zzkeyset', { urut: URUT_TERLAMA }), asc: true },
];

describeDb('pagination keyset: presisi mikrodetik di semua pembacaan berkursor', () => {
  it.each(READS)('$name: tidak melewatkan dan tidak mengulang baris, di ukuran halaman mana pun', async ({ prefix, read, asc }) => {
    await withFixture(async (tx) => {
      const expected = (asc ? [...ORDER_DESC].reverse() : ORDER_DESC).map((n) => idOf(prefix, n));
      expect((await read(tx)).rows.map((r) => r.id)).toEqual(expected); // tanpa halaman
      for (const limit of [1, 2, 3, 4]) {
        expect(await walk(tx, read, limit), `limit ${limit}`).toEqual(expected);
      }
    });
  });

  it.each(READS)('$name: kursor LAMA (milidetik) yang masih dipegang klien tetap dilayani, lalu kembali presisi', async ({ prefix, read, asc }) => {
    await withFixture(async (tx) => {
      // Persis bentuk yang dulu dicetak: Date.toISOString() + '|' + id.
      // Baris pertama fixture menurut arah bacanya, jadi selalu masih ada lanjutan.
      const [at, n] = asc ? ['2026-09-04T03:15:00.122Z', 6] as const : ['2026-09-04T03:15:00.124Z', 7] as const;
      const lama = Buffer.from(`${at}|${idOf(prefix, n)}`, 'utf8').toString('base64url');
      const p = await read(tx, page.parseRequest('1', lama));
      expect(p.rows).toHaveLength(1);
      expect(p.nextCursor).not.toBeNull();
      expect(page.decodeCursor(p.nextCursor!).at).toMatch(/\.\d{6}Z$/);
    });
  });
});
