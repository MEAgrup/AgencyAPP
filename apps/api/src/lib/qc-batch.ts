/**
 * Pembungkus bersama tujuh route QC massal aset (PR-A — rantai QC Creative
 * SMO → AM → Store Ops). Setiap route hanya menyebut aksinya; badan permintaan,
 * pemanggilan domain, dan bentuk laporan identik — satu tempat, satu bentuk.
 *
 * Body: `{ rows: [{ asset_id, catatan? }], ditugaskan_ke? }`
 *   `ditugaskan_ke` hanya dibaca untuk `teruskan_store_ops`.
 */
import { creative } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { assetExecBatchReportToWire, toQcBaris, type QcBarisWire } from '@/lib/wire';

export function qcBatchHandler(aksi: creative.QcAksi) {
  return async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
    return handle(async () => {
      const actor = requireActor(request);
      const { id } = await ctx.params;
      const b = await readJson<{ rows?: QcBarisWire[]; ditugaskan_ke?: string }>(request);
      const report = await creative.qcAksiBatch(db(), actor, id, aksi, toQcBaris(b.rows), {
        ditugaskanKe: b.ditugaskan_ke ?? '',
      });
      return json(assetExecBatchReportToWire(report));
    });
  };
}
