/**
 * GET /api/v1/finance/refunds/{id} — detail "Verifikasi Refund · RFD-…":
 * pengajuan + batas Nilai Refund Disetujui (`maksimal_refund`) + apakah actor
 * ini boleh memutus (`boleh_diputus`).
 */
import { refund } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { refundDetailToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    return json(refundDetailToWire(await refund.getRefund(db(), actor, id)));
  });
}
