/**
 * GET /api/v1/account/brand-deck/kepatuhan — kewajiban Brand Analysis per
 * (kontrak × siklus 90 hari) beserta statusnya: AM & klien yang belum/terlambat
 * membuat (keputusan 2026-11-26 m22-kepatuhan-brand-analysis). Director/OD dan
 * Lead Account melihat semua; AM melihat klien yang ia pegang
 * (`branddeck.canLihatKepatuhan`).
 */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { brandDeckKewajibanToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json((await branddeck.daftarKepatuhan(db(), actor)).map(brandDeckKewajibanToWire));
  });
}
