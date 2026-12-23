/**
 * Keputusan 2026-12-23 — penerima notifikasi level atasan dihitung dari peran
 * berlapis (`employee_layered_roles`, `lead_team_members`,
 * `spv_divisi_tambahan`), bukan dari `role_mappings.level`.
 *
 * Setiap tes jalan di transaksi yang di-rollback dan memakai nama divisi
 * `ZZN-*` sendiri, supaya karyawan dari suite lain tidak ikut jadi penerima dan
 * tidak ada yang tertinggal (baris `notifications` tidak bisa dihapus).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { notification } from '@cdps/core';
import { createClient, executors, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import { atasanDivisi, leadTimDari } from './atasan';

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);
afterAll(async () => {
  if (sql) await sql.end();
});

async function inRollback(fn: (tx: TransactionSql) => Promise<void>): Promise<void> {
  class Rollback extends Error {}
  await sql.begin(async (tx) => {
    await fn(tx as TransactionSql);
    throw new Rollback();
  }).catch((e) => {
    if (!(e instanceof Rollback)) throw e;
  });
}

const A = 'ZZN-Acc';
const K = 'ZZN-Kol';
const S = 'ZZN-Stream'; // divisi tanpa SPV
const SPV = 'ZZN-SPV';
const SPV_X = 'ZZN-SPVX'; // SPV divisi A, merangkap K
const LEAD = 'ZZN-LEAD'; // Lead divisi A; tim = AM + KOLOR (lintas divisi)
const LEAD_KOSONG = 'ZZN-LEAD0'; // Lead divisi K tanpa anggota tim
const LEAD_S = 'ZZN-LEADS'; // satu-satunya Lead divisi S, dari JABATAN
const AM = 'ZZN-AM';
const AM_LUAR = 'ZZN-AM2'; // AM tanpa Lead
const KOLOR = 'ZZN-KOLOR';

/** Meniru bentuk produksi 2026-12-23: semua jabatan `staff` kecuali satu. */
async function seed(tx: Queryable): Promise<void> {
  await tx`
    insert into role_mappings (divisi, jabatan, division, level, created_by) values
      ('ZZN', 'A', ${A}, 'staff', 'ZZN'), ('ZZN', 'K', ${K}, 'staff', 'ZZN'), ('ZZN', 'SL', ${S}, 'lead', 'ZZN')`;
  for (const [id, jabatan] of [
    [SPV, 'A'], [SPV_X, 'A'], [LEAD, 'A'], [AM, 'A'], [AM_LUAR, 'A'],
    [LEAD_KOSONG, 'K'], [KOLOR, 'K'], [LEAD_S, 'SL'],
  ]) {
    await tx`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${id}, ${`${id}@zz.local`}, 'ZZN', ${jabatan}, true, 'ZZN')`;
  }
  await tx`
    insert into employee_layered_roles (employee_id, role, enabled, created_by) values
      (${SPV}, 'spv', true, 'ZZN'), (${SPV_X}, 'spv', true, 'ZZN'),
      (${LEAD}, 'lead', true, 'ZZN'), (${LEAD_KOSONG}, 'lead', true, 'ZZN')`;
  await tx`insert into spv_divisi_tambahan (employee_id, divisi, created_by) values (${SPV_X}, ${K}, 'ZZN')`;
  await tx`
    insert into lead_team_members (lead_employee_id, member_employee_id, created_by) values
      (${LEAD}, ${AM}, 'ZZN'), (${LEAD}, ${KOLOR}, 'ZZN')`;
}

const kirim = (
  tx: Queryable, event: notification.EventType, actor: string, division: string, explicitRecipients: string[] = [],
): Promise<string[]> =>
  notification.emit(executors(tx).notify, { event, entityType: 'zzn', entityId: 'ZZN-1', actor, division, explicitRecipients });

const DIAJUKAN = notification.EVENTS.StrategiDiajukan; // leadsOfDivision
const SIAP_TERBIT = notification.EVENTS.PdtLaporanSiapTerbit; // explicitOrLeads
const PENGINGAT = [
  notification.EVENTS.RekapMingguanBelumDikonfirmasi,
  notification.EVENTS.CatatanDivisiBelumDiisi,
  notification.EVENTS.BookingJatuhTempo,
];

