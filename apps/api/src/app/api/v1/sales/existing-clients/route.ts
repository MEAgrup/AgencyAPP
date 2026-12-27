/**
 * GET /api/v1/sales/existing-clients — daftar klien existing (lead yang sudah
 * Closed-Success) lintas Sales PIC untuk menu Akuisisi -> Registrasi Toko Baru
 * Klien Existing (ACC pemilik 2026-12-26, spesifikasi & mockup OD).
 *
 * Memakai db() + gerbang domain (sales.canReadExistingClientLeads) — pola yang
 * sama dengan Showcase — karena RLS leads/clients membatasi staff Sales pada
 * baris miliknya sendiri, sedangkan daftar ini sengaja terbuka lintas Sales PIC.
 */
import { page } from '@cdps/core';
import { sales } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { existingClientLeadRowToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!sales.canReadExistingClientLeads(actor)) {
      throw new sales.ForbiddenError();
    }
    const params = new URL(request.url).searchParams;
    const req = page.parseRequest(params.get('limit'), params.get('cursor'));
    const result = await sales.listExistingClientLeads(db(), actor, {
      q: params.get('q') ?? undefined,
      source: params.get('source') ?? undefined,
      page: req,
    });
    return json({
      data: result.rows.map(existingClientLeadRowToWire),
      next_cursor: result.nextCursor,
      total_count: result.totalCount,
    });
  });
}
