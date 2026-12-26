/**
 * Route tests for GET /api/v1/sales/existing-clients and
 * POST /api/v1/sales/existing-clients/[leadId]/start.
 */
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bi } from '@cdps/core';
import { GET } from './route';
import { POST as START } from './[leadId]/start/route';

const SECRET = 'test-jwt-secret-existing-clients';
const prevSecret = process.env.SUPABASE_JWT_SECRET;

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function sign(c: { employeeId: string; division: string; level: string; od: boolean; director: boolean }): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    app_metadata: {
      employee_id: c.employeeId,
      division: c.division,
      level: c.level,
      od: c.od,
      director: c.director,
    },
    exp: Math.floor(Date.now() / 1000) + 3600,
  }));
  const sig = createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

beforeAll(() => {
  process.env.SUPABASE_JWT_SECRET = SECRET;
});
afterAll(() => {
  if (prevSecret === undefined) delete process.env.SUPABASE_JWT_SECRET;
  else process.env.SUPABASE_JWT_SECRET = prevSecret;
});

const salesToken = sign({ employeeId: 'ZZ-EC-SLS', division: 'Sales', level: 'staff', od: false, director: false });
const accountToken = sign({ employeeId: 'ZZ-EC-ACC', division: 'Account', level: 'staff', od: false, director: false });
const odToken = sign({ employeeId: 'ZZ-EC-OD', division: 'Management', level: 'staff', od: true, director: false });

describe('GET /api/v1/sales/existing-clients — auth & validation gates', () => {
  it('returns 401 when unauthenticated', async () => {
    const res = await GET(new Request('http://localhost/api/v1/sales/existing-clients'));
    expect(res.status).toBe(401);
  });

  it('returns 403 for non-Sales / non-Director / non-OD roles (Account)', async () => {
    const res = await GET(
      new Request('http://localhost/api/v1/sales/existing-clients', {
        headers: { authorization: `Bearer ${accountToken}` },
      }),
    );
    expect(res.status).toBe(403);
  });

  it('returns 400 on malformed cursor before touching the DB', async () => {
    const res = await GET(
      new Request('http://localhost/api/v1/sales/existing-clients?cursor=not-a-valid-cursor', {
        headers: { authorization: `Bearer ${salesToken}` },
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(bi.INCOMPLETE_DATA);
  });
});

describe('POST /api/v1/sales/existing-clients/[leadId]/start — auth gates', () => {
  it('returns 403 for OD (read-only) and Account', async () => {
    for (const tok of [odToken, accountToken]) {
      const res = await START(
        new Request('http://localhost/api/v1/sales/existing-clients/LEAD-1/start', {
          method: 'POST',
          headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
          body: JSON.stringify({ toko: 'Toko B', no_negotiation: true }),
        }),
        { params: Promise.resolve({ leadId: 'LEAD-1' }) },
      );
      expect(res.status).toBe(403);
    }
  });
});
