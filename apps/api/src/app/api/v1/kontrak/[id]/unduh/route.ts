/**
 * GET /api/v1/kontrak/{id}/unduh?versi=N — signed URL (≤ 5 menit) untuk .docx
 * versi N (default versi aktif). Setiap unduhan tercatat di audit. AM klien
 * hanya boleh versi FINAL.
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { signedUrlKontrak } from '@/lib/kontrak-storage';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const v = new URL(request.url).searchParams.get('versi');
    const no = v === null || v === '' ? null : Number(v);
    if (no !== null && (!Number.isInteger(no) || no < 1)) throw new kontrak.ValidationError();
    const r = await kontrak.unduhVersi(db(), actor, id, no);
    return json({ url: await signedUrlKontrak(r.path, r.namaBerkas), nama_berkas: r.namaBerkas });
  });
}
