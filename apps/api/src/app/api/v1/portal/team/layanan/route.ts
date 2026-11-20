/**
 * GET /api/v1/portal/team/layanan — board "Progres Layanan Klien" untuk Head
 * Sales di Portal Tim (keputusan 2026-11-06 `portal-tim-progres-layanan-sales`).
 * Satu kartu = satu baris `services` dengan status apa adanya (data yang sama
 * dengan seksi Services di Direktori Klien), tanpa engine progres baru. Gerbang:
 * lead divisi Sales / Director (domain), RLS existing lewat readAsActor.
 */
import { portal } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { readAsActor } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { salesServiceBoardToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const board = await readAsActor(actor, (sql) => portal.salesServiceBoard(sql, actor));
    return json(salesServiceBoardToWire(board));
  });
}
