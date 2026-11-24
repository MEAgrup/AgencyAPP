/**
 * GET /api/v1/creative/peran-saya — peran Creative efektif caller
 * (`{ peran: string[] }`), dipakai FE untuk menyalakan tombol QC SMO dan
 * menyembunyikan Self-Claim bagi SMO/Content Strategist (PR-A, Boy #4).
 */
import { creativeQc } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const peran = await creativeQc.getPeranSaya(db(), actor);
    return json({ peran });
  });
}
