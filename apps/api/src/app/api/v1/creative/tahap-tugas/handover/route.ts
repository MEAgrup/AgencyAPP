/**
 * GET /api/v1/creative/tahap-tugas/handover — auto-handover Leader (PR-B):
 * output yang siap ditugaskan tahap berikutnya (guideline/idea/script/shooting/
 * editing/posting). PIC tetap dipilih Leader. Leader Creative, Director, OD.
 */
import { creativeTahap } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { handoverQueuesToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    return json(handoverQueuesToWire(await creativeTahap.listHandover(db(), actor)));
  });
}
