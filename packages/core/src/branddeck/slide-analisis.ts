/**
 * M22 — slide BRAND ANALYSIS dan tesis (PRD §2.5 S0, A1–A6, T) serta
 * aturan pilihan mesin §4.1 (tiga temuan A1) dan §4.2 (peran SKU).
 */
import {
  channelTerbesar,
  gmvChannel,
  isian,
  lengkap,
  normalNama,
  periodeBulan,
  asArray,
  asObj,
  num,
  str,
  sumberIsian,
  sumberKonfig,
  sumberRumus,
  sumberStrategi,
  visStrategi,
  type Konteks,
  type KonteksChannel,
} from './konteks';
import { ambil, ambilGmv, nilaiBulan, nilaiRasio, perubahanHarian, roas } from './metrik';
import { konstanta, perlu, terisi, teks, turunan, usulan } from './nilai';
import { denganVis, type Pohon } from './pohon';
import { bagi, perubahan, statAffiliate } from './rumus';
import { buktiHambatan, bulanTabel, diagnosaChannel } from './slide-channel';
import { LABEL_CHANNEL, type Channel, type InputBulan, type InputSkuBulan, type Nilai, type Sumber } from './types';

export const CATATAN_BASIS_GMV = 'Basis GMV mengikuti dasbor tiap platform.';
const PD_TOKO = { apa: 'data toko bulan itu', dariMana: 'unggah export toko di batch channel ini' };

// ---------------------------------------------------------------------------
// S0
// ---------------------------------------------------------------------------

export function slideS0(ctx: Konteks): Record<string, unknown> {
  const s = ctx.input.strategi;
  const potong = lengkap(ctx).map((kc) => kc.pdt?.tanggalPotong.toko).filter((t): t is string => typeof t === 'string').sort();
  return {
    namaBrand: teks(s.namaBrand ?? ctx.input.klien.toko, [s.namaBrand ? sumberStrategi(ctx, 'A-1') : { jenis: 'rumus', ref: 'clients.toko' }],
      { apa: 'nama brand', dariMana: 'Strategi A-1' }),
    channel: ctx.channels.map((kc) => konstanta(LABEL_CHANNEL[kc.channel])),
    periode: {
      mulai: terisi(ctx.input.periode.mulai, 'tanggal', [{ jenis: 'rumus', ref: 'periode-deck' }], { apa: 'mulai siklus', dariMana: 'deck' }),
      akhir: terisi(ctx.input.periode.akhir, 'tanggal', [{ jenis: 'rumus', ref: 'periode-deck' }], { apa: 'akhir siklus', dariMana: 'deck' }),
    },
    tanggalPotong: terisi(potong[0] ?? null, 'tanggal', [{ jenis: 'rumus', ref: 'tanggal-potong-toko-terlama' }], { apa: 'tanggal potong data', dariMana: 'unggah data toko' }),
    jenis: konstanta(ctx.input.jenis),
  };
}

// ---------------------------------------------------------------------------
// A2
// ---------------------------------------------------------------------------

const KANAL_SUMBER: Record<Channel, readonly ('shopee_ads' | 'affiliate' | 'meta_cpas' | 'shopee_video' | 'live' | 'video' | 'kartu_produk')[]> = {
  shopee: ['shopee_ads', 'affiliate', 'meta_cpas', 'shopee_video'],
  tiktok: ['live', 'video', 'kartu_produk'],
};

export function porsiChannel(ctx: Konteks): Map<Channel, Nilai> {
  const out = new Map<Channel, Nilai>();
  const lk = lengkap(ctx);
  const gs = lk.map((kc) => gmvChannel(kc.channel, kc.baseline));
  const total = gs.every((g) => g !== null) ? (gs as number[]).reduce((a, b) => a + b, 0) : null;
  lk.forEach((kc, i) => {
    out.set(kc.channel, turunan(bagi(gs[i], total), 'persen', { pembilang: gs[i], penyebut: total },
      [...lk.map((x) => x.baseline?.sumber).filter((x): x is Sumber => !!x), sumberRumus(10)], PD_TOKO,
      { periode: kc.baseline ? periodeBulan(kc, kc.baseline) : null }));
  });
  return out;
}

