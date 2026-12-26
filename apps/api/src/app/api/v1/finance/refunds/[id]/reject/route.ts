/**
 * POST /api/v1/finance/refunds/{id}/reject — "Tolak Pengajuan". Finance /
 * Director, bukan pengaju; Catatan Finance wajib. Tanpa efek ke Payment
 * History, Kinerja Sales, maupun status layanan. Body: { catatan_finance }.
 */
import { refund } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { refundResultToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ catatan_finance?: string }>(request);
    const r = await refund.rejectRefund(db(), actor, id, b.catatan_finance ?? '');
    return json(refundResultToWire(r));
  });
}
