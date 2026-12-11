import { describe, expect, it } from 'vitest';
import { canVerifikasi, canWritePenyesuaian, JENIS_LABEL, type PaymentHistoryRow } from './payment-history';
import type { Role } from './types';

const role = (division: string, level: string, director = false): Role => ({ division, level, od: false, director });

const row = (over: Partial<PaymentHistoryRow> = {}): PaymentHistoryRow => ({
  key: 'PAD-202611-0001', tanggal: '2026-11-25', jenis: 'refund', sales_pic_id: 'S1', sales_pic_nama: 'Budi',
  nominal: '1500000.00', status: 'menunggu', sumber: 'cdps', transaction_id: null, installment_id: null, skema: null,
  penyesuaian_id: 'PAD-202611-0001', catatan: 'x', bukti: null, alasan_tolak: null,
  diinput_oleh: 'F1', diputus_oleh: null, refund_id: null, refund_service_id: null, refund_service_nama: null, ...over,
});

describe('Payment History — gerbang tombol (cermin server)', () => {
  it('hanya Finance staff/lead & Director yang bisa mencatat refund / alih jasa', () => {
    expect(canWritePenyesuaian(role('Finance', 'staff'))).toBe(true);
    expect(canWritePenyesuaian(role('Finance', 'lead'))).toBe(true);
    expect(canWritePenyesuaian(role('Management', '', true))).toBe(true);
    expect(canWritePenyesuaian(role('Sales', 'staff'))).toBe(false);
    expect(canWritePenyesuaian(role('Account', 'lead'))).toBe(false);
    expect(canWritePenyesuaian(null)).toBe(false);
  });

  it('tombol verifikasi: Finance lain, baris penyesuaian yang masih menunggu', () => {
    const fin = role('Finance', 'staff');
    expect(canVerifikasi(fin, 'F2', row())).toBe(true);
    expect(canVerifikasi(fin, 'F1', row())).toBe(false); // penginputnya sendiri
    expect(canVerifikasi(fin, 'F2', row({ status: 'terverifikasi' }))).toBe(false);
    expect(canVerifikasi(fin, 'F2', row({ penyesuaian_id: null, jenis: 'awal' }))).toBe(false); // baris transaksi
    expect(canVerifikasi(role('Sales', 'lead'), 'S9', row())).toBe(false);
  });

  it('label ketujuh jenis', () => {
    expect(Object.values(JENIS_LABEL)).toEqual(['Awal', 'Komisi', 'Perpanjangan', 'Cross-sell', 'Termin', 'Alih Jasa', 'Refund']);
  });
});
