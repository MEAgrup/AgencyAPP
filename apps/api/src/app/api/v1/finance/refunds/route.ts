/**
 * GET /api/v1/finance/refunds?status=… — Antrean Refund Finance (keputusan
 * 2026-12-11 `refund-layanan`). Default `[Menunggu Verifikasi]` (terlama dulu);
 * `[Disetujui]` / `[Ditolak]` = riwayat (terbaru dulu). Finance, OD, Director;
 * lainnya 403.
 */
import { refund } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { refundToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const status = new URL(request.url).searchParams.get('status') ?? refund.STATUS_RFD_MENUNGGU;
    const rows = await refund.listRefunds(db(), actor, status);
    return json({ data: rows.map(refundToWire) });
  });
}
