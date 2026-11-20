/**
 * Auth MCP server CDPS untuk Grok Bot (plan v4 §10b): `Authorization: Bearer
 * <GROKBOT_MCP_SECRET>`, dibandingkan constant-time. Env kosong ⇒ bearer statis
 * SELALU ditolak (fail-closed). Gerbang kedua — `run_id` hidup — ada di domain.
 *
 * Jalur kedua (MATI bawaan, `GROKBOT_OAUTH_ENABLED=1`): access token OAuth yang
 * diterbitkan `/api/v1/grok-oauth/token` (lihat `grok-oauth.ts`) — HS256 dengan
 * kunci sendiri, `typ=grok_at`, `aud` = URL resource MCP ini.
 */
import { tokenEqual } from './token-equal';
import { oauthConfig, resourceFor, resourceMetadataUrl, verifyToken } from './grok-oauth';
import { json } from './http';

function bearer(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return m ? m[1].trim() : null;
}

export function grokMcpAuthOk(request: Request): boolean {
  const token = bearer(request);
  if (token === null || token === '') return false;
  const secret = process.env.GROKBOT_MCP_SECRET ?? '';
  if (secret !== '' && tokenEqual(token, secret)) return true;
  const cfg = oauthConfig();
  if (!cfg) return false;
  return verifyToken(token, 'grok_at', resourceFor(cfg, request), cfg.signingKey) !== null;
}

/**
 * 401 MCP. Bila jalur OAuth menyala, sertakan `WWW-Authenticate` dengan
 * `resource_metadata` (RFC 9728 §5.1) supaya klien MCP menemukan server
 * otorisasinya; bila mati, 401 polos seperti sebelumnya.
 */
export function grokMcpUnauthorized(request: Request): Response {
  const res = json({ error: 'unauthorized' }, 401);
  const cfg = oauthConfig();
  if (cfg) {
    res.headers.set('WWW-Authenticate', `Bearer resource_metadata="${resourceMetadataUrl(cfg, request)}"`);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Rate limit per IP (plan §11) — best-effort per instance serverless. Batas
// atas yang longgar: satu run normal memanggil tool belasan kali, batas run
// sendiri (`GROKBOT_MAX_TOOL_CALLS_PER_RUN`) dijaga domain.
// ---------------------------------------------------------------------------
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 300;
const hits = new Map<string, { start: number; n: number }>();

export function grokMcpRateOk(ip: string, now = Date.now()): boolean {
  const h = hits.get(ip);
  if (!h || now - h.start >= WINDOW_MS) {
    if (hits.size > 10_000) hits.clear();
    hits.set(ip, { start: now, n: 1 });
    return true;
  }
  h.n += 1;
  return h.n <= MAX_PER_WINDOW;
}
