/**
 * M21 Tugas Grok Bot — integration tests under the real schema (machine
 * `grok_task` #37, prefix GBT, trigger `grok_tasks_beku`, forbid_mutation on
 * history tables, partial UNIQUE one-active-run, RLS `grok_tasks_select`).
 *
 * History tables are append-only (house rule #3), so nothing here deletes
 * grok_* rows: every assertion is scoped to the task under test. afterEach only
 * retires still-active runs so the GLOBAL in-flight slot starts empty for the
 * next test.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { bi, grokbot as core, permission } from '@cdps/core';
import { createClient, withClaims, type Sql } from '@cdps/db';
import {
  ConflictError,
  ForbiddenError,
  MSG_ALASAN_WAJIB,
  MSG_BATCH_KOSONG,
  MSG_BUKAN_PEMBUAT_TERIMA,
  MSG_BUKAN_PENULIS,
  MSG_CLIENT_KEY,
  MSG_LINK_INVALID,
  MSG_STATUS_KIRIM,
  MSG_TERIMA_STATUS,
  MSG_TERMINAL,
  RunInactiveError,
  STATUS_ANTRE,
  STATUS_DIBATALKAN,
  STATUS_DIPROSES,
  STATUS_GAGAL,
  STATUS_HASIL_SIAP,
  STATUS_MENUNGGU_USER,
  STATUS_REVISI,
  STATUS_SELESAI,
  ValidationError,
  balas,
  batalkan,
  claimAndDispatch,
  create,
  createDraft,
  deleteDraft,
  get,
  kirimFeedback,
  list,
  listDrafts,
  listMessages,
  queueStatus,
  setMembers,
  sweep,
  terimaHasil,
  toolGet,
  toolPostMessage,
  toolSubmitResult,
  updateDraft,
  type Actor,
  type DispatchResponse,
  type GrokConfig,
} from './grokbot';

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const CRE = 'ZZG-CRE-STAFF';
const CRE2 = 'ZZG-CRE-STAFF2';
const CRE_LEAD = 'ZZG-CRE-LEAD';
const ADS = 'ZZG-ADS-STAFF';
const ADS_LEAD = 'ZZG-ADS-LEAD';
const DIR = 'ZZG-DIR';
const OD = 'ZZG-OD';
// Tim AI Optimizer (M17): divisi CDPS persis `AI Optimizer` (division_registry AI_OPT;
// role_mappings production: divisi HRIS ACCOUNT, jabatan AI OPTIMIZER).
const AIO = 'ZZG-AIO-STAFF';
const AIO2 = 'ZZG-AIO-STAFF2';
const AIO_LEAD = 'ZZG-AIO-LEAD';

const mk = (employeeId: string, role: Partial<permission.Role>): Actor => ({ employeeId, role: permission.makeRole(role) });
const cre = (): Actor => mk(CRE, { division: 'Creative', level: 'staff' });
const cre2 = (): Actor => mk(CRE2, { division: 'Creative', level: 'staff' });
const creLead = (): Actor => mk(CRE_LEAD, { division: 'Creative', level: 'lead' });
const ads = (): Actor => mk(ADS, { division: 'Ads', level: 'staff' });
const adsLead = (): Actor => mk(ADS_LEAD, { division: 'Ads', level: 'lead' });
const dir = (): Actor => mk(DIR, { director: true });
const od = (): Actor => mk(OD, { od: true });
const aio = (): Actor => mk(AIO, { division: 'AI Optimizer', level: 'staff' });
const aio2 = (): Actor => mk(AIO2, { division: 'AI Optimizer', level: 'staff' });
const aioLead = (): Actor => mk(AIO_LEAD, { division: 'AI Optimizer', level: 'lead' });
const vendor = (): Actor => ({ employeeId: 'VND-1', role: permission.makeRole({}), vendorId: 'VND-1' } as unknown as Actor);

// Senin 2026-11-09 10:00 WIB — di dalam jendela sweeper default.
const NOW = new Date('2026-11-09T03:00:00Z');
const later = (s: number): Date => new Date(NOW.getTime() + s * 1000);

const CFG: GrokConfig = { ...core.DEFAULT_CONFIG, enabled: true, maxDispatchPerHour: 1_000_000 };

/** Fake webhook port: records every payload, answers with the queued status (default 200). */
function fakeSender(statuses: number[] = []) {
  const calls: Record<string, unknown>[] = [];
  const send = async (p: Record<string, unknown>): Promise<DispatchResponse> => {
    calls.push(p);
    return { status: statuses.length ? statuses.shift()! : 200 };
  };
  return { calls, send };
}

