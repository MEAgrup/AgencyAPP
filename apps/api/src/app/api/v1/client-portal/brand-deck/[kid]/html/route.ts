/**
 * GET /api/v1/client-portal/brand-deck/{kid}/html — dokumen Brand Analysis &
 * Roadmap yang dibaca klien.
 *
 * SELALU mode `klien` dengan revisi narasi yang dipaku; tidak ada parameter
 * `mode`. Setiap pembukaan dicatat (`view:brand_deck`, objek = id kiriman) —
 * dari log itulah AM melihat "dibuka klien" (keputusan 2026-11-26
 * m22-portal-penuh-dan-catat-buka). CSP = milik dokumen deck sendiri
 * (`BRAND_DECK_HTML_CSP`, nol host eksternal, font tertanam).
 */
import { clientPortal } from '@cdps/domain';
import { BRAND_DECK_HTML_CSP } from '@/lib/brand-deck-csp';
import { requireClientContactActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { errorJson, handle } from '@/lib/http';

export async function GET(request: Request, ctx: { params: Promise<{ kid: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireClientContactActor(request);
    const kid = Number((await ctx.params).kid);
    if (!Number.isInteger(kid) || kid <= 0) {
      return errorJson(clientPortal.MSG_BRAND_DECK_NOT_FOUND, 404);
    }
    const body = await clientPortal.brandDeckHtml(db(), actor, kid);
    await clientPortal.logAccess(db(), clientPortal.contactScope(actor), clientPortal.AKSI_BUKA_BRAND_DECK, String(kid));
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': BRAND_DECK_HTML_CSP,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    });
  });
}
