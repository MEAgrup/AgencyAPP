// Gerbang UI persetujuan Ajukan Selesai — cermin `client.canApproveClosure`
// (keputusan 2026-12-29: SPV Account / Director).
import { describe, expect, it } from 'vitest';
import { canApproveClosureUi } from './account';
import { divisiCakupanSpv, roleUntukDivisiAktif } from './spv-divisi';
import type { Role } from './types';

const r = (o: Partial<Role>): Role => ({ division: '', level: '', od: false, director: false, ...o });

describe('canApproveClosureUi', () => {
  it('SPV Account dan Director boleh', () => {
    expect(canApproveClosureUi(r({ division: 'Account', level: 'spv' }))).toBe(true);
    expect(canApproveClosureUi(r({ director: true }))).toBe(true);
  });

  it('SPV multi-divisi tetap boleh walau Divisi aktif bukan Account', () => {
    const utama = r({ division: 'Account', level: 'spv', spv_divisi_tambahan: ['Ads'] });
    expect(canApproveClosureUi(roleUntukDivisiAktif(utama, 'Ads'), divisiCakupanSpv(utama))).toBe(true);
    const tambahan = r({ division: 'Ads', level: 'spv', spv_divisi_tambahan: ['Account'] });
    expect(canApproveClosureUi(tambahan, divisiCakupanSpv(tambahan))).toBe(true);
  });

  it('staff, Lead tim, SPV divisi lain, OD, dan tanpa sesi tidak boleh', () => {
    for (const role of [
      r({ division: 'Account', level: 'staff' }),
      r({ division: 'Account', level: 'lead' }),
      r({ division: 'Ads', level: 'spv' }),
      r({ od: true }),
      null,
    ]) expect(canApproveClosureUi(role)).toBe(false);
  });
});
