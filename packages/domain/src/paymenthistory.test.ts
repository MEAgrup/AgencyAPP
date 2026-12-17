/**
 * Payment History per klien (Yulianti 2026-11-25).
 *
 * - Unit (tanpa DB): gerbang role (baca / tulis / empat mata), ringkasan
 *   (hanya terverifikasi; alih jasa netral; refund mengurangi), jenisDasar.
 * - Integrasi (DATABASE_URL): riwayat DITURUNKAN dari data yang sudah ada —
 *   closing awal, verifikasi Finance, komisi, perpanjangan bertermin,
 *   cross-sell — plus siklus refund/alih jasa (input → verifikasi/tolak).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { notification, permission } from '@cdps/core';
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
  klasifikasiJenisBridge,
  MSG_ALASAN_TOLAK,
  MSG_EMPAT_MATA,
  MSG_NOMINAL_TIDAK_VALID,
  paymentHistory,
  ringkasan,
  rowFromAtestasiMsdps,
  ValidationError,
  verifikatorIds,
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

const mk = (employeeId: string, division: string, level: 'staff' | 'lead' | 'spv' | '' = 'staff', extra: { od?: boolean; director?: boolean } = {}): Actor => ({
  employeeId, divisi: division,
  role: permission.makeRole({ division, level, ...extra }),
});
const budi = (): Actor => mk('ZZ-PHBUDI', 'Sales');
const andi = (): Actor => mk('ZZ-PHANDI', 'Sales');
const salesLead = (): Actor => mk('ZZ-PHSLEAD', 'Sales', 'spv');
const finA = (): Actor => mk('ZZ-PHFINA', 'Finance');
const finB = (): Actor => mk('ZZ-PHFINB', 'Finance', 'spv');
const am = (): Actor => mk('ZZ-PHAM', 'Account');
const accountLead = (): Actor => mk('ZZ-PHALEAD', 'Account', 'spv');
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

describe('ringkasan — baris Bridge MSDPS tidak dihitung', () => {
  it('terverifikasi oleh MSDPS tidak menambah Total Pembayaran', () => {
    expect(ringkasan([
      { jenis: 'awal', status: 'terverifikasi', nominal: '5000000.00', sumber: 'msdps' },
      { jenis: 'awal', status: 'terverifikasi', nominal: '1000000.00', sumber: 'cdps' },
      { jenis: 'awal', status: 'terverifikasi', nominal: null, sumber: 'msdps' },
    ]).totalPembayaran).toBe('1000000.00');
  });
});

describe('rowFromAtestasiMsdps', () => {
  const base = {
    id: '7', external_deal_code: 'DEAL-9', external_trx_ref: 'TRX-EXT-1', diverifikasi_pada: new Date('2026-10-02T03:00:00Z'),
    diverifikasi_oleh_external: 'BD Rina', dilaporkan_oleh: 'EMP-BRIDGE',
  };
  it('DP: nominal = terbayar saat diteruskan; catatan menyebut persen, total, dan bahwa pelunasan di MSDPS', () => {
    const r = rowFromAtestasiMsdps({ ...base, nilai: '15000000.00', persen: '30.0', nominal: '4500000.00' });
    expect(r).toMatchObject({
      key: 'CEB-7', jenis: 'awal', status: 'terverifikasi', sumber: 'msdps', nominal: '4500000.00',
      tanggal: '2026-10-02', salesPicId: 'EMP-BRIDGE', penyesuaianId: null, transactionId: null,
    });
    expect(r.catatan).toContain('DEAL-9');
    expect(r.catatan).toContain('30%');
    expect(r.catatan).toContain('Rp. 15.000.000,00');
    expect(r.catatan).toContain('hanya tercatat di MSDPS');
  });
  it('pra-0377 (tanpa snapshot): pakai nilai kontrak dan bilang begitu; tanpa keduanya: nominal null', () => {
    const a = rowFromAtestasiMsdps({ ...base, nilai: '9000000.00', persen: null, nominal: null });
    expect(a.nominal).toBe('9000000.00');
    expect(a.catatan).toContain('nilai kontrak');
    const b = rowFromAtestasiMsdps({ ...base, nilai: null, persen: null, nominal: null });
    expect(b.nominal).toBeNull();
  });
});

describe('rowFromAtestasiMsdps — jenis', () => {
  const base = {
    id: '7', external_deal_code: 'DEAL-9', external_trx_ref: 'TRX-EXT-1', diverifikasi_pada: new Date('2026-10-02T03:00:00Z'),
    diverifikasi_oleh_external: 'BD Rina', dilaporkan_oleh: 'EMP-BRIDGE', nilai: '1000000.00', persen: null, nominal: null,
  };
  it('default awal; jenis turunan dipakai apa adanya', () => {
    expect(rowFromAtestasiMsdps(base).jenis).toBe('awal');
    expect(rowFromAtestasiMsdps(base, 'perpanjangan').jenis).toBe('perpanjangan');
    expect(rowFromAtestasiMsdps(base, 'cross_sell').jenis).toBe('cross_sell');
  });
});

describe('klasifikasiJenisBridge — jenis baris MSDPS diturunkan dari urutan pembayaran', () => {
  const d = (s: string) => new Date(s);
  const ACC = 'MSV-ACCOUNT';
  const LIVE = 'MSV-LIVESTREAM';
  const ADS = 'MSV-ADS';

  it('order Bridge pertama (klien baru) = awal', () => {
    const r = klasifikasiJenisBridge([{ key: 'a', tanggal: d('2026-11-17T07:30:51Z'), id: '8', layanan: [ACC] }], null, []);
    expect(r.get('a')).toBe('awal');
  });

  it('Geprekin Aja: order ulang layanan sama = perpanjangan, order pertama tetap awal', () => {
    const r = klasifikasiJenisBridge([
      { key: '20', tanggal: d('2026-12-16T02:09:21Z'), id: '20', layanan: [ACC] },
      { key: '8', tanggal: d('2026-11-17T07:30:51Z'), id: '8', layanan: [ACC] },
    ], null, []);
    expect(r.get('8')).toBe('awal');
    expect(r.get('20')).toBe('perpanjangan');
  });

  it('Susu Mbok Darmi: tiga order, kontrak tumpang tindih, semua layanan sama → awal, perpanjangan, perpanjangan', () => {
    const r = klasifikasiJenisBridge([
      { key: '21', tanggal: d('2026-12-11T03:16:13Z'), id: '21', layanan: [ACC] },
      { key: '22', tanggal: d('2026-12-11T03:15:11Z'), id: '22', layanan: [ACC] },
      { key: '10', tanggal: d('2026-11-12T09:12:51Z'), id: '10', layanan: [ACC] },
    ], null, []);
    expect(r.get('10')).toBe('awal');
    expect(r.get('22')).toBe('perpanjangan');
    expect(r.get('21')).toBe('perpanjangan');
  });

  it('tanggal verifikasi sama persis: tie-break id (numerik, 9 < 10) — hanya yang terawal yang awal', () => {
    const same = d('2026-12-11T03:00:00Z');
    const r = klasifikasiJenisBridge([
      { key: '10', tanggal: same, id: '10', layanan: [ACC] },
      { key: '9', tanggal: same, id: '9', layanan: [ACC] },
    ], null, []);
    expect(r.get('9')).toBe('awal');
    expect(r.get('10')).toBe('perpanjangan');
    // deterministik terhadap urutan masukan
    const r2 = klasifikasiJenisBridge([
      { key: '9', tanggal: same, id: '9', layanan: [ACC] },
      { key: '10', tanggal: same, id: '10', layanan: [ACC] },
    ], null, []);
    expect([...r2.entries()].sort()).toEqual([...r.entries()].sort());
  });

  it('order ulang layanan BERBEDA = cross_sell', () => {
    const r = klasifikasiJenisBridge([
      { key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: [ACC] },
      { key: 'b', tanggal: d('2026-12-01T00:00:00Z'), id: '2', layanan: [LIVE] },
    ], null, []);
    expect(r.get('b')).toBe('cross_sell');
  });

  it('campuran layanan lama + baru = perpanjangan', () => {
    const r = klasifikasiJenisBridge([
      { key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: [ACC] },
      { key: 'b', tanggal: d('2026-12-01T00:00:00Z'), id: '2', layanan: [LIVE, ACC] },
    ], null, []);
    expect(r.get('b')).toBe('perpanjangan');
  });

  it('layanan dari order Bridge yang lebih awal ikut dikenal: A, lalu B (cross_sell), lalu B lagi (perpanjangan)', () => {
    const r = klasifikasiJenisBridge([
      { key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: [ACC] },
      { key: 'b', tanggal: d('2026-11-15T00:00:00Z'), id: '2', layanan: [LIVE] },
      { key: 'c', tanggal: d('2026-12-01T00:00:00Z'), id: '3', layanan: [LIVE] },
    ], null, []);
    expect([r.get('a'), r.get('b'), r.get('c')]).toEqual(['awal', 'cross_sell', 'perpanjangan']);
  });

  it('klien asal Sales: order Bridge pertama sesudah closing CDPS — layanan sama = perpanjangan, beda = cross_sell', () => {
    const closing = d('2026-10-01T00:00:00Z');
    const cdps = [{ masterServiceId: ADS, createdAt: closing }];
    const same = klasifikasiJenisBridge([{ key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: [ADS] }], closing, cdps);
    const beda = klasifikasiJenisBridge([{ key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: [ACC] }], closing, cdps);
    expect(same.get('a')).toBe('perpanjangan');
    expect(beda.get('a')).toBe('cross_sell');
  });

  it('layanan CDPS yang lahir SESUDAH order Bridge tidak dihitung sebagai layanan sebelumnya', () => {
    const r = klasifikasiJenisBridge(
      [{ key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: [ACC] }],
      d('2026-10-01T00:00:00Z'),
      [{ masterServiceId: ACC, createdAt: d('2026-12-01T00:00:00Z') }, { masterServiceId: ADS, createdAt: d('2026-10-01T00:00:00Z') }],
    );
    expect(r.get('a')).toBe('cross_sell');
  });

  it('Bridge lebih awal daripada transaksi CDPS = tetap awal', () => {
    const r = klasifikasiJenisBridge(
      [{ key: 'a', tanggal: d('2026-10-01T00:00:00Z'), id: '1', layanan: [ACC] }],
      d('2026-11-01T00:00:00Z'),
      [],
    );
    expect(r.get('a')).toBe('awal');
  });

  it('layanan tak terhubung / kosong, atau layanan sebelumnya tak diketahui, tapi ada pembayaran sebelumnya = perpanjangan (bukan awal)', () => {
    const tak = klasifikasiJenisBridge([
      { key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: [ACC] },
      { key: 'b', tanggal: d('2026-12-01T00:00:00Z'), id: '2', layanan: null },
      { key: 'c', tanggal: d('2026-12-02T00:00:00Z'), id: '3', layanan: [] },
    ], null, []);
    expect([tak.get('a'), tak.get('b'), tak.get('c')]).toEqual(['awal', 'perpanjangan', 'perpanjangan']);
    // order pertama tanpa metadata layanan lalu order kedua: sebelumnya tak diketahui
    const x = klasifikasiJenisBridge([
      { key: 'a', tanggal: d('2026-11-01T00:00:00Z'), id: '1', layanan: null },
      { key: 'b', tanggal: d('2026-12-01T00:00:00Z'), id: '2', layanan: [ACC] },
    ], null, []);
    expect([x.get('a'), x.get('b')]).toEqual(['awal', 'perpanjangan']);
    // klien Sales dengan transaksi CDPS tapi tanpa data layanan
    const y = klasifikasiJenisBridge([{ key: 'a', tanggal: d('2026-12-01T00:00:00Z'), id: '1', layanan: [ACC] }], d('2026-10-01T00:00:00Z'), []);
    expect(y.get('a')).toBe('perpanjangan');
  });

  it('tanpa baris = peta kosong', () => {
    expect(klasifikasiJenisBridge([], null, []).size).toBe(0);
  });
});

describe('jenisDasar', () => {
  it('memetakan jenis renewal; tanpa RNW- = awal', () => {
    expect(jenisDasar(null)).toBe('awal');
    expect(jenisDasar('bayar_komisi')).toBe('komisi');
    expect(jenisDasar('perpanjangan')).toBe('perpanjangan');
    expect(jenisDasar('cross_sell')).toBe('cross_sell');
  });
  it('regresi: jenis transaksi CDPS-native tidak berubah (RNW- lain/tidak dikenal tetap awal)', () => {
    expect(jenisDasar('jenis_lain')).toBe('awal');
    expect(jenisDasar('')).toBe('awal');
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

/** Karyawan uji: dua Finance aktif (staff + head), satu Finance NONAKTIF, satu Sales. */
const EMP = [
  ['ZZ-PHFINA', 'Finance', 'Finance Staff', true],
  ['ZZ-PHFINB', 'Finance', 'Finance Head', true],
  ['ZZ-PHFINX', 'Finance', 'Finance Staff', false],
  ['ZZ-PHBUDI', 'Sales', 'Sales Executive', true],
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
  await sql`alter table client_external_billing disable trigger trg_client_external_billing_frozen`;
  await sql`delete from client_external_billing where dilaporkan_oleh like 'ZZ-PH%'`;
  await sql`alter table client_external_billing enable trigger trg_client_external_billing_frozen`;
  await sql`delete from employees where employee_id like 'ZZ-PH%' and created_by = 'ZZ-TEST'`;
  await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`alter table client_external_billing disable trigger trg_client_external_billing_frozen`;
  await sql`delete from client_external_billing where dilaporkan_oleh like 'ZZ-PH%'`;
  await sql`alter table client_external_billing enable trigger trg_client_external_billing_frozen`;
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

describeDb('notifikasi refund / alih jasa menunggu verifikasi (butir f)', () => {
  const EVENT = notification.EVENTS.PenyesuaianMenungguVerifikasi;
  const notifs = (padId: string) => sql<{ recipient_employee_id: string; read_at: Date | null; deep_link: string }[]>`
    select recipient_employee_id, read_at, deep_link from notifications
     where entity_type = 'payment_adjustment' and entity_id = ${padId} and event_type = ${EVENT}
     order by recipient_employee_id`;

  it('verifikator = Finance aktif (staff+lead) + Director; Finance nonaktif & Sales tidak', async () => {
    const ids = await verifikatorIds(sql);
    expect(ids).toEqual(expect.arrayContaining(['ZZ-PHFINA', 'ZZ-PHFINB']));
    expect(ids).not.toContain('ZZ-PHFINX');
    expect(ids).not.toContain('ZZ-PHBUDI');
    const dirs = await sql<{ employee_id: string }[]>`
      select r.employee_id from employee_layered_roles r join employees e on e.employee_id = r.employee_id
       where r.role = 'director' and r.enabled and e.status_aktif`;
    for (const d of dirs) expect(ids).toContain(d.employee_id);
  });

  it('input → bell ke Finance lain + Director, TIDAK ke penginput; diputus → semua tertandai terbaca', async () => {
    const svc = await seedService('MSV-ZZ-PH8');
    const { clientId } = await closedClient(budi(), svc);
    const p = await createPenyesuaian(sql, finA(), clientId, {
      jenis: 'refund', tanggal: '2026-11-25', nominal: '250000', catatan: 'Refund ongkir',
    });

    let rows = await notifs(p.id);
    const penerima = rows.map((r) => r.recipient_employee_id);
    expect(penerima).toContain('ZZ-PHFINB');
    expect(penerima).not.toContain('ZZ-PHFINA'); // penginput
    expect(penerima).not.toContain('ZZ-PHFINX'); // nonaktif
    expect(penerima).not.toContain('ZZ-PHBUDI'); // Sales
    expect(rows.every((r) => r.read_at === null)).toBe(true);
    expect(rows[0].deep_link).toBe(`/clients/${clientId}`);

    await verifikasiPenyesuaian(sql, finB(), p.id, 'ditolak', 'dobel input');
    rows = await notifs(p.id);
    expect(rows.length).toBe(penerima.length); // tidak ada yang dihapus
    expect(rows.every((r) => r.read_at !== null)).toBe(true);
  });

  it('input yang gagal validasi tidak memancarkan notifikasi', async () => {
    const svc = await seedService('MSV-ZZ-PH9');
    const { clientId } = await closedClient(budi(), svc);
    const before = await sql<{ n: number }[]>`select count(*)::int as n from notifications where event_type = ${EVENT}`;
    await expect(createPenyesuaian(sql, finA(), clientId, { jenis: 'refund', tanggal: '2026-11-25', nominal: '0', catatan: 'x' }))
      .rejects.toBeInstanceOf(ValidationError);
    const after = await sql<{ n: number }[]>`select count(*)::int as n from notifications where event_type = ${EVENT}`;
    expect(after[0].n).toBe(before[0].n);
  });
});

describeDb('klien Bridge MEAGO — atestasi MSDPS tampil read-only (butir d)', () => {
  it('baris awal ber-sumber msdps muncul, tidak dihitung di total, tanpa tombol verifikasi', async () => {
    const svc = await seedService('MSV-ZZ-PH10');
    const { clientId } = await closedClient(budi(), svc);
    await sql`
      insert into client_external_billing
        (client_id, sumber, external_deal_code, external_trx_ref, bentuk_kerjasama, nilai,
         diverifikasi_pada, diverifikasi_oleh_external, dilaporkan_oleh,
         persen_terbayar_saat_diteruskan, nominal_terbayar_saat_diteruskan)
      values (${clientId}, 'meago', 'DEAL-ZZ-1', 'MSDPS-TRX-1', 'Berbayar', 15000000,
              '2026-10-02T03:00:00Z', 'BD Rina', 'ZZ-PHFINA', 30, 4500000)`;

    const h = await paymentHistory(sql, finA(), clientId);
    const m = h.rows.filter((r) => r.sumber === 'msdps');
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ jenis: 'awal', status: 'terverifikasi', nominal: '4500000.00', tanggal: '2026-10-02', penyesuaianId: null });
    expect(h.ringkasan.totalPembayaran).toBe('0.00');
    // Gerbang baca yang sama: Sales lain tetap ditolak.
    await expect(paymentHistory(sql, andi(), clientId)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('klien Bridge MEAGO — jenis diturunkan (perpanjangan / cross-sell)', () => {
  async function ceb(clientId: string, deal: string, at: string) {
    await sql`
      insert into client_external_billing
        (client_id, sumber, external_deal_code, external_trx_ref, bentuk_kerjasama, nilai,
         diverifikasi_pada, diverifikasi_oleh_external, dilaporkan_oleh, persen_terbayar_saat_diteruskan, nominal_terbayar_saat_diteruskan)
      values (${clientId}, 'meago', ${deal}, ${'TRX-' + deal}, 'Berbayar', 1000000, ${at}, 'BD', 'ZZ-PHFINA', 100, 1000000)`;
  }
  async function bridgeContract(clientId: string, deal: string, masterServiceId: string, n: number) {
    const ctr = `CTR-ZZ-PH${n}`;
    await sql`
      insert into contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, catatan, created_by)
      values (${ctr}, ${clientId}, 1, '2026-12-01', '2027-01-01', ${'Bridge MSDPS — ' + deal}, 'ZZ-PHFINA')`;
    await sql`
      insert into services (id, client_id, contract_id, master_service_id, master_version_no, name, standard_price, commission_rule,
                            status, requires_strategy_plan, sumber, created_by)
      values (${'SVC-ZZ-PH' + n}, ${clientId}, ${ctr}, ${masterServiceId}, 1, 'Bridge', 0, 'flat Rp 0', '[Awaiting Onboarding]', false, 'meago', 'ZZ-PHFINA')`;
  }

  it('klien Sales yang lalu menerima order Bridge: layanan sama = perpanjangan, layanan lain = cross_sell; transaksi CDPS tidak berubah', async () => {
    const svc = await seedService('MSV-ZZ-PH20');
    const svcLain = await seedService('MSV-ZZ-PH21');
    const { clientId } = await closedClient(budi(), svc);
    // Closing CDPS terjadi "sekarang"; order Bridge diverifikasi sesudahnya (tahun 2100).
    const mulai = '2100-01-01T00:00:00Z';
    const lalu = '2100-02-01T00:00:00Z';
    await ceb(clientId, 'DEAL-ZZ-A', mulai);
    await bridgeContract(clientId, 'DEAL-ZZ-A', svc, 1);
    await ceb(clientId, 'DEAL-ZZ-B', lalu);
    await bridgeContract(clientId, 'DEAL-ZZ-B', svcLain, 2);

    const h = await paymentHistory(sql, finA(), clientId);
    const m = h.rows.filter((r) => r.sumber === 'msdps').sort((a, b) => a.key.localeCompare(b.key));
    const jenis = Object.fromEntries(m.map((r) => [(r.catatan ?? '').match(/DEAL-ZZ-[AB]/)?.[0] ?? '', r.jenis]));
    expect(jenis).toEqual({ 'DEAL-ZZ-A': 'perpanjangan', 'DEAL-ZZ-B': 'cross_sell' });
    // regresi: baris CDPS tetap jenis dasarnya
    expect(h.rows.filter((r) => r.sumber === 'cdps').every((r) => r.jenis === 'awal' || r.jenis === 'termin')).toBe(true);
  });

  it('Bridge lebih awal dari transaksi CDPS: order pertama awal, order ulang layanan sama perpanjangan', async () => {
    const svc = await seedService('MSV-ZZ-PH22');
    const { clientId } = await closedClient(budi(), svc);
    // Order Bridge diverifikasi jauh SEBELUM closing CDPS (tahun 2000) → order pertama = awal.
    await ceb(clientId, 'DEAL-ZZ-C', '2000-01-01T00:00:00Z');
    await bridgeContract(clientId, 'DEAL-ZZ-C', svc, 3);
    await ceb(clientId, 'DEAL-ZZ-D', '2000-02-01T00:00:00Z');
    await bridgeContract(clientId, 'DEAL-ZZ-D', svc, 4);
    const h = await paymentHistory(sql, finA(), clientId);
    const per = Object.fromEntries(h.rows.filter((r) => r.sumber === 'msdps').map((r) => [(r.catatan ?? '').match(/DEAL-ZZ-[CD]/)?.[0] ?? '', r.jenis]));
    expect(per).toEqual({ 'DEAL-ZZ-C': 'awal', 'DEAL-ZZ-D': 'perpanjangan' });
  });
});
