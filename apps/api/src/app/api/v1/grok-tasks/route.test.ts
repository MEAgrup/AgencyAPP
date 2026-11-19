/**
 * /api/v1/grok-tasks (+ detail, drafts, kirim-feedback, batal) — route wiring
 * M21: flag mati ⇒ 404, tanpa token ⇒ 401, wire snake_case dengan null
 * eksplisit, gerbang 403/409 dengan pesan BI persis. Cakupan aturan lengkap ada
 * di packages/domain/src/grokbot.test.ts.
 */
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { grokbot as core } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { GET as LIST, POST as CREATE } from './route';
import { GET as DETAIL } from './[id]/route';
import { POST as ADD_DRAFT } from './[id]/drafts/route';
import { POST as KIRIM } from './[id]/kirim-feedback/route';
import { POST as BALAS } from './[id]/balas/route';
import { POST as BATAL } from './[id]/batal/route';

const SECRET = 'test-jwt-secret-grok-tasks';
const saved = { jwt: process.env.SUPABASE_JWT_SECRET, en: process.env.GROKBOT_ENABLED, url: process.env.GROKBOT_WEBHOOK_URL };

beforeAll(() => { process.env.SUPABASE_JWT_SECRET = SECRET; });
beforeEach(() => { process.env.GROKBOT_ENABLED = '1'; delete process.env.GROKBOT_WEBHOOK_URL; });
afterAll(() => {
  for (const [k, v] of [['SUPABASE_JWT_SECRET', saved.jwt], ['GROKBOT_ENABLED', saved.en], ['GROKBOT_WEBHOOK_URL', saved.url]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

function sign(employeeId: string, division: string, level = 'staff'): string {
  const b64 = (x: string) => Buffer.from(x).toString('base64url');
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64(JSON.stringify({
    app_metadata: { employee_id: employeeId, division, level, od: false, director: false },
    exp: Math.floor(Date.now() / 1000) + 3600,
  }));
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`;
}

const OWNER = 'ZZGR-CRE-STAFF';
const OTHER = 'ZZGR-ADS-STAFF';
const owner = sign(OWNER, 'Creative');
// Tim AI Optimizer — divisi CDPS persis `AI Optimizer` (M17, keputusan 2026-11-11).
const AIO = 'ZZGR-AIO-STAFF';
const AIO2 = 'ZZGR-AIO-STAFF2';
const aio = sign(AIO, 'AI Optimizer');
const aio2 = sign(AIO2, 'AI Optimizer');
const aioLead = sign('ZZGR-AIO-LEAD', 'AI Optimizer', 'lead');
const other = sign(OTHER, 'Ads');

function req(path: string, token: string | null, method = 'GET', body?: unknown): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`http://localhost/api/v1/grok-tasks${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe('grok-tasks — before the DB', () => {
  it('flag server off (menu FE boleh menyala) ⇒ 503 `[Fitur Grok Bot belum aktif]`, bukan crash', async () => {
    process.env.GROKBOT_ENABLED = '0';
    const res = await LIST(req('', owner));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: core.MSG_FITUR_BELUM_AKTIF });
    const cr = await CREATE(req('', owner, 'POST', { judul: 'a', instruksi: 'b' }));
    expect(cr.status).toBe(503);
    expect(await cr.json()).toEqual({ ok: false, error: '[Fitur Grok Bot belum aktif]' });
    delete process.env.GROKBOT_ENABLED; // env hilang = mati juga (fail-closed)
    expect((await LIST(req('', owner))).status).toBe(503);
  });

  it('no token ⇒ 401', async () => {
    expect((await LIST(req('', null))).status).toBe(401);
  });
});

const URL = process.env.DATABASE_URL;
describe.skipIf(!URL)('grok-tasks — against the DB', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = createClient(URL!);
    for (const [id, div] of [[OWNER, 'Creative'], [OTHER, 'Ads'], [AIO, 'ACCOUNT'], [AIO2, 'ACCOUNT'], ['ZZGR-AIO-LEAD', 'ACCOUNT']]) {
      await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${id}, ${id}, ${`${id}@zzg.test`}, ${div}, 'ZZG TANPA ROLE MAPPING', true, 'ZZG-TEST')
        on conflict (employee_id) do nothing`;
    }
  });
  afterAll(async () => {
    await sql`update grok_runs r set status = 'dibatalkan' from grok_tasks t
               where t.id = r.task_id and t.created_by in (${OWNER}, ${AIO}) and r.status in ('antre','dikirim','berjalan','gagal_kirim')`;
    await sql.end();
  });

  it('tim AI Optimizer: buat tugas, lihat di daftar & detail, balas; rekan non-kolaborator tidak melihat', async () => {
    const res = await CREATE(req('', aio, 'POST', { judul: 'AIO route', instruksi: 'Optimasi judul SKU' }));
    expect(res.status).toBe(201);
    const t = await res.json();
    expect(t).toMatchObject({ division: 'AI Optimizer', created_by: AIO, status: '[Antre]' });
    const list = await (await LIST(req('?mine=1', aio))).json();
    expect(list.data.some((r: { id: string }) => r.id === t.id)).toBe(true);
    const det = await DETAIL(req(`/${t.id}`, aio), ctx(t.id));
    expect(det.status).toBe(200);
    expect((await det.json()).izin).toMatchObject({ tulis_catatan: true, terima: false, batal: true, kelola_kolaborator: true }); // terima baru aktif di [Hasil Siap]
    const b = await BALAS(req(`/${t.id}/balas`, aio, 'POST', { isi: 'catatan AIO', client_key: 'route-aio-0001' }), ctx(t.id));
    expect(b.status).toBe(200);
    // Lead AI Optimizer membaca tugas divisinya (RLS), rekan staf non-kolaborator tidak.
    expect((await DETAIL(req(`/${t.id}`, aioLead), ctx(t.id))).status).toBe(200);
    expect((await DETAIL(req(`/${t.id}`, aio2), ctx(t.id))).status).toBe(404);
    expect((await DETAIL(req(`/${t.id}`, other), ctx(t.id))).status).toBe(404);
  });

  it('create ⇒ 201 snake_case wire with explicit nulls; list/detail; gates', async () => {
    const bad = await CREATE(req('', owner, 'POST', { judul: 'x', instruksi: 'y', links: [{ url: 'bukan-url' }] }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe(core.MSG_LINK_INVALID);

    const res = await CREATE(req('', owner, 'POST', { judul: 'Route', instruksi: 'Isi', links: [{ url: 'https://docs.google.com/d/9' }] }));
    expect(res.status).toBe(201);
    const t = await res.json();
    expect(t).toMatchObject({ status: '[Antre]', division: 'Creative', run_seq: 1, dimulai_pada: null, hasil_diterima_versi: null });
    expect(Object.keys(t)).toContain('gagal_pada');

    const list = await (await LIST(req('?mine=1', owner))).json();
    expect(list.data.some((r: { id: string }) => r.id === t.id)).toBe(true);
    expect(list).toHaveProperty('next_cursor');

    const det = await (await DETAIL(req(`/${t.id}`, owner), ctx(t.id))).json();
    expect(det.links).toEqual([{ urutan: 1, url: 'https://docs.google.com/d/9', label: '' }]);
    expect(det.izin).toEqual({ tulis_catatan: true, kirim_feedback: false, terima: false, batal: true, kelola_kolaborator: true });
    // Antrean bersifat global: e2e M21 (file lain, paralel) boleh sudah men-dispatch
    // run ini. Yang dikunci di sini bentuk wire-nya — kunci hadir, null eksplisit
    // selama masih antre.
    expect(det.runs[0]).toMatchObject({ run_no: 1 });
    expect(Object.keys(det.runs[0])).toContain('lease_until');
    if (det.runs[0].status === 'antre') expect(det.runs[0].lease_until).toBeNull();
    else expect(det.runs[0].status).toBe('dikirim');

    // RLS hides the row from an outsider ⇒ not found, never a leak of its existence.
    expect((await DETAIL(req(`/${t.id}`, other), ctx(t.id))).status).toBe(404);
    expect((await ADD_DRAFT(req(`/${t.id}/drafts`, owner, 'POST', { isi: 'catatan' }), ctx(t.id))).status).toBe(201);

    // Balas saat tugas masih antre ⇒ catatan (null eksplisit untuk kunci batch).
    const bc = await BALAS(req(`/${t.id}/balas`, owner, 'POST', { isi: 'balasan saat antre', client_key: 'route-key-0001' }), ctx(t.id));
    expect(bc.status).toBe(200);
    const bcj = await bc.json();
    expect(bcj).toMatchObject({ mode: 'catatan', duplikat: false, batch_no: null, run_id: null, jumlah_catatan: null });
    expect(bcj.draft).toMatchObject({ isi: 'balasan saat antre', created_by: OWNER });
    const badKey = await BALAS(req(`/${t.id}/balas`, owner, 'POST', { isi: 'x', client_key: 'pendek' }), ctx(t.id));
    expect(badKey.status).toBe(400);
    expect((await badKey.json()).error).toBe('[kunci balasan tidak valid, muat ulang halaman lalu coba lagi]');
    expect((await BALAS(req(`/${t.id}/balas`, other, 'POST', { isi: 'x', client_key: 'route-key-0002' }), ctx(t.id))).status).toBe(403);

    const k = await KIRIM(req(`/${t.id}/kirim-feedback`, owner, 'POST'), ctx(t.id));
    expect(k.status).toBe(409);
    expect((await k.json()).error).toBe('[kirim feedback hanya bisa saat status Menunggu User, Hasil Siap, atau Gagal]');

    const noReason = await BATAL(req(`/${t.id}/batal`, owner, 'POST', { alasan: '' }), ctx(t.id));
    expect(noReason.status).toBe(400);
    const b = await BATAL(req(`/${t.id}/batal`, owner, 'POST', { alasan: 'tes' }), ctx(t.id));
    expect((await b.json()).status).toBe('[Dibatalkan]');
  });
});
