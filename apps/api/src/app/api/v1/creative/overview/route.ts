/**
 * GET /api/v1/creative/overview — Leader Overview Dashboard (PR-B): ringkasan
 * produksi, progres per peran, workload per PIC, bottleneck per antrean. Semua
 * angka diturunkan saat baca (aturan rumah #4). Leader Creative, Account lead,
 * OD, Director.
 */
import { creativeTahap } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { creativeOverviewToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json(creativeOverviewToWire(await creativeTahap.creativeOverview(db(), actor)));
  });
}
