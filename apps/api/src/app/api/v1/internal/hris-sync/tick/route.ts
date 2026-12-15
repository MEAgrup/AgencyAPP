/**
 * GET|POST /api/v1/internal/hris-sync/tick — hourly HRIS sync (keputusan
 * 2026-12-15): deactivate every connected employee who is inactive in HRIS,
 * kicking open sessions immediately (`employees.deactivateHrisLeavers`).
 *
 * Driven by Vercel Cron (`vercel.json`, working hours WIB on working days),
 * authenticated with the shared tick secret like every other internal tick
 * (`@/lib/tick-auth`, fail-closed). Inert unless JARVIS_SYNC_ENABLED=true.
 * If Jarvis's inactive list cannot be read completely, NOBODY is deactivated.
 *
 * No `web-internal` caller by design (route-parity is FE→API).
 */
import { employees } from '@cdps/domain';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { jarvisInactiveIds, jarvisSyncEnabled } from '@/lib/jarvis';
import { tickSecretOk } from '@/lib/tick-auth';

export const maxDuration = 60;

async function runTick(request: Request): Promise<Response> {
  if (!tickSecretOk(request)) return json({ error: 'unauthorized' }, 401);
  if (!jarvisSyncEnabled()) return json({ skipped: 'JARVIS_SYNC_ENABLED is not true' });
  let inactive: Set<string>;
  try {
    inactive = await jarvisInactiveIds();
  } catch (err) {
    return json({ error: `jarvis unavailable: ${err instanceof Error ? err.message : String(err)}` }, 502);
  }
  const result = await employees.deactivateHrisLeavers(db(), inactive);
  return json({ inactive_in_hris: inactive.size, ...result });
}

export async function GET(request: Request): Promise<Response> {
  return handle(() => runTick(request));
}

export async function POST(request: Request): Promise<Response> {
  return handle(() => runTick(request));
}
