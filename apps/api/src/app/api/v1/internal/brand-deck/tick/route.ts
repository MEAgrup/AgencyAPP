/**
 * POST/GET /api/v1/internal/brand-deck/tick — sapuan tenggat Brand Analysis
 * harian (M22 Fase 6, katalog v28): pengingat H-3 ke AM dan pemberitahuan
 * lewat tenggat ke AM + Lead Account.
 *
 * Di Supabase sapuan ini berjalan dari pg_cron (`brand_deck_tenggat_tick`,
 * 07:10 WIB), jadi SENGAJA tidak didaftarkan di `vercel.json` — alasan yang sama
 * dengan `internal/kol/tick`. Rute ini fungsi yang SAMA untuk cron eksternal
 * (deployment tanpa pg_cron) dan backfill manual.
 *
 * Gerbangnya rahasia bersama (`@/lib/tick-auth`), nol JWT. Rahasia yang tidak
 * diset berarti endpoint TERTUTUP. `waktu` di body POST (RFC3339) menggantikan
 * "sekarang" untuk backfill/tes. Nol pemanggil `web-internal` by design.
 */
import { branddeck } from '@cdps/domain';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { tickSecretOk } from '@/lib/tick-auth';

interface Body {
  waktu?: unknown;
}

async function runTick(when: Date | undefined): Promise<Response> {
  const res = await branddeck.runTenggatTick(db(), when);
  return json({ tenggat_mendekat: res.tenggatMendekat, lewat_tenggat: res.lewatTenggat });
}

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    if (!tickSecretOk(request)) return json({ error: 'unauthorized' }, 401);
    const body = await readJson<Body>(request).catch(() => ({}) as Body);
    const at = typeof body.waktu === 'string' ? new Date(body.waktu) : undefined;
    const when = at && !Number.isNaN(at.getTime()) ? at : undefined;
    return runTick(when);
  });
}

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    if (!tickSecretOk(request)) return json({ error: 'unauthorized' }, 401);
    return runTick(undefined);
  });
}
