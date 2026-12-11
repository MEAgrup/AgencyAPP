/**
 * GET /api/v1/creative/tahap-tugas — daftar tugas tahap lintas Brief (PR-B),
 * ber-scope peran (cermin RLS creative_tahap_tugas_select). Query:
 * `tahap=script,content_guideline`, `status=[Menunggu QC]`, `saya=1`, `brief_id=`,
 * `review_posisi=am_review,am_final` (LSEB-28).
 * Service-role + gerbang SQL eksplisit (pola listMyAssets / O52).
 */
import { creativeTahap } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { tahapTugasToWire } from '@/lib/wire';

const list = (v: string | null): string[] => (v ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const q = new URL(request.url).searchParams;
    const tahap = list(q.get('tahap')).filter(creativeTahap.isTahap);
    const rows = await creativeTahap.listTahapTugas(db(), actor, {
      briefId: q.get('brief_id') || undefined,
      tahap,
      status: list(q.get('status')),
      saya: q.get('saya') === '1',
      reviewPosisi: list(q.get('review_posisi')),
    });
    return json({ data: rows.map(tahapTugasToWire) });
  });
}
