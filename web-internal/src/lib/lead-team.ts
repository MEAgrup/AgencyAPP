/**
 * Tim Lead (keputusan 2026-12-15) — klien API `/admin/lead-team`.
 *
 * Lead = melihat data sendiri + anggota tim yang ditugaskan kepadanya (lintas
 * divisi). SPV = se-divisi. Direktur, dan SPV sedivisi dengan Lead, mengatur
 * anggota tim; Lead sendiri hanya bisa membaca timnya.
 */
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import type { AssignableEmployee, LeadSummary, LeadTeamMember, Role } from '@/lib/types';

export function listLeadTeam(leadEmployeeId: string): Promise<{ data: LeadTeamMember[] }> {
  return api.get<{ data: LeadTeamMember[] }>(
    `/admin/lead-team?lead_employee_id=${encodeURIComponent(leadEmployeeId)}`,
  );
}

export function setLeadTeamMember(
  leadEmployeeId: string,
  memberEmployeeId: string,
  aktif: boolean,
): Promise<{ status: string }> {
  return api.post<{ status: string }>('/admin/lead-team', {
    lead_employee_id: leadEmployeeId,
    member_employee_id: memberEmployeeId,
    aktif,
  });
}

/** Label Level Akses untuk kolom Direktori Karyawan. */
export function levelAksesLabel(level: string | null | undefined): string {
  switch (level) {
    case 'spv':
      return 'SPV';
    case 'lead':
      return 'Lead';
    case 'staff':
      return 'Staff';
    default:
      return '—';
  }
}

/**
 * canManageLeadTeamUi — cermin `admin.canManageLeadTeam`: Direktur, atau SPV
 * yang sedivisi dengan Lead. Server tetap memvalidasi.
 */
export function canManageLeadTeamUi(role: Role | null, leadDivision: string): boolean {
  if (!role) return false;
  if (role.director) return true;
  return role.level === 'spv' && role.division !== '' && role.division === leadDivision;
}

/** Anggota tim AKTIF seorang Lead sebagai daftar pilihan karyawan. */
export function useLeadTeamAssignable(leadEmployeeId: string, enabled: boolean): {
  employees: AssignableEmployee[] | null;
  loading: boolean;
  error: string | null;
} {
  const [employees, setEmployees] = useState<AssignableEmployee[] | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!enabled || leadEmployeeId === '') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listLeadTeam(leadEmployeeId);
      setEmployees(
        res.data
          .filter((m) => m.aktif)
          .map((m) => ({
            employee_id: m.member_employee_id,
            nama: m.member_nama,
            divisi: m.member_divisi,
            jabatan: m.member_jabatan,
            division: m.member_division,
            level: '',
          })),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [leadEmployeeId, enabled]);
  useEffect(() => {
    void load();
  }, [load]);
  return { employees, loading, error };
}

/** Lead yang boleh dilihat aktor (Direktur/OD/HR semua, SPV sedivisi, Lead dirinya). */
export function listLeads(): Promise<{ data: LeadSummary[] }> {
  return api.get<{ data: LeadSummary[] }>('/admin/lead-team/leads');
}
