/**
 * GET /api/v1/kontrak/paket — katalog paket kontrak + definisi isian + nama
 * jasa peta (data master, nol data klien). Sales, Finance, read-all,
 * sales_admin. Follow-up 3 (16 Des 2026).
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { kontrakPaketKatalogToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json({ data: (await kontrak.listPaketKatalog(db(), actor)).map(kontrakPaketKatalogToWire) });
  });
}
