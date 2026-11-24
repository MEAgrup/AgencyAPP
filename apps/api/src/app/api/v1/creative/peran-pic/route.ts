/**
 * /api/v1/creative/peran-pic — peran Tim Creative (SMO / Content Strategist /
 * Content Creator) per anggota (PR-A, Q9: HRIS menggabungkan CS & SMO).
 *
 * GET: Creative (semua level), Account, OD/Director.
 * PUT: Leader Creative / Director. Body `{ employee_id, peran: string[] }`.
 *      Riwayat: audit_log (entity employee, action creative_peran.set).
 */
import { creativeQc } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { peranPicRowToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await creativeQc.listPeranPic(db(), actor);
    return json({ data: rows.map(peranPicRowToWire) });
  });
}

export async function PUT(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const b = await readJson<{ employee_id?: string; peran?: string[] }>(request);
    const row = await creativeQc.setPeranPic(db(), actor, b.employee_id ?? '', Array.isArray(b.peran) ? b.peran : []);
    return json(peranPicRowToWire(row));
  });
}
