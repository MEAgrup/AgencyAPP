/**
 * Bridge MSDPS→CDPS Fase 1 — `packages/domain/src/bridge.ts`.
 *
 * Bridge is not a PRD module (`docs/DECISIONS.md` 2026-09-10), so there is no
 * PRD acceptance criteria to mirror — the DoD here is the explicit list in
 * `RENCANA_BRIDGE_MSDPS_CDPS_FASE1.md` A5: idempotency, no-attestation
 * reject (incl. Director), atomic unmapped-service failure, immutability,
 * dedup race, permissions (incl. OD/Director layered), zero
 * `client_sales_allocations`, zero TRX leakage.
 *
 * ⚠️ This connection is service-role (BYPASSRLS). Green here proves the
 * domain gate, not RLS visibility — RLS is asserted by
 * `supabase/tests/rls_checks.sql` (O48 ledger entry for
 * `external_service_map_select`) and the migration itself.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError, type Actor } from './account';
import * as bridge from './bridge';
import { createService as createMasterService } from './msl';

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const leadAccount = (): Actor => ({ employeeId: 'ZBR-LEAD', divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'spv' }) });
const director = (): Actor => ({ employeeId: 'ZBR-DIR', divisi: 'Management', role: permission.makeRole({ director: true }) });
const amStaff = (): Actor => ({ employeeId: 'ZBR-AM', divisi: 'Account', role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const od = (): Actor => ({ employeeId: 'ZBR-OD', divisi: 'Management', role: permission.makeRole({ od: true }) });
const salesLeadActor = (): Actor => ({ employeeId: 'ZBR-SLEAD', divisi: 'Sales', role: permission.makeRole({ division: 'Sales', level: 'spv' }) });

const BRIDGE_EMP = 'ZBR-SVC-BRIDGE';

let seq = 0;
function uniq(): string {
  seq += 1;
  return `${Date.now() % 10000000}${seq}`;
}

async function insEmployees(): Promise<void> {
  const rows: [string, string, string][] = [
    ['ZBR-LEAD', 'Account', 'HEAD OF ACCOUNT'],
    ['ZBR-DIR', 'Management', 'Direktur'],
    ['ZBR-AM', 'Account', 'ACCOUNT MANAGER'],
    ['ZBR-OD', 'Management', 'ORGANIZATION DEVELOPMENT'],
    ['ZBR-SLEAD', 'Sales', 'SALES HEAD'],
    [BRIDGE_EMP, 'Account', 'MEAGO BRIDGE SERVICE'],
  ];
  for (const [id, divisi, jabatan] of rows) {
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${'Nama ' + id}, ${id.toLowerCase() + '@mea.test'}, ${divisi}, ${jabatan}, true, 'ZBR-TEST')
      on conflict (employee_id) do nothing`;
  }
  // notify_emit's leadsOfDivision resolver joins role_mappings(divisi,jabatan)
  // → (division,level) — without this row bridge.order.masuk finds zero
  // recipients even though ZBR-LEAD is a real Account/lead Actor.
  await sql`
    insert into role_mappings (divisi, jabatan, division, level, created_by)
    values ('Account', 'HEAD OF ACCOUNT', 'Account', 'lead', 'ZBR-TEST')
    on conflict do nothing`;
}

/** One sellable Master Service, minimal shape (mirrors msl.test.ts seedService). */
async function seedMasterService(name: string): Promise<string> {
  return createMasterService(sql, salesLeadActor(), {
    name,
    standardPrice: '1000000',
    commissionRule: '0% of standard price',
    effectiveFrom: '2020-01-01',
    pricingMode: 'flat',
    active: true,
  } as Parameters<typeof createMasterService>[2]);
}

async function insServiceMap(jenis: string, masterServiceId: string): Promise<void> {
  await sql`
    insert into external_service_map (sumber, external_service_type, master_service_id, aktif, created_by)
    values ('meago', ${jenis}, ${masterServiceId}, true, 'ZBR-LEAD')`;
}

interface PayloadOpts {
  dealCode?: string;
  externalId?: string;
  attestation?: Partial<{ diverifikasi_pada: string | null; bentuk_kerjasama: string }>;
  lines?: Record<string, unknown>[];
  /** Baseline BD (field opsional, owner ACC 2026-11-06). Absen = payload lama. */
  baseline?: Record<string, unknown>;
  /** Kunci top-level tambahan (mis. blok `merchant_target` MSDPS 0379). */
  extra?: Record<string, unknown>;
}

function rawPayload(opts: PayloadOpts = {}): Record<string, unknown> {
  const id = opts.externalId ?? `ZBR-SHOP-${uniq()}`;
  return {
    payload_versi: 1,
    deal_code: opts.dealCode ?? `ZBR-DEAL-${uniq()}`,
    bd_identitas: 'BD Uji — Andi',
    merchant: {
      external_id: id,
      nama: `Merchant Uji ${id}`,
      kota: 'Bandung',
      kategori_poi: 'Dining',
      pic_nama: 'PIC Uji',
      pic_whatsapp: '0812xxxx',
      tanggal_mulai_kontrak: '2026-09-15',
      tanggal_akhir_kontrak: '2027-03-15',
      ...opts.baseline,
    },
    attestation: {
      external_trx_ref: `ZBR-TRX-${uniq()}`,
      bentuk_kerjasama: 'Berbayar',
      nilai: '15000000.00',
      diverifikasi_pada: '2026-09-10T03:15:00Z',
      diverifikasi_oleh_external: 'Finance MSDPS Uji',
      ...opts.attestation,
    },
    lines: opts.lines ?? [{ jenis: 'Account', qty: 1, catatan: null, alasan_non_roster: null, nilai_cross_charge: null }],
    ...opts.extra,
  };
}

const acceptInput = (over: Partial<bridge.BridgeAcceptInput> = {}): bridge.BridgeAcceptInput => ({
  existingClientId: null,
  bridgeEmployeeId: BRIDGE_EMP,
  ...over,
});

