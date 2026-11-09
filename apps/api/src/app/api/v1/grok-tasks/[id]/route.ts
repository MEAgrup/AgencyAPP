/** GET /api/v1/grok-tasks/{id} — detail tugas + link, kolaborator, hasil, riwayat run, izin aktor. */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { readAsActor } from '@/lib/db';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json } from '@/lib/http';
import { grokTaskDetailToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const d = await readAsActor(actor, (sql) => grokbot.get(sql, actor, id));
    return json(grokTaskDetailToWire(d));
  }));
}
