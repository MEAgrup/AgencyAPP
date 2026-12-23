/**
 * GET /api/v1/account/penugasan-advertiser — klien yang SUDAH ber-AM beserta
 * advertiser tiap layanannya (2026-12-23). Menulisnya tetap
 * `POST /clients/{id}/assign-advertiser`. Gerbang = yang boleh menugaskan
 * advertiser (Director, SPV Ads, SPV/Head Account).
 */
import { account } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { penugasanAdvertiserToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await account.daftarPenugasanAdvertiser(db(), actor);
    return json({ data: rows.map(penugasanAdvertiserToWire) });
  });
}