afterEach(async () => {
  if (!sql) return;
  await sql`delete from client_sales_allocations where salesperson_id like 'ZBR-%'`;
  await sql`alter table client_external_billing disable trigger trg_client_external_billing_frozen`;
  await sql`delete from client_external_billing where dilaporkan_oleh like 'ZBR-%'`;
  await sql`alter table client_external_billing enable trigger trg_client_external_billing_frozen`;
  await sql`delete from client_external_ref where created_by like 'ZBR-%'`;
  await sql`delete from services where client_id in (select id from clients where created_by like 'ZBR-%' or sales_pic_id = ${BRIDGE_EMP})`;
  await sql`delete from contracts where client_id in (select id from clients where created_by like 'ZBR-%' or sales_pic_id = ${BRIDGE_EMP})`;
  // external_orders.client_id FKs to clients — must clear before deleting clients.
  await sql`delete from external_orders where external_deal_code like 'ZBR-%'`;
  await sql`delete from clients where created_by like 'ZBR-%' or sales_pic_id = ${BRIDGE_EMP}`;
  await sql`delete from external_service_map where created_by like 'ZBR-%'`;
  await sql`delete from master_service_versions where created_by = 'ZBR-SLEAD'`;
  await sql`delete from master_services where created_by = 'ZBR-SLEAD'`;
  // `notifications` is append-only (BEFORE DELETE trigger, house rule #3) —
  // left uncleaned, same posture scs.test.ts takes for `audit_log`. Each run
  // mints fresh ORD- ids, so leftovers never contaminate a later assertion.
  await sql`delete from employees where employee_id like 'ZBR-%'`;
  await sql`delete from role_mappings where created_by = 'ZBR-TEST'`;
});
afterAll(async () => {
  if (sql) await sql.end();
});

describeDb('bridge.intake — idempotency', () => {
  it('a repeated Idempotency-Key returns the ORIGINAL ord_code, zero new rows, zero second notification', async () => {
    await insEmployees();
    const key = `ZBR-DEAL-${uniq()}:1`;
    const payload = rawPayload();

    const first = await bridge.intake(sql, payload, key);
    const second = await bridge.intake(sql, payload, key);
    expect(second.ordCode).toBe(first.ordCode);
    expect(second.status).toBe('[Masuk]');

    const rows = await sql<{ n: string }[]>`select count(*)::text as n from external_orders where idempotency_key = ${key}`;
    expect(rows[0].n).toBe('1');

    const notifs = await sql<{ n: string }[]>`
      select count(*)::text as n from notifications where entity_type = 'external_order' and entity_id = ${first.ordCode}`;
    expect(notifs[0].n).toBe('1');
  });

  it('rejects an unknown payload_versi rather than guessing', async () => {
    await insEmployees();
    const payload = { ...rawPayload(), payload_versi: 2 };
    await expect(bridge.intake(sql, payload, `ZBR-DEAL-${uniq()}:2`)).rejects.toThrow(bridge.MSG_UNKNOWN_PAYLOAD_VERSION);
  });
});

describeDb('bridge.candidates — dedup, never auto-selects', () => {
  it('surfaces an EXACT match via client_external_ref without picking it', async () => {
    await insEmployees();
    const cliId = `ZBR-CLI-${uniq()}`;
    await sql`
      insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
        total_sales, sales_pic_id, commission_payment_pic_id, created_by)
      values (${cliId}, 'PIC', 'Toko Lama', 'Bandung', 'link', 'Dining', '0', '0', '0',
        'ZBR-LEAD', 'ZBR-LEAD', 'ZBR-TEST')`;
    const externalId = `ZBR-SHOP-${uniq()}`;
    await sql`
      insert into client_external_ref (client_id, sumber, external_id, created_by)
      values (${cliId}, 'meago', ${externalId}, 'ZBR-LEAD')`;

    const key = `ZBR-DEAL-${uniq()}:1`;
    const { ordCode } = await bridge.intake(sql, rawPayload({ externalId }), key);
    const cands = await bridge.candidates(sql, ordCode);
    expect(cands.some((c) => c.clientId === cliId && c.confidence === 'exact')).toBe(true);
  });
});

describeDb('bridge.accept — attestation gate holds even for Director', () => {
  it('rejects an order whose STORED payload has no diverifikasi_pada, for lead Account AND Director', async () => {
    await insEmployees();
    // Bypasses bridge.intake (which would already refuse this at parse time)
    // to prove accept() re-checks the STORED payload independently — the
    // guarantee is that a payload which slipped past intake some other way
    // (a future version, a hand-edited row) still cannot be accepted.
    const id = `ORD-999912-${uniq().slice(-4).padStart(4, '0')}`;
    const bad = rawPayload();
    delete (bad.attestation as Record<string, unknown>).diverifikasi_pada;
    await sql`
      insert into external_orders (id, sumber, external_deal_code, payload, payload_versi, idempotency_key)
      values (${id}, 'meago', ${bad.deal_code as string}, ${bad as unknown as never}::jsonb, 1, ${'ZBR-DEAL-' + uniq() + ':1'})`;

    await expect(bridge.accept(sql, leadAccount(), id, acceptInput())).rejects.toThrow(bridge.MSG_NO_ATTESTATION);
    await expect(bridge.accept(sql, director(), id, acceptInput())).rejects.toThrow(bridge.MSG_NO_ATTESTATION);

    const row = await sql<{ status: string }[]>`select status from external_orders where id = ${id}`;
    expect(row[0].status).toBe('[Masuk]');
  });
});

describeDb('bridge.accept — unmapped service fails the WHOLE accept, atomically', () => {
  it('leaves zero CLI-/SVC-/client_external_ref behind when one line has no external_service_map row', async () => {
    await insEmployees();
    const externalId = `ZBR-SHOP-${uniq()}`;
    const key = `ZBR-DEAL-${uniq()}:1`;
    const { ordCode } = await bridge.intake(sql, rawPayload({ externalId }), key);

    await expect(bridge.accept(sql, leadAccount(), ordCode, acceptInput())).rejects.toThrow(bridge.MSG_UNMAPPED_SERVICE);

    const cli = await sql<{ n: string }[]>`select count(*)::text as n from clients where created_by like 'ZBR-%'`;
    expect(cli[0].n).toBe('0');
    const refs = await sql<{ n: string }[]>`select count(*)::text as n from client_external_ref where external_id = ${externalId}`;
    expect(refs[0].n).toBe('0');
    const order = await sql<{ status: string; client_id: string | null }[]>`select status, client_id from external_orders where id = ${ordCode}`;
    expect(order[0].status).toBe('[Masuk]');
    expect(order[0].client_id).toBeNull();
  });
});

