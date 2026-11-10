/**
 * GET /.well-known/oauth-authorization-server — RFC 8414 metadata server
 * otorisasi minimal Grok Bot (M21). 404 selama jalur OAuth mati.
 */
import { authorizationServerMetadata, oauthConfig, oauthDisabledResponse, oauthJson } from '@/lib/grok-oauth';

export async function GET(request: Request): Promise<Response> {
  const cfg = oauthConfig();
  if (!cfg) return oauthDisabledResponse();
  return oauthJson(authorizationServerMetadata(cfg, request));
}
