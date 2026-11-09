import { afterEach, describe, expect, it } from 'vitest';
import { grokMcpAuthOk, grokMcpRateOk } from './grok-mcp-auth';

const prev = process.env.GROKBOT_MCP_SECRET;
afterEach(() => {
  if (prev === undefined) delete process.env.GROKBOT_MCP_SECRET;
  else process.env.GROKBOT_MCP_SECRET = prev;
});

const req = (auth?: string) => new Request('http://x/api/v1/grok-mcp', { method: 'POST', headers: auth ? { authorization: auth } : {} });

describe('grok MCP auth', () => {
  it('rejects everything when the secret is not configured', () => {
    delete process.env.GROKBOT_MCP_SECRET;
    expect(grokMcpAuthOk(req('Bearer '))).toBe(false);
    expect(grokMcpAuthOk(req('Bearer anything'))).toBe(false);
  });

  it('accepts only the exact bearer', () => {
    process.env.GROKBOT_MCP_SECRET = 'mcp-secret-xyz';
    expect(grokMcpAuthOk(req('Bearer mcp-secret-xyz'))).toBe(true);
    expect(grokMcpAuthOk(req('bearer mcp-secret-xyz'))).toBe(true);
    expect(grokMcpAuthOk(req('Bearer mcp-secret-xy'))).toBe(false);
    expect(grokMcpAuthOk(req('mcp-secret-xyz'))).toBe(false);
    expect(grokMcpAuthOk(req())).toBe(false);
  });

  it('rate-limits per IP per minute', () => {
    const t = 1_000_000;
    for (let i = 0; i < 300; i += 1) expect(grokMcpRateOk('10.0.0.9', t)).toBe(true);
    expect(grokMcpRateOk('10.0.0.9', t + 1)).toBe(false);
    expect(grokMcpRateOk('10.0.0.8', t + 1)).toBe(true);
    expect(grokMcpRateOk('10.0.0.9', t + 60_001)).toBe(true);
  });
});
