/**
 * OAuth minimal Grok Bot (M21) — rantai penuh tanpa DB/GoTrue nyata:
 * flag mati ⇒ 404 di semua permukaan; metadata RFC 9728/8414; authorize
 * (allow-list client/redirect, PKCE wajib, hanya Director); token (PKCE, sekali
 * pakai, aud/typ, refresh, akun nonaktif, client secret); MCP menerima access
 * token OAuth dan 401-nya membawa `WWW-Authenticate` resource_metadata.
 */
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { permission } from '@cdps/core';
type Actor = permission.Actor;
const { makeRole } = permission;

const login = vi.hoisted(() => ({
  actor: null as Actor | null,
  failed: [] as string[],
}));

vi.mock('@/lib/gotrue', () => ({
  passwordGrant: async (email: string, password: string) => {
    if (password !== 'benar') {
      const { UnauthorizedError } = await import('@/lib/http');
      throw new UnauthorizedError('[email atau password salah]');
    }
    return { access_token: `tok-${email}`, refresh_token: 'r', expires_in: 3600, token_type: 'bearer' };
  },
}));
vi.mock('@/lib/auth', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth')>()),
  actorFromToken: () => login.actor,
}));
vi.mock('@cdps/domain', async (orig) => {
  const real = await orig<typeof import('@cdps/domain')>();
  return {
    ...real,
    auth: {
      ...real.auth,
      assertLoginNotRateLimited: async () => undefined,
      recordFailedLoginAttempt: async (_sql: unknown, _ip: string, email: string) => {
        login.failed.push(email);
      },
    },
  };
});
// db() hanya diteruskan ke fungsi domain yang di-mock di atas; tes ini tanpa DB.
vi.mock('@/lib/db', () => ({ db: () => ({}) }));

const oauth = await import('./grok-oauth');
const { grokMcpAuthOk, grokMcpUnauthorized } = await import('./grok-mcp-auth');
const prm = await import('@/app/.well-known/oauth-protected-resource/route');
const prmPath = await import('@/app/.well-known/oauth-protected-resource/api/v1/grok-mcp/route');
const asm = await import('@/app/.well-known/oauth-authorization-server/route');
const authorize = await import('@/app/api/v1/grok-oauth/authorize/route');
const token = await import('@/app/api/v1/grok-oauth/token/route');

const ORIGIN = 'https://api.contoh.test';
const RESOURCE = `${ORIGIN}/api/v1/grok-mcp`;
const REDIRECT = 'https://grok.contoh.test/oauth/callback';
const KEY = 'k'.repeat(48);
const KEYS = [
  'GROKBOT_ENABLED', 'GROKBOT_MCP_SECRET', 'GROKBOT_OAUTH_ENABLED', 'GROKBOT_OAUTH_CLIENT_ID',
  'GROKBOT_OAUTH_CLIENT_SECRET', 'GROKBOT_OAUTH_REDIRECT_URIS', 'GROKBOT_OAUTH_SIGNING_KEY',
  'GROKBOT_OAUTH_ALLOWED_EMAILS', 'GROKBOT_OAUTH_ISSUER',
] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

const director: Actor = { employeeId: 'EMP-202601-0001', role: makeRole({ director: true }) };
const staff: Actor = { employeeId: 'EMP-202601-0002', role: makeRole({ division: 'Ads', level: 'Staff' }) };
let active = true;

beforeEach(() => {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, {
    GROKBOT_ENABLED: '1',
    GROKBOT_MCP_SECRET: 'statis-secret-uji',
    GROKBOT_OAUTH_ENABLED: '1',
    GROKBOT_OAUTH_CLIENT_ID: 'grok-bot',
    GROKBOT_OAUTH_REDIRECT_URIS: `${REDIRECT}, http://evil.test/cb`,
    GROKBOT_OAUTH_SIGNING_KEY: KEY,
  });
  login.actor = director;
  login.failed = [];
  active = true;
  oauth.oauthDeps.employeeActive = async () => active;
});
afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
});

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

function authzQuery(challenge: string, extra: Record<string, string> = {}): URLSearchParams {
  return new URLSearchParams({
    response_type: 'code', client_id: 'grok-bot', redirect_uri: REDIRECT, state: 'st-1',
    code_challenge: challenge, code_challenge_method: 'S256', scope: 'grok.mcp', resource: RESOURCE, ...extra,
  });
}

