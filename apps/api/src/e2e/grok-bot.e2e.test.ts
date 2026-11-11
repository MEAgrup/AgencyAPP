/**
 * Uji terima M21 Tugas Grok Bot — dijalankan LEWAT RUTE, dengan Grok Bot palsu.
 *
 * Dua jahitan yang dibuktikan dari ujung ke ujung (plan v4 §C PR-5):
 *   1. **CDPS → Grok Bot:** route user (`POST /grok-tasks`, `kirim-feedback`) dan
 *      route MCP (pelepasan slot) memicu dispatch; webhook palsu (fetch di-stub)
 *      menerima payload yang sungguhan dari `buildWebhookPayload`.
 *   2. **Grok Bot → CDPS:** bot palsu memakai `run_id` DARI PAYLOAD itu untuk
 *      memanggil `POST /grok-mcp` (JSON-RPC `tools/call`) dengan Bearer rahasia.
 *
 * Rantai: brief → webhook 1× → pertanyaan → 2 catatan → kirim-feedback (1 run,
 * 1 webhook) → submit_result v1 → catatan revisi → kirim-feedback → v2 → terima.
 * Invarian: jumlah webhook untuk tugas = jumlah run = jumlah event. Tugas yang
 * `[Menunggu User]` tidak memegang slot. Tugas dibatalkan ⇒ tool call ditolak.
 *
 * Antrean dispatch bersifat global (berbagi DB dengan file tes lain yang jalan
 * paralel), jadi semua hitungan di sini difilter per `task_id`, dan batas
 * in-flight/jam dinaikkan supaya run file lain tidak menahan slot tes ini.
 *
 * Dilewati bila `DATABASE_URL` tak diset. Baris ber-awalan `ZZGE-`.
 */
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient, type Sql } from '@cdps/db';
import { grokbot as core } from '@cdps/core';

import { POST as CREATE } from '../app/api/v1/grok-tasks/route';
import { GET as DETAIL } from '../app/api/v1/grok-tasks/[id]/route';
import { GET as MESSAGES } from '../app/api/v1/grok-tasks/[id]/messages/route';
import { GET as DRAFTS, POST as ADD_DRAFT } from '../app/api/v1/grok-tasks/[id]/drafts/route';
import { POST as KIRIM } from '../app/api/v1/grok-tasks/[id]/kirim-feedback/route';
import { POST as BALAS } from '../app/api/v1/grok-tasks/[id]/balas/route';
import { POST as TERIMA } from '../app/api/v1/grok-tasks/[id]/terima/route';
import { POST as BATAL } from '../app/api/v1/grok-tasks/[id]/batal/route';
import { POST as MCP } from '../app/api/v1/grok-mcp/route';

const URL_DB = process.env.DATABASE_URL;
const JWT = 'e2e-grok-jwt-secret';
const MCP_SECRET = 'e2e-grok-mcp-secret-0123456789';
const HOOK = 'https://grok.e2e.test/hook';
const EMP = 'ZZGE-CRE-STAFF';
const KOL = 'ZZGE-ADS-STAFF';

const ENV_KEYS = [
  'SUPABASE_JWT_SECRET', 'GROKBOT_ENABLED', 'GROKBOT_WEBHOOK_URL', 'GROKBOT_WEBHOOK_KEY',
  'GROKBOT_MCP_SECRET', 'GROKBOT_MAX_INFLIGHT', 'GROKBOT_MAX_DISPATCH_PER_HOUR',
] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function sign(employeeId: string, division: string): string {
  const b64 = (x: string) => Buffer.from(x).toString('base64url');
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64(JSON.stringify({
    app_metadata: { employee_id: employeeId, division, level: 'staff', od: false, director: false },
    exp: Math.floor(Date.now() / 1000) + 3600,
  }));
  return `${h}.${p}.${createHmac('sha256', JWT).update(`${h}.${p}`).digest('base64url')}`;
}
const owner = sign(EMP, 'Creative');
const kol = sign(KOL, 'Ads');

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
function req(path: string, token: string, method = 'GET', body?: unknown): Request {
  return new Request(`http://localhost/api/v1/grok-tasks${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// --- Grok Bot palsu ----------------------------------------------------------
interface Hook { task_id: string; run_id: string; event: string; batch_no: number | null; run_no: number }
const hooks: Hook[] = [];
const hooksFor = (taskId: string) => hooks.filter((h) => h.task_id === taskId);
let rpcId = 0;
let cmid = 0;

async function tool(name: string, args: Record<string, unknown>) {
  const res = await MCP(new Request('http://localhost/api/v1/grok-mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${MCP_SECRET}`, 'content-type': 'application/json', 'x-forwarded-for': '10.9.9.9' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }),
  }));
  expect(res.status).toBe(200);
  const r = (await res.json()) as { result: { isError: boolean; structuredContent: Record<string, unknown> } };
  return r.result;
}
const clientMsgId = () => `zzge-${Date.now()}-${++cmid}`;

