/** GET /api/v1/account/brand-deck/kiriman/{kid} — payload beku + narasi terbaru/terpaku + publikasi + QC ulang (`canBacaDeck`). PRD M22 §6.6. */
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

export async function GET(request: Request, ctx: { params: Promise<{ kid: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const kid = parseKid((await ctx.params).kid);
    return json(brandDeckKirimanDetailToWire(await branddeck.bacaKiriman(db(), actor, kid)));
  });
}
