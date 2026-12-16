/**
 * POST /api/v1/tasks/{id}/submit — link hasil pengerjaan (keputusan
 * 2026-12-16-link-hasil-brief-task). Aturan wajib/opsional per divisi dibuktikan
 * `packages/domain/src/task.test.ts`; di sini cukup bukti route SUNGGUHAN
 * meneruskan `{ output_link }` ke `task.submitTask`, dan body kosong (klien
 * lama) tetap sah sebagai "tanpa link". Tanpa DB: domain di-mock.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { permission } from '@cdps/core';

const calls = vi.hoisted(() => ({ submit: [] as { id: string; link: unknown }[] }));

vi.mock('@/lib/auth', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth')>()),
  requireActor: () => ({
    employeeId: 'ZZ-AIO', divisi: 'AI Optimizer',
    role: permission.makeRole({ division: 'AI Optimizer', level: 'staff' }),
  }),
}));
vi.mock('@cdps/domain', async (orig) => {
  const real = await orig<typeof import('@cdps/domain')>();
  return {
    ...real,
    task: {
      ...real.task,
      submitTask: async (_sql: unknown, _actor: unknown, id: string, link?: unknown) => {
        calls.submit.push({ id, link });
        return { ok: true, from: '[In Progress]', to: '[Submitted]' };
      },
    },
  };
});
vi.mock('@/lib/db', () => ({ db: () => ({}) }));

const { POST } = await import('./route');

function req(body?: string): Request {
  return new Request('http://localhost/api/v1/tasks/BRF-202612-0001/submit', {
    method: 'POST',
    headers: { authorization: 'Bearer x', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body }),
  });
}
const ctx = { params: Promise.resolve({ id: 'BRF-202612-0001' }) };

beforeEach(() => {
  calls.submit.length = 0;
});

describe('POST /tasks/{id}/submit — output_link', () => {
  it('meneruskan body { output_link } ke task.submitTask', async () => {
    const res = await POST(req(JSON.stringify({ output_link: 'https://drive.google.com/x' })), ctx);
    expect(res.status).toBe(200);
    expect(calls.submit).toEqual([{ id: 'BRF-202612-0001', link: 'https://drive.google.com/x' }]);
  });

  it('body kosong (klien lama) = tanpa link, bukan 400', async () => {
    const res = await POST(req(), ctx);
    expect(res.status).toBe(200);
    expect(calls.submit).toEqual([{ id: 'BRF-202612-0001', link: '' }]);
  });

  it('output_link bukan string diperlakukan sebagai kosong; JSON rusak = 400', async () => {
    await POST(req(JSON.stringify({ output_link: 123 })), ctx);
    expect(calls.submit).toEqual([{ id: 'BRF-202612-0001', link: '' }]);
    const bad = await POST(req('{nope'), ctx);
    expect(bad.status).toBe(400);
  });
});
