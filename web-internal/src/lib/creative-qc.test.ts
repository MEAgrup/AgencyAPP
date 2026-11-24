/**
 * `lib/creative-qc.ts` — gerbang tampilan rantai QC per role (PR-A). Server
 * tetap otoritas per baris (`creative.canQcAksi`); tes ini menjaga UI tidak
 * menampilkan tombol yang pasti ditolak — dan tidak menyembunyikan yang sah.
 */
import { describe, expect, it } from 'vitest';
import type { Role } from '@/lib/types';
import {
  canAmDecide,
  canQcInternal,
  canSeeStoreOpsQc,
  canStoreOpsDecide,
  hanyaPeranNonProduksi,
  revisiTanpaCatatan,
  toQcRows,
} from '@/lib/creative-qc';

const r = (division: string, level = 'staff', extra: Partial<Role> = {}): Role => ({ division, level, od: false, director: false, ...extra });
const OD: Role = { division: '', level: '', od: true, director: false };
const DIR: Role = { division: '', level: '', od: false, director: true };

describe('canQcInternal (tabel Perlu QC Internal)', () => {
  it('SMO, Leader Creative, Director: ya', () => {
    expect(canQcInternal(r('Creative'), ['smo'])).toBe(true);
    expect(canQcInternal(r('Creative', 'lead'), [])).toBe(true);
    expect(canQcInternal(DIR, [])).toBe(true);
  });
  it('Content Creator biasa, AM, Store Ops, OD: tidak', () => {
    expect(canQcInternal(r('Creative'), ['content_creator'])).toBe(false);
    expect(canQcInternal(r('Account'), [])).toBe(false);
    expect(canQcInternal(r('Store Operation'), [])).toBe(false);
    expect(canQcInternal(OD, ['smo'])).toBe(false);
  });
});

describe('canAmDecide / Store Ops', () => {
  it('AM & Director memutus baris Perlu Approve AM; OD dan Creative tidak', () => {
    expect(canAmDecide(r('Account'))).toBe(true);
    expect(canAmDecide(DIR)).toBe(true);
    expect(canAmDecide(OD)).toBe(false);
    expect(canAmDecide(r('Creative', 'lead'))).toBe(false);
  });
  it('Store Ops melihat & memutus; OD melihat saja; Creative tidak', () => {
    expect(canSeeStoreOpsQc(r('Store Operation'))).toBe(true);
    expect(canStoreOpsDecide(r('Store Operation'))).toBe(true);
    expect(canSeeStoreOpsQc(OD)).toBe(true);
    expect(canStoreOpsDecide(OD)).toBe(false);
    expect(canSeeStoreOpsQc(r('Creative'))).toBe(false);
    expect(canStoreOpsDecide(DIR)).toBe(true);
  });
});

describe('Boy #4 — SMO/CS tidak melihat Self-Claim', () => {
  it('hanya SMO/CS ⇒ disembunyikan; CC atau Leader ⇒ tetap', () => {
    expect(hanyaPeranNonProduksi(r('Creative'), ['smo', 'content_strategist'])).toBe(true);
    expect(hanyaPeranNonProduksi(r('Creative'), ['smo', 'content_creator'])).toBe(false);
    expect(hanyaPeranNonProduksi(r('Creative', 'lead'), ['smo'])).toBe(false);
    expect(hanyaPeranNonProduksi(r('Creative'), [])).toBe(false);
  });
});

describe('Notes per baris', () => {
  it('catatan kosong tidak dikirim; revisi tanpa catatan terdeteksi', () => {
    expect(toQcRows(['A', 'B'], { A: ' ok ', B: '  ' })).toEqual([{ asset_id: 'A', catatan: 'ok' }, { asset_id: 'B' }]);
    expect(revisiTanpaCatatan(['A', 'B'], { A: 'x' })).toEqual(['B']);
  });
});
