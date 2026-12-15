/**
 * Refund layanan (Yulianti 2026-12-06, keputusan 2026-12-11 `refund-layanan`).
 *
 * - Unit (tanpa DB): gerbang role (ajukan / putus / antrean), batas nilai,
 *   rumus Klien Bersih & Omzet Bersih (Void tidak mengurangi omzet).
 * - Integrasi (DATABASE_URL): alur penuh ajukan → antrean Finance → setujui →
 *   baris Payment History minus + layanan `[Cancelled — Service Refunded]` +
 *   Laporan Penjualan berubah di BULAN DISETUJUI; tolak tanpa efek; idempotensi
 *   setujui dobel; tidak bisa ajukan dobel / untuk layanan Voided/Refunded;
 *   nilai > dibayar ditolak; aksi Void/Hold/Selesai diblok selama menunggu;
 *   komisi tidak dihitung untuk layanan refunded; RLS tabel.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { money, notification, permission, statemachine } from '@cdps/core';
import { createClient, executors, type Sql } from '@cdps/db';
import { leads } from './index';
import * as client from './client';
import { commissionAchievement, verifyPayment } from './finance';
import { paymentHistory } from './paymenthistory';
import {
  approveRefund,
  batasRefund,
  canDecideRefund,
  canRequestRefund,
  canViewRefundQueue,
  ConflictError,
  ForbiddenError,
  getRefund,
  listRefunds,
  MSG_BELUM_DIBAYAR,
  MSG_CATATAN_TOLAK,
  MSG_EMPAT_MATA,
  MSG_MELEBIHI_DIBAYAR,
  MSG_STATUS_TIDAK_BISA,
  MSG_SUDAH_DIAJUKAN,
  MSG_SUDAH_DIPUTUS,
  refundsOfClient,
  rejectRefund,
  requestRefund,
  STATUS_RFD_DISETUJUI,
  STATUS_RFD_DITOLAK,
  STATUS_RFD_MENUNGGU,
  ValidationError,
} from './refund';
import { hitungKlienBersih, hitungOmzetBersih, salesReport } from './salesperf';
import {
  close,
  markContacted,
  PAYMENT_SCHEME_LUNAS,
  submitNegotiation,
  submitQualifiedForm,
  type Actor,
} from './sales';

const mk = (employeeId: string, division: string, level: 'staff' | 'lead' | 'spv' | '' = 'staff', extra: { od?: boolean; director?: boolean } = {}): Actor => ({
  employeeId, divisi: division,
  role: permission.makeRole({ division, level, ...extra }),
});
const sales = (): Actor => mk('ZZ-RFSALES', 'Sales');
const am = (): Actor => mk('ZZ-RFAM', 'Account');
const amLain = (): Actor => mk('ZZ-RFAM2', 'Account');
const accountLead = (): Actor => mk('ZZ-RFALEAD', 'Account', 'spv');
const finA = (): Actor => mk('ZZ-RFFINA', 'Finance');
const finB = (): Actor => mk('ZZ-RFFINB', 'Finance', 'spv');
const creative = (): Actor => mk('ZZ-RFCR', 'Creative');
const od = (): Actor => mk('ZZ-RFOD', 'Management', 'staff', { od: true });
const director = (): Actor => mk('ZZ-RFDIR', 'Management', '', { director: true });

// ---------------------------------------------------------------------------
// Unit
// ---------------------------------------------------------------------------
describe('canRequestRefund — AM/CRO pemilik, Account lead, Director', () => {
  it('AM pemilik boleh; AM lain, Sales, Finance, Creative ditolak', () => {
    expect(canRequestRefund(am(), 'ZZ-RFAM')).toBe(true);
    expect(canRequestRefund(accountLead(), 'ZZ-RFAM')).toBe(true);
    expect(canRequestRefund(director(), 'ZZ-RFAM')).toBe(true);
    for (const a of [amLain(), sales(), finA(), creative(), od()]) expect(canRequestRefund(a, 'ZZ-RFAM')).toBe(false);
  });
  it('klien tanpa AM: staff Account tidak lolos (string kosong bukan pemilik)', () => {
    expect(canRequestRefund(mk('', 'Account'), '')).toBe(false);
  });
});

describe('canDecideRefund / canViewRefundQueue', () => {
  it('hanya Finance (staff/lead) dan Director yang memutus', () => {
    for (const a of [finA(), finB(), director()]) expect(canDecideRefund(a)).toBe(true);
    for (const a of [am(), accountLead(), sales(), od(), creative()]) expect(canDecideRefund(a)).toBe(false);
  });
  it('antrean: Finance, OD, Director', () => {
    for (const a of [finA(), finB(), od(), director()]) expect(canViewRefundQueue(a)).toBe(true);
    for (const a of [am(), accountLead(), sales()]) expect(canViewRefundQueue(a)).toBe(false);
  });
});

describe('batasRefund', () => {
  it('terverifikasi − sudah direfund, tidak pernah negatif', () => {
    expect(batasRefund(16_000_000_00n, 8_000_000_00n)).toBe(8_000_000_00n);
    expect(batasRefund(5n, 9n)).toBe(0n);
  });
});

describe('rumus Kinerja Sales (satu tempat)', () => {
  it('Klien Bersih = Klien − Klien Void − Klien Refund', () => {
    expect(hitungKlienBersih(9, 0, 1)).toBe(8);
    expect(hitungKlienBersih(9, 1, 1)).toBe(7);
  });
  it('Omzet Bersih = Omzet Kotor − Nilai Refund; Nilai Void TIDAK mengurangi', () => {
    expect(hitungOmzetBersih(121_000_000_00n, 0n, 8_000_000_00n)).toBe(113_000_000_00n);
    expect(hitungOmzetBersih(121_000_000_00n, 5_000_000_00n, 0n)).toBe(121_000_000_00n);
  });
});

// ---------------------------------------------------------------------------
// Integrasi
// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

let seq = 0;
const uniquePhone = (): string => `0816${String(Date.now()).slice(-6)}${String(seq++).padStart(3, '0')}`;

async function seedService(id: string, price: string): Promise<string> {
  await sql`insert into master_services (id, created_by) values (${id}, 'ZZ-ADMIN')`;
  await sql`
    insert into master_service_versions
      (service_id, version_no, name, standard_price, commission_rule, active, effective_from, pricing_mode, created_by)
    values (${id}, 1, ${'Svc ' + id}, ${price}, '10% of standard price', true, '2020-01-01', 'flat', 'ZZ-ADMIN')`;
  return id;
}

interface Fixture { clientId: string; transactionId: string; svcA: string; svcB: string }

/** Klien Rp 16jt (2 layanan @ Rp 8jt), lunas terverifikasi, AM = ZZ-RFAM. */
async function closedClient(bayar = '16000000'): Promise<Fixture> {
  const n = seq++;
  const a = await seedService(`MSV-ZZ-RFA${n}`, '8000000.00');
  const b = await seedService(`MSV-ZZ-RFB${n}`, '8000000.00');
  const actor = sales();
  const { attempt } = await leads.register(sql, actor, { leadName: 'Refund Test Co', phoneNumber: uniquePhone() });
  await markContacted(sql, actor, attempt.id);
  await submitQualifiedForm(sql, actor, attempt.id, {
    namaPic: 'Ibu Refund', toko: 'Refund Test Co', kota: 'Bandung', linkToko: 'https://shopee/refund',
    kategori: 'Fashion', platform: 'Shopee', gmvBaseline: '50000000', targetGmv: '80000000',
    services: [{ masterServiceId: a, quantity: 1 }, { masterServiceId: b, quantity: 1 }],
  });
  await submitNegotiation(sql, actor, attempt.id, [], true);
  const res = await close(sql, actor, attempt.id, {
    contractAttachment: 'https://drive/spk-refund.pdf',
    catatanClosing: 'Catatan closing refund',
    parties: { primarySalespersonId: actor.employeeId, allocations: [{ salespersonId: actor.employeeId, basisPoints: 10000 }] },
    paymentScheme: PAYMENT_SCHEME_LUNAS,
  });
  await sql`update clients set assigned_am_id = 'ZZ-RFAM' where id = ${res.clientId}`;
  if (bayar !== '0') {
    await verifyPayment(sql, finA(), { transactionId: res.transactionId, amount: bayar, receivedDate: '2026-12-01' });
  }
  const svcs = await sql<{ id: string }[]>`select id from services where client_id = ${res.clientId} order by id`;
  return { clientId: res.clientId, transactionId: res.transactionId, svcA: svcs[0].id, svcB: svcs[1].id };
}

