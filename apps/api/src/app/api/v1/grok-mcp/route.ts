/**
 * /api/v1/grok-mcp — MCP server CDPS untuk Grok Bot (plan v4 §10b; PRD M21 §8.2).
 *
 * Streamable HTTP STATELESS, JSON-RPC 2.0, protokol 2025-06-18:
 *   POST  initialize · notifications/* (202) · ping · tools/list · tools/call
 *   GET   405 (tanpa stream SSE) · DELETE 204 (tanpa sesi)
 * Auth: flag `GROKBOT_ENABLED` (mati ⇒ 404) → bearer `GROKBOT_MCP_SECRET` ATAU
 * access token OAuth (`GROKBOT_OAUTH_ENABLED=1`, lihat lib/grok-oauth.ts)
 * constant-time (kosong ⇒ 401 semua) → rate limit per IP → gerbang kedua
 * `run_id` hidup di domain. Tiga tool saja; nol tool baca entitas CDPS lain,
 * nol tool tindakan. Log `grok_tool_calls` tanpa body.
 */
import { grokbot as core } from '@cdps/core';
import { grokbot } from '@cdps/domain';
import { db } from '@/lib/db';
import { dispatchGrokQueue } from '@/lib/grok-dispatch';
import { grokMcpAuthOk, grokMcpRateOk, grokMcpUnauthorized } from '@/lib/grok-mcp-auth';
import { grokConfig, grokEnabled, grokDisabledResponse } from '@/lib/grokbot-flag';
import { clientIp, json } from '@/lib/http';
import { grokToolGetToWire, grokToolPostToWire, grokToolSubmitToWire } from '@/lib/wire';

const PROTOCOL_VERSION = '2025-06-18';
const SUPPORTED = new Set(['2025-06-18', '2025-03-26']);

type Id = string | number | null;
interface RpcRequest { jsonrpc?: string; id?: Id; method?: unknown; params?: unknown }

const rpcResult = (id: Id, result: unknown): Response => json({ jsonrpc: '2.0', id, result });
const rpcError = (id: Id, code: number, message: string, status = 200): Response =>
  json({ jsonrpc: '2.0', id, error: { code, message } }, status);

function toolOutput(structured: Record<string, unknown>, isError = false): Record<string, unknown> {
  return { content: [{ type: 'text', text: JSON.stringify(structured) }], structuredContent: structured, isError };
}

async function callTool(name: string, args: unknown): Promise<{ out: Record<string, unknown>; slotDilepas: boolean; kode: string; runId: string | null }> {
  const v = core.validateToolArgs(name, args);
  if (!v.ok) {
    return { out: toolOutput({ kode: 'argumen_tidak_valid', pesan: v.error }, true), slotDilepas: false, kode: 'argumen_tidak_valid', runId: null };
  }
  const cfg = grokConfig();
  const sql = db();
  const runId = v.value.args.runId;
  try {
    switch (v.value.tool) {
      case core.TOOL_GET: {
        const r = await grokbot.toolGet(sql, cfg, v.value.args);
        return { out: toolOutput(grokToolGetToWire(r)), slotDilepas: false, kode: 'ok', runId };
      }
      case core.TOOL_POST_MESSAGE: {
        const r = await grokbot.toolPostMessage(sql, cfg, v.value.args);
        return { out: toolOutput(grokToolPostToWire(r)), slotDilepas: r.slotDilepas, kode: r.duplikat ? 'duplikat' : 'ok', runId };
      }
      case core.TOOL_SUBMIT_RESULT: {
        const r = await grokbot.toolSubmitResult(sql, cfg, v.value.args);
        return { out: toolOutput(grokToolSubmitToWire(r)), slotDilepas: r.slotDilepas, kode: r.duplikat ? 'duplikat' : 'ok', runId };
      }
    }
  } catch (e) {
    if (e instanceof Error && e.name === 'GrokRunInactiveError') {
      const kode = (e as grokbot.RunInactiveError).kode;
      return { out: toolOutput({ kode, pesan: core.MSG_RUN_TIDAK_AKTIF }, true), slotDilepas: false, kode, runId };
    }
    throw e;
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!grokEnabled()) return grokDisabledResponse();
  if (!grokMcpAuthOk(request)) return grokMcpUnauthorized(request);
  if (!grokMcpRateOk(clientIp(request))) return json({ error: 'rate limit' }, 429);

  const raw = await request.text();
  let msg: RpcRequest;
  try {
    msg = JSON.parse(raw) as RpcRequest;
  } catch {
    return rpcError(null, -32700, 'parse error', 400);
  }
  if (msg === null || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(null, -32600, 'invalid request', 400);
  }
  const isNotification = !('id' in msg) || msg.id === undefined;
  if (isNotification) return new Response(null, { status: 202 });
  const id: Id = msg.id ?? null;
  const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>;

  switch (msg.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL_VERSION;
      return rpcResult(id, {
        protocolVersion: SUPPORTED.has(asked) ? asked : PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: core.MCP_SERVER_LABEL, version: '1.0.0' },
        instructions: core.MCP_ATURAN,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: core.TOOL_DEFINITIONS });
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : '';
      if (!(core.TOOL_NAMES as readonly string[]).includes(name)) return rpcError(id, -32602, `tool tidak dikenal: ${name}`);
      const started = Date.now();
      let res: Awaited<ReturnType<typeof callTool>> | null = null;
      try {
        res = await callTool(name, params.arguments ?? {});
      } catch (e) {
        console.error('[grok-mcp] tool error', e instanceof Error ? e.message : e);
      } finally {
        const runId = res?.runId ?? null;
        try {
          const sql = db();
          const taskId = runId ? await grokbot.taskIdOfRun(sql, runId).catch(() => null) : null;
          await grokbot.logToolCall(sql, {
            runId, taskId, tool: name, ok: res !== null && res.out.isError === false, kode: res?.kode ?? 'error_server',
            ukuranArg: raw.length, durasiMs: Date.now() - started,
          });
        } catch {
          /* log operasional tidak boleh menggagalkan tool call */
        }
        console.info(JSON.stringify({ evt: 'grok.tool', tool: name, run_id: runId, kode: res?.kode ?? 'error_server', ms: Date.now() - started }));
      }
      if (!res) return rpcError(id, -32603, 'internal error');
      if (res.slotDilepas) await dispatchGrokQueue(); // pemicu (c)
      return rpcResult(id, res.out);
    }
    default:
      return rpcError(id, -32601, `method tidak dikenal: ${String(msg.method)}`);
  }
}

export async function GET(): Promise<Response> {
  if (!grokEnabled()) return grokDisabledResponse();
  return new Response(null, { status: 405, headers: { allow: 'POST, DELETE' } });
}

export async function DELETE(): Promise<Response> {
  if (!grokEnabled()) return grokDisabledResponse();
  return new Response(null, { status: 204 });
}