// Owner ACC 2026-11-06 (membalik D7): baseline datang dari transaksi MSDPS yang
// didaftarkan BD, bukan diketik Head. Pure-parser tests — no DB needed.
describe('parsePayloadV1 — baseline BD opsional', () => {
  it('membaca gmv_baseline/target_gmv/link_toko/kategori bila dikirim BD', () => {
    const p = bridge.parsePayloadV1(rawPayload({
      baseline: { gmv_baseline: '25000000', target_gmv: '40000000.00', link_toko: 'https://shop.example/x', kategori: 'Kuliner' },
    }));
    expect(p.merchant.gmvBaseline).toBe('25000000.00');
    expect(p.merchant.targetGmv).toBe('40000000.00');
    expect(p.merchant.linkToko).toBe('https://shop.example/x');
    expect(p.merchant.kategori).toBe('Kuliner');
  });

  it('payload lama tanpa field baseline tetap lolos — semua null, tanpa pesan data tidak lengkap', () => {
    const p = bridge.parsePayloadV1(rawPayload());
    expect(p.merchant.gmvBaseline).toBeNull();
    expect(p.merchant.targetGmv).toBeNull();
    expect(p.merchant.linkToko).toBeNull();
    expect(p.merchant.kategori).toBeNull();
    const p2 = bridge.parsePayloadV1(rawPayload({ baseline: { gmv_baseline: null, target_gmv: '', link_toko: '  ', kategori: null } }));
    expect(p2.merchant.gmvBaseline).toBeNull();
    expect(p2.merchant.targetGmv).toBeNull();
    expect(p2.merchant.linkToko).toBeNull();
  });

  it('uang rusak (format lokal) ditolak, bukan ditebak', () => {
    expect(() => bridge.parsePayloadV1(rawPayload({ baseline: { gmv_baseline: 'dua puluh juta' } }))).toThrow(ValidationError);
  });

  it('baselineFromPayload: field kosong jatuh ke nilai netral + dicatat; kategori fallback ke kategori POI', () => {
    const kosong = bridge.baselineFromPayload(bridge.parsePayloadV1(rawPayload()).merchant);
    expect(kosong).toEqual({
      gmvBaseline: '0.00', targetGmv: '0.00', linkToko: '', kategori: 'Dining',
      kosong: ['gmv_baseline', 'target_gmv', 'link_toko', 'kategori'],
    });
    const isi = bridge.baselineFromPayload(bridge.parsePayloadV1(rawPayload({
      baseline: { gmv_baseline: '1000', target_gmv: '2000', link_toko: 'https://t.example', kategori: 'Hotel' },
    })).merchant);
    expect(isi).toEqual({ gmvBaseline: '1000.00', targetGmv: '2000.00', linkToko: 'https://t.example', kategori: 'Hotel', kosong: [] });
  });
});

// MSDPS migrasi 0379 + flag BRIDGE_KIRIM_MERCHANT_TARGET=1. Dua bentuk yang
// pernah ditulis MSDPS: (a) field di dalam `merchant` (builder MSDPS sekarang,
// kontrak v1) dan (b) blok top-level `merchant_target` dengan `link_akun`
// (bentuk awal PR #61). CDPS wajib menerima keduanya DAN payload tanpa
// keduanya (flag mati) — order yang ditolak berakhir `dead` di outbox MSDPS.
describe('parsePayloadV1 — blok merchant_target MSDPS (flag BRIDGE_KIRIM_MERCHANT_TARGET)', () => {
  const sampleMerchantTarget = {
    gmv_baseline: '12500000.00',
    target_gmv: '50000000.00',
    link_akun: 'https://shop.tiktok.com/kedai-uji',
    kategori: 'F&B',
  };

  it('sampel DENGAN merchant_target: dipetakan ke baseline BD (link_akun → link_toko)', () => {
    const p = bridge.parsePayloadV1(rawPayload({ extra: { merchant_target: sampleMerchantTarget } }));
    expect(p.merchant.gmvBaseline).toBe('12500000.00');
    expect(p.merchant.targetGmv).toBe('50000000.00');
    expect(p.merchant.linkToko).toBe('https://shop.tiktok.com/kedai-uji');
    expect(p.merchant.kategori).toBe('F&B');
    expect(bridge.baselineFromPayload(p.merchant).kosong).toEqual([]);
  });

  it('sampel TANPA merchant_target (flag mati / payload lama): tetap lolos, semua null', () => {
    for (const extra of [{}, { merchant_target: null }]) {
      const p = bridge.parsePayloadV1(rawPayload({ extra }));
      expect(p.merchant.gmvBaseline).toBeNull();
      expect(p.merchant.targetGmv).toBeNull();
      expect(p.merchant.linkToko).toBeNull();
      expect(p.merchant.kategori).toBeNull();
      expect(p.lines).toHaveLength(1);
    }
  });

  it('merchant_target parsial (deal lama: target null) — sisanya tetap terbaca', () => {
    const p = bridge.parsePayloadV1(rawPayload({
      extra: { merchant_target: { gmv_baseline: '1000000.00', target_gmv: null, link_akun: null, kategori: 'F&B' } },
    }));
    expect(p.merchant.gmvBaseline).toBe('1000000.00');
    expect(p.merchant.targetGmv).toBeNull();
    expect(p.merchant.linkToko).toBeNull();
    expect(p.merchant.kategori).toBe('F&B');
  });

  it('field di dalam merchant menang per field; merchant_target hanya mengisi yang kosong', () => {
    const p = bridge.parsePayloadV1(rawPayload({
      baseline: { gmv_baseline: '9000000.00', target_gmv: null },
      extra: { merchant_target: sampleMerchantTarget },
    }));
    expect(p.merchant.gmvBaseline).toBe('9000000.00');
    expect(p.merchant.targetGmv).toBe('50000000.00');
    expect(p.merchant.linkToko).toBe('https://shop.tiktok.com/kedai-uji');
  });

  it('builder MSDPS sekarang (field di dalam merchant, flag nyala) tetap terbaca seperti sebelumnya', () => {
    const p = bridge.parsePayloadV1(rawPayload({
      baseline: { gmv_baseline: '12500000.00', target_gmv: '50000000.00', link_toko: 'https://shop.tiktok.com/x', kategori: null },
    }));
    expect([p.merchant.gmvBaseline, p.merchant.targetGmv, p.merchant.linkToko, p.merchant.kategori])
      .toEqual(['12500000.00', '50000000.00', 'https://shop.tiktok.com/x', null]);
  });

  it('merchant_target rusak ditolak, bukan ditebak', () => {
    expect(() => bridge.parsePayloadV1(rawPayload({ extra: { merchant_target: 'x' } }))).toThrow(ValidationError);
    expect(() => bridge.parsePayloadV1(rawPayload({ extra: { merchant_target: [] } }))).toThrow(ValidationError);
    expect(() => bridge.parsePayloadV1(rawPayload({
      extra: { merchant_target: { ...sampleMerchantTarget, target_gmv: 'Rp 50.000.000' } },
    }))).toThrow(ValidationError);
  });
});

