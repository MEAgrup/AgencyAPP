/**
 * LSEB-28 — Perbaikan workflow Scripting (Assign → QC) + Jenis Kebutuhan Creative
 * (keputusan `docs/decisions/2026-12-11-lseb28-jenis-kebutuhan-creative-review-script.md`).
 *
 * - Unit: posisi review script, edge aksi baru, izin AM/CRO & Store Ops,
 *   routing antrean per jenis kebutuhan, kolom Unified Board Creative,
 *   validasi Jenis Kebutuhan Creative.
 * - Integrasi:
 *   · Bug 1 — CG Brief `script` lolos QC ⇒ output dibuat (idempoten) dan muncul di
 *     "perlu script" dengan asal Content Guideline; Brief `script` tidak pernah
 *     masuk antrean Content Idea; Brief `content_idea` tetap ke SMO; Brief lama
 *     (NULL) perilaku lama.
 *   · Bug 2 — script lolos QC CS ⇒ Awaiting Review di Unified Board; AM/CRO
 *     Loloskan / Revisi / Teruskan ke Store Ops; Store Ops Loloskan (kembali ke
 *     AM/CRO) / Revisi (ke Leader Video); log append-only + notifikasi.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { bi, permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  MSG_JENIS_KEBUTUHAN_CREATIVE_BUKAN_CREATIVE,
  MSG_JENIS_KEBUTUHAN_CREATIVE_TIDAK_VALID,
  validateCreativeNeedType,
  type BriefInput,
} from './account';
import { clientBoard, creativeBriefUniversal, UC_AWAITING_REV, UC_BLOCKED_REV, UC_DONE, UC_IN_PROGRESS, UC_TODO } from './board';
import { ASSET_VIA_CG_LOLOS, createAsset, ensureBriefOutputs, type Actor } from './creative';
import { setPeranPic } from './creative-qc';
import {
  aksiTahapBatch,
  assignTahap,
  canTahapAksi,
  edgeForAksi,
  listHandover,
  listTahapTugas,
  masukAntreanBrief,
  MSG_APPROVAL_SCRIPT_FORBIDDEN,
  MSG_CATATAN_TAHAP_WAJIB,
  MSG_SCRIPT_BUKAN_POSISI_STORE_OPS,
  MSG_SCRIPT_MENUNGGU_STORE_OPS,
  MSG_SCRIPT_TERUSKAN_HANYA_DARI_REVIEW_AM,
  MSG_STORE_OPS_SCRIPT_FORBIDDEN,
  posisiReviewError,
  ST_MENUNGGU_AM,
  ST_REVISI,
  ST_SELESAI,
  type TahapGateCtx,
} from './creative-tahap';

const mk = (id: string, division: string, level: string): Actor => ({
  employeeId: id, divisi: division, role: permission.makeRole({ division, level }),
});
const cc = () => mk('ZZ-LCC', 'Creative', 'staff');
const cs = () => mk('ZZ-LCS', 'Creative', 'staff');
const lead = () => mk('ZZ-LLEAD', 'Creative', 'lead');
/** CRO pemilik klien — `clients.assigned_am_id` (CRO dipetakan ke divisi Account). */
const cro = () => mk('ZZ-LCRO', 'Account', 'staff');
const amLain = () => mk('ZZ-LAM2', 'Account', 'staff');
const storeOps = () => mk('ZZ-LSO', 'Store Operation', 'staff');
const director = (): Actor => ({ employeeId: 'ZZ-LDIR', divisi: 'Management', role: permission.makeRole({ director: true }) });

// ---------------------------------------------------------------------------
// Unit
// ---------------------------------------------------------------------------

