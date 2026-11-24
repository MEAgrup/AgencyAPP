/**
 * PR-A — rantai QC aset Creative: SMO → AM → (opsional) Store Operation.
 * Keputusan: docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md
 *
 * - Unit: tabel izin `canQcAksi` per role (SMO, staff biasa, Leader, AM pemilik,
 *   AM lain, Store Ops, OD, Director), `qcPosisiError`, `verdictForQc`.
 * - Integrasi (DATABASE_URL): rantai penuh lewat domain sungguhan, all-or-
 *   nothing, catatan revisi wajib, AM terblokir selama di Store Ops, Revision
 *   Count (Store Ops terhitung, SMO tidak), antrean SMO/Store Ops/Revisi,
 *   pengaturan peran, notifikasi, dan imutabilitas `asset_qc_langkah`.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { bi, permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  approveAsset,
  canQcAksi,
  createAsset,
  ForbiddenError,
  getAsset,
  MSG_BUKAN_POSISI_STORE_OPS,
  MSG_CATATAN_REVISI_WAJIB,
  MSG_MENUNGGU_STORE_OPS,
  MSG_PIC_STORE_OPS_TIDAK_VALID,
  MSG_REVIEW_FORBIDDEN,
  MSG_REVIEW_START_FORBIDDEN,
  MSG_STORE_OPS_QC_FORBIDDEN,
  MSG_TERUSKAN_HANYA_DARI_REVIEW_AM,
  qcAksiBatch,
  qcPosisiError,
  QC_AKSI,
  requestAssetRevision,
  reviewAsset,
  ValidationError,
  verdictForQc,
  type Actor,
  type QcAksi,
} from './creative';
import {
  getPeranSaya,
  listBriefQcStatus,
  listPeranPic,
  listRevisiQueue,
  listSmoQcQueue,
  listStoreOpsQcQueue,
  MSG_PERAN_FORBIDDEN,
  MSG_QC_QUEUE_FORBIDDEN,
  setPeranPic,
} from './creative-qc';
import { reworkAsset, startAsset, submitAsset } from './task';

const mk = (id: string, division: string, level: string): Actor => ({
  employeeId: id, divisi: division, role: permission.makeRole({ division, level }),
});
const smo = (): Actor => mk('ZZ-QSMO', 'Creative', 'staff');
const pic = (): Actor => mk('ZZ-QPIC', 'Creative', 'staff');
const lead = (): Actor => mk('ZZ-QLEAD', 'Creative', 'lead');
const am = (): Actor => mk('ZZ-QAM', 'Account', 'staff');
const amLain = (): Actor => mk('ZZ-QAM2', 'Account', 'staff');
const storeOps = (): Actor => mk('ZZ-QSO', 'Store Operation', 'staff');
const od = (): Actor => ({ employeeId: 'ZZ-QOD', divisi: 'Management', role: permission.makeRole({ od: true }) });
const director = (): Actor => ({ employeeId: 'ZZ-QDIR', divisi: 'Management', role: permission.makeRole({ director: true }) });

// ---------------------------------------------------------------------------
// Unit
// ---------------------------------------------------------------------------
describe('canQcAksi — tabel izin rantai QC (PR-A)', () => {
  const ctx = (isSmo: boolean) => ({ ownerAm: 'ZZ-QAM', division: 'Creative', isSmo });
  // [label, actor, isSmo, aksi yang BOLEH]
  const table: [string, Actor, boolean, QcAksi[]][] = [
    ['SMO', smo(), true, ['smo_lolos', 'smo_revisi']],
    ['staff Creative biasa', pic(), false, []],
    ['Leader Creative (cadangan, Q1)', lead(), false, ['smo_lolos', 'smo_revisi']],
    ['AM pemilik (bukan QC internal lagi, Q2)', am(), false, ['am_approve', 'am_revisi', 'teruskan_store_ops']],
    ['AM lain', amLain(), false, []],
    ['Store Operation', storeOps(), false, ['store_ops_lolos', 'store_ops_revisi']],
    ['OD — nol tombol', od(), false, []],
    ['Director — semua', director(), false, [...QC_AKSI]],
  ];
  for (const [label, actor, isSmo, boleh] of table) {
    it(label, () => {
      for (const aksi of QC_AKSI) {
        expect(canQcAksi(actor, aksi, ctx(isSmo)), `${label} · ${aksi}`).toBe(boleh.includes(aksi));
      }
    });
  }
  it('SMO di divisi lain / Brief non-Creative tidak bisa QC', () => {
    expect(canQcAksi(mk('X', 'Ads', 'staff'), 'smo_lolos', { ownerAm: '', division: 'Creative', isSmo: true })).toBe(false);
    expect(canQcAksi(smo(), 'smo_lolos', { ownerAm: '', division: 'Ads', isSmo: true })).toBe(false);
  });
});

describe('qcPosisiError + verdictForQc', () => {
  it('AM tidak bisa approve/revisi/teruskan selama aset di Store Ops', () => {
    expect(qcPosisiError('am_approve', 'store_ops_qc')).toBe(MSG_MENUNGGU_STORE_OPS);
    expect(qcPosisiError('am_revisi', 'store_ops_qc')).toBe(MSG_MENUNGGU_STORE_OPS);
    expect(qcPosisiError('teruskan_store_ops', 'store_ops_qc')).toBe(MSG_MENUNGGU_STORE_OPS);
    expect(qcPosisiError('am_approve', 'am_final')).toBeNull();
    expect(qcPosisiError('am_approve', null)).toBeNull(); // aset lama = am_review
    expect(qcPosisiError('teruskan_store_ops', 'am_final')).toBe(MSG_TERUSKAN_HANYA_DARI_REVIEW_AM);
    expect(qcPosisiError('store_ops_lolos', 'am_review')).toBe(MSG_BUKAN_POSISI_STORE_OPS);
    expect(qcPosisiError('smo_lolos', null)).toBeNull();
  });
  it('revisi tanpa catatan ditolak; lolos tanpa catatan boleh', () => {
    const asset = { status: '[Submitted]', ownerAm: 'ZZ-QAM', division: 'Creative', posisi: null };
    expect(verdictForQc(smo(), 'smo_revisi', asset, true, '  ')).toEqual({ ok: false, reason: MSG_CATATAN_REVISI_WAJIB });
    expect(verdictForQc(smo(), 'smo_revisi', asset, true, 'potong 3 detik')).toEqual({ ok: true });
    expect(verdictForQc(smo(), 'smo_lolos', asset, true, '')).toEqual({ ok: true });
    expect(verdictForQc(smo(), 'am_approve', asset, true, '')).toEqual({ ok: false, reason: MSG_REVIEW_FORBIDDEN });
    expect(verdictForQc(am(), 'am_approve', asset, false, '')).toEqual({ ok: false, reason: bi.TRANSITION_NOT_ALLOWED });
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
const uid = (p: string): string => `${p}-ZZQ-${Date.now() % 100000}-${seq++}`;

async function registerStaff(id: string, division: string, level: string): Promise<void> {
  const jab = `ZZQ-${division}-${level}-${id}`;
  await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${id}, ${id + '@mea.id'}, ${division}, ${jab}, true, 'ZZ-TEST') on conflict (employee_id) do nothing`;
  await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
    values (${division}, ${jab}, ${division}, ${level}, 'ZZ-TEST') on conflict (divisi, jabatan) do nothing`;
}

async function setup(qty: number): Promise<{ briefId: string; ids: string[] }> {
  await registerStaff('ZZ-QPIC', 'Creative', 'staff');
  await registerStaff('ZZ-QSMO', 'Creative', 'staff');
  await registerStaff('ZZ-QLEAD', 'Creative', 'lead');
  await registerStaff('ZZ-QSO', 'Store Operation', 'staff');
  await setPeranPic(sql, director(), 'ZZ-QSMO', ['smo']);
  await setPeranPic(sql, director(), 'ZZ-QPIC', ['content_creator']);
  const clientId = uid('CLI');
  const svcId = uid('SVC');
  const briefId = uid('BRF');
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${clientId}, 'PIC', ${'Toko ' + clientId}, 'Bandung', 'link', 'Fashion', '0', '0', '0.00',
      'ZZ-BUDI', 'ZZ-BUDI', now(), 'ZZ-QAM', 'ZZ-TEST')`;
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${svcId}, ${clientId}, 'MSV-X', 1, 'Svc', '0', 'rule', '[Briefed]', false, 'ZZ-TEST')`;
  await sql`
    insert into briefs (id, service_id, title, status, assigned_division, deliverable_type,
      quantity_target, priority, recurring, created_by)
    values (${briefId}, ${svcId}, 'Brief QC', '[To Do]', 'Creative', 'Product Video', ${qty}, 'High', false, 'ZZ-TEST')`;
  const ids: string[] = [];
  for (let i = 1; i <= qty; i++) {
    const a = await createAsset(sql, pic(), briefId, { sequenceNo: i });
    await startAsset(sql, pic(), a.id);
    await submitAsset(sql, pic(), a.id, `https://drive/${a.id}`);
    ids.push(a.id);
  }
  return { briefId, ids };
}

const status = async (id: string): Promise<string> =>
  (await sql<{ status: string }[]>`select status from assets where id = ${id}`)[0].status;
const posisi = async (id: string): Promise<string | null> =>
  (await sql<{ posisi: string | null }[]>`select posisi from v_asset_qc_posisi where asset_id = ${id}`)[0].posisi;
const langkahCount = async (id: string): Promise<number> =>
  Number((await sql<{ n: string }[]>`select count(*) as n from asset_qc_langkah where asset_id = ${id}`)[0].n);
const notifCount = async (recipient: string, event: string, entity: string): Promise<number> =>
  Number((await sql<{ n: string }[]>`
    select count(*) as n from notifications where recipient_employee_id = ${recipient}
       and event_type = ${event} and entity_id = ${entity}`)[0].n);

afterAll(async () => {
  if (!sql) return;
  await sql`delete from assets where created_by like 'ZZ-%' and brief_id like 'BRF-ZZQ-%'`;
  await sql`delete from briefs where id like 'BRF-ZZQ-%'`;
  await sql`delete from services where id like 'SVC-ZZQ-%'`;
  await sql`delete from clients where id like 'CLI-ZZQ-%'`;
  await sql`delete from creative_peran_pic where employee_id like 'ZZ-Q%'`;
  await sql.end();
});

describeDb('rantai QC SMO → AM → Store Ops (PR-A)', () => {
  it('submit memberi tahu SMO; SMO melihat antrean QC lintas Brief', async () => {
    const { briefId, ids } = await setup(1);
    expect(await notifCount('ZZ-QSMO', 'm7.aset.masuk_qc_smo', briefId)).toBe(1);
    const q = await listSmoQcQueue(sql, smo());
    expect(q.items.map((i) => i.assetId)).toContain(ids[0]);
    expect(q.items.find((i) => i.assetId === ids[0])?.outputLink).toBe(`https://drive/${ids[0]}`);
    // Staff Creative biasa (bukan SMO) dan AM tidak punya antrean ini.
    await expect(listSmoQcQueue(sql, pic())).rejects.toThrow(MSG_QC_QUEUE_FORBIDDEN);
    await expect(listSmoQcQueue(sql, am())).rejects.toThrow(MSG_QC_QUEUE_FORBIDDEN);
    expect(await getPeranSaya(sql, smo())).toEqual(['smo']);
  });

  it('all-or-nothing: satu baris revisi tanpa catatan ⇒ nol tersimpan', async () => {
    const { briefId, ids } = await setup(2);
    const r = await qcAksiBatch(sql, smo(), briefId, 'smo_revisi', [
      { assetId: ids[0], catatan: 'audio pecah' }, { assetId: ids[1], catatan: '' },
    ]);
    expect(r.applied).toBe(0);
    expect(r.rejections).toHaveLength(1);
    expect(r.rejections[0]).toMatchObject({ rowNumber: 2, assetId: ids[1], reason: MSG_CATATAN_REVISI_WAJIB });
    expect(await status(ids[0])).toBe('[Submitted]');
    expect(await langkahCount(ids[0])).toBe(0);
  });

  it('SMO revisi: kembali ke PIC yang sama, catatan terbaca, tidak dihitung, muncul di antrean Leader', async () => {
    const { briefId, ids } = await setup(1);
    const r = await qcAksiBatch(sql, smo(), briefId, 'smo_revisi', [{ assetId: ids[0], catatan: 'framing kepotong' }]);
    expect(r.applied).toBe(1);
    expect(await status(ids[0])).toBe('[Revision Requested]');
    expect((await getAsset(sql, director(), ids[0])).revisionCount).toBe(0);
    expect((await getAsset(sql, director(), ids[0])).assignedPic).toBe('ZZ-QPIC');
    const fb = await sql<{ after_json: { feedback: string } }[]>`
      select after_json from audit_log where entity_type='asset' and entity_id=${ids[0]} and action='revision_feedback'`;
    expect(fb[0].after_json.feedback).toBe('framing kepotong');
    const rq = await listRevisiQueue(sql, lead());
    const row = rq.find((x) => x.assetId === ids[0]);
    expect(row).toMatchObject({ asal: 'smo', catatan: 'framing kepotong', outputLinkSebelumnya: `https://drive/${ids[0]}` });
    expect(await notifCount('ZZ-QPIC', 'm7.aset.revisi_qc', briefId)).toBe(1);
    await expect(listRevisiQueue(sql, smo())).rejects.toThrow(MSG_QC_QUEUE_FORBIDDEN);
    // Resubmit → kembali ke antrean QC SMO.
    await reworkAsset(sql, pic(), ids[0]);
    await submitAsset(sql, pic(), ids[0], 'https://drive/v2');
    expect((await listSmoQcQueue(sql, smo())).items.map((i) => i.assetId)).toContain(ids[0]);
  });

  it('AM tidak lagi meloloskan QC (Q2); staff biasa juga tidak', async () => {
    const { ids } = await setup(1);
    await expect(reviewAsset(sql, am(), ids[0])).rejects.toThrow(MSG_REVIEW_START_FORBIDDEN);
    await expect(reviewAsset(sql, pic(), ids[0])).rejects.toBeInstanceOf(ForbiddenError);
    await reviewAsset(sql, smo(), ids[0], 'oke');
    expect(await status(ids[0])).toBe('[In Review]');
  });

  it('rantai penuh: SMO lolos → AM teruskan → Store Ops lolos → AM approve', async () => {
    const { briefId, ids } = await setup(1);
    await qcAksiBatch(sql, smo(), briefId, 'smo_lolos', [{ assetId: ids[0] }]);
    expect(await posisi(ids[0])).toBe('am_review');
    expect(await notifCount('ZZ-QAM', 'm7.aset.lolos_qc_smo', briefId)).toBe(1);

    // PIC Store Ops tidak valid ditolak sebelum apa pun ditulis.
    await expect(qcAksiBatch(sql, am(), briefId, 'teruskan_store_ops', [{ assetId: ids[0] }], { ditugaskanKe: 'ZZ-QPIC' }))
      .rejects.toThrow(MSG_PIC_STORE_OPS_TIDAK_VALID);
    // AM lain tidak bisa meneruskan.
    const lain = await qcAksiBatch(sql, amLain(), briefId, 'teruskan_store_ops', [{ assetId: ids[0] }]);
    expect(lain.applied).toBe(0);

    const t = await qcAksiBatch(sql, am(), briefId, 'teruskan_store_ops', [{ assetId: ids[0], catatan: 'cek harga di caption' }]);
    expect(t.rows[0].toStatus).toBe('[In Review]');
    expect(await status(ids[0])).toBe('[In Review]');
    expect(await posisi(ids[0])).toBe('store_ops_qc');
    expect(await notifCount('ZZ-QSO', 'm7.aset.diteruskan_store_ops', briefId)).toBe(1);

    // Selama di Store Ops: AM tidak bisa approve, baik batch maupun pintu tunggal.
    const blok = await qcAksiBatch(sql, am(), briefId, 'am_approve', [{ assetId: ids[0] }]);
    expect(blok.rejections[0].reason).toBe(MSG_MENUNGGU_STORE_OPS);
    await expect(approveAsset(sql, am(), ids[0])).rejects.toThrow(MSG_MENUNGGU_STORE_OPS);

    const so = await listStoreOpsQcQueue(sql, storeOps());
    const item = so.find((x) => x.assetId === ids[0]);
    expect(item).toMatchObject({ briefId, amId: 'ZZ-QAM', catatanAm: 'cek harga di caption', outputLink: `https://drive/${ids[0]}` });
    expect(item?.clientNama).toMatch(/^Toko /);
    await expect(listStoreOpsQcQueue(sql, pic())).rejects.toThrow(MSG_QC_QUEUE_FORBIDDEN);
    // Staff Creative / AM tidak bisa memutus QC Store Ops.
    expect((await qcAksiBatch(sql, smo(), briefId, 'store_ops_lolos', [{ assetId: ids[0] }])).rejections[0].reason)
      .toBe(MSG_STORE_OPS_QC_FORBIDDEN);

    await qcAksiBatch(sql, storeOps(), briefId, 'store_ops_lolos', [{ assetId: ids[0] }]);
    expect(await posisi(ids[0])).toBe('am_final');
    expect(await notifCount('ZZ-QAM', 'm7.aset.lolos_qc_store_ops', briefId)).toBe(1);
    expect((await listStoreOpsQcQueue(sql, storeOps())).map((x) => x.assetId)).not.toContain(ids[0]);

    await qcAksiBatch(sql, am(), briefId, 'am_approve', [{ assetId: ids[0] }]);
    expect(await status(ids[0])).toBe('[Approved]');

    const qs = await listBriefQcStatus(sql, director(), briefId);
    expect(qs[0].riwayat.map((r) => `${r.langkah}:${r.keputusan}`)).toEqual([
      'am_review:approve', 'store_ops_qc:lolos', 'am_review:teruskan_store_ops', 'smo_qc:lolos',
    ]);
  });

  it('Store Ops revisi: catatan wajib, dihitung Revision Count (Q6), ke PIC + AM + Leader', async () => {
    const { briefId, ids } = await setup(1);
    await qcAksiBatch(sql, smo(), briefId, 'smo_lolos', [{ assetId: ids[0] }]);
    await qcAksiBatch(sql, am(), briefId, 'teruskan_store_ops', [{ assetId: ids[0] }], { ditugaskanKe: 'ZZ-QSO' });
    const tanpa = await qcAksiBatch(sql, storeOps(), briefId, 'store_ops_revisi', [{ assetId: ids[0] }]);
    expect(tanpa.rejections[0].reason).toBe(MSG_CATATAN_REVISI_WAJIB);
    // Pintu tunggal lama juga mengenali posisi: AM ditolak, Store Ops boleh.
    await expect(requestAssetRevision(sql, am(), ids[0], 'x')).rejects.toThrow(MSG_MENUNGGU_STORE_OPS);
    await qcAksiBatch(sql, storeOps(), briefId, 'store_ops_revisi', [{ assetId: ids[0], catatan: 'harga salah' }]);
    expect(await status(ids[0])).toBe('[Revision Requested]');
    expect((await getAsset(sql, director(), ids[0])).revisionCount).toBe(1);
    expect(await notifCount('ZZ-QAM', 'm7.aset.revisi_qc', briefId)).toBe(1);
    expect(await notifCount('ZZ-QPIC', 'm7.aset.revisi_qc', briefId)).toBe(1);
    expect((await listRevisiQueue(sql, lead())).find((x) => x.assetId === ids[0])?.asal).toBe('store_ops');
    // Arm RLS Store Ops bergantung pada "pernah diteruskan" — tetap benar sesudah revisi.
    const pernah = await sql<{ b: boolean }[]>`select private.asset_pernah_ke_store_ops(${ids[0]}) as b`;
    expect(pernah[0].b).toBe(true);
  });

  it('AM revisi dari am_review ke Leader (bukan langsung PIC); pengembalian berulang tetap tercatat', async () => {
    const { briefId, ids } = await setup(1);
    await qcAksiBatch(sql, lead(), briefId, 'smo_lolos', [{ assetId: ids[0] }]); // Leader sebagai cadangan
    await qcAksiBatch(sql, am(), briefId, 'am_revisi', [{ assetId: ids[0], catatan: 'logo terlalu kecil' }]);
    expect((await listRevisiQueue(sql, lead())).find((x) => x.assetId === ids[0])?.asal).toBe('am');
    expect((await getAsset(sql, director(), ids[0])).revisionCount).toBe(1);
  });

  it('asset_qc_langkah tidak bisa diubah atau dihapus (aturan rumah #3)', async () => {
    const { briefId, ids } = await setup(1);
    await qcAksiBatch(sql, smo(), briefId, 'smo_lolos', [{ assetId: ids[0], catatan: 'ok' }]);
    await expect(sql`update asset_qc_langkah set catatan = 'ubah' where asset_id = ${ids[0]}`).rejects.toThrow(/append-only/);
    await expect(sql`delete from asset_qc_langkah where asset_id = ${ids[0]}`).rejects.toThrow(/append-only/);
  });

  it('peran: Leader/Director mengatur, staff tidak; mencabut SMO menutup pintu QC', async () => {
    const { briefId, ids } = await setup(1);
    await expect(setPeranPic(sql, smo(), 'ZZ-QPIC', ['smo'])).rejects.toThrow(MSG_PERAN_FORBIDDEN);
    await expect(setPeranPic(sql, am(), 'ZZ-QPIC', ['smo'])).rejects.toThrow(MSG_PERAN_FORBIDDEN);
    await expect(setPeranPic(sql, lead(), 'ZZ-QSMO', ['bukan_peran'])).rejects.toBeInstanceOf(ValidationError);
    await expect(setPeranPic(sql, lead(), 'ZZ-QSO', ['smo'])).rejects.toBeInstanceOf(ValidationError); // bukan Creative
    await setPeranPic(sql, lead(), 'ZZ-QSMO', ['content_strategist']);
    const r = await qcAksiBatch(sql, smo(), briefId, 'smo_lolos', [{ assetId: ids[0] }]);
    expect(r.applied).toBe(0);
    const audit = await sql<{ n: string }[]>`
      select count(*) as n from audit_log where entity_type='employee' and entity_id='ZZ-QSMO' and action='creative_peran.set'`;
    expect(Number(audit[0].n)).toBeGreaterThan(0);
    const list = await listPeranPic(sql, am());
    expect(list.find((x) => x.employeeId === 'ZZ-QSMO')).toMatchObject({ peran: ['content_strategist'], sumber: 'diatur' });
    await setPeranPic(sql, lead(), 'ZZ-QSMO', ['smo', 'content_strategist']); // pulihkan
  });
});
