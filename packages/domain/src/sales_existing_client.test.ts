/**
 * Tests for Registrasi Toko Baru Klien Existing (ACC pemilik 2026-12-26, spek & mockup OD).
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { leads } from './index';
import {
  canCreateExistingClientStore,
  canReadExistingClientLeads,
  close,
  DECISION_APPROVE,
  decideNegotiation,
  ForbiddenError,
  getExistingClientLead,
  listExistingClientLeads,
  markContacted,
  PAYMENT_SCHEME_LUNAS,
  startExistingClientStore,
  STATUS_CLOSED_SUCCESS,
  STATUS_NEG_AUTO_APPROVE,
  STATUS_NEG_PENDING,
  submitNegotiation,
  submitQualifiedForm,
  ValidationError,
  type Actor,
} from './sales';

function actor(employeeId: string, opts: Parameters<typeof permission.makeRole>[0]): Actor {
  return { employeeId, role: permission.makeRole(opts) };
}

const salesA = () => actor('ZZ-EX-SLSA', { division: 'Sales', level: permission.LevelStaff });
const salesB = () => actor('ZZ-EX-SLSB', { division: 'Sales', level: permission.LevelStaff });
const salesLead = () => actor('ZZ-EX-SLSL', { division: 'Sales', level: permission.LevelLead });
const salesSpv = () => actor('ZZ-EX-SLSS', { division: 'Sales', level: permission.LevelSpv });
const director = () => actor('ZZ-EX-DIR', { division: 'Management', level: permission.LevelStaff, director: true });
const odOnly = () => actor('ZZ-EX-OD', { division: 'Management', level: permission.LevelStaff, od: true });
const accountStaff = () => actor('ZZ-EX-ACC', { division: 'Account', level: permission.LevelStaff });
const marketingStaff = () => actor('ZZ-EX-MKT', { division: 'Marketing', level: permission.LevelStaff });
const financeStaff = () => actor('ZZ-EX-FIN', { division: 'Finance', level: permission.LevelStaff });

describe('Registrasi Toko Baru Klien Existing — permission gates (pure unit)', () => {
  it('canReadExistingClientLeads allows all Sales levels, Director, and OD; denies other divisions', () => {
    expect(canReadExistingClientLeads(salesA())).toBe(true);
    expect(canReadExistingClientLeads(salesLead())).toBe(true);
    expect(canReadExistingClientLeads(salesSpv())).toBe(true);
    expect(canReadExistingClientLeads(director())).toBe(true);
    expect(canReadExistingClientLeads(odOnly())).toBe(true);
    expect(canReadExistingClientLeads(accountStaff())).toBe(false);
    expect(canReadExistingClientLeads(marketingStaff())).toBe(false);
    expect(canReadExistingClientLeads(financeStaff())).toBe(false);
  });

  it('canCreateExistingClientStore allows all Sales levels and Director; denies OD and other divisions', () => {
    expect(canCreateExistingClientStore(salesA())).toBe(true);
    expect(canCreateExistingClientStore(salesLead())).toBe(true);
    expect(canCreateExistingClientStore(salesSpv())).toBe(true);
    expect(canCreateExistingClientStore(director())).toBe(true);
    expect(canCreateExistingClientStore(odOnly())).toBe(false);
    expect(canCreateExistingClientStore(accountStaff())).toBe(false);
    expect(canCreateExistingClientStore(marketingStaff())).toBe(false);
    expect(canCreateExistingClientStore(financeStaff())).toBe(false);
  });
});

const DATABASE_URL = process.env.DATABASE_URL;

describe.skipIf(!DATABASE_URL)('Registrasi Toko Baru Klien Existing — DB integration', () => {
  const sql: Sql = createClient(DATABASE_URL!);
  const createdLeadIds: string[] = [];
  let seq = 0;

  function uniquePhone(): string {
    seq += 1;
    const tail = String((Date.now() % 1_000_000) + seq).padStart(7, '0');
    return `0899${tail}`;
  }

  async function seedEmployeesAndService(): Promise<string> {
    const emps = [
      ['ZZ-EX-SLSA', 'Sales A Test', 'Sales'],
      ['ZZ-EX-SLSB', 'Sales B Test', 'Sales'],
      ['ZZ-EX-SLSS', 'SPV Sales Test', 'Sales'],
      ['ZZ-EX-DIR', 'Director Test', 'Management'],
      ['ZZ-EX-OD', 'OD Test', 'Management'],
    ];
    for (const [id, nama, div] of emps) {
      await sql`
        insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${id}, ${nama}, ${`${id.toLowerCase()}@test.local`}, ${div}, 'Staff', true, 'ZZ-TEST')
        on conflict (employee_id) do nothing`;
    }
    const svcId = 'ZZ-EX-MSVC-1';
    await sql`
      insert into master_services (id, name, created_by)
      values (${svcId}, 'Jasa Uji Multi Toko', 'ZZ-TEST')
      on conflict (id) do nothing`;
    await sql`
      insert into master_service_versions
        (service_id, version_no, standard_price, commission_rule, pricing_mode,
         effective_from, requires_strategy_plan, plan_tier, created_by)
      values
        (${svcId}, 1, 2000000.00, '5% dari harga standar', 'flat',
         '2025-01-01', false, 'tanpa_plan', 'ZZ-TEST')
      on conflict (service_id, version_no) do nothing`;
    return svcId;
  }

  afterEach(async () => {
    if (createdLeadIds.length === 0) return;
    const lids = createdLeadIds.splice(0, createdLeadIds.length);
    const cliRows = await sql<{ id: string }[]>`select id from clients where lead_id = any(${lids})`;
    const cids = cliRows.map((r) => r.id);
    const attRows = await sql<{ id: string }[]>`select id from prospect_attempts where lead_id = any(${lids})`;
    const aids = attRows.map((r) => r.id);
    if (cids.length > 0) {
      const trxRows = await sql<{ id: string }[]>`select id from transactions where client_id = any(${cids})`;
      const tids = trxRows.map((r) => r.id);
      if (tids.length > 0) {
        await sql`delete from installments where transaction_id = any(${tids})`;
      }
      await sql`update clients set transaction_id = null where id = any(${cids})`;
      await sql`update contracts set transaction_id = null where client_id = any(${cids})`;
      await sql`delete from services where client_id = any(${cids})`;
      await sql`delete from contracts where client_id = any(${cids})`;
      await sql`delete from transactions where client_id = any(${cids})`;
      await sql`delete from client_sales_allocations where client_id = any(${cids})`;
      await sql`delete from client_platforms where client_id = any(${cids})`;
      await sql`delete from clients where id = any(${cids})`;
    }
    if (aids.length > 0) {
      const propRows = await sql<{ id: string }[]>`select id from negotiation_proposals where attempt_id = any(${aids})`;
      const pids = propRows.map((r) => r.id);
      if (pids.length > 0) {
        await sql`delete from negotiation_proposal_lines where proposal_id = any(${pids})`;
        await sql`delete from negotiation_proposals where id = any(${pids})`;
      }
      await sql`delete from qualified_form_services where attempt_id = any(${aids})`;
      await sql`delete from qualified_forms where attempt_id = any(${aids})`;
      await sql`delete from prospect_attempts where id = any(${aids})`;
    }
    await sql`delete from leads where id = any(${lids})`;
  });

  afterAll(async () => {
    await sql.end();
  });

  async function closeInitialStore(phone: string, serviceId: string): Promise<{
    leadId: string;
    attemptId: string;
    clientId: string;
    transactionId: string;
  }> {
    const reg = await leads.register(sql, salesA(), {
      leadName: 'Klien X Multi Toko',
      phoneNumber: phone,
      source: 'Scouting',
    });
    createdLeadIds.push(reg.lead.id);

    await markContacted(sql, salesA(), reg.attempt.id);
    await submitQualifiedForm(sql, salesA(), reg.attempt.id, {
      namaPic: 'Budi PIC A',
      toko: 'Toko A',
      kota: 'Jakarta',
      linkToko: 'https://shopee.co.id/toko-a',
      kategori: 'Fashion',
      platform: 'Shopee',
      gmvBaseline: '50000000',
      targetGmv: '100000000',
      services: [{ masterServiceId: serviceId, quantity: 1 }],
    });
    await submitNegotiation(sql, salesA(), reg.attempt.id, [], true);
    const closed = await close(sql, salesA(), reg.attempt.id, {
      parties: {
        primarySalespersonId: salesA().employeeId,
        allocations: [{ salespersonId: salesA().employeeId, basisPoints: 10000 }],
      },
      paymentScheme: PAYMENT_SCHEME_LUNAS,
      contractAttachment: 'https://drive.google.com/file/d/spk-toko-a',
      catatanClosing: 'Closing Toko A',
    });
    return {
      leadId: reg.lead.id,
      attemptId: reg.attempt.id,
      clientId: closed.clientId,
      transactionId: closed.transactionId,
    };
  }

  it('end-to-end: cross-PIC list, 2-stage closing Toko B by Sales B, Toko A intact, and duplicate phone blocked on normal register', async () => {
    const serviceId = await seedEmployeesAndService();
    const phone = uniquePhone();

    const activeLead = await leads.register(sql, salesA(), {
      leadName: 'Lead Belum Closing',
      phoneNumber: uniquePhone(),
      source: 'Scouting',
    });
    createdLeadIds.push(activeLead.lead.id);

    // 1) Sales A closes Toko A
    const tokoA = await closeInitialStore(phone, serviceId);

    // Bug fix check: lead.record_status is now [Closed-Success]
    const leadRow = await sql<{ record_status: string; winning_attempt_id: string | null }[]>`
      select record_status, winning_attempt_id from leads where id = ${tokoA.leadId}`;
    expect(leadRow[0].record_status).toBe('[Closed-Success]');
    expect(leadRow[0].winning_attempt_id).toBe(tokoA.attemptId);

    // Bug fix check: normal leads.register with same phone is IMMEDIATELY blocked
    await expect(
      leads.register(sql, salesB(), {
        leadName: 'Klien X Lagi',
        phoneNumber: phone,
        source: 'Scouting',
      }),
    ).rejects.toThrow(leads.MSG_ALREADY_CLIENT);

    // 2) Sales B lists existing client leads (cross-Sales PIC)
    const listRes = await listExistingClientLeads(sql, salesB(), { q: 'Toko A' });
    const found = listRes.rows.find((r) => r.id === tokoA.leadId);
    expect(found).toBeDefined();
    expect(found!.stores).toHaveLength(1);
    expect(found!.stores[0].toko).toBe('Toko A');
    expect(found!.stores[0].salesPicId).toBe(salesA().employeeId);
    expect(listRes.rows.find((r) => r.id === activeLead.lead.id)).toBeUndefined();
    await expect(getExistingClientLead(sql, salesB(), activeLead.lead.id)).rejects.toThrow(ValidationError);

    // 3) Sales B executes Tahap 1 (No Negotiation Required) for Toko B
    const stage1 = await startExistingClientStore(sql, salesB(), tokoA.leadId, {
      namaPic: 'Budi PIC B',
      toko: 'Toko B',
      kota: 'Bandung',
      linkToko: 'https://shopee.co.id/toko-b',
      kategori: 'Beauty',
      platform: 'Shopee',
      gmvBaseline: '30000000',
      informasiPendukung: 'Ekspansi lini baru',
      services: [{ masterServiceId: serviceId, quantity: 1 }],
      noNegotiation: true,
    });
    expect(stage1.status).toBe(STATUS_NEG_AUTO_APPROVE);
    expect(stage1.leadId).toBe(tokoA.leadId);

    // 4) Sales B executes Tahap 2 Closing Form for Toko B
    const tokoB = await close(sql, salesB(), stage1.attemptId, {
      parties: {
        primarySalespersonId: salesB().employeeId,
        allocations: [{ salespersonId: salesB().employeeId, basisPoints: 10000 }],
      },
      paymentScheme: PAYMENT_SCHEME_LUNAS,
      targetGmv: '80000000',
      contractAttachment: 'https://drive.google.com/file/d/spk-toko-b',
      catatanClosing: 'Closing Toko B oleh Sales B',
    });

    expect(tokoB.clientId).not.toBe(tokoA.clientId);
    expect(tokoB.transactionId).not.toBe(tokoA.transactionId);

    const clientsUnderLead = await sql<{ id: string; toko: string; sales_pic_id: string; target_gmv: string }[]>`
      select id, toko, sales_pic_id, target_gmv from clients
       where lead_id = ${tokoA.leadId} order by created_at asc, id asc`;
    expect(clientsUnderLead).toHaveLength(2);
    expect(clientsUnderLead[0]).toMatchObject({ id: tokoA.clientId, toko: 'Toko A', sales_pic_id: salesA().employeeId });
    expect(clientsUnderLead[1]).toMatchObject({ id: tokoB.clientId, toko: 'Toko B', sales_pic_id: salesB().employeeId });
    expect(Number(clientsUnderLead[1].target_gmv)).toBe(80000000);

    const svcsA = await sql<{ id: string }[]>`select id from services where client_id = ${tokoA.clientId}`;
    const svcsB = await sql<{ id: string }[]>`select id from services where client_id = ${tokoB.clientId}`;
    expect(svcsA.length).toBeGreaterThan(0);
    expect(svcsB.length).toBeGreaterThan(0);
    expect(svcsB[0].id).not.toBe(svcsA[0].id);

    const leadAfter = await sql<{ winning_attempt_id: string }[]>`
      select winning_attempt_id from leads where id = ${tokoA.leadId}`;
    expect(leadAfter[0].winning_attempt_id).toBe(tokoA.attemptId);

    const listAfter = await listExistingClientLeads(sql, salesA(), { q: phone });
    const rowAfter = listAfter.rows.find((r) => r.id === tokoA.leadId)!;
    expect(rowAfter.stores.map((s) => s.toko)).toEqual(['Toko A', 'Toko B']);
    expect(rowAfter.stores.map((s) => s.salesPicId)).toEqual([salesA().employeeId, salesB().employeeId]);
  });

  it('Negotiation Required flow: Pending Approval -> SPV Approve -> Closing Toko C', async () => {
    const serviceId = await seedEmployeesAndService();
    const phone = uniquePhone();
    const tokoA = await closeInitialStore(phone, serviceId);

    const stage1 = await startExistingClientStore(sql, salesB(), tokoA.leadId, {
      namaPic: 'Budi PIC C',
      toko: 'Toko C',
      kota: 'Surabaya',
      linkToko: 'https://shopee.co.id/toko-c',
      kategori: 'Home',
      platform: 'Shopee',
      gmvBaseline: '20000000',
      services: [{ masterServiceId: serviceId, quantity: 1 }],
      noNegotiation: false,
      proposalLines: [{
        masterServiceId: serviceId,
        proposedPrice: '1500000',
        commissionRule: '0%',
        quantity: 1,
        platform: 'Shopee',
      }],
      alasanNego: 'Diskon loyalitas klien existing',
    });
    expect(stage1.status).toBe(STATUS_NEG_PENDING);

    const detail = await getExistingClientLead(sql, salesB(), tokoA.leadId);
    expect(detail.openStoreAttempts.some((a) => a.id === stage1.attemptId && a.status === STATUS_NEG_PENDING)).toBe(true);

    const dec = await decideNegotiation(sql, salesSpv(), stage1.attemptId, DECISION_APPROVE, 'Disetujui');
    expect(dec.ok).toBe(true);

    const tokoC = await close(sql, salesB(), stage1.attemptId, {
      parties: {
        primarySalespersonId: salesB().employeeId,
        allocations: [{ salespersonId: salesB().employeeId, basisPoints: 10000 }],
      },
      paymentScheme: PAYMENT_SCHEME_LUNAS,
      contractAttachment: 'https://drive.google.com/file/d/spk-toko-c',
      catatanClosing: 'Closing Toko C setelah ACC negosiasi',
    });
    expect(tokoC.clientId).not.toBe(tokoA.clientId);

    const attStatus = await sql<{ status: string }[]>`
      select status from prospect_attempts where id = ${stage1.attemptId}`;
    expect(attStatus[0].status).toBe(STATUS_CLOSED_SUCCESS);
  });

  it('role access enforcement: non-Sales denied; OD read-only', async () => {
    await expect(listExistingClientLeads(sql, accountStaff())).rejects.toThrow(ForbiddenError);
    await expect(listExistingClientLeads(sql, marketingStaff())).rejects.toThrow(ForbiddenError);
    await expect(listExistingClientLeads(sql, financeStaff())).rejects.toThrow(ForbiddenError);
    const odList = await listExistingClientLeads(sql, odOnly());
    expect(Array.isArray(odList.rows)).toBe(true);
    await expect(
      startExistingClientStore(sql, odOnly(), 'LEAD-ANY', {
        namaPic: 'X', toko: 'Y', kota: 'Z', linkToko: 'https://x.com',
        kategori: 'F', platform: 'Shopee', gmvBaseline: '0',
        services: [{ masterServiceId: 'SVC-1', quantity: 1 }],
        noNegotiation: true,
      }),
    ).rejects.toThrow(ForbiddenError);
  });
});