export function slideA2(ctx: Konteks): Record<string, unknown> {
  const gmvPerChannel: Record<string, unknown> = {};
  const sumberPenjualan: Record<string, unknown> = {};
  const porsiPenjualanIklan: Record<string, unknown> = {};
  const biayaTerhadapGmv: Record<string, unknown> = {};
  const tanggalPotong: Record<string, unknown> = {};
  let metaCpas: Record<string, unknown> | null = null;
  const porsi = porsiChannel(ctx);
  for (const kc of lengkap(ctx)) {
    const ch = kc.channel;
    const fGmv = ambilGmv(kc);
    const perBulan: Record<string, Nilai> = {};
    for (const { bulan, b } of bulanTabel(kc, ctx)) perBulan[bulan] = nilaiBulan(kc, b, fGmv, 'rupiah', PD_TOKO);
    gmvPerChannel[ch] = perBulan;
    const base = kc.baseline;
    const sp: Record<string, Nilai> = {};
    for (const k of KANAL_SUMBER[ch]) {
      if (!base || !(k in base.kanal)) continue; // kanal tidak dipanen → tidak ditampilkan
      sp[k] = nilaiRasio(kc, base, (b) => b.kanal[k] ?? null, ambil.gmvToko, 'persen', 14,
        { apa: `penjualan kanal ${k}`, dariMana: 'unggah export kanal di batch channel ini' });
    }
    sumberPenjualan[ch] = sp;
    porsiPenjualanIklan[ch] = nilaiRasio(kc, base, ambil.penjualanIklan, fGmv, 'persen', 9, { apa: 'penjualan iklan', dariMana: 'unggah laporan iklan' });
    biayaTerhadapGmv[ch] = nilaiRasio(kc, base, ambil.biayaIklan, fGmv, 'persen', 9, { apa: 'biaya iklan', dariMana: 'unggah laporan iklan' });
    tanggalPotong[ch] = terisi(kc.pdt?.tanggalPotong.toko ?? null, 'tanggal', base ? [base.sumber] : [], PD_TOKO);
    if (ch === 'shopee') {
      metaCpas = {};
      for (const { bulan, b } of bulanTabel(kc, ctx)) {
        const pd = { apa: 'data Meta CPAS', dariMana: 'unggah export Meta Ads Manager di batch Shopee' };
        if (!b || b.metaCpas === null) {
          metaCpas[bulan] = { biaya: perlu('rupiah', pd) };
          continue;
        }
        metaCpas[bulan] = {
          biaya: nilaiBulan(kc, b, (x) => x.metaCpas?.biaya ?? null, 'rupiah', pd),
          penjualan: nilaiBulan(kc, b, (x) => x.metaCpas?.penjualan ?? null, 'rupiah', pd),
          roas: nilaiRasio(kc, b, (x) => x.metaCpas?.penjualan ?? null, (x) => x.metaCpas?.biaya ?? null, 'rasio', 9, pd),
        };
      }
    }
  }
  const porsiObj: Record<string, Nilai> = {};
  for (const [ch, n] of porsi) porsiObj[ch] = n;
  const out: Record<string, unknown> = {
    tanggalPotong,
    gmvPerChannel,
    porsiChannel: porsiObj,
    sumberPenjualan,
    porsiPenjualanIklan,
    biayaTerhadapGmv,
    catatanKaki: konstanta(CATATAN_BASIS_GMV),
  };
  if (metaCpas) out.metaCpas = metaCpas;
  return out;
}

// ---------------------------------------------------------------------------
// A3 + §4.2 peran SKU
// ---------------------------------------------------------------------------

export interface HasilA3 {
  data: Record<string, unknown>;
  channel: Channel | null;
  /** Porsi biaya iklan Pahlawan — dipakai kandidat penyebab B2 channel yang sama. */
  porsiBiayaIklanPahlawan: Nilai | null;
  /** QC-7. */
  perluKonfirmasi: { nama: string; kontribusi: number }[];
}

type Peran = 'Pahlawan' | 'Tidur' | 'Pendukung';

export function peranSku(sku: InputSkuBulan[], gmvToko: number, k: Konteks['konfig']): Map<string, Peran> {
  const urut = [...sku].sort((a, b) => (b.gmv ?? 0) - (a.gmv ?? 0));
  const out = new Map<string, Peran>();
  let pahlawan = 0;
  for (const s of urut) {
    const kon = bagi(s.gmv, gmvToko);
    if (kon !== null && kon >= k.peran_pahlawan_min && pahlawan < k.peran_pahlawan_maks) {
      out.set(s.skuId, 'Pahlawan');
      pahlawan += 1;
    } else if (s.kuadran === 'tidur' || s.kuadran === 'tidak_tayang' || !s.gmv) {
      out.set(s.skuId, 'Tidur');
    } else {
      out.set(s.skuId, 'Pendukung');
    }
  }
  return out;
}

