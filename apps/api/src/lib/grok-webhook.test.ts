import { describe, expect, it } from 'vitest';
import { makeGrokWebhookSender } from './grok-webhook';

const ENV = { GROKBOT_WEBHOOK_URL: 'https://hooks.example.test/r/abc', GROKBOT_WEBHOOK_KEY: 'sekret-key-123' };
const PAYLOAD = { schema: 'cdps.grok_task.v1', run_id: 'r-1', task_id: 'GBT-202611-0001' };

describe('grok webhook adapter (plan §10a)', () => {
  it('is null (no dispatch) when URL or key is empty — fail-closed', () => {
    expect(makeGrokWebhookSender({})).toBeNull();
    expect(makeGrokWebhookSender({ GROKBOT_WEBHOOK_URL: ENV.GROKBOT_WEBHOOK_URL })).toBeNull();
    expect(makeGrokWebhookSender({ GROKBOT_WEBHOOK_KEY: 'k' })).toBeNull();
  });

  it('POSTs JSON with the bearer key and returns the HTTP status untouched', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const send = makeGrokWebhookSender(ENV, async (url, init) => { seen.push({ url, init }); return { status: 200 }; })!;
    expect(await send(PAYLOAD)).toEqual({ status: 200 });
    expect(seen[0].url).toBe(ENV.GROKBOT_WEBHOOK_URL);
    expect((seen[0].init.headers as Record<string, string>).authorization).toBe('Bearer sekret-key-123');
    expect(JSON.parse(seen[0].init.body as string)).toEqual(PAYLOAD);
    const rejected = makeGrokWebhookSender(ENV, async () => ({ status: 401 }))!;
    expect(await rejected(PAYLOAD)).toEqual({ status: 401 });
  });

  it('times out and redacts the url/key from the error', async () => {
    const hang = makeGrokWebhookSender(ENV, (_u, init) => new Promise((_res, rej) => {
      init.signal?.addEventListener('abort', () => rej(new Error(`aborted ${ENV.GROKBOT_WEBHOOK_URL} ${ENV.GROKBOT_WEBHOOK_KEY}`)));
    }), 20)!;
    const r = await hang(PAYLOAD);
    expect(r.status).toBeNull();
    expect(r.error).toBe('timeout 20 ms');
    const boom = makeGrokWebhookSender(ENV, async () => { throw new Error(`fail ${ENV.GROKBOT_WEBHOOK_URL} Bearer ${ENV.GROKBOT_WEBHOOK_KEY}`); })!;
    const e = await boom(PAYLOAD);
    expect(e.error).not.toContain('sekret-key-123');
    expect(e.error).not.toContain('hooks.example.test');
  });
});
