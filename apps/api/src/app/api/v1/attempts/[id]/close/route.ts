/**
 * POST /api/v1/attempts/{id}/close — Closing Form (M0 §6): births the Client
 * Record + Transaction + Services + Installments from a Negotiation-Approved /
 * Auto-Approved attempt, splits achievement across ≤5 salespeople (Σ=100%), and
 * fires M1 §6 win resolution. Ports Go's handleClose.
 */
import { sales } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { pemicuKontrak } from '@/lib/kontrak-storage';
import { handle, json, readJson } from '@/lib/http';

interface AllocationBody {
  salesperson_id?: string;
  basis_points?: number;
}

interface Body {
  parties?: {
    primary_salesperson_id?: string;
    allocations?: AllocationBody[];
    commission_payment_pic_id?: string;
  };
  payment_scheme?: string;
  installments?: { amount?: string; due_date?: string }[];
  managed_since?: string;
  /** A-4 (K-2) — override the catalog-derived contract duration; reason mandatory. */
  durasi_bulan_override?: number | null;
  alasan_override?: string | null;
  /** O76 — the contractual monthly GMV floor, locked by Sales here. Optional. */
  target_gmv_bulanan?: string | null;
  /** Optional Target GMV override at Closing (Registrasi Toko Baru Klien Existing Tahap 2). */
  target_gmv?: string | null;
  /**
   * "Include PPN" — the one button that decides whether 11% is added to this
   * invoice (D-4). Read strictly as `=== true` so a missing key, `null`, or a
   * stray string can never switch tax on for a client who did not agree to it.
   */
  include_ppn?: boolean;
  /** Link Kontrak SPK/MoU — WAJIB (Sales mengisi di Closing, keputusan 2026-11-12). */
  contract_attachment?: string;
  /** Catatan Closing — WAJIB (permintaan Sales 2026-11-23); tampil di Identitas & Baseline. */
  catatan_closing?: string;
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<Body>(request);
    const result = await sales.close(db(), actor, id, {
      parties: {
        primarySalespersonId: b.parties?.primary_salesperson_id ?? '',
        allocations: (b.parties?.allocations ?? []).map((a) => ({
          salespersonId: a.salesperson_id ?? '',
          basisPoints: a.basis_points ?? 0,
        })),
        commissionPaymentPicId: b.parties?.commission_payment_pic_id,
      },
      paymentScheme: b.payment_scheme ?? '',
      installments: (b.installments ?? []).map((i) => ({ amount: i.amount ?? '', dueDate: i.due_date ?? '' })),
      managedSince: b.managed_since,
      // Passed through as-is: `undefined` means "derive from the catalog", and
      // coercing it to null here would erase that distinction before the domain
      // ever sees it.
      durasiBulanOverride: b.durasi_bulan_override,
      alasanOverride: b.alasan_override,
      targetGmvBulanan: b.target_gmv_bulanan,
      targetGmv: b.target_gmv,
      includePPN: b.include_ppn === true,
      contractAttachment: b.contract_attachment ?? '',
      catatanClosing: b.catatan_closing ?? '',
    });
    // Cadangan Draft Kontrak (2026-12-15): closing tanpa draft ⇒ draft dari data
    // yang ada (kurung siku kuning). Berjalan SETELAH closing commit dan tidak
    // pernah menggagalkan closing.
    await pemicuKontrak(db(), id, { cadangan: true });
    return json({ client_id: result.clientId, transaction_id: result.transactionId }, 201);
  });
}
