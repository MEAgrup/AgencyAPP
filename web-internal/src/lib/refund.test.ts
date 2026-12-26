import { describe, expect, it } from 'vitest';
import { bisaDirefund, canDecideRefund, canViewRefundQueue, labelTombolRefund, tanggalDmy } from './refund';
import type { Role } from './types';

const role = (division: string, level: string, extra: { od?: boolean; director?: boolean } = {}): Role => ({
  division, level, od: !!extra.od, director: !!extra.director,
});

describe('Refund — tombol Delivery Klien per status (mockup Yulianti)', () => {
  it('belum berjalan → "Refund"; sudah berjalan → "Ajukan Refund"', () => {
    for (const s of ['[Awaiting Onboarding]', '[Strategy Approved]', '[Briefed]']) {
      expect(bisaDirefund(s)).toBe(true);
      expect(labelTombolRefund(s)).toBe('Refund');
    }
    for (const s of ['[In Execution]', '[On Hold]']) {
      expect(bisaDirefund(s)).toBe(true);
      expect(labelTombolRefund(s)).toBe('Ajukan Refund');
    }
  });
  it('Voided / Refunded / Done / status pengajuan lain: tidak ada tombol', () => {
    for (const s of ['[Cancelled — Service Voided]', '[Cancelled — Service Refunded]', 'Done',
      '[Void Requested]', '[Hold Requested]', '[Closure Requested]']) {
      expect(bisaDirefund(s)).toBe(false);
    }
  });
});

describe('Refund — gerbang Finance (cermin server)', () => {
  it('antrean: Finance semua level, OD, Director', () => {
    expect(canViewRefundQueue(role('Finance', 'staff'))).toBe(true);
    expect(canViewRefundQueue(role('Management', '', { od: true }))).toBe(true);
    expect(canViewRefundQueue(role('Account', 'lead'))).toBe(false);
  });
  it('memutus: Finance staff/lead & Director; OD/Account tidak', () => {
    expect(canDecideRefund(role('Finance', 'staff'))).toBe(true);
    expect(canDecideRefund(role('Finance', 'lead'))).toBe(true);
    expect(canDecideRefund(role('Management', '', { director: true }))).toBe(true);
    expect(canDecideRefund(role('Management', '', { od: true }))).toBe(false);
    expect(canDecideRefund(role('Account', 'staff'))).toBe(false);
  });
});

describe('tanggalDmy', () => {
  it('format dd/mm/yyyy', () => {
    expect(tanggalDmy('2026-12-06')).toBe('06/12/2026');
    expect(tanggalDmy('2026-12-06T03:00:00.000Z')).toBe('06/12/2026');
    expect(tanggalDmy(null)).toBe('—');
  });
});
