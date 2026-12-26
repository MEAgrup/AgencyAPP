/**
 * GET /api/v1/account/master-deck/{id}/gambar/{gid} — byte satu gambar slot (`canBacaMasterDeck`).
 *
 * Dipanggil `<img>` di dokumen deck (CSP `img-src 'self'`). Isinya tidak pernah berubah untuk satu `gid`,
 * jadi boleh disimpan cache peramban, tetapi `private`: tidak di cache bersama.
 */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle } from '@/lib/http';
import { gambarStore } from '@/lib/masterdeck-storage';

export async function GET(request: Request, ctx: { params: Promise<{ id: string; gid: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id, gid } = await ctx.params;
    const g = await masterdeck.bacaGambar(db(), actor, id, gid, gambarStore());
    return new Response(g.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'content-type': g.mime,
        'content-security-policy': "default-src 'none'",
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=86400, immutable',
      },
    });
  });
}
