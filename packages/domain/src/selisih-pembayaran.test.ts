/**
 * Selisih pembayaran — "Apakah transaksi ini perlu ditagihkan kembali?"
 * (permintaan Syifa, Finance, email 1 Des 2026;
 *  docs/decisions/2026-12-02-selisih-pembayaran-tidak-ditagih.md).
 *
 * Integration (skipped unless DATABASE_URL is set). Ids are namespaced `ZZ-`
 * and cleaned up in afterEach. Deals are Rp 9.000.000 (one flat service).
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { money, permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { leads, paymenthistory, sales } from './index';
import {
  ForbiddenError,
  financeQueue,
  IncompleteError,
  loadTransactionAggregate,
  OverVerificationError,
  rekapSelisihPembayaran,
  reminderDashboard,
  type Actor,
  verifyPayment,
} from './finance';

const financeStaff = (): Actor => ({
  employeeId: 'ZZ-FIN', divisi: 'Finance',
  role: permission.makeRole({ division: 'Finance', level: 'staff' }),
});
const od = (): Actor => ({
  employeeId: 'ZZ-OD', divisi: 'Management', role: permission.makeRole({ od: true }),
});
const budi = (): Actor => ({
  employeeId: 'ZZ-BUDI', divisi: 'Sales',
  role: permission.makeRole({ division: 'Sales', level: 'staff' }),
});

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

let seq = 0;
const uniquePhone = (): string => `0816${String(Date.now()).slice(-6)}${String(seq++).padStart(3, '0')}`;

async function closedDeal(
  scheme: string,
  installments?: { amount: string; dueDate: string }[],
): Promise<{ transactionId: string; clientId: string; installmentIds: string[] }> {
  const svc = `SVC-ZZ-SEL-${Date.now()}-${seq++}`;
  await sql`insert into master_services (id, created_by) values (${svc}, 'ZZ-ADMIN')`;
  await sql`
    insert into master_service_versions
      (service_id, version_no, name, standard_price, commission_rule, active, effective_from, pricing_mode, created_by)
    values (${svc}, 1, ${'Svc ' + svc}, '9000000.00', '10% of standard price', true, '2020-01-01', 'flat', 'ZZ-ADMIN')`;
  const { attempt } = await leads.register(sql, budi(), { leadName: 'Alpha Digital', phoneNumber: uniquePhone() });
  await sales.markContacted(sql, budi(), attempt.id);
  await sales.submitQualifiedForm(sql, budi(), attempt.id, {
    namaPic: 'Ibu Alpha', toko: 'Alpha Digital', kota: 'Jakarta', linkToko: 'https://shopee/alpha',
    kategori: 'Fashion', platform: 'Shopee', gmvBaseline: '50000000', targetGmv: '80000000',
    services: [{ masterServiceId: svc, quantity: 1 }],
  });
  await sales.submitNegotiation(sql, budi(), attempt.id, [], true);
  const res = await sales.close(sql, budi(), attempt.id, {
    contractAttachment: 'https://drive/spk-test.pdf',
    catatanClosing: 'Catatan closing test',
    parties: { primarySalespersonId: 'ZZ-BUDI', allocations: [{ salespersonId: 'ZZ-BUDI', basisPoints: 10000 }] },
    paymentScheme: scheme,
    installments,
  });
  const insts = await sql<{ id: string }[]>`
    select id from installments where transaction_id = ${res.transactionId} order by installment_no`;
  return { transactionId: res.transactionId, clientId: res.clientId, installmentIds: insts.map((i) => i.id) };
}

afterAll(async () => {
  if (sql) await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`delete from notifications where actor_employee_id like 'ZZ-%'`.catch(() => undefined);
  await sql`delete from payment_verifications where created_by like 'ZZ-%'`;
  await sql`delete from installments where created_by like 'ZZ-%'`;
  await sql`delete from transactions where created_by like 'ZZ-%'`;
  await sql`delete from services where created_by like 'ZZ-%'`;
  await sql`delete from client_platforms where created_by like 'ZZ-%'`;
  await sql`delete from client_sales_allocations where created_by like 'ZZ-%'`;
  await sql`delete from contracts where created_by like 'ZZ-%'`;
  await sql`delete from clients where created_by like 'ZZ-%'`;
  await sql`delete from negotiation_proposal_lines where created_by like 'ZZ-%'`;
  await sql`delete from negotiation_proposals where created_by like 'ZZ-%'`;
  await sql`delete from qualified_form_services where created_by like 'ZZ-%'`;
  await sql`delete from qualified_forms where created_by like 'ZZ-%'`;
  await sql`delete from prospect_attempts where created_by like 'ZZ-%'`;
  await sql`delete from leads where created_by like 'ZZ-%'`;
  await sql`delete from master_service_versions where created_by like 'ZZ-%'`;
  await sql`delete from master_services where created_by like 'ZZ-%'`;
});

type PvRow = { amount: string; perlu_ditagih_kembali: boolean | null; selisih_tidak_ditagih: string | null; verified_by: string };
const pvRows = (transactionId: string): Promise<PvRow[]> => sql<PvRow[]>`
  select amount::text as amount, perlu_ditagih_kembali, selisih_tidak_ditagih::text as selisih_tidak_ditagih, verified_by
    from payment_verifications where transaction_id = ${transactionId} order by id`;

describeDb('verifyPayment — pertanyaan "perlu ditagihkan kembali?"', () => {
  it('is MANDATORY when the amount is below the bill — no answer, nothing written', async () => {
    const { transactionId } = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    await expect(verifyPayment(sql, financeStaff(), { transactionId, amount: '8999000', receivedDate: '2026-06-03' }))
      .rejects.toBeInstanceOf(IncompleteError);
    expect(await pvRows(transactionId)).toHaveLength(0);
  });

  it('does not apply to a full payment — any answer is ignored and stored as NULL', async () => {
    const { transactionId } = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    const res = await verifyPayment(sql, financeStaff(), {
      transactionId, amount: '9000000', receivedDate: '2026-06-03', perluDitagihKembali: false,
    });
    expect(res.paymentStatus).toBe('[Lunas]');
    expect(res.selisihTidakDitagih).toBeNull();
    const [pv] = await pvRows(transactionId);
    expect(pv.perlu_ditagih_kembali).toBeNull();
    expect(pv.selisih_tidak_ditagih).toBeNull();
  });

  it('Ya keeps today\'s behaviour: still [Terverifikasi - Sebagian] and on the Finance queue', async () => {
    const { transactionId } = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    const res = await verifyPayment(sql, financeStaff(), {
      transactionId, amount: '8999000', receivedDate: '2026-06-03', perluDitagihKembali: true,
    });
    expect(res.paymentStatus).toBe('[Terverifikasi - Sebagian]');
    expect(money.parse(res.amountOutstanding)).toBe(money.parse('1000'));
    expect((await financeQueue(sql, financeStaff())).map((r) => r.id)).toContain(transactionId);
    const [pv] = await pvRows(transactionId);
    expect(pv.perlu_ditagih_kembali).toBe(true);
    expect(pv.selisih_tidak_ditagih).toBeNull();
  });

  it('Tidak: records the selisih (who / when / how much), reaches [Lunas], leaves the queue', async () => {
    const { transactionId } = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    const res = await verifyPayment(sql, financeStaff(), {
      transactionId, amount: '8999000', receivedDate: '2026-06-03', perluDitagihKembali: false,
    });
    expect(res.paymentStatus).toBe('[Lunas]');
    expect(money.parse(res.selisihTidakDitagih!)).toBe(money.parse('1000'));
    expect(money.parse(res.amountVerified)).toBe(money.parse('8999000'));
    expect(money.parse(res.amountOutstanding)).toBe(0n);

    const [pv] = await pvRows(transactionId);
    expect(pv.perlu_ditagih_kembali).toBe(false);
    expect(money.parse(pv.selisih_tidak_ditagih!)).toBe(money.parse('1000'));
    expect(pv.verified_by).toBe('ZZ-FIN');

    expect((await financeQueue(sql, financeStaff())).map((r) => r.id)).not.toContain(transactionId);
    const trx = await loadTransactionAggregate(sql, financeStaff(), transactionId);
    // Total = Verified + Outstanding + Selisih — the money identity still holds.
    expect(money.parse(trx.amountVerified)).toBe(money.parse('8999000'));
    expect(money.parse(trx.amountOutstanding)).toBe(0n);
    expect(money.parse(trx.selisihTidakDitagih)).toBe(money.parse('1000'));

    // The decision is audited with the verification (house rule #3).
    const audit = await sql<{ after_json: Record<string, unknown> }[]>`
      select after_json from audit_log
       where entity_type = 'transaction' and entity_id = ${transactionId} and action = 'payment_verified'`;
    expect(audit[0].after_json.perlu_ditagih_kembali).toBe(false);
    expect(money.parse(String(audit[0].after_json.selisih_tidak_ditagih))).toBe(money.parse('1000'));
  });

  it('a written-off selisih cannot be "paid" again past the agreed total', async () => {
    const { transactionId } = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    await verifyPayment(sql, financeStaff(), {
      transactionId, amount: '8999000', receivedDate: '2026-06-03', perluDitagihKembali: false,
    });
    await expect(verifyPayment(sql, financeStaff(), { transactionId, amount: '1000', receivedDate: '2026-06-04' }))
      .rejects.toBeInstanceOf(OverVerificationError);
  });

  it('Termin: Tidak closes THAT termin only — the transaction stays until the other termins are paid', async () => {
    const { transactionId, installmentIds } = await closedDeal(sales.PAYMENT_SCHEME_TERMIN, [
      { amount: '4000000', dueDate: '2026-01-01' },
      { amount: '5000000', dueDate: '2026-08-01' },
    ]);
    const r1 = await verifyPayment(sql, financeStaff(), {
      transactionId, installmentId: installmentIds[0], amount: '3990000', receivedDate: '2026-06-03',
      perluDitagihKembali: false,
    });
    expect(r1.paymentStatus).toBe('[Terverifikasi - Sebagian]');
    expect(money.parse(r1.selisihTidakDitagih!)).toBe(money.parse('10000'));
    expect(money.parse(r1.amountOutstanding)).toBe(money.parse('5000000'));

    const [inst1] = await sql<{ status: string }[]>`select status from installments where id = ${installmentIds[0]}`;
    expect(inst1.status).toBe('[Terverifikasi]');
    // A written-off termin no longer surfaces as overdue.
    const dash = await reminderDashboard(sql, new Date('2026-06-10T03:00:00Z'));
    expect(dash.overdue.map((r) => r.installmentId)).not.toContain(installmentIds[0]);
    expect((await financeQueue(sql, financeStaff())).map((r) => r.id)).toContain(transactionId);

    const r2 = await verifyPayment(sql, financeStaff(), {
      transactionId, installmentId: installmentIds[1], amount: '5000000', receivedDate: '2026-08-01',
    });
    expect(r2.paymentStatus).toBe('[Lunas]');
    expect((await financeQueue(sql, financeStaff())).map((r) => r.id)).not.toContain(transactionId);
  });

  it('Payment History stays consistent: Total Pembayaran = uang diterima, no ghost "menunggu" row', async () => {
    const { transactionId, clientId } = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    await verifyPayment(sql, financeStaff(), {
      transactionId, amount: '8999000', receivedDate: '2026-06-03', perluDitagihKembali: false,
    });
    const h = await paymenthistory.paymentHistory(sql, budi(), clientId);
    const mine = h.rows.filter((r) => r.transactionId === transactionId);
    expect(mine).toHaveLength(1);
    expect(mine[0].status).toBe('terverifikasi');
    expect(money.parse(mine[0].nominal!)).toBe(money.parse('8999000'));
    expect(mine[0].catatan).toContain('tidak ditagih ulang');
    expect(money.parse(h.ringkasan.totalPembayaran)).toBe(money.parse('8999000'));
  });

  it('DB CHECK: a "Tidak" without a nominal, or a nominal without "Tidak", is refused', async () => {
    const { transactionId } = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    const ins = (jawab: boolean | null, selisih: string | null) => sql`
      insert into payment_verifications
        (transaction_id, amount, received_date, verified_by, created_by, perlu_ditagih_kembali, selisih_tidak_ditagih)
      values (${transactionId}, 100, '2026-06-03', 'ZZ-FIN', 'ZZ-FIN', ${jawab}, ${selisih})`;
    await expect(ins(false, null)).rejects.toThrow(/ck_payver_selisih/);
    await expect(ins(true, '100')).rejects.toThrow(/ck_payver_selisih/);
    await expect(ins(null, '100')).rejects.toThrow(/ck_payver_selisih/);
  });
});

describeDb('rekapSelisihPembayaran — Rekap Selisih Pembayaran per bulan', () => {
  it('lists only "Tidak" rows of the month (by tanggal diterima) with the month total', async () => {
    const a = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    const b = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    const c = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    const d = await closedDeal(sales.PAYMENT_SCHEME_LUNAS);
    await verifyPayment(sql, financeStaff(), { transactionId: a.transactionId, amount: '8999000', receivedDate: '2026-11-03', perluDitagihKembali: false });
    await verifyPayment(sql, financeStaff(), { transactionId: b.transactionId, amount: '8997500', receivedDate: '2026-11-28', perluDitagihKembali: false });
    await verifyPayment(sql, financeStaff(), { transactionId: c.transactionId, amount: '8000000', receivedDate: '2026-11-10', perluDitagihKembali: true });
    await verifyPayment(sql, financeStaff(), { transactionId: d.transactionId, amount: '8999999', receivedDate: '2026-10-31', perluDitagihKembali: false });

    const r = await rekapSelisihPembayaran(sql, financeStaff(), '2026-11');
    const mine = r.rows.filter((x) => [a, b, c, d].some((t) => t.transactionId === x.transactionId));
    expect(mine.map((x) => x.transactionId)).toEqual([b.transactionId, a.transactionId]); // terbaru dulu
    expect(money.parse(mine[1].selisih)).toBe(money.parse('1000'));
    expect(money.parse(mine[1].tagihan)).toBe(money.parse('9000000'));
    expect(money.parse(mine[1].diterima)).toBe(money.parse('8999000'));
    expect(mine[1].diputuskanOleh).toBe('ZZ-FIN');
    expect(mine[1].toko).toBe('Alpha Digital');
    expect(r.periode).toBe('2026-11');
    // Total = Σ selisih seluruh baris bulan itu (fixture lain di DB ikut terhitung).
    const sum = r.rows.reduce((acc, x) => acc + money.parse(x.selisih), 0n);
    expect(money.parse(r.totalSelisih)).toBe(sum);
    expect(sum >= money.parse('3500')).toBe(true);
  });

  it('is readable by Finance and OD, 403 for Sales; a malformed month is a 400-class error', async () => {
    await expect(rekapSelisihPembayaran(sql, od(), '2026-11')).resolves.toBeDefined();
    await expect(rekapSelisihPembayaran(sql, budi(), '2026-11')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(rekapSelisihPembayaran(sql, financeStaff(), '2026-13')).rejects.toThrow('[periode harus dalam bentuk YYYY-MM]');
  });
});
