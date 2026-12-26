/**
 * GET /api/v1/account/pdt/laporan/wajib — Laporan PDT wajib yang bulannya sudah
 * selesai tetapi belum terbit ke klien (PDT-WAJIB-STRG, 2026-12-23), untuk
 * klien dalam lingkup baca aktor. Tenggat terdekat dulu.
 *
 * `db()` (service-role) dengan alasan yang sama dengan `/services/{id}/laporan-pdt`;
 * penyaringan per aktor dilakukan di domain.
 */
import { pdtWajib } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { pdtTagihanLaporanToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await pdtWajib.daftarTagihan(db(), actor);
    return json({ data: rows.map(pdtTagihanLaporanToWire) });
  });
}
