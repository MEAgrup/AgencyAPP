/** PUT/DELETE /api/v1/grok-tasks/{id}/drafts/{draftId} — ubah / hapus satu draft. */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { BadRequestError, handle, json, readJson } from '@/lib/http';
import { grokDraftToWire } from '@/lib/wire';

type Ctx = { params: Promise<{ id: string; draftId: string }> };

function draftIdOf(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new BadRequestError('draft id tidak valid');
  return n;
}

export async function PUT(request: Request, ctx: Ctx): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id, draftId } = await ctx.params;
    const b = await readJson<{ isi?: string }>(request);
    const d = await grokbot.updateDraft(db(), actor, id, draftIdOf(draftId), b.isi ?? '');
    return json(grokDraftToWire(d));
  }));
}

export async function DELETE(request: Request, ctx: Ctx): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id, draftId } = await ctx.params;
    await grokbot.deleteDraft(db(), actor, id, draftIdOf(draftId));
    return json({ ok: true });
  }));
}
