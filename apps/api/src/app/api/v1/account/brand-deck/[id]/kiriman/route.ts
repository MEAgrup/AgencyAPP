/** POST /api/v1/account/brand-deck/{id}/kiriman {jenis} — rakit + bekukan, narasi revisi 0, publikasi [Draf] (`canTulisDeck`). PRD M22 §6.6. */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { brandDeckKirimanDetailToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { jenis?: unknown };
    return json(brandDeckKirimanDetailToWire(await branddeck.rakitKiriman(db(), actor, (await ctx.params).id, body.jenis)), 201);
  });
}
