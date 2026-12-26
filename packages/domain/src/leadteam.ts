/**
 * Tim Lead (keputusan 2026-12-15) — pemuat anggota tim untuk gerbang AKSI TS.
 *
 * Baca (RLS) tidak butuh modul ini: policy `*_lead_tim` membaca
 * `lead_team_members` langsung lewat helper SECURITY DEFINER. Modul ini untuk
 * gerbang tulis/aksi domain yang sinkron (`permission.isTeamLeadOf`): ia
 * memuat `teamMemberIds` sekali per permintaan, dari TABEL (bukan JWT), supaya
 * menambah/menonaktifkan anggota berlaku seketika.
 *
 * Fail-closed: aktor non-lead dikembalikan apa adanya (tanpa query); lead
 * tanpa tim mendapat `teamMemberIds: []`.
 */
import { permission } from '@cdps/core';
import type { Queryable } from '@cdps/db';

type Actor = permission.Actor;

/** Anggota tim AKTIF milik `leadEmployeeId`. */
export async function teamMemberIdsOf(sql: Queryable, leadEmployeeId: string): Promise<string[]> {
  if (!leadEmployeeId) return [];
  const rows = await sql<{ member_employee_id: string }[]>`
    select member_employee_id from lead_team_members
     where lead_employee_id = ${leadEmployeeId} and aktif
     order by member_employee_id`;
  return rows.map((r) => r.member_employee_id);
}

/**
 * withLeadTeam mengembalikan `actor` dengan `teamMemberIds` terisi bila ia
 * ber-level `lead`. Idempoten (tim yang sudah dimuat tidak dimuat ulang).
 */
export async function withLeadTeam(sql: Queryable, actor: Actor): Promise<Actor> {
  if (!permission.isTeamLead(actor) || actor.teamMemberIds !== undefined) {
    return actor;
  }
  return { ...actor, teamMemberIds: await teamMemberIdsOf(sql, actor.employeeId) };
}
