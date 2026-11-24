/**
 * POST /api/v1/briefs/{id}/assets/am-revisi-batch — Revisi AM massal ([In Review] → [Revision Requested]) → antrean Leader; catatan wajib.
 *
 * PR-A rantai QC Creative (docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md).
 * All-or-nothing: satu baris gagal ⇒ nol tersimpan, laporan per baris.
 * Body: { rows: [{ asset_id, catatan? }], ditugaskan_ke? }.
 */
import { qcBatchHandler } from '@/lib/qc-batch';

const handler = qcBatchHandler('am_revisi');

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handler(request, ctx);
}
