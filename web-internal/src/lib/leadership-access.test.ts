import { describe, expect, it } from 'vitest';
import { canManageLeadershipRolesUi } from './leadership-access';
import { canManageLeadTeamUi, leadTeamBlockReason } from './lead-team';
import { roleUntukDivisiAktif } from './spv-divisi';
import type { Role } from './types';

const r = (division: string, level: string, extra: Partial<Role> = {}): Role => ({
  division, level, od: false, director: false, ...extra,
});

describe('akses UI pengangkatan SPV/Lead', () => {
  it('Direktur, OD, dan HR boleh', () => {
    for (const role of [r('', '', { director: true }), r('', '', { od: true }), r('HR', 'staff'), r('HR', 'lead')]) {
      expect(canManageLeadershipRolesUi(role)).toBe(true);
      expect(canManageLeadTeamUi(role, 'Sales')).toBe(true);
    }
  });

  it('SPV/Head dan staff tidak boleh mengangkat SPV/Lead', () => {
    for (const role of [r('Sales', 'spv'), r('Account', 'spv'), r('Sales', 'lead'), r('Sales', 'staff')]) {
      expect(canManageLeadershipRolesUi(role)).toBe(false);
    }
    expect(canManageLeadershipRolesUi(null)).toBe(false);
    expect(canManageLeadTeamUi(r('Sales', 'spv'), 'Sales')).toBe(true);
  });

  it('perpindahan divisi aktif tidak memberi atau menghilangkan hak HR', () => {
    const sales = roleUntukDivisiAktif(r('Sales', 'spv', { spv_divisi_tambahan: ['HR'] }), 'HR');
    expect(canManageLeadershipRolesUi(sales)).toBe(false);
    const hr = roleUntukDivisiAktif(r('HR', 'spv', { spv_divisi_tambahan: ['Sales'] }), 'Sales');
    expect(canManageLeadershipRolesUi(hr)).toBe(true);
  });

  it('OD/HR tidak mengatur tim Direktur atau timnya sendiri', () => {
    const od = r('', '', { od: true });
    expect(leadTeamBlockReason(od, 'A', { employee_id: 'D', division: 'Sales', akses_director: true })).not.toBeNull();
    expect(leadTeamBlockReason(od, 'A', { employee_id: 'A', division: 'Sales' })).not.toBeNull();
    expect(leadTeamBlockReason(od, 'A', { employee_id: 'B', division: 'Sales' })).toBeNull();
    expect(leadTeamBlockReason(r('', '', { director: true }), 'D', { employee_id: 'D', division: 'Sales', akses_director: true })).toBeNull();
  });
});
