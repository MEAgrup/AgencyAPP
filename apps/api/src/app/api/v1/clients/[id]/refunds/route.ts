/**
 * GET /api/v1/clients/{id}/refunds — semua pengajuan refund (RFD-) satu klien,
 * terbaru dulu, untuk badge "Refund diajukan · Menunggu Verifikasi Finance" di
 * Delivery Klien. Gerbang = akses Payment History klien (+ Account lead);
 * dibaca lewat koneksi privileged dengan gerbang domain sebagai dinding utama.
 */
import { refund } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { refundToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const rows = await refund.refundsOfClient(db(), actor, id);
    return json({ data: rows.map(refundToWire) });
  });
}
