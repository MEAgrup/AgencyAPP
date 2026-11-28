/**
 * Payment History per klien (Yulianti 2026-11-25).
 *
 * - Unit (tanpa DB): gerbang role (baca / tulis / empat mata), ringkasan
 *   (hanya terverifikasi; alih jasa netral; refund mengurangi), jenisDasar.
 * - Integrasi (DATABASE_URL): riwayat DITURUNKAN dari data yang sudah ada —
 *   closing awal, verifikasi Finance, komisi, perpanjangan bertermin,
 *   cross-sell — plus siklus refund/alih jasa (input → verifikasi/tolak).
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { leads } from './index';
import { verifyPayment } from './finance';
import {
  canReadPaymentHistory,
  canVerifikasiPenyesuaian,
  canWritePenyesuaian,
  ConflictError,
  createPenyesuaian,
  ForbiddenError,
  jenisDasar,
  MSG_ALASAN_TOLAK,
  MSG_EMPAT_MATA,
  MSG_NOMINAL_TIDAK_VALID,
  paymentHistory,
  ringkasan,
  ValidationError,
  verifikasiPenyesuaian,
  type ClientOwners,
} from './paymenthistory';
import { executeRenewal, JENIS_BAYAR_KOMISI, JENIS_CROSS_SELL, JENIS_PERPANJANGAN, proposeRenewal } from './renewal';
import {
  close,
  markContacted,
  PAYMENT_SCHEME_LUNAS,
  PAYMENT_SCHEME_TERMIN,
  submitNegotiation,
  submitQualifiedForm,
  type Actor,
} from './sales';

const mk = (employeeId: string, division: string, level: 'staff' | 'lead' | '' = 'staff', extra: { od?: boolean; director?: boolean } = {}): Actor => ({
  employeeId, divisi: division,
  role: permission.makeRole({ division, level, ...extra }),
});
const budi = (): Actor => mk('ZZ-PHBUDI', 'Sales');
const andi = (): Actor => mk('ZZ-PHANDI', 'Sales');
const salesLead = (): Actor => mk('ZZ-PHSLEAD', 'Sales', 'lead');
const finA = (): Actor => mk('ZZ-PHFINA', 'Finance');
const finB = (): Actor => mk('ZZ-PHFINB', 'Finance', 'lead');
const am = (): Actor => mk('ZZ-PHAM', 'Account');
const accountLead = (): Actor => mk('ZZ-PHALEAD', 'Account', 'lead');
const creative = (): Actor => mk('ZZ-PHCR', 'Creative');
const od = (): Actor => mk('ZZ-PHOD', 'Management', 'staff', { od: true });
const director = (): Actor => mk('ZZ-PHDIR', 'Management', '', { director: true });

// ---------------------------------------------------------------------------
// Unit
// ---------------------------------------------------------------------------
describe('canReadPaymentHistory — cermin transactions_select', () => {
  const owners: ClientOwners = { salesPicId: 'ZZ-PHBUDI', assignedAmId: 'ZZ-PHAM', commissionPaymentPicId: 'ZZ-PHBUDI' };
  it('Sales staff hanya klien miliknya', () => {
    expect(canReadPaymentHistory(budi(), owners)).toBe(true);
    expect(canReadPaymentHistory(andi(), owners)).toBe(false);
  });
  it('Finance (staff/lead), Head Sales, Head Account, AM pemilik, OD, Director boleh', () => {
    for (const a of [finA(), finB(), salesLead(), accountLead(), am(), od(), director()]) {
      expect(canReadPaymentHistory(a, owners)).toBe(true);
    }
  });
  it('divisi lain (Creative) dan AM bukan pemilik ditolak', () => {
    expect(canReadPaymentHistory(creative(), owners)).toBe(false);
    expect(canReadPaymentHistory(mk('ZZ-PHAM2', 'Account'), owners)).toBe(false);
  });
});

describe('canWritePenyesuaian / canVerifikasiPenyesuaian', () => {
  it('hanya Finance (staff/lead) dan Director yang mencatat', () => {
    expect(canWritePenyesuaian(finA())).toBe(true);
    expect(canWritePenyesuaian(finB())).toBe(true);
    expect(canWritePenyesuaian(director())).toBe(true);
    for (const a of [budi(), salesLead(), am(), accountLead(), od()]) expect(canWritePenyesuaian(a)).toBe(false);
  });
  it('empat mata: penginput tidak bisa memverifikasi miliknya sendiri', () => {
    expect(canVerifikasiPenyesuaian(finA(), 'ZZ-PHFINA')).toBe(false);
    expect(canVerifikasiPenyesuaian(finB(), 'ZZ-PHFINA')).toBe(true);
    expect(canVerifikasiPenyesuaian(budi(), 'ZZ-PHFINA')).toBe(false);
  });
});

describe('ringkasan', () => {
  it('hanya terverifikasi; refund mengurangi; alih jasa netral', () => {
    const r = ringkasan([
      { jenis: 'awal', status: 'terverifikasi', nominal: '10000000.00' },
      { jenis: 'termin', status: 'terverifikasi', nominal: '2500000.00' },
      { jenis: 'komisi', status: 'menunggu', nominal: '999.00' },
      { jenis: 'refund', status: 'terverifikasi', nominal: '1500000.00' },
      { jenis: 'refund', status: 'ditolak', nominal: '7000000.00' },
      { jenis: 'alih_jasa', status: 'terverifikasi', nominal: '3000000.00' },
    ]);
    expect(r).toEqual({ totalPembayaran: '12500000.00', totalRefund: '1500000.00', totalBersih: '11000000.00' });
  });
  it('kosong = nol, bukan galat', () => {
    expect(ringkasan([])).toEqual({ totalPembayaran: '0.00', totalRefund: '0.00', totalBersih: '0.00' });
  });
});

describe('jenisDasar', () => {
  it('memetakan jenis renewal; tanpa RNW- = awal', () => {
    expect(jenisDasar(null)).toBe('awal');
    expect(jenisDasar('bayar_komisi')).toBe('komisi');
    expect(jenisDasar('perpanjangan')).toBe('perpanjangan');
    expect(jenisDasar('cross_sell')).toBe('cross_sell');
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
const uniquePhone = (): string => `0815${String(Date.now()).slice(-6)}${String(seq++).padStart(3, '0')}`;

async function seedService(id: string, price = '9000000.00'): Promise<string> {
  await sql`insert into master_services (id, created_by) values (${id}, 'ZZ-ADMIN')`;
  await sql`
    insert into master_service_versions
      (service_id, version_no, name, standard_price, commission_rule, active, effective_from, pricing_mode, created_by)
    values (${id}, 1, ${'Svc ' + id}, ${price}, '10% of standard price', true, '2020-01-01', 'flat', 'ZZ-ADMIN')`;
  return id;
}

async function seedKomisiService(id: string): Promise<string> {
  await sql`insert into master_services (id, created_by) values (${id}, 'ZZ-ADMIN')`;
  await sql`
    insert into master_service_versions
      (service_id, version_no, name, standard_price, commission_rule, active, effective_from,
       pricing_mode, durasi_bulan, qty_menambah, pengakuan, created_by)
    values (${id}, 1, 'Komisi', '0.00', 'flat Rp 0', true, '2020-01-01',
            'passthrough', NULL, 'volume', 'bulan_berikutnya', 'ZZ-ADMIN')`;
  return id;
}

async function closedClient(actor: Actor, svc: string): Promise<{ clientId: string; transactionId: string }> {
  const { attempt } = await leads.register(sql, actor, { leadName: 'Alpha History Co', phoneNumber: uniquePhone() });
  await markContacted(sql, actor, attempt.id);
  await submitQualifiedForm(sql, actor, attempt.id, {
    namaPic: 'Ibu Alpha', toko: 'Alpha History Co', kota: 'Bandung', linkToko: 'https://shopee/alpha',
    kategori: 'Fashion', platform: 'Shopee', gmvBaseline: '50000000', targetGmv: '80000000',
    services: [{ masterServiceId: svc, quantity: 1 }],
  });
  await submitNegotiation(sql, actor, attempt.id, [], true);
  const res = await close(sql, actor, attempt.id, {
    contractAttachment: 'https://drive/spk-test.pdf',
    catatanClosing: 'Catatan closing test',
    parties: { primarySalespersonId: actor.employeeId, allocations: [{ salespersonId: actor.employeeId, basisPoints: 10000 }] },
    paymentScheme: PAYMENT_SCHEME_LUNAS,
  });
  return { clientId: res.clientId, transactionId: res.transactionId };
}

afterAll(async () => {
  if (sql) await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`delete from client_payment_adjustments where created_by like 'ZZ-%'`;
  await sql`delete from renewal_proposal_lines where created_by like 'ZZ-%'`;
  await sql`delete from renewal_proposals where created_by like 'ZZ-%'`;
  await sql`delete from renewal_requests where created_by like 'ZZ-%'`;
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
  await sql`delete from prospect_attempt_nq_reasons where created_by like 'ZZ-%'`;
  await sql`delete from prospect_attempts where created_by like 'ZZ-%'`;
  await sql`delete from leads where created_by like 'ZZ-%'`;
  await sql`delete from master_service_versions where created_by like 'ZZ-%'`;
  await sql`delete from master_services where created_by like 'ZZ-%'`;
});

describeDb('paymentHistory — data lama tampil sebagai riwayat', () => {
  it('closing awal: menunggu → terverifikasi (Payment Intent lama tampil sebagai skema)', async () => {
    const svc = await seedService('MSV-ZZ-PH1');
    const { clientId, transactionId } = await closedClient(budi(), svc);

    let h = await paymentHistory(sql, budi(), clientId);
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]).toMatchObject({
      jenis: 'awal', status: 'menunggu', nominal: '9000000.00', transactionId, skema: PAYMENT_SCHEME_LUNAS,
      salesPicId: budi().employeeId,
    });
    expect(h.ringkasan.totalPembayaran).toBe('0.00');

    await verifyPayment(sql, finA(), { transactionId, amount: '9000000', receivedDate: '2026-11-20' });
    h = await paymentHistory(sql, budi(), clientId);
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]).toMatchObject({ jenis: 'awal', status: 'terverifikasi', tanggal: '2026-11-20', nominal: '9000000.00' });
    expect(h.ringkasan).toEqual({ totalPembayaran: '9000000.00', totalRefund: '0.00', totalBersih: '9000000.00' });
  });

  it('komisi, perpanjangan bertermin (termin ke-2 = termin), cross-sell — semuanya tercatat', async () => {
    const svc = await seedService('MSV-ZZ-PH2');
    const cross = await seedService('MSV-ZZ-PH2B', '3000000.00');
    const komisi = await seedKomisiService('MSV-ZZ-PH2K');
    const { clientId } = await closedClient(budi(), svc);
    const parties = { primarySalespersonId: budi().employeeId, allocations: [{ salespersonId: budi().employeeId, basisPoints: 10000 }] };
    const window = { durasiBulan: 12, tanggalMulai: '2026-12-01', tanggalAkhir: '2027-12-01' };

    const rk = await proposeRenewal(sql, budi(), clientId, JENIS_BAYAR_KOMISI, [{ masterServiceId: komisi, amount: '1250000' }], true);
    await executeRenewal(sql, budi(), rk.id, { parties: { primarySalespersonId: '', allocations: [] }, paymentScheme: PAYMENT_SCHEME_LUNAS });

    const rp = await proposeRenewal(sql, budi(), clientId, JENIS_PERPANJANGAN, [{ masterServiceId: svc }], true);
    const exP = await executeRenewal(sql, budi(), rp.id, {
      ...window, parties, paymentScheme: PAYMENT_SCHEME_TERMIN,
      installments: [{ amount: '4000000', dueDate: '2026-12-05' }, { amount: '5000000', dueDate: '2027-01-05' }],
    });
    const insts = await sql<{ id: string }[]>`
      select id from installments where transaction_id = ${exP.transactionId} order by installment_no`;
    await verifyPayment(sql, finA(), { transactionId: exP.transactionId, installmentId: insts[0].id, amount: '4000000', receivedDate: '2026-12-04' });

    const rc = await proposeRenewal(sql, budi(), clientId, JENIS_CROSS_SELL, [{ masterServiceId: cross }], true);
    await executeRenewal(sql, budi(), rc.id, { ...window, parties, paymentScheme: PAYMENT_SCHEME_LUNAS });

    const h = await paymentHistory(sql, finB(), clientId);
    const byTrx = h.rows.filter((r) => r.transactionId === exP.transactionId)
      .sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    expect(byTrx.map((r) => [r.jenis, r.status, r.nominal])).toEqual([
      ['perpanjangan', 'terverifikasi', '4000000.00'],
      ['termin', 'menunggu', '5000000.00'],
    ]);
    const jenis = new Set(h.rows.map((r) => r.jenis));
    for (const j of ['awal', 'komisi', 'perpanjangan', 'termin', 'cross_sell']) expect(jenis.has(j as never)).toBe(true);
    expect(h.rows.find((r) => r.jenis === 'komisi')).toMatchObject({ nominal: '1250000.00', status: 'menunggu' });
    expect(h.ringkasan.totalPembayaran).toBe('4000000.00');
  });

  it('Sales lain ditolak; Sales Lead & Finance boleh', async () => {
    const svc = await seedService('MSV-ZZ-PH3');
    const { clientId } = await closedClient(budi(), svc);
    await expect(paymentHistory(sql, andi(), clientId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(paymentHistory(sql, creative(), clientId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(paymentHistory(sql, salesLead(), clientId)).resolves.toBeTruthy();
    await expect(paymentHistory(sql, finA(), clientId)).resolves.toBeTruthy();
  });
});

describeDb('refund & alih jasa — input Finance, verifikasi Finance lain', () => {
  it('refund: menunggu (tidak menghitung) → terverifikasi (mengurangi Total Bersih)', async () => {
    const svc = await seedService('MSV-ZZ-PH4');
    const { clientId, transactionId } = await closedClient(budi(), svc);
    await verifyPayment(sql, finA(), { transactionId, amount: '9000000', receivedDate: '2026-11-20' });

    const p = await createPenyesuaian(sql, finA(), clientId, {
      jenis: 'refund', tanggal: '2026-11-25', nominal: '1500000', catatan: 'Refund sebagian — layanan batal',
    });
    expect(p.id).toMatch(/^PAD-\d{6}-\d{4}$/);
    let h = await paymentHistory(sql, budi(), clientId);
    expect(h.rows.find((r) => r.penyesuaianId === p.id)).toMatchObject({
      jenis: 'refund', status: 'menunggu', salesPicId: budi().employeeId, diinputOleh: finA().employeeId,
    });
    expect(h.ringkasan.totalRefund).toBe('0.00');

    await expect(verifikasiPenyesuaian(sql, finA(), p.id, 'terverifikasi')).rejects.toThrow(MSG_EMPAT_MATA);
    await verifikasiPenyesuaian(sql, finB(), p.id, 'terverifikasi');
    h = await paymentHistory(sql, budi(), clientId);
    expect(h.ringkasan).toEqual({ totalPembayaran: '9000000.00', totalRefund: '1500000.00', totalBersih: '7500000.00' });

    // Status hanya lewat sm_transition → ada baris audit transisi yang immutable.
    const audit = await sql<{ n: number }[]>`select count(*)::int as n from audit_log where entity_id = ${p.id}`;
    expect(audit[0].n).toBeGreaterThanOrEqual(2);
    await expect(verifikasiPenyesuaian(sql, finB(), p.id, 'ditolak', 'telat')).rejects.toBeInstanceOf(ConflictError);
  });

  it('alih jasa: tolak wajib alasan; tercatat ditolak dengan alasannya; total netral', async () => {
    const svc = await seedService('MSV-ZZ-PH5');
    const { clientId } = await closedClient(budi(), svc);
    const p = await createPenyesuaian(sql, finB(), clientId, {
      jenis: 'alih_jasa', tanggal: '2026-11-26', nominal: '2000000', catatan: 'Ads → KOL',
    });
    await expect(verifikasiPenyesuaian(sql, finA(), p.id, 'ditolak', '  ')).rejects.toThrow(MSG_ALASAN_TOLAK);
    await verifikasiPenyesuaian(sql, finA(), p.id, 'ditolak', 'bukti tidak cocok');
    const h = await paymentHistory(sql, finA(), clientId);
    expect(h.rows.find((r) => r.penyesuaianId === p.id)).toMatchObject({
      jenis: 'alih_jasa', status: 'ditolak', alasanTolak: 'bukti tidak cocok', diputusOleh: finA().employeeId,
    });
    expect(h.ringkasan.totalBersih).toBe('0.00');
  });

  it('Sales / Account tidak bisa mencatat; validasi isi', async () => {
    const svc = await seedService('MSV-ZZ-PH6');
    const { clientId } = await closedClient(budi(), svc);
    const ok = { jenis: 'refund', tanggal: '2026-11-25', nominal: '100000', catatan: 'x' };
    await expect(createPenyesuaian(sql, budi(), clientId, ok)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createPenyesuaian(sql, accountLead(), clientId, ok)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createPenyesuaian(sql, finA(), clientId, { ...ok, jenis: 'awal' })).rejects.toBeInstanceOf(ValidationError);
    await expect(createPenyesuaian(sql, finA(), clientId, { ...ok, catatan: ' ' })).rejects.toBeInstanceOf(ValidationError);
    await expect(createPenyesuaian(sql, finA(), clientId, { ...ok, nominal: '0' })).rejects.toThrow(MSG_NOMINAL_TIDAK_VALID);
    await expect(createPenyesuaian(sql, finA(), clientId, { ...ok, nominal: 'abc' })).rejects.toThrow(MSG_NOMINAL_TIDAK_VALID);
    const n = await sql<{ n: number }[]>`select count(*)::int as n from client_payment_adjustments where client_id = ${clientId}`;
    expect(n[0].n).toBe(0);
  });

  it('riwayat penyesuaian tidak bisa diubah lewat transisi ulang (terminal)', async () => {
    const svc = await seedService('MSV-ZZ-PH7');
    const { clientId } = await closedClient(budi(), svc);
    const p = await createPenyesuaian(sql, finA(), clientId, { jenis: 'refund', tanggal: '2026-11-25', nominal: '1', catatan: 'x' });
    await verifikasiPenyesuaian(sql, director(), p.id, 'ditolak', 'salah input');
    await expect(verifikasiPenyesuaian(sql, finB(), p.id, 'terverifikasi')).rejects.toBeInstanceOf(ConflictError);
  });
});
