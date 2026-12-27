/**
 * GET /api/v1/sales/existing-clients/{leadId} — detail satu lead klien existing
 * beserta seluruh toko terdaftar + attempt toko baru yang masih berjalan.
 */
import { sales } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { existingClientLeadDetailToWire } from '@/lib/wire';

export async function GET(
  request: Request,
  ctx: { params: Promise<{ leadId: string }> },
): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!sales.canReadExistingClientLeads(actor)) {
      throw new sales.ForbiddenError();
    }
    const { leadId } = await ctx.params;
    const detail = await sales.getExistingClientLead(db(), actor, leadId);
    return json(existingClientLeadDetailToWire(detail));
  });
}
