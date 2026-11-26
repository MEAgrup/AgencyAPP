/**
 * M22 — pohon target per channel (PRD §2.5 B2, rumus 6–8 dan 15).
 *
 * Target selalu dari Strategi yang dipaku (K15); mesin tidak menghitung target
 * sendiri. Bila Strategi belum punya target GMV untuk bulan itu, mesin mengisi
 * target USULAN = GMV baseline × (1 + `pertumbuhan_target_usulan`)^n (OA-6) dan
 * QC-15 menahan penerbitan.
 *
 * Channel `tiktok` (keputusan 2026-11-26 `m22-pohon-tiktok-per-kanal`):
 * - dasar, target gabungan, porsi iklan, dan efisiensi tersirat di tingkat
 *   GMV gabungan TikTok Shop + Tokopedia (K16);
 * - target per kanal dari Strategi bila setiap kanal punya target, selain itu
 *   target gabungan × porsi GMV kanal bulan dasar (`turunan`);
 * - pengunjung dan pesanan yang dibutuhkan dihitung PER KANAL dari rasio kanal
 *   itu sendiri. GMV gabungan tidak pernah dibagi pengunjung satu kanal.
 *
 * Efisiensi tersirat (keputusan 2026-11-26 `m22-efisiensi-tersirat-lepas-f1`):
 * pembaginya biaya iklan REALISASI (fakta iklan PDT), tidak pernah anggaran
 * F-1; visibilitasnya mengikuti target (D-2) saja.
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
import { perlu, terisi, turunan, usulan } from './nilai';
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
import type { ChannelStrategi, InputBulan, Nilai, Sumber, Vis } from './types';

/** Kanal di dalam channel deck. Shopee = satu kanal; TikTok = TikTok Shop + Tokopedia. */
export type Kanal = 'shopee' | 'tiktok_shop' | 'tokopedia';
export const LABEL_KANAL: Readonly<Record<Kanal, string>> = { shopee: 'Shopee', tiktok_shop: 'TikTok Shop', tokopedia: 'Tokopedia' };
const KANAL_STRATEGI: Readonly<Record<Kanal, ChannelStrategi>> = { shopee: 'Shopee', tiktok_shop: 'TikTok Shop', tokopedia: 'Tokopedia' };

interface AngkaKanal { gmv: number | null; pengunjung: number | null; pesanan: number | null }

export function angkaKanal(k: Kanal, b: InputBulan | null): AngkaKanal {
  if (b === null) return { gmv: null, pengunjung: null, pesanan: null };
  if (k === 'tokopedia') return { gmv: b.gmvTokopedia, pengunjung: b.pengunjungTokopedia, pesanan: b.pesananTokopedia };
  return { gmv: b.gmv, pengunjung: b.pengunjung, pesanan: b.pesanan };
}

/** Kanal yang dipakai pohon: Shopee; TikTok Shop selalu; Tokopedia bila GMV bulan dasarnya ada. */
export function kanalChannel(kc: KonteksChannel): Kanal[] {
  if (kc.channel === 'shopee') return ['shopee'];
  return kc.baseline && kc.baseline.gmvTokopedia !== null ? ['tiktok_shop', 'tokopedia'] : ['tiktok_shop'];
}

export interface PendorongKanal { target: Nilai; pengunjungPerlu: Nilai; pesananPerlu: Nilai }

export interface BarisPohon {
  bulan: string;
  dasar: Nilai;
  /** Target GMV channel (gabungan untuk TikTok). */
  target: Nilai;
  efisiensiTersirat: Nilai;
  biayaBilaEfisiensiTetap: Nilai;
  /** Pendorong per kanal; Shopee = satu kanal `shopee`. */
  kanal: Partial<Record<Kanal, PendorongKanal>>;
}

