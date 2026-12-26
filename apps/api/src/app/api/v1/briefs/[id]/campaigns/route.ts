/**
 * POST /api/v1/briefs/{id}/campaigns — create an Ad Campaign under an Ads Brief
 * [In Progress] (M8 §4 Rule 1). Ads staff/lead or Director. Langsung [Active] bila
 * tanggal mulainya sudah tiba (ADS-MULAI-OTOMATIS). Body `riset` opsional:
 * { run_id, sku: [kode], video: [url] } — isinya disusun server dari run-nya.
 */
import { adsriset } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { campaignToWire, toCampaignInput, toPilihanRiset } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<Parameters<typeof toCampaignInput>[0] & Parameters<typeof toPilihanRiset>[0]>(request);
    const c = await adsriset.createCampaignDenganRiset(db(), actor, id, toCampaignInput(b), toPilihanRiset(b));
    return json(campaignToWire(c));
  });
}
