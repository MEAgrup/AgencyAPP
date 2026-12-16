/**
 * POST /api/v1/tasks/{id}/submit — the division-side brief_task submit edge (M12 §3).
 * Body (optional): { output_link } — "Link hasil pengerjaan", written atomically
 * with [In Progress]→[Submitted]; mandatory for the divisions in
 * `task.BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS` (keputusan 2026-12-16), optional
 * otherwise. An empty body stays valid (older clients). Returns the transition result.
 */
import { task } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, readOptionalJson, transitionResponse } from '@/lib/http';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readOptionalJson<{ output_link?: unknown }>(request);
    const link = typeof b.output_link === 'string' ? b.output_link : '';
    return transitionResponse(await task.submitTask(db(), actor, id, link));
  });
}
