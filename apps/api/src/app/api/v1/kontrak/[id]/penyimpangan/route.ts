/**
 * POST /api/v1/kontrak/{id}/penyimpangan — catat penyimpangan manual
 * `{ kategori: 'HIJAU' | 'KUNING', teks }`. MERAH ditolak (Playbook 02). KUNING
 * memblokir [Final] sampai Director menyetujui.
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { kontrakDeps } from '@/lib/kontrak-storage';
import { kontrakDraftDetailToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ kategori?: string; teks?: string }>(request);
    const d = await kontrak.tambahPenyimpangan(db(), kontrakDeps(), actor, id, { kategori: b.kategori ?? '', teks: b.teks ?? '' });
    return json(kontrakDraftDetailToWire(d), 201);
  });
}
