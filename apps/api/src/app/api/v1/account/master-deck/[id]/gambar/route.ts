/**
 * POST /api/v1/account/master-deck/{id}/gambar {revisi, slot, data_base64} — isi satu slot gambar deck Lite
 * (`canTulisMasterDeck`). PNG/JPEG/WebP maks 3 MB; jenisnya dibaca dari isi berkas, bukan dari klien.
 * Jawabannya sama dengan `sunting`. PRD M23 §2A.4.
 */
import { masterdeck as md } from '@cdps/core';
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { BadRequestError, handle, json } from '@/lib/http';
import { gambarStore } from '@/lib/masterdeck-storage';
import { masterDeckSuntingToWire } from '@/lib/wire';

/** Panjang base64 maksimum untuk `BATAS_GAMBAR_BYTE` — ditolak sebelum didekode. */
const MAKS_BASE64 = Math.ceil(md.BATAS_GAMBAR_BYTE / 3) * 4;

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { revisi?: unknown; slot?: unknown; data_base64?: unknown };
    const data = body.data_base64;
    if (typeof data === 'string' && data.length > MAKS_BASE64) throw new BadRequestError(md.MSG_MD.gambarTerlaluBesar);
    const bytes = typeof data === 'string' ? new Uint8Array(Buffer.from(data, 'base64')) : null;
    return json(masterDeckSuntingToWire(await masterdeck.unggahGambar(
      db(), actor, (await ctx.params).id, { revisi: body.revisi, slot: body.slot, bytes }, gambarStore(),
    )));
  });
}
