/**
 * POST /api/v1/kontrak/{id}/buat-ulang — "Buat Ulang Draft" / "Coba Lagi":
 * versi baru dari Data Kontrak terkini. Hanya eksplisit (draft tidak pernah
 * ditimpa diam-diam). [Draft]/[Direview] saja.
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { kontrakDepsWajib } from '@/lib/kontrak-storage';
import { kontrakDraftDetailToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    return json(kontrakDraftDetailToWire(await kontrak.buatUlang(db(), kontrakDepsWajib(), actor, id)));
  });
}