export interface Pohon {
  baris: BarisPohon[];
  kanal: Kanal[];
  /** Porsi GMV kanal bulan dasar (hanya bila > 1 kanal). */
  porsiKanal: Partial<Record<Kanal, Nilai>>;
  /** `strategi` bila target per kanal dari Strategi, `porsi` bila dibagi porsi GMV bulan dasar. */
  pembagianTarget: 'strategi' | 'porsi' | null;
  porsiIklan: Nilai;
  biayaDitahan: Nilai;
  roasBerjalan: Nilai;
  mentah: { target: (number | null)[]; targetUsulan: boolean[]; gmvBaseline: number | null };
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

/** Target Strategi satu kanal (label Strategi persis). */
export function targetKanalStrategi(ctx: Konteks, k: Kanal, metrik: string, n: number): number | null {
  const t = ctx.input.strategi.target.find((x) => x.metrik === metrik && x.monthIndex === n && x.channel === KANAL_STRATEGI[k]);
  return t ? t.nilaiStretch : null;
}

function petunjukKanal(k: Kanal): string {
  return k === 'tokopedia' ? 'unggah Analitik Toko Tokopedia di batch TikTok' : k === 'tiktok_shop' ? 'unggah Analitik Toko TikTok Shop' : 'unggah data toko Shopee';
}

export function bangunPohon(ctx: Konteks, kc: KonteksChannel): Pohon {
  const k = ctx.konfig;
  const base = kc.baseline;
  const jalan = kc.berjalan;
  const sBase: Sumber[] = base ? [base.sumber] : [];
  const sJalan: Sumber[] = jalan ? [jalan.sumber] : [];
  const gmvBase = gmvChannel(kc.channel, base);
  const kanal = kanalChannel(kc);

  // Rumus 8 — porsi iklan dashboard bulan baseline (tingkat channel/gabungan).
  const penjBase = base?.iklan?.penjualan ?? null;
  const porsi = bagi(penjBase, gmvBase);
  const porsiIklan = turunan(porsi, 'persen', { pembilang: penjBase, penyebut: gmvBase }, [...sBase, sumberRumus(8)],
    { apa: 'penjualan iklan dan GMV bulan dasar', dariMana: 'unggah laporan iklan dan toko bulan dasar' },
    { periode: base ? periodeBulan(kc, base) : null });

  // Rumus 8 — biaya ditahan dari biaya iklan REALISASI (bukan anggaran F-1).
  let biaya: number | null;
  let komBiaya: Record<string, number | null>;
  let sBiaya: Sumber[];
  if (jalan && jalan.iklan?.biaya != null) {
    const hari = hariSumber(jalan, kc.potong.iklan);
    biaya = biayaDitahan(jalan.iklan.biaya, hari);
    komBiaya = { pembilang: jalan.iklan.biaya, penyebut: hari, pengali: 30 };
    sBiaya = sJalan;
  } else {
    const hari = base ? hariDalamBulan(base.bulan) : null;
    biaya = biayaDitahan(base?.iklan?.biaya ?? null, hari);
    komBiaya = { pembilang: base?.iklan?.biaya ?? null, penyebut: hari, pengali: 30 };
    sBiaya = sBase;
  }
  const nBiayaDitahan = turunan(biaya, 'rupiah', komBiaya, [...sBiaya, sumberRumus(8)],
    { apa: 'biaya iklan berjalan', dariMana: 'unggah laporan iklan' });

  // ROAS berjalan (fallback baseline).
  const bRoas = jalan?.iklan ?? base?.iklan ?? null;
  const roas = bagi(bRoas?.penjualan ?? null, bRoas?.biaya ?? null);
  const roasBerjalan = turunan(roas, 'rasio', { pembilang: bRoas?.penjualan ?? null, penyebut: bRoas?.biaya ?? null },
    jalan?.iklan ? sJalan : sBase, { apa: 'biaya dan penjualan iklan', dariMana: 'unggah laporan iklan' },
    { periode: jalan ? periodeBulan(kc, jalan) : base ? periodeBulan(kc, base) : null });

  // Rumus 6 — basis dasar (gabungan).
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

  // Porsi GMV kanal bulan dasar (pembagi target bila Strategi tidak per kanal).
  const angkaBase = new Map(kanal.map((x) => [x, angkaKanal(x, base)] as const));
  const porsiKanal: Pohon['porsiKanal'] = {};
  if (kanal.length > 1) {
    for (const x of kanal) {
      const g = angkaBase.get(x)?.gmv ?? null;
      porsiKanal[x] = turunan(bagi(g, gmvBase), 'persen', { pembilang: g, penyebut: gmvBase }, [...sBase, sumberRumus(10)],
        { apa: `GMV ${LABEL_KANAL[x]} bulan dasar`, dariMana: petunjukKanal(x) }, { periode: base ? periodeBulan(kc, base) : null });
    }
  }

  const baris: BarisPohon[] = [];
  const mentah: Pohon['mentah'] = { target: [], targetUsulan: [], gmvBaseline: gmvBase };
  let pembagian: Pohon['pembagianTarget'] = kanal.length > 1 ? 'strategi' : null;
  for (let n = 1; n <= 3; n++) {
    const bulan = bulanSiklus(ctx, n);
    const dasarV = tumbuh(basis, k.pertumbuhan_dasar, n);
    const nDasar = turunan(dasarV, 'rupiah', { basis, pertumbuhan: k.pertumbuhan_dasar, n, ...komBasis },
      [...(jalan ? sJalan : sBase), sumberRumus(6), sumberKonfig(ctx, 'pertumbuhan_dasar')],
      { apa: 'GMV dasar', dariMana: 'unggah data toko' });

    // Target gabungan.
    const tStrat = targetStrategi(ctx, kc, 'gmv', n);
    let nTarget: Nilai;
    let tVal: number | null;
    let visTarget: Vis = visStrategi('D-2');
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

    // Target dan pendorong per kanal.
    const perKanalStrategi = kanal.length > 1 && tStrat !== null && kanal.every((x) => targetKanalStrategi(ctx, x, 'gmv', n) !== null);
    if (kanal.length > 1 && !perKanalStrategi) pembagian = 'porsi';
    const pendorong: BarisPohon['kanal'] = {};
    for (const x of kanal) {
      const a = angkaBase.get(x) as AngkaKanal;
      let nTk: Nilai;
      let tk: number | null;
      if (kanal.length === 1) {
        nTk = nTarget;
        tk = tVal;
      } else if (perKanalStrategi) {
        tk = targetKanalStrategi(ctx, x, 'gmv', n);
        nTk = terisi(tk, 'rupiah', [sumberStrategi(ctx, 'D-2')], { apa: `target ${LABEL_KANAL[x]}`, dariMana: 'Strategi D-2' }, { vis: visTarget });
      } else {
        const p = bagi(a.gmv, gmvBase);
        tk = tVal === null || p === null ? null : tVal * p;
        nTk = turunan(tk, 'rupiah', { targetGabungan: tVal, porsiKanal: p }, [...sBase, sumberRumus(10)],
          { apa: `GMV ${LABEL_KANAL[x]} bulan dasar`, dariMana: petunjukKanal(x) }, { vis: visTarget });
      }
      const sK = [...sBase, sumberRumus(7)];
      const pdP = { apa: `pengunjung ${LABEL_KANAL[x]} bulan dasar`, dariMana: petunjukKanal(x) };
      const pdQ = { apa: `pesanan ${LABEL_KANAL[x]} bulan dasar`, dariMana: petunjukKanal(x) };
      pendorong[x] = {
        target: nTk,
        pengunjungPerlu: a.pengunjung === null
          ? perlu('hitungan', pdP, sBase, { vis: visTarget })
          : turunan(pendorongPerlu(tk, a.gmv, a.pengunjung), 'hitungan', { target: tk, gmvBaseline: a.gmv, pendorongBaseline: a.pengunjung }, sK, pdP, { vis: visTarget }),
        pesananPerlu: a.pesanan === null
          ? perlu('hitungan', pdQ, sBase, { vis: visTarget })
          : turunan(pendorongPerlu(tk, a.gmv, a.pesanan), 'hitungan', { target: tk, gmvBaseline: a.gmv, pendorongBaseline: a.pesanan }, sK, pdQ, { vis: visTarget }),
      };
    }

    const ef = efisiensiTersirat(tVal, porsi, biaya);
    const nEf = turunan(ef, 'rasio', { target: tVal, porsiIklan: porsi, biayaDitahan: biaya }, [...sBase, ...sBiaya, sumberRumus(8)],
      { apa: 'porsi iklan dan biaya iklan', dariMana: 'unggah laporan iklan' }, { vis: visTarget });
    const bt = biayaBilaEfisiensiTetap(tVal, porsi, roas);
    const nBt = turunan(bt, 'rupiah', { target: tVal, porsiIklan: porsi, roas }, [...sBase, sumberRumus(15)],
      { apa: 'ROAS berjalan', dariMana: 'unggah laporan iklan' }, { vis: visTarget });

    baris.push({ bulan, dasar: nDasar, target: nTarget, efisiensiTersirat: nEf, biayaBilaEfisiensiTetap: nBt, kanal: pendorong });
  }

  return { baris, kanal, porsiKanal, pembagianTarget: pembagian, porsiIklan, biayaDitahan: nBiayaDitahan, roasBerjalan, mentah };
}

/** Salinan Nilai dengan vis lain (mis. baris anggaran B5/C1 yang ikut F-1). */
export function denganVis(n: Nilai, vis: Vis): Nilai {
  return { ...n, sumber: n.sumber.map((s) => ({ ...s })), vis, ...(n.komponen ? { komponen: { ...n.komponen } } : {}) };
}