export function slideA3(ctx: Konteks): HasilA3 {
  const kc = channelTerbesar(ctx);
  const kosong = (): HasilA3 => ({
    data: { sku: [perlu('teks', { apa: 'SKU bulan dasar', dariMana: 'unggah export produk' })] },
    channel: kc?.channel ?? null,
    porsiBiayaIklanPahlawan: null,
    perluKonfirmasi: [],
  });
  if (!kc || !kc.baseline) return kosong();
  const base = kc.baseline;
  const k = ctx.konfig;
  const gmvToko = base.gmv;
  if (gmvToko === null || gmvToko === 0) return kosong();
  const per = periodeBulan(kc, base);
  const src: Sumber[] = [base.sumber];
  const peran = peranSku(base.sku, gmvToko, k);

  // Listing grup (isian, per channel).
  const grupIsian = isian(ctx, 'listing_grup', kc.channel);
  const grup = asArray<unknown>(grupIsian?.nilai).map((g) => {
    const o = asObj(g) ?? {};
    return { nama: str(o.nama) ?? '', ids: asArray<unknown>(o.platform_product_ids).filter((x): x is string => typeof x === 'string') };
  });
  const grupDari = (s: InputSkuBulan): { nama: string; ids: string[] } | null =>
    s.platformProductId === null ? null : grup.find((g) => g.ids.includes(s.platformProductId as string)) ?? null;

  // Margin B-3.3 — dicocokkan nama (OA-9). Selalu internal (K2).
  const margin = new Map<string, number | null>();
  for (const c of kc.strategi) for (const t of c.topSku) margin.set(normalNama(t.nama), t.marginPersen);

  const tampil = [...base.sku].sort((a, b) => (b.gmv ?? 0) - (a.gmv ?? 0)).slice(0, k.a3_sku_maks);
  const sku = tampil.map((s) => {
    const kon = bagi(s.gmv, gmvToko);
    const m = margin.get(normalNama(s.nama)) ?? null;
    const g = grupDari(s);
    const row: Record<string, unknown> = {
      nama: teks(s.nama, src, { apa: 'nama SKU', dariMana: 'export produk' }),
      gmv: terisi(s.gmv, 'rupiah', src, PD_TOKO, { periode: per }),
      kontribusi: turunan(kon, 'persen', { pembilang: s.gmv, penyebut: gmvToko }, [...src, sumberRumus(10)], PD_TOKO, { periode: per }),
      // CVR SKU = tabel produk Laporan PDT (`produk.top[].cvr`), bukan hitung ulang.
      cvr: terisi(s.cvr, 'persen', [{ jenis: base.sumber.jenis, ref: `${base.sumber.ref}#produk.cvr` }],
        { apa: 'CVR produk', dariMana: 'export produk' }, { periode: per }),
      roasIklan: turunan(bagi(s.penjualanIklan, s.biayaIklan), 'rasio', { pembilang: s.penjualanIklan, penyebut: s.biayaIklan }, [...src, sumberRumus(9)],
        { apa: 'iklan per SKU', dariMana: 'laporan iklan per produk' }, { periode: per }),
      biayaIklan: terisi(s.biayaIklan, 'rupiah', src, { apa: 'iklan per SKU', dariMana: 'laporan iklan per produk' }, { periode: per }),
      margin: terisi(m, 'persen', [sumberStrategi(ctx, 'B-3.3')], { apa: 'margin per SKU dari klien', dariMana: 'Strategi B-3.3 (nama SKU persis)' }, { vis: 'internal' }),
      roasImpas: turunan(bagi(1, m), 'rasio', { pembilang: 1, penyebut: m }, [sumberStrategi(ctx, 'B-3.3'), sumberRumus(11)],
        { apa: 'margin per SKU dari klien', dariMana: 'Strategi B-3.3' }, { vis: 'internal' }),
      peran: usulan(peran.get(s.skuId) ?? null, 'teks', [...src, sumberKonfig(ctx, 'peran_pahlawan_min')], { apa: 'peran SKU', dariMana: 'mesin' }, {},
        { kontribusi: kon ?? 0, pahlawanMin: k.peran_pahlawan_min }),
    };
    if (g) row.listingGrup = teks(g.nama, grupIsian ? [sumberIsian(grupIsian)] : [], { apa: 'listing grup', dariMana: 'isian listing grup' });
    return row;
  });

  // Porsi GMV Pahlawan: dijumlah per grup bila Pahlawan tergabung dalam satu grup.
  const pahlawan = base.sku.filter((s) => peran.get(s.skuId) === 'Pahlawan');
  const dihitung = new Set<string>();
  let gmvPahlawan = 0;
  for (const p of pahlawan) {
    const g = grupDari(p);
    const anggota = g ? base.sku.filter((s) => s.platformProductId !== null && g.ids.includes(s.platformProductId)) : [p];
    for (const a of anggota) {
      if (dihitung.has(a.skuId)) continue;
      dihitung.add(a.skuId);
      gmvPahlawan += a.gmv ?? 0;
    }
  }
  const biayaPahlawan = pahlawan.reduce((a, s) => a + (s.biayaIklan ?? 0), 0);
  const biayaTotal = base.iklan?.biaya ?? null;
  const porsiBiaya = turunan(pahlawan.length === 0 ? null : bagi(biayaPahlawan, biayaTotal), 'persen', { pembilang: biayaPahlawan, penyebut: biayaTotal },
    [...src, sumberRumus(10)], { apa: 'biaya iklan SKU utama', dariMana: 'laporan iklan per produk' }, { periode: per });

  // QC-7 / Perlu konfirmasi: kontribusi baseline ≥ ambang dan GMV berjalan 0.
  const perluKonfirmasi: HasilA3['perluKonfirmasi'] = [];
  const jalan = kc.berjalan;
  if (jalan && jalan.sku.length > 0) {
    const gmvJalan = new Map(jalan.sku.map((s) => [s.skuId, s.gmv ?? 0] as const));
    for (const s of base.sku) {
      const kon = bagi(s.gmv, gmvToko);
      if (kon !== null && kon >= k.qc_stok_kontribusi_min && (gmvJalan.get(s.skuId) ?? 0) === 0) perluKonfirmasi.push({ nama: s.nama, kontribusi: kon });
    }
  }

  return {
    channel: kc.channel,
    porsiBiayaIklanPahlawan: porsiBiaya,
    perluKonfirmasi,
    data: {
      channel: konstanta(LABEL_CHANNEL[kc.channel]),
      tanggalPotong: terisi(kc.pdt?.tanggalPotong.toko ?? null, 'tanggal', src, PD_TOKO),
      sku,
      temuan: {
        porsiGmvPahlawan: turunan(pahlawan.length === 0 ? null : gmvPahlawan / gmvToko, 'persen', { pembilang: gmvPahlawan, penyebut: gmvToko }, [...src, sumberRumus(10)],
          { apa: 'SKU utama', dariMana: 'export produk' }, { periode: per }),
        porsiBiayaIklanPahlawan: porsiBiaya,
      },
      perluKonfirmasi: perluKonfirmasi.map((p) => ({
        nama: teks(p.nama, src, { apa: 'nama SKU', dariMana: 'export produk' }),
        kontribusi: turunan(p.kontribusi, 'persen', { pembilang: p.kontribusi * gmvToko, penyebut: gmvToko }, [...src, sumberRumus(10)], PD_TOKO, { periode: per }),
      })),
    },
  };
}

