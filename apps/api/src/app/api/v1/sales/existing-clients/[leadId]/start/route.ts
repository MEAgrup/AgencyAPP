/**
 * POST /api/v1/sales/existing-clients/{leadId}/start — Tahap 1 Registrasi Toko
 * Baru Klien Existing: menyimpan informasi toko baru + jasa + skema negosiasi
 * dalam satu transaksi atomik dan melahirkan PRSP- baru di bawah Lead ID lama.
 */
import { sales } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { pemicuKontrak } from '@/lib/kontrak-storage';
import { handle, json, readJson } from '@/lib/http';
import { toProposalLines, type ProposalLineBody } from '@/lib/wire';

interface Body {
  nama_pic?: string;
  toko?: string;
  kota?: string;
  link_toko?: string;
  kategori?: string;
  platform?: string;
  store_link?: string;
  gmv_baseline?: string;
  target_gmv?: string;
  marketing_budget?: string;
  informasi_pendukung?: string;
  services?: {
    master_service_id?: string;
    quantity?: number;
    amount?: string;
    durasi_bulan?: number | null;
    platform?: string;
    store_link?: string;
  }[];
  no_negotiation?: boolean;
  no_nego?: boolean;
  proposal_lines?: ProposalLineBody[];
  alasan_nego?: string;
}

export async function POST(
  request: Request,
  ctx: { params: Promise<{ leadId: string }> },
): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!sales.canCreateExistingClientStore(actor)) {
      throw new sales.ForbiddenError();
    }
    const { leadId } = await ctx.params;
    const b = await readJson<Body>(request);
    const noNegotiation = b.no_negotiation === true || b.no_nego === true;
    const result = await sales.startExistingClientStore(db(), actor, leadId, {
      namaPic: b.nama_pic ?? '',
      toko: b.toko ?? '',
      kota: b.kota ?? '',
      linkToko: b.link_toko ?? '',
      kategori: b.kategori ?? '',
      platform: b.platform ?? '',
      storeLink: b.store_link,
      gmvBaseline: b.gmv_baseline ?? '',
      targetGmv: b.target_gmv,
      marketingBudget: b.marketing_budget,
      informasiPendukung: b.informasi_pendukung,
      services: (b.services ?? []).map((s) => ({
        masterServiceId: s.master_service_id ?? '',
        quantity: s.quantity,
        amount: s.amount,
        durasiBulan: s.durasi_bulan,
        platform: s.platform,
        storeLink: s.store_link,
      })),
      noNegotiation,
      proposalLines: toProposalLines(b.proposal_lines),
      alasanNego: b.alasan_nego ?? null,
    });
    if (result.status === sales.STATUS_NEG_AUTO_APPROVE) {
      await pemicuKontrak(db(), result.attemptId);
    }
    return json(
      { attempt_id: result.attemptId, lead_id: result.leadId, status: result.status },
      201,
    );
  });
}
