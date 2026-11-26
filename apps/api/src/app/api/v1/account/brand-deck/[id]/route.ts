/** GET /api/v1/account/brand-deck/{id} — detail deck, kiriman, isian terbaru (`canBacaDeck`). PRD M22 §6.6. */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { brandDeckDetailToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json(brandDeckDetailToWire(await branddeck.bacaDeck(db(), actor, (await ctx.params).id)));
  });
}