describeDb('bridge.accept — baseline dari MSDPS (membalik D7)', () => {
  it('Head menerima TANPA mengetik baseline; CLI- baru memakai nilai BD dari payload', async () => {
    await insEmployees();
    const msv = await seedMasterService('Paket Account Uji Baseline');
    await insServiceMap('Account', msv);
    const { ordCode } = await bridge.intake(
      sql,
      rawPayload({ baseline: { gmv_baseline: '25000000', target_gmv: '40000000', link_toko: 'https://shop.example/bd', kategori: 'Kuliner' } }),
      `ZBR-DEAL-${uniq()}:1`,
    );
    const result = await bridge.accept(sql, leadAccount(), ordCode, acceptInput());
    const cli = await sql<{ gmv_baseline: string; target_gmv: string; link_toko: string; kategori: string }[]>`
      select gmv_baseline::text, target_gmv::text, link_toko, kategori from clients where id = ${result.clientId}`;
    expect(cli[0]).toEqual({ gmv_baseline: '25000000.00', target_gmv: '40000000.00', link_toko: 'https://shop.example/bd', kategori: 'Kuliner' });
  });

  it('blok merchant_target (flag MSDPS nyala): klien MEAGO baru mendapat baseline BD, bukan 0', async () => {
    await insEmployees();
    const msv = await seedMasterService('Paket Account Uji Merchant Target');
    await insServiceMap('Account', msv);
    const { ordCode } = await bridge.intake(
      sql,
      rawPayload({
        extra: {
          merchant_target: { gmv_baseline: '12500000.00', target_gmv: '50000000.00', link_akun: 'https://shop.tiktok.com/kedai-uji', kategori: 'F&B' },
        },
      }),
      `ZBR-DEAL-${uniq()}:1`,
    );
    const shown = await bridge.getOrder(sql, ordCode);
    expect(shown.payload.merchant.gmvBaseline).toBe('12500000.00');
    const result = await bridge.accept(sql, leadAccount(), ordCode, acceptInput());
    const cli = await sql<{ gmv_baseline: string; target_gmv: string; link_toko: string; kategori: string }[]>`
      select gmv_baseline::text, target_gmv::text, link_toko, kategori from clients where id = ${result.clientId}`;
    expect(cli[0]).toEqual({ gmv_baseline: '12500000.00', target_gmv: '50000000.00', link_toko: 'https://shop.tiktok.com/kedai-uji', kategori: 'F&B' });
    const aud = await sql<{ after_json: { baseline_kosong?: string[] } }[]>`
      select after_json from audit_log where entity_type = 'client' and entity_id = ${result.clientId} and action = 'create'`;
    expect(aud[0].after_json.baseline_kosong).toEqual([]);
  });

  it('baseline kosong di MSDPS TIDAK memunculkan "data tidak lengkap" — order tetap diterima, kekosongan diaudit', async () => {
    await insEmployees();
    const msv = await seedMasterService('Paket Account Uji Baseline Kosong');
    await insServiceMap('Account', msv);
    const { ordCode } = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    const result = await bridge.accept(sql, leadAccount(), ordCode, acceptInput());
    expect(result.status).toBe('[Diterima]');
    const cli = await sql<{ gmv_baseline: string; kategori: string; link_toko: string }[]>`
      select gmv_baseline::text, kategori, link_toko from clients where id = ${result.clientId}`;
    expect(cli[0]).toEqual({ gmv_baseline: '0.00', kategori: 'Dining', link_toko: '' });
    const aud = await sql<{ after_json: { baseline_sumber?: string; baseline_kosong?: string[] } }[]>`
      select after_json from audit_log where entity_type = 'client' and entity_id = ${result.clientId} and action = 'create'`;
    expect(aud[0].after_json.baseline_sumber).toBe('msdps');
    expect(aud[0].after_json.baseline_kosong).toEqual(['gmv_baseline', 'target_gmv', 'link_toko', 'kategori']);
  });
});

describeDb('bridge.accept — success path', () => {
  it('creates a sumber=meago CLI- + one SVC- per line, stamps released_to_account_at, ZERO TRX/allocation', async () => {
    await insEmployees();
    const msvAccount = await seedMasterService('Paket Account Uji');
    await insServiceMap('Account', msvAccount);
    const externalId = `ZBR-SHOP-${uniq()}`;
    const { ordCode } = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);

    const result = await bridge.accept(sql, leadAccount(), ordCode, acceptInput());
    expect(result.status).toBe('[Diterima]');
    expect(result.clientId).not.toBeNull();
    const clientId = result.clientId as string;

    const cli = await sql<{ sumber: string; released_to_account_at: Date | null; transaction_id: string | null; payment_intent: string | null }[]>`
      select sumber, released_to_account_at, transaction_id, payment_intent from clients where id = ${clientId}`;
    expect(cli[0].sumber).toBe('meago');
    expect(cli[0].released_to_account_at).not.toBeNull();
    // No TRX leakage (§4.6 / A7): a MEAGO client never gets a shadow transaction.
    expect(cli[0].transaction_id).toBeNull();
    expect(cli[0].payment_intent).toBeNull();

    const svc = await sql<{ n: string }[]>`select count(*)::text as n from services where client_id = ${clientId} and sumber = 'meago'`;
    expect(svc[0].n).toBe('1');

    const ref = await sql<{ n: string }[]>`select count(*)::text as n from client_external_ref where client_id = ${clientId} and external_id = ${externalId}`;
    expect(ref[0].n).toBe('1');

    const billing = await sql<{ bentuk_kerjasama: string }[]>`select bentuk_kerjasama from client_external_billing where client_id = ${clientId}`;
    expect(billing[0].bentuk_kerjasama).toBe('Berbayar');

    // bridge.accept NEVER writes client_sales_allocations — sales.close() does
    // that, and copying the step would silently inflate Kinerja Sales.
    const alloc = await sql<{ n: string }[]>`select count(*)::text as n from client_sales_allocations where client_id = ${clientId}`;
    expect(alloc[0].n).toBe('0');
  });

  it('honours KOL-Non-Roster requiring alasan_non_roster, and Store Operation/Ads/Creative lines', async () => {
    await insEmployees();
    const svcAds = await seedMasterService('Paket Ads Uji');
    const svcKol = await seedMasterService('Paket KOL Non-Roster Uji');
    await insServiceMap('Ads', svcAds);
    await insServiceMap('KOL-Non-Roster', svcKol);
    const externalId = `ZBR-SHOP-${uniq()}`;
    const { ordCode } = await bridge.intake(
      sql,
      rawPayload({
        externalId,
        lines: [
          { jenis: 'Ads', qty: 1, catatan: null, alasan_non_roster: null, nilai_cross_charge: '250000.00' },
          { jenis: 'KOL-Non-Roster', qty: 2, catatan: null, alasan_non_roster: 'Creator lokal di luar roster MCN', nilai_cross_charge: null },
        ],
      }),
      `ZBR-DEAL-${uniq()}:1`,
    );
    const result = await bridge.accept(sql, director(), ordCode, acceptInput());
    const svc = await sql<{ n: string }[]>`select count(*)::text as n from services where client_id = ${result.clientId}`;
    expect(svc[0].n).toBe('2');
  });
});