describe('LSEB-28 — edge & posisi review script (pure)', () => {
  it('teruskan / lolos Store Ops tidak memindah status; revisi Store Ops → [Revisi]', () => {
    expect(edgeForAksi('am_teruskan_store_ops', 'script')).toEqual({ from: ST_MENUNGGU_AM, to: ST_MENUNGGU_AM });
    expect(edgeForAksi('store_ops_lolos', 'script')).toEqual({ from: ST_MENUNGGU_AM, to: ST_MENUNGGU_AM });
    expect(edgeForAksi('store_ops_revisi', 'script')).toEqual({ from: ST_MENUNGGU_AM, to: ST_REVISI });
    expect(edgeForAksi('am_teruskan_store_ops', 'content_guideline')).toBeNull();
    expect(edgeForAksi('store_ops_lolos', 'shooting')).toBeNull();
  });
  it('posisi menentukan giliran: AM/CRO ↔ Store Ops', () => {
    expect(posisiReviewError('am_approve', null)).toBeNull();
    expect(posisiReviewError('am_approve', 'store_ops_qc')).toBe(MSG_SCRIPT_MENUNGGU_STORE_OPS);
    expect(posisiReviewError('am_revisi', 'am_final')).toBeNull();
    expect(posisiReviewError('am_teruskan_store_ops', 'am_review')).toBeNull();
    expect(posisiReviewError('am_teruskan_store_ops', 'am_final')).toBe(MSG_SCRIPT_TERUSKAN_HANYA_DARI_REVIEW_AM);
    expect(posisiReviewError('store_ops_lolos', 'am_review')).toBe(MSG_SCRIPT_BUKAN_POSISI_STORE_OPS);
    expect(posisiReviewError('store_ops_revisi', 'store_ops_qc')).toBeNull();
  });
});

describe('LSEB-28 — izin aksi review (pure)', () => {
  const ctx = (o: Partial<TahapGateCtx> = {}): TahapGateCtx =>
    ({ tahap: 'script', status: ST_MENUNGGU_AM, pic: 'ZZ-LCC', ownerAm: 'ZZ-LCRO', peranAktor: [], ...o });
  it('AM/CRO pemilik klien + Director; Leader Video & AM lain ditolak dengan pesan yang menyebut CRO', () => {
    for (const a of ['am_approve', 'am_revisi', 'am_teruskan_store_ops'] as const) {
      expect(canTahapAksi(cro(), a, ctx())).toBeNull();
      expect(canTahapAksi(director(), a, ctx())).toBeNull();
      expect(canTahapAksi(lead(), a, ctx())).toBe(MSG_APPROVAL_SCRIPT_FORBIDDEN);
      expect(canTahapAksi(amLain(), a, ctx())).toBe(MSG_APPROVAL_SCRIPT_FORBIDDEN);
    }
    expect(MSG_APPROVAL_SCRIPT_FORBIDDEN).toContain('CRO');
  });
  it('Store Ops: divisi Store Operation (+ Director) saja', () => {
    for (const a of ['store_ops_lolos', 'store_ops_revisi'] as const) {
      expect(canTahapAksi(storeOps(), a, ctx())).toBeNull();
      expect(canTahapAksi(director(), a, ctx())).toBeNull();
      expect(canTahapAksi(cro(), a, ctx())).toBe(MSG_STORE_OPS_SCRIPT_FORBIDDEN);
      expect(canTahapAksi(lead(), a, ctx())).toBe(MSG_STORE_OPS_SCRIPT_FORBIDDEN);
    }
  });
});

describe('LSEB-28 — routing & board (pure)', () => {
  it('Script → antrean Content Guideline saja; Content Idea → antrean SMO saja; NULL → keduanya', () => {
    expect(masukAntreanBrief('content_guideline', 'script')).toBe(true);
    expect(masukAntreanBrief('content_idea', 'script')).toBe(false);
    expect(masukAntreanBrief('content_guideline', 'content_idea')).toBe(false);
    expect(masukAntreanBrief('content_idea', 'content_idea')).toBe(true);
    expect(masukAntreanBrief('content_guideline', null)).toBe(true);
    expect(masukAntreanBrief('content_idea', null)).toBe(true);
  });
  it('kolom Unified Board Brief Creative mengikuti tugas tahap', () => {
    const t = (tahap: string, status: string) => ({ tahap, status });
    expect(creativeBriefUniversal('[To Do]', [])).toBe(UC_TODO);
    expect(creativeBriefUniversal('[To Do]', [t('content_guideline', ST_SELESAI)])).toBe(UC_IN_PROGRESS);
    expect(creativeBriefUniversal('[To Do]', [t('script', ST_MENUNGGU_AM)])).toBe(UC_AWAITING_REV);
    expect(creativeBriefUniversal('[In Progress]', [t('script', ST_REVISI)])).toBe(UC_BLOCKED_REV);
    expect(creativeBriefUniversal('[In Review]', [t('script', ST_REVISI)])).toBe(UC_AWAITING_REV);
    expect(creativeBriefUniversal('[Approved]', [t('script', ST_MENUNGGU_AM)])).toBe(UC_DONE);
  });
});

