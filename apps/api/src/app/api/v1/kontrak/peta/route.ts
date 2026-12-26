/**
 * GET /api/v1/kontrak/peta — laporan peta nama jasa CDPS → paket kontrak
 * (05-PETA-JASA-KE-SPK v2.2, follow-up 3 16 Des 2026). READ-ONLY: peta diisi
 * migrasi seed `20270101110100_kontrak_paket_seed.sql`; nama jasa yang tidak
 * cocok dipilih paketnya per attempt (`PUT /attempts/{id}/kontrak/pilihan-paket`).
 * Pengganti PUT peta varian (follow-up 1/2) — dicabut.
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { kontrakPetaToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json(kontrakPetaToWire(await kontrak.listPeta(db(), actor)));
  });
}