describe.skipIf(!URL_DB)('M21 e2e — rantai penuh lewat rute + Grok Bot palsu', () => {
  let sql: Sql;

  beforeAll(async () => {
    process.env.SUPABASE_JWT_SECRET = JWT;
    process.env.GROKBOT_ENABLED = '1';
    process.env.GROKBOT_WEBHOOK_URL = HOOK;
    process.env.GROKBOT_WEBHOOK_KEY = 'e2e-key';
    process.env.GROKBOT_MCP_SECRET = MCP_SECRET;
    process.env.GROKBOT_MAX_INFLIGHT = '50';
    process.env.GROKBOT_MAX_DISPATCH_PER_HOUR = '100000';
    vi.stubGlobal('fetch', async (url: string, init: { body: string; headers: Record<string, string> }) => {
      expect(url).toBe(HOOK);
      hooks.push(JSON.parse(init.body) as Hook);
      return new Response('{"ok":true}', { status: 200 });
    });
    sql = createClient(URL_DB!);
    for (const [id, div] of [[EMP, 'Creative'], [KOL, 'Ads']] as const) {
      await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${id}, ${id}, ${`${id.toLowerCase()}@zzg.test`}, ${div}, 'ZZG TANPA ROLE MAPPING', true, 'ZZG-TEST')
        on conflict (employee_id) do nothing`;
    }
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await sql`update grok_runs r set status = 'dibatalkan' from grok_tasks t
               where t.id = r.task_id and t.created_by = ${EMP} and r.status in ('antre','dikirim','berjalan','gagal_kirim')`;
    await sql`delete from grok_task_drafts d using grok_tasks t where t.id = d.task_id and t.created_by = ${EMP}`;
    await sql.end();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  });

  it('brief → pertanyaan → 2 catatan → 1 feedback → v1 → revisi → v2 → terima', async () => {
    // 1. Brief: route membuat tugas + run brief, lalu dispatch ⇒ tepat 1 webhook.
    const cr = await CREATE(req('', owner, 'POST', {
      judul: 'E2E riset kompetitor', instruksi: 'Ringkas 3 kompetitor utama.',
      links: [{ url: 'https://docs.google.com/document/d/e2e', label: 'Brief' }], kolaborator: [KOL],
    }));
    expect(cr.status).toBe(201);
    const task = (await cr.json()) as { id: string; status: string };
    expect(hooksFor(task.id)).toHaveLength(1);
    const brief = hooksFor(task.id)[0];
    expect(brief).toMatchObject({ event: 'brief', batch_no: null, run_no: 1 });

    // 2. Bot membaca lalu bertanya ⇒ [Menunggu User], run selesai.
    const g = await tool(core.TOOL_GET, { run_id: brief.run_id, since_seq: 0 });
    expect(g.isError).toBe(false);
    expect(g.structuredContent).toMatchObject({ task_id: task.id, status: '[Diproses]' });
    const q = await tool(core.TOOL_POST_MESSAGE, {
      run_id: brief.run_id, jenis: 'pertanyaan', isi: 'Kompetitor di kategori apa?', client_message_id: clientMsgId(),
    });
    expect(q.structuredContent).toMatchObject({ status_tugas: '[Menunggu User]', run_selesai: true });

    // Tugas yang menunggu user tidak memegang slot apa pun.
    const aktif = await sql`select count(*)::int n from grok_runs where task_id = ${task.id} and status in ('antre','dikirim','berjalan')`;
    expect(aktif[0].n).toBe(0);

    // 3. Dua catatan (pembuat + kolaborator) lalu SATU kirim-feedback ⇒ 1 run, 1 webhook.
    expect((await ADD_DRAFT(req(`/${task.id}/drafts`, owner, 'POST', { isi: 'Kategori skincare.' }), ctx(task.id))).status).toBe(201);
    expect((await ADD_DRAFT(req(`/${task.id}/drafts`, kol, 'POST', { isi: 'Fokus TikTok Shop.' }), ctx(task.id))).status).toBe(201);
    const kf = await KIRIM(req(`/${task.id}/kirim-feedback`, kol, 'POST'), ctx(task.id));
    expect(kf.status).toBe(200);
    expect(await kf.json()).toMatchObject({ batch_no: 1, jumlah_catatan: 2 });
    expect(hooksFor(task.id)).toHaveLength(2);
    const fb1 = hooksFor(task.id)[1];
    expect(fb1).toMatchObject({ event: 'feedback', batch_no: 1, run_no: 2 });
    const drafts = (await (await DRAFTS(req(`/${task.id}/drafts`, owner), ctx(task.id))).json()) as { data: unknown[] };
    expect(drafts.data).toEqual([]);

    // 4. Bot membaca batch 1 (dua catatan) lalu menyerahkan hasil v1.
    const g2 = await tool(core.TOOL_GET, { run_id: fb1.run_id, since_seq: 0 });
    const userMsgs = (g2.structuredContent.pesan as { peran: string; batch_no: number | null }[])
      .filter((m) => m.peran === 'user');
    expect(userMsgs).toHaveLength(2);
    expect(userMsgs.every((m) => m.batch_no === 1)).toBe(true);
    const v1 = await tool(core.TOOL_SUBMIT_RESULT, {
      run_id: fb1.run_id, ringkasan: 'v1', markdown: '# Hasil v1', client_message_id: clientMsgId(),
    });
    expect(v1.structuredContent).toMatchObject({ versi: 1, status_tugas: '[Hasil Siap]', run_selesai: true });

    // 5. Revisi: satu catatan, kirim ⇒ [Revisi], webhook ke-3; bot menyerahkan v2.
    await ADD_DRAFT(req(`/${task.id}/drafts`, owner, 'POST', { isi: 'Tambah tabel harga.' }), ctx(task.id));
    const kf2 = await (await KIRIM(req(`/${task.id}/kirim-feedback`, owner, 'POST'), ctx(task.id))).json();
    expect(kf2).toMatchObject({ batch_no: 2, jumlah_catatan: 1, task: { status: '[Revisi]' } });
    expect(hooksFor(task.id)).toHaveLength(3);
    const fb2 = hooksFor(task.id)[2];
    expect(fb2).toMatchObject({ event: 'feedback', batch_no: 2, run_no: 3 });
    await tool(core.TOOL_GET, { run_id: fb2.run_id, since_seq: 0 });
    const v2 = await tool(core.TOOL_SUBMIT_RESULT, {
      run_id: fb2.run_id, ringkasan: 'v2', markdown: '# Hasil v2\n\n| a | b |', client_message_id: clientMsgId(),
    });
    expect(v2.structuredContent).toMatchObject({ versi: 2, status_tugas: '[Hasil Siap]' });

    // 6. Terima ⇒ [Selesai], versi diterima = 2.
    const tr = await TERIMA(req(`/${task.id}/terima`, owner, 'POST'), ctx(task.id));
    expect(tr.status).toBe(200);
    expect(await tr.json()).toMatchObject({ status: '[Selesai]', hasil_diterima_versi: 2 });

    // Invarian: webhook = run = event (brief + 2 feedback).
    const runs = await sql`select count(*)::int n from grok_runs where task_id = ${task.id}`;
    expect(runs[0].n).toBe(3);
    expect(hooksFor(task.id).map((h) => h.event)).toEqual(['brief', 'feedback', 'feedback']);
    const det = (await (await DETAIL(req(`/${task.id}`, owner), ctx(task.id))).json()) as {
      results: { versi: number }[]; runs: { status: string }[];
    };
    expect(det.results.map((r) => r.versi)).toEqual([2, 1]); // terbaru dulu
    expect(det.runs.every((r) => r.status === 'selesai')).toBe(true);
    const msgs = (await (await MESSAGES(req(`/${task.id}/messages`, owner), ctx(task.id))).json()) as { data: { seq: number }[] };
    const seqs = msgs.data.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
  });

  it('balas langsung: catatan saat Bot bekerja → terkirim otomatis saat Bot bertanya; balasan → 1 run; ulangan kunci → tanpa run kedua', async () => {
    const cr = await CREATE(req('', owner, 'POST', { judul: 'E2E balas langsung', instruksi: 'Ringkas tren minggu ini.', kolaborator: [KOL] }));
    const task = (await cr.json()) as { id: string };
    const brief = hooksFor(task.id)[0];
    await tool(core.TOOL_GET, { run_id: brief.run_id, since_seq: 0 }); // [Diproses]

    // Bot sedang bekerja ⇒ balasan jadi CATATAN, tanpa webhook baru.
    const c1 = await (await BALAS(req(`/${task.id}/balas`, owner, 'POST', { isi: 'Fokus kategori fashion.', client_key: 'e2e-busy-0001' }), ctx(task.id))).json();
    expect(c1).toMatchObject({ mode: 'catatan', duplikat: false, batch_no: null, run_id: null, task: { status: '[Diproses]' } });
    expect(c1.draft.isi).toBe('Fokus kategori fashion.');
    const c1b = await (await BALAS(req(`/${task.id}/balas`, owner, 'POST', { isi: 'Fokus kategori fashion.', client_key: 'e2e-busy-0001' }), ctx(task.id))).json();
    expect(c1b).toMatchObject({ mode: 'catatan', duplikat: true });
    expect(hooksFor(task.id)).toHaveLength(1);

    // Bot bertanya ⇒ catatan tertunda TERKIRIM OTOMATIS (batch 1, run 2) dan route MCP men-dispatch.
    const q = await tool(core.TOOL_POST_MESSAGE, { run_id: brief.run_id, jenis: 'pertanyaan', isi: 'Periode berapa?', client_message_id: clientMsgId() });
    expect(q.structuredContent).toMatchObject({ status_tugas: '[Antre]', run_selesai: true });
    expect(hooksFor(task.id)).toHaveLength(2);
    const fb1 = hooksFor(task.id)[1];
    expect(fb1).toMatchObject({ event: 'feedback', batch_no: 1, run_no: 2 });
    expect((await (await DRAFTS(req(`/${task.id}/drafts`, owner), ctx(task.id))).json()).data).toEqual([]);

    // Bot bertanya lagi ⇒ [Menunggu User]; balasan pengguna LANGSUNG jadi batch 2 + run 3 + webhook.
    await tool(core.TOOL_GET, { run_id: fb1.run_id, since_seq: 0 });
    await tool(core.TOOL_POST_MESSAGE, { run_id: fb1.run_id, jenis: 'pertanyaan', isi: 'Pasar mana?', client_message_id: clientMsgId() });
    const body = { isi: 'Indonesia, 7 hari terakhir.', client_key: 'e2e-reply-0002' };
    const r1 = await BALAS(req(`/${task.id}/balas`, kol, 'POST', body), ctx(task.id));
    expect(r1.status).toBe(200);
    const j1 = await r1.json();
    expect(j1).toMatchObject({ mode: 'terkirim', duplikat: false, batch_no: 2, jumlah_catatan: 1, draft: null, task: { status: '[Antre]' } });
    expect(hooksFor(task.id)).toHaveLength(3);
    expect(hooksFor(task.id)[2]).toMatchObject({ event: 'feedback', batch_no: 2, run_no: 3, run_id: j1.run_id });

    // Klik ganda / retry jaringan dengan kunci yang sama ⇒ jawaban sama, TANPA batch/run/webhook baru.
    const j2 = await (await BALAS(req(`/${task.id}/balas`, kol, 'POST', body), ctx(task.id))).json();
    expect(j2).toMatchObject({ mode: 'terkirim', duplikat: true, batch_no: 2, run_id: j1.run_id });
    expect(hooksFor(task.id)).toHaveLength(3);
    const runs = await sql`select count(*)::int n from grok_runs where task_id = ${task.id}`;
    expect(runs[0].n).toBe(3);

    // Hasil Siap ⇒ balasan langsung jadi revisi.
    const fb2 = hooksFor(task.id)[2];
    await tool(core.TOOL_GET, { run_id: fb2.run_id, since_seq: 0 });
    await tool(core.TOOL_SUBMIT_RESULT, { run_id: fb2.run_id, ringkasan: 'v1', markdown: '# v1', client_message_id: clientMsgId() });
    const rv = await (await BALAS(req(`/${task.id}/balas`, owner, 'POST', { isi: 'Tambah grafik.', client_key: 'e2e-revisi-0003' }), ctx(task.id))).json();
    expect(rv).toMatchObject({ mode: 'terkirim', batch_no: 3, task: { status: '[Revisi]', revisi_ke: 1 } });
    expect(hooksFor(task.id)).toHaveLength(4);
  });

  it('tugas dibatalkan ⇒ tool call dengan run_id-nya ditolak run_tidak_aktif', async () => {
    const cr = await CREATE(req('', owner, 'POST', { judul: 'E2E batal', instruksi: 'x' }));
    const task = (await cr.json()) as { id: string };
    expect(hooksFor(task.id)).toHaveLength(1);
    const runId = hooksFor(task.id)[0].run_id;
    const bt = await BATAL(req(`/${task.id}/batal`, owner, 'POST', { alasan: 'tidak jadi' }), ctx(task.id));
    expect(bt.status).toBe(200);
    expect(await bt.json()).toMatchObject({ status: '[Dibatalkan]' });
    const r = await tool(core.TOOL_GET, { run_id: runId });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ kode: 'run_tidak_aktif' });
    const p = await tool(core.TOOL_SUBMIT_RESULT, { run_id: runId, markdown: 'x', client_message_id: clientMsgId() });
    expect(p.structuredContent).toMatchObject({ kode: 'run_tidak_aktif' });
  });
});
