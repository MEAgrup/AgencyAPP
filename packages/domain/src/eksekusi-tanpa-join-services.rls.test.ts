/**
 * Jalur baca divisi eksekusi yang dulu meng-INNER JOIN `services`/`clients`,
 * diuji lewat jalur API yang sebenarnya — `withClaims`, role `authenticated`,
 * RLS MENYALA (keputusan `docs/decisions/2026-12-23-metrik-task-tanpa-join-services.md`,
 * penerapan O52 (b)).
 *
 * Dua lapis cacat yang diuji, karena memperbaiki lapis pertama saja menghasilkan
 * panel yang TAMPIL tetapi SALAH:
 *
 *   1. `services_select`/`clients_select` nol lengan divisi eksekusi ⇒ join-nya
 *      membuang seluruh baris (404, daftar kosong, atau durasi 0).
 *   2. `audit_log_select` hanya memberi staff baris yang IA tulis ⇒ transisi AM
 *      ([In Review], [Revision Requested], [Approved]) hilang, dan metrik
 *      recompute-from-log menjadi "belum approved, nol revisi" tanpa galat.
 *
 * Karena itu tiap tes membandingkan ANGKANYA, bukan cuma "tidak melempar". Suite
 * service-role (`task.test.ts` dkk.) buta terhadap keduanya.
 *
 * `audit_log` append-only (nol jalur DELETE), jadi id fixture memakai sufiks
 * unik per run. Dilewati tanpa DATABASE_URL.
 */
import { permission } from '@cdps/core';
import { createClient, withClaims, type Queryable, type Sql } from '@cdps/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeAdsManagementEndDate } from './ads';
import { dailyOutput, getAsset } from './creative';
import { teamPortal } from './portal';
import {
  assetMetrics, ForbiddenError, NotFoundError, pendingBlockRequests, taskMetrics, type Actor, type Metrics,
} from './task';

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const RUN = Date.now().toString(36).toUpperCase();
const id = (s: string): string => `MTX-${RUN}-${s}`;

const mk = (division: string, level: 'staff' | 'spv', employeeId: string): Actor => ({
  employeeId, divisi: division, role: permission.makeRole({ division, level }),
});
const director: Actor = { employeeId: id('DIR'), divisi: '', role: permission.makeRole({ director: true }) };
/** Persis amplop klaim yang diterbitkan `actorClaims` di apps/api. */
const claims = (a: Actor): string => JSON.stringify({
  app_metadata: {
    employee_id: a.employeeId, division: a.role.division, level: a.role.level,
    od: a.role.od, director: a.role.director,
  },
});
const asActor = <T>(a: Actor, fn: (tx: Queryable) => Promise<T>): Promise<T> => withClaims(sql, claims(a), fn);

const DIVISI = [
  { kode: 'CRE', nama: 'Creative' },
  { kode: 'ADS', nama: 'Ads' },
  { kode: 'KOL', nama: 'KOL' },
  { kode: 'AIO', nama: 'AI Optimizer' },
  { kode: 'STO', nama: 'Store Operation' },
] as const;
const pic = (kode: string): Actor => mk(DIVISI.find((d) => d.kode === kode)!.nama, 'staff', id(`P-${kode}`));
const brf = (kode: string): string => id(`B-${kode}`);

const AM = id('AM');
const CLI = id('CLI');
const SVC = id('SVC');
const MSV = id('MSV');
const AST = id('AST');
const ADC = id('ADC');

/** 2026-06-08 08:00 WIB + n jam: seluruh siklus jatuh di satu hari WIB. */
const jam = (n: number): Date => new Date(Date.UTC(2026, 5, 8, 1 + n));

