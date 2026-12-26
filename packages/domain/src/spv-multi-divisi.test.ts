/**
 * SPV multi-divisi (keputusan 2026-12-16, migrasi 20270101100000).
 *
 * Gerbang domain berbasis KEANGGOTAAN (`permission.inDivision`/`isSpv`), bukan
 * kesamaan `role.division`. Kasus: SPV Account + divisi tambahan KOL & Store
 * Operation & Ads & AI Optimizer — aksi khusus SPV (Tetapkan PIC, SLA,
 * keputusan blok = `task.canManageTask`) berlaku di semua divisi itu; SPV satu
 * divisi tidak berubah.
 */
import { describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import * as task from './task';
import * as internaltask from './internaltask';
import * as storeops from './storeops';
import * as kol from './kol';

const EXTRA = ['AI Optimizer', 'KOL', 'Store Operation', 'Ads'];
const multi = permission.actorFromClaims({
  employee_id: 'SPV-MULTI', division: 'Account', level: 'spv', spv_divisi_tambahan: EXTRA,
});
const single = permission.actorFromClaims({ employee_id: 'SPV-ACC', division: 'Account', level: 'spv' });
const spvKol = permission.actorFromClaims({ employee_id: 'SPV-KOL', division: 'KOL', level: 'spv' });
const staffKol = permission.actorFromClaims({
  employee_id: 'STF-KOL', division: 'KOL', level: 'staff', spv_divisi_tambahan: ['Store Operation'],
});

describe('SPV dua+ divisi: aksi SPV di setiap divisi yang dicakup', () => {
  it.each(['Account', ...EXTRA])('Tetapkan PIC / SLA / keputusan blok (canManageTask, canAssignPic) di %s', (d) => {
    expect(task.canManageTask(multi, d)).toBe(true);
    expect(task.canAssignPic(multi, d)).toBe(true);
  });

  it('divisi yang tidak dicakup tetap tertutup', () => {
    expect(task.canManageTask(multi, 'Creative')).toBe(false);
    expect(task.canAssignPic(multi, 'Creative')).toBe(false);
    expect(internaltask.canAssignToDivision(multi, 'Creative')).toBe(false);
  });

  it('eksekusi Task ber-PIC orang lain di divisi tambahan (SPV boleh menggerakkan)', () => {
    expect(task.canExecute(multi, { division: 'KOL', assignedPic: 'STF-X' })).toBe(true);
    expect(task.canExecute(multi, { division: 'Creative', assignedPic: 'STF-X' })).toBe(false);
  });

  it('Store Operation: Tetapkan PIC & lihat baris SKU', () => {
    expect(storeops.canAssignPic(multi)).toBe(true);
    expect(storeops.canExecuteRow(multi, 'STF-SO')).toBe(true);
  });

  it('KOL: eksekusi booking ber-koordinator orang lain', () => {
    expect(kol.canExecute(multi, { division: 'KOL', coordinator: 'STF-K' })).toBe(true);
  });

  it('Penugasan internal: tetapkan & lihat tugas di divisi tambahan', () => {
    expect(internaltask.canAssignToDivision(multi, 'Store Operation')).toBe(true);
    expect(internaltask.canView(multi, { assigneeId: 'X', assigneeDivision: 'AI Optimizer', createdBy: 'Y' })).toBe(true);
    expect(internaltask.canCancel(multi, { assigneeDivision: 'Ads', createdBy: 'Y', assigneeId: 'X' })).toBe(true);
  });
});

describe('SPV satu divisi & staff: TIDAK berubah', () => {
  it('SPV Account tanpa divisi tambahan tidak menyentuh KOL/Store Op', () => {
    expect(task.canManageTask(single, 'Account')).toBe(true);
    for (const d of ['KOL', 'Store Operation', 'AI Optimizer']) {
      expect(task.canManageTask(single, d)).toBe(false);
      expect(internaltask.canAssignToDivision(single, d)).toBe(false);
    }
    expect(storeops.canAssignPic(single)).toBe(false);
    // Head of Account tetap boleh Tetapkan PIC Ads (keputusan 2026-11-27), tidak lebih.
    expect(task.canAssignPic(single, 'Ads')).toBe(true);
    expect(task.canManageTask(single, 'Ads')).toBe(false);
  });

  it('SPV KOL satu divisi: KOL saja', () => {
    expect(task.canManageTask(spvKol, 'KOL')).toBe(true);
    expect(task.canManageTask(spvKol, 'Store Operation')).toBe(false);
  });

  it('staff dengan klaim tambahan (token cacat) tidak melebar', () => {
    expect(staffKol.role.spvDivisiTambahan).toBeUndefined();
    expect(task.canManageTask(staffKol, 'Store Operation')).toBe(false);
    expect(storeops.canWriteResult(staffKol)).toBe(false);
  });
});
