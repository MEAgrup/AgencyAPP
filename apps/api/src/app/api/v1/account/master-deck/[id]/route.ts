/** GET /api/v1/account/master-deck/{id} — identitas deck + status per slide (`canBacaMasterDeck`). PRD M23 §6. */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { masterDeckDetailToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json(masterDeckDetailToWire(await masterdeck.bacaDeck(db(), actor, (await ctx.params).id)));
  });
}
