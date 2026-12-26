/**
 * `/internal/hris-sync/tick` — the hourly HRIS sync gate. Every case here is
 * decided BEFORE the database or Jarvis is touched: an unset/wrong secret is
 * rejected (fail-closed), and a correct secret with JARVIS_SYNC_ENABLED off is a
 * no-op. Nothing about a missing env var may turn this into an anonymous
 * "deactivate employees" hook.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET, POST } from './route';

const URL = 'http://localhost/api/v1/internal/hris-sync/tick';
const saved = {
  plan: process.env.PLAN_TICK_SECRET,
  cron: process.env.CRON_SECRET,
  sync: process.env.JARVIS_SYNC_ENABLED,
};

function restore(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(() => {
  delete process.env.PLAN_TICK_SECRET;
  delete process.env.CRON_SECRET;
  delete process.env.JARVIS_SYNC_ENABLED;
});
afterEach(() => {
  restore('PLAN_TICK_SECRET', saved.plan);
  restore('CRON_SECRET', saved.cron);
  restore('JARVIS_SYNC_ENABLED', saved.sync);
});

describe('/internal/hris-sync/tick', () => {
  it('rejects when no secret is configured (closed by default)', async () => {
    const res = await GET(new Request(URL, { headers: { authorization: 'Bearer anything' } }));
    expect(res.status).toBe(401);
  });

  it('rejects a wrong Vercel Cron bearer', async () => {
    process.env.CRON_SECRET = 'right-secret';
    const res = await GET(new Request(URL, { headers: { authorization: 'Bearer wrong-secret' } }));
    expect(res.status).toBe(401);
  });

  it('is a no-op while JARVIS_SYNC_ENABLED is not true', async () => {
    process.env.CRON_SECRET = 'right-secret';
    const res = await POST(new Request(URL, { method: 'POST', headers: { authorization: 'Bearer right-secret' } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ skipped: 'JARVIS_SYNC_ENABLED is not true' });
  });
});
