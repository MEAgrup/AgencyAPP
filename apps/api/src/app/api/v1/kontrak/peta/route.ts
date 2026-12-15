/**
 * GET /api/v1/kontrak/peta — peta Master Service → varian SPK (2A–2I).
 * PUT `{ master_service_id, varian | null }` — Director / Sales Admin saja.
 * Migrasi TIDAK mengisi peta; usulan ada di
 * `supabase/scripts/2026-12-15_usulan_peta_varian_kontrak.sql`.
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { kontrakPetaToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json({ data: (await kontrak.listPeta(db(), actor)).map(kontrakPetaToWire) });
  });
}

export async function PUT(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const b = await readJson<{ master_service_id?: string; varian?: string | null }>(request);
    const rows = await kontrak.setPeta(db(), actor, b.master_service_id ?? '', b.varian ?? null);
    return json({ data: rows.map(kontrakPetaToWire) });
  });
}
