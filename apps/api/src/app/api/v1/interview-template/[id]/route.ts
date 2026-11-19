/**
 * PUT /api/v1/interview-template/{id} — ubah label/hint dan/atau aktif satu
 * pertanyaan. Head of Account / Director. Field skor tidak bisa dinonaktifkan;
 * kunci/bagian/tipe immutable (tidak diterima di body).
 */
import { interviewTemplate } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { interviewPertanyaanToWire } from '@/lib/wire';

interface Body {
  label?: string;
  hint?: string | null;
  aktif?: boolean;
}

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<Body>(request);
    const p = await interviewTemplate.updatePertanyaan(db(), actor, Number(id), {
      label: b.label,
      hint: b.hint,
      aktif: typeof b.aktif === 'boolean' ? b.aktif : undefined,
    });
    return json(interviewPertanyaanToWire(p));
  });
}
