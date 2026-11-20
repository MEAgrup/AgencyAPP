/**
 * Instruksi + Due Date PER PIC pada Brief Creative (permintaan Boy, Creative —
 * disetujui pemilik 2026-11-19; `docs/decisions/2026-11-19-instruksi-due-date-per-pic.md`).
 *
 * - Unit: tanpa DB — validasi format, gerbang izin sebelum transaksi.
 * - Integrasi (service-role): tulis lewat batch assign & `setPicInstruksi`,
 *   audit append-only, fallback Due Date Brief, antrean PIC (`listMyAssets`),
 *   scoping `listPicInstruksi` di lapisan TS.
 * - RLS (`withClaims`): `brief_pic_instruksi_select` — staff hanya barisnya,
 *   Leader semua, staff lain nihil; dan Jadwal Produksi (`daySchedule`)
 *   menempelkan instruksi hanya yang memang boleh dilihat.
 *
 * Dilewati kalau `DATABASE_URL` tidak diset. Seluruh baris ber-namespace `ZPI`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bi, permission } from '@cdps/core';
import { createClient, withClaims, type Sql } from '@cdps/db';
import {
  AUDIT_PIC_INSTRUKSI_SET,
  createAssetBatch,
  ForbiddenError,
  listMyAssets,
  listPicInstruksi,
  MSG_DUE_DATE_TIDAK_VALID,
  MSG_INVALID_PIC,
  MSG_PIC_INSTRUKSI_BUTUH_PIC,
  MSG_PIC_INSTRUKSI_FORBIDDEN,
  setPicInstruksi,
  ValidationError,
  type Actor,
} from './creative';
import { daySchedule } from './dailyops';

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const LEAD = 'ZPI-LEAD';
const RIAN = 'ZPI-RIAN';
const DITA = 'ZPI-DITA';
const AM = 'ZPI-AM';
const CLI = 'CLI-ZPI-0001';
const SVC = 'SVC-ZPI-0001';
const BRF = 'BRF-ZPI-0001';
const BRF_LAMA = 'BRF-ZPI-0002'; // Brief "lama": tanpa instruksi per PIC sama sekali
const SLOT_RIAN = 'SLOT-ZPI-0001';
const SLOT_DITA = 'SLOT-ZPI-0002';
const TGL = '2026-11-20';

const actor = (employeeId: string, division: string, level: string): Actor => ({
  employeeId, divisi: division, role: permission.makeRole({ division, level }),
});
const lead = (): Actor => actor(LEAD, 'Creative', 'lead');
const rian = (): Actor => actor(RIAN, 'Creative', 'staff');
const dita = (): Actor => actor(DITA, 'Creative', 'staff');
const am = (): Actor => actor(AM, 'Account', 'staff');
const director = (): Actor => ({ employeeId: 'ZPI-DIR', divisi: 'Management', role: permission.makeRole({ director: true }) });
const od = (): Actor => ({ employeeId: 'ZPI-OD', divisi: 'Management', role: permission.makeRole({ od: true }) });

const claims = (o: { employeeId: string; division?: string; level?: string; director?: boolean }): string =>
  JSON.stringify({
    app_metadata: {
      employee_id: o.employeeId, division: o.division ?? '', level: o.level ?? '',
      od: false, director: o.director ?? false,
    },
  });

async function bersihkan(): Promise<void> {
  await sql`delete from brief_pic_instruksi where brief_id like 'BRF-ZPI-%'`;
  await sql`delete from assets where brief_id like 'BRF-ZPI-%'`;
}

beforeAll(async () => {
  if (!sql) return;
  for (const [id, division, level] of [
    [LEAD, 'Creative', 'lead'], [RIAN, 'Creative', 'staff'], [DITA, 'Creative', 'staff'], [AM, 'Account', 'staff'],
  ] as const) {
    const jab = `ZPI-${division}-${level}`;
    await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
      values (${division}, ${jab}, ${division}, ${level}, 'ZPI-TEST') on conflict (divisi, jabatan) do nothing`;
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${'Nama ' + id}, ${id + '@mea.test'}, ${division}, ${jab}, true, 'ZPI-TEST')
      on conflict (employee_id) do nothing`;
  }
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${CLI}, 'PIC', 'Toko ZPI', 'Bandung', 'link', 'Fashion', '0', '0', '0',
      ${AM}, ${AM}, now(), ${AM}, 'ZPI-TEST') on conflict (id) do nothing`;
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${SVC}, ${CLI}, 'MSV-X', 1, 'Svc', '10000000.00', 'rule', '[Briefed]', false, 'ZPI-TEST')
    on conflict (id) do nothing`;
  for (const id of [BRF, BRF_LAMA]) {
    await sql`
      insert into briefs (id, service_id, title, status, assigned_division, deliverable_type,
        quantity_target, priority, recurring, due_date, created_by)
      values (${id}, ${SVC}, ${'Brief ' + id}, '[To Do]', 'Creative', 'Product Video', 20, 'High', false,
        '2026-11-30', 'ZPI-TEST') on conflict (id) do nothing`;
  }
  for (const [id, pic] of [[SLOT_RIAN, RIAN], [SLOT_DITA, DITA]] as const) {
    await sql`
      insert into prod_slots (id, tanggal, client_id, studio_code, waktu_mulai, waktu_selesai,
                              assigned_pic, task_type, target_qty, created_by)
      values (${id}, ${TGL}, ${CLI}, 'KASUARI', '09:00', '12:00', ${pic}, 'Shoot', 5, ${LEAD})
      on conflict (id) do nothing`;
  }
});

beforeEach(async () => {
  if (URL) await bersihkan();
});

afterAll(async () => {
  if (!sql) return;
  await bersihkan();
  await sql`delete from prod_slots where id like 'SLOT-ZPI-%'`;
  await sql`delete from briefs where id like 'BRF-ZPI-%'`;
  await sql`delete from services where id like 'SVC-ZPI-%'`;
  await sql`delete from clients where id like 'CLI-ZPI-%'`;
  await sql`delete from employees where created_by = 'ZPI-TEST'`;
  await sql`delete from role_mappings where created_by = 'ZPI-TEST'`;
  await sql.end();
});

// ---------------------------------------------------------------------------
// Tanpa DB: semua penolakan ini terjadi SEBELUM transaksi dibuka.
// ---------------------------------------------------------------------------
describe('instruksi per PIC — validasi & izin (tanpa DB)', () => {
  const fakeSql = null as unknown as Sql;

  it('staff tidak boleh menulis instruksi PIC (403), lead divisi lain juga tidak', async () => {
    const input = { picEmployeeId: RIAN, instruksi: 'x', dueDate: null };
    await expect(setPicInstruksi(fakeSql, rian(), BRF, input)).rejects.toThrow(MSG_PIC_INSTRUKSI_FORBIDDEN);
    await expect(setPicInstruksi(fakeSql, am(), BRF, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setPicInstruksi(fakeSql, actor('ZPI-ADSL', 'Ads', 'lead'), BRF, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setPicInstruksi(fakeSql, od(), BRF, input)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('PIC kosong = data tidak lengkap; due date bukan tanggal = pesan format', async () => {
    await expect(setPicInstruksi(fakeSql, lead(), BRF, { picEmployeeId: ' ', instruksi: 'x', dueDate: null }))
      .rejects.toThrow(bi.INCOMPLETE_DATA);
    for (const bad of ['20-11-2026', '2026-02-30', 'besok']) {
      await expect(setPicInstruksi(fakeSql, lead(), BRF, { picEmployeeId: RIAN, instruksi: null, dueDate: bad }))
        .rejects.toThrow(MSG_DUE_DATE_TIDAK_VALID);
    }
  });

  it('batch: staff yang menyertakan instruksi ditolak; instruksi tanpa PIC ditolak', async () => {
    await expect(createAssetBatch(fakeSql, rian(), BRF, [{ quantity: 1, instruksi: 'catatan saya' }]))
      .rejects.toThrow(MSG_PIC_INSTRUKSI_FORBIDDEN);
    await expect(createAssetBatch(fakeSql, lead(), BRF, [{ quantity: 1, dueDate: '2026-11-21' }]))
      .rejects.toThrow(MSG_PIC_INSTRUKSI_BUTUH_PIC);
    await expect(createAssetBatch(fakeSql, lead(), BRF, [{ assignedPic: RIAN, quantity: 1, dueDate: 'x' }]))
      .rejects.toBeInstanceOf(ValidationError);
  });
});

// ---------------------------------------------------------------------------
// Service-role: tulis, fallback, audit, antrean PIC.
// ---------------------------------------------------------------------------
dDb('instruksi per PIC — tulis & baca (domain)', () => {
  it('Leader memberi tiap PIC instruksi + due date sendiri lewat baris Assign Team', async () => {
    const created = await createAssetBatch(sql, lead(), BRF, [
      { assignedPic: RIAN, quantity: 2, instruksi: 'Hook A, 3 variasi', dueDate: '2026-11-22' },
      { assignedPic: DITA, quantity: 1, instruksi: 'Hook B saja' }, // tanpa due date ⇒ ikut Brief
    ]);
    expect(created).toHaveLength(3);

    const semua = await listPicInstruksi(sql, lead(), BRF);
    expect(semua.map((r) => [r.picEmployeeId, r.instruksi, r.picDueDate, r.dueDate])).toEqual([
      [DITA, 'Hook B saja', null, '2026-11-30'], // fallback Due Date Brief
      [RIAN, 'Hook A, 3 variasi', '2026-11-22', '2026-11-22'],
    ]);
    expect(semua.every((r) => r.briefDueDate === '2026-11-30')).toBe(true);
  });

  it('assign tambahan TANPA instruksi tidak menghapus instruksi PIC yang sudah ada', async () => {
    await createAssetBatch(sql, lead(), BRF, [{ assignedPic: RIAN, quantity: 1, instruksi: 'Hook A', dueDate: '2026-11-22' }]);
    await createAssetBatch(sql, lead(), BRF, [{ assignedPic: RIAN, quantity: 1 }]);
    const [r] = await listPicInstruksi(sql, lead(), BRF);
    expect([r.instruksi, r.picDueDate]).toEqual(['Hook A', '2026-11-22']);
  });

  it('setPicInstruksi: revisi + kosongkan; setiap perubahan = satu baris audit before→after, tanpa duplikat', async () => {
    // audit_log append-only (tidak bisa dibersihkan) — hitung dari titik ini.
    const [{ m }] = await sql<{ m: string }[]>`select coalesce(max(id), 0)::text as m from audit_log`;
    await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: RIAN, instruksi: 'v1', dueDate: '2026-11-21' });
    await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: RIAN, instruksi: 'v1', dueDate: '2026-11-21' }); // sama
    const v2 = await setPicInstruksi(sql, director(), BRF, { picEmployeeId: RIAN, instruksi: '  v2  ', dueDate: null });
    expect([v2.instruksi, v2.picDueDate, v2.dueDate]).toEqual(['v2', null, '2026-11-30']);
    const kosong = await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: RIAN, instruksi: '', dueDate: '' });
    expect([kosong.instruksi, kosong.dueDate]).toEqual([null, '2026-11-30']);

    const audit = await sql<{ before_json: Record<string, unknown> | null; after_json: Record<string, unknown> }[]>`
      select before_json, after_json from audit_log
       where entity_type = 'brief' and entity_id = ${BRF} and action = ${AUDIT_PIC_INSTRUKSI_SET}
         and id > ${m}::bigint
       order by id`;
    expect(audit).toHaveLength(3); // v1, v2, kosong — penulisan ulang yang sama tidak tercatat
    expect(audit[0].before_json).toBeNull();
    expect(audit[1].before_json).toMatchObject({ pic: RIAN, instruksi: 'v1', due_date: '2026-11-21' });
    expect(audit[1].after_json).toMatchObject({ pic: RIAN, instruksi: 'v2', due_date: null });
  });

  it('riwayat immutable: baris audit instruksi PIC tidak bisa di-UPDATE/DELETE', async () => {
    await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: RIAN, instruksi: 'v1', dueDate: null });
    await expect(sql`update audit_log set action = 'x' where entity_id = ${BRF} and action = ${AUDIT_PIC_INSTRUKSI_SET}`)
      .rejects.toThrow();
    await expect(sql`delete from audit_log where entity_id = ${BRF} and action = ${AUDIT_PIC_INSTRUKSI_SET}`)
      .rejects.toThrow();
  });

  it('PIC harus staff Creative aktif', async () => {
    await expect(setPicInstruksi(sql, lead(), BRF, { picEmployeeId: AM, instruksi: 'x', dueDate: null }))
      .rejects.toThrow(MSG_INVALID_PIC);
  });

  it('listPicInstruksi: staff hanya melihat barisnya sendiri; Leader/AM/OD/Director semua', async () => {
    await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: RIAN, instruksi: 'untuk Rian', dueDate: null });
    await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: DITA, instruksi: 'untuk Dita', dueDate: null });
    expect((await listPicInstruksi(sql, rian(), BRF)).map((r) => r.instruksi)).toEqual(['untuk Rian']);
    expect((await listPicInstruksi(sql, dita(), BRF)).map((r) => r.instruksi)).toEqual(['untuk Dita']);
    for (const a of [lead(), am(), od(), director()]) {
      expect(await listPicInstruksi(sql, a, BRF)).toHaveLength(2);
    }
  });

  it('antrean PIC (listMyAssets): instruksi + due date milik PIC sendiri; Brief lama tetap pakai Due Date Brief', async () => {
    await createAssetBatch(sql, lead(), BRF, [
      { assignedPic: RIAN, quantity: 1, instruksi: 'Hook A', dueDate: '2026-11-22' },
      { assignedPic: DITA, quantity: 1, instruksi: 'Hook B', dueDate: '2026-11-25' },
    ]);
    await createAssetBatch(sql, lead(), BRF_LAMA, [{ assignedPic: RIAN, quantity: 1 }]);

    const mine = (await listMyAssets(sql, rian())).filter((a) => a.briefId.startsWith('BRF-ZPI-'));
    expect(mine.map((a) => [a.briefId, a.dueDate, a.picDueDate, a.briefDueDate, a.picInstruksi])).toEqual([
      [BRF, '2026-11-22', '2026-11-22', '2026-11-30', 'Hook A'], // due date PIC lebih awal ⇒ di atas
      [BRF_LAMA, '2026-11-30', null, '2026-11-30', null], // fallback
    ]);
    // Instruksi Dita tidak pernah bocor ke antrean Rian.
    expect(mine.some((a) => a.picInstruksi === 'Hook B')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// RLS — `withClaims` (SET LOCAL ROLE authenticated + klaim JWT sungguhan).
// ---------------------------------------------------------------------------
dDb('brief_pic_instruksi_select + Jadwal Produksi (RLS)', () => {
  const terlihat = async (c: Parameters<typeof claims>[0]): Promise<string[]> => {
    const rows = await withClaims(sql, claims(c), (tx) =>
      tx<{ pic_employee_id: string }[]>`
        select pic_employee_id from brief_pic_instruksi where brief_id = ${BRF} order by pic_employee_id`);
    return rows.map((r) => r.pic_employee_id);
  };

  beforeEach(async () => {
    await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: RIAN, instruksi: 'untuk Rian', dueDate: '2026-11-22' });
    await setPicInstruksi(sql, lead(), BRF, { picEmployeeId: DITA, instruksi: 'untuk Dita', dueDate: null });
  });

  it('staff hanya barisnya; Leader Creative, AM pemilik, Director semua; staff divisi lain nihil', async () => {
    expect(await terlihat({ employeeId: RIAN, division: 'Creative', level: 'staff' })).toEqual([RIAN]);
    expect(await terlihat({ employeeId: DITA, division: 'Creative', level: 'staff' })).toEqual([DITA]);
    expect(await terlihat({ employeeId: LEAD, division: 'Creative', level: 'lead' })).toEqual([DITA, RIAN]);
    expect(await terlihat({ employeeId: AM, division: 'Account', level: 'staff' })).toEqual([DITA, RIAN]);
    expect(await terlihat({ employeeId: 'ZPI-X', director: true })).toEqual([DITA, RIAN]);
    expect(await terlihat({ employeeId: 'ZPI-ADS', division: 'Ads', level: 'staff' })).toEqual([]);
    expect(await terlihat({ employeeId: 'ZPI-ADSL', division: 'Ads', level: 'lead' })).toEqual([]);
  });

  it('listPicInstruksi di bawah RLS (jalur route GET) — staff tetap hanya miliknya', async () => {
    const rows = await withClaims(sql, claims({ employeeId: RIAN, division: 'Creative', level: 'staff' }),
      (tx) => listPicInstruksi(tx, rian(), BRF));
    expect(rows.map((r) => r.picEmployeeId)).toEqual([RIAN]);
  });

  it('Jadwal Produksi: slot memuat instruksi PIC-nya (Brief klien yang sama); Leader melihat keduanya', async () => {
    const d = await withClaims(sql, claims({ employeeId: LEAD, division: 'Creative', level: 'lead' }),
      (tx) => daySchedule(tx, lead(), TGL));
    const slots = d.studios.flatMap((s) => s.slots).filter((s) => s.id.startsWith('SLOT-ZPI-'));
    const byId = new Map(slots.map((s) => [s.id, s.instruksiPic]));
    expect(byId.get(SLOT_RIAN)).toEqual([
      { briefId: BRF, briefTitle: `Brief ${BRF}`, instruksi: 'untuk Rian', dueDate: '2026-11-22', dueDateKhususPic: true },
    ]);
    expect(byId.get(SLOT_DITA)).toEqual([
      { briefId: BRF, briefTitle: `Brief ${BRF}`, instruksi: 'untuk Dita', dueDate: '2026-11-30', dueDateKhususPic: false },
    ]);
  });

  it('Jadwal Produksi: staff hanya melihat slot + instruksinya sendiri', async () => {
    const d = await withClaims(sql, claims({ employeeId: RIAN, division: 'Creative', level: 'staff' }),
      (tx) => daySchedule(tx, rian(), TGL));
    const slots = d.studios.flatMap((s) => s.slots).filter((s) => s.id.startsWith('SLOT-ZPI-'));
    expect(slots.map((s) => s.id)).toEqual([SLOT_RIAN]);
    expect(slots[0].instruksiPic.map((x) => x.instruksi)).toEqual(['untuk Rian']);
  });
});
