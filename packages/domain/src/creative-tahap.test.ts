/**
 * PR-B — tugas tahap Creative per output (keputusan 2026-11-24-creative-tahap-tugas).
 *
 * - Unit: `edgeForAksi` (tahap mana punya QC/approval), `canTahapAksi` per role
 *   (PIC, Leader, Content Strategist bukan pembuat, AM pemilik, OD, Director).
 * - Integrasi: assign/reassign + riwayat, peran PIC per tahap, alur script
 *   (submit → QC CS → approval AM → selesai), revisi wajib catatan, posting wajib
 *   link publikasi, editing = aset (status turunan), handover, overview, imutabilitas
 *   riwayat reassign.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { createAsset, qcAksiBatch } from './creative';
import { setPeranPic } from './creative-qc';
import {
  aksiTahapBatch,
  assignTahap,
  canTahapAksi,
  creativeOverview,
  edgeForAksi,
  listHandover,
  listTahapTugas,
  MSG_APPROVAL_SCRIPT_FORBIDDEN,
  MSG_ASSIGN_TAHAP_FORBIDDEN,
  MSG_BUKAN_PIC_TUGAS,
  MSG_CATATAN_TAHAP_WAJIB,
  MSG_EDITING_LEWAT_ASET,
  MSG_LINK_PUBLIKASI_WAJIB,
  MSG_PIC_PERAN_TIDAK_SESUAI,
  MSG_QC_SCRIPT_FORBIDDEN,
  MSG_TAHAP_READ_FORBIDDEN,
  ST_MENUNGGU_AM,
  ST_MENUNGGU_QC,
  ST_REVISI,
  ST_SEDANG,
  ST_SELESAI,
  type TahapGateCtx,
} from './creative-tahap';
import type { Actor } from './creative';
import { startAsset, submitAsset } from './task';

const mk = (id: string, division: string, level: string): Actor => ({
  employeeId: id, divisi: division, role: permission.makeRole({ division, level }),
});
const cc = () => mk('ZZ-TCC', 'Creative', 'staff');
const cs = () => mk('ZZ-TCS', 'Creative', 'staff');
const smo = () => mk('ZZ-TSMO', 'Creative', 'staff');
const lead = () => mk('ZZ-TLEAD', 'Creative', 'lead');
const am = () => mk('ZZ-TAM', 'Account', 'staff');
const od = (): Actor => ({ employeeId: 'ZZ-TOD', divisi: 'Management', role: permission.makeRole({ od: true }) });
const director = (): Actor => ({ employeeId: 'ZZ-TDIR', divisi: 'Management', role: permission.makeRole({ director: true }) });

describe('edgeForAksi — tahap mana yang ber-QC', () => {
  it('script: submit → QC → approval AM; shooting/posting/idea: submit → selesai; guideline: QC = approval Leader', () => {
    expect(edgeForAksi('submit', 'script')?.to).toBe(ST_MENUNGGU_QC);
    expect(edgeForAksi('qc_lolos', 'script')?.to).toBe(ST_MENUNGGU_AM);
    expect(edgeForAksi('am_approve', 'script')?.to).toBe(ST_SELESAI);
    for (const t of ['shooting', 'posting', 'content_idea'] as const) {
      expect(edgeForAksi('submit', t)?.to).toBe(ST_SELESAI);
      expect(edgeForAksi('qc_lolos', t)).toBeNull();
    }
    expect(edgeForAksi('qc_lolos', 'content_guideline')?.to).toBe(ST_SELESAI);
    expect(edgeForAksi('am_approve', 'content_guideline')).toBeNull();
    expect(edgeForAksi('mulai', 'editing')).toBeNull();
  });
});

describe('canTahapAksi — izin per role', () => {
  const ctx = (o: Partial<TahapGateCtx> = {}): TahapGateCtx =>
    ({ tahap: 'script', status: ST_SEDANG, pic: 'ZZ-TCC', ownerAm: 'ZZ-TAM', peranAktor: [], ...o });
  it('PIC/Leader/Director mengerjakan; staff lain & OD tidak', () => {
    expect(canTahapAksi(cc(), 'submit', ctx())).toBeNull();
    expect(canTahapAksi(lead(), 'submit', ctx())).toBeNull();
    expect(canTahapAksi(director(), 'submit', ctx())).toBeNull();
    expect(canTahapAksi(smo(), 'submit', ctx())).toBe(MSG_BUKAN_PIC_TUGAS);
    expect(canTahapAksi(od(), 'submit', ctx())).toBe(MSG_BUKAN_PIC_TUGAS);
  });
  it('QC script: Content Strategist yang BUKAN pembuat; bukan AM', () => {
    expect(canTahapAksi(cs(), 'qc_lolos', ctx({ peranAktor: ['content_strategist'] }))).toBeNull();
    expect(canTahapAksi(cs(), 'qc_lolos', ctx({ pic: 'ZZ-TCS', peranAktor: ['content_strategist'] }))).toBe(MSG_QC_SCRIPT_FORBIDDEN);
    expect(canTahapAksi(am(), 'qc_lolos', ctx())).toBe(MSG_QC_SCRIPT_FORBIDDEN);
  });
  it('approval script: AM pemilik / Director saja', () => {
    expect(canTahapAksi(am(), 'am_approve', ctx())).toBeNull();
    expect(canTahapAksi(mk('ZZ-X', 'Account', 'staff'), 'am_approve', ctx())).toBe(MSG_APPROVAL_SCRIPT_FORBIDDEN);
    expect(canTahapAksi(lead(), 'am_approve', ctx())).toBe(MSG_APPROVAL_SCRIPT_FORBIDDEN);
  });
  it('editing selalu lewat aset', () => {
    expect(canTahapAksi(director(), 'mulai', ctx({ tahap: 'editing' }))).toBe(MSG_EDITING_LEWAT_ASET);
  });
});

// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);
let seq = 0;
const uid = (p: string): string => `${p}-ZZT-${Date.now() % 100000}-${seq++}`;

async function reg(id: string, division: string, level: string): Promise<void> {
  const jab = `ZZT-${division}-${level}-${id}`;
  await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${id}, ${id + '@mea.id'}, ${division}, ${jab}, true, 'ZZ-TEST') on conflict (employee_id) do nothing`;
  await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
    values (${division}, ${jab}, ${division}, ${level}, 'ZZ-TEST') on conflict (divisi, jabatan) do nothing`;
}

async function setup(qty: number): Promise<{ briefId: string; ids: string[] }> {
  await reg('ZZ-TCC', 'Creative', 'staff');
  await reg('ZZ-TCC2', 'Creative', 'staff');
  await reg('ZZ-TCS', 'Creative', 'staff');
  await reg('ZZ-TSMO', 'Creative', 'staff');
  await reg('ZZ-TLEAD', 'Creative', 'lead');
  await setPeranPic(sql, director(), 'ZZ-TCC', ['content_creator']);
  await setPeranPic(sql, director(), 'ZZ-TCC2', ['content_creator']);
  await setPeranPic(sql, director(), 'ZZ-TCS', ['content_strategist']);
  await setPeranPic(sql, director(), 'ZZ-TSMO', ['smo']);
  const cli = uid('CLI'); const svc = uid('SVC'); const briefId = uid('BRF');
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${cli}, 'PIC', ${'Toko ' + cli}, 'Bandung', 'link', 'Fashion', '0', '0', '0.00', 'ZZ-BUDI', 'ZZ-BUDI', now(), 'ZZ-TAM', 'ZZ-TEST')`;
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${svc}, ${cli}, 'MSV-X', 1, 'Svc', '0', 'rule', '[Briefed]', false, 'ZZ-TEST')`;
  await sql`
    insert into briefs (id, service_id, title, status, assigned_division, deliverable_type, quantity_target, priority, recurring, due_date, created_by)
    values (${briefId}, ${svc}, 'Brief Tahap', '[To Do]', 'Creative', 'Product Video', ${qty}, 'High', false, '2020-01-01', 'ZZ-TEST')`;
  const ids: string[] = [];
  for (let i = 1; i <= qty; i++) ids.push((await createAsset(sql, lead(), briefId, { sequenceNo: i })).id);
  return { briefId, ids };
}

const tugasOf = async (briefId: string, tahap: string) =>
  (await listTahapTugas(sql, director(), { briefId })).filter((t) => t.tahap === tahap);

afterAll(async () => {
  if (!sql) return;
  await sql`delete from creative_tahap_tugas where brief_id like 'BRF-ZZT-%'`;
  await sql`delete from assets where brief_id like 'BRF-ZZT-%'`;
  await sql`delete from briefs where id like 'BRF-ZZT-%'`;
  await sql`delete from services where id like 'SVC-ZZT-%'`;
  await sql`delete from clients where id like 'CLI-ZZT-%'`;
  await sql`delete from creative_peran_pic where employee_id like 'ZZ-T%'`;
  await sql.end();
});

describeDb('tugas tahap Creative (PR-B)', () => {
  it('Leader menugaskan PIC berbeda per tahap; peran divalidasi; staff tidak bisa menugaskan', async () => {
    const { briefId, ids } = await setup(2);
    await expect(assignTahap(sql, cc(), briefId, { tahap: 'script', assetIds: ids, picEmployeeId: 'ZZ-TCC' }))
      .rejects.toThrow(MSG_ASSIGN_TAHAP_FORBIDDEN);
    await expect(assignTahap(sql, lead(), briefId, { tahap: 'shooting', assetIds: ids, picEmployeeId: 'ZZ-TSMO' }))
      .rejects.toThrow(MSG_PIC_PERAN_TIDAK_SESUAI);
    const g = await assignTahap(sql, lead(), briefId, { tahap: 'content_guideline', assetIds: [], picEmployeeId: 'ZZ-TCS' });
    expect(g).toHaveLength(1);
    expect(g[0].id).toMatch(/^CTT-\d{6}-\d{4}$/);
    const s = await assignTahap(sql, lead(), briefId, { tahap: 'script', assetIds: ids, picEmployeeId: 'ZZ-TCC', instruksi: 'hook 3 detik' });
    expect(s.map((t) => t.picEmployeeId)).toEqual(['ZZ-TCC', 'ZZ-TCC']);
    expect(s[0].referensiTugasId).toBe(g[0].id); // script otomatis merujuk guideline
    expect(s[0].overdue).toBe(true); // due efektif = due Brief 2020-01-01
    // Antrean PIC langsung berisi tugasnya.
    expect((await listTahapTugas(sql, cc(), { saya: true })).map((t) => t.id)).toEqual(expect.arrayContaining(s.map((t) => t.id)));
    const n = await sql<{ n: string }[]>`select count(*) as n from notifications where recipient_employee_id='ZZ-TCC' and event_type='m7.tahap.ditugaskan' and entity_id=${briefId}`;
    expect(Number(n[0].n)).toBe(1);
  });

  it('ganti PIC menyimpan riwayat (audit tahap_tugas.reassign, immutable) tanpa baris baru', async () => {
    const { briefId, ids } = await setup(1);
    const [t] = await assignTahap(sql, lead(), briefId, { tahap: 'script', assetIds: ids, picEmployeeId: 'ZZ-TCC', instruksi: 'awal' });
    const [t2] = await assignTahap(sql, lead(), briefId, { tahap: 'script', assetIds: ids, picEmployeeId: 'ZZ-TCC2' });
    expect(t2.id).toBe(t.id);
    expect(t2.picEmployeeId).toBe('ZZ-TCC2');
    expect(t2.instruksi).toBe('awal'); // kunci tak dikirim = tidak disentuh
    const log = await sql<{ id: string; before_json: { pic: string }; after_json: { pic: string } }[]>`
      select id, before_json, after_json from audit_log where entity_type='creative_tahap_tugas' and entity_id=${t.id} and action='tahap_tugas.reassign'`;
    expect(log.map((l) => [l.before_json.pic, l.after_json.pic])).toEqual([['ZZ-TCC', 'ZZ-TCC2']]);
    await expect(sql`update audit_log set action = 'x' where id = ${log[0].id}`).rejects.toThrow();
  });

  it('alur script: submit (link wajib) → QC CS → approval AM → selesai → muncul di handover Shooting', async () => {
    const { briefId, ids } = await setup(1);
    const [t] = await assignTahap(sql, lead(), briefId, { tahap: 'script', assetIds: ids, picEmployeeId: 'ZZ-TCC' });
    await aksiTahapBatch(sql, cc(), 'mulai', [{ tugasId: t.id }]);
    const tanpaLink = await aksiTahapBatch(sql, cc(), 'submit', [{ tugasId: t.id }]);
    expect(tanpaLink.applied).toBe(0);
    await aksiTahapBatch(sql, cc(), 'submit', [{ tugasId: t.id, outputLink: 'https://docs/script1' }]);
    expect((await tugasOf(briefId, 'script'))[0].statusEfektif).toBe(ST_MENUNGGU_QC);
    // AM belum boleh; CS yang bukan pembuat boleh.
    expect((await aksiTahapBatch(sql, am(), 'qc_lolos', [{ tugasId: t.id }])).rejections[0].reason).toBe(MSG_QC_SCRIPT_FORBIDDEN);
    const tanpaCatatan = await aksiTahapBatch(sql, cs(), 'qc_revisi', [{ tugasId: t.id }]);
    expect(tanpaCatatan.rejections[0].reason).toBe(MSG_CATATAN_TAHAP_WAJIB);
    await aksiTahapBatch(sql, cs(), 'qc_revisi', [{ tugasId: t.id, catatan: 'CTA kurang jelas' }]);
    const rev = (await tugasOf(briefId, 'script'))[0];
    expect(rev.statusEfektif).toBe(ST_REVISI);
    expect(rev.catatanTerakhir).toBe('CTA kurang jelas');
    await aksiTahapBatch(sql, cc(), 'kerjakan_ulang', [{ tugasId: t.id }]);
    await aksiTahapBatch(sql, cc(), 'submit', [{ tugasId: t.id, outputLink: 'https://docs/script2' }]);
    await aksiTahapBatch(sql, cs(), 'qc_lolos', [{ tugasId: t.id }]);
    expect((await tugasOf(briefId, 'script'))[0].statusEfektif).toBe(ST_MENUNGGU_AM);
    await aksiTahapBatch(sql, am(), 'am_approve', [{ tugasId: t.id }]);
    expect((await tugasOf(briefId, 'script'))[0].statusEfektif).toBe(ST_SELESAI);
    const h = await listHandover(sql, lead());
    const item = h.perluShooting.find((x) => x.assetId === ids[0]);
    expect(item?.linkReferensi).toBe('https://docs/script2');
    expect(h.perluScript.find((x) => x.assetId === ids[0])).toBeUndefined();
    await expect(listHandover(sql, cc())).rejects.toThrow(MSG_TAHAP_READ_FORBIDDEN);
  });

  it('shooting → editing (= aset, status turunan) → posting wajib link publikasi', async () => {
    const { briefId, ids } = await setup(1);
    const [sh] = await assignTahap(sql, lead(), briefId, { tahap: 'shooting', assetIds: ids, picEmployeeId: 'ZZ-TCC' });
    await aksiTahapBatch(sql, cc(), 'mulai', [{ tugasId: sh.id }]);
    await aksiTahapBatch(sql, cc(), 'submit', [{ tugasId: sh.id, outputLink: 'https://drive/footage' }]);
    expect((await tugasOf(briefId, 'shooting'))[0].statusEfektif).toBe(ST_SELESAI);
    expect((await listHandover(sql, lead())).perluEditing.find((x) => x.assetId === ids[0])?.linkReferensi).toBe('https://drive/footage');

    const [ed] = await assignTahap(sql, lead(), briefId, { tahap: 'editing', assetIds: ids, picEmployeeId: 'ZZ-TCC2' });
    expect(ed.referensiTugasId).toBe(sh.id);
    const asset = await sql<{ assigned_pic: string }[]>`select assigned_pic from assets where id = ${ids[0]}`;
    expect(asset[0].assigned_pic).toBe('ZZ-TCC2'); // PIC editing = PIC aset
    expect((await aksiTahapBatch(sql, cc(), 'mulai', [{ tugasId: ed.id }])).rejections[0].reason).toBe(MSG_EDITING_LEWAT_ASET);
    await startAsset(sql, mk('ZZ-TCC2', 'Creative', 'staff'), ids[0]);
    await submitAsset(sql, mk('ZZ-TCC2', 'Creative', 'staff'), ids[0], 'https://drive/final');
    expect((await tugasOf(briefId, 'editing'))[0].statusEfektif).toBe(ST_MENUNGGU_QC);

    // Aset disetujui (rantai PR-A) → editing selesai → handover Posting.
    // Rantai PR-A (diuji penuh di creative-qc.test.ts): Leader cadangan QC, AM approve.
    await qcAksiBatch(sql, lead(), briefId, 'smo_lolos', [{ assetId: ids[0] }]);
    await qcAksiBatch(sql, am(), briefId, 'am_approve', [{ assetId: ids[0] }]);
    expect((await tugasOf(briefId, 'editing'))[0].statusEfektif).toBe(ST_SELESAI);
    expect((await listHandover(sql, lead())).perluPosting.find((x) => x.assetId === ids[0])?.linkReferensi).toBe('https://drive/final');

    const [po] = await assignTahap(sql, lead(), briefId, { tahap: 'posting', assetIds: ids, picEmployeeId: 'ZZ-TSMO' });
    await aksiTahapBatch(sql, smo(), 'mulai', [{ tugasId: po.id }]);
    expect((await aksiTahapBatch(sql, smo(), 'submit', [{ tugasId: po.id }])).rejections[0].reason).toBe(MSG_LINK_PUBLIKASI_WAJIB);
    await aksiTahapBatch(sql, smo(), 'submit', [{ tugasId: po.id, outputLink: 'https://tiktok.com/@x/video/1' }]);
    expect((await tugasOf(briefId, 'posting'))[0].statusEfektif).toBe(ST_SELESAI);
    // DB juga menolak [Selesai] tanpa link (CHECK).
    await expect(sql`update creative_tahap_tugas set output_link = null where id = ${po.id}`).rejects.toThrow();
  });

  it('scope baca: PIC melihat miliknya, SMO melihat posting/idea, CS melihat script/guideline, OD/Leader semua', async () => {
    const { briefId, ids } = await setup(1);
    await assignTahap(sql, lead(), briefId, { tahap: 'script', assetIds: ids, picEmployeeId: 'ZZ-TCC' });
    await assignTahap(sql, lead(), briefId, { tahap: 'content_idea', assetIds: [], picEmployeeId: 'ZZ-TSMO' });
    const tahapDari = async (a: Actor) => (await listTahapTugas(sql, a, { briefId })).map((t) => t.tahap).sort();
    expect(await tahapDari(cc())).toEqual(['script']);
    expect(await tahapDari(cs())).toEqual(['script']);
    expect(await tahapDari(smo())).toEqual(['content_idea']);
    expect(await tahapDari(mk('ZZ-TCC2', 'Creative', 'staff'))).toEqual([]);
    expect(await tahapDari(od())).toEqual(['content_idea', 'script']);
    expect(await tahapDari(am())).toEqual(['content_idea', 'script']); // AM pemilik klien
  });

  it('overview: angka diturunkan saat baca, termasuk overdue & workload per PIC', async () => {
    const { briefId, ids } = await setup(1);
    await assignTahap(sql, lead(), briefId, { tahap: 'script', assetIds: ids, picEmployeeId: 'ZZ-TCC' });
    const o = await creativeOverview(sql, lead());
    expect(o.ringkasan.total).toBeGreaterThan(0);
    expect(o.ringkasan.overdue).toBeGreaterThan(0);
    expect(o.workload.find((w) => w.picEmployeeId === 'ZZ-TCC')?.belum).toBeGreaterThan(0);
    expect(o.bottleneck.script).toBeGreaterThan(0);
    await expect(creativeOverview(sql, cc())).rejects.toThrow(MSG_TAHAP_READ_FORBIDDEN);
    expect((await creativeOverview(sql, od())).hariIni).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