// ---------------------------------------------------------------------------
// A4 / A4b
// ---------------------------------------------------------------------------

export function slideA4(ctx: Konteks, pahlawanHarga: Nilai | null): { pasar: Record<string, unknown>; kompetitor: Record<string, unknown> } {
  const strat = ctx.channels.flatMap((kc) => kc.strategi);
  const kompetitor = strat.flatMap((c) => c.kompetitor).slice(0, 5).map((k) => ({
    nama: teks(k.nama, [sumberStrategi(ctx, 'B-9.1')], { apa: 'nama kompetitor', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') }),
    hargaPerSatuan: turunan(bagi(k.hargaSebanding, k.isiKemasan), 'rupiah', { pembilang: k.hargaSebanding, penyebut: k.isiKemasan },
      [sumberStrategi(ctx, 'B-9.1'), sumberRumus(9)], { apa: 'harga dan isi kemasan kompetitor', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') }),
    satuan: teks(k.satuan, [sumberStrategi(ctx, 'B-9.1')], { apa: 'satuan kemasan', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') }),
    rating: terisi(k.rating, 'rasio', [sumberStrategi(ctx, 'B-9.1')], { apa: 'rating kompetitor', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') }),
    terjualPerBulan: terisi(k.terjualPerBulan, 'hitungan', [sumberStrategi(ctx, 'B-9.1')], { apa: 'terjual per bulan', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') }),
    aktivitas: k.aktivitas.map((a) => teks(a, [sumberStrategi(ctx, 'B-9.1')], { apa: 'aktivitas', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') })),
    tanggalPengamatan: terisi(k.tanggalPengamatan, 'tanggal', [sumberStrategi(ctx, 'B-9.1')], { apa: 'tanggal pengamatan', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') }),
  }));
  const rating = strat.map((c) => c.ratingToko).find((r) => r !== null) ?? null;
  const tokoSendiri: Record<string, unknown> = {
    rating: terisi(rating, 'rasio', [sumberStrategi(ctx, 'B-9.1')], { apa: 'rating toko', dariMana: 'Strategi B-9.1' }, { vis: visStrategi('B-9.1') }),
  };
  if (pahlawanHarga) tokoSendiri.hargaPahlawan = pahlawanHarga;

  const posisi: Record<string, unknown> = {};
  const kataKunci: Record<string, unknown> = {};
  for (const kc of ctx.channels) {
    const ip = isian(ctx, 'posisi_gmv_kategori', kc.channel);
    if (ip) {
      const o = asObj(ip.nilai) ?? {};
      posisi[kc.channel] = {
        peringkat: asArray<unknown>(o.peringkat).map((r) => {
          const x = asObj(r) ?? {};
          return {
            toko: teks(str(x.toko), [sumberIsian(ip)], { apa: 'toko', dariMana: 'isian posisi GMV kategori' }),
            posisi: terisi(num(x.posisi), 'hitungan', [sumberIsian(ip)], { apa: 'posisi', dariMana: 'isian posisi GMV kategori' }),
          };
        }),
        tanggal: terisi(str(o.tanggal), 'tanggal', [sumberIsian(ip)], { apa: 'tanggal panel', dariMana: 'isian posisi GMV kategori' }),
        sumber: teks(str(o.sumber), [sumberIsian(ip)], { apa: 'sumber panel', dariMana: 'isian posisi GMV kategori' }),
      };
    } else if (kc.channel === 'tiktok') {
      posisi[kc.channel] = perlu('teks', { apa: 'panel peringkat GMV kategori (Analitik Toko TikTok Shop)', dariMana: 'isian posisi GMV kategori' });
    }
    const iv = isian(ctx, 'volume_kata_kunci', kc.channel);
    const vol = new Map(asArray<unknown>(iv?.nilai).map((v) => {
      const o = asObj(v) ?? {};
      return [normalNama(str(o.keyword) ?? ''), num(o.volume)] as const;
    }));
    const kw = kc.strategi.flatMap((c) => c.topKeyword).slice(0, 10);
    if (kw.length > 0) {
      kataKunci[kc.channel] = kw.map((w) => ({
        keyword: teks(w, [sumberStrategi(ctx, 'B-5.4')], { apa: 'kata kunci', dariMana: 'Strategi B-5.4' }, { vis: visStrategi('B-5.4') }),
        volume: terisi(vol.get(normalNama(w)) ?? null, 'hitungan', iv ? [sumberIsian(iv)] : [], { apa: 'riset kata kunci Shopee', dariMana: 'isian volume kata kunci' }),
      }));
    }
  }
  const celah = strat.map((c) => c.celahKompetitor).find((c) => c !== null) ?? null;
  return {
    pasar: { posisiGmvKategori: posisi, kataKunci },
    kompetitor: {
      kompetitor: kompetitor.length > 0 ? kompetitor : [perlu('teks', { apa: 'data kompetitor', dariMana: 'Strategi B-9.1' })],
      tokoSendiri,
      celah: teks(celah, [sumberStrategi(ctx, 'B-9.3')], { apa: 'celah kompetitor', dariMana: 'Strategi B-9.3' }, { vis: visStrategi('B-9.3') }),
    },
  };
}

// ---------------------------------------------------------------------------
// A5
// ---------------------------------------------------------------------------

export function slideA5(ctx: Konteks, a3Channel: Channel | null): Record<string, unknown> {
  const s = ctx.input.strategi;
  const k = ctx.konfig;
  const persona = isian(ctx, 'persona', null);
  const kcA3 = ctx.channels.find((c) => c.channel === a3Channel) ?? null;
  const lini = isian(ctx, 'lini_produk', a3Channel);
  const personaArr = asArray<unknown>(persona?.nilai).slice(0, 2).map((p) => asObj(p) ?? {});
  const liniArr = asArray<unknown>(lini?.nilai).slice(0, 2).map((p) => asObj(p) ?? {});
  const base = kcA3?.baseline ?? null;
  const n = Math.max(personaArr.length, liniArr.length);
  const pdPersona = { apa: 'usia, kota, dan pemicu beli (data demografi pembeli atau interview)', dariMana: 'isian persona' };
  const kelompokPembeli = n === 0
    ? [perlu('teks', pdPersona)]
    : Array.from({ length: n }, (_, i) => {
      const p = personaArr[i] ?? {};
      const l = liniArr[i] ?? {};
      const ids = asArray<unknown>(l.sku_ids).filter((x): x is string => typeof x === 'string');
      const gmvLini = base ? base.sku.filter((x) => ids.includes(x.skuId)).reduce((a, x) => a + (x.gmv ?? 0), 0) : null;
      const sP: Sumber[] = persona ? [sumberIsian(persona)] : [];
      return {
        // Dua isian berbeda, dua bidang: nama kelompok pembeli (persona) dan lini produk tidak saling menimpa.
        kelompok: teks(str(p.kelompok), sP, { apa: 'nama kelompok pembeli', dariMana: 'isian persona' }),
        nama: teks(str(l.nama), lini ? [sumberIsian(lini)] : [], { apa: 'nama lini produk', dariMana: 'isian lini produk' }),
        porsiGmv: turunan(lini && base ? bagi(gmvLini, base.gmv) : null, 'persen', { pembilang: gmvLini, penyebut: base?.gmv ?? null },
          [...(base ? [base.sumber] : []), ...(lini ? [sumberIsian(lini)] : []), sumberRumus(10)], { apa: 'pengelompokan SKU per lini produk', dariMana: 'isian lini produk' },
          { periode: base && kcA3 ? periodeBulan(kcA3, base) : null }),
        usia: teks(str(p.usia), sP, pdPersona),
        kota: teks(str(p.kota), sP, pdPersona),
        pemicu: teks(str(p.pemicu), sP, pdPersona),
      };
    });

  // Porsi pembeli lama (Shopee saja), baseline dan bulan berjalan.
  const porsiPembeliLama: Record<string, Nilai> = {};
  const kcS = ctx.channels.find((c) => c.channel === 'shopee' && c.mode === 'lengkap');
  if (kcS) {
    for (const b of [kcS.baseline, kcS.berjalan].filter((x): x is InputBulan => x !== null)) {
      const lama = b.pembeli !== null && b.pembeliBaru !== null ? b.pembeli - b.pembeliBaru : null;
      porsiPembeliLama[b.bulan] = turunan(bagi(lama, b.pembeli), 'persen', { pembilang: lama, penyebut: b.pembeli }, [b.sumber, sumberRumus(10)],
        { apa: 'pembeli dan pembeli baru', dariMana: 'unggah data toko (kolom pembeli baru)' }, { periode: periodeBulan(kcS, b) });
    }
  }

  const ku = isian(ctx, 'kutipan_ulasan', null);
  // Isian lama yang bukan daftar (teks bebas) diperlakukan kosong — tetap ditandai, bukan hilang diam-diam.
  const kutipan = ku && asArray<unknown>(ku.nilai).length > 0
    ? asArray<unknown>(ku.nilai).slice(0, 3).map((q) => {
      const o = asObj(q) ?? {};
      return {
        teks: teks(str(o.teks), [sumberIsian(ku)], { apa: 'kutipan ulasan', dariMana: 'isian kutipan ulasan' }),
        produk: teks(str(o.produk), [sumberIsian(ku)], { apa: 'produk', dariMana: 'isian kutipan ulasan' }),
        sumber: teks(str(o.sumber), [sumberIsian(ku)], { apa: 'sumber ulasan', dariMana: 'isian kutipan ulasan' }),
      };
    })
    : [perlu('teks', { apa: 'tiga kutipan ulasan asli produk sendiri atau kompetitor', dariMana: 'isian kutipan ulasan' })];

  const pu = isian(ctx, 'pesan_utama', null);
  const pesanUtama = pu && str(pu.nilai)
    ? teks(str(pu.nilai), [sumberIsian(pu)], { apa: 'pesan utama dari klien', dariMana: 'isian pesan utama' })
    : usulan(s.usp[0] ?? null, 'teks', [sumberStrategi(ctx, 'A-5')], { apa: 'pesan utama dari klien', dariMana: 'isian pesan utama atau Strategi A-5' }, { vis: visStrategi('A-5') });

  const kb = isian(ctx, 'klaim_boleh', null);
  const klaimBolehArr = asArray<unknown>(kb?.nilai).map(str).filter((x): x is string => x !== null);
  const klaimBoleh = klaimBolehArr.length > 0
    ? klaimBolehArr.map((x) => teks(x, [sumberIsian(kb as NonNullable<typeof kb>)], { apa: 'klaim', dariMana: 'isian klaim boleh' }))
    : [perlu('teks', { apa: 'panduan klaim brand', dariMana: 'isian klaim boleh' })];
  const ktb = isian(ctx, 'klaim_tidak_boleh', null);
  const klaimTidakBoleh = [
    ...s.pantanganKlien.map((x) => teks(x, [sumberStrategi(ctx, 'A-11')], { apa: 'pantangan', dariMana: 'Strategi A-11' }, { vis: visStrategi('A-11') })),
    ...asArray<unknown>(ktb?.nilai).map(str).filter((x): x is string => x !== null)
      .map((x) => teks(x, [sumberIsian(ktb as NonNullable<typeof ktb>)], { apa: 'klaim tidak boleh', dariMana: 'isian klaim tidak boleh' })),
  ];

  const kat = normalNama(s.kategoriUtama ?? '');
  const wajib = k.kategori_wajib_klaim.some((x) => kat.includes(normalNama(x)));
  const wajibKlaim: Nilai = {
    nilai: wajib ? 'ya' : 'tidak',
    satuan: 'teks',
    status: 'turunan',
    sumber: [sumberStrategi(ctx, 'A-1'), sumberKonfig(ctx, 'kategori_wajib_klaim')],
    periode: null,
    vis: 'klien',
    komponen: { wajib: wajib ? 1 : 0 },
  };

  return { kelompokPembeli, porsiPembeliLama, kutipanUlasan: kutipan, pesanUtama, klaimBoleh, klaimTidakBoleh, wajibKlaim };
}

// ---------------------------------------------------------------------------
// A6
// ---------------------------------------------------------------------------

export function slideA6(ctx: Konteks): Record<string, unknown> {
  const s = ctx.input.strategi;
  const hambatan: Record<string, unknown> = {};
  for (const kc of ctx.channels) {
    const d = diagnosaChannel(ctx, kc);
    hambatan[kc.channel] = {
      jenis: teks(d?.bottleneck ?? null, [sumberStrategi(ctx, 'C-1')], { apa: 'hambatan utama', dariMana: 'Strategi C-1' }, { vis: visStrategi('C-1') }),
      bukti: buktiHambatan(ctx, kc),
      catatan: teks(d?.alasan ?? null, [sumberStrategi(ctx, 'C-1')], { apa: 'alasan hambatan', dariMana: 'Strategi C-1' }, { vis: visStrategi('C-1') }),
    };
  }
  const peluang: Record<string, unknown>[] = [];
  for (const kc of ctx.channels) {
    for (const u of kc.pdt?.usulanPdt ?? []) {
      const row: Record<string, unknown> = {
        aksi: teks(u.aksi, [{ jenis: 'pdt_fakta', ref: 'pdt_usulan' }], { apa: 'aksi', dariMana: 'usulan aktif' }),
        divisi: teks(u.divisiTujuan, [{ jenis: 'pdt_fakta', ref: 'pdt_usulan' }], { apa: 'divisi', dariMana: 'usulan aktif' }),
      };
      if (u.satuan === 'rupiah' && u.targetNilai !== null && u.nilaiSekarang !== null) {
        row.dampak = turunan(u.targetNilai - u.nilaiSekarang, 'rupiah', { targetNilai: u.targetNilai, nilaiSekarang: u.nilaiSekarang },
          [{ jenis: 'pdt_fakta', ref: 'pdt_usulan' }], { apa: 'dampak', dariMana: 'usulan aktif' });
      }
      peluang.push(row);
    }
  }
  for (const q of s.quickWin) {
    peluang.push({
      aksi: teks(q.aksi, [sumberStrategi(ctx, 'C-5')], { apa: 'aksi', dariMana: 'Strategi C-5' }, { vis: visStrategi('C-5') }),
      divisi: teks(q.picDivisi, [sumberStrategi(ctx, 'C-5')], { apa: 'divisi', dariMana: 'Strategi C-5' }, { vis: visStrategi('C-5') }),
    });
  }
  const tidakDikerjakan = s.pillar
    .filter((p) => p.jenis === 'tidak_dikerjakan')
    .sort((a, b) => a.urutan - b.urutan)
    .slice(0, 2)
    .map((p) => ({
      aksi: teks(p.aksi, [sumberStrategi(ctx, 'E-11')], { apa: 'yang tidak dikerjakan', dariMana: 'Strategi E-11' }, { vis: visStrategi('E-11') }),
      alasan: teks(p.target, [sumberStrategi(ctx, 'E-11')], { apa: 'alasan', dariMana: 'Strategi E-11' }, { vis: visStrategi('E-11') }),
    }));
  return { hambatan, peluang: peluang.slice(0, 5), tidakDikerjakan };
}

// ---------------------------------------------------------------------------
// T
// ---------------------------------------------------------------------------

export function slideT(ctx: Konteks, pohonTerbesar: { channel: Channel; pohon: Pohon } | null): Record<string, unknown> {
  const s = ctx.input.strategi;
  const out: Record<string, unknown> = {
    arah: teks(s.growthThesis, [sumberStrategi(ctx, 'E-1')], { apa: 'tesis pertumbuhan', dariMana: 'Strategi E-1' }, { vis: visStrategi('E-1') }),
  };
  if (pohonTerbesar) {
    const p = pohonTerbesar.pohon;
    // Bukti T seluruhnya mengikuti visibilitas target (D-2): bila target tidak dibagikan,
    // slide T di mode klien hanya memuat arah (keputusan 2026-11-26 m22-efisiensi-tersirat-lepas-f1).
    const vis = p.baris[0].target.vis;
    out.bukti = {
      channel: denganVis(konstanta(LABEL_CHANNEL[pohonTerbesar.channel]), vis),
      biayaDitahan: denganVis(p.biayaDitahan, vis),
      roasBerjalan: denganVis(p.roasBerjalan, vis),
      efisiensi: p.baris.map((b) => b.efisiensiTersirat),
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// A1 + §4.1
// ---------------------------------------------------------------------------

export type JenisTemuan = 'ketergantungan' | 'creator' | 'gmv_harian' | 'video_harian' | 'roas';
export interface Temuan { jenis: JenisTemuan; channel: Channel; skor: number; angka: Nilai }

export function kandidatTemuan(ctx: Konteks): Temuan[] {
  const out: Temuan[] = [];
  const num0 = (n: Nilai): number | null => (typeof n.nilai === 'number' ? n.nilai : null);
  // 1. Ketergantungan channel.
  for (const [ch, n] of porsiChannel(ctx)) {
    const v = num0(n);
    if (v !== null && v >= 0.8) out.push({ jenis: 'ketergantungan', channel: ch, skor: v, angka: n });
  }
  for (const kc of lengkap(ctx)) {
    const jalan = kc.berjalan;
    // 2. Creator beromzet, bulan penuh pertama → bulan berjalan, turun ≥ 20%.
    const sp = statAffiliate(kc.tiga[0]?.creatorGmv ?? null);
    const sj = statAffiliate(jalan?.creatorGmv ?? null);
    const pc = sp && sj ? perubahan(sj.beromzet, sp.beromzet) : null;
    if (pc !== null && pc <= -0.2 && kc.tiga[0] && jalan) {
      out.push({
        jenis: 'creator', channel: kc.channel, skor: Math.abs(pc),
        angka: turunan(pc, 'persen', { baru: sj?.beromzet ?? null, lama: sp?.beromzet ?? null }, [kc.tiga[0].sumber, jalan.sumber, sumberRumus(13)], PD_TOKO,
          { periode: { mulai: periodeBulan(kc, kc.tiga[0]).mulai, selesai: periodeBulan(kc, jalan).selesai, parsial: true } }),
      });
    }
    // 3. Perubahan GMV per hari.
    const g = perubahanHarian(kc, jalan, kc.baseline, ambilGmv(kc), 'toko', PD_TOKO);
    if (num0(g) !== null) out.push({ jenis: 'gmv_harian', channel: kc.channel, skor: Math.abs(num0(g) as number), angka: g });
    // 4. GMV video per hari (TikTok), naik ≥ 30%.
    if (kc.channel === 'tiktok') {
      const v = perubahanHarian(kc, jalan, kc.baseline, (b) => b.kanal.video ?? null, 'toko', PD_TOKO);
      const vv = num0(v);
      if (vv !== null && vv >= 0.3) out.push({ jenis: 'video_harian', channel: kc.channel, skor: vv, angka: v });
    }
    // 5. ROAS berjalan vs rata-rata tiga bulan (Σpenjualan ÷ Σbiaya), turun ≥ 10%.
    if (jalan) {
      const r = roas(kc, jalan);
      const pen = kc.tiga.reduce<number | null>((a, b) => (a === null || b?.iklan?.penjualan == null ? null : a + b.iklan.penjualan), 0);
      const bia = kc.tiga.reduce<number | null>((a, b) => (a === null || b?.iklan?.biaya == null ? null : a + b.iklan.biaya), 0);
      const rata = bagi(pen, bia);
      const rv = num0(r);
      const pr = perubahan(rv, rata);
      if (pr !== null && pr <= -0.1) {
        out.push({
          jenis: 'roas', channel: kc.channel, skor: Math.abs(pr),
          angka: turunan(pr, 'persen', { baru: rv, lama: rata }, [...kc.tiga.filter((b): b is InputBulan => !!b).map((b) => b.sumber), jalan.sumber, sumberRumus(1)],
            { apa: 'ROAS', dariMana: 'unggah laporan iklan' }, { periode: r.periode }),
        });
      }
    }
  }
  // Satu kandidat per jenis: ambil skor tertinggi per jenis.
  const perJenis = new Map<JenisTemuan, Temuan>();
  for (const t of out) {
    const cur = perJenis.get(t.jenis);
    if (!cur || t.skor > cur.skor) perJenis.set(t.jenis, t);
  }
  return [...perJenis.values()].sort((a, b) => b.skor - a.skor).slice(0, 3);
}

export const JUDUL_TEMUAN: Record<JenisTemuan, string> = {
  ketergantungan: 'Penjualan bertumpu pada satu channel',
  creator: 'Jumlah creator yang menghasilkan penjualan menyusut',
  gmv_harian: 'Arah penjualan harian bulan ini',
  video_harian: 'Penjualan dari video tumbuh paling cepat',
  roas: 'Efisiensi iklan menurun',
};

export function slideA1(
  ctx: Konteks,
  temuan: Temuan[],
  pohon: Map<Channel, Pohon>,
  kebutuhanKlien: { item: Nilai; tanggal: Nilai }[],
): Record<string, unknown> {
  const target = ctx.channels.filter((kc) => pohon.has(kc.channel)).map((kc) => {
    const p = pohon.get(kc.channel) as Pohon;
    return {
      channel: konstanta(LABEL_CHANNEL[kc.channel]),
      baseline: nilaiBulan(kc, kc.baseline, ambilGmv(kc), 'rupiah', PD_TOKO),
      bulan1: p.baris[0].target,
      bulan2: p.baris[1].target,
      bulan3: p.baris[2].target,
    };
  });
  const fase = [...ctx.input.strategi.fase].sort((a, b) => a.urutan - b.urutan).slice(0, 3);
  const prioritas = fase.length > 0
    ? fase.map((f) => teks(f.nama, [sumberStrategi(ctx, 'G-1')], { apa: 'nama fase', dariMana: 'Strategi G-1' }, { vis: visStrategi('G-1') }))
    : [perlu('teks', { apa: 'fase kerja', dariMana: 'Strategi G-1' })];
  return {
    temuan: temuan.map((t) => ({ angka: t.angka, judul: konstanta(JUDUL_TEMUAN[t.jenis]), channel: konstanta(LABEL_CHANNEL[t.channel]) })),
    target: target.length > 0 ? target : [perlu('rupiah', { apa: 'target per channel', dariMana: 'Strategi D-2' })],
    prioritas,
    kebutuhanKlien: kebutuhanKlien.slice(0, 3),
  };
}

/** Harga rata-rata SKU Pahlawan pertama (GMV ÷ pesanan) untuk baris toko sendiri A4. */
export function hargaPahlawan(ctx: Konteks, a3: HasilA3): Nilai | null {
  const kc = ctx.channels.find((c) => c.channel === a3.channel) ?? null;
  const base = kc?.baseline ?? null;
  if (!kc || !base || base.gmv === null) return null;
  const peran = peranSku(base.sku, base.gmv, ctx.konfig);
  const p = [...base.sku].sort((a, b) => (b.gmv ?? 0) - (a.gmv ?? 0)).find((s) => peran.get(s.skuId) === 'Pahlawan');
  if (!p) return null;
  return turunan(bagi(p.gmv, p.pesanan), 'rupiah', { pembilang: p.gmv, penyebut: p.pesanan }, [base.sumber, sumberRumus(9)],
    { apa: 'harga SKU utama', dariMana: 'export produk (pesanan per SKU)' }, { periode: periodeBulan(kc, base) });
}

export type { KonteksChannel };
