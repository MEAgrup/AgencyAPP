/**
 * GET /api/v1/kontrak/{id} — detail draft SPK: versi, Ringkasan, pratinjau,
 * penyimpangan, banner "Data Kontrak berubah", aksi yang boleh. Keputusan
 * 2026-12-15 (Draft Kontrak Otomatis).
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { kontrakDeps } from '@/lib/kontrak-storage';
import { kontrakDraftDetailToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    return json(kontrakDraftDetailToWire(await kontrak.getDraft(db(), kontrakDeps(), actor, id)));
  });
}
