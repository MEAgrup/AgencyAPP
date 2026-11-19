/**
 * POST /api/v1/grok-tasks/{id}/kirim-feedback — seluruh draft ⇒ SATU batch ⇒
 * SATU run ⇒ dispatch SETELAH commit (pemicu b; edge 4 / 7 / 9).
 */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { dispatchGrokQueue } from '@/lib/grok-dispatch';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json } from '@/lib/http';
import { grokTaskToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const r = await grokbot.kirimFeedback(db(), actor, id);
    await dispatchGrokQueue();
    return json({ task: grokTaskToWire(r.task), batch_no: r.batchNo, run_id: r.runId, jumlah_catatan: r.jumlahCatatan });
  }));
}
