/**
 * Riset → kampanye (2026-12-23): hanya SKU layak yang ditawarkan, isi snapshot
 * selalu dari payload run (bukan kiriman peramban), dan hak bacanya hak baca run.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { ForbiddenError, getCampaign, ValidationError, type Actor } from './ads';
import { ForbiddenError as RunForbiddenError } from './account';
import {
  createCampaignDenganRiset,
  MSG_RISET_KLIEN_BEDA,
  MSG_RISET_PILIHAN_TIDAK_VALID,
  MSG_RISET_PLATFORM_BEDA,
  risetDariScan,
  risetTerbaru,
  skuDariScreening,
} from './adsriset';

const adv = (id = 'ZZR-ADV'): Actor => ({ employeeId: id, divisi: 'Ads', role: permission.makeRole({ division: 'Ads', level: 'staff' }) });
const am = (): Actor => ({ employeeId: 'ZZR-AM', divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'staff' }) });

const SCAN = {
  schema: 'cdps.adsscanner.tiktok.v1',
  sku: [
    { pid: 'P1', nama: 'Serum', bucket: 'SCALE UP', budgetHarian: 150000 },
    { pid: 'P2', nama: 'Toner', bucket: 'STOK VIDEO CUKUP', budgetHarian: 100000 },
    { pid: 'P3', nama: 'Boros', bucket: 'BOROS', budgetHarian: 0 },
  ],
  winners: [
    { pid: 'P1', kreator: 'ana', caption: 'Review jujur', url: 'https://www.tiktok.com/@ana/video/1', gpm: 9000, gmv: 500000 },
    { pid: 'P1', kreator: 'budi', caption: 'Tanpa link', url: '', gpm: 8000, gmv: 100000 },
    { pid: 'P3', kreator: 'cici', caption: 'SKU tak layak', url: 'https://www.tiktok.com/@cici/video/3', gpm: 7000, gmv: 90000 },
  ],
};
const SCREENING = {
  schema: 'cdps.skuscreener.screening.v1',
  skus: [
    { kode: 'S1', produk: 'Sandal A', label: 'SCALE', cpcMax: 850 },
    { kode: '', produk: 'Sandal B', label: 'KANDIDAT IKLAN', cpcMax: null },
    { kode: 'S3', produk: 'Sandal C', label: 'PARKIR', cpcMax: 100 },
    { kode: 'S4', produk: 'Sandal D', label: 'TAHAN — CPC max terlalu rendah, naikkan CR atau AOV', cpcMax: 90 },
  ],
};

describe('pemetaan payload (pure)', () => {
  it('scan TikTok: hanya kelompok layak, dan hanya video ber-link milik SKU layak', () => {
    const r = risetDariScan(SCAN);
    expect(r.sku.map((s) => [s.kode, s.budgetHarian])).toEqual([['P1', 150000], ['P2', 100000]]);
    expect(r.video.map((v) => v.kreator)).toEqual(['ana']);
  });
  it('screening Shopee: hanya SCALE / KANDIDAT IKLAN; tanpa kode memakai nama', () => {
    expect(skuDariScreening(SCREENING)).toEqual([
      { kode: 'S1', nama: 'Sandal A', label: 'SCALE', budgetHarian: null, cpcMaks: 850 },
      { kode: 'Sandal B', nama: 'Sandal B', label: 'KANDIDAT IKLAN', budgetHarian: null, cpcMaks: null },
    ]);
  });
  it('payload asing tidak melempar', () => {
    expect(skuDariScreening(null)).toEqual([]);
    expect(risetDariScan({})).toEqual({ sku: [], video: [] });
  });
});

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);
let seq = 0;
const uid = (p: string): string => `${p}-ZZR-${Date.now() % 100000}-${seq++}`;

async function fixture(): Promise<{ clientId: string; briefId: string }> {
  const clientId = uid('CLI');
  const svc = uid('SVC');
  const briefId = uid('BRF');
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${clientId}, 'PIC', 'Toko', 'Bandung', 'link', 'Fashion', '0', '0', '0', 'ZZR-S', 'ZZR-S', now(), 'ZZR-AM', 'ZZR-TEST')`;
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${svc}, ${clientId}, 'MSV-X', 1, 'Svc', '10000000.00', 'rule', '[In Execution]', false, 'ZZR-TEST')`;
  await sql`
    insert into briefs (id, service_id, title, status, assigned_division, deliverable_type,
      quantity_target, priority, recurring, created_by)
    values (${briefId}, ${svc}, 'Brief', '[In Progress]', 'Ads', 'Campaign', 1, 'High', false, 'ZZR-TEST')`;
  return { clientId, briefId };
}
async function scan(clientId: string, oleh = 'ZZR-ADV'): Promise<string> {
  const id = uid('ASR');
  await sql`
    insert into adsscanner_run (id, client_id, kategori, mode, konfigurasi, benchmark_versi, payload, sumber_berkas, created_by)
    values (${id}, ${clientId}, 'Serum', 'weekly', '{}', (select min(versi) from adsscanner_benchmark), ${sql.json(SCAN)}, '[]', ${oleh})`;
  return id;
}

afterAll(async () => {
  if (sql) await sql.end();
});
afterEach(async () => {
  if (!sql) return;
  // Append-only (guard no-delete) dan FK ke klien di bawah ⇒ TRUNCATE, pola ads.test.ts.
  await sql`truncate table adsscanner_run`;
  await sql`delete from ad_campaigns where created_by like 'ZZR-%'`;
  await sql`delete from briefs where created_by = 'ZZR-TEST'`;
  await sql`delete from services where created_by = 'ZZR-TEST'`;
  await sql`delete from clients where created_by = 'ZZR-TEST'`;
});

const input = { platform: 'TikTok Shop Ads', objective: 'Sales', budget: '150000', startDate: '2026-12-01', targetKpi: 'ROAS 4', tipeIklan: 'GMV Max Product' };

describeDb('riset → kampanye', () => {
  it('snapshot disusun dari run dan terbaca lagi di kampanye', async () => {
    const f = await fixture();
    const run = await scan(f.clientId);
    const c = await createCampaignDenganRiset(sql, adv(), f.briefId, input, {
      runId: run, sku: ['P1'], video: ['https://www.tiktok.com/@ana/video/1'],
    });
    const riset = (await getCampaign(sql, adv(), c.id)).riset;
    expect(riset).toEqual(c.riset);
    expect(riset).toEqual({
      runId: run,
      sku: [{ kode: 'P1', nama: 'Serum', label: 'SCALE UP', budgetHarian: 150000, cpcMaks: null }],
      video: [{ url: 'https://www.tiktok.com/@ana/video/1', kreator: 'ana', caption: 'Review jujur', sku: 'P1', gpm: 9000, gmv: 500000 }],
    });
  });

  it('riset bukan gerbang: tanpa pilihan, kampanye tetap jadi', async () => {
    const f = await fixture();
    expect((await createCampaignDenganRiset(sql, adv(), f.briefId, input, null)).riset).toBeNull();
    expect((await createCampaignDenganRiset(sql, adv(), f.briefId, input, { runId: 'x', sku: [], video: [] })).riset).toBeNull();
  });

  it('menolak: klien lain, platform lain, SKU tak layak, dan run milik orang lain', async () => {
    const f = await fixture();
    const lain = await fixture();
    const run = await scan(f.clientId);
    const runLain = await scan(lain.clientId);
    const buat = (runId: string, sku: string[], platform = input.platform) =>
      createCampaignDenganRiset(sql, adv(), f.briefId, { ...input, platform }, { runId, sku, video: [] });
    await expect(buat(runLain, ['P1'])).rejects.toThrow(MSG_RISET_KLIEN_BEDA);
    await expect(buat(run, ['P1'], 'Shopee Ads')).rejects.toThrow(MSG_RISET_PLATFORM_BEDA);
    await expect(buat(run, ['P3'])).rejects.toThrow(MSG_RISET_PILIHAN_TIDAK_VALID);
    await expect(buat(run, ['P3'])).rejects.toBeInstanceOf(ValidationError);
    await expect(buat(await scan(f.clientId, 'ZZR-LAIN'), ['P1'])).rejects.toBeInstanceOf(RunForbiddenError);
    await expect(createCampaignDenganRiset(sql, am(), f.briefId, input, { runId: run, sku: ['P1'], video: [] }))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it('risetTerbaru: hanya run yang boleh dibaca aktor', async () => {
    const f = await fixture();
    const run = await scan(f.clientId);
    expect((await risetTerbaru(sql, adv(), f.clientId)).map((r) => [r.runId, r.platform])).toEqual([[run, 'TikTok Shop Ads']]);
    expect(await risetTerbaru(sql, adv('ZZR-LAIN'), f.clientId)).toEqual([]);
    expect(await risetTerbaru(sql, am(), f.clientId)).toHaveLength(1); // AM pemilik klien
  });
});
