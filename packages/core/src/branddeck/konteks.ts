/**
 * M22 — konteks perakitan: input yang sudah diindeks per channel/bulan plus
 * pembantu sumber, periode, dan vis. Dibangun sekali oleh `rakitBrandDeck`
 * lalu dibaca builder slide. Murni.
 */
import { akhirBulan, awalBulan, bulanDari, bulanDeck, geserBulan, hariDalamBulan, hariKe } from './rumus';
import type {
  BrandDeckInput,
  Channel,
  ChannelStrategi,
  InputBulan,
  InputChannel,
  InputIsian,
  InputStrategiChannel,
  KonfigDeck,
  KunciIsian,
  PeriodeNilai,
  Sumber,
  TanggalPotongChannel,
  Vis,
} from './types';

export const STRATEGI_LABEL: Readonly<Record<Channel, readonly ChannelStrategi[]>> = {
  shopee: ['Shopee'],
  tiktok: ['TikTok Shop', 'Tokopedia'],
};

export function channelDariStrategi(c: ChannelStrategi | null): Channel | null {
  if (c === 'Shopee') return 'shopee';
  if (c === 'TikTok Shop' || c === 'Tokopedia') return 'tiktok';
  return null;
}

export interface KonteksChannel {
  channel: Channel;
  mode: 'lengkap' | 'brand_baru';
  pdt: InputChannel | null;
  /** Bulan penuh, urut lama → baru (baseline terakhir). `null` bila tidak dimuat. */
  tiga: (InputBulan | null)[];
  baseline: InputBulan | null;
  berjalan: InputBulan | null;
  strategi: InputStrategiChannel[];
  /** Tanggal potong per sumber (salinan input; null semua bila tanpa data). */
  potong: TanggalPotongChannel;
  /** Penyeragaman tanggal potong bulan berjalan (keputusan 2026-11-26 `m22-tanggal-potong-seragam`). */
  seragam: Seragam;
}

export interface Seragam {
  /** Tanggal terakhir yang dicakup SEMUA sumber bulan berjalan. */
  efektif: string | null;
  /** Sumber agregat yang tanggalnya melewati `efektif` dan karenanya tidak dipakai bulan berjalan. */
  dikecualikan: ('iklan' | 'affiliate')[];
  /** Fakta toko (harian, bisa dipotong) masih melewati `efektif` — pemuat lupa memotong (QC-2). */
  tokoBelumDipotong: boolean;
}

/**
 * Tanggal potong bersama satu channel untuk bulan berjalan = tanggal terakhir
 * yang dicakup semua sumber (minimum). Fakta toko harian wajib sudah dipotong
 * pemuat ke tanggal itu; sumber agregat yang lebih panjang dikecualikan.
 */
export function seragamkanPotong(p: TanggalPotongChannel, bulanBerjalan: string): Seragam {
  const dalam = (t: string | null): t is string => t !== null && bulanDari(t) === bulanBerjalan;
  const tgl = [p.toko, p.iklan, p.affiliate].filter(dalam).sort();
  const efektif = tgl[0] ?? null;
  if (efektif === null) return { efektif: null, dikecualikan: [], tokoBelumDipotong: false };
  const dikecualikan: Seragam['dikecualikan'] = [];
  if (dalam(p.iklan) && p.iklan > efektif) dikecualikan.push('iklan');
  if (dalam(p.affiliate) && p.affiliate > efektif) dikecualikan.push('affiliate');
  return { efektif, dikecualikan, tokoBelumDipotong: dalam(p.toko) && p.toko > efektif };
}

export interface Konteks {
  input: BrandDeckInput;
  konfig: KonfigDeck;
  bulan: { baseline: string; tigaBulan: string[]; berjalan: string | null };
  channels: KonteksChannel[];
}

export function bangunKonteks(input: BrandDeckInput): Konteks {
  const s = input.strategi;
  const awal = input.channel.map((ch) => {
    const strat = s.channel.filter((c) => STRATEGI_LABEL[ch].includes(c.channel));
    const pdt = input.pdt[ch] ?? null;
    // K18 / OA-7: brand baru bila semua channel Strategi-nya `Belum Aktif`, atau
    // tidak ada batch verified dalam 120 hari, atau tidak ada data PDT sama sekali.
    const semuaBelum = strat.length > 0 && strat.every((c) => c.status === 'Belum Aktif');
    const tanpaData = pdt === null || !pdt.adaBatchVerified120 || pdt.tanggalPotong.toko === null;
    return { ch, strat, pdt, mode: (semuaBelum || tanpaData ? 'brand_baru' : 'lengkap') as KonteksChannel['mode'] };
  });

  // §2.3 — bulan deck dari tanggal potong toko PALING LAMA di antara channel lengkap.
  const potong = awal
    .filter((a) => a.mode === 'lengkap')
    .map((a) => a.pdt?.tanggalPotong.toko)
    .filter((t): t is string => typeof t === 'string')
    .sort();
  const bulan = potong.length > 0
    ? bulanDeck(potong[0])
    : (() => {
        const baseline = geserBulan(bulanDari(input.periode.mulai), -1);
        return { baseline, tigaBulan: [geserBulan(baseline, -2), geserBulan(baseline, -1), baseline], berjalan: null };
      })();

  const channels: KonteksChannel[] = awal.map((a) => {
    const idx = new Map((a.pdt?.bulan ?? []).map((b) => [b.bulan, b] as const));
    const tiga = bulan.tigaBulan.map((b) => idx.get(b) ?? null);
    const potong: TanggalPotongChannel = a.pdt ? { ...a.pdt.tanggalPotong } : { toko: null, iklan: null, affiliate: null };
    let berjalan = bulan.berjalan === null ? null : idx.get(bulan.berjalan) ?? null;
    const seragam = berjalan ? seragamkanPotong(potong, berjalan.bulan) : { efektif: null, dikecualikan: [], tokoBelumDipotong: false };
    if (berjalan && seragam.dikecualikan.length > 0) {
      // Sumber agregat bulanan (iklan, affiliate) tidak bisa dipotong per tanggal di PDT
      // (`pdt_fact_ads`/`_creator_period` satu slot per bulan). Bila tanggalnya melewati
      // tanggal potong bersama, angkanya TIDAK dipakai untuk bulan berjalan — bukan diperkirakan.
      berjalan = {
        ...berjalan,
        ...(seragam.dikecualikan.includes('iklan') ? { iklan: null } : {}),
        ...(seragam.dikecualikan.includes('affiliate') ? { gmvAffiliate: null, creatorGmv: null } : {}),
      };
    }
    return {
      channel: a.ch,
      mode: a.mode,
      pdt: a.pdt,
      tiga,
      baseline: tiga[2],
      berjalan,
      strategi: a.strat,
      potong,
      seragam,
    };
  });

  return { input, konfig: input.konfig.nilai, bulan, channels };
}

