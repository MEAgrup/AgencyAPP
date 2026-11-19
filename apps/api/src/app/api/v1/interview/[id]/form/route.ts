/**
 * GET /api/v1/interview/{id}/form — template pertanyaan (aktif + nonaktif) untuk setiap layanan klien
 * interview ini, satu grup per layanan (template per jenis jasa, 2026-11-19).
 * Gerbang = baca interview penuh (Account-scope); Sales ditolak.
 */
import { interviewTemplate } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { interviewFormGroupToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const groups = await interviewTemplate.getInterviewForm(db(), actor, id);
    return json({ data: groups.map(interviewFormGroupToWire) });
  });
}
