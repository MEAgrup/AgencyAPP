/**
 * GET /.well-known/oauth-protected-resource — RFC 9728 metadata untuk MCP
 * Grok Bot (M21). 404 selama jalur OAuth mati (`GROKBOT_OAUTH_ENABLED`).
 */
import { oauthConfig, oauthDisabledResponse, oauthJson, protectedResourceMetadata } from '@/lib/grok-oauth';

export async function GET(request: Request): Promise<Response> {
  const cfg = oauthConfig();
  if (!cfg) return oauthDisabledResponse();
  return oauthJson(protectedResourceMetadata(cfg, request));
}
