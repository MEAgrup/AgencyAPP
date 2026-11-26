/** POST /api/v1/account/brand-deck/kiriman/{kid}/narasi {slot} — revisi narasi baru, hanya saat [Draf] (`canTulisDeck`). PRD M22 §2.8. */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { BadRequestError, handle, json } from '@/lib/http';
import { brandDeckNarasiToWire } from '@/lib/wire';

function parseKid(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new BadRequestError('id is required (positive integer)');
  return n;
}

export async function POST(request: Request, ctx: { params: Promise<{ kid: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { slot?: unknown };
    const kid = parseKid((await ctx.params).kid);
    return json(brandDeckNarasiToWire(await branddeck.suntingNarasi(db(), actor, kid, body.slot)), 201);
  });
}
