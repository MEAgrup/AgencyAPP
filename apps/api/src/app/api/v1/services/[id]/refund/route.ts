/**
 * POST /api/v1/services/{id}/refund — Refund layanan (keputusan 2026-12-11
 * `refund-layanan`): AM pemilik (AM/CRO) / Account lead / Director mengajukan
 * refund dari Delivery Klien. Lahir RFD- `[Menunggu Verifikasi]`, status
 * layanan TIDAK berubah; notifikasi ke Finance. Body: { alasan, nilai? }
 * (nilai default = harga layanan; ≤ yang sudah terverifikasi dibayar).
 * Forbidden → 403, NotFound → 404, dobel / status tidak sah → 409.
 */
import { refund } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { refundResultToWire } from '@/lib/wire';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ alasan?: string; nilai?: string | number | null }>(request);
    const r = await refund.requestRefund(db(), actor, id, { alasan: b.alasan ?? '', nilai: b.nilai ?? null });
    return json(refundResultToWire(r), 201);
  });
}
