/**
 * GET /api/v1/account/master-deck/saran?client_platform_id= — bentuk deck yang disarankan (Lengkap/Lite) dari
 * paket layanan klien (`canBacaMasterDeck`). Hanya saran; `POST /account/master-deck` menerima mode mana pun.
 * PRD M23 §2A.2.
 */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { BadRequestError, handle, json } from '@/lib/http';
import { masterDeckSaranToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const cp = new URL(request.url).searchParams.get('client_platform_id') ?? '';
    if (!/^[1-9]\d*$/.test(cp)) throw new BadRequestError('client_platform_id must be a positive integer');
    return json(masterDeckSaranToWire(await masterdeck.saranDeck(db(), actor, Number(cp))));
  });
}
