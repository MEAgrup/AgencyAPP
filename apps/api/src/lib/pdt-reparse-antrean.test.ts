import { describe, expect, it } from 'vitest';
import { PDT_REPARSE_ANGGARAN_MS, PDT_REPARSE_MAX_DURASI_DETIK, jalankanAntreanBeranggaran } from './pdt-reparse-antrean';

/** Jam palsu: tiap kandidat "memakan" `lama` milidetik. */
function jam(): { kini: () => number; maju: (ms: number) => void } {
  let t = 1_000;
  return { kini: () => t, maju: (ms) => { t += ms; } };
}

describe('jalankanAntreanBeranggaran (PDT-REPARSE-ANGGARAN)', () => {
  it('antrean yang muat diproses habis, berurutan, dan menghitung berhasil/gagal', async () => {
    const j = jam();
    const urutan: number[] = [];
    const hasil = await jalankanAntreanBeranggaran([1, 2, 3, 4], async (k) => { urutan.push(k); j.maju(10); return k !== 3; }, { anggaranMs: 1_000, kini: j.kini });
    expect(urutan).toEqual([1, 2, 3, 4]);
    expect(hasil).toEqual({ berhasil: 3, gagal: 1, sisa: 0 });
  });

  it('berhenti MEMULAI kandidat baru saat anggaran habis; sisanya dilaporkan, bukan hilang', async () => {
    const j = jam();
    const urutan: number[] = [];
    const hasil = await jalankanAntreanBeranggaran([1, 2, 3, 4, 5], async (k) => { urutan.push(k); j.maju(40); return true; }, { anggaranMs: 100, kini: j.kini });
    // 0 → 40 → 80 → 120: kandidat ke-3 masih dimulai di 80 (< 100), ke-4 tidak.
    expect(urutan).toEqual([1, 2, 3]);
    expect(hasil).toEqual({ berhasil: 3, gagal: 0, sisa: 2 });
  });

  it('kandidat gagal tetap memakan anggaran dan tidak menghentikan yang berikutnya', async () => {
    const j = jam();
    const hasil = await jalankanAntreanBeranggaran(['a', 'b', 'c'], async (k) => { j.maju(30); return k === 'c'; }, { anggaranMs: 1_000, kini: j.kini });
    expect(hasil).toEqual({ berhasil: 1, gagal: 2, sisa: 0 });
  });

  it('antrean kosong ⇒ nol semua', async () => {
    expect(await jalankanAntreanBeranggaran([], async () => true)).toEqual({ berhasil: 0, gagal: 0, sisa: 0 });
  });

  it('anggaran menyisakan ruang di bawah maxDuration function', () => {
    expect(PDT_REPARSE_ANGGARAN_MS).toBeLessThanOrEqual((PDT_REPARSE_MAX_DURASI_DETIK - 60) * 1000);
  });
});
