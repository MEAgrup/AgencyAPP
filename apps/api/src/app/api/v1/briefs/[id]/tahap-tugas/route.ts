/**
 * /api/v1/briefs/{id}/tahap-tugas — tugas tahap per output satu Brief (PR-B).
 *
 * GET: matriks aset × tahap (scope peran, service-role + gerbang SQL).
 * POST: Leader Creative / Director menugaskan / mengalihkan PIC satu tahap
 *   untuk satu/banyak output. Body `{ tahap, asset_ids, pic_employee_id,
 *   due_date?, instruksi?, referensi_tugas_id? }`. Riwayat ganti PIC:
 *   audit_log `tahap_tugas.reassign`.
 */
import { creativeTahap } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { tahapTugasToWire, toAssignTahapInput, type AssignTahapBody } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const rows = await creativeTahap.listTahapTugas(db(), actor, { briefId: id });
    return json({ data: rows.map(tahapTugasToWire) });
  });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<AssignTahapBody>(request);
    const rows = await creativeTahap.assignTahap(db(), actor, id, toAssignTahapInput(b));
    return json({ data: rows.map(tahapTugasToWire) });
  });
}
