/**
 * GET /api/v1/briefs/{id}/assets/qc-status — posisi QC (am_review |
 * store_ops_qc | am_final) dan riwayat langkah QC setiap aset Brief (PR-A).
 * Dibaca lewat `readAsActor`: RLS assets/asset_qc_langkah memikul scope baris.
 */
import { creativeQc } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { readAsActor } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { assetQcStatusToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const rows = await readAsActor(actor, (sql) => creativeQc.listBriefQcStatus(sql, actor, id));
    return json({ data: rows.map(assetQcStatusToWire) });
  });
}