describeDb('penerima atasan (notify_emit)', () => {
  it('SPV divisi menerima walau tidak ada jabatan ber-level lead (bug sejak 14 Sep 2026)', () =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, DIAJUKAN, AM_LUAR, A)).toEqual([SPV, SPV_X]);
    }));

  it('SPV divisi tambahan diperlakukan seperti SPV divisi itu; yang nonaktif tidak', () =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, DIAJUKAN, AM_LUAR, K)).toEqual([SPV_X]);
      await tx`update spv_divisi_tambahan set aktif = false where employee_id = ${SPV_X}`;
      expect(await atasanDivisi(tx, K)).toEqual([LEAD_KOSONG]); // K kini tanpa SPV → cadangan
    }));

  it('Lead ikut bila AKTOR anggota timnya', () =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, DIAJUKAN, AM, A)).toEqual([LEAD, SPV, SPV_X]);
    }));

  it('Lead ikut bila PENERIMA EKSPLISIT anggota timnya, lintas divisi', () =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, SIAP_TERBIT, 'SISTEM', K, [KOLOR])).toEqual([KOLOR, LEAD, SPV_X]);
      expect(await kirim(tx, SIAP_TERBIT, 'SISTEM', K, [AM_LUAR])).toEqual([AM_LUAR, SPV_X]);
    }));

  it('Lead tanpa anggota terlibat tidak menerima; keanggotaan nonaktif tidak dihitung', () =>
    inRollback(async (tx) => {
      await seed(tx);
      await tx`update lead_team_members set aktif = false where member_employee_id = ${AM}`;
      expect(await kirim(tx, DIAJUKAN, AM, A)).toEqual([SPV, SPV_X]);
      expect(await leadTimDari(tx, [AM])).toEqual([]);
      expect(await leadTimDari(tx, [KOLOR, ''])).toEqual([LEAD]);
      expect(await leadTimDari(tx, [''])).toEqual([]);
    }));

  it('SPV yang masih punya baris tim dihitung sebagai SPV saja, bukan Lead', () =>
    inRollback(async (tx) => {
      await seed(tx);
      await tx`insert into lead_team_members (lead_employee_id, member_employee_id, created_by) values (${SPV}, ${KOLOR}, 'ZZN')`;
      expect(await leadTimDari(tx, [KOLOR])).toEqual([LEAD]);
    }));

  it('divisi tanpa SPV: Lead divisinya menjadi cadangan', () =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, DIAJUKAN, AM_LUAR, S)).toEqual([LEAD_S]);
    }));

  it('SPV atau Lead yang nonaktif, dan peran yang dimatikan, tidak menerima', () =>
    inRollback(async (tx) => {
      await seed(tx);
      await tx`update employees set status_aktif = false where employee_id in (${SPV}, ${LEAD})`;
      await tx`update employee_layered_roles set enabled = false where employee_id = ${SPV_X}`;
      expect(await kirim(tx, DIAJUKAN, AM, A)).toEqual([]);
    }));

  it('aktor tidak menerima kejadiannya sendiri', () =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, DIAJUKAN, SPV, A)).toEqual([SPV_X]);
    }));

  it.each(PENGINGAT)('pengingat massal %s: tanpa SPV, tetap ke PIC/AM, Lead tim, dan Lead cadangan', (event) =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, event, 'SISTEM', A, [AM])).toEqual([AM, LEAD]);
      expect(await kirim(tx, event, 'SISTEM', K, [AM_LUAR])).toEqual([AM_LUAR]);
      expect(await kirim(tx, event, 'SISTEM', S, [AM_LUAR])).toEqual([AM_LUAR, LEAD_S]);
    }));

  it('divisi kosong dan resolver explicit tidak pernah naik ke atasan', () =>
    inRollback(async (tx) => {
      await seed(tx);
      expect(await kirim(tx, SIAP_TERBIT, 'SISTEM', '', [AM])).toEqual([AM]);
      expect(await kirim(tx, notification.EVENTS.StrategiDikembalikan, 'SISTEM', A, [AM])).toEqual([AM]);
    }));

  it('fungsi penerima dan notify_emit tidak bisa dipanggil anon/authenticated', async () => {
    const rows = await sql<{ f: string; r: string; ok: boolean }[]>`
      select f, r, has_function_privilege(r, f, 'execute') as ok
        from unnest(array['private.penerima_atasan(text,text[],boolean)', 'private.lead_tim_dari(text[])',
                          'public.notify_emit(text,text,text,text,text,text,text[],boolean)']) f,
             unnest(array['anon', 'authenticated', 'service_role']) r`;
    expect(rows.filter((x) => x.ok).map((x) => x.r)).toEqual(['service_role', 'service_role', 'service_role']);
  });
});
