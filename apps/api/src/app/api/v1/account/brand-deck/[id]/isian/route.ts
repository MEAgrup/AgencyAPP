/** POST /api/v1/account/brand-deck/{id}/isian {kunci, channel, nilai} — tambah isian append-only (`canTulisDeck`). PRD M22 §2.7. */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { brandDeckIsianToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { kunci?: unknown; channel?: unknown; nilai?: unknown };
    return json(brandDeckIsianToWire(await branddeck.tulisIsian(db(), actor, (await ctx.params).id, body)), 201);
  });
}
