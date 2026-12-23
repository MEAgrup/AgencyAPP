/**
 * Gerbang rahasia `/internal/ads/tick`. Semua kasus ditolak SEBELUM menyentuh
 * database, jadi tidak butuh DATABASE_URL (pola `plan/tick`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET, POST } from './route';

const URL = 'http://localhost/api/v1/internal/ads/tick';
const prev = process.env.PLAN_TICK_SECRET;
const prevCron = process.env.CRON_SECRET;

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

describe('/internal/ads/tick — gerbang rahasia', () => {
  it('tertutup bila rahasianya belum dikonfigurasi', async () => {
    const headers = { 'x-plan-tick-secret': 'apa saja', authorization: 'Bearer apa saja' };
    expect((await POST(new Request(URL, { method: 'POST', headers, body: '{}' }))).status).toBe(401);
    expect((await GET(new Request(URL, { headers }))).status).toBe(401);
  });

  it('menolak rahasia yang salah atau kosong', async () => {
    process.env.PLAN_TICK_SECRET = 's3cr3t-token';
    process.env.CRON_SECRET = 'cr0n-token';
    expect((await POST(new Request(URL, { method: 'POST', body: '{}' }))).status).toBe(401);
    expect((await GET(new Request(URL, { headers: { authorization: 'Bearer salah' } }))).status).toBe(401);
  });
});
