/**
 * POST /api/v1/briefs/{id}/assets/qc-revisi-batch — QC internal REVISI massal ([Submitted] → [Revision Requested]) — SMO / Leader / Director; catatan wajib.
 *
 * PR-A rantai QC Creative (docs/decisions/2026-11-24-qc-creative-rantai-smo-storeops.md).
 * All-or-nothing: satu baris gagal ⇒ nol tersimpan, laporan per baris.
 * Body: { rows: [{ asset_id, catatan? }], ditugaskan_ke? }.
 */
import { qcBatchHandler } from '@/lib/qc-batch';

const handler = qcBatchHandler('smo_revisi');

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handler(request, ctx);
}
