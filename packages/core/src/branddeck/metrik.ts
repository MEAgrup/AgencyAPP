/**
 * M22 — pembentuk Nilai metrik per bulan (dipakai A2, A6, B1, B2, B5, B6).
 *
 * QC-2 ditegakkan di sini secara struktural: perbandingan dua total ditandai
 * `basisTotal: 1`. Bila salah satu sisi bulan parsial, kedua sisi WAJIB sudah
 * per hari (`hariBaru`/`hariLama` ikut tersimpan); `perubahanTotal` menolak
 * bulan parsial dan `perubahanHarian` selalu membagi dengan hari data.
 */
import { gmvChannel, hariSumber, hariToko, periodeBulan, sumberRumus, type KonteksChannel } from './konteks';
import { terisi, turunan, type PerluData } from './nilai';
import { bagi, perubahan, rataHarian } from './rumus';
import type { InputBulan, Nilai, Satuan, Vis } from './types';

export type Ambil = (b: InputBulan) => number | null;

export type SumberHari = 'toko' | 'iklan' | 'affiliate';

export function hariUntuk(kc: KonteksChannel, b: InputBulan, s: SumberHari): number {
  if (s === 'toko') return hariToko(b);
  const potong = s === 'iklan' ? kc.potong.iklan : kc.potong.affiliate;
  return hariSumber(b, potong);
}

export const ambilGmv = (kc: KonteksChannel): Ambil => (b) => gmvChannel(kc.channel, b);
export const ambil = {
  gmvToko: ((b) => b.gmv) as Ambil,
  pengunjung: ((b) => b.pengunjung) as Ambil,
  pesanan: ((b) => b.pesanan) as Ambil,
  gmvAffiliate: ((b) => b.gmvAffiliate) as Ambil,
  biayaIklan: ((b) => b.iklan?.biaya ?? null) as Ambil,
  penjualanIklan: ((b) => b.iklan?.penjualan ?? null) as Ambil,
};

/** Angka bulan apa adanya. */
export function nilaiBulan(kc: KonteksChannel, b: InputBulan | null, f: Ambil, satuan: Satuan, pd: PerluData, vis: Vis = 'klien'): Nilai {
  if (b === null) return terisi(null, satuan, [], pd, { vis });
  return terisi(f(b), satuan, [b.sumber], pd, { periode: periodeBulan(kc, b), vis });
}

/** Rumus 2. */
export function nilaiPerHari(kc: KonteksChannel, b: InputBulan | null, f: Ambil, s: SumberHari, satuan: Satuan, pd: PerluData, vis: Vis = 'klien'): Nilai {
  if (b === null) return terisi(null, satuan, [], pd, { vis });
  const hari = hariUntuk(kc, b, s);
  return turunan(rataHarian(f(b), hari), satuan, { pembilang: f(b), penyebut: hari }, [b.sumber, sumberRumus(2)], pd,
    { periode: periodeBulan(kc, b), vis });
}

/** Rasio dua angka bulan yang sama (konversi, ROAS, CPC, nilai per pesanan, …). */
export function nilaiRasio(kc: KonteksChannel, b: InputBulan | null, atas: Ambil, bawah: Ambil, satuan: Satuan, no: number, pd: PerluData, vis: Vis = 'klien'): Nilai {
  if (b === null) return terisi(null, satuan, [], pd, { vis });
  const p = atas(b);
  const q = bawah(b);
  return turunan(bagi(p, q), satuan, { pembilang: p, penyebut: q }, [b.sumber, sumberRumus(no)], pd, { periode: periodeBulan(kc, b), vis });
}

/** Rumus 1+2: perubahan rata-rata harian (aman untuk bulan parsial). */
export function perubahanHarian(kc: KonteksChannel, baru: InputBulan | null, lama: InputBulan | null, f: Ambil, s: SumberHari, pd: PerluData, vis: Vis = 'klien'): Nilai {
  if (baru === null || lama === null) return terisi(null, 'persen', [], pd, { vis });
  const hb = hariUntuk(kc, baru, s);
  const hl = hariUntuk(kc, lama, s);
  const rb = rataHarian(f(baru), hb);
  const rl = rataHarian(f(lama), hl);
  const pb = periodeBulan(kc, baru);
  const pl = periodeBulan(kc, lama);
  return turunan(perubahan(rb, rl), 'persen',
    { baru: rb, lama: rl, hariBaru: hb, hariLama: hl, basisTotal: 1, parsialBaru: pb.parsial ? 1 : 0, parsialLama: pl.parsial ? 1 : 0 },
    [baru.sumber, lama.sumber, sumberRumus(1), sumberRumus(2)], pd, { periode: { mulai: pl.mulai, selesai: pb.selesai, parsial: pb.parsial || pl.parsial }, vis });
}

