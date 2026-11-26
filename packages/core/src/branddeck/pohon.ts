/**
 * M22 — pohon target per channel (PRD §2.5 B2, rumus 6–8 dan 15).
 *
 * Target selalu dari Strategi yang dipaku (K15); mesin tidak menghitung target
 * sendiri. Bila Strategi belum punya target GMV untuk bulan itu, mesin mengisi
 * target USULAN = GMV baseline × (1 + `pertumbuhan_target_usulan`)^n (OA-6) dan
 * QC-15 menahan penerbitan.
 *
 * Channel `tiktok` memakai GMV gabungan (TikTok Shop + Tokopedia) sebagai basis
 * dasar, porsi iklan, dan pendorong — sama dengan basis targetnya (K16).
 */
import {
  channelDariStrategi,
  gmvChannel,
  hariSumber,
  hariToko,
  periodeBulan,
  sumberKonfig,
  sumberRumus,
  sumberStrategi,
  visStrategi,
  type Konteks,
  type KonteksChannel,
} from './konteks';
import { terisi, turunan, usulan, visGabung } from './nilai';
import {
  bagi,
  biayaBilaEfisiensiTetap,
  biayaDitahan,
  efisiensiTersirat,
  geserBulan,
  hariDalamBulan,
  pendorongPerlu,
  proyeksi,
  rataHarian,
  tumbuh,
} from './rumus';
import type { Nilai, Sumber } from './types';

export interface BarisPohon {
  bulan: string;
  dasar: Nilai;
  target: Nilai;
  pengunjungPerlu: Nilai;
  pesananPerlu: Nilai;
  efisiensiTersirat: Nilai;
  biayaBilaEfisiensiTetap: Nilai;
}

export interface Pohon {
  baris: BarisPohon[];
  porsiIklan: Nilai;
  biayaDitahan: Nilai;
  roasBerjalan: Nilai;
  /** Angka mentah untuk QC-1 dan narasi. */
  mentah: {
    target: (number | null)[];
    targetUsulan: boolean[];
    pengunjungPerlu: (number | null)[];
    gmvBaseline: number | null;
    pengunjungBaseline: number | null;
  };
}

/** Bulan siklus ke-n (1..3). */
export function bulanSiklus(ctx: Konteks, n: number): string {
  return geserBulan(ctx.input.periode.mulai.slice(0, 7), n - 1);
}

/** Σ `strategi_target.nilai_stretch` metrik itu untuk channel deck dan bulan siklus. */
export function targetStrategi(ctx: Konteks, kc: KonteksChannel, metrik: string, n: number): number | null {
  let total: number | null = null;
  for (const t of ctx.input.strategi.target) {
    if (t.metrik !== metrik || t.monthIndex !== n || channelDariStrategi(t.channel) !== kc.channel) continue;
    total = (total ?? 0) + t.nilaiStretch;
  }
  return total;
}

