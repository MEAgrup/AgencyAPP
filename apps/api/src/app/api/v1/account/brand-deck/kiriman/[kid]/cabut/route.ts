/** POST /api/v1/account/brand-deck/kiriman/{kid}/cabut — [Terbit] → [Dicabut] {alasan} (`canTulisDeck`). PRD M22 §2.10. */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { BadRequestError, handle, json } from '@/lib/http';
import { brandDeckKirimanDetailToWire } from '@/lib/wire';

function parseKid(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new BadRequestError('id is required (positive integer)');
  return n;
}

export async function POST(request: Request, ctx: { params: Promise<{ kid: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const kid = parseKid((await ctx.params).kid);
    const body = (await request.json().catch(() => ({}))) as { alasan?: unknown };
    return json(brandDeckKirimanDetailToWire(await branddeck.cabut(db(), actor, kid, body.alasan)));
  });
}
