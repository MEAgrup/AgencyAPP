/**
 * GET /api/v1/account/master-deck/{id}/html[?sunting=1][?catatan=1][&download=1] — dokumen HTML deck 16:9.
 *
 * Tanpa `sunting`: tampilan baca/cetak (slide sesuai mode, tombol Simpan PDF) — `canBacaMasterDeck`.
 * `sunting=1`: semua slide, teks bisa diklik; perubahan dikirim ke halaman induk lewat `postMessage`,
 * dan INDUK-lah yang memanggil API (`connect-src 'none'` — dokumen ini tidak bisa memanggil apa pun).
 * Hanya untuk `canTulisMasterDeck`.
 *
 * `catatan=1` (deck Lite): dokumen A4 catatan pembicara INTERNAL. Terpisah dari tampilan cetak, yang tidak
 * pernah memuat catatan itu (PRD §2A.5).
 *
 * CSP di `@/lib/master-deck-csp` (nol host eksternal; logo, gaya, dan skrip tertanam).
 * `cache-control: private, no-store` karena isi deck berubah setiap disunting.
 */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle } from '@/lib/http';
import { MASTER_DECK_HTML_CSP } from '@/lib/master-deck-csp';

/** Diekspor ulang supaya tes memeriksa kebijakan yang benar-benar dikirim. */
export { MASTER_DECK_HTML_CSP };

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const q = new URL(request.url).searchParams;
    const r = await masterdeck.renderDeck(db(), actor, (await ctx.params).id, { sunting: q.get('sunting') === '1', catatan: q.get('catatan') === '1' });
    return new Response(r.html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': MASTER_DECK_HTML_CSP,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
        ...(q.get('download') === '1' ? { 'content-disposition': `attachment; filename="${r.namaBerkas.replace(/\.pdf$/, '.html')}"` } : {}),
      },
    });
  });
}
