import type { Role } from './types';
import { divisiUtamaUi } from './spv-divisi';

/**
 * Cermin `permission.canManageLeadershipRoles` (2026-12-26): Direktur, layered
 * OD, atau divisi utama HR (level apa pun). Divisi SPV tambahan tidak dihitung.
 */
export function canManageLeadershipRolesUi(role: Role | null): boolean {
  if (!role) return false;
  return Boolean(role.director || role.od) || divisiUtamaUi(role) === 'HR';
}
