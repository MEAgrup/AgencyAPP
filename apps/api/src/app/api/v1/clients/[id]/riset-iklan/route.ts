/**
 * GET /api/v1/clients/{id}/riset-iklan — hasil riset terbaru klien ini (Shopee
 * Screening SKU dan/atau TikTok Ads Scanner) untuk form Buat Kampanye: hanya SKU
 * yang layak + video winning-nya (2026-12-23). Hak baca = hak baca run-nya.
 */
import { adsriset } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { hasilRisetToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const rows = await adsriset.risetTerbaru(db(), actor, id);
    return json({ data: rows.map(hasilRisetToWire) });
  });
}
