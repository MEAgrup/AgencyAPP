/**
 * POST /api/v1/grok-tasks/{id}/batal — { alasan } (edge 10). Pembuat / Lead
 * divisi / Director. Run aktif ⇒ `dibatalkan` (Bot kehilangan hak tulis); slot
 * yang dilepas langsung dipakai run antre berikutnya (pemicu c).
 */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { dispatchGrokQueue } from '@/lib/grok-dispatch';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json, readJson } from '@/lib/http';
import { grokTaskToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ alasan?: string }>(request);
    const r = await grokbot.batalkan(db(), actor, id, b.alasan ?? '');
    if (r.slotDilepas) await dispatchGrokQueue();
    return json(grokTaskToWire(r.task));
  }));
}
