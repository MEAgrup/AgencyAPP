/**
 * PUT /api/v1/attempts/{id}/kontrak/pilihan-paket — jalur "pilih paket manual"
 * untuk layanan yang namanya tidak cocok peta (`{ master_service_id,
 * kode_paket, msa_sow }`); `msa_sow: true` = fallback MSA + SOW (KUNING,
 * dibuat manual); keduanya kosong = kembali ke peta. Lalu pemicu draft.
 * Follow-up 3 (16 Des 2026).
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { kontrakDeps } from '@/lib/kontrak-storage';
import { kontrakPanelToWire } from '@/lib/wire';

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ master_service_id?: string; kode_paket?: string | null; msa_sow?: boolean }>(request);
    const panel = await kontrak.pilihPaketLayanan(db(), kontrakDeps(), actor, id, {
      masterServiceId: b.master_service_id ?? '', kodePaket: b.kode_paket ?? null, msaSow: b.msa_sow === true,
    });
    return json(kontrakPanelToWire(panel));
  });
}