/** Satu siklus nyata: eksekusi ditulis PIC, review ditulis AM. */
async function seedSiklus(entityType: 'brief' | 'asset', entityId: string, picId: string): Promise<void> {
  const langkah: [string, string, number, string][] = [
    ['[To Do]', '[In Progress]', 0, picId],
    ['[In Progress]', '[Submitted]', 4, picId],
    ['[Submitted]', '[In Review]', 5, AM],
    ['[In Review]', '[Revision Requested]', 6, AM],
    ['[Revision Requested]', '[In Progress]', 7, picId],
    ['[In Progress]', '[Submitted]', 10, picId],
    ['[Submitted]', '[In Review]', 11, AM],
    ['[In Review]', '[Approved]', 12, AM],
  ];
  for (const [from, to, n, oleh] of langkah) {
    await sql`insert into audit_log (entity_type, entity_id, actor_employee_id, action, created_at, created_by)
      values (${entityType}, ${entityId}, ${oleh}, ${`transition:${from}->${to}`}, ${jam(n)}, ${oleh})`;
  }
}

function expectSiklusPenuh(m: Metrics): void {
  expect(m.status).toBe('[Approved]');
  expect(m.turnaroundHours).toBe(12);
  expect(m.speedScoreDisplay).toBe('50.00%'); // 12 jam / SLA 24
  expect(m.revisionCount).toBe(1);
  expect(m.revisionTurnaroundHours).toBe(4);
  expect(m.waktuAmBelumBukaHours).toBe(2);
  expect(m.waktuAmReviewHours).toBe(2);
  expect(m.turnaroundKerjaHours).toBe(8);
  expect(m.approvedPeriodWib).toBe('2026-06');
}

async function cleanup(): Promise<void> {
  const mine = id('%');
  await sql`delete from brief_block_requests where id like ${mine}`;
  await sql`delete from asset_block_requests where id like ${mine}`;
  await sql`delete from ad_campaigns where id like ${mine}`;
  await sql`delete from assets where id like ${mine}`;
  await sql`delete from briefs where id like ${mine}`;
  await sql`delete from services where id like ${mine}`;
  await sql`delete from clients where id like ${mine}`;
  await sql`delete from master_service_versions where service_id = ${MSV}`;
  await sql`delete from master_services where id = ${MSV}`;
  await sql`delete from employees where employee_id like ${mine}`;
}