describeDb('bridge — permissions (D10: lead Account or Director only)', () => {
  it('a plain Account AM and OD cannot accept or reject; lead Account and Director can', async () => {
    await insEmployees();
    const msvAccount = await seedMasterService('Paket Account Uji Perm');
    await insServiceMap('Account', msvAccount);

    const order1 = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    await expect(bridge.accept(sql, amStaff(), order1.ordCode, acceptInput())).rejects.toThrow(ForbiddenError);
    const order1b = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    await expect(bridge.accept(sql, od(), order1b.ordCode, acceptInput())).rejects.toThrow(ForbiddenError);

    const order2 = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    await expect(bridge.reject(sql, amStaff(), order2.ordCode, 'alasan')).rejects.toThrow(ForbiddenError);

    const order3 = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    const accepted = await bridge.accept(sql, leadAccount(), order3.ordCode, acceptInput());
    expect(accepted.status).toBe('[Diterima]');

    const order4 = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    const rejected = await bridge.reject(sql, director(), order4.ordCode, 'tidak relevan untuk uji');
    expect(rejected.status).toBe('[Ditolak]');
    expect(rejected.ditolakAlasan).toBe('tidak relevan untuk uji');
  });

  it('reject requires a non-empty reason', async () => {
    await insEmployees();
    const order = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    await expect(bridge.reject(sql, leadAccount(), order.ordCode, '')).rejects.toThrow(ValidationError);
  });

  it('accepting/rejecting an already-decided order is a conflict, not a silent no-op', async () => {
    await insEmployees();
    const order = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    await bridge.reject(sql, leadAccount(), order.ordCode, 'sudah diputuskan');
    await expect(bridge.reject(sql, director(), order.ordCode, 'lagi')).rejects.toThrow(ConflictError);
    await expect(bridge.accept(sql, director(), order.ordCode, acceptInput())).rejects.toThrow(ConflictError);
  });
});

describeDb('bridge.accept — order ulang dari merchant yang sudah terhubung (repeat order)', () => {
  /** Terima order pertama merchant baru → CLI- + client_external_ref terbentuk. */
  async function terimaOrderPertama(externalId: string): Promise<string> {
    await insEmployees();
    const msvAccount = await seedMasterService(`Paket Account Uji Ulang ${uniq()}`);
    await insServiceMap('Account', msvAccount);
    const first = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);
    const resA = await bridge.accept(sql, leadAccount(), first.ordCode, acceptInput());
    expect(resA.status).toBe('[Diterima]');
    return resA.clientId as string;
  }

  async function hitung(externalId: string, clientId: string): Promise<{ refs: number; ctr: number; svc: number; billing: number; clients: number }> {
    const n = async (q: Promise<{ n: string }[]>): Promise<number> => Number((await q)[0].n);
    return {
      refs: await n(sql<{ n: string }[]>`select count(*)::text as n from client_external_ref where external_id = ${externalId}`),
      ctr: await n(sql<{ n: string }[]>`select count(*)::text as n from contracts where client_id = ${clientId}`),
      svc: await n(sql<{ n: string }[]>`select count(*)::text as n from services where client_id = ${clientId} and sumber = 'meago'`),
      billing: await n(sql<{ n: string }[]>`select count(*)::text as n from client_external_billing where client_id = ${clientId}`),
      clients: await n(sql<{ n: string }[]>`select count(*)::text as n from clients where created_by like 'ZBR-%'`),
    };
  }

  it('dengan client_id yang SAMA dengan klien tertaut: menempel ke klien itu, tanpa client_external_ref ganda', async () => {
    const externalId = `ZBR-SHOP-${uniq()}`;
    const clientId = await terimaOrderPertama(externalId);

    const orderB = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);
    const resB = await bridge.accept(sql, leadAccount(), orderB.ordCode, acceptInput({ existingClientId: clientId }));
    expect(resB.status).toBe('[Diterima]');
    expect(resB.clientId).toBe(clientId);

    // Satu link, tetapi kontrak + layanan + atestasi order kedua tetap tercatat.
    expect(await hitung(externalId, clientId)).toEqual({ refs: 1, ctr: 2, svc: 2, billing: 2, clients: 1 });
  });

  it('TANPA client_id (dikosongkan): otomatis menempel ke klien yang sudah tertaut, bukan klien ganda / 500', async () => {
    const externalId = `ZBR-SHOP-${uniq()}`;
    const clientId = await terimaOrderPertama(externalId);

    const orderB = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);
    const resB = await bridge.accept(sql, leadAccount(), orderB.ordCode, acceptInput());
    expect(resB.status).toBe('[Diterima]');
    expect(resB.clientId).toBe(clientId);

    const orderC = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);
    const resC = await bridge.accept(sql, leadAccount(), orderC.ordCode, acceptInput({ existingClientId: '' }));
    expect(resC.clientId).toBe(clientId);

    expect(await hitung(externalId, clientId)).toEqual({ refs: 1, ctr: 3, svc: 3, billing: 3, clients: 1 });
  });

  it('dengan client_id BERBEDA dari klien tertaut: ConflictError berpesan BI, tidak menulis apa pun', async () => {
    const externalId = `ZBR-SHOP-${uniq()}`;
    const clientId = await terimaOrderPertama(externalId);
    const lain = `ZBR-CLI-${uniq()}`;
    await sql`
      insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
        total_sales, sales_pic_id, commission_payment_pic_id, created_by)
      values (${lain}, 'PIC', 'Toko Lain', 'Bandung', 'link', 'Dining', '0', '0', '0',
        'ZBR-LEAD', 'ZBR-LEAD', 'ZBR-TEST')`;

    const orderB = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);
    const err = await bridge.accept(sql, leadAccount(), orderB.ordCode, acceptInput({ existingClientId: lain })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as Error).message).toBe(bridge.msgMerchantSudahTerhubung(clientId));
    expect((err as Error).message).toContain(clientId);

    // Atomik: order B tetap [Masuk], klien lain tidak tersentuh, jumlah baris tidak berubah.
    const st = await sql<{ status: string; client_id: string | null }[]>`select status, client_id from external_orders where id = ${orderB.ordCode}`;
    expect(st[0]).toEqual({ status: '[Masuk]', client_id: null });
    expect(await hitung(externalId, clientId)).toEqual({ refs: 1, ctr: 1, svc: 1, billing: 1, clients: 2 });
    const kosong = await sql<{ n: string }[]>`select count(*)::text as n from contracts where client_id = ${lain}`;
    expect(kosong[0].n).toBe('0');
  });

  it('dua accept bersamaan untuk merchant BARU: satu klien, satu link, keduanya diterima (bukan 500)', async () => {
    await insEmployees();
    const msvAccount = await seedMasterService('Paket Account Uji Balapan');
    await insServiceMap('Account', msvAccount);
    const externalId = `ZBR-SHOP-${uniq()}`;
    const orderA = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);
    const orderB = await bridge.intake(sql, rawPayload({ externalId }), `ZBR-DEAL-${uniq()}:1`);

    const [resA, resB] = await Promise.all([
      bridge.accept(sql, leadAccount(), orderA.ordCode, acceptInput()),
      bridge.accept(sql, leadAccount(), orderB.ordCode, acceptInput()),
    ]);
    expect(resA.clientId).not.toBeNull();
    expect(resB.clientId).toBe(resA.clientId);
    expect(await hitung(externalId, resA.clientId as string)).toEqual({ refs: 1, ctr: 2, svc: 2, billing: 2, clients: 1 });
  });
});