describe('LSEB-28 — validasi Jenis Kebutuhan Creative (form Buat Brief)', () => {
  const base = (o: Partial<BriefInput>): BriefInput => ({
    title: 'x', assignedDivision: 'Creative', deliverableType: 'Video', quantityTarget: 1, dueDate: '2026-12-31',
    priority: 'High', ...o,
  });
  it('wajib untuk Creative, hanya script | content_idea, ditolak untuk divisi lain', () => {
    expect(() => validateCreativeNeedType(base({}))).toThrow(bi.INCOMPLETE_DATA);
    expect(() => validateCreativeNeedType(base({ creativeNeedType: 'video' }))).toThrow(MSG_JENIS_KEBUTUHAN_CREATIVE_TIDAK_VALID);
    expect(() => validateCreativeNeedType(base({ creativeNeedType: 'script' }))).not.toThrow();
    expect(() => validateCreativeNeedType(base({ creativeNeedType: 'content_idea' }))).not.toThrow();
    expect(() => validateCreativeNeedType(base({ assignedDivision: 'Ads' }))).not.toThrow();
    expect(() => validateCreativeNeedType(base({ assignedDivision: 'Ads', creativeNeedType: 'script' })))
      .toThrow(MSG_JENIS_KEBUTUHAN_CREATIVE_BUKAN_CREATIVE);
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
const uid = (p: string): string => `${p}-ZZL-${Date.now() % 100000}-${seq++}`;

async function reg(id: string, division: string, level: string): Promise<void> {
  const jab = `ZZL-${division}-${level}-${id}`;
  await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${id}, ${id + '@mea.id'}, ${division}, ${jab}, true, 'ZZ-TEST') on conflict (employee_id) do nothing`;
  await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
    values (${division}, ${jab}, ${division}, ${level}, 'ZZ-TEST') on conflict (divisi, jabatan) do nothing`;
}

async function setup(qty: number, jenis: 'script' | 'content_idea' | null): Promise<{ briefId: string; clientId: string }> {
  await reg('ZZ-LCC', 'Creative', 'staff');
  await reg('ZZ-LCS', 'Creative', 'staff');
  await reg('ZZ-LLEAD', 'Creative', 'lead');
  await reg('ZZ-LCRO', 'Account', 'staff');
  await reg('ZZ-LSO', 'Store Operation', 'staff');
  await setPeranPic(sql, director(), 'ZZ-LCC', ['content_creator']);
  await setPeranPic(sql, director(), 'ZZ-LCS', ['content_strategist']);
  const cli = uid('CLI'); const svc = uid('SVC'); const briefId = uid('BRF');
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${cli}, 'PIC', ${'Toko ' + cli}, 'Bandung', 'link', 'Fashion', '0', '0', '0.00', 'ZZ-BUDI', 'ZZ-BUDI', now(), 'ZZ-LCRO', 'ZZ-TEST')`;
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${svc}, ${cli}, 'MSV-X', 1, 'Svc', '0', 'rule', '[Briefed]', false, 'ZZ-TEST')`;
  await sql`
    insert into briefs (id, service_id, title, status, assigned_division, deliverable_type, quantity_target, priority,
      recurring, due_date, created_by, creative_need_type)
    values (${briefId}, ${svc}, 'Test Case: Scripting Creative', '[To Do]', 'Creative', 'Product Video', ${qty}, 'High',
      false, '2026-12-31', 'ZZ-LCRO', ${jenis})`;
  return { briefId, clientId: cli };
}

/** CG ditugaskan → dikerjakan → disubmit → (opsional) lolos QC Leader. */
async function guidelineSelesai(briefId: string, lolos = true): Promise<string> {
  const [g] = await assignTahap(sql, lead(), briefId, { tahap: 'content_guideline', assetIds: [], picEmployeeId: 'ZZ-LCS' });
  await aksiTahapBatch(sql, cs(), 'mulai', [{ tugasId: g.id }]);
  await aksiTahapBatch(sql, cs(), 'submit', [{ tugasId: g.id, outputLink: 'https://docs/guideline' }]);
  if (lolos) {
    const r = await aksiTahapBatch(sql, lead(), 'qc_lolos', [{ tugasId: g.id }]);
    expect(r.applied).toBe(1);
  }
  return g.id;
}

/** Output pertama → script ditulis CC → lolos QC CS ⇒ [Menunggu Approval AM]. */
async function scriptMenungguAccount(briefId: string): Promise<string> {
  const h = await listHandover(sql, lead());
  const out = h.perluScript.filter((x) => x.briefId === briefId);
  expect(out.length).toBeGreaterThan(0);
  const [t] = await assignTahap(sql, lead(), briefId, { tahap: 'script', assetIds: [out[0].assetId as string], picEmployeeId: 'ZZ-LCC' });
  await aksiTahapBatch(sql, cc(), 'mulai', [{ tugasId: t.id }]);
  await aksiTahapBatch(sql, cc(), 'submit', [{ tugasId: t.id, outputLink: 'https://docs/script' }]);
  await aksiTahapBatch(sql, cs(), 'qc_lolos', [{ tugasId: t.id }]);
  return t.id;
}

const tugas = async (id: string) => (await listTahapTugas(sql, director(), { ids: [id] }))[0];
const kolomBoard = async (clientId: string, briefId: string) =>
  (await clientBoard(sql, director(), clientId)).find((c) => c.id === briefId)?.universalColumn;
const notifCount = async (recipient: string, event: string, entityId: string) =>
  Number((await sql<{ n: string }[]>`
    select count(*) as n from notifications
     where recipient_employee_id = ${recipient} and event_type = ${event} and entity_id = ${entityId}`)[0].n);

afterAll(async () => {
  if (!sql) return;
  await sql`delete from creative_tahap_tugas where brief_id like 'BRF-ZZL-%'`;
  await sql`delete from assets where brief_id like 'BRF-ZZL-%'`;
  await sql`delete from briefs where id like 'BRF-ZZL-%'`;
  await sql`delete from services where id like 'SVC-ZZL-%'`;
  await sql`delete from clients where id like 'CLI-ZZL-%'`;
  await sql`delete from creative_peran_pic where employee_id like 'ZZ-L%'`;
  await sql.end();
});

describeDb('LSEB-28 Bug 1 + fitur Jenis Kebutuhan Creative', () => {
  it('kolom DB: hanya script | content_idea, dan hanya untuk Brief Creative', async () => {
    const { briefId } = await setup(1, 'script');
    await expect(sql`update briefs set creative_need_type = 'video' where id = ${briefId}`).rejects.toThrow();
    await expect(sql`update briefs set assigned_division = 'Ads' where id = ${briefId}`).rejects.toThrow();
  });

  it('Brief Script: masuk antrean Content Guideline, TIDAK pernah ke antrean Content Idea', async () => {
    const { briefId } = await setup(2, 'script');
    let h = await listHandover(sql, lead());
    expect(h.perluGuideline.some((x) => x.briefId === briefId)).toBe(true);
    expect(h.perluIdea.some((x) => x.briefId === briefId)).toBe(false);
    await guidelineSelesai(briefId);
    h = await listHandover(sql, lead());
    expect(h.perluIdea.some((x) => x.briefId === briefId)).toBe(false); // root cause Bug 1
  });

  it('CG Brief Script lolos QC ⇒ output dibuat sesuai Quantity/Target dan muncul di "perlu script" (asal Content Guideline)', async () => {
    const { briefId } = await setup(3, 'script');
    await guidelineSelesai(briefId, false);
    // Sebelum lolos QC: belum ada output untuk Brief ini.
    expect((await listHandover(sql, lead())).perluScript.filter((x) => x.briefId === briefId)).toHaveLength(0);
    const cgId = (await listTahapTugas(sql, director(), { briefId }))[0].id;
    await aksiTahapBatch(sql, lead(), 'qc_lolos', [{ tugasId: cgId }]);
    const aset = await sql<{ sequence_no: number; assigned_pic: string | null }[]>`
      select sequence_no, assigned_pic from assets where brief_id = ${briefId} order by sequence_no`;
    expect(aset.map((a) => Number(a.sequence_no))).toEqual([1, 2, 3]);
    expect(aset.every((a) => a.assigned_pic === null)).toBe(true); // PIC tetap dipilih Leader
    const out = (await listHandover(sql, lead())).perluScript.filter((x) => x.briefId === briefId);
    expect(out).toHaveLength(3);
    expect(out.every((x) => x.asal === 'content_guideline' && x.jenisKebutuhan === 'script')).toBe(true);
    expect(out[0].statusGuideline).toBe(ST_SELESAI);
    expect(out[0].linkReferensi).toBe('https://docs/guideline');
    // Audit kelahiran aset mencatat asalnya.
    const via = await sql<{ via: string }[]>`
      select l.after_json->>'via' as via from audit_log l join assets a on a.id = l.entity_id
       where l.entity_type = 'asset' and l.action = 'create' and a.brief_id = ${briefId}`;
    expect(via.every((v) => v.via === ASSET_VIA_CG_LOLOS)).toBe(true);
  });

  it('pembuatan output idempoten: retry tidak menggandakan; slot manual yang sudah ada dipertahankan', async () => {
    const { briefId } = await setup(3, 'script');
    const manual = await createAsset(sql, lead(), briefId, { sequenceNo: 2 });
    // Aset manual Brief Script belum boleh ditulis script sebelum CG lolos.
    expect((await listHandover(sql, lead())).perluScript.some((x) => x.assetId === manual.id)).toBe(false);
    await guidelineSelesai(briefId);
    expect(await ensureBriefOutputs(sql, lead(), briefId, ASSET_VIA_CG_LOLOS)).toEqual([]);
    const n = await sql<{ n: string }[]>`select count(*) as n from assets where brief_id = ${briefId}`;
    expect(Number(n[0].n)).toBe(3);
    const out = (await listHandover(sql, lead())).perluScript.filter((x) => x.briefId === briefId);
    expect(out.find((x) => x.assetId === manual.id)?.asal).toBe('breakdown_manual');
    expect(out.filter((x) => x.asal === 'content_guideline')).toHaveLength(2);
  });

  it('Brief Content Idea: ke antrean SMO, bukan ke antrean Content Guideline; tidak ada output otomatis', async () => {
    const { briefId } = await setup(2, 'content_idea');
    const h = await listHandover(sql, lead());
    expect(h.perluIdea.some((x) => x.briefId === briefId)).toBe(true);
    expect(h.perluGuideline.some((x) => x.briefId === briefId)).toBe(false);
    // Bahkan bila Leader tetap membuat CG lewat matriks, lolosnya tidak membuat output.
    await guidelineSelesai(briefId);
    const n = await sql<{ n: string }[]>`select count(*) as n from assets where brief_id = ${briefId}`;
    expect(Number(n[0].n)).toBe(0);
  });

  it('Brief lama (NULL): perilaku lama — di kedua antrean, CG lolos tidak membuat output, aset manual langsung di "perlu script"', async () => {
    const { briefId } = await setup(2, null);
    let h = await listHandover(sql, lead());
    expect(h.perluGuideline.some((x) => x.briefId === briefId)).toBe(true);
    expect(h.perluIdea.some((x) => x.briefId === briefId)).toBe(true);
    const a = await createAsset(sql, lead(), briefId, { sequenceNo: 1 });
    h = await listHandover(sql, lead());
    const row = h.perluScript.find((x) => x.assetId === a.id);
    expect(row?.asal).toBe('breakdown_manual');
    expect(row?.jenisKebutuhan).toBeNull();
    await guidelineSelesai(briefId);
    const n = await sql<{ n: string }[]>`select count(*) as n from assets where brief_id = ${briefId}`;
    expect(Number(n[0].n)).toBe(1);
  });
});

describeDb('LSEB-28 Bug 2 — review script oleh Account (AM/CRO) + Store Ops', () => {
  it('script lolos QC CS ⇒ Awaiting Review di Unified Board; CRO pemilik Loloskan ⇒ Selesai ⇒ antrean Shooting', async () => {
    const { briefId, clientId } = await setup(1, 'script');
    expect(await kolomBoard(clientId, briefId)).toBe(UC_TODO);
    await guidelineSelesai(briefId);
    expect(await kolomBoard(clientId, briefId)).toBe(UC_IN_PROGRESS);
    const t = await scriptMenungguAccount(briefId);
    expect(await kolomBoard(clientId, briefId)).toBe(UC_AWAITING_REV);
    expect((await tugas(t)).reviewPosisi).toBe('am_review');
    expect(await notifCount('ZZ-LCRO', 'm7.tahap.menunggu_approval_am', briefId)).toBe(1);
    // Leader Video tidak bisa memutus review Account (pesan yang dulu muncul).
    expect((await aksiTahapBatch(sql, lead(), 'am_approve', [{ tugasId: t }])).rejections[0].reason).toBe(MSG_APPROVAL_SCRIPT_FORBIDDEN);
    // CRO pemilik klien melihat & meloloskannya.
    expect((await listTahapTugas(sql, cro(), { reviewPosisi: ['am_review'] })).some((x) => x.id === t)).toBe(true);
    const r = await aksiTahapBatch(sql, cro(), 'am_approve', [{ tugasId: t }]);
    expect(r.applied).toBe(1);
    expect((await tugas(t)).statusEfektif).toBe(ST_SELESAI);
    expect(await kolomBoard(clientId, briefId)).toBe(UC_IN_PROGRESS); // tidak hilang dari board
    const asset = (await tugas(t)).assetId;
    expect((await listHandover(sql, lead())).perluShooting.some((x) => x.assetId === asset)).toBe(true);
    const log = await sql<{ langkah: string; keputusan: string; actor_id: string }[]>`
      select langkah, keputusan, actor_id from script_review_langkah where tugas_id = ${t} order by id`;
    expect(log).toEqual([{ langkah: 'am_review', keputusan: 'approve', actor_id: 'ZZ-LCRO' }]);
  });

  it('Revisi AM/CRO: catatan wajib ⇒ [Revisi] (Blocked/Revision) ⇒ PIC + Leader dinotifikasi ⇒ dikerjakan ulang', async () => {
    const { briefId, clientId } = await setup(1, 'script');
    await guidelineSelesai(briefId);
    const t = await scriptMenungguAccount(briefId);
    expect((await aksiTahapBatch(sql, cro(), 'am_revisi', [{ tugasId: t }])).rejections[0].reason).toBe(MSG_CATATAN_TAHAP_WAJIB);
    await aksiTahapBatch(sql, cro(), 'am_revisi', [{ tugasId: t, catatan: 'Hook kurang kuat' }]);
    const x = await tugas(t);
    expect(x.statusEfektif).toBe(ST_REVISI);
    expect(x.catatanTerakhir).toBe('Hook kurang kuat');
    expect(await kolomBoard(clientId, briefId)).toBe(UC_BLOCKED_REV);
    expect(await notifCount('ZZ-LCC', 'm7.tahap.revisi', briefId)).toBe(1);
    expect(await notifCount('ZZ-LLEAD', 'm7.tahap.revisi', briefId)).toBe(1);
    await aksiTahapBatch(sql, cc(), 'kerjakan_ulang', [{ tugasId: t }]);
    expect((await tugas(t)).statusEfektif).toBe('[Sedang Dikerjakan]');
  });

  it('Teruskan ke Store Ops ⇒ Store Ops Loloskan ⇒ kembali ke AM/CRO ⇒ Loloskan final', async () => {
    const { briefId, clientId } = await setup(1, 'script');
    await guidelineSelesai(briefId);
    const t = await scriptMenungguAccount(briefId);
    // Store Ops belum melihat apa pun sebelum diteruskan, dan belum boleh memutus.
    expect((await listTahapTugas(sql, storeOps(), { briefId })).some((x) => x.id === t)).toBe(false);
    expect((await aksiTahapBatch(sql, storeOps(), 'store_ops_lolos', [{ tugasId: t }])).rejections[0].reason)
      .toBe(MSG_SCRIPT_BUKAN_POSISI_STORE_OPS);

    await aksiTahapBatch(sql, cro(), 'am_teruskan_store_ops', [{ tugasId: t, catatan: 'Cek klaim produk' }]);
    expect((await tugas(t)).statusEfektif).toBe(ST_MENUNGGU_AM);
    expect((await tugas(t)).reviewPosisi).toBe('store_ops_qc');
    expect(await kolomBoard(clientId, briefId)).toBe(UC_AWAITING_REV);
    expect(await notifCount('ZZ-LSO', 'm7.script.diteruskan_store_ops', briefId)).toBe(1);
    // Giliran Store Ops: AM/CRO tertahan, CRO tidak bisa memutus QC Store Ops.
    expect((await aksiTahapBatch(sql, cro(), 'am_approve', [{ tugasId: t }])).rejections[0].reason).toBe(MSG_SCRIPT_MENUNGGU_STORE_OPS);
    expect((await aksiTahapBatch(sql, cro(), 'store_ops_lolos', [{ tugasId: t }])).rejections[0].reason).toBe(MSG_STORE_OPS_SCRIPT_FORBIDDEN);
    const antrean = await listTahapTugas(sql, storeOps(), { tahap: ['script'], reviewPosisi: ['store_ops_qc'] });
    expect(antrean.map((x) => x.id)).toContain(t);

    await aksiTahapBatch(sql, storeOps(), 'store_ops_lolos', [{ tugasId: t }]);
    expect((await tugas(t)).reviewPosisi).toBe('am_final');
    expect(await notifCount('ZZ-LCRO', 'm7.script.lolos_qc_store_ops', briefId)).toBe(1);
    // Dari am_final tidak bisa diteruskan lagi; putusan akhir di AM/CRO.
    expect((await aksiTahapBatch(sql, cro(), 'am_teruskan_store_ops', [{ tugasId: t }])).rejections[0].reason)
      .toBe(MSG_SCRIPT_TERUSKAN_HANYA_DARI_REVIEW_AM);
    await aksiTahapBatch(sql, cro(), 'am_approve', [{ tugasId: t }]);
    expect((await tugas(t)).statusEfektif).toBe(ST_SELESAI);

    const log = await sql<{ id: string; langkah: string; keputusan: string; catatan: string | null }[]>`
      select id, langkah, keputusan, catatan from script_review_langkah where tugas_id = ${t} order by id`;
    expect(log.map((l) => `${l.langkah}:${l.keputusan}`)).toEqual([
      'am_review:teruskan_store_ops', 'store_ops_qc:lolos', 'am_review:approve',
    ]);
    expect(log[0].catatan).toBe('Cek klaim produk');
    // Log append-only (aturan rumah #3).
    await expect(sql`update script_review_langkah set keputusan = 'approve' where id = ${log[0].id}`).rejects.toThrow();
    await expect(sql`delete from script_review_langkah where id = ${log[0].id}`).rejects.toThrow();
    // Riwayat audit memuat langkah tanpa perpindahan status.
    const audit = await sql<{ action: string }[]>`
      select action from audit_log where entity_type = 'creative_tahap_tugas' and entity_id = ${t}
         and action like 'review_script.%' order by id`;
    expect(audit.map((a) => a.action)).toEqual(['review_script.am_teruskan_store_ops', 'review_script.store_ops_lolos']);
  });

  it('Store Ops Revisi: catatan wajib ⇒ langsung kembali ke Leader Video / penulis ([Revisi])', async () => {
    const { briefId } = await setup(1, 'script');
    await guidelineSelesai(briefId);
    const t = await scriptMenungguAccount(briefId);
    await aksiTahapBatch(sql, cro(), 'am_teruskan_store_ops', [{ tugasId: t }]);
    expect((await aksiTahapBatch(sql, storeOps(), 'store_ops_revisi', [{ tugasId: t }])).rejections[0].reason)
      .toBe(MSG_CATATAN_TAHAP_WAJIB);
    await aksiTahapBatch(sql, storeOps(), 'store_ops_revisi', [{ tugasId: t, catatan: 'Klaim BPOM salah' }]);
    expect((await tugas(t)).statusEfektif).toBe(ST_REVISI);
    expect(await notifCount('ZZ-LLEAD', 'm7.tahap.revisi', briefId)).toBe(1);
    // Store Ops tetap bisa membaca tugas yang pernah diteruskan kepadanya (riwayat).
    expect((await listTahapTugas(sql, storeOps(), { briefId })).some((x) => x.id === t)).toBe(true);
  });
});