// Jabatan sengaja TIDAK ada di role_mappings: aktor tes dibentuk eksplisit,
// dan karyawan ber-mapping lead akan ikut menerima notifikasi `leadsOfDivision`
// milik suite lain (mis. penugasan_jatuh_tempo).
async function insEmployee(id: string, divisi: string, jabatan: string): Promise<void> {
  await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${id}, ${`${id}@zzg.test`}, ${divisi}, ${jabatan}, true, 'ZZG-TEST')
    on conflict (employee_id) do nothing`;
}

async function runsOf(taskId: string) {
  return sql<{ id: string; run_no: number; status: string; attempt: number; event: string; batch_no: number | null }[]>`
    select id, run_no, status, attempt, event, batch_no from grok_runs where task_id = ${taskId} order by run_no`;
}

async function activeRun(taskId: string): Promise<string> {
  const r = await sql<{ id: string }[]>`select id from grok_runs where task_id = ${taskId} and status in ('antre','dikirim','berjalan')`;
  return r[0].id;
}

/** brief → dispatched run id (task stays [Antre] until the first tool call). */
async function newDispatched(actor = cre(), extra: Partial<Parameters<typeof create>[2]> = {}) {
  const t = await create(sql, actor, { judul: 'Ringkas brief', instruksi: 'Ringkas dokumen ini', ...extra }, NOW);
  const s = fakeSender();
  await claimAndDispatch(sql, CFG, s.send, NOW);
  return { task: t, runId: await activeRun(t.id), sender: s };
}

let cmid = 0;
const nextCmid = () => `zzg-${Date.now()}-${cmid++}`;

beforeAll(async () => {
  if (!sql) return;
  await insEmployee(CRE, 'Creative', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(CRE2, 'Creative', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(CRE_LEAD, 'Creative', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(ADS, 'Ads', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(ADS_LEAD, 'Ads', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(DIR, 'Management', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(OD, 'Management', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(AIO, 'ACCOUNT', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(AIO2, 'ACCOUNT', 'ZZG TANPA ROLE MAPPING');
  await insEmployee(AIO_LEAD, 'ACCOUNT', 'ZZG TANPA ROLE MAPPING');
});

afterEach(async () => {
  if (!sql) return;
  await sql`update grok_runs set status = 'dibatalkan', finish_reason = 'zzg cleanup'
             where status in ('antre', 'dikirim', 'berjalan', 'gagal_kirim')`;
  await sql`delete from grok_task_drafts where created_by like 'ZZG-%'`;
});

afterAll(async () => { if (sql) await sql.end(); });

describeDb('grokbot — create & validation', () => {
  it('creates [Antre] with GBT id, frozen division, links, collaborators and ONE brief run', async () => {
    const t = await create(sql, cre(), {
      judul: ' Ringkas ', instruksi: 'Isi', links: [{ url: 'https://docs.google.com/d/1', label: 'Brief' }], kolaborator: [CRE2],
    }, NOW);
    expect(t.id).toMatch(/^GBT-202611-\d{4,}$/);
    expect(t.status).toBe(STATUS_ANTRE);
    expect(t.division).toBe('Creative');
    const runs = await runsOf(t.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ run_no: 1, status: 'antre', event: 'brief', attempt: 1 });
    const det = await get(sql, cre2(), t.id);
    expect(det.links).toEqual([{ urutan: 1, url: 'https://docs.google.com/d/1', label: 'Brief' }]);
    expect(det.members.map((m) => m.employeeId)).toEqual([CRE2]);
  });

  it('rejects missing fields, bad links, OD-only and external actors with exact messages', async () => {
    await expect(create(sql, cre(), { judul: '', instruksi: 'x' }, NOW)).rejects.toThrow(bi.INCOMPLETE_DATA);
    await expect(create(sql, cre(), { judul: 'a', instruksi: 'x', links: [{ url: 'drive.google.com/x' }] }, NOW))
      .rejects.toThrow(MSG_LINK_INVALID);
    await expect(create(sql, od(), { judul: 'a', instruksi: 'x' }, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(create(sql, vendor(), { judul: 'a', instruksi: 'x' }, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(create(sql, cre(), { judul: 'a', instruksi: 'x', kolaborator: ['ZZG-TIDAK-ADA'] }, NOW))
      .rejects.toBeInstanceOf(ValidationError);
  });
});

describeDb('grokbot — read permissions mirror RLS (4 arms)', () => {
  it('creator, collaborator, same-division lead, OD, Director read; others do not', async () => {
    const t = await create(sql, cre(), { judul: 'p', instruksi: 'x', kolaborator: [ADS] }, NOW);
    for (const a of [cre(), ads(), creLead(), od(), dir()]) {
      await expect(get(sql, a, t.id)).resolves.toBeTruthy();
    }
    for (const a of [cre2(), adsLead(), vendor()]) {
      await expect(get(sql, a, t.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
    const mine = await list(sql, cre2(), {});
    expect(mine.rows.find((r) => r.id === t.id)).toBeUndefined();
    const leadList = await list(sql, creLead(), {});
    expect(leadList.rows.find((r) => r.id === t.id)).toBeDefined();
    const collab = await list(sql, ads(), { mine: true });
    expect(collab.rows.find((r) => r.id === t.id)).toBeDefined();
  });

  it('RLS itself: authenticated reads match the domain gate', async () => {
    const t = await create(sql, cre(), { judul: 'rls', instruksi: 'x', kolaborator: [ADS] }, NOW);
    const count = async (claims: Record<string, unknown>) =>
      withClaims(sql, JSON.stringify({ app_metadata: claims }), async (tx) => {
        const r = await tx<{ n: number }[]>`select count(*)::int as n from grok_tasks where id = ${t.id}`;
        return r[0].n;
      });
    expect(await count({ employee_id: CRE, division: 'Creative', level: 'staff' })).toBe(1);
    expect(await count({ employee_id: ADS, division: 'Ads', level: 'staff' })).toBe(1); // kolaborator
    expect(await count({ employee_id: CRE_LEAD, division: 'Creative', level: 'lead' })).toBe(1);
    expect(await count({ employee_id: CRE2, division: 'Creative', level: 'staff' })).toBe(0);
    expect(await count({ employee_id: ADS_LEAD, division: 'Ads', level: 'lead' })).toBe(0);
  });

  it('write gates: lead reads but does not write notes; may cancel; OD never writes', async () => {
    const t = await create(sql, cre(), { judul: 'w', instruksi: 'x' }, NOW);
    await expect(createDraft(sql, creLead(), t.id, 'catatan', NOW)).rejects.toThrow(MSG_BUKAN_PENULIS);
    await expect(createDraft(sql, od(), t.id, 'catatan', NOW)).rejects.toThrow(MSG_BUKAN_PENULIS);
    await expect(setMembers(sql, creLead(), t.id, [CRE2], NOW)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(batalkan(sql, od(), t.id, 'x', NOW)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(batalkan(sql, adsLead(), t.id, 'x', NOW)).rejects.toBeInstanceOf(ForbiddenError);
    const r = await batalkan(sql, creLead(), t.id, 'tidak perlu', NOW);
    expect(r.task.status).toBe(STATUS_DIBATALKAN);
  });
});

describeDb('grokbot — akses tim AI Optimizer (keputusan 2026-11-11)', () => {
  it('staf AI Optimizer: buat tugas, balas, lihat & terima hasil — tanpa jalur khusus Director', async () => {
    const t = await create(sql, aio(), { judul: 'AIO optimasi SKU', instruksi: 'Ringkas 5 SKU terlaris' }, NOW);
    expect(t).toMatchObject({ division: 'AI Optimizer', createdBy: AIO });
    const s = fakeSender();
    await claimAndDispatch(sql, CFG, s.send, NOW);
    expect(s.calls.filter((c) => c.task_id === t.id)).toHaveLength(1);
    // Aturan dokumen untuk Bot SAMA untuk setiap divisi: tidak ada pengecualian AI Optimizer.
    expect((s.calls.find((c) => c.task_id === t.id)!.mcp as { aturan: string }).aturan).toBe(core.MCP_ATURAN);
    expect(core.MCP_ATURAN).toMatch(/bukan untuk pemohon.*jangan meringkas/);
    const runId = await activeRun(t.id);
    await toolGet(sql, CFG, { runId, sinceSeq: 0 }, later(1));
    await toolPostMessage(sql, CFG, { runId, jenis: 'pertanyaan', isi: 'Marketplace mana?', clientMessageId: nextCmid() }, later(2));
    const r = await balas(sql, aio(), t.id, 'Shopee', `zzg-aio-${Date.now()}`, later(3));
    expect(r).toMatchObject({ mode: 'terkirim', batchNo: 1 });
    await claimAndDispatch(sql, CFG, fakeSender().send, later(4));
    const run2 = await activeRun(t.id);
    await toolSubmitResult(sql, CFG, { runId: run2, markdown: '# hasil', ringkasan: 'ok', linkArtefak: null, clientMessageId: nextCmid() }, later(5));
    const det = await get(sql, aio(), t.id);
    expect(det.results.map((x) => x.versi)).toEqual([1]);
    expect(det.izin).toMatchObject({ tulisCatatan: true, kirimFeedback: true, terima: true });
    expect((await terimaHasil(sql, aio(), t.id, later(6))).status).toBe(STATUS_SELESAI);
  });

  it('batas baca tetap: lead AI Optimizer membaca tugas divisinya; rekan non-kolaborator & divisi lain tidak (domain = RLS)', async () => {
    const t = await create(sql, aio(), { judul: 'AIO rahasia', instruksi: 'x' }, NOW);
    expect((await get(sql, aioLead(), t.id)).task.id).toBe(t.id);
    // Lead membaca, tapi tidak menulis catatan kecuali kolaborator (K-3).
    await expect(balas(sql, aioLead(), t.id, 'x', `zzg-aiol-${Date.now()}`, later(1))).rejects.toThrow(MSG_BUKAN_PENULIS);
    await expect(get(sql, aio2(), t.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(get(sql, cre(), t.id)).rejects.toBeInstanceOf(ForbiddenError);
    const count = async (claims: Record<string, unknown>) =>
      withClaims(sql, JSON.stringify({ app_metadata: claims }), async (tx) => {
        const r = await tx<{ n: number }[]>`select count(*)::int as n from grok_tasks where id = ${t.id}`;
        return r[0].n;
      });
    expect(await count({ employee_id: AIO, division: 'AI Optimizer', level: 'staff' })).toBe(1);
    expect(await count({ employee_id: AIO_LEAD, division: 'AI Optimizer', level: 'lead' })).toBe(1);
    expect(await count({ employee_id: AIO2, division: 'AI Optimizer', level: 'staff' })).toBe(0);
    expect(await count({ employee_id: CRE_LEAD, division: 'Creative', level: 'lead' })).toBe(0);
  });

  it('AI Optimizer sebagai kolaborator lintas divisi boleh membaca dan membalas', async () => {
    const t = await create(sql, cre(), { judul: 'Creative + AIO', instruksi: 'x', kolaborator: [AIO] }, NOW);
    expect((await get(sql, aio(), t.id)).izin.tulisCatatan).toBe(true);
    const c = await balas(sql, aio(), t.id, 'catatan AIO', `zzg-aiok-${Date.now()}`, later(1));
    expect(c.mode).toBe('catatan'); // tugas masih [Antre]
    await expect(get(sql, aio2(), t.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('grokbot — full event-driven lifecycle (10 edges)', () => {
  it('brief → pertanyaan → batch → hasil → revisi → v2 → terima', async () => {
    const { task, runId, sender } = await newDispatched(cre(), { kolaborator: [CRE2] });
    expect(sender.calls).toHaveLength(1);
    expect(sender.calls[0]).toMatchObject({ schema: 'cdps.grok_task.v1', event: 'brief', task_id: task.id, run_id: runId });
    // 200 does NOT move the task (F2).
    expect((await get(sql, cre(), task.id)).task.status).toBe(STATUS_ANTRE);

    // edge 1: first tool call.
    const g = await toolGet(sql, CFG, { runId, sinceSeq: 0 }, later(10));
    expect(g.status).toBe(STATUS_DIPROSES);
    expect(g.instruksi).toContain(core.DATA_OPEN);

    // edge 3: pertanyaan.
    const q = await toolPostMessage(sql, CFG, { runId, jenis: 'pertanyaan', isi: 'Folder mana?', clientMessageId: nextCmid() }, later(20));
    expect(q).toMatchObject({ statusTugas: STATUS_MENUNGGU_USER, runSelesai: true, slotDilepas: true });
    const notifs = await sql`select recipient_employee_id from notifications where entity_id = ${task.id} and event_type = 'grok.pertanyaan'`;
    expect(notifs.map((n) => n.recipient_employee_id).sort()).toEqual([CRE, CRE2]);

    // Drafts: no webhook, mutable.
    const d1 = await createDraft(sql, cre(), task.id, 'Folder A', later(30));
    await createDraft(sql, cre2(), task.id, 'Folder B juga', later(31));
    await updateDraft(sql, cre(), task.id, d1.id, 'Folder A saja', later(32));
    expect((await listDrafts(sql, cre(), task.id)).map((x) => x.isi)).toEqual(['Folder A saja', 'Folder B juga']);

    // edge 4: Kirim feedback = 1 batch = 1 run = 1 webhook.
    const fb = await kirimFeedback(sql, cre2(), task.id, later(40));
    expect(fb).toMatchObject({ batchNo: 1, jumlahCatatan: 2 });
    expect(fb.task.status).toBe(STATUS_ANTRE);
    expect(await listDrafts(sql, cre(), task.id)).toEqual([]);
    const s2 = fakeSender();
    await claimAndDispatch(sql, CFG, s2.send, later(41));
    expect(s2.calls).toHaveLength(1);
    expect(s2.calls[0]).toMatchObject({ event: 'feedback', batch_no: 1, run_no: 2 });
    // Double click ⇒ rejected, still one batch.
    await expect(kirimFeedback(sql, cre(), task.id, later(42))).rejects.toThrow(MSG_STATUS_KIRIM);

    const run2 = await activeRun(task.id);
    const g2 = await toolGet(sql, CFG, { runId: run2, sinceSeq: 0 }, later(50));
    const batch = g2.pesan.filter((m) => m.batchNo === 1);
    expect(batch).toHaveLength(2);
    expect(batch.every((m) => m.jenis === 'jawaban' && m.isi.startsWith(core.DATA_OPEN))).toBe(true);

    // edge 5: submit_result.
    const r1 = await toolSubmitResult(sql, CFG, { runId: run2, markdown: '# v1', ringkasan: 'ringkas', linkArtefak: null, clientMessageId: nextCmid() }, later(60));
    expect(r1).toMatchObject({ versi: 1, statusTugas: STATUS_HASIL_SIAP });

    // edge 7: revisi batch.
    await createDraft(sql, cre(), task.id, 'Perpendek', later(70));
    const fb2 = await kirimFeedback(sql, cre(), task.id, later(71));
    expect(fb2.task.status).toBe(STATUS_REVISI);
    expect(fb2.task.revisiKe).toBe(1);
    await claimAndDispatch(sql, CFG, fakeSender().send, later(72));
    const run3 = await activeRun(task.id);
    // edge 2 inside the gate, then edge 5 again.
    const r2 = await toolSubmitResult(sql, CFG, { runId: run3, markdown: '# v2', ringkasan: '', linkArtefak: 'https://docs.google.com/d/2', clientMessageId: nextCmid() }, later(80));
    expect(r2.versi).toBe(2);

    // edge 6: only the creator accepts, only at [Hasil Siap].
    await expect(terimaHasil(sql, cre2(), task.id, later(90))).rejects.toThrow(MSG_BUKAN_PEMBUAT_TERIMA);
    const done = await terimaHasil(sql, cre(), task.id, later(91));
    expect(done.status).toBe(STATUS_SELESAI);
    expect(done.hasilDiterimaVersi).toBe(2);
    await expect(terimaHasil(sql, cre(), task.id, later(92))).rejects.toThrow(MSG_TERMINAL);

    const det = await get(sql, cre(), task.id);
    expect(det.results.map((r) => r.versi)).toEqual([2, 1]);
    const msgs = await listMessages(sql, cre(), task.id);
    expect(msgs.map((m) => m.seq)).toEqual(msgs.map((_, i) => i + 1)); // monotone, gap-free
    const transitions = await sql`select after_json->>'status' as s from audit_log
       where entity_type = 'grok_task' and entity_id = ${task.id} and action like 'transition:%' order by id`;
    expect(transitions.length).toBeGreaterThanOrEqual(7);
  });

  it('balas: Menunggu User ⇒ langsung 1 batch + 1 run (draft tertunda ikut); kunci sama ⇒ tanpa batch/run kedua', async () => {
    const { task, runId } = await newDispatched(cre(), { kolaborator: [CRE2] });
    await toolPostMessage(sql, CFG, { runId, jenis: 'pertanyaan', isi: 'Folder mana?', clientMessageId: nextCmid() }, later(1));
    await createDraft(sql, cre2(), task.id, 'catatan lama kolaborator', later(2)); // draft lama tetap ikut
    const key = `zzg-balas-${Date.now()}`;
    const r = await balas(sql, cre(), task.id, '  Folder A  ', key, later(3));
    expect(r).toMatchObject({ mode: 'terkirim', duplikat: false, batchNo: 1, jumlahCatatan: 2 });
    expect(r.task.status).toBe(STATUS_ANTRE);
    expect(await listDrafts(sql, cre(), task.id)).toEqual([]);
    const msgs = (await listMessages(sql, cre(), task.id)).filter((m) => m.batchNo === 1);
    expect(msgs.map((m) => [m.isi, m.createdBy, m.jenis])).toEqual([
      ['catatan lama kolaborator', CRE2, 'jawaban'],
      ['Folder A', CRE, 'jawaban'],
    ]);
    // Klik ganda / retry ⇒ jawaban sama, tidak ada batch atau run baru.
    const again = await balas(sql, cre(), task.id, 'Folder A', key, later(4));
    expect(again).toMatchObject({ mode: 'terkirim', duplikat: true, batchNo: 1, runId: r.mode === 'terkirim' ? r.runId : 'x', jumlahCatatan: 2 });
    expect((await runsOf(task.id)).map((x) => x.event)).toEqual(['brief', 'feedback']);
    // Kunci yang sama dari orang lain ⇒ ditolak, bukan dianggap ulangan.
    await expect(balas(sql, cre2(), task.id, 'Folder A', key, later(5))).rejects.toThrow(MSG_CLIENT_KEY);
    // Batas run aktif tetap: 1 run aktif ⇒ tugas [Antre] ⇒ balasan berikutnya jadi catatan.
    const c = await balas(sql, cre(), task.id, 'tambahan', `${key}-2`, later(6));
    expect(c).toMatchObject({ mode: 'catatan', duplikat: false });
    expect((await runsOf(task.id))).toHaveLength(2);
  });

  it('balas: Hasil Siap ⇒ revisi; Gagal ⇒ coba ulang + balasan; kunci tidak valid / bukan penulis ditolak', async () => {
    const { task, runId } = await newDispatched();
    await toolSubmitResult(sql, CFG, { runId, markdown: '# v1', ringkasan: '', linkArtefak: null, clientMessageId: nextCmid() }, later(1));
    const rv = await balas(sql, cre(), task.id, 'Perpendek', `zzg-rev-${Date.now()}`, later(2));
    expect(rv).toMatchObject({ mode: 'terkirim', batchNo: 1 });
    expect(rv.task).toMatchObject({ status: STATUS_REVISI, revisiKe: 1 });
    const revMsg = (await listMessages(sql, cre(), task.id)).filter((m) => m.batchNo === 1);
    expect(revMsg.map((m) => m.jenis)).toEqual(['revisi']);

    const t = await create(sql, cre(), { judul: 'gagal', instruksi: 'x' }, NOW);
    await claimAndDispatch(sql, CFG, fakeSender([401]).send, NOW);
    const g = await balas(sql, cre(), t.id, 'coba lagi dengan akses baru', `zzg-gagal-${Date.now()}`, later(1));
    expect(g).toMatchObject({ mode: 'terkirim', batchNo: 1, jumlahCatatan: 1 });
    expect(g.task.status).toBe(STATUS_ANTRE);
    expect((await listMessages(sql, cre(), t.id)).some((m) => m.isi === 'Dicoba ulang oleh pengguna.')).toBe(true);

    await expect(balas(sql, cre(), t.id, 'x', 'pendek', later(2))).rejects.toThrow(MSG_CLIENT_KEY);
    await expect(balas(sql, cre(), t.id, '   ', `zzg-kosong-${Date.now()}`, later(2))).rejects.toBeInstanceOf(ValidationError);
    await expect(balas(sql, creLead(), t.id, 'x', `zzg-lead-${Date.now()}`, later(2))).rejects.toThrow(MSG_BUKAN_PENULIS);
    await expect(balas(sql, od(), t.id, 'x', `zzg-od-${Date.now()}`, later(2))).rejects.toThrow(MSG_BUKAN_PENULIS);
  });

  it('catatan saat Bot bekerja ⇒ dikirim OTOMATIS saat Bot bertanya (aktor SISTEM, 1 run); bukan saat Hasil Siap', async () => {
    const { task, runId } = await newDispatched();
    const c1 = await balas(sql, cre(), task.id, 'Fokus fashion', `zzg-auto-${Date.now()}`, NOW);
    expect(c1).toMatchObject({ mode: 'catatan', duplikat: false });
    // Ulangan isi identik dari penulis yang sama tidak menggandakan catatan.
    const c1b = await balas(sql, cre(), task.id, 'Fokus fashion', `zzg-auto2-${Date.now()}`, later(1));
    expect(c1b).toMatchObject({ mode: 'catatan', duplikat: true });
    expect(await listDrafts(sql, cre(), task.id)).toHaveLength(1);

    const q = await toolPostMessage(sql, CFG, { runId, jenis: 'pertanyaan', isi: 'Periode?', clientMessageId: nextCmid() }, later(2));
    expect(q).toMatchObject({ statusTugas: STATUS_ANTRE, runSelesai: true, slotDilepas: true });
    expect(await listDrafts(sql, cre(), task.id)).toEqual([]);
    const rr = await runsOf(task.id);
    expect(rr.map((x) => [x.event, x.status, x.batch_no])).toEqual([['brief', 'selesai', null], ['feedback', 'antre', 1]]);
    const msgs = await listMessages(sql, cre(), task.id);
    expect(msgs.find((m) => m.batchNo === 1)).toMatchObject({ isi: 'Fokus fashion', createdBy: CRE });
    expect(msgs.some((m) => m.peran === 'sistem' && m.isi.includes('dikirim otomatis'))).toBe(true);
    const aud = await sql`select actor_employee_id, after_json->>'otomatis' as oto from audit_log
       where entity_type = 'grok_task' and entity_id = ${task.id} and action = 'grok_feedback_dikirim'`;
    expect(aud.map((a) => [a.actor_employee_id, a.oto])).toEqual([['SISTEM', 'true']]);
    // Notifikasi pertanyaan tetap terkirim (pengguna tahu Bot sempat bertanya).
    const n = await sql`select 1 from notifications where entity_id = ${task.id} and event_type = 'grok.pertanyaan'`;
    expect(n.length).toBeGreaterThan(0);

    // Hasil Siap TIDAK mengirim otomatis: catatan menunggu klik pengguna.
    await claimAndDispatch(sql, CFG, fakeSender().send, later(3));
    const run2 = await activeRun(task.id);
    await toolGet(sql, CFG, { runId: run2, sinceSeq: 0 }, later(4));
    await balas(sql, cre(), task.id, 'catatan saat diproses', `zzg-auto3-${Date.now()}`, later(5));
    const res = await toolSubmitResult(sql, CFG, { runId: run2, markdown: '# v1', ringkasan: '', linkArtefak: null, clientMessageId: nextCmid() }, later(6));
    expect(res.statusTugas).toBe(STATUS_HASIL_SIAP);
    expect(await listDrafts(sql, cre(), task.id)).toHaveLength(1);
    expect((await runsOf(task.id))).toHaveLength(2);
  });

  it('kirim feedback is refused while the Bot works, and needs ≥1 note outside [Gagal]', async () => {
    const { task, runId } = await newDispatched();
    await expect(kirimFeedback(sql, cre(), task.id, NOW)).rejects.toThrow(MSG_STATUS_KIRIM);
    await toolPostMessage(sql, CFG, { runId, jenis: 'kendala', isi: 'Tidak bisa akses', clientMessageId: nextCmid() }, later(5));
    await expect(kirimFeedback(sql, cre(), task.id, later(6))).rejects.toThrow(MSG_BATCH_KOSONG);
    await expect(terimaHasil(sql, cre(), task.id, later(7))).rejects.toThrow(MSG_TERIMA_STATUS);
  });

  it('edge 10: cancel closes the Bot write path and releases the slot', async () => {
    const { task, runId } = await newDispatched();
    await toolGet(sql, CFG, { runId, sinceSeq: 0 }, later(1));
    await expect(batalkan(sql, cre(), task.id, '  ', later(2))).rejects.toThrow(MSG_ALASAN_WAJIB);
    const b = await batalkan(sql, cre(), task.id, 'salah brief', later(3));
    expect(b).toMatchObject({ slotDilepas: true });
    await expect(toolPostMessage(sql, CFG, { runId, jenis: 'progres', isi: 'x', clientMessageId: nextCmid() }, later(4)))
      .rejects.toBeInstanceOf(RunInactiveError);
    await expect(batalkan(sql, cre(), task.id, 'lagi', later(5))).rejects.toThrow(MSG_TERMINAL);
  });

  it('the engine refuses an edge that is not in the table', async () => {
    const t = await create(sql, cre(), { judul: 'e', instruksi: 'x' }, NOW);
    // [Antre] → [Selesai] is not an edge: the transition engine itself rejects it.
    const { statemachine } = await import('@cdps/core');
    const { executors, withTransaction } = await import('@cdps/db');
    const res = await withTransaction(sql, (tx) => statemachine.transition(executors(tx).sm, {
      machine: 'grok_task', entityType: 'grok_task', table: 'grok_tasks', entityId: t.id, to: STATUS_SELESAI, actor: dir(),
    }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toBe(bi.TRANSITION_NOT_ALLOWED);
  });
});

describeDb('grokbot — tool gate, dedupe, immutability', () => {
  it('unknown / non-dispatched / expired run ids are refused', async () => {
    await expect(toolGet(sql, CFG, { runId: '00000000-0000-4000-8000-000000000000', sinceSeq: 0 }, NOW))
      .rejects.toThrow(core.MSG_RUN_TIDAK_AKTIF);
    const t = await create(sql, cre(), { judul: 'g', instruksi: 'x' }, NOW);
    const antre = await activeRun(t.id); // not dispatched yet
    await expect(toolGet(sql, CFG, { runId: antre, sinceSeq: 0 }, NOW)).rejects.toBeInstanceOf(RunInactiveError);
    await claimAndDispatch(sql, CFG, fakeSender().send, NOW);
    await expect(toolGet(sql, CFG, { runId: antre, sinceSeq: 0 }, later(CFG.leaseSeconds + 1)))
      .rejects.toBeInstanceOf(RunInactiveError);
  });

  it('every passing tool call extends the lease; the per-run tool-call cap bites', async () => {
    const { runId } = await newDispatched();
    await toolGet(sql, CFG, { runId, sinceSeq: 0 }, later(2000));
    // 2000 + 2400 > 2400: still alive thanks to the heartbeat.
    await expect(toolGet(sql, CFG, { runId, sinceSeq: 0 }, later(4000))).resolves.toBeTruthy();
    const capped = { ...CFG, maxToolCallsPerRun: 2 };
    await expect(toolGet(sql, capped, { runId, sinceSeq: 0 }, later(4001))).rejects.toMatchObject({ kode: 'batas_tool_call' });
  });

  it('client_message_id dedupes messages and results', async () => {
    const { task, runId } = await newDispatched();
    const id = nextCmid();
    const a = await toolPostMessage(sql, CFG, { runId, jenis: 'progres', isi: 'mulai', clientMessageId: id }, later(1));
    const b = await toolPostMessage(sql, CFG, { runId, jenis: 'progres', isi: 'mulai', clientMessageId: id }, later(2));
    expect(b).toMatchObject({ seq: a.seq, duplikat: true });
    const rid = nextCmid();
    const r = await toolSubmitResult(sql, CFG, { runId, markdown: '# x', ringkasan: '', linkArtefak: null, clientMessageId: rid }, later(3));
    const again = await toolSubmitResult(sql, CFG, { runId, markdown: '# x', ringkasan: '', linkArtefak: null, clientMessageId: rid }, later(4));
    expect(again).toMatchObject({ versi: r.versi, duplikat: true });
    const n = await sql`select count(*)::int as n from grok_results where task_id = ${task.id}`;
    expect(n[0].n).toBe(1);
  });

  it('messages, results, links, tool calls are immutable; drafts are not; brief is frozen', async () => {
    const { task, runId } = await newDispatched(cre(), { links: [{ url: 'https://x.test/a' }] });
    await toolPostMessage(sql, CFG, { runId, jenis: 'progres', isi: 'mulai', clientMessageId: nextCmid() }, later(1));
    await sql`insert into grok_tool_calls (run_id, task_id, tool, ok) values (${runId}, ${task.id}, 'grok_task_get', true)`;
    for (const tbl of ['grok_messages', 'grok_task_links', 'grok_tool_calls']) {
      await expect(sql.unsafe(`update ${tbl} set created_at = now() where task_id = $1`, [task.id])).rejects.toThrow();
      await expect(sql.unsafe(`delete from ${tbl} where task_id = $1`, [task.id])).rejects.toThrow();
    }
    await expect(sql`update grok_tasks set judul = 'diubah' where id = ${task.id}`).rejects.toThrow(/beku/);
    await expect(sql`update grok_tasks set division = 'Ads' where id = ${task.id}`).rejects.toThrow(/beku/);
    await expect(sql`update grok_tasks set pesan_seq = 0 where id = ${task.id}`).rejects.toThrow(/mundur/);
    const dr = await createDraft(sql, cre(), task.id, 'boleh diubah', later(2));
    await expect(updateDraft(sql, cre(), task.id, dr.id, 'sudah diubah', later(3))).resolves.toMatchObject({ isi: 'sudah diubah' });
  });
});

describeDb('grokbot — concurrency, lease, retry, failure', () => {
  it('max 1 active run per task; global MAX_INFLIGHT=1 holds B until A releases (pemicu c)', async () => {
    const a = await newDispatched();
    const b = await create(sql, cre(), { judul: 'B', instruksi: 'x' }, NOW);
    const s = fakeSender();
    await claimAndDispatch(sql, CFG, s.send, later(1));
    expect(s.calls).toHaveLength(0); // A holds the only slot
    expect((await runsOf(b.id))[0].status).toBe('antre');
    // A asks a question ⇒ slot released ⇒ B dispatched without a sweeper.
    const res = await toolPostMessage(sql, CFG, { runId: a.runId, jenis: 'pertanyaan', isi: '?', clientMessageId: nextCmid() }, later(2));
    expect(res.slotDilepas).toBe(true);
    await claimAndDispatch(sql, CFG, s.send, later(3));
    expect(s.calls.map((c) => c.task_id)).toEqual([b.id]);
    // A waiting for the user does not hold a slot; a second run on A is impossible.
    await expect(sql`insert into grok_runs (task_id, run_no, event, status) values (${b.id}, 99, 'brief', 'antre')`).rejects.toThrow();
  });

  it('MAX_INFLIGHT=2 dispatches two tasks in parallel', async () => {
    const x = await create(sql, cre(), { judul: 'X', instruksi: 'x' }, NOW);
    const y = await create(sql, cre(), { judul: 'Y', instruksi: 'x' }, NOW);
    const s = fakeSender();
    await claimAndDispatch(sql, { ...CFG, maxInflight: 2 }, s.send, NOW);
    expect(s.calls.map((c) => c.task_id).sort()).toEqual([x.id, y.id].sort());
  });

  it('dispatch rate brake (MAX_DISPATCH_PER_HOUR)', async () => {
    // An isolated hour per run: rows are append-only, so a fixed hour would
    // collide with the previous local run's dispatches.
    const at = new Date(Date.UTC(2031, 0, 1) + Math.floor(Math.random() * 1e6) * 3600_000);
    await create(sql, cre(), { judul: 'R1', instruksi: 'x' }, at);
    await create(sql, cre(), { judul: 'R2', instruksi: 'x' }, at);
    const s = fakeSender();
    await claimAndDispatch(sql, { ...CFG, maxInflight: 5, maxDispatchPerHour: 1 }, s.send, at);
    expect(s.calls).toHaveLength(1);
  });

  it('webhook 401/403 ⇒ [Gagal] with the exact message; non-2xx ⇒ gagal_kirim for the sweeper', async () => {
    const t = await create(sql, cre(), { judul: '401', instruksi: 'x' }, NOW);
    await claimAndDispatch(sql, CFG, fakeSender([401]).send, NOW);
    const det = await get(sql, cre(), t.id);
    expect(det.task.status).toBe(STATUS_GAGAL);
    expect(det.task.alasanGagal).toBe('[webhook Grok Bot ditolak HTTP 401]');
    expect(det.izin.kirimFeedback).toBe(true);

    // edge 9: retry from [Gagal] without a note resets attempt.
    const fb = await kirimFeedback(sql, cre(), t.id, later(1));
    expect(fb.task.status).toBe(STATUS_ANTRE);
    const rr = await runsOf(t.id);
    expect(rr[rr.length - 1]).toMatchObject({ attempt: 1, status: 'antre' });

    const u = await create(sql, cre2(), { judul: '500', instruksi: 'x' }, NOW);
    await sql`update grok_runs set status = 'dibatalkan' where task_id = ${t.id} and status = 'antre'`;
    await claimAndDispatch(sql, CFG, fakeSender([500]).send, later(2));
    expect((await runsOf(u.id))[0].status).toBe('gagal_kirim');
    expect((await get(sql, cre2(), u.id)).task.status).toBe(STATUS_ANTRE);
    const sw = await sweep(sql, CFG, fakeSender().send, later(3));
    expect(sw.idle).toBe(false);
    const runs = await runsOf(u.id);
    expect(runs.map((r) => [r.status, r.attempt])).toEqual([['gagal', 1], ['dikirim', 2]]);
  });

  it('lease expiry ⇒ stuck ⇒ retried by the next sweep; attempts exhausted ⇒ [Gagal] + notification', async () => {
    const cfg = { ...CFG, leaseSeconds: 120, maxAttempts: 2 };
    const t = await create(sql, cre(), { judul: 'stuck', instruksi: 'x' }, NOW);
    await claimAndDispatch(sql, cfg, fakeSender().send, NOW);
    const r1 = await activeRun(t.id);
    await toolGet(sql, cfg, { runId: r1, sinceSeq: 0 }, later(1)); // [Diproses]
    const sw1 = await sweep(sql, cfg, fakeSender().send, later(600));
    expect(sw1).toMatchObject({ stuck: 1, diulang: 1 });
    expect((await get(sql, cre(), t.id)).task.status).toBe(STATUS_DIPROSES); // stuck is not a task status
    await expect(toolGet(sql, cfg, { runId: r1, sinceSeq: 0 }, later(601))).rejects.toBeInstanceOf(RunInactiveError);
    const sw2 = await sweep(sql, cfg, fakeSender().send, later(1200));
    expect(sw2).toMatchObject({ stuck: 1, gagal: 1 });
    const det = await get(sql, cre(), t.id);
    expect(det.task.status).toBe(STATUS_GAGAL);
    expect(det.task.alasanGagal).toBe('[Grok Bot tidak merespons setelah 2 percobaan]');
    expect(det.runs.map((r) => r.status)).toEqual(['stuck', 'stuck']);
    const n = await sql`select count(*)::int as n from notifications where entity_id = ${t.id} and event_type = 'grok.gagal'`;
    expect(n[0].n).toBe(1);
  });

  it('sweeper is idle outside the WIB window and when there is no work', async () => {
    const saturday = new Date('2026-11-14T03:00:00Z');
    expect(await sweep(sql, CFG, fakeSender().send, saturday)).toMatchObject({ idle: true, alasan: 'di_luar_jendela' });
    expect(await sweep(sql, CFG, fakeSender().send, NOW)).toMatchObject({ idle: true, alasan: 'tanpa_pekerjaan' });
  });

  it('queueStatus reports the queue', async () => {
    await create(sql, cre(), { judul: 'Q', instruksi: 'x' }, NOW);
    const st = await queueStatus(sql, later(60));
    expect(st.antre).toBeGreaterThanOrEqual(1);
    expect(st.usiaRunTertuaDetik).toBeGreaterThanOrEqual(60);
  });
});

describeDb('grokbot — collaborators', () => {
  it('creator manages collaborators (audited); a removed collaborator loses access', async () => {
    const t = await create(sql, cre(), { judul: 'm', instruksi: 'x' }, NOW);
    expect((await setMembers(sql, cre(), t.id, [ADS, CRE], NOW)).map((m) => m.employeeId)).toEqual([ADS]);
    await expect(get(sql, ads(), t.id)).resolves.toBeTruthy();
    await setMembers(sql, cre(), t.id, [], NOW);
    await expect(get(sql, ads(), t.id)).rejects.toBeInstanceOf(ForbiddenError);
    const a = await sql`select count(*)::int as n from audit_log where entity_id = ${t.id} and action = 'grok_kolaborator_diubah'`;
    expect(a[0].n).toBe(2);
    await expect(createDraft(sql, cre(), t.id, 'x'.repeat(8001), NOW)).rejects.toBeInstanceOf(ValidationError);
    await expect(kirimFeedback(sql, ads(), t.id, NOW)).rejects.toBeInstanceOf(ForbiddenError);
    expect(ConflictError).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Retensi — jalur pengosongan isi MATI BAWAAN (migrasi 20261225010000,
// keputusan pemilik 2026-11-09 §G no. 5). Tidak ada pemanggil di kode aplikasi;
// tes ini memanggil fungsinya langsung sebagai admin DB.
// ---------------------------------------------------------------------------
describeDb('grokbot — retensi: grok_kosongkan_isi (mati bawaan, admin-only, ter-audit)', () => {
  const KONF = 'KOSONGKAN ISI GROK';
  const KOSONG = '[dihapus — retensi]';

  it('menolak tanpa GUC / frasa salah; mengosongkan hanya tugas terminal; audit; trigger kembali menyala', async () => {
    const a = await newDispatched();
    await toolGet(sql, CFG, { runId: a.runId, sinceSeq: 0 }, later(1));
    await toolPostMessage(sql, CFG, { runId: a.runId, jenis: 'progres', isi: 'rahasia A', clientMessageId: nextCmid() }, later(2));
    await batalkan(sql, cre(), a.task.id, 'uji retensi', later(3));

    const b = await newDispatched();
    await toolGet(sql, CFG, { runId: b.runId, sinceSeq: 0 }, later(4));
    await toolPostMessage(sql, CFG, { runId: b.runId, jenis: 'progres', isi: 'rahasia B', clientMessageId: nextCmid() }, later(5));

    // Kunci 1: tanpa GUC sesi ⇒ MATI.
    await expect(sql`select grok_kosongkan_isi(now(), ${DIR}, ${KONF}, ${a.task.id})`).rejects.toThrow(/MATI/);
    // Kunci 2: frasa konfirmasi salah.
    await expect(sql.begin(async (tx) => {
      await tx`select set_config('cdps.grok_retensi_aktif', 'on', true)`;
      await tx`select grok_kosongkan_isi(now(), ${DIR}, 'ya', ${a.task.id})`;
    })).rejects.toThrow(/konfirmasi/);

    // Tugas non-terminal tidak pernah tersentuh.
    const nB = await sql.begin(async (tx) => {
      await tx`select set_config('cdps.grok_retensi_aktif', 'on', true)`;
      return (await tx<{ n: number }[]>`select grok_kosongkan_isi(now(), ${DIR}, ${KONF}, ${b.task.id}) as n`)[0].n;
    });
    expect(nB).toBe(0);

    const nA = await sql.begin(async (tx) => {
      await tx`select set_config('cdps.grok_retensi_aktif', 'on', true)`;
      return (await tx<{ n: number }[]>`select grok_kosongkan_isi(now(), ${DIR}, ${KONF}, ${a.task.id}) as n`)[0].n;
    });
    expect(nA).toBe(1);

    const isiA = await sql<{ isi: string }[]>`select isi from grok_messages where task_id = ${a.task.id}`;
    expect(isiA.length).toBeGreaterThan(0);
    expect(isiA.every((m) => m.isi === KOSONG)).toBe(true);
    const isiB = await sql<{ isi: string }[]>`select isi from grok_messages where task_id = ${b.task.id} and peran = 'bot'`;
    expect(isiB.map((m) => m.isi)).toContain('rahasia B');

    const audit = await sql<{ actor_employee_id: string; after_json: { pesan_dikosongkan: number } }[]>`
      select actor_employee_id, after_json from audit_log
       where entity_type = 'grok_task' and entity_id = ${a.task.id} and action = 'grok.retensi_kosongkan'`;
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_employee_id).toBe(DIR);
    expect(audit[0].after_json.pesan_dikosongkan).toBe(isiA.length);

    // Trigger immutability kembali menyala: UPDATE langsung tetap ditolak.
    const trg = await sql<{ tgenabled: string }[]>`
      select tgenabled from pg_trigger
       where tgname in ('trg_grok_messages_no_update', 'trg_grok_results_no_update')`;
    expect(trg.map((t) => t.tgenabled)).toEqual(['O', 'O']);
    await expect(sql`update grok_messages set isi = 'x' where task_id = ${a.task.id}`).rejects.toThrow(/append-only/);

    // Idempoten: jalan ulang tidak menulis audit baru.
    const lagi = await sql.begin(async (tx) => {
      await tx`select set_config('cdps.grok_retensi_aktif', 'on', true)`;
      return (await tx<{ n: number }[]>`select grok_kosongkan_isi(now(), ${DIR}, ${KONF}, ${a.task.id}) as n`)[0].n;
    });
    expect(lagi).toBe(0);
  });

  it('hanya admin DB: EXECUTE tertutup untuk anon, authenticated, service_role', async () => {
    const r = await sql<{ r: string; ok: boolean }[]>`
      select r, has_function_privilege(r, 'grok_kosongkan_isi(timestamptz,varchar,text,varchar)', 'EXECUTE') as ok
        from unnest(array['anon','authenticated','service_role']) as r`;
    expect(r.every((x) => x.ok === false)).toBe(true);
  });
});