describeDb('bridge — immutability (aturan rumah #3)', () => {
  it('external_orders.payload cannot be UPDATEd', async () => {
    await insEmployees();
    const { ordCode } = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    await expect(sql`update external_orders set payload = '{"x":1}'::jsonb where id = ${ordCode}`).rejects.toThrow(
      /payload immutable/,
    );
  });

  it('client_external_billing cannot be UPDATEd or DELETEd', async () => {
    await insEmployees();
    const msvAccount = await seedMasterService('Paket Account Uji Frozen');
    await insServiceMap('Account', msvAccount);
    const { ordCode } = await bridge.intake(sql, rawPayload(), `ZBR-DEAL-${uniq()}:1`);
    const result = await bridge.accept(sql, leadAccount(), ordCode, acceptInput());

    await expect(sql`update client_external_billing set nilai = '1' where client_id = ${result.clientId}`).rejects.toThrow(
      /append-only/,
    );
    await expect(sql`delete from client_external_billing where client_id = ${result.clientId}`).rejects.toThrow(/append-only/);
  });
});

// ---------------------------------------------------------------------------
// MSDPS 0377 (2026-11-04) — order otomatis sejak DP; ringkasan pembayaran
// ditempel di lines[].catatan. Kontrak v1 tidak berubah. String uji di bawah
// SAMA PERSIS dengan keluaran `paymentSummaryText` MSDPS
// (`lib/bridge/payload.ts`, diuji `scripts/qc_bridge_payload.mjs`).
// ---------------------------------------------------------------------------

const NOTE_DP = '[Pembayaran klien saat diteruskan: DP 30% — Rp 4.500.000 dari Rp 15.000.000]';
const NOTE_DP_DESIMAL = '[Pembayaran klien saat diteruskan: DP 33,3% — Rp 1 dari Rp 3]';
const NOTE_LUNAS = '[Pembayaran klien: LUNAS 100% — Rp 15.000.000]';

describe('bridge.parseRingkasanPembayaran — teks MSDPS 0377 (murni, tanpa DB)', () => {
  it('membaca DP dengan nominal dibayar dan total', () => {
    expect(bridge.parseRingkasanPembayaran(`paket 3 bulan ${NOTE_DP}`)).toEqual({
      status: 'DP', persen: '30', dibayar: '4500000', total: '15000000', teks: NOTE_DP,
    });
  });

  it('membaca persen desimal berkoma apa adanya', () => {
    expect(bridge.parseRingkasanPembayaran(NOTE_DP_DESIMAL)).toEqual({
      status: 'DP', persen: '33,3', dibayar: '1', total: '3', teks: NOTE_DP_DESIMAL,
    });
  });

  it('membaca LUNAS (satu nominal = total = dibayar)', () => {
    expect(bridge.parseRingkasanPembayaran(NOTE_LUNAS)).toEqual({
      status: 'LUNAS', persen: '100', dibayar: '15000000', total: '15000000', teks: NOTE_LUNAS,
    });
  });

  it('toleran: catatan lama / null / bukan string / pola rusak → null, tidak pernah melempar', () => {
    expect(bridge.parseRingkasanPembayaran('Strategi + brief bulanan, paket 6 bulan')).toBeNull();
    expect(bridge.parseRingkasanPembayaran(null)).toBeNull();
    expect(bridge.parseRingkasanPembayaran(undefined)).toBeNull();
    expect(bridge.parseRingkasanPembayaran(42)).toBeNull();
    expect(bridge.parseRingkasanPembayaran('[Pembayaran klien: CICIL 10% — Rp x]')).toBeNull();
    expect(bridge.parseRingkasanPembayaran('[Pembayaran klien saat diteruskan: DP 30% — Rp 4.500.000 dari Rp 15.000.000')).toBeNull();
  });

  it('ringkasanPembayaranOrder: ambil yang pertama dari baris mana pun; payload rusak → null', () => {
    expect(bridge.ringkasanPembayaranOrder({ lines: [{ catatan: null }, { catatan: `x ${NOTE_DP}` }] })?.status).toBe('DP');
    expect(bridge.ringkasanPembayaranOrder({ lines: [{ catatan: 'tanpa info' }] })).toBeNull();
    expect(bridge.ringkasanPembayaranOrder({ lines: 'bukan array' })).toBeNull();
    expect(bridge.ringkasanPembayaranOrder(null)).toBeNull();
    expect(bridge.ringkasanPembayaranOrder({ lines: [null, 3, { catatan: NOTE_LUNAS }] })?.status).toBe('LUNAS');
  });

  it('parsePayloadV1 menerima catatan panjang (500 karakter + ringkasan) berisi — % [ ] , apa adanya', () => {
    const asli = 'a, b — c % [d] '.repeat(34).slice(0, 500);
    const payload = rawPayload({
      lines: [{ jenis: 'Account', qty: 1, catatan: `${asli} ${NOTE_DP}`, alasan_non_roster: null, nilai_cross_charge: null }],
    });
    const parsed = bridge.parsePayloadV1(payload);
    expect(parsed.lines[0].catatan).toBe(`${asli} ${NOTE_DP}`.trim());
    expect(parsed.lines[0].catatan!.length).toBeGreaterThan(570);
  });
});

