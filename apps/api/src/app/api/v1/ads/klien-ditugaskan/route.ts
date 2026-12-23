/**
 * GET /api/v1/ads/klien-ditugaskan — klien yang dipegang advertiser lewat Assign
 * Advertiser, termasuk yang Brief-nya belum dibuat AM (2026-12-23). Staff Ads:
 * penugasannya sendiri; SPV Ads / Director / OD: semua. Service-role karena
 * `services` tidak terbaca Ads lewat RLS — cakupannya ditegakkan domain.
 */
import { account } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { klienAdvertiserToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await account.klienAdvertiser(db(), actor);
    return json({ data: rows.map(klienAdvertiserToWire) });
  });
}
