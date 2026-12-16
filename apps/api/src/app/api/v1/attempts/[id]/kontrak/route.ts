/**
 * GET /api/v1/attempts/{id}/kontrak — panel "Kontrak" di halaman prospek: Data
 * Kontrak (Lembar Data), kelengkapan per varian, daftar draft SPK otomatis,
 * layanan tanpa peta, saran prefill (penulis saja).
 * PUT — simpan Data Kontrak (sebagian boleh; kunci yang tidak dikirim tidak
 * diubah), lalu pemicu draft otomatis berjalan bila attempt sudah Approved dan
 * datanya lengkap. Keputusan 2026-12-15 (Draft Kontrak Otomatis).
 */
import { kontrak } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { kontrakDeps } from '@/lib/kontrak-storage';
import { kontrakDataFromWire, kontrakPanelToWire } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    return json(kontrakPanelToWire(await kontrak.panelAttempt(db(), actor, id)));
  });
}

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<Record<string, unknown>>(request);
    await kontrak.simpanData(db(), kontrakDeps(), actor, id, kontrakDataFromWire(b));
    return json(kontrakPanelToWire(await kontrak.panelAttempt(db(), actor, id)));
  });
}
