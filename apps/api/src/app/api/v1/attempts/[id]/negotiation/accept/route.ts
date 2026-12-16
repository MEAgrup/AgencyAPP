/**
 * POST /api/v1/attempts/{id}/negotiation/accept — the salesperson accepts the
 * superior's counter-offer (M0 §5): Revision Required → Approved. Owner-driven.
 * Ports Go's handleAcceptCounter.
 */
import { sales } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { pemicuKontrak } from '@/lib/kontrak-storage';
import { handle, transitionResponse } from '@/lib/http';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const result = await sales.acceptCounter(db(), actor, id);
    // Draft Kontrak otomatis (2026-12-15): attempt baru Approved/Auto Approved
    // ⇒ pemicu idempoten; tidak pernah menggagalkan respons negosiasi.
    if (result.ok) await pemicuKontrak(db(), id);
    return transitionResponse(result);
  });
}