/** Periode nilai satu bulan: penuh, atau 1 s.d. tanggal potong toko channel itu. */
export function periodeBulan(kc: KonteksChannel, b: InputBulan): PeriodeNilai {
  const potong = kc.pdt?.tanggalPotong.toko ?? null;
  if (potong !== null && bulanDari(potong) === b.bulan && hariKe(potong) < hariDalamBulan(b.bulan)) {
    return { mulai: awalBulan(b.bulan), selesai: potong, parsial: true };
  }
  return { mulai: awalBulan(b.bulan), selesai: akhirBulan(b.bulan), parsial: false };
}

/** Pembagi hari sumber iklan/affiliate (§2.3.3): hari sampai tanggal potong sumber itu. */
export function hariSumber(b: InputBulan, potong: string | null): number {
  if (potong !== null && bulanDari(potong) === b.bulan) return hariKe(potong);
  return hariDalamBulan(b.bulan);
}

/** Pembagi hari toko: `harian.hariTerisi`. */
export function hariToko(b: InputBulan): number {
  return b.hariData;
}

/** GMV channel: Shopee apa adanya; TikTok = TikTok Shop + Tokopedia (K16, "GMV gabungan"). */
export function gmvChannel(ch: Channel, b: InputBulan | null): number | null {
  if (b === null || b.gmv === null) return null;
  if (ch === 'shopee') return b.gmv;
  return b.gmv + (b.gmvTokopedia ?? 0);
}

export function sumberStrategi(ctx: Konteks, fieldId: string): Sumber {
  return { jenis: 'strategi', ref: `${ctx.input.strategi.id}:${fieldId}` };
}

export function visStrategi(fieldId: string): Vis {
  return `strategi:${fieldId}`;
}

/** Sumber nilai kalender deck (bulan siklus, nomor/tanggal minggu). */
export const SUMBER_KALENDER: Sumber = { jenis: 'rumus', ref: 'kalender-siklus' };

export function sumberRumus(no: number): Sumber {
  return { jenis: 'rumus', ref: `rumus-${no}` };
}

export function sumberKonfig(ctx: Konteks, kunci: string): Sumber {
  return { jenis: 'konfig', ref: `v${ctx.input.konfig.versi}:${kunci}` };
}

/** Isian terbaru per (kunci, channel). Channel null = isian lintas channel. */
export function isian(ctx: Konteks, kunci: KunciIsian, channel: Channel | null = null): InputIsian | null {
  let best: InputIsian | null = null;
  for (const i of ctx.input.isian) {
    if (i.kunci !== kunci || i.channel !== channel) continue;
    if (best === null || i.id > best.id) best = i;
  }
  return best;
}

export function sumberIsian(i: InputIsian): Sumber {
  return { jenis: 'isian', ref: String(i.id) };
}

export function lengkap(ctx: Konteks): KonteksChannel[] {
  return ctx.channels.filter((c) => c.mode === 'lengkap');
}

/** Channel lengkap dengan GMV baseline terbesar (A3, T). */
export function channelTerbesar(ctx: Konteks): KonteksChannel | null {
  let best: KonteksChannel | null = null;
  let bestG = -1;
  for (const kc of lengkap(ctx)) {
    const g = gmvChannel(kc.channel, kc.baseline) ?? -1;
    if (g > bestG) {
      best = kc;
      bestG = g;
    }
  }
  return best;
}

/** Normalisasi nama untuk pencocokan margin B-3.3 (OA-9): spasi dirapatkan, huruf kecil. */
export function normalNama(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function asArray<T>(x: unknown): T[] {
  return Array.isArray(x) ? (x as T[]) : [];
}

export function asObj(x: unknown): Record<string, unknown> | null {
  return x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
}

export function str(x: unknown): string | null {
  return typeof x === 'string' && x.trim() !== '' ? x : null;
}

export function num(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
}

export const RE_ISO_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