/** Rumus 1 atas dua total bulan PENUH. Bulan parsial → galat pemrograman (QC-2). */
export function perubahanTotal(kc: KonteksChannel, baru: InputBulan | null, lama: InputBulan | null, f: Ambil, pd: PerluData, vis: Vis = 'klien'): Nilai {
  if (baru === null || lama === null) return terisi(null, 'persen', [], pd, { vis });
  const pb = periodeBulan(kc, baru);
  const pl = periodeBulan(kc, lama);
  if (pb.parsial || pl.parsial) throw new Error('perubahanTotal dipanggil dengan bulan parsial (QC-2)');
  return turunan(perubahan(f(baru), f(lama)), 'persen', { baru: f(baru), lama: f(lama), basisTotal: 1, parsialBaru: 0, parsialLama: 0 },
    [baru.sumber, lama.sumber, sumberRumus(1)], pd, { periode: { mulai: pl.mulai, selesai: pb.selesai, parsial: false }, vis });
}

/** Rumus 1 atas dua RASIO (ROAS, nilai per pesanan, CPC): rasio tidak bergantung jumlah hari. */
export function perubahanRasio(baru: Nilai, lama: Nilai, pd: PerluData, vis: Vis = 'klien'): Nilai {
  const b = typeof baru.nilai === 'number' ? baru.nilai : null;
  const l = typeof lama.nilai === 'number' ? lama.nilai : null;
  const periode = baru.periode && lama.periode ? { mulai: lama.periode.mulai, selesai: baru.periode.selesai, parsial: baru.periode.parsial || lama.periode.parsial } : null;
  return turunan(perubahan(b, l), 'persen', { baru: b, lama: l }, [...baru.sumber, ...lama.sumber, sumberRumus(1)], pd, { periode, vis });
}

/** Rumus 1, selisih dua persen dalam poin (`satuan: 'rasio'`). */
export function selisihPoin(baru: Nilai, lama: Nilai, pd: PerluData, vis: Vis = 'klien'): Nilai {
  const b = typeof baru.nilai === 'number' ? baru.nilai : null;
  const l = typeof lama.nilai === 'number' ? lama.nilai : null;
  const periode = baru.periode && lama.periode ? { mulai: lama.periode.mulai, selesai: baru.periode.selesai, parsial: baru.periode.parsial || lama.periode.parsial } : null;
  return turunan(b === null || l === null ? null : b - l, 'rasio', { baruPersen: b, lamaPersen: l }, [...baru.sumber, ...lama.sumber, sumberRumus(1)], pd, { periode, vis });
}

/**
 * CVR toko = angka Laporan PDT `kpi.cvr` (pembeli ÷ pengunjung) apa adanya — bukan
 * hitung ulang, bukan kolom platform `cr`. Label tampil wajib "CVR toko (pembeli /
 * pengunjung)", bukan "konversi" (keputusan 2026-11-26 `m22-cvr-ikuti-laporan-pdt`).
 * Sumber `ref` menunjuk field Laporan PDT (`#kpi.cvr`) supaya QC-9 mengenalinya.
 */
export function cvrToko(kc: KonteksChannel, b: InputBulan | null): Nilai {
  const pd = { apa: 'CVR toko (pembeli / pengunjung)', dariMana: 'unggah data toko dengan kolom pembeli' };
  if (b === null) return terisi(null, 'persen', [], pd);
  return terisi(b.cvr, 'persen', [{ jenis: b.sumber.jenis, ref: `${b.sumber.ref}#kpi.cvr` }], pd, { periode: periodeBulan(kc, b) });
}

/** ROAS/ROI dashboard iklan. */
export function roas(kc: KonteksChannel, b: InputBulan | null): Nilai {
  return nilaiRasio(kc, b, ambil.penjualanIklan, ambil.biayaIklan, 'rasio', 9,
    { apa: 'biaya dan penjualan iklan', dariMana: 'unggah laporan iklan' });
}
