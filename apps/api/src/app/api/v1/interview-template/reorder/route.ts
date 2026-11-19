/**
 * POST /api/v1/interview-template/reorder { master_service_id, ids[] } — setel
 * urutan seluruh pertanyaan satu jenis jasa. Head of Account / Director.
 */
import { interviewTemplate } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { interviewPertanyaanToWire } from '@/lib/wire';

interface Body {
  master_service_id?: string;
  ids?: unknown;
}

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const b = await readJson<Body>(request);
    const ids = Array.isArray(b.ids) ? b.ids.map((x) => Number(x)) : [];
    const rows = await interviewTemplate.reorderTemplate(db(), actor, b.master_service_id ?? '', ids);
    return json({ data: rows.map(interviewPertanyaanToWire) });
  });
}
