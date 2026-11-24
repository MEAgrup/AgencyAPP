/**
 * GET /api/v1/creative/revisi-queue — antrean Leader "Revisi — tentukan PIC":
 * aset Creative [Revision Requested] + asal revisi (SMO/AM/Store Ops), catatan,
 * link versi sebelumnya, PIC sekarang (PR-A). Leader Creative, Director, OD.
 */
import { creativeQc } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { revisiItemToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await creativeQc.listRevisiQueue(db(), actor);
    return json({ data: rows.map(revisiItemToWire) });
  });
}
