/**
 * GET /api/v1/services/{id}/laporan-pdt — apakah layanan ini wajib Laporan PDT
 * (PDT-WAJIB-STRG, 2026-12-23) dan status laporannya per toko per bulan.
 *
 * `db()` (service-role), bukan `readAsActor`: RLS `pdt_laporan_publikasi` akan
 * menyembunyikan baris dan membuat laporan yang sudah terbit terbaca "belum
 * dibuat". Gerbang baca ditegakkan di domain.
 */
import { pdtWajib } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { pdtKewajibanLayananToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    return json(pdtKewajibanLayananToWire(await pdtWajib.kewajibanLayanan(db(), actor, id)));
  });
}