beforeAll(async () => {
  if (!sql) return;
  for (const d of DIVISI) {
    const p = pic(d.kode);
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${p.employeeId}, ${`PIC ${d.nama}`}, ${`${p.employeeId.toLowerCase()}@mea.id`}, ${d.nama}, 'Staff', true, 'MTX-SEED')`;
  }
  await sql`insert into master_services (id, created_by) values (${MSV}, 'MTX-SEED')`;
  await sql`insert into master_service_versions
      (service_id, version_no, name, standard_price, commission_rule, pricing_mode, durasi_bulan, effective_from, created_by)
    values (${MSV}, 1, 'Ads Management', '5000000', '10% of standard price', 'flat', 2, '2026-01-01', 'MTX-SEED')`;
  await sql`insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${CLI}, 'PIC', 'Toko MTX', 'Bandung', 'link', 'Fashion', '0.00', '0.00', '0.00',
      ${id('SALES')}, ${id('SALES')}, now(), ${AM}, ${AM})`;
  await sql`insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${SVC}, ${CLI}, ${MSV}, 1, 'Svc', '0.00', 'rule', '[In Execution]', false, ${AM})`;
  for (const d of DIVISI) {
    await sql`insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, deliverable_type,
        quantity_target, due_date, priority, recurring, sla_target_hours, created_by)
      values (${brf(d.kode)}, ${SVC}, 'Brief', '[Approved]', ${d.nama}, ${pic(d.kode).employeeId}, 'Deliverable',
        1, '2099-12-31', 'High', false, 24, ${AM})`;
    await seedSiklus('brief', brf(d.kode), pic(d.kode).employeeId);
  }
  await sql`insert into assets (id, brief_id, asset_type, sequence_no, assigned_pic, status,
      sla_target_hours, revision_sla_target_hours, created_by)
    values (${AST}, ${brf('CRE')}, 'Video', 1, ${pic('CRE').employeeId}, '[Approved]', 24, 8, ${AM})`;
  await seedSiklus('asset', AST, pic('CRE').employeeId);

  await sql`insert into brief_block_requests (id, brief_id, reason, status, requested_by, created_by)
    values (${id('R-ADS')}, ${brf('ADS')}, 'Akun iklan dibatasi', 'pending', ${pic('ADS').employeeId}, ${pic('ADS').employeeId})`;
  await sql`insert into asset_block_requests (id, asset_id, reason, status, requested_by, created_by)
    values (${id('R-AST')}, ${AST}, 'Sampel belum datang', 'pending', ${pic('CRE').employeeId}, ${pic('CRE').employeeId})`;

  await sql`insert into ad_campaigns (id, brief_id, client_id, platform, objective, budget, start_date, target_kpi, status, created_by)
    values (${ADC}, ${brf('ADS')}, ${CLI}, 'TikTok Shop Ads', 'GMV', '100000.00', '2026-07-01', 'ROAS 4', '[Active]', ${pic('ADS').employeeId})`;
  // Jeda ditulis ORANG LAIN (AM pemilik) — baris yang tidak terlihat Advertiser lewat RLS.
  await sql`insert into audit_log (entity_type, entity_id, actor_employee_id, action, created_at, created_by)
    values ('ad_campaign', ${ADC}, ${AM}, 'transition:[Active]->[Paused]', '2026-07-10T00:00:00Z', ${AM}),
           ('ad_campaign', ${ADC}, ${AM}, 'transition:[Paused]->[Active]', '2026-07-13T00:00:00Z', ${AM})`;
});

afterAll(async () => {
  if (!sql) return;
  await cleanup();
  await sql.end();
});

dDb('Metrik Task via withClaims (RLS menyala) — M12 §5.1', () => {
  for (const d of DIVISI) {
    it(`${d.nama}: staff PIC mendapat metrik Brief-nya, termasuk transisi yang ditulis AM`, async () => {
      const m = await asActor(pic(d.kode), (tx) => taskMetrics(tx, pic(d.kode), brf(d.kode)));
      expectSiklusPenuh(m);
      expect(m).toEqual(await asActor(director, (tx) => taskMetrics(tx, director, brf(d.kode))));
    });

    it(`${d.nama}: staff divisi lain tetap ditolak`, async () => {
      for (const lain of DIVISI.filter((x) => x.kode !== d.kode)) {
        // RLS `briefs` menyembunyikan barisnya lebih dulu ⇒ "tidak ditemukan".
        await expect(asActor(pic(lain.kode), (tx) => taskMetrics(tx, pic(lain.kode), brf(d.kode))))
          .rejects.toBeInstanceOf(NotFoundError);
      }
    });
  }

  it('Creative: staff PIC mendapat metrik Asset-nya, termasuk revision speed score', async () => {
    const m = await asActor(pic('CRE'), (tx) => assetMetrics(tx, pic('CRE'), AST));
    expectSiklusPenuh(m);
    expect(m.revisionSpeedScoreDisplay).toBe('50.00%'); // 4 jam / SLA revisi 8
    // Halaman yang sama menampilkan hitungan revisi Asset — keduanya wajib sepakat.
    const aset = await asActor(pic('CRE'), (tx) => getAsset(tx, pic('CRE'), AST));
    expect(aset.revisionCount).toBe(m.revisionCount);
  });

  it('metrik Asset: divisi lain ditolak — oleh RLS, atau oleh canViewTask bila RLS meloloskan barisnya', async () => {
    for (const kode of ['KOL', 'AIO', 'STO']) {
      await expect(asActor(pic(kode), (tx) => assetMetrics(tx, pic(kode), AST))).rejects.toBeInstanceOf(NotFoundError);
    }
    // `assets_select` punya lengan Ads (picker aset B-5), `briefs_select` tidak ⇒ tetap ditolak.
    await expect(asActor(pic('ADS'), (tx) => assetMetrics(tx, pic('ADS'), AST))).rejects.toThrow();
  });

  it('gerbang domain berdiri sendiri: tanpa RLS pun divisi lain mendapat 403', async () => {
    await expect(taskMetrics(sql, pic('ADS'), brf('CRE'))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assetMetrics(sql, pic('ADS'), AST)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('AM pemilik klien tetap mendapat metrik; AM lain tidak', async () => {
    const am = mk('Account', 'staff', AM);
    expectSiklusPenuh(await asActor(am, (tx) => taskMetrics(tx, am, brf('KOL'))));
    const amLain = mk('Account', 'staff', id('AM2'));
    await expect(asActor(amLain, (tx) => taskMetrics(tx, amLain, brf('KOL')))).rejects.toBeInstanceOf(NotFoundError);
  });

  it('kontrol negatif (O52 b): nol baris services/clients, dan audit_log tetap per-aktor', async () => {
    for (const d of DIVISI) {
      const [svc, cli, log] = await asActor(pic(d.kode), async (tx) => [
        await tx`select id from services where id = ${SVC}`,
        await tx`select id from clients where id = ${CLI}`,
        await tx`select id from audit_log where entity_id = ${brf(d.kode)} and actor_employee_id = ${AM}`,
      ]);
      expect(svc).toHaveLength(0);
      // Ads melihat seluruh klien (PDT-ADS-SEMUA-KLIEN 2026-10-19); divisi lain nol.
      expect(cli).toHaveLength(d.kode === 'ADS' ? 1 : 0);
      expect(log).toHaveLength(0);
    }
  });
});

dDb('Jalur baca lain dengan pola join yang sama', () => {
  it('Daily Output (M7 §7): PIC Creative melihat seluruh transisi asetnya, termasuk [Approved] oleh AM', async () => {
    const p = pic('CRE');
    const out = await asActor(p, (tx) => dailyOutput(tx, p, p.employeeId, jam(0)));
    expect(out.total).toBe(8);
    expect(out.approved).toBe(1);
    expect(new Set(out.entries.map((e) => e.clientId))).toEqual(new Set([CLI]));
  });

  it('antrean Block-Request (M12): SPV divisi eksekusi melihat permintaan divisinya, bukan divisi lain', async () => {
    const lihat = async (a: Actor) =>
      (await asActor(a, (tx) => pendingBlockRequests(tx, a))).filter((r) => r.id.startsWith(id('')));
    const ads = await lihat(mk('Ads', 'spv', id('SPV-ADS')));
    expect(ads.map((r) => r.entityId)).toEqual([brf('ADS')]);
    expect(ads[0]).toMatchObject({ clientId: CLI, toko: 'Toko MTX', requestedByNama: 'PIC Ads' });
    const cre = await lihat(mk('Creative', 'spv', id('SPV-CRE')));
    expect(cre.map((r) => r.entityId)).toEqual([AST]);
    expect(cre[0]).toMatchObject({ clientId: CLI, toko: 'Toko MTX', requestedByNama: 'PIC Creative' });
    expect(await lihat(mk('KOL', 'spv', id('SPV-KOL')))).toEqual([]);
    expect(await lihat(pic('ADS'))).toEqual([]); // staff bukan pemutus
  });

  it('Portal Tim (M15 §6.2): SPV divisi eksekusi mendapat pintasan klien divisinya', async () => {
    const spv = mk('KOL', 'spv', id('SPV-KOL'));
    const t = await asActor(spv, (tx) => teamPortal(tx, spv, '', ''));
    expect(t.clients.find((c) => c.clientId === CLI)).toMatchObject({ clientName: 'Toko MTX', assignedAm: AM });
  });

  it('Ads Management Date (M8): durasi paket dan hari jeda sama di mata Advertiser dan Director', async () => {
    const p = pic('ADS');
    const d = await asActor(p, (tx) => computeAdsManagementEndDate(tx, p, ADC));
    expect(d).toMatchObject({ startDate: '2026-07-01', durasiBulan: 2, totalHariHold: 3, endDate: '2026-09-04' });
    expect(d).toEqual(await asActor(director, (tx) => computeAdsManagementEndDate(tx, director, ADC)));
  });
});
