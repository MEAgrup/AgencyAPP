/**
 * POST /api/v1/grok-tasks/{id}/balas — { isi, client_key } — balasan pengguna
 * dalam SATU langkah (keputusan pemilik 2026-11-11):
 *  - Menunggu User / Hasil Siap / Gagal ⇒ balasan + draft tertunda jadi SATU
 *    batch ⇒ SATU run ⇒ dispatch SETELAH commit (edge 4 / 7 / 9).
 *  - Antre / Diproses / Revisi ⇒ disimpan sebagai catatan (mode `catatan`).
 * `client_key` membuat panggilan ulang idempoten (tidak ada batch/run kedua).
 */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { dispatchGrokQueue } from '@/lib/grok-dispatch';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json, readJson } from '@/lib/http';
import { grokDraftToWire, grokTaskToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ isi?: string; client_key?: string }>(request);
    const r = await grokbot.balas(db(), actor, id, b.isi ?? '', b.client_key ?? '');
    if (r.mode === 'catatan') {
      return json({
        mode: r.mode, duplikat: r.duplikat, task: grokTaskToWire(r.task), draft: grokDraftToWire(r.draft),
        batch_no: null, run_id: null, jumlah_catatan: null,
      });
    }
    if (!r.duplikat) await dispatchGrokQueue();
    return json({
      mode: r.mode, duplikat: r.duplikat, task: grokTaskToWire(r.task), draft: null,
      batch_no: r.batchNo, run_id: r.runId, jumlah_catatan: r.jumlahCatatan,
    });
  }));
}
