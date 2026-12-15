/**
 * POST /api/v1/kontrak/{id}/status — transisi draft lewat mesin `kontrak_draft`:
 * body `{ aksi: 'ajukan_review' | 'kembalikan_draft' | 'batalkan' | 'finalkan' }`.
 * `finalkan` mengalokasikan nomor SPK (atomik) dan menulis versi FINAL.
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { kontrakDeps, kontrakDepsWajib } from '@/lib/kontrak-storage';
import { kontrakDraftDetailToWire } from '@/lib/wire';

const AKSI: readonly string[] = ['ajukan_review', 'kembalikan_draft', 'batalkan', 'finalkan'];

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ aksi?: string }>(request);
    const aksi = b.aksi ?? '';
    if (!AKSI.includes(aksi)) throw new kontrak.ValidationError();
    const deps = aksi === 'finalkan' ? kontrakDepsWajib() : kontrakDeps();
    const d = await kontrak.ubahStatus(db(), deps, actor, id, aksi as kontrak.AksiStatus);
    return json(kontrakDraftDetailToWire(d));
  });
}
