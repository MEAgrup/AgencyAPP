/**
 * M21 Tugas Grok Bot — OAuth 2.1 MINIMAL untuk konektor MCP Grok Bot.
 *
 * ## Kenapa ada
 *
 * Konektor Grok Bot hanya menyimpan URL. Tanpa header `Authorization`, MCP CDPS
 * menjawab 401, lalu Grok Bot menganggap server butuh OAuth dan mencari
 * metadata OAuth — yang tidak ada (404) — sehingga kartu connect tidak pernah
 * berhasil. Berkas ini memberi jalur OAuth sekecil mungkin yang sesuai spesifikasi
 * MCP authorization (2025-06-18): RFC 9728 (protected-resource metadata),
 * RFC 8414 (authorization-server metadata), authorization code + PKCE S256.
 *
 * ## Batas yang sengaja dipilih (lihat docs/decisions/open/grokbot-oauth-konektor.md)
 *
 * - **MATI bawaan.** `GROKBOT_OAUTH_ENABLED !== '1'` ⇒ semua endpoint OAuth 404
 *   dan MCP tidak menerima token OAuth. Jalur bearer statis
 *   `GROKBOT_MCP_SECRET` tidak berubah.
 * - **Client pre-registered SAJA** (env), tanpa dynamic client registration:
 *   tidak ada endpoint publik yang bisa membuat client baru.
 * - **redirect_uri allow-list persis** (env), https atau loopback saja.
 * - **Yang boleh menyetujui hanya Director CDPS** (login password CDPS biasa via
 *   GoTrue, rate limit login yang sama), opsional dipersempit allow-list email.
 * - **Tanpa migrasi:** kode, access token, refresh token adalah token HS256
 *   tertandatangani `GROKBOT_OAUTH_SIGNING_KEY` (kunci TERPISAH dari
 *   `SUPABASE_JWT_SECRET` dan `GROKBOT_MCP_SECRET`). Mencabut semua token =
 *   ganti kunci. Refresh memeriksa ulang `employees.status_aktif`.
 * - Token terikat `aud` = URL resource MCP dan `typ` per jenis, jadi token CDPS
 *   lain (sesi web, tick, bridge) tidak pernah diterima di sini, dan token ini
 *   tidak pernah diterima di route CDPS lain (mereka memverifikasi dengan
 *   kunci Supabase).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from './db';
import { tokenEqual } from './token-equal';

export const OAUTH_SCOPE = 'grok.mcp';
export const MCP_PATH = '/api/v1/grok-mcp';
export const CODE_TTL_SEC = 300;
export const ACCESS_TTL_SEC = 3600;
export const REFRESH_TTL_SEC = 30 * 24 * 3600;
const MIN_SIGNING_KEY = 32;

export interface OAuthConfig {
  clientId: string;
  clientSecret: string; // '' ⇒ public client (PKCE saja)
  redirectUris: string[];
  signingKey: string;
  allowedEmails: string[]; // [] ⇒ semua Director
  issuerOverride: string; // '' ⇒ origin request
}

/** Flag + config lengkap; null = jalur OAuth MATI (fail-closed). */
export function oauthConfig(env: NodeJS.ProcessEnv = process.env): OAuthConfig | null {
  if (env.GROKBOT_ENABLED !== '1' || env.GROKBOT_OAUTH_ENABLED !== '1') return null;
  const clientId = (env.GROKBOT_OAUTH_CLIENT_ID ?? '').trim();
  const signingKey = env.GROKBOT_OAUTH_SIGNING_KEY ?? '';
  const redirectUris = splitList(env.GROKBOT_OAUTH_REDIRECT_URIS).filter(isAllowedRedirect);
  if (!clientId || signingKey.length < MIN_SIGNING_KEY || redirectUris.length === 0) return null;
  return {
    clientId,
    clientSecret: env.GROKBOT_OAUTH_CLIENT_SECRET ?? '',
    redirectUris,
    signingKey,
    allowedEmails: splitList(env.GROKBOT_OAUTH_ALLOWED_EMAILS).map((e) => e.toLowerCase()),
    issuerOverride: (env.GROKBOT_OAUTH_ISSUER ?? '').trim().replace(/\/+$/, ''),
  };
}

