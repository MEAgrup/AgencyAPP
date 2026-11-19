/**
 * POST /api/v1/grok-mcp — MCP server M21 (plan v4 §10b): flag, bearer, JSON-RPC
 * surface without a DB; tools/call against the migrated DB when DATABASE_URL is set
 * (dead run_id ⇒ `run_tidak_aktif`; live run ⇒ get + pertanyaan + tool-call log).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { grokbot as core, permission } from '@cdps/core';
import { grokbot } from '@cdps/domain';
import { createClient, type Sql } from '@cdps/db';
import { DELETE, GET, POST } from './route';

const SECRET = 'zz-grok-mcp-secret';
const saved = { en: process.env.GROKBOT_ENABLED, sec: process.env.GROKBOT_MCP_SECRET, url: process.env.GROKBOT_WEBHOOK_URL };

beforeEach(() => {
  process.env.GROKBOT_ENABLED = '1';
  process.env.GROKBOT_MCP_SECRET = SECRET;
  delete process.env.GROKBOT_WEBHOOK_URL; // no outbound dispatch from tests
});
afterAll(() => {
  for (const [k, v] of [['GROKBOT_ENABLED', saved.en], ['GROKBOT_MCP_SECRET', saved.sec], ['GROKBOT_WEBHOOK_URL', saved.url]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

let nextIp = 0;
function rpc(body: unknown, auth = `Bearer ${SECRET}`): Request {
  nextIp += 1;
  return new Request('http://localhost/api/v1/grok-mcp', {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json', 'x-forwarded-for': `10.9.0.${nextIp % 250}` },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('grok-mcp — gates', () => {
  it('flag off ⇒ 404 with the BI message on every verb', async () => {
    process.env.GROKBOT_ENABLED = '';
    for (const res of [await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'ping' })), await GET(), await DELETE()]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ ok: false, error: core.MSG_BELUM_DIKONFIGURASI });
    }
  });

  it('missing / wrong bearer ⇒ 401; empty secret ⇒ 401 even with a bearer', async () => {
    expect((await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, 'Bearer salah'))).status).toBe(401);
    process.env.GROKBOT_MCP_SECRET = '';
    expect((await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, 'Bearer '))).status).toBe(401);
  });

  it('GET 405, DELETE 204 (stateless, no SSE)', async () => {
    expect((await GET()).status).toBe(405);
    expect((await DELETE()).status).toBe(204);
  });
});

describe('grok-mcp — JSON-RPC surface', () => {
  it('initialize negotiates 2025-06-18 and advertises tools', async () => {
    const r = await (await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }))).json();
    expect(r.result.protocolVersion).toBe('2025-06-18');
    expect(r.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(r.result.serverInfo.name).toBe('cdps-grok-tasks');
  });

  it('notifications get 202 with no body; ping returns {}', async () => {
    const n = await POST(rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    expect(n.status).toBe(202);
    expect(await (await POST(rpc({ jsonrpc: '2.0', id: 'p', method: 'ping' }))).json()).toEqual({ jsonrpc: '2.0', id: 'p', result: {} });
  });

  it('tools/list returns exactly the three tools', async () => {
    const r = await (await POST(rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }))).json();
    expect(r.result.tools.map((t: { name: string }) => t.name)).toEqual(['grok_task_get', 'grok_task_post_message', 'grok_task_submit_result']);
  });

  it('parse error, invalid request, unknown method, unknown tool, bad arguments', async () => {
    expect((await POST(rpc('{nope'))).status).toBe(400);
    expect((await POST(rpc({ id: 1, method: 'ping' }))).status).toBe(400);
    expect((await (await POST(rpc({ jsonrpc: '2.0', id: 3, method: 'resources/list' }))).json()).error.code).toBe(-32601);
    expect((await (await POST(rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'hapus_semua' } }))).json()).error.code).toBe(-32602);
    const bad = await (await POST(rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'grok_task_get', arguments: { run_id: 'x' } } }))).json();
    expect(bad.result.isError).toBe(true);
    expect(bad.result.structuredContent.kode).toBe('argumen_tidak_valid');
  });
});

const URL = process.env.DATABASE_URL;
describe.skipIf(!URL)('grok-mcp — tools/call against the DB', () => {
  let sql: Sql;
  const EMP = 'ZZGM-CRE-STAFF';
  const actor: permission.Actor = { employeeId: EMP, role: permission.makeRole({ division: 'Creative', level: 'staff' }) };

  beforeAll(async () => {
    sql = createClient(URL!);
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${EMP}, ${EMP}, 'zzgm@zzg.test', 'Creative', 'ZZG TANPA ROLE MAPPING', true, 'ZZG-TEST')
      on conflict (employee_id) do nothing`;
  });
  afterAll(async () => {
    await sql`update grok_runs r set status = 'dibatalkan' from grok_tasks t
               where t.id = r.task_id and t.created_by = ${EMP} and r.status in ('antre','dikirim','berjalan','gagal_kirim')`;
    await sql.end();
  });

  it('a dead run_id is refused with run_tidak_aktif (and logged without body)', async () => {
    const dead = '00000000-0000-4000-8000-0000000000aa';
    const r = await (await POST(rpc({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'grok_task_get', arguments: { run_id: dead } } }))).json();
    expect(r.result.isError).toBe(true);
    expect(r.result.structuredContent).toEqual({ kode: 'run_tidak_aktif', pesan: core.MSG_RUN_TIDAK_AKTIF });
    const log = await sql`select ok, kode from grok_tool_calls where run_id = ${dead} order by id desc limit 1`;
    expect(log[0]).toMatchObject({ ok: false, kode: 'run_tidak_aktif' });
  });

  it('a live run: get ⇒ [Diproses]; pertanyaan ⇒ [Menunggu User]; then the run is dead', async () => {
    const t = await grokbot.create(sql, actor, { judul: 'mcp route', instruksi: 'x' });
    // Simulate THIS run's dispatch only — claimAndDispatch is global and would
    // race other test files sharing the queue.
    const run = (await sql<{ id: string }[]>`
      update grok_runs set status = 'dikirim', dispatched_at = now(), lease_until = now() + interval '1 hour'
       where task_id = ${t.id} and status in ('antre','dikirim') returning id`)[0].id;
    const g = await (await POST(rpc({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'grok_task_get', arguments: { run_id: run } } }))).json();
    expect(g.result.isError).toBe(false);
    expect(g.result.structuredContent).toMatchObject({ task_id: t.id, status: '[Diproses]', hasil_terakhir: null });
    const p = await (await POST(rpc({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: {
      name: 'grok_task_post_message', arguments: { run_id: run, jenis: 'pertanyaan', isi: 'Folder mana?', client_message_id: `zz-${Date.now()}` },
    } }))).json();
    expect(p.result.structuredContent).toMatchObject({ status_tugas: '[Menunggu User]', run_selesai: true, duplikat: false });
    const again = await (await POST(rpc({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'grok_task_get', arguments: { run_id: run } } }))).json();
    expect(again.result.structuredContent.kode).toBe('run_tidak_aktif');
  });
});
