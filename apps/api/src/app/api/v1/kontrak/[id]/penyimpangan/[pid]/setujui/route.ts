/** POST /api/v1/kontrak/{id}/penyimpangan/{pid}/setujui — Director menyetujui (paraf) penyimpangan KUNING. */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { kontrakDeps } from '@/lib/kontrak-storage';
import { kontrakDraftDetailToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string; pid: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id, pid } = await ctx.params;
    return json(kontrakDraftDetailToWire(await kontrak.setujuiPenyimpangan(db(), kontrakDeps(), actor, id, pid)));
  });
}
