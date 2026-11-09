/** GET /api/v1/internal/grok-bot/tick — tick secret (fail-closed), flag off ⇒ nonaktif, idle. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GET, POST } from './route';

const saved = { en: process.env.GROKBOT_ENABLED, cron: process.env.CRON_SECRET, plan: process.env.PLAN_TICK_SECRET };
beforeEach(() => {
  process.env.CRON_SECRET = 'zz-cron';
  delete process.env.PLAN_TICK_SECRET;
  delete process.env.GROKBOT_ENABLED;
});
afterAll(() => {
  for (const [k, v] of [['GROKBOT_ENABLED', saved.en], ['CRON_SECRET', saved.cron], ['PLAN_TICK_SECRET', saved.plan]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

const req = (auth?: string) => new Request('http://localhost/api/v1/internal/grok-bot/tick', { headers: auth ? { authorization: auth } : {} });

describe('grok-bot tick', () => {
  it('rejects without the tick secret', async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await POST(req('Bearer salah'))).status).toBe(401);
  });

  it('answers nonaktif without touching the DB when the flag is off', async () => {
    const res = await GET(req('Bearer zz-cron'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, nonaktif: true });
  });

  it.skipIf(!process.env.DATABASE_URL)('is idle outside the WIB window or without work', async () => {
    process.env.GROKBOT_ENABLED = '1';
    const res = await GET(req('Bearer zz-cron'));
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b).toMatchObject({ ok: true, nonaktif: false });
    expect(typeof b.idle).toBe('boolean');
  });
});
