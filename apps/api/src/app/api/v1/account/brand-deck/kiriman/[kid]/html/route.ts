/**
 * GET /api/v1/account/brand-deck/kiriman/{kid}/html?mode=klien|internal[&download=1]
 * — M22 §2.11, render HTML deck dua mode atas payload BEKU (`canBacaDeck`).
 *
 * `mode` wajib dan divalidasi ketat, tanpa default diam-diam (pola PDT B-03):
 * mode salah berarti blok internal bisa terbangun untuk permintaan `klien`.
 * Mode `klien` untuk kiriman yang belum `[Terbit]` selalu berpita pratinjau
 * (`branddeck.renderKiriman`). Ini jalur internal (`web-internal`); jalur portal
 * klien adalah rute terpisah (Fase 5) dengan predikat klien sendiri.
 *
 * CSP sama dengan render laporan PDT (CR-12, nol host eksternal): dokumen deck
 * menanam CSS, font, dan skripnya sendiri. `cache-control: private, no-store`
 * karena kiriman bisa dicabut.
 */
import { branddeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { BadRequestError, handle } from '@/lib/http';

/** Diekspor supaya tes memeriksa kebijakan yang benar-benar dikirim. */
export const BRAND_DECK_HTML_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "font-src data:",
  "img-src 'self' data:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');

function parseKid(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new BadRequestError('id is required (positive integer)');
  return n;
}

export async function GET(request: Request, ctx: { params: Promise<{ kid: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const kid = parseKid((await ctx.params).kid);
    const params = new URL(request.url).searchParams;
    const mode = params.get('mode');
    if (mode !== 'klien' && mode !== 'internal') throw new BadRequestError("mode is required ('klien' or 'internal')");
    const download = params.get('download') === '1';

    const r = await branddeck.renderKiriman(db(), actor, kid, mode);
    return new Response(r.html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': BRAND_DECK_HTML_CSP,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
        ...(download ? { 'content-disposition': `attachment; filename="${r.namaBerkas}"` } : {}),
      },
    });
  });
}
