/** POST /api/v1/account/brand-deck/{id}/pratinjau {jenis} — rakit tanpa simpan → payload + QC (`canTulisDeck`). PRD M22 §6.6. */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { brandDeckPratinjauToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { jenis?: unknown };
    return json(brandDeckPratinjauToWire(await branddeck.pratinjauDeck(db(), actor, (await ctx.params).id, body.jenis)));
  });
}
