/**
 * Auth MCP server CDPS untuk Grok Bot (plan v4 §10b): `Authorization: Bearer
 * <GROKBOT_MCP_SECRET>`, dibandingkan constant-time. Env kosong ⇒ SEMUA ditolak
 * (fail-closed). Gerbang kedua — `run_id` hidup — ada di domain.
 */
import { tokenEqual } from './token-equal';

export function grokMcpAuthOk(request: Request): boolean {
  const secret = process.env.GROKBOT_MCP_SECRET ?? '';
  if (secret === '') return false;
  const auth = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!m) return false;
  return tokenEqual(m[1].trim(), secret);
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
