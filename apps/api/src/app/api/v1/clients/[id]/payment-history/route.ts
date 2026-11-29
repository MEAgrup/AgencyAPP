/**
 * GET/POST /api/v1/clients/{id}/payment-history — Payment History per klien
 * (Yulianti 2026-11-25), pengganti panel "Payment Intent".
 *
 * GET: riwayat 7 jenis + ringkasan (`paymenthistory.paymentHistory`). Dibaca
 * lewat koneksi privileged: RLS `payment_verifications` sengaja tertutup bagi
 * Sales, jadi gerbang domain `canReadPaymentHistory` (cermin
 * `transactions_select`) adalah dinding utamanya — pola `spkLinkOfClient`.
 *
 * POST: Finance/Director mencatat refund / alih jasa (`PAD-`), lahir
 * `[Menunggu Verifikasi]`. Body: { jenis, tanggal, nominal, catatan, bukti? }.
 */
import { paymenthistory } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { paymentHistoryToWire, penyesuaianToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const h = await paymenthistory.paymentHistory(db(), actor, id);
    return json(paymentHistoryToWire(h));
  });
}

interface Body {
  jenis?: string;
  tanggal?: string;
  nominal?: string | number;
  catatan?: string;
  bukti?: string | null;
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<Body>(request);
    const p = await paymenthistory.createPenyesuaian(db(), actor, id, {
      jenis: b.jenis ?? '', tanggal: b.tanggal ?? '',
      nominal: b.nominal === undefined || b.nominal === null ? '' : String(b.nominal),
      catatan: b.catatan ?? '', bukti: b.bukti ?? null,
    });
    return json(penyesuaianToWire(p), 201);
  });
}
