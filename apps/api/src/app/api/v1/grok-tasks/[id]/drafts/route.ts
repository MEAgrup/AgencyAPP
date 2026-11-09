/**
 * /api/v1/grok-tasks/{id}/drafts — catatan feedback DRAFT (mutable, tanpa webhook).
 * GET: daftar draft. POST: { isi } — pembuat/kolaborator.
 */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db, readAsActor } from '@/lib/db';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json, readJson } from '@/lib/http';
import { grokDraftToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const rows = await readAsActor(actor, (sql) => grokbot.listDrafts(sql, actor, id));
    return json({ data: rows.map(grokDraftToWire) });
  }));
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ isi?: string }>(request);
    const d = await grokbot.createDraft(db(), actor, id, b.isi ?? '');
    return json(grokDraftToWire(d), 201);
  }));
}
