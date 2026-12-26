/**
 * GET  /api/v1/account/master-deck[?client_id=&client_platform_id=] — deck yang boleh dibaca aktor (`canBacaMasterDeck`).
 * POST /api/v1/account/master-deck {client_platform_id, mode, periode_mulai} — buat deck, isi awal dari
 *      Laporan PDT + Strategi (`canTulisMasterDeck`). PRD M23 §6.
 */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { BadRequestError, handle, json } from '@/lib/http';
import { masterDeckDetailToWire, masterDeckToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const q = new URL(request.url).searchParams;
    const cp = q.get('client_platform_id');
    if (cp !== null && !/^[1-9]\d*$/.test(cp)) throw new BadRequestError('client_platform_id must be a positive integer');
    const rows = await masterdeck.daftarDeck(db(), actor, { clientId: q.get('client_id') || null, clientPlatformId: cp === null ? null : Number(cp) });
    return json(rows.map(masterDeckToWire));
  });
}

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = (await request.json().catch(() => ({}))) as { client_platform_id?: unknown; mode?: unknown; periode_mulai?: unknown };
    const deck = await masterdeck.buatDeck(db(), actor, { clientPlatformId: body.client_platform_id, mode: body.mode, periodeMulai: body.periode_mulai });
    return json(masterDeckDetailToWire(deck), 201);
  });
}
