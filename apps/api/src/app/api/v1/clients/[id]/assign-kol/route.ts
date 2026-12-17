/**
 * POST /api/v1/clients/{id}/assign-kol — LSEB-52: tetapkan PIC KOL default
 * SATU KALI pada level klien dari Antrean Intake. Body: { kol_id }. Gerbang =
 * Tetapkan PIC Brief KOL (Director, SPV yang mencakup divisi KOL). PIC wajib
 * staff KOL aktif. Forbidden → 403, PIC tidak valid → 400, klien belum
 * dirilis → 404.
 */
import { account } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { intakeKolAssignmentToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ kol_id?: string }>(request);
    const res = await account.assignIntakeKol(db(), actor, id, b.kol_id ?? '');
    return json(intakeKolAssignmentToWire(res));
  });
}
