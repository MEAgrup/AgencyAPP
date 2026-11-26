/**
 * GET  /api/v1/account/brand-deck?client_id= — daftar deck klien + kiriman terbaru (`canBacaDeck`).
 * POST /api/v1/account/brand-deck {contract_id} — buat deck siklus berikutnya (`canTulisDeck`).
 * PRD M22 §6.6.
 */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { BadRequestError, handle, json } from '@/lib/http';
import { brandDeckDaftarToWire, brandDeckDetailToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const clientId = new URL(request.url).searchParams.get('client_id');
    if (!clientId) throw new BadRequestError('client_id is required');
    return json(brandDeckDaftarToWire(await branddeck.daftarDeck(db(), actor, clientId)));
  });
}

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { contract_id?: unknown };
    return json(brandDeckDetailToWire(await branddeck.buatDeck(db(), actor, body.contract_id)), 201);
  });
}
