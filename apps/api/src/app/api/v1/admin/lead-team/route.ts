/**
 * /api/v1/admin/lead-team — anggota tim seorang Lead (keputusan 2026-12-15).
 *
 * GET  ?lead_employee_id=…  → daftar anggota (aktif & nonaktif). Gerbang
 *      `admin.canReadLeadTeam`: Direktur/OD/HR, SPV sedivisi dengan Lead, atau
 *      Lead itu sendiri.
 * POST { lead_employee_id, member_employee_id, aktif } → tambah / aktifkan
 *      ulang / nonaktifkan (tidak pernah menghapus). Gerbang
 *      `admin.canManageLeadTeam`: Direktur, OD, HR, atau SPV sedivisi dengan Lead.
 *      Beraudit (`entity_type='lead_team_member'`).
 *
 * Klien istimewa: `lead_team_members` default-deny tulis, dan nama anggota
 * lintas divisi tidak terbaca SPV lewat RLS `employees`. Gerbangnya di domain.
 */
import { admin } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { leadTeamMemberToWire } from '@/lib/wire';

interface LeadTeamBody {
  lead_employee_id?: string;
  member_employee_id?: string;
  aktif?: boolean;
}

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const lead = new URL(request.url).searchParams.get('lead_employee_id') ?? '';
    const rows = await admin.listLeadTeamMembers(db(), actor, lead);
    return json({ data: rows.map(leadTeamMemberToWire) });
  });
}

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const body = await readJson<LeadTeamBody>(request);
    await admin.setLeadTeamMember(
      db(),
      actor,
      body.lead_employee_id ?? '',
      body.member_employee_id ?? '',
      body.aktif === true,
    );
    return json({ status: 'ok' });
  });
}