function postForm(path: string, form: URLSearchParams, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '10.1.1.1', ...headers },
    body: form.toString(),
  });
}

async function obtainCode(challenge: string): Promise<string> {
  const form = authzQuery(challenge);
  form.set('email', 'yohan@contoh.test');
  form.set('password', 'benar');
  const res = await authorize.POST(postForm('/api/v1/grok-oauth/authorize', form));
  expect(res.status).toBe(302);
  const loc = new URL(res.headers.get('location') ?? '');
  expect(`${loc.origin}${loc.pathname}`).toBe(REDIRECT);
  expect(loc.searchParams.get('state')).toBe('st-1');
  return loc.searchParams.get('code') ?? '';
}

async function exchange(form: Record<string, string>): Promise<Response> {
  return token.POST(postForm('/api/v1/grok-oauth/token', new URLSearchParams(form)));
}

const mcpReq = (auth?: string): Request =>
  new Request(RESOURCE, { method: 'POST', headers: auth ? { authorization: auth } : {} });

describe('grok-oauth — fail-closed', () => {
  it('flag OAuth mati / GROKBOT_ENABLED mati / config tidak lengkap ⇒ semua 404', async () => {
    const cases: Record<string, string>[] = [
      { GROKBOT_OAUTH_ENABLED: '' },
      { GROKBOT_ENABLED: '' },
      { GROKBOT_OAUTH_SIGNING_KEY: 'pendek' },
      { GROKBOT_OAUTH_CLIENT_ID: '' },
      { GROKBOT_OAUTH_REDIRECT_URIS: 'http://evil.test/cb' }, // http non-loopback dibuang ⇒ kosong
    ];
    for (const c of cases) {
      Object.assign(process.env, c);
      const req = new Request(`${ORIGIN}/x`);
      expect((await prm.GET(req)).status).toBe(404);
      expect((await asm.GET(req)).status).toBe(404);
      expect((await authorize.GET(req)).status).toBe(404);
      expect((await token.POST(postForm('/t', new URLSearchParams())))).toHaveProperty('status', 404);
      beforeEachReset();
    }
  });

  it('OAuth mati ⇒ MCP 401 polos (tanpa WWW-Authenticate) dan token OAuth tidak diterima', async () => {
    const { challenge, verifier } = pkce();
    const code = await obtainCode(challenge);
    const tok = (await (await exchange({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier, client_id: 'grok-bot' })).json()) as { access_token: string };
    expect(grokMcpAuthOk(mcpReq(`Bearer ${tok.access_token}`))).toBe(true);
    process.env.GROKBOT_OAUTH_ENABLED = '';
    expect(grokMcpAuthOk(mcpReq(`Bearer ${tok.access_token}`))).toBe(false);
    expect(grokMcpUnauthorized(mcpReq()).headers.get('www-authenticate')).toBeNull();
    // Jalur bearer statis tidak berubah.
    expect(grokMcpAuthOk(mcpReq('Bearer statis-secret-uji'))).toBe(true);
    expect(grokMcpAuthOk(mcpReq('Bearer salah'))).toBe(false);
    expect(grokMcpAuthOk(mcpReq())).toBe(false);
  });
});

function beforeEachReset(): void {
  process.env.GROKBOT_ENABLED = '1';
  process.env.GROKBOT_OAUTH_ENABLED = '1';
  process.env.GROKBOT_OAUTH_SIGNING_KEY = KEY;
  process.env.GROKBOT_OAUTH_CLIENT_ID = 'grok-bot';
  process.env.GROKBOT_OAUTH_REDIRECT_URIS = REDIRECT;
}

describe('grok-oauth — metadata', () => {
  it('RFC 9728 (root + path-suffixed) dan RFC 8414 menunjuk ke resource & endpoint yang benar', async () => {
    const req = new Request(`${ORIGIN}/.well-known/oauth-protected-resource`);
    for (const h of [prm.GET, prmPath.GET]) {
      const res = await h(req);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ resource: RESOURCE, authorization_servers: [ORIGIN], scopes_supported: ['grok.mcp'] });
    }
    const meta = (await (await asm.GET(req)).json()) as Record<string, unknown>;
    expect(meta).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/api/v1/grok-oauth/authorize`,
      token_endpoint: `${ORIGIN}/api/v1/grok-oauth/token`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    });
    expect(meta).not.toHaveProperty('registration_endpoint'); // tanpa DCR
  });

  it('401 MCP membawa WWW-Authenticate resource_metadata saat OAuth menyala', () => {
    const res = grokMcpUnauthorized(mcpReq());
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`);
  });
});

