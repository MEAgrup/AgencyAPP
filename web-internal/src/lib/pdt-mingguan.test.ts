import { describe, expect, it } from 'vitest';
import {
  angkaBatchIkutLaporan,
  batchMingguanHanyaHarian,
  batchPenentuKirim,
  rentangPeriodeLaporan,
  seninDari,
  seninMingguLalu,
  type PdtBatchRingkas,
} from './pdt';

// PDT-MINGGUAN (2026-10-01) — helper murni pemilih minggu & gerbang batch.
describe('PDT-MINGGUAN — pemilih minggu', () => {
  it('seninDari menormalkan hari apa pun ke Senin minggu itu (Minggu ikut minggu sebelumnya)', () => {
    expect(seninDari('2026-07-06')).toBe('2026-07-06'); // Senin
    expect(seninDari('2026-07-09')).toBe('2026-07-06'); // Kamis
    expect(seninDari('2026-07-12')).toBe('2026-07-06'); // Minggu
    expect(seninDari('2026-07-01')).toBe('2026-06-29'); // lintas bulan
  });

  it('default = Senin minggu penuh terakhir', () => {
    expect(seninMingguLalu('2026-10-01')).toBe('2026-09-21');
  });

  it('rentang laporan: mingguan 7 hari, bulanan sampai akhir bulan', () => {
    expect(rentangPeriodeLaporan('mingguan', '2026-06-29')).toEqual({ mulai: '2026-06-29', selesai: '2026-07-05' });
    expect(rentangPeriodeLaporan('bulanan', '2026-02-01')).toEqual({ mulai: '2026-02-01', selesai: '2026-02-28' });
  });

  it('batch ≤10 hari yang tidak mulai tanggal 1 = hanya data harian', () => {
    expect(batchMingguanHanyaHarian('2026-07-06', '2026-07-12')).toBe(true);
    expect(batchMingguanHanyaHarian('2026-07-01', '2026-07-07')).toBe(false);
    expect(batchMingguanHanyaHarian('2026-07-05', '2026-07-31')).toBe(false);
  });
});

describe('PDT-MINGGUAN — batchPenentuKirim', () => {
  const b = (id: number, mulai: string, selesai: string, status: string, fakta: [string, string] | null = null): PdtBatchRingkas =>
    ({
      id, periode_mulai: mulai, periode_selesai: selesai, status, dibuat_pada: `2026-07-${String(id).padStart(2, '0')}T00:00:00Z`,
      fakta_harian_mulai: fakta?.[0] ?? null, fakta_harian_selesai: fakta?.[1] ?? null,
    }) as PdtBatchRingkas;

  it('batch ditolak di minggu lain tidak menentukan minggu ini', () => {
    const batches = [b(1, '2026-07-01', '2026-07-31', 'verified'), b(2, '2026-07-20', '2026-07-26', 'ditolak')];
    expect(batchPenentuKirim(batches, '2026-07-06', '2026-07-12', 'mingguan')?.id).toBe(1);
    expect(batchPenentuKirim(batches, '2026-07-20', '2026-07-26', 'mingguan')?.id).toBe(2);
  });

  // 2026-12-22 — kasus Cottonella (#147 bulanan Terverifikasi, #153 mingguan 30 Nov–6 Des macet).
  it('bulanan: batch mingguan tanpa fakta harian di bulan itu diabaikan; yang punya tetap menentukan', () => {
    const bulanan = b(1, '2026-11-01', '2026-11-30', 'verified', ['2026-11-01', '2026-11-30']);
    const macet = b(2, '2026-11-30', '2026-12-06', 'parsing');
    const berfakta = b(2, '2026-11-30', '2026-12-06', 'parsing', ['2026-11-30', '2026-12-06']);
    const hanyaDesember = b(2, '2026-11-30', '2026-12-06', 'parsing', ['2026-12-01', '2026-12-06']);
    expect(batchPenentuKirim([bulanan, macet], '2026-11-01')?.id).toBe(1);
    expect(batchPenentuKirim([bulanan, hanyaDesember], '2026-11-01')?.id).toBe(1);
    expect(batchPenentuKirim([bulanan, berfakta], '2026-11-01')?.id).toBe(2);
    expect(batchPenentuKirim([bulanan, macet], '2026-11-30', '2026-12-06', 'mingguan')?.id).toBe(2);
    expect(batchPenentuKirim([macet], '2026-11-01')?.id).toBe(2); // nol batch lain ⇒ tetap terkunci
  });

  it('angkaBatchIkutLaporan: ditolak dan mingguan tanpa fakta = tidak ikut', () => {
    expect(angkaBatchIkutLaporan(b(1, '2026-11-30', '2026-12-06', 'parsing'))).toBe(false);
    expect(angkaBatchIkutLaporan(b(1, '2026-11-30', '2026-12-06', 'parsing', ['2026-11-30', '2026-12-06']))).toBe(true);
    expect(angkaBatchIkutLaporan(b(1, '2026-11-01', '2026-11-30', 'ditolak'))).toBe(false);
    expect(angkaBatchIkutLaporan(b(1, '2026-11-01', '2026-11-30', 'parsing'))).toBe(true);
  });
});
