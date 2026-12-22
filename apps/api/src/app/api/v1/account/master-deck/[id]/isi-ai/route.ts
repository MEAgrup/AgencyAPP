/**
 * POST /api/v1/account/master-deck/{id}/isi-ai {revisi} — minta model bahasa mengusulkan
 * narasi untuk bidang analisa & rekomendasi yang masih berstatus contoh (`canTulisMasterDeck`).
 * Hasil ditulis sebagai usulan AI (status `a`) — AM meninjau sebelum tampil ke klien. PRD M23 §4.4.
 *
 * Mati secara bawaan: tanpa `MASTERDECK_LLM_ENABLED=1` + `ANTHROPIC_API_KEY` → 503.
 */
import { masterdeck } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { MasterDeckAiMatiError, masterDeckLlmAktif, muatKbMasterDeck, panggilModelMasterDeck } from '@/lib/masterdeck-llm';
import { masterDeckIsiAiToWire } from '@/lib/wire';

// Harus literal (Next membacanya statis) — dijaga sama dengan MASTERDECK_LLM_MAX_DURASI_DETIK oleh tes rute.
export const maxDuration = 300;

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!masterDeckLlmAktif()) throw new MasterDeckAiMatiError();
    const body = (await request.json().catch(() => ({}))) as { revisi?: unknown };
    const hasil = await masterdeck.isiDenganLlm(db(), actor, (await ctx.params).id, { revisi: body.revisi }, {
      panggil: panggilModelMasterDeck,
      kb: muatKbMasterDeck(),
    });
    return json(masterDeckIsiAiToWire(hasil));
  });
}