describeDb('bridge — order DP/LUNAS sejak MSDPS 0377 masuk [Masuk] dan bisa diterima', () => {
  it('order DP: intake [Masuk], payload tersimpan persis, ringkasan muncul di list & detail; order lama tanpa badge', async () => {
    await insEmployees();
    const dp = rawPayload({
      lines: [
        { jenis: 'Account', qty: 1, catatan: `paket 3 bulan ${NOTE_DP}`, alasan_non_roster: null, nilai_cross_charge: null },
        { jenis: 'Ads', qty: 1, catatan: NOTE_DP, alasan_non_roster: null, nilai_cross_charge: '300000.00' },
      ],
    });
    const lama = rawPayload();
    const a = await bridge.intake(sql, dp, `${dp.deal_code as string}:1`);
    const b = await bridge.intake(sql, lama, `${lama.deal_code as string}:1`);
    expect(a.status).toBe('[Masuk]');

    const stored = await sql<{ same: boolean }[]>`
      select payload = ${dp as unknown as never}::jsonb as same from external_orders where id = ${a.ordCode}`;
    expect(stored[0].same).toBe(true);

    const detail = await bridge.getOrder(sql, a.ordCode);
    expect(detail.pembayaran).toEqual({ status: 'DP', persen: '30', dibayar: '4500000', total: '15000000', teks: NOTE_DP });
    expect(detail.payload.attestation.nilai).toBe('15000000.00'); // tetap total kontrak

    const list = await bridge.listOrders(sql, '[Masuk]');
    expect(list.find((o) => o.id === a.ordCode)?.pembayaran?.status).toBe('DP');
    expect(list.find((o) => o.id === b.ordCode)?.pembayaran).toBeNull();
  });

  it('order LUNAS dengan baris Live Stream diterima begitu Live Stream dipetakan (data, bukan skema)', async () => {
    await insEmployees();
    const msvLive = await seedMasterService('Paket Live Stream Uji');
    await insServiceMap('Live Stream', msvLive);
    const p = rawPayload({
      lines: [{ jenis: 'Live Stream', qty: 1, catatan: NOTE_LUNAS, alasan_non_roster: null, nilai_cross_charge: null }],
    });
    const { ordCode } = await bridge.intake(sql, p, `${p.deal_code as string}:1`);
    const result = await bridge.accept(sql, leadAccount(), ordCode, acceptInput());
    expect(result.status).toBe('[Diterima]');
    expect(result.pembayaran?.status).toBe('LUNAS');
    const svc = await sql<{ master_service_id: string }[]>`select master_service_id from services where client_id = ${result.clientId}`;
    expect(svc.map((r) => r.master_service_id)).toEqual([msvLive]);
  });
});

// ---------------------------------------------------------------------------
// BRIDGE-DP (opsi b, keputusan pemilik 2026-11-04) — accept menyimpan snapshot
// pembayaran; Finance mem-follow-up klien yang diterima saat baru DP.
// ---------------------------------------------------------------------------

describe('bridge.snapshotPembayaran (murni, tanpa DB)', () => {
  it('DP berkoma → numeric bertitik; LUNAS → 100; tanpa info → null; persen mustahil → null tanpa menggagalkan accept', () => {
    expect(bridge.snapshotPembayaran(bridge.parseRingkasanPembayaran(NOTE_DP_DESIMAL))).toEqual({ persen: '33.3', nominal: '1' });
    expect(bridge.snapshotPembayaran(bridge.parseRingkasanPembayaran(NOTE_DP))).toEqual({ persen: '30', nominal: '4500000' });
    expect(bridge.snapshotPembayaran(bridge.parseRingkasanPembayaran(NOTE_LUNAS))).toEqual({ persen: '100', nominal: '15000000' });
    expect(bridge.snapshotPembayaran(null)).toEqual({ persen: null, nominal: null });
    expect(
      bridge.snapshotPembayaran({ status: 'DP', persen: '130', dibayar: '1', total: '1', teks: 'x' }),
    ).toEqual({ persen: null, nominal: '1' });
  });
});

describeDb('bridge.accept — BRIDGE-DP snapshot + daftar follow-up Finance', () => {
  it('DP → persen/nominal tersimpan & muncul di listBelumLunas; LUNAS → 100 & tidak muncul; order lama → null & tidak muncul', async () => {
    await insEmployees();
    const msv = await seedMasterService('Paket Account Uji DP');
    await insServiceMap('Account', msv);
    const line = (catatan: string | null) => [{ jenis: 'Account', qty: 1, catatan, alasan_non_roster: null, nilai_cross_charge: null }];

    const dp = rawPayload({ lines: line(`paket 3 bulan ${NOTE_DP}`) });
    const lunas = rawPayload({ lines: line(NOTE_LUNAS) });
    const lama = rawPayload({ lines: line('catatan lama') });
    const terima = async (p: Record<string, unknown>) => {
      const { ordCode } = await bridge.intake(sql, p, `${p.deal_code as string}:1`);
      return (await bridge.accept(sql, leadAccount(), ordCode, acceptInput())).clientId as string;
    };
    const cliDp = await terima(dp);
    const cliLunas = await terima(lunas);
    const cliLama = await terima(lama);

    const billing = await sql<{ client_id: string; persen: string | null; nominal: string | null }[]>`
      select client_id, persen_terbayar_saat_diteruskan::text as persen, nominal_terbayar_saat_diteruskan::text as nominal
        from client_external_billing where client_id in (${cliDp}, ${cliLunas}, ${cliLama})`;
    const by = Object.fromEntries(billing.map((b) => [b.client_id, b]));
    expect(by[cliDp]).toMatchObject({ persen: '30.0', nominal: '4500000.00' });
    expect(by[cliLunas]).toMatchObject({ persen: '100.0', nominal: '15000000.00' });
    expect(by[cliLama]).toMatchObject({ persen: null, nominal: null });

    const daftar = (await bridge.listBelumLunas(sql)).filter((k) => [cliDp, cliLunas, cliLama].includes(k.clientId));
    expect(daftar).toHaveLength(1);
    expect(daftar[0]).toMatchObject({
      clientId: cliDp,
      externalDealCode: dp.deal_code,
      nilai: '15000000.00',
      persenTerbayar: '30.0',
      nominalTerbayar: '4500000.00',
    });
  });

  it('snapshot ikut imutabel: kolom BRIDGE-DP tidak bisa di-UPDATE (follow-up tidak menulis ulang atestasi)', async () => {
    await insEmployees();
    const msv = await seedMasterService('Paket Account Uji DP imutabel');
    await insServiceMap('Account', msv);
    const p = rawPayload({ lines: [{ jenis: 'Account', qty: 1, catatan: NOTE_DP, alasan_non_roster: null, nilai_cross_charge: null }] });
    const { ordCode } = await bridge.intake(sql, p, `${p.deal_code as string}:1`);
    const r = await bridge.accept(sql, leadAccount(), ordCode, acceptInput());
    await expect(
      sql`update client_external_billing set persen_terbayar_saat_diteruskan = 100 where client_id = ${r.clientId}`,
    ).rejects.toThrow(/append-only/);
  });
});

// ---------------------------------------------------------------------------
// BRIDGE-LIVESTREAM (keputusan pemilik 2026-11-05) — Live Stream di CDPS hanya
// daftar kerja di Google Drive; rincian order MSDPS tampil di halaman klien.
// ---------------------------------------------------------------------------

