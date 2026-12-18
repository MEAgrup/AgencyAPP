/**
 * POST /api/v1/account/master-deck/{id}/sunting {revisi, ops[]} — terapkan operasi sunting sebagai SATU
 * revisi (`canTulisMasterDeck`). `revisi` = revisi yang dilihat penyunting; basi ⇒ 409. PRD M23 §3.3.
 *
 * `ops` diteruskan apa adanya: kuncinya (`op`, `path`, `kunci`, `slide`, `nilai`, `index`) kata tunggal,
 * jadi tidak ada penerjemahan snake↔camel; validasinya di `masterdeck.validasiOp` (mesin murni).
 */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { masterDeckSuntingToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { revisi?: unknown; ops?: unknown };
    return json(masterDeckSuntingToWire(await masterdeck.suntingDeck(db(), actor, (await ctx.params).id, { revisi: body.revisi, ops: body.ops })));
  });
}
