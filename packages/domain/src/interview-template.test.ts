/**
 * Template pertanyaan Interview per jenis jasa — tes domain.
 *
 *  - Unit: tabel kebenaran izin (Head of Account / Director menulis; staf
 *    Account / OD membaca; Sales & divisi lain ditolak).
 *  - Integrasi (DATABASE_URL): seed default per jenis jasa baru, tambah / ubah /
 *    nonaktif / urutkan, larangan nonaktif field skor, immutability kunci +
 *    larangan DELETE, audit per tulis, RLS default-deny untuk `authenticated`,
 *    form per layanan klien (dua layanan → dua grup, layanan void tersaring), dan
 *    jawaban lama tetap terbaca sesudah pertanyaannya dinonaktifkan.
 */
import { interview as iv, permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { afterAll, describe, expect, it } from 'vitest';
import type { Actor } from './account';
import * as interview from './interview';
import * as tpl from './interview-template';

const actor = (employeeId: string, division: string, level: string, extra: { od?: boolean; director?: boolean } = {}): Actor => ({
  employeeId,
  divisi: division,
  role: permission.makeRole({ division, level, od: extra.od, director: extra.director }),
});

const AM = actor('EMP-0001', 'Account', 'staff');
const AM_LAIN = actor('EMP-0002', 'Account', 'staff');
const HEAD_ACC = actor('EMP-0003', 'Account', 'lead');
const OD = actor('EMP-0004', '', 'staff', { od: true });
const DIRECTOR = actor('EMP-0005', '', 'staff', { director: true });
const SALES = actor('EMP-0006', 'Sales', 'staff');
const SALES_LEAD = actor('EMP-0007', 'Sales', 'lead');
const CREATIVE_LEAD = actor('EMP-0008', 'Creative', 'lead');

describe('interview-template permission predicates', () => {
  it('canManageTemplate: Head of Account + Director saja', () => {
    expect(tpl.canManageTemplate(HEAD_ACC)).toBe(true);
    expect(tpl.canManageTemplate(DIRECTOR)).toBe(true);
    for (const a of [AM, OD, SALES, SALES_LEAD, CREATIVE_LEAD]) expect(tpl.canManageTemplate(a)).toBe(false);
  });

  it('canReadTemplate: divisi Account + OD + Director; bukan Sales/divisi lain', () => {
    for (const a of [AM, AM_LAIN, HEAD_ACC, OD, DIRECTOR]) expect(tpl.canReadTemplate(a)).toBe(true);
    for (const a of [SALES, SALES_LEAD, CREATIVE_LEAD]) expect(tpl.canReadTemplate(a)).toBe(false);
  });
});

// --- Integrasi ---------------------------------------------------------------

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const MSV_A = 'MSV-ZZT-0001';
const MSV_B = 'MSV-ZZT-0002';
const CLI = 'CLI-ZZT-0001';
const SVC_A = 'SVC-ZZT-0001';
const SVC_B = 'SVC-ZZT-0002';
const SVC_VOID = 'SVC-ZZT-0003';

afterAll(async () => {
  if (!sql) return;
  await sql`alter table interview_flag disable trigger trg_flag_frozen`;
  try {
    await sql`delete from interview where client_id = ${CLI}`;
  } finally {
    await sql`alter table interview_flag enable trigger trg_flag_frozen`;
  }
  await sql`delete from services where client_id = ${CLI}`;
  await sql`delete from clients where id = ${CLI}`;
  // Cascade dari master_services adalah satu-satunya jalur hapus template.
  await sql`delete from master_services where id in ${sql([MSV_A, MSV_B])}`;
  await sql.end();
});

async function seedMaster(id: string): Promise<void> {
  await sql`insert into master_services (id, created_by) values (${id}, 'SYSTEM') on conflict (id) do nothing`;
}

async function seedService(id: string, masterId: string, name: string, status = '[Awaiting Onboarding]'): Promise<void> {
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule, status, created_by)
    values (${id}, ${CLI}, ${masterId}, 1, ${name}, 0, 'flat:0', ${status}, 'SYSTEM')
    on conflict (id) do nothing`;
}

dDb('interview-template (integration)', () => {
  it('jenis jasa baru lahir dengan 24 pertanyaan default; 15 field skor terkunci', async () => {
    await seedMaster(MSV_A);
    await seedMaster(MSV_B);
    const rows = await tpl.listTemplate(sql, AM, MSV_A);
    expect(rows).toHaveLength(24);
    expect(rows.every((r) => r.aktif)).toBe(true);
    const terkunci = rows.filter((r) => r.terkunci).map((r) => r.fieldKey).sort();
    expect(terkunci).toEqual([...iv.SCORED_FIELD_KEYS].sort());
    expect(rows.every((r) => r.terkunci === r.scored)).toBe(true);
    // Urutan katalog lama dipertahankan.
    expect(rows[0].fieldKey).toBe('B1-4');
    expect(rows[rows.length - 1].fieldKey).toBe('B7-5');
  });

  it('menolak baca untuk Sales dan tulis untuk staf Account / OD', async () => {
    await expect(tpl.listTemplate(sql, SALES, MSV_A)).rejects.toThrow(tpl.MSG_FORBIDDEN_READ);
    const input = { masterServiceId: MSV_A, section: 'B5', label: 'X', tipe: 'teks' };
    await expect(tpl.createPertanyaan(sql, AM, input)).rejects.toThrow(tpl.MSG_FORBIDDEN);
    await expect(tpl.createPertanyaan(sql, OD, input)).rejects.toThrow(tpl.MSG_FORBIDDEN);
  });

  it('validasi wajib-isi sebelum kunci di-mint', async () => {
    const [{ before }] = await sql<{ before: string }[]>`select last_value::text as before from interview_pertanyaan_kustom_seq`;
    for (const bad of [
      { masterServiceId: MSV_A, section: 'B5', label: '   ', tipe: 'teks' },
      { masterServiceId: MSV_A, section: 'B99', label: 'Ok', tipe: 'teks' },
      { masterServiceId: MSV_A, section: 'B5', label: 'Ok', tipe: 'enum' },
      { masterServiceId: '', section: 'B5', label: 'Ok', tipe: 'teks' },
    ]) {
      await expect(tpl.createPertanyaan(sql, HEAD_ACC, bad)).rejects.toThrow(tpl.MSG_INCOMPLETE);
    }
    const [{ after }] = await sql<{ after: string }[]>`select last_value::text as after from interview_pertanyaan_kustom_seq`;
    expect(after).toBe(before);
  });

  it('Head of Account menambah, mengubah, menonaktifkan, dan mengurutkan — semua ter-audit', async () => {
    // audit_log immutable — baris dari run sebelumnya tetap ada, jadi saring per waktu.
    const [{ mulai }] = await sql<{ mulai: Date }[]>`select clock_timestamp() as mulai`;
    const q = await tpl.createPertanyaan(sql, HEAD_ACC, {
      masterServiceId: MSV_A, section: 'B5', label: 'Kompetitor utama di Shopee', tipe: 'teks', hint: '  ',
    });
    expect(q.fieldKey).toMatch(/^Q-\d+$/);
    expect(q.hint).toBeNull();
    expect(q.terkunci).toBe(false);
    const list = await tpl.listTemplate(sql, HEAD_ACC, MSV_A);
    expect(list[list.length - 1].id).toBe(q.id); // ditaruh paling akhir
    // Jenis jasa lain tidak ikut berubah.
    expect(await tpl.listTemplate(sql, HEAD_ACC, MSV_B)).toHaveLength(24);

    const ubah = await tpl.updatePertanyaan(sql, DIRECTOR, q.id, { label: 'Kompetitor utama (Shopee/TikTok)', hint: 'Sebut 3' });
    expect(ubah.label).toBe('Kompetitor utama (Shopee/TikTok)');
    expect(ubah.hint).toBe('Sebut 3');

    const off = await tpl.updatePertanyaan(sql, HEAD_ACC, q.id, { aktif: false });
    expect(off.aktif).toBe(false);

    // Pindahkan pertanyaan kustom ke posisi pertama.
    const ids = list.map((r) => r.id).filter((i) => i !== q.id);
    const reordered = await tpl.reorderTemplate(sql, HEAD_ACC, MSV_A, [q.id, ...ids]);
    expect(reordered[0].id).toBe(q.id);

    const audit = await sql<{ action: string }[]>`
      select action from audit_log
       where entity_type = 'interview_pertanyaan_template'
         and (entity_id = ${String(q.id)} or entity_id = ${MSV_A})
         and created_at >= ${mulai}
       order by id`;
    expect(audit.map((a) => a.action)).toEqual(['create', 'update', 'deactivate', 'reorder']);
  });

  it('field skor tidak bisa dinonaktifkan; urutan basi ditolak', async () => {
    const rows = await tpl.listTemplate(sql, HEAD_ACC, MSV_A);
    const skor = rows.find((r) => r.fieldKey === 'B2-7')!;
    await expect(tpl.updatePertanyaan(sql, HEAD_ACC, skor.id, { aktif: false })).rejects.toThrow(tpl.MSG_TERKUNCI);
    // Label field skor tetap boleh diganti.
    const relabel = await tpl.updatePertanyaan(sql, HEAD_ACC, skor.id, { label: 'Margin bersih setelah semua biaya (%)' });
    expect(relabel.label).toBe('Margin bersih setelah semua biaya (%)');
    // DB adalah kunci kedua.
    await expect(sql`update interview_pertanyaan_template set aktif = false where id = ${skor.id}`).rejects.toThrow(/ck_itv_tpl_terkunci_aktif/);

    await expect(tpl.reorderTemplate(sql, HEAD_ACC, MSV_A, rows.slice(1).map((r) => r.id))).rejects.toThrow(tpl.MSG_URUTAN_TIDAK_SAH);
    await expect(tpl.reorderTemplate(sql, HEAD_ACC, MSV_A, [rows[0].id, ...rows.map((r) => r.id)])).rejects.toThrow(tpl.MSG_URUTAN_TIDAK_SAH);
  });

  it('kunci/bagian/tipe immutable dan DELETE langsung diblok trigger', async () => {
    const [row] = await sql<{ id: string }[]>`select id from interview_pertanyaan_template where master_service_id = ${MSV_A} and field_key = 'B7-9'`;
    await expect(sql`update interview_pertanyaan_template set field_key = 'B7-99' where id = ${row.id}`).rejects.toThrow(/tidak dapat diubah/);
    await expect(sql`update interview_pertanyaan_template set section = 'B5' where id = ${row.id}`).rejects.toThrow(/tidak dapat diubah/);
    await expect(sql`delete from interview_pertanyaan_template where id = ${row.id}`).rejects.toThrow(/tidak dapat dihapus/);
  });

  it('RLS default-deny: authenticated tidak bisa membaca tabel langsung', async () => {
    const [r] = await sql<{ sel: boolean; ins: boolean; anon: boolean; rls: boolean }[]>`
      select has_table_privilege('authenticated', 'public.interview_pertanyaan_template', 'select') as sel,
             has_table_privilege('authenticated', 'public.interview_pertanyaan_template', 'insert') as ins,
             has_table_privilege('anon', 'public.interview_pertanyaan_template', 'select') as anon,
             (select relrowsecurity from pg_class where oid = 'public.interview_pertanyaan_template'::regclass) as rls`;
    expect(r).toEqual({ sel: false, ins: false, anon: false, rls: true });
  });

  it('form interview: satu grup per layanan klien (layanan interview duluan, void tersaring); jawaban lama tetap terbaca', async () => {
    await sql`
      insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
                           sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
      values (${CLI}, 'PIC', 'Toko', 'Bandung', 'https://t.example', 'Fashion', 0, 0,
              'EMP-0006', 'EMP-0006', 'EMP-0001', 'EMP-0001')
      on conflict (id) do nothing`;
    await seedService(SVC_A, MSV_A, 'Full Management Shopee');
    await seedService(SVC_B, MSV_B, 'TikTok Ads');
    await seedService(SVC_VOID, MSV_B, 'Dibatalkan', '[Cancelled — Service Voided]');

    const detail = await interview.createInterview(sql, AM, { clientId: CLI, serviceId: SVC_B });
    const id = detail.interview.id;

    // Jawaban untuk pertanyaan kustom sebelum dinonaktifkan… (ia sudah nonaktif dari
    // tes sebelumnya — buat satu lagi yang aktif lalu nonaktifkan setelah dijawab).
    const q = await tpl.createPertanyaan(sql, HEAD_ACC, { masterServiceId: MSV_B, section: 'B8', label: 'Budget iklan TikTok per bulan', tipe: 'money' });
    await interview.saveAnswers(sql, AM, id, [
      { section: 'B8', fieldKey: q.fieldKey, nilaiUang: 500_000_000n },
      { section: 'B7', fieldKey: 'B7-9', nilaiTeks: 'Akses TikTok Seller Center' },
    ]);

    const groups = await tpl.getInterviewForm(sql, AM, id);
    expect(groups.map((g) => g.serviceId)).toEqual([SVC_B, SVC_A]);
    expect(groups[0].utama).toBe(true);
    expect(groups[0].pertanyaan.filter((p) => p.aktif).map((p) => p.fieldKey)).toContain(q.fieldKey);
    // Pertanyaan kustom MSV_A yang dinonaktifkan ikut terkirim (untuk label
    // jawaban lama) tapi bertanda nonaktif — form tidak menanyakannya.
    const kustomA = groups[1].pertanyaan.filter((p) => p.fieldKey.startsWith('Q-'));
    expect(kustomA.length).toBeGreaterThan(0);
    expect(kustomA.every((p) => !p.aktif)).toBe(true);

    await tpl.updatePertanyaan(sql, HEAD_ACC, q.id, { aktif: false });
    const after = await tpl.getInterviewForm(sql, AM, id);
    expect(after[0].pertanyaan.filter((p) => p.aktif).map((p) => p.fieldKey)).not.toContain(q.fieldKey);
    expect(after[0].pertanyaan.find((p) => p.fieldKey === q.fieldKey)?.label).toBe('Budget iklan TikTok per bulan');
    // Jawaban lama tetap ada di record interview.
    const d = await interview.getInterview(sql, AM, id);
    expect(d.answers.find((a) => a.fieldKey === q.fieldKey)?.nilaiUang).toBe('500000000');

    // Gerbang baca = gerbang interview.
    await expect(tpl.getInterviewForm(sql, AM_LAIN, id)).rejects.toThrow(/akses/);
    await expect(tpl.getInterviewForm(sql, SALES, id)).rejects.toThrow(/akses/);
    expect(await tpl.getInterviewForm(sql, OD, id)).toHaveLength(2);
  });
});
