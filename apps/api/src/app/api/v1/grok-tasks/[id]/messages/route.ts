/** GET /api/v1/grok-tasks/{id}/messages?after_seq= — chat urut `seq` (polling FE). */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { readAsActor } from '@/lib/db';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json } from '@/lib/http';
import { grokMessageToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const after = Number(new URL(request.url).searchParams.get('after_seq') ?? '0');
    const rows = await readAsActor(actor, (sql) => grokbot.listMessages(sql, actor, id, Number.isFinite(after) ? after : 0));
    return json({ data: rows.map(grokMessageToWire) });
  }));
}
