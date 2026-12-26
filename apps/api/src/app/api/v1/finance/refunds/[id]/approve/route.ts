/**
 * POST /api/v1/finance/refunds/{id}/approve — "Setujui & Proses Refund".
 * Finance (staff/lead) / Director, BUKAN pengajunya. Satu transaksi DB: RFD →
 * `[Disetujui]`, baris Payment History refund (PAD-) terverifikasi, layanan →
 * `[Cancelled — Service Refunded]`, kaskade Brief. Idempoten: klik kedua 409.
 * Body: { nilai_disetujui, tanggal_pengembalian?, rekening_tujuan,
 *         bukti_transfer?, catatan_finance? }.
 */
import { refund } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { refundResultToWire } from '@/lib/wire';

interface Body {
  nilai_disetujui?: string | number | null;
  tanggal_pengembalian?: string | null;
  rekening_tujuan?: string;
  bukti_transfer?: string | null;
  catatan_finance?: string | null;
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<Body>(request);
    const r = await refund.approveRefund(db(), actor, id, {
      nilaiDisetujui: b.nilai_disetujui ?? null, tanggalPengembalian: b.tanggal_pengembalian ?? null,
      rekeningTujuan: b.rekening_tujuan ?? '', buktiTransfer: b.bukti_transfer ?? null,
      catatanFinance: b.catatan_finance ?? null,
    });
    return json(refundResultToWire(r));
  });
}
