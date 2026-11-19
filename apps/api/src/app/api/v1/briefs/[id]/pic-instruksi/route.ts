/**
 * /api/v1/briefs/{id}/pic-instruksi — instruksi + due date PER PIC pada Brief
 * Creative (M7, permintaan Creative 2026-11-19; keputusan
 * `docs/decisions/2026-11-19-instruksi-due-date-per-pic.md`).
 *
 * GET: Leader/AM/OD/Director melihat semua PIC; staff Creative hanya barisnya
 * sendiri. Dibaca lewat `readAsActor` — RLS `brief_pic_instruksi_select`
 * memikul scope baris, domain menyaringnya sekali lagi.
 * PUT: Leader Creative / Director menulis atau merevisi instruksi satu PIC.
 * Riwayatnya `audit_log` (`pic_instruksi.set`).
 */
import { creative } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db, readAsActor } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { picInstruksiToWire, toPicInstruksiInput, type PicInstruksiBody } from '@/lib/wire';

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const rows = await readAsActor(actor, (sql) => creative.listPicInstruksi(sql, actor, id));
    return json({ data: rows.map(picInstruksiToWire) });
  });
}

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<PicInstruksiBody>(request);
    const row = await creative.setPicInstruksi(db(), actor, id, toPicInstruksiInput(b));
    return json(picInstruksiToWire(row));
  });
}
