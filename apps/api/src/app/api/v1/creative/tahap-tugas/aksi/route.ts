/**
 * POST /api/v1/creative/tahap-tugas/aksi — satu aksi atas banyak tugas tahap
 * (PR-B), all-or-nothing. Body `{ aksi, rows: [{ tugas_id, catatan?, output_link? }] }`.
 * aksi: mulai | submit | qc_lolos | qc_revisi | am_approve | am_revisi | kerjakan_ulang |
 * am_teruskan_store_ops | store_ops_lolos | store_ops_revisi (LSEB-28).
 * Catatan wajib untuk revisi; link wajib saat submit (posting = link publikasi).
 */
import { creativeTahap } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { tahapAksiReportToWire, toTahapAksiBaris, type TahapAksiBarisWire } from '@/lib/wire';

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const b = await readJson<{ aksi?: string; rows?: TahapAksiBarisWire[] }>(request);
    const report = await creativeTahap.aksiTahapBatch(db(), actor, b.aksi ?? '', toTahapAksiBaris(b.rows));
    return json(tahapAksiReportToWire(report));
  });
}
