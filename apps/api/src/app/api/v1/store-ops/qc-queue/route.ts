/**
 * GET /api/v1/store-ops/qc-queue — antrean QC Creative milik Store Operation
 * (aset yang diteruskan AM, lintas Brief) dengan info klien, brief, jenis
 * output + link, tanggal diteruskan, AM pengirim, catatan AM (OD 22 Nov, PR-A).
 *
 * Service-role dengan gerbang eksplisit + filter keras (pola listMyAssets):
 * join services→clients di bawah RLS menghapus baris untuk Store Ops (O52).
 */
import { creativeQc } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { storeOpsQcItemToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await creativeQc.listStoreOpsQcQueue(db(), actor);
    return json({ data: rows.map(storeOpsQcItemToWire) });
  });
}
