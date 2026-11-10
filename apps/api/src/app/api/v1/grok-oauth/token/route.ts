/**
 * POST /api/v1/grok-oauth/token — token endpoint OAuth minimal Grok Bot (M21;
 * lib/grok-oauth.ts). MATI bawaan (`GROKBOT_OAUTH_ENABLED`).
 *
 * Badan `application/x-www-form-urlencoded` (RFC 6749 §3.2):
 *   grant_type=authorization_code — code + redirect_uri + code_verifier (PKCE
 *     S256 wajib), client_id; client_secret bila client dikonfigurasi rahasia.
 *     Kode sekali pakai (best-effort per instance) dan berlaku 5 menit.
 *   grant_type=refresh_token — refresh_token; employee yang menyetujui harus
 *     masih `status_aktif`. Selalu menerbitkan pasangan token baru.
 */
import {
  clientCredentials,
  clientOk,
  consumeCodeOnce,
  issueTokens,
  oauthConfig,
  oauthDisabledResponse,
  oauthError,
  oauthDeps as deps,
  oauthJson,
  pkceOk,
  resourceFor,
  verifyToken,
  type OAuthConfig,
} from '@/lib/grok-oauth';
import { tokenEqual } from '@/lib/token-equal';

export async function POST(request: Request): Promise<Response> {
  const cfg = oauthConfig();
  if (!cfg) return oauthDisabledResponse();

  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await request.text());
  } catch {
    return oauthError('invalid_request');
  }

  const cred = clientCredentials(request, form);
  if (!clientOk(cfg, cred.id, cred.secret)) {
    const res = oauthError('invalid_client', 401);
    if (cfg.clientSecret) res.headers.set('WWW-Authenticate', 'Basic realm="cdps-grok"');
    return res;
  }

  const aud = resourceFor(cfg, request);
  const resource = form.get('resource') ?? '';
  if (resource !== '' && resource !== aud) return oauthError('invalid_target');

  switch (form.get('grant_type')) {
    case 'authorization_code':
      return codeGrant(cfg, form, aud);
    case 'refresh_token':
      return refreshGrant(cfg, form, aud);
    default:
      return oauthError('unsupported_grant_type');
  }
}

async function codeGrant(cfg: OAuthConfig, form: URLSearchParams, aud: string): Promise<Response> {
  const c = verifyToken(form.get('code') ?? '', 'grok_code', aud, cfg.signingKey);
  if (!c || !tokenEqual(c.cid, cfg.clientId)) return oauthError('invalid_grant');
  if ((form.get('redirect_uri') ?? '') !== c.ruri) return oauthError('invalid_grant', 400, 'redirect_uri tidak cocok');
  if (!pkceOk(form.get('code_verifier') ?? '', c.cc ?? '')) return oauthError('invalid_grant', 400, 'PKCE gagal');
  if (!consumeCodeOnce(c.jti, c.exp)) return oauthError('invalid_grant', 400, 'kode sudah dipakai');
  if (!(await deps.employeeActive(c.sub))) return oauthError('invalid_grant', 400, 'akun tidak aktif');
  return oauthJson(issueTokens(cfg, c.sub, aud));
}

async function refreshGrant(cfg: OAuthConfig, form: URLSearchParams, aud: string): Promise<Response> {
  const c = verifyToken(form.get('refresh_token') ?? '', 'grok_rt', aud, cfg.signingKey);
  if (!c || !tokenEqual(c.cid, cfg.clientId)) return oauthError('invalid_grant');
  if (!(await deps.employeeActive(c.sub))) return oauthError('invalid_grant', 400, 'akun tidak aktif');
  return oauthJson(issueTokens(cfg, c.sub, aud));
}
