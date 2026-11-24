/**
 * GET /api/v1/creative/qc-queue — antrean QC SMO lintas Brief: aset [Submitted]
 * seluruh Brief Creative + ringkasan menunggu / lolos & revisi hari ini (PR-A,
 * Boy 18 Nov). SMO, Leader Creative, Director, OD (baca).
 * Service-role dengan gerbang eksplisit (pola listMyAssets / O52).
 */
import { creativeQc } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { smoQcQueueToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const q = await creativeQc.listSmoQcQueue(db(), actor);
    return json(smoQcQueueToWire(q));
  });
}
