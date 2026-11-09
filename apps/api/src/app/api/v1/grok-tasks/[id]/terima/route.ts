/** POST /api/v1/grok-tasks/{id}/terima — pembuat menerima hasil (edge 6, `[Hasil Siap]` → `[Selesai]`). */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json } from '@/lib/http';
import { grokTaskToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    return json(grokTaskToWire(await grokbot.terimaHasil(db(), actor, id)));
  }));
}
