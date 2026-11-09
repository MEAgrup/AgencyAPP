/**
 * /api/v1/grok-tasks — M21 Tugas Grok Bot (docs/prd/CDPS_Module21_Tugas_Grok_Bot.md §10).
 *
 * GET:  tugas yang boleh dilihat aktor (RLS + scope SQL), terbaru dulu.
 *       ?status=&mine=1&limit=&cursor=
 * POST: brief baru ⇒ `[Antre]` + run `brief` ⇒ dispatch SETELAH commit (pemicu a).
 *       Body: { judul, instruksi, links?: [{url, label?}], kolaborator?: [employee_id] }.
 *
 * Flag `GROKBOT_ENABLED` mati ⇒ 404 `[integrasi Grok Bot belum dikonfigurasi]`.
 */
import { page } from '@cdps/core';
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db, readAsActor } from '@/lib/db';
import { dispatchGrokQueue } from '@/lib/grok-dispatch';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json, readJson } from '@/lib/http';
import { grokTaskToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const q = new URL(request.url).searchParams;
    const req = page.parseRequest(q.get('limit'), q.get('cursor'));
    const result = await readAsActor(actor, (sql) =>
      grokbot.list(sql, actor, { status: q.get('status') ?? '', mine: q.get('mine') === '1' }, req));
    return json({ data: result.rows.map(grokTaskToWire), next_cursor: result.nextCursor });
  }));
}

export async function POST(request: Request): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const b = await readJson<{
      judul?: string; instruksi?: string; links?: { url?: string; label?: string }[]; kolaborator?: string[];
    }>(request);
    const t = await grokbot.create(db(), actor, {
      judul: b.judul ?? '',
      instruksi: b.instruksi ?? '',
      links: Array.isArray(b.links) ? b.links : [],
      kolaborator: Array.isArray(b.kolaborator) ? b.kolaborator : [],
    });
    await dispatchGrokQueue();
    return json(grokTaskToWire(t), 201);
  }));
}
