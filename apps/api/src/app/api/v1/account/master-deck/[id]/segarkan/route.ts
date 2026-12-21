/**
 * POST /api/v1/account/master-deck/{id}/segarkan {revisi} — tarik ulang data Laporan PDT + Strategi;
 * bidang yang sudah diisi AM dipertahankan (`canTulisMasterDeck`). PRD M23 §3.4.
 */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { masterDeckSuntingToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { revisi?: unknown };
    return json(masterDeckSuntingToWire(await masterdeck.segarkanData(db(), actor, (await ctx.params).id, { revisi: body.revisi })));
  });
}
