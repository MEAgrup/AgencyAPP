/**
 * /api/v1/grok-oauth/authorize — authorization endpoint OAuth minimal Grok Bot
 * (M21; lib/grok-oauth.ts). MATI bawaan (`GROKBOT_OAUTH_ENABLED`).
 *
 *   GET  validasi client_id + redirect_uri (allow-list persis) + PKCE S256 →
 *        halaman login CDPS (email/password) tanpa skrip.
 *   POST login lewat GoTrue (rate limit login yang sama dengan /auth/login) →
 *        hanya Director (opsional allow-list email) → 302 ke redirect_uri
 *        dengan `code` (HS256, 5 menit, terikat challenge + redirect_uri).
 *
 * client_id / redirect_uri tidak valid ⇒ halaman error, TIDAK pernah redirect
 * (RFC 6749 §4.1.2.1, mencegah open redirect). Error lain sesudah redirect_uri
 * terbukti valid ⇒ redirect `error=...` + `state`.
 */
import { auth } from '@cdps/domain';
import { permission } from '@cdps/core';
import { actorFromToken } from '@/lib/auth';
import { db } from '@/lib/db';
import { passwordGrant } from '@/lib/gotrue';
import { clientIp, mapError } from '@/lib/http';
import {
  CODE_TTL_SEC,
  OAUTH_SCOPE,
  oauthConfig,
  oauthDisabledResponse,
  resourceFor,
  signToken,
  type OAuthConfig,
} from '@/lib/grok-oauth';

const MSG_BUKAN_DIRECTOR = '[akun ini tidak berwenang menyambungkan Grok Bot]';
const MSG_WAJIB = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';

interface AuthzParams {
  response_type: string;
  client_id: string;
  redirect_uri: string;
  state: string;
  code_challenge: string;
  code_challenge_method: string;
  scope: string;
  resource: string;
}

const FIELDS: (keyof AuthzParams)[] = [
  'response_type', 'client_id', 'redirect_uri', 'state',
  'code_challenge', 'code_challenge_method', 'scope', 'resource',
];

function readParams(src: URLSearchParams): AuthzParams {
  const p = {} as AuthzParams;
  for (const f of FIELDS) p[f] = src.get(f) ?? '';
  return p;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function page(body: string, status = 200): Response {
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CDPS — Sambungkan Grok Bot</title><style>body{font-family:system-ui,sans-serif;max-width:420px;margin:48px auto;padding:0 16px;color:#111}label{display:block;margin:12px 0 4px}input{width:100%;padding:8px;box-sizing:border-box}button{margin-top:16px;padding:10px 16px}.err{color:#b00020}.muted{color:#555;font-size:14px}</style></head><body>${body}</body></html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    },
  });
}

function errorPage(msg: string, status = 400): Response {
  return page(`<h1>Tidak dapat menyambungkan</h1><p class="err">${esc(msg)}</p>`, status);
}

function loginForm(p: AuthzParams, error = '', status = 200): Response {
  const hidden = FIELDS.map((f) => `<input type="hidden" name="${f}" value="${esc(p[f])}">`).join('');
  return page(
    `<h1>Sambungkan Grok Bot ke CDPS</h1>
<p class="muted">Grok Bot meminta akses ke 3 tool MCP Tugas Grok Bot (baca tugas, kirim pesan, kirim hasil). Hanya akun Director CDPS yang dapat menyetujui.</p>
${error ? `<p class="err">${esc(error)}</p>` : ''}
<form method="post" action="/api/v1/grok-oauth/authorize">${hidden}
<label for="email">Email CDPS</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Setujui &amp; sambungkan</button></form>`,
    status,
  );
}

function redirectTo(redirectUri: string, q: Record<string, string>): Response {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(q)) if (v !== '') u.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { location: u.toString(), 'cache-control': 'no-store' } });
}

type Checked = { ok: true } | { ok: false; res: Response };

/** Validasi bersama GET/POST. */
function check(cfg: OAuthConfig, p: AuthzParams, request: Request): Checked {
  if (p.client_id !== cfg.clientId) return { ok: false, res: errorPage('client_id tidak dikenal.') };
  if (!cfg.redirectUris.includes(p.redirect_uri)) {
    return { ok: false, res: errorPage('redirect_uri tidak terdaftar.') };
  }
  const back = (error: string, description: string): Checked => ({
    ok: false,
    res: redirectTo(p.redirect_uri, { error, error_description: description, state: p.state }),
  });
  if (p.response_type !== 'code') return back('unsupported_response_type', 'response_type harus code');
  if (p.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge)) {
    return back('invalid_request', 'PKCE S256 wajib');
  }
  if (p.scope !== '' && !p.scope.split(' ').every((s) => s === OAUTH_SCOPE)) {
    return back('invalid_scope', `scope yang didukung hanya ${OAUTH_SCOPE}`);
  }
  if (p.resource !== '' && p.resource !== resourceFor(cfg, request)) {
    return back('invalid_target', 'resource tidak dikenal');
  }
  return { ok: true };
}

export async function GET(request: Request): Promise<Response> {
  const cfg = oauthConfig();
  if (!cfg) return oauthDisabledResponse();
  const p = readParams(new URL(request.url).searchParams);
  const c = check(cfg, p, request);
  if (!c.ok) return c.res;
  return loginForm(p);
}

export async function POST(request: Request): Promise<Response> {
  const cfg = oauthConfig();
  if (!cfg) return oauthDisabledResponse();
  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await request.text());
  } catch {
    return errorPage('Permintaan tidak valid.');
  }
  const p = readParams(form);
  const c = check(cfg, p, request);
  if (!c.ok) return c.res;

  const email = (form.get('email') ?? '').trim();
  const password = form.get('password') ?? '';
  if (!email || !password) return loginForm(p, MSG_WAJIB, 400);

  const ip = clientIp(request);
  let employeeId: string;
  try {
    await auth.assertLoginNotRateLimited(db(), ip, email);
    let session: Awaited<ReturnType<typeof passwordGrant>>;
    try {
      session = await passwordGrant(email, password);
    } catch (err) {
      await auth.recordFailedLoginAttempt(db(), ip, email);
      throw err;
    }
    const actor = actorFromToken(session.access_token, process.env.SUPABASE_JWT_SECRET ?? '');
    const emailOk = cfg.allowedEmails.length === 0 || cfg.allowedEmails.includes(email.toLowerCase());
    if (!actor.role.director || permission.isVendorActor(actor) || permission.isClientContactActor(actor) || !emailOk) {
      return loginForm(p, MSG_BUKAN_DIRECTOR, 403);
    }
    employeeId = actor.employeeId;
  } catch (err) {
    // Kredensial salah / rate limit / sesi tidak valid ⇒ pesan BI yang sama
    // dengan /auth/login, ditampilkan di form (bukan JSON).
    const mapped = mapError(err);
    if (mapped.status >= 500) throw err;
    const body = (await mapped.json()) as { error?: string };
    return loginForm(p, body.error ?? '[email atau password salah]', mapped.status);
  }

  const code = signToken(
    { typ: 'grok_code', sub: employeeId, cid: cfg.clientId, aud: resourceFor(cfg, request), scope: OAUTH_SCOPE, ruri: p.redirect_uri, cc: p.code_challenge },
    CODE_TTL_SEC,
    cfg.signingKey,
  );
  return redirectTo(p.redirect_uri, { code, state: p.state });
}
