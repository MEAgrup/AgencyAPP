/**
 * GET /api/v1/admin/lead-team/leads — daftar Lead (level efektif `lead`) yang
 * boleh dilihat aktor (keputusan 2026-12-15): Direktur/OD/HR semua, SPV hanya
 * Lead sedivisi, Lead hanya dirinya. Gerbang di `admin.listLeads`.
 */
import { admin } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { leadSummaryToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await admin.listLeads(db(), actor);
    return json({ data: rows.map(leadSummaryToWire) });
  });
}