describe('grok-oauth — authorize', () => {
  it('client_id / redirect_uri asing ⇒ halaman error 400, TIDAK redirect', async () => {
    const { challenge } = pkce();
    const asing: Record<string, string>[] = [{ client_id: 'lain' }, { redirect_uri: 'https://evil.test/cb' }, { redirect_uri: `${REDIRECT}/x` }];
    for (const extra of asing) {
      const res = await authorize.GET(new Request(`${ORIGIN}/a?${authzQuery(challenge, extra)}`));
      expect(res.status).toBe(400);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('tanpa PKCE S256 / scope asing / resource asing ⇒ redirect error + state', async () => {
    const { challenge } = pkce();
    const cases: [Record<string, string>, string][] = [
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge: '' }, 'invalid_request'],
      [{ response_type: 'token' }, 'unsupported_response_type'],
      [{ scope: 'admin' }, 'invalid_scope'],
      [{ resource: 'https://lain.test/mcp' }, 'invalid_target'],
    ];
    for (const [extra, err] of cases) {
      const res = await authorize.GET(new Request(`${ORIGIN}/a?${authzQuery(challenge, extra)}`));
      expect(res.status).toBe(302);
      const loc = new URL(res.headers.get('location') ?? '');
      expect(loc.searchParams.get('error')).toBe(err);
      expect(loc.searchParams.get('state')).toBe('st-1');
    }
  });

  it('GET valid ⇒ form login dengan header keamanan; nilai di-escape', async () => {
    const { challenge } = pkce();
    const res = await authorize.GET(new Request(`${ORIGIN}/a?${authzQuery(challenge, { state: '"><script>x</script>' })}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).not.toContain('<script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
  });

  it('password salah ⇒ form 401 + percobaan gagal tercatat; bukan Director ⇒ 403; allow-list email', async () => {
    const { challenge } = pkce();
    const f = authzQuery(challenge);
    f.set('email', 'yohan@contoh.test');
    f.set('password', 'salah');
    let res = await authorize.POST(postForm('/a', f));
    expect(res.status).toBe(401);
    expect(await res.text()).toContain('[email atau password salah]');
    expect(login.failed).toEqual(['yohan@contoh.test']);

    f.set('password', 'benar');
    login.actor = staff;
    res = await authorize.POST(postForm('/a', f));
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('[akun ini tidak berwenang menyambungkan Grok Bot]');

    login.actor = director;
    process.env.GROKBOT_OAUTH_ALLOWED_EMAILS = 'orang.lain@contoh.test';
    expect((await authorize.POST(postForm('/a', f))).status).toBe(403);
    process.env.GROKBOT_OAUTH_ALLOWED_EMAILS = 'YOHAN@contoh.test';
    expect((await authorize.POST(postForm('/a', f))).status).toBe(302);

    f.delete('email');
    expect((await authorize.POST(postForm('/a', f))).status).toBe(400);
  });
});

describe('grok-oauth — token + MCP', () => {
  it('rantai penuh: code → token → MCP menerima access token; refresh menerbitkan pasangan baru', async () => {
    const { challenge, verifier } = pkce();
    const code = await obtainCode(challenge);
    const res = await exchange({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier, client_id: 'grok-bot' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const t = (await res.json()) as Record<string, string | number>;
    expect(t).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'grok.mcp' });
    expect(grokMcpAuthOk(mcpReq(`Bearer ${t.access_token}`))).toBe(true);
    // refresh token / kode bukan access token
    expect(grokMcpAuthOk(mcpReq(`Bearer ${t.refresh_token}`))).toBe(false);
    expect(grokMcpAuthOk(mcpReq(`Bearer ${code}`))).toBe(false);
    // token untuk host lain (aud lain) ditolak
    expect(grokMcpAuthOk(new Request('https://lain.test/api/v1/grok-mcp', { method: 'POST', headers: { authorization: `Bearer ${t.access_token}` } }))).toBe(false);

    const r2 = await exchange({ grant_type: 'refresh_token', refresh_token: String(t.refresh_token), client_id: 'grok-bot' });
    expect(r2.status).toBe(200);
    const t2 = (await r2.json()) as Record<string, string>;
    expect(grokMcpAuthOk(mcpReq(`Bearer ${t2.access_token}`))).toBe(true);
  });

  it('PKCE salah, redirect_uri beda, kode dipakai ulang, client salah ⇒ ditolak', async () => {
    const { challenge, verifier } = pkce();
    const code = await obtainCode(challenge);
    const base = { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier, client_id: 'grok-bot' };
    expect((await exchange({ ...base, code_verifier: pkce().verifier })).status).toBe(400);
    expect((await exchange({ ...base, redirect_uri: 'http://evil.test/cb' })).status).toBe(400);
    expect((await exchange({ ...base, client_id: 'lain' })).status).toBe(401);
    expect((await exchange({ ...base, grant_type: 'password' })).status).toBe(400);
    expect((await exchange(base)).status).toBe(200);
    const again = await exchange(base);
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('akun tidak aktif ⇒ penukaran kode dan refresh ditolak', async () => {
    const { challenge, verifier } = pkce();
    const code = await obtainCode(challenge);
    const t = (await (await exchange({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier, client_id: 'grok-bot' })).json()) as Record<string, string>;
    active = false;
    expect((await exchange({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: 'grok-bot' })).status).toBe(400);
    const p2 = pkce();
    const code2 = await obtainCode(p2.challenge);
    expect((await exchange({ grant_type: 'authorization_code', code: code2, redirect_uri: REDIRECT, code_verifier: p2.verifier, client_id: 'grok-bot' })).status).toBe(400);
  });

  it('client rahasia: secret wajib (post atau Basic); metadata mengiklankan metodenya', async () => {
    process.env.GROKBOT_OAUTH_CLIENT_SECRET = 'rahasia-client';
    const meta = (await (await asm.GET(new Request(`${ORIGIN}/x`))).json()) as Record<string, unknown>;
    expect(meta.token_endpoint_auth_methods_supported).toEqual(['client_secret_post', 'client_secret_basic']);
    const { challenge, verifier } = pkce();
    const code = await obtainCode(challenge);
    const base = { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier, client_id: 'grok-bot' };
    const noSecret = await exchange(base);
    expect(noSecret.status).toBe(401);
    expect(noSecret.headers.get('www-authenticate')).toContain('Basic');
    const basic = Buffer.from('grok-bot:rahasia-client').toString('base64');
    const res = await token.POST(postForm('/t', new URLSearchParams({ ...base, client_id: '' }), { authorization: `Basic ${basic}` }));
    expect(res.status).toBe(200);
  });

  it('token kedaluwarsa / tanda tangan diubah / alg none ⇒ ditolak', () => {
    const base = { typ: 'grok_at' as const, sub: 'EMP-1', cid: 'grok-bot', aud: RESOURCE, scope: 'grok.mcp' };
    const old = oauth.signToken(base, 60, KEY, Date.now() - 120_000);
    expect(oauth.verifyToken(old, 'grok_at', RESOURCE, KEY)).toBeNull();
    const ok = oauth.signToken(base, 60, KEY);
    expect(oauth.verifyToken(ok, 'grok_at', RESOURCE, KEY)).not.toBeNull();
    expect(oauth.verifyToken(ok, 'grok_at', RESOURCE, 'x'.repeat(48))).toBeNull();
    const [, body] = ok.split('.');
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${body}.`;
    expect(oauth.verifyToken(none, 'grok_at', RESOURCE, KEY)).toBeNull();
  });

  it('redirect allow-list: https atau loopback saja', () => {
    expect(oauth.isAllowedRedirect('https://a.test/cb')).toBe(true);
    expect(oauth.isAllowedRedirect('http://127.0.0.1:8080/cb')).toBe(true);
    expect(oauth.isAllowedRedirect('http://a.test/cb')).toBe(false);
    expect(oauth.isAllowedRedirect('https://a.test/cb#x')).toBe(false);
    expect(oauth.isAllowedRedirect('javascript:alert(1)')).toBe(false);
  });
});