describe('bridge.normalizeLinkDrive (murni, tanpa DB)', () => {
  it('menerima drive/docs.google.com, mengosongkan string kosong, menolak tautan lain', () => {
    expect(bridge.normalizeLinkDrive('  https://drive.google.com/drive/folders/abc  ')).toBe('https://drive.google.com/drive/folders/abc');
    expect(bridge.normalizeLinkDrive('https://docs.google.com/spreadsheets/d/xyz/edit')).toBe('https://docs.google.com/spreadsheets/d/xyz/edit');
    expect(bridge.normalizeLinkDrive('')).toBeNull();
    expect(bridge.normalizeLinkDrive(null)).toBeNull();
    expect(bridge.normalizeLinkDrive(undefined)).toBeNull();
    for (const buruk of ['http://drive.google.com/x', 'https://evil.com/drive.google.com/', 'https://drive.google.com/', 'drive.google.com/x', 42]) {
      expect(() => bridge.normalizeLinkDrive(buruk)).toThrow(bridge.MSG_LINK_DRIVE_INVALID);
    }
  });
});

describeDb('bridge — Live Stream sebagai daftar kerja di Google Drive', () => {
  const LINK = 'https://drive.google.com/drive/folders/zbr-live';

  async function terimaLiveStream(link: string | null) {
    await insEmployees();
    const msvLive = await seedMasterService('Paket Live Stream Uji Drive');
    const msvAcc = await seedMasterService('Paket Account Uji Drive');
    await insServiceMap('Live Stream', msvLive);
    await insServiceMap('Account', msvAcc);
    const p = rawPayload({
      lines: [
        { jenis: 'Live Stream', qty: 8, catatan: `2 sesi/minggu malam ${NOTE_DP}`, alasan_non_roster: null, nilai_cross_charge: null },
        { jenis: 'Account', qty: 1, catatan: 'brief bulanan', alasan_non_roster: null, nilai_cross_charge: null },
      ],
    });
    const { ordCode } = await bridge.intake(sql, p, `${p.deal_code as string}:1`);
    const r = await bridge.accept(sql, leadAccount(), ordCode, acceptInput({ linkDriveLiveStream: link }));
    return { clientId: r.clientId as string, msvLive, ordCode, dealCode: p.deal_code as string };
  }

  it('accept menaruh link HANYA di layanan Live Stream; tanpa brief/sesi otomatis; rincian klien memuat catatan', async () => {
    const { clientId, msvLive, ordCode, dealCode } = await terimaLiveStream(LINK);
    const svc = await sql<{ master_service_id: string; link_drive: string | null }[]>`
      select master_service_id, link_drive from services where client_id = ${clientId} order by id`;
    expect(svc.find((v) => v.master_service_id === msvLive)?.link_drive).toBe(LINK);
    expect(svc.filter((v) => v.master_service_id !== msvLive).every((v) => v.link_drive === null)).toBe(true);

    const briefs = await sql<{ n: string }[]>`
      select count(*)::text as n from briefs b join services s on s.id = b.service_id where s.client_id = ${clientId}`;
    expect(briefs[0].n).toBe('0');

    const rincian = await bridge.rincianOrderKlien(sql, clientId);
    expect(rincian.orders).toHaveLength(1);
    expect(rincian.orders[0]).toMatchObject({ orderId: ordCode, dealCode });
    expect(rincian.orders[0].pembayaran?.status).toBe('DP');
    expect(rincian.orders[0].lines.map((l) => l.jenis)).toEqual(['Live Stream', 'Account']);
    expect(rincian.orders[0].lines[0].catatan).toContain('2 sesi/minggu malam');
    expect(rincian.services).toHaveLength(2);
  });

  it('accept menolak link yang bukan Google Drive dengan pesan BI, tanpa menulis apa pun', async () => {
    await insEmployees();
    const msvLive = await seedMasterService('Paket Live Stream Uji Drive buruk');
    await insServiceMap('Live Stream', msvLive);
    const p = rawPayload({ lines: [{ jenis: 'Live Stream', qty: 1, catatan: null, alasan_non_roster: null, nilai_cross_charge: null }] });
    const { ordCode } = await bridge.intake(sql, p, `${p.deal_code as string}:1`);
    await expect(
      bridge.accept(sql, leadAccount(), ordCode, acceptInput({ linkDriveLiveStream: 'https://contoh.com/x' })),
    ).rejects.toThrow(bridge.MSG_LINK_DRIVE_INVALID);
    expect((await bridge.getOrder(sql, ordCode)).status).toBe('[Masuk]');
  });

  it('setLinkDrive: lead Account & Director boleh, AM yang bukan AM klien & OD tidak; beraudit; kosongkan dengan null', async () => {
    const { clientId, msvLive } = await terimaLiveStream(null);
    const [{ id: svcId }] = await sql<{ id: string }[]>`
      select id from services where client_id = ${clientId} and master_service_id = ${msvLive}`;

    await expect(bridge.setLinkDrive(sql, amStaff(), svcId, LINK)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(bridge.setLinkDrive(sql, od(), svcId, LINK)).rejects.toBeInstanceOf(ForbiddenError);

    expect((await bridge.setLinkDrive(sql, leadAccount(), svcId, LINK)).linkDrive).toBe(LINK);
    const audit = await sql<{ before_json: unknown; after_json: unknown }[]>`
      select before_json, after_json from audit_log
       where entity_type = 'service' and entity_id = ${svcId} and action = 'bridge_link_drive'`;
    expect(audit).toHaveLength(1);
    expect(audit[0].after_json).toEqual({ link_drive: LINK });

    // AM yang ditugasi ke klien ini boleh.
    await sql`update clients set assigned_am_id = 'ZBR-AM' where id = ${clientId}`;
    const LINK2 = 'https://docs.google.com/spreadsheets/d/zbr/edit';
    expect((await bridge.setLinkDrive(sql, amStaff(), svcId, LINK2)).linkDrive).toBe(LINK2);
    expect((await bridge.setLinkDrive(sql, director(), svcId, null)).linkDrive).toBeNull();

    await expect(bridge.setLinkDrive(sql, leadAccount(), 'SVC-TIDAK-ADA', LINK)).rejects.toBeInstanceOf(NotFoundError);
    await expect(bridge.setLinkDrive(sql, leadAccount(), svcId, 'https://contoh.com')).rejects.toThrow(bridge.MSG_LINK_DRIVE_INVALID);
  });

  it('DB menolak link_drive pada layanan non-MEAGO (CHECK ck_services_link_drive)', async () => {
    const { clientId } = await terimaLiveStream(null);
    const [{ id }] = await sql<{ id: string }[]>`select id from services where client_id = ${clientId} limit 1`;
    await sql`update services set sumber = 'sales' where id = ${id}`;
    await expect(sql`update services set link_drive = ${LINK} where id = ${id}`).rejects.toThrow(/ck_services_link_drive/);
    await expect(bridge.setLinkDrive(sql, leadAccount(), id, LINK)).rejects.toThrow(bridge.MSG_SERVICE_BUKAN_BRIDGE);
  });
});
