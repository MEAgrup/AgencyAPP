/**
 * GET /api/v1/client-portal/brand-deck — Brand Analysis & Roadmap klien yang sudah
 * terbit (PRD M22 §2.10.2, keputusan 2026-11-26 M22-PORTAL dan
 * m22-portal-penuh-dan-catat-buka).
 *
 * Permukaan TERPISAH dari "Laporan" (M20 R11 tetap: satu permukaan laporan —
 * path ini sengaja tidak memuat report/laporan/pdt). Hanya kiriman `penuh`
 * `[Terbit]`; lingkup baris = klien AKTOR, tanpa parameter `client_id`.
 * `requireClientContactActor` eksklusif (lihat `client-portal/reports`).
 */
import { clientPortal } from '@cdps/domain';
import { requireClientContactActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { portalBrandDeckRowToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireClientContactActor(request);
    const rows = await clientPortal.listBrandDecks(db(), actor);
    await clientPortal.logAccess(db(), clientPortal.contactScope(actor), 'view:brand_decks');
    return json(rows.map(portalBrandDeckRowToWire));
  });
}