function splitList(raw: string | undefined): string[] {
  return (raw ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');
}

/** https, atau http hanya ke loopback (RFC 8252 §7.3). Tanpa fragment. */
export function isAllowedRedirect(uri: string): boolean {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

export function issuerFor(cfg: OAuthConfig, request: Request): string {
  return cfg.issuerOverride || new URL(request.url).origin;
}

export function resourceFor(cfg: OAuthConfig, request: Request): string {
  return `${issuerFor(cfg, request)}${MCP_PATH}`;
}

// ---------------------------------------------------------------------------
// Metadata (RFC 9728 / RFC 8414)
// ---------------------------------------------------------------------------

export function protectedResourceMetadata(cfg: OAuthConfig, request: Request): Record<string, unknown> {
  return {
    resource: resourceFor(cfg, request),
    authorization_servers: [issuerFor(cfg, request)],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'CDPS — Tugas Grok Bot',
  };
}

export function authorizationServerMetadata(cfg: OAuthConfig, request: Request): Record<string, unknown> {
  const iss = issuerFor(cfg, request);
  return {
    issuer: iss,
    authorization_endpoint: `${iss}/api/v1/grok-oauth/authorize`,
    token_endpoint: `${iss}/api/v1/grok-oauth/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: cfg.clientSecret
      ? ['client_secret_post', 'client_secret_basic']
      : ['none'],
    scopes_supported: [OAUTH_SCOPE],
  };
}

export function resourceMetadataUrl(cfg: OAuthConfig, request: Request): string {
  return `${issuerFor(cfg, request)}/.well-known/oauth-protected-resource`;
}

// ---------------------------------------------------------------------------
// Token HS256 tertandatangani (tanpa tabel)
// ---------------------------------------------------------------------------

export type TokenTyp = 'grok_code' | 'grok_at' | 'grok_rt';

export interface TokenClaims {
  typ: TokenTyp;
  sub: string; // employee_id Director yang menyetujui
  cid: string; // client_id
  aud: string; // resource MCP
  scope: string;
  iat: number;
  exp: number;
  jti: string;
  ruri?: string; // code: redirect_uri
  cc?: string; // code: PKCE code_challenge (S256)
}

const b64u = (b: Buffer | string): string => Buffer.from(b).toString('base64url');

export function signToken(claims: Omit<TokenClaims, 'iat' | 'exp' | 'jti'>, ttlSec: number, key: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const full: TokenClaims = { ...claims, iat, exp: iat + ttlSec, jti: randomBytes(16).toString('base64url') };
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify(full));
  const sig = createHmac('sha256', key).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

/** null bila tanda tangan/alg/typ/aud/exp tidak cocok — tidak pernah melempar. */
export function verifyToken(token: string, typ: TokenTyp, aud: string, key: string, now = Date.now()): TokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  try {
    const h = JSON.parse(Buffer.from(head, 'base64url').toString('utf8')) as { alg?: unknown };
    if (h.alg !== 'HS256') return null;
    const expected = createHmac('sha256', key).update(`${head}.${body}`).digest();
    const given = Buffer.from(sig, 'base64url');
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenClaims;
    if (c.typ !== typ || c.aud !== aud || typeof c.exp !== 'number' || c.exp * 1000 <= now) return null;
    if (typeof c.sub !== 'string' || c.sub === '' || typeof c.cid !== 'string') return null;
    return c;
  } catch {
    return null;
  }
}

/** PKCE S256: BASE64URL(SHA256(verifier)) == challenge. Verifier 43..128 char. */
export function pkceOk(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const got = createHash('sha256').update(verifier).digest('base64url');
  return tokenEqual(got, challenge);
}

// Kode sekali pakai — best-effort per instance serverless (tanpa tabel). PKCE
// tetap menjadi pengaman utama: kode bocor tanpa verifier tidak berguna.
const usedCodes = new Map<string, number>();
export function consumeCodeOnce(jti: string, exp: number, now = Date.now()): boolean {
  for (const [k, e] of usedCodes) if (e * 1000 <= now) usedCodes.delete(k);
  if (usedCodes.has(jti)) return false;
  usedCodes.set(jti, exp);
  return true;
}

// ---------------------------------------------------------------------------
// Client auth di token endpoint
// ---------------------------------------------------------------------------

/** Ambil kredensial client dari Basic header atau badan form. */
export function clientCredentials(request: Request, form: URLSearchParams): { id: string; secret: string } {
  const auth = request.headers.get('authorization') ?? '';
  const m = /^Basic\s+(.+)$/i.exec(auth.trim());
  if (m) {
    const raw = Buffer.from(m[1], 'base64').toString('utf8');
    const i = raw.indexOf(':');
    if (i < 0) return { id: '', secret: '' };
    try {
      return { id: decodeURIComponent(raw.slice(0, i)), secret: decodeURIComponent(raw.slice(i + 1)) };
    } catch {
      return { id: '', secret: '' };
    }
  }
  return { id: form.get('client_id') ?? '', secret: form.get('client_secret') ?? '' };
}

export function clientOk(cfg: OAuthConfig, id: string, secret: string): boolean {
  if (!tokenEqual(id, cfg.clientId)) return false;
  return cfg.clientSecret === '' ? true : tokenEqual(secret, cfg.clientSecret);
}

/** Pasangan access + refresh baru untuk `sub`. */
export function issueTokens(cfg: OAuthConfig, sub: string, aud: string, now = Date.now()): Record<string, unknown> {
  const base = { sub, cid: cfg.clientId, aud, scope: OAUTH_SCOPE };
  return {
    access_token: signToken({ ...base, typ: 'grok_at' }, ACCESS_TTL_SEC, cfg.signingKey, now),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_SEC,
    refresh_token: signToken({ ...base, typ: 'grok_rt' }, REFRESH_TTL_SEC, cfg.signingKey, now),
    scope: OAUTH_SCOPE,
  };
}

/** Respons error OAuth (RFC 6749 §5.2), tanpa cache. */
export function oauthError(error: string, status = 400, description?: string): Response {
  const body: Record<string, string> = { error };
  if (description) body.error_description = description;
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', pragma: 'no-cache' },
  });
}

export function oauthJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', pragma: 'no-cache' },
  });
}

/** 404 baku saat jalur OAuth mati — sama bentuk dengan route mesin lain. */
export function oauthDisabledResponse(): Response {
  return new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } });
}

/**
 * Dependensi DB token endpoint — objek supaya tes bisa menggantinya tanpa DB.
 * Produksi: approver harus masih `employees.status_aktif` saat kode ditukar dan
 * saat refresh (karyawan dinonaktifkan HRIS ⇒ akses Grok Bot berhenti paling
 * lambat saat access token berikutnya kedaluwarsa, ≤1 jam).
 */
export const oauthDeps = {
  async employeeActive(employeeId: string): Promise<boolean> {
    const rows = await db()<{ status_aktif: boolean }[]>`
      SELECT status_aktif FROM employees WHERE employee_id = ${employeeId}`;
    return rows.length === 1 && rows[0].status_aktif === true;
  },
};
