/**
 * PUT /api/v1/kontrak/{id}/paket — pilih paket + isi isian paket draft
 * (`{ kode_paket?, isian? }`). Qty manual per kontrak (angka peta = prefill).
 * Melonggarkan pelindung MEA / memendekkan jangka waktu ⇒ baris KUNING (paraf
 * Direksi). Versi dokumen baru dibuat sesudahnya. Follow-up 3 (16 Des 2026).
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { kontrakDeps } from '@/lib/kontrak-storage';
import { kontrakDraftDetailToWire } from '@/lib/wire';

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ kode_paket?: string | null; isian?: Record<string, unknown> }>(request);
    const input: kontrak.PaketDraftInput = {};
    if (Object.prototype.hasOwnProperty.call(b, 'kode_paket')) input.kodePaket = b.kode_paket ?? null;
    if (b.isian !== undefined) input.isian = b.isian;
    return json(kontrakDraftDetailToWire(await kontrak.setPaketDraft(db(), kontrakDeps(), actor, id, input)));
  });
}