export function bangunPohon(ctx: Konteks, kc: KonteksChannel): Pohon {
  const k = ctx.konfig;
  const base = kc.baseline;
  const jalan = kc.berjalan;
  const sBase: Sumber[] = base ? [base.sumber] : [];
  const sJalan: Sumber[] = jalan ? [jalan.sumber] : [];
  const gmvBase = gmvChannel(kc.channel, base);
  const pengBase = base?.pengunjung ?? null;
  const pesBase = base?.pesanan ?? null;

  // Rumus 8 — porsi iklan dashboard bulan baseline.
  const penjBase = base?.iklan?.penjualan ?? null;
  const porsi = bagi(penjBase, gmvBase);
  const porsiIklan = turunan(porsi, 'persen', { pembilang: penjBase, penyebut: gmvBase }, [...sBase, sumberRumus(8)],
    { apa: 'penjualan iklan dan GMV bulan dasar', dariMana: 'unggah laporan iklan dan toko bulan dasar' },
    { periode: base ? periodeBulan(kc, base) : null });

  // Rumus 8 — biaya ditahan.
  let biaya: number | null;
  let komBiaya: Record<string, number | null>;
  let sBiaya: Sumber[];
  if (jalan && jalan.iklan?.biaya != null) {
    const hari = hariSumber(jalan, kc.pdt?.tanggalPotong.iklan ?? null);
    biaya = biayaDitahan(jalan.iklan.biaya, hari);
    komBiaya = { pembilang: jalan.iklan.biaya, penyebut: hari, pengali: 30 };
    sBiaya = sJalan;
  } else {
    const hari = base ? hariDalamBulan(base.bulan) : null;
    biaya = biayaDitahan(base?.iklan?.biaya ?? null, hari);
    komBiaya = { pembilang: base?.iklan?.biaya ?? null, penyebut: hari, pengali: 30 };
    sBiaya = sBase;
  }
  const visF1 = visStrategi('F-1');
  const nBiayaDitahan = turunan(biaya, 'rupiah', komBiaya, [...sBiaya, sumberRumus(8)],
    { apa: 'biaya iklan berjalan', dariMana: 'unggah laporan iklan' }, { vis: visF1 });

  // ROAS berjalan (fallback baseline).
  const bRoas = jalan?.iklan ?? base?.iklan ?? null;
  const roas = bagi(bRoas?.penjualan ?? null, bRoas?.biaya ?? null);
  const roasBerjalan = turunan(roas, 'rasio', { pembilang: bRoas?.penjualan ?? null, penyebut: bRoas?.biaya ?? null },
    jalan?.iklan ? sJalan : sBase, { apa: 'biaya dan penjualan iklan', dariMana: 'unggah laporan iklan' },
    { periode: jalan ? periodeBulan(kc, jalan) : base ? periodeBulan(kc, base) : null });

  // Rumus 6 — basis dasar.
  let basis: number | null;
  let komBasis: Record<string, number | null>;
  if (jalan) {
    const hari = hariToko(jalan);
    const g = gmvChannel(kc.channel, jalan);
    basis = proyeksi(rataHarian(g, hari), hariDalamBulan(jalan.bulan));
    komBasis = { gmvBerjalan: g, hariData: hari, hariBulan: hariDalamBulan(jalan.bulan) };
  } else {
    basis = gmvBase;
    komBasis = { gmvBaseline: gmvBase };
  }

  const baris: BarisPohon[] = [];
  const mentah: Pohon['mentah'] = { target: [], targetUsulan: [], pengunjungPerlu: [], gmvBaseline: gmvBase, pengunjungBaseline: pengBase };
  for (let n = 1; n <= 3; n++) {
    const bulan = bulanSiklus(ctx, n);
    const dasarV = tumbuh(basis, k.pertumbuhan_dasar, n);
    const nDasar = turunan(dasarV, 'rupiah', { basis, pertumbuhan: k.pertumbuhan_dasar, n, ...komBasis },
      [...(jalan ? sJalan : sBase), sumberRumus(6), sumberKonfig(ctx, 'pertumbuhan_dasar')],
      { apa: 'GMV dasar', dariMana: 'unggah data toko' });

    const tStrat = targetStrategi(ctx, kc, 'gmv', n);
    let nTarget: Nilai;
    let tVal: number | null;
    let visTarget = visStrategi('D-2');
    if (tStrat !== null) {
      tVal = tStrat;
      nTarget = terisi(tStrat, 'rupiah', [sumberStrategi(ctx, 'D-2')], { apa: 'target GMV', dariMana: 'Strategi D-2' }, { vis: visTarget });
    } else {
      tVal = tumbuh(gmvBase, k.pertumbuhan_target_usulan, n);
      visTarget = 'klien';
      nTarget = usulan(tVal, 'rupiah', [...sBase, sumberKonfig(ctx, 'pertumbuhan_target_usulan')],
        { apa: 'target GMV', dariMana: 'isi target GMV di Strategi D-2' }, {},
        tVal === null || gmvBase === null ? undefined : { basis: gmvBase, pertumbuhan: k.pertumbuhan_target_usulan, n });
    }
    mentah.target.push(tVal);
    mentah.targetUsulan.push(tStrat === null);

    const pengPerlu = pendorongPerlu(tVal, gmvBase, pengBase);
    mentah.pengunjungPerlu.push(pengPerlu);
    const sPend = [...sBase, sumberRumus(7)];
    const nPeng = turunan(pengPerlu, 'hitungan', { target: tVal, gmvBaseline: gmvBase, pendorongBaseline: pengBase }, sPend,
      { apa: 'pengunjung bulan dasar', dariMana: 'unggah data toko' }, { vis: visTarget });
    const pesPerlu = pendorongPerlu(tVal, gmvBase, pesBase);
    const nPes = turunan(pesPerlu, 'hitungan', { target: tVal, gmvBaseline: gmvBase, pendorongBaseline: pesBase }, sPend,
      { apa: 'pesanan bulan dasar', dariMana: 'unggah data toko' }, { vis: visTarget });

    const ef = efisiensiTersirat(tVal, porsi, biaya);
    const nEf = turunan(ef, 'rasio', { target: tVal, porsiIklan: porsi, biayaDitahan: biaya }, [...sBase, ...sBiaya, sumberRumus(8)],
      { apa: 'porsi iklan dan biaya iklan', dariMana: 'unggah laporan iklan' }, { vis: visGabung(visTarget, visF1) });

    const bt = biayaBilaEfisiensiTetap(tVal, porsi, roas);
    const nBt = turunan(bt, 'rupiah', { target: tVal, porsiIklan: porsi, roas }, [...sBase, sumberRumus(15)],
      { apa: 'ROAS berjalan', dariMana: 'unggah laporan iklan' }, { vis: visGabung(visTarget, visF1) });

    baris.push({ bulan, dasar: nDasar, target: nTarget, pengunjungPerlu: nPeng, pesananPerlu: nPes, efisiensiTersirat: nEf, biayaBilaEfisiensiTetap: nBt });
  }

  return { baris, porsiIklan, biayaDitahan: nBiayaDitahan, roasBerjalan, mentah };
}
