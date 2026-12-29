/**
 * GET /api/v1/account/monitoring-laporan — satu baris per toko berisi Laporan
 * PDT terbit dan Master Deck AM (keputusan 2026-12-29). `db()` (service-role)
 * seperti `/account/pdt/laporan/wajib`; penyaringan per aktor ada di domain.
 */
import { monitoringLaporan } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { barisMonitoringToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await monitoringLaporan.daftarMonitoring(db(), actor);
    return json({ data: rows.map(barisMonitoringToWire) });
  });
}
