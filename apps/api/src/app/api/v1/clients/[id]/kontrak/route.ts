/**
 * GET /api/v1/clients/{id}/kontrak — panel "Kontrak" di Client Record (attempt
 * pemenang klien). AM klien hanya melihat draft [Final]. Klien tanpa attempt
 * pemenang → `{ data: null }`. Keputusan 2026-12-15 (Draft Kontrak Otomatis).
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { kontrakPanelToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const p = await kontrak.panelClient(db(), actor, id);
    return json({ data: p === null ? null : kontrakPanelToWire(p) });
  });
}