/** Bawa layanan ke [In Execution] lewat mesin (Director, edge sah). */
async function keInExecution(serviceId: string): Promise<void> {
  const ex = executors(sql);
  for (const to of ['[Briefed]', '[In Execution]']) {
    const r = await statemachine.transition(ex.sm, {
      machine: 'service', entityType: 'service', table: 'services', entityId: serviceId, to, actor: director(),
    });
    expect(r.ok).toBe(true);
  }
}

const EMP = [
  ['ZZ-RFFINA', 'Finance', 'Finance Staff', true],
  ['ZZ-RFFINB', 'Finance', 'Finance Head', true],
  ['ZZ-RFSALES', 'Sales', 'Sales Executive', true],
  ['ZZ-RFAM', 'Account', 'Account Manager', true],
] as const;

beforeAll(async () => {
  if (!sql) return;
  for (const [id, divisi, jabatan, aktif] of EMP) {
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${'Uji ' + id}, ${id.toLowerCase() + '@mea.id'}, ${divisi}, ${jabatan}, ${aktif}, 'ZZ-TEST')
      on conflict (employee_id) do nothing`;
  }
});

afterAll(async () => {
  if (!sql) return;
  await sql`delete from employees where employee_id like 'ZZ-RF%' and created_by = 'ZZ-TEST'`;
  await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`delete from service_refund_requests where requested_by like 'ZZ-%'`;
  await sql`delete from client_payment_adjustments where created_by like 'ZZ-%'`;
  await sql`delete from payment_verifications where created_by like 'ZZ-%'`;
  await sql`delete from installments where created_by like 'ZZ-%'`;
  await sql`delete from briefs where created_by like 'ZZ-%'`;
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
  await sql`delete from prospect_attempt_nq_reasons where created_by like 'ZZ-%'`;
  await sql`delete from prospect_attempts where created_by like 'ZZ-%'`;
  await sql`delete from leads where created_by like 'ZZ-%'`;
  await sql`delete from master_service_versions where created_by like 'ZZ-%'`;
  await sql`delete from master_services where created_by like 'ZZ-%'`;
});

const approveInput = { nilaiDisetujui: '8000000', tanggalPengembalian: '2026-12-06', rekeningTujuan: 'BCA 1234567890 a.n. Ibu Refund' };

describeDb('alur penuh: ajukan → antrean Finance → setujui', () => {
  it('Payment History minus, layanan Refunded, layanan lain utuh, antrean bersih', async () => {
    const f = await closedClient();
    await keInExecution(f.svcB);

    const req = await requestRefund(sql, am(), f.svcB, { alasan: 'Klien membatalkan Shopee Booster' });
    expect(req.status).toBe(STATUS_RFD_MENUNGGU);
    expect(req.id).toMatch(/^RFD-\d{6}-\d{4}$/);
    // Status layanan TIDAK berubah saat diajukan.
    const s0 = await sql<{ status: string }[]>`select status from services where id = ${f.svcB}`;
    expect(s0[0].status).toBe('[In Execution]');

    // Notifikasi ke Finance (bukan pengaju).
    const notif = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications where entity_id = ${req.id} and event_type = ${notification.EVENTS.RefundDiajukan}`;
    const penerima = notif.map((n) => n.recipient_employee_id);
    expect(penerima).toContain('ZZ-RFFINA');
    expect(penerima).not.toContain('ZZ-RFAM');

    const antrean = await listRefunds(sql, finA());
    const row = antrean.find((r) => r.id === req.id);
    expect(row).toMatchObject({
      clientId: f.clientId, serviceId: f.svcB, serviceStatus: '[In Execution]', status: STATUS_RFD_MENUNGGU,
      nilaiLayanan: '8000000.00', requestedAmount: '8000000.00', alasan: 'Klien membatalkan Shopee Booster',
    });
    const detail = await getRefund(sql, finA(), req.id);
    expect(detail.maksimalRefund).toBe('16000000.00');
    expect(detail.bolehDiputus).toBe(true);

    const res = await approveRefund(sql, finA(), req.id, approveInput);
    expect(res).toMatchObject({ status: STATUS_RFD_DISETUJUI, serviceStatus: '[Cancelled — Service Refunded]' });
    expect(res.paymentAdjustmentId).toMatch(/^PAD-/);

    const s1 = await sql<{ id: string; status: string }[]>`select id, status from services where client_id = ${f.clientId} order by id`;
    expect(s1.find((s) => s.id === f.svcB)?.status).toBe('[Cancelled — Service Refunded]');
    expect(s1.find((s) => s.id === f.svcA)?.status).toBe('[Awaiting Onboarding]');

    const h = await paymentHistory(sql, am(), f.clientId);
    expect(h.ringkasan).toEqual({ totalPembayaran: '16000000.00', totalRefund: '8000000.00', totalBersih: '8000000.00' });
    const rr = h.rows.find((r) => r.jenis === 'refund');
    expect(rr).toMatchObject({
      tanggal: '2026-12-06', status: 'terverifikasi', nominal: '8000000.00', salesPicId: 'ZZ-RFSALES',
      refundId: req.id, refundServiceId: f.svcB, penyesuaianId: res.paymentAdjustmentId,
    });

    expect((await listRefunds(sql, finA())).some((r) => r.id === req.id)).toBe(false);
    expect((await listRefunds(sql, finA(), STATUS_RFD_DISETUJUI)).some((r) => r.id === req.id)).toBe(true);

    // Layanan refunded: semua aksi ditolak server.
    await expect(client.requestHold(sql, am(), f.svcB, 'x')).rejects.toBeInstanceOf(client.ServiceStateError);
    await expect(client.requestVoid(sql, am(), f.svcB, 'x')).rejects.toBeInstanceOf(client.ServiceStateError);
    await expect(requestRefund(sql, am(), f.svcB, { alasan: 'lagi' })).rejects.toThrow(MSG_STATUS_TIDAK_BISA);

    // Audit + notifikasi keputusan ke pengaju + Sales PIC; notif "diajukan" terbaca.
    const audit = await sql<{ action: string }[]>`
      select action from audit_log where entity_type = 'service' and entity_id = ${f.svcB} and action = 'service_refunded'`;
    expect(audit).toHaveLength(1);
    const ok = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications where entity_id = ${req.id} and event_type = ${notification.EVENTS.RefundDisetujui}`;
    expect(ok.map((n) => n.recipient_employee_id).sort()).toEqual(['ZZ-RFAM', 'ZZ-RFSALES']);
    const unread = await sql<{ n: number }[]>`
      select count(*)::int as n from notifications where entity_id = ${req.id}
         and event_type = ${notification.EVENTS.RefundDiajukan} and read_at is null`;
    expect(unread[0].n).toBe(0);

    // Komisi: layanan refunded tidak berkomisi (10% × 8jt saja yang tersisa).
    const kom = await commissionAchievement(sql, f.transactionId);
    expect(kom.totalDealCommission).toBe('800000.00');
  });

  it('idempoten: setujui dobel tidak membuat baris kedua', async () => {
    const f = await closedClient();
    const req = await requestRefund(sql, am(), f.svcA, { alasan: 'batal' });
    await approveRefund(sql, finA(), req.id, approveInput);
    await expect(approveRefund(sql, finB(), req.id, approveInput)).rejects.toThrow(MSG_SUDAH_DIPUTUS);
    const pads = await sql<{ n: number }[]>`select count(*)::int as n from client_payment_adjustments where client_id = ${f.clientId}`;
    expect(pads[0].n).toBe(1);
  });

  it('setujui serentak: tepat satu yang berhasil', async () => {
    const f = await closedClient();
    const req = await requestRefund(sql, am(), f.svcA, { alasan: 'batal' });
    const hasil = await Promise.allSettled([
      approveRefund(sql, finA(), req.id, approveInput),
      approveRefund(sql, finB(), req.id, approveInput),
    ]);
    expect(hasil.filter((h) => h.status === 'fulfilled')).toHaveLength(1);
    const pads = await sql<{ n: number }[]>`select count(*)::int as n from client_payment_adjustments where client_id = ${f.clientId}`;
    expect(pads[0].n).toBe(1);
  });
});

describeDb('tolak, dobel, batas nilai, status tidak sah', () => {
  it('tolak: catatan wajib, tanpa efek; tombol aktif lagi (bisa ajukan ulang)', async () => {
    const f = await closedClient();
    await keInExecution(f.svcB);
    const req = await requestRefund(sql, am(), f.svcB, { alasan: 'batal' });
    await expect(rejectRefund(sql, finA(), req.id, '  ')).rejects.toThrow(MSG_CATATAN_TOLAK);
    const r = await rejectRefund(sql, finA(), req.id, 'Klien masih dalam masa kontrak');
    expect(r.status).toBe(STATUS_RFD_DITOLAK);
    const s = await sql<{ status: string }[]>`select status from services where id = ${f.svcB}`;
    expect(s[0].status).toBe('[In Execution]');
    const h = await paymentHistory(sql, finA(), f.clientId);
    expect(h.ringkasan.totalRefund).toBe('0.00');
    const n = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications where entity_id = ${req.id} and event_type = ${notification.EVENTS.RefundDitolak}`;
    expect(n.map((x) => x.recipient_employee_id)).toContain('ZZ-RFAM');
    // Bisa diajukan lagi, dan Hold kembali bisa.
    await expect(requestRefund(sql, am(), f.svcB, { alasan: 'ajukan ulang' })).resolves.toBeTruthy();
  });

  it('tidak bisa ajukan dobel; Void/Hold/Selesai diblok selama menunggu', async () => {
    const f = await closedClient();
    await keInExecution(f.svcB);
    await requestRefund(sql, am(), f.svcB, { alasan: 'batal' });
    await expect(requestRefund(sql, am(), f.svcB, { alasan: 'dobel' })).rejects.toThrow(MSG_SUDAH_DIAJUKAN);
    await expect(client.requestVoid(sql, am(), f.svcB, 'x')).rejects.toThrow(client.MSG_REFUND_PENDING);
    await expect(client.requestHold(sql, am(), f.svcB, 'x')).rejects.toThrow(client.MSG_REFUND_PENDING);
    await expect(client.requestClosure(sql, am(), f.svcB, 'x')).rejects.toThrow(client.MSG_REFUND_PENDING);
    await requestRefund(sql, am(), f.svcA, { alasan: 'batal juga' });
    await expect(client.voidService(sql, accountLead(), f.svcA, 'x')).rejects.toThrow(client.MSG_REFUND_PENDING);
  });

  it('layanan Voided tidak bisa direfund', async () => {
    const f = await closedClient();
    await client.voidService(sql, accountLead(), f.svcA, 'salah input');
    await expect(requestRefund(sql, am(), f.svcA, { alasan: 'x' })).rejects.toThrow(MSG_STATUS_TIDAK_BISA);
  });

  it('nilai melebihi yang terverifikasi dibayar ditolak (ajukan & setujui); Σ refund per transaksi dibatasi', async () => {
    const f = await closedClient();
    await expect(requestRefund(sql, am(), f.svcA, { alasan: 'x', nilai: '16000001' })).rejects.toThrow(MSG_MELEBIHI_DIBAYAR);
    const reqA = await requestRefund(sql, am(), f.svcA, { alasan: 'x', nilai: '12000000' });
    const reqB = await requestRefund(sql, am(), f.svcB, { alasan: 'y', nilai: '8000000' });
    await approveRefund(sql, finA(), reqA.id, { ...approveInput, nilaiDisetujui: '12000000' });
    // Sisa terverifikasi transaksi kini Rp 4jt: persetujuan Rp 8jt untuk layanan kedua ditolak.
    await expect(approveRefund(sql, finA(), reqB.id, approveInput)).rejects.toThrow(MSG_MELEBIHI_DIBAYAR);
    expect((await getRefund(sql, finA(), reqB.id)).maksimalRefund).toBe('4000000.00');
    await expect(approveRefund(sql, finA(), reqB.id, { ...approveInput, nilaiDisetujui: '4000000' })).resolves.toBeTruthy();
  });

  it('belum ada pembayaran terverifikasi: tidak bisa direfund', async () => {
    const f = await closedClient('0');
    await expect(requestRefund(sql, am(), f.svcA, { alasan: 'x' })).rejects.toThrow(MSG_BELUM_DIBAYAR);
  });

  it('wajib isi: alasan saat ajukan, rekening saat setujui', async () => {
    const f = await closedClient();
    await expect(requestRefund(sql, am(), f.svcA, { alasan: ' ' })).rejects.toBeInstanceOf(ValidationError);
    const req = await requestRefund(sql, am(), f.svcA, { alasan: 'x' });
    await expect(approveRefund(sql, finA(), req.id, { ...approveInput, rekeningTujuan: '' }))
      .rejects.toBeInstanceOf(ValidationError);
  });
});

