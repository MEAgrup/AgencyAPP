/**
 * POST /api/v1/clients/{id}/assign-advertiser — LSEB-52: tetapkan PIC
 * Advertiser default PER LAYANAN dari Antrean Intake. Body:
 * { assignments: [{ service_id, advertiser_id }] } — "satu PIC untuk semua
 * layanan" = advertiser yang sama di setiap baris. Gerbang = Tetapkan PIC Brief
 * Ads (Director, SPV Ads, SPV/Head Account). Advertiser wajib staff Ads aktif.
 * Forbidden → 403, layanan/PIC tidak valid → 400, klien belum dirilis → 404.
 */
import { account } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { intakeAdvertiserAssignmentToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ assignments?: { service_id?: string; advertiser_id?: string }[] }>(request);
    const items = Array.isArray(b.assignments)
      ? b.assignments.map((x) => ({ serviceId: x?.service_id ?? '', advertiserId: x?.advertiser_id ?? '' }))
      : [];
    const res = await account.assignIntakeAdvertisers(db(), actor, id, items);
    return json(intakeAdvertiserAssignmentToWire(res));
  });
}
