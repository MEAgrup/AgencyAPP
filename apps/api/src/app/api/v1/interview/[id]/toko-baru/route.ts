/**
 * PUT /api/v1/interview/{id}/toko-baru — LSEB-53.
 *
 * Menyimpan centang "Toko baru (belum ada baseline 3 bulan)" pada sesi Interview.
 * Body: `{ toko_baru: boolean }`. Hak tulis = hak tulis isian Interview (CRO/AM
 * pemilik, lead Account, Director). Mengembalikan detail Interview terbaru.
 */
import { interview } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { interviewDetailToWire } from '@/lib/wire';

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = (await readJson<Record<string, unknown>>(request)) ?? {};
    if (typeof b.toko_baru !== 'boolean') {
      throw new interview.ValidationError('[toko_baru wajib boolean]');
    }
    const d = await interview.setTokoBaru(db(), actor, id, b.toko_baru);
    return json(interviewDetailToWire(d));
  });
}