describeDb('izin (server-side)', () => {
  it('AM/CRO tidak bisa menyetujui; AM lain tidak bisa mengajukan; pengaju tidak memutus miliknya', async () => {
    const f = await closedClient();
    await expect(requestRefund(sql, amLain(), f.svcA, { alasan: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requestRefund(sql, sales(), f.svcA, { alasan: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
    const req = await requestRefund(sql, director(), f.svcA, { alasan: 'x' });
    await expect(approveRefund(sql, am(), req.id, approveInput)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(approveRefund(sql, accountLead(), req.id, approveInput)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(approveRefund(sql, director(), req.id, approveInput)).rejects.toThrow(MSG_EMPAT_MATA);
    await expect(listRefunds(sql, am())).rejects.toBeInstanceOf(ForbiddenError);
    // Delivery Klien: AM pemilik & Finance membaca; Creative tidak.
    expect((await refundsOfClient(sql, am(), f.clientId)).map((r) => r.id)).toEqual([req.id]);
    expect(await refundsOfClient(sql, finA(), f.clientId)).toHaveLength(1);
    await expect(refundsOfClient(sql, creative(), f.clientId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getRefund(sql, creative(), req.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('RLS: Finance membaca semua; AM lain tidak melihat baris; tidak ada INSERT/UPDATE untuk authenticated', async () => {
    const f = await closedClient();
    const req = await requestRefund(sql, am(), f.svcA, { alasan: 'x' });
    const asRole = async (claims: Record<string, unknown>) => sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
      await tx`set local role authenticated`;
      return tx<{ id: string }[]>`select id from service_refund_requests where id = ${req.id}`;
    });
    const claim = (emp: string, division: string, level: string) => ({
      sub: emp, role: 'authenticated', app_metadata: { employee_id: emp, division, level, od: false, director: false },
    });
    expect(await asRole(claim('ZZ-RFFINA', 'Finance', 'staff'))).toHaveLength(1);
    expect(await asRole(claim('ZZ-RFAM2', 'Account', 'staff'))).toHaveLength(0);
    await expect(sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify(claim('ZZ-RFFINA', 'Finance', 'staff'))}, true)`;
      await tx`set local role authenticated`;
      await tx`update service_refund_requests set status = '[Disetujui]' where id = ${req.id}`;
    })).rejects.toThrow();
  });
});

describeDb('Laporan Penjualan — kolom Klien Refund & Nilai Refund (bulan disetujui)', () => {
  it('refund dibuku ke bulan disetujui, bukan bulan closing; Omzet Bersih = Kotor − Refund', async () => {
    const f = await closedClient();
    const req = await requestRefund(sql, am(), f.svcB, { alasan: 'batal' });
    await approveRefund(sql, finA(), req.id, approveInput);
    // Pindahkan keputusan ke bulan lain untuk menguji pembukuan per bulan disetujui.
    await sql`update service_refund_requests set decided_at = '2027-02-10T03:00:00Z' where id = ${req.id}`;
    const closing = await sql<{ at: Date }[]>`select created_at as at from transactions where id = ${f.transactionId}`;
    const bulanClosing = closing[0].at.toISOString().slice(0, 7);
    const filter = (from: string, to: string) => ({ period: { from, to }, salespersonId: 'ZZ-RFSALES', source: null, campaignId: null });

    const rClosing = await salesReport(sql, finA(), filter(bulanClosing, bulanClosing));
    const rowC = rClosing.rows.find((r) => r.salespersonId === 'ZZ-RFSALES');
    expect(rowC).toMatchObject({ omzetKotor: '16000000.00', nilaiRefund: '0.00', klienRefund: '0.00', omzetBersih: '16000000.00' });

    const rFeb = await salesReport(sql, finA(), filter('2027-02', '2027-02'));
    const rowF = rFeb.rows.find((r) => r.salespersonId === 'ZZ-RFSALES');
    expect(rowF).toMatchObject({
      omzetKotor: '0.00', nilaiRefund: '8000000.00', klienRefund: '1.00', omzetBersih: '-8000000.00', klienBersih: '-1.00',
    });
    expect(rFeb.total).toMatchObject({ klienRefund: 1, nilaiRefund: '8000000.00' });
    expect(rFeb.total.nilaiRefundIdr).toBe(money.format(8_000_000_00n));

    const rAll = await salesReport(sql, finA(), filter(bulanClosing, '2027-02'));
    const rowA = rAll.rows.find((r) => r.salespersonId === 'ZZ-RFSALES');
    expect(rowA).toMatchObject({ omzetKotor: '16000000.00', nilaiRefund: '8000000.00', omzetBersih: '8000000.00', klienBersih: '0.00' });
    const cRow = rAll.clients.find((c) => c.transactionId === f.transactionId);
    expect(cRow?.layananRefund).toHaveLength(1);
    expect(cRow?.layanan).toHaveLength(1);
  });

  it('Void tidak mengurangi Omzet Bersih (catatan Yulianti)', async () => {
    const f = await closedClient();
    await client.voidService(sql, accountLead(), f.svcA, 'salah input');
    const r = await salesReport(sql, finA(), { period: null, salespersonId: 'ZZ-RFSALES', source: null, campaignId: null });
    const row = r.rows.find((x) => x.salespersonId === 'ZZ-RFSALES');
    expect(row?.nilaiVoid).toBe('8000000.00');
    expect(row?.omzetBersih).toBe(row?.omzetKotor);
  });
});
