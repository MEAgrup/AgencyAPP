/**
 * POST /api/v1/briefs/{id}/assets/teruskan-store-ops-batch — Teruskan ke QC Store Operation (status tetap [In Review], posisi store_ops_qc) — AM pemilik / Director; + ditugaskan_ke opsional.
 *
 * PR-A rantai QC Creative (docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md).
 * All-or-nothing: satu baris gagal ⇒ nol tersimpan, laporan per baris.
 * Body: { rows: [{ asset_id, catatan? }], ditugaskan_ke? }.
 */
import { qcBatchHandler } from '@/lib/qc-batch';

const handler = qcBatchHandler('teruskan_store_ops');

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handler(request, ctx);
}
