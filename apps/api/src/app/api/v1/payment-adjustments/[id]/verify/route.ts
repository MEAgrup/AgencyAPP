/**
 * POST /api/v1/payment-adjustments/{id}/verify — Finance/Director (BUKAN
 * penginputnya) memutus refund / alih jasa: `terverifikasi` atau `ditolak`
 * (alasan wajib). Status ditulis eksklusif lewat sm_transition (mesin #40
 * `payment_adjustment`). Body: { keputusan, alasan? }.
 */
import { paymenthistory } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { penyesuaianToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ keputusan?: string; alasan?: string }>(request);
    const p = await paymenthistory.verifikasiPenyesuaian(db(), actor, id, b.keputusan ?? '', b.alasan ?? '');
    return json(penyesuaianToWire(p));
  });
}
