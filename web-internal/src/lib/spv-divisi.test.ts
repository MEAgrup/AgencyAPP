import { describe, expect, it } from 'vitest';
import { divisiCakupanSpv, roleUntukDivisiAktif } from './spv-divisi';
import type { Role } from './types';

const spvMulti: Role = { division: 'Account', level: 'spv', od: false, director: false, spv_divisi_tambahan: ['KOL', 'Store Operation'] };
const spvSatu: Role = { division: 'Account', level: 'spv', od: false, director: false };

describe('SPV multi-divisi (UI)', () => {
  it('cakupan: utama dulu lalu tambahan', () => {
    expect(divisiCakupanSpv(spvMulti)).toEqual(['Account', 'KOL', 'Store Operation']);
  });

  it('divisi aktif yang dicakup mengganti role.division untuk gerbang UI', () => {
    expect(roleUntukDivisiAktif(spvMulti, 'KOL')?.division).toBe('KOL');
    expect(roleUntukDivisiAktif(spvMulti, 'KOL')?.level).toBe('spv');
  });

  it('divisi yang tidak dicakup diabaikan', () => {
    expect(roleUntukDivisiAktif(spvMulti, 'Creative')).toBe(spvMulti);
  });

  it('SPV satu divisi / staff: tidak berubah sama sekali', () => {
    expect(divisiCakupanSpv(spvSatu)).toEqual([]);
    expect(roleUntukDivisiAktif(spvSatu, 'KOL')).toBe(spvSatu);
    const staff: Role = { ...spvMulti, level: 'staff' };
    expect(divisiCakupanSpv(staff)).toEqual([]);
    expect(roleUntukDivisiAktif(staff, 'KOL')).toBe(staff);
  });
});
