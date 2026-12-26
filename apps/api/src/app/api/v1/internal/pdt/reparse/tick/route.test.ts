/**
 * The `/internal/pdt/reparse/tick` secret gate (PDT G1-11). These cases all
 * reject BEFORE the handler touches the database, so they need no
 * DATABASE_URL — pola sama `pdt/purge/tick/route.test.ts` — the secret is
 * the SAME `PLAN_TICK_SECRET`/`CRON_SECRET` every other tick uses.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDT_REPARSE_MAX_DURASI_DETIK } from '@/lib/pdt-reparse-antrean';
import { GET, POST, maxDuration } from './route';

const URL = 'http://localhost/api/v1/internal/pdt/reparse/tick';
const prev = process.env.PLAN_TICK_SECRET;
const prevCron = process.env.CRON_SECRET;

function post(headers: Record<string, string> = {}): Request {
  return new Request(URL, { method: 'POST', headers, body: '{}' });
}
function get(headers: Record<string, string> = {}): Request {
  return new Request(URL, { method: 'GET', headers });
}

beforeEach(() => {
  delete process.env.PLAN_TICK_SECRET;
  delete process.env.CRON_SECRET;
});
afterEach(() => {
  if (prev === undefined) delete process.env.PLAN_TICK_SECRET;
  else process.env.PLAN_TICK_SECRET = prev;
  if (prevCron === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = prevCron;
});

describe('POST /internal/pdt/reparse/tick — secret gate', () => {
  it('rejects when the secret is not configured (closed by default)', async () => {
    const res = await POST(post({ 'x-plan-tick-secret': 'anything' }));
    expect(res.status).toBe(401);
  });

  it('rejects a missing header when a secret IS configured', async () => {
    process.env.PLAN_TICK_SECRET = 's3cr3t-token';
    const res = await POST(post());
    expect(res.status).toBe(401);
  });

  it('rejects a wrong secret', async () => {
    process.env.PLAN_TICK_SECRET = 's3cr3t-token';
    const res = await POST(post({ 'x-plan-tick-secret': 's3cr3t-toke!' }));
    expect(res.status).toBe(401);
  });

  // GET is the verb Vercel Cron uses — it must be gated exactly like POST.
  it('GET rejects when the secret is not configured (closed by default)', async () => {
    const res = await GET(get({ authorization: 'Bearer anything' }));
    expect(res.status).toBe(401);
  });

  it('GET rejects a wrong Bearer secret', async () => {
    process.env.CRON_SECRET = 's3cr3t-token';
    const res = await GET(get({ authorization: 'Bearer wrong' }));
    expect(res.status).toBe(401);
  });
});

describe('/internal/pdt/reparse/tick — batas waktu function', () => {
  // `maxDuration` harus literal di route (Next membacanya statis); anggaran antrean dihitung
  // dari konstanta yang sama — keduanya tidak boleh bergeser sendiri-sendiri.
  it('maxDuration route = PDT_REPARSE_MAX_DURASI_DETIK', () => {
    expect(maxDuration).toBe(PDT_REPARSE_MAX_DURASI_DETIK);
  });
});
