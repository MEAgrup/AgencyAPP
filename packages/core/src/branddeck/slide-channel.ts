/**
 * M22 — slide Bagian B per channel (PRD §2.5 B1–B6) dan pembantu yang dipakai
 * lintas bagian (bukti hambatan A6, rutinitas/kuota B4 = C1).
 */
import { PILAR_TO_DIVISI } from '../planpillar';
import {
  channelDariStrategi,
  gmvChannel,
  hariToko,
  isian,
  periodeBulan,
  RE_ISO_TANGGAL,
  asArray,
  asObj,
  str,
  sumberIsian,
  SUMBER_KALENDER,
  sumberKonfig,
  sumberRumus,
  sumberStrategi,
  visStrategi,
  type Konteks,
  type KonteksChannel,
} from './konteks';
import {
  ambil,
  ambilGmv,
  hariUntuk,
  cvrToko,
  nilaiBulan,
  nilaiPerHari,
  nilaiRasio,
  perubahanHarian,
  perubahanRasio,
  perubahanTotal,
  roas,
  selisihPoin,
} from './metrik';
import { konstanta, perlu, terisi, teks, turunan, usulan, visGabung } from './nilai';
import { bangunPohon, bulanSiklus, denganVis, LABEL_KANAL, targetKanalStrategi, targetStrategi, type Pohon } from './pohon';
import {
  awalBulan,
  akhirBulan,
  bagi,
  hariDalamBulan,
  lajuDibutuhkan,
  proyeksi,
  rataHarian,
  selisihHari,
  statAffiliate,
  statusTarget,
  tambahHari,
} from './rumus';
import type { InputBulan, InputPlan, Nilai, Sumber } from './types';

export const CATATAN_DEFINISI_IKLAN = 'Pendapatan iklan dihitung platform iklan dengan atribusinya sendiri dan bisa melebihi GMV toko.';
export const CATATAN_TARGET = 'Target adalah sasaran kerja, bukan jaminan hasil.';
export const CATATAN_ROAS_TANPA_MARGIN = 'Sasaran ROAS dikunci setelah margin per SKU tersedia.';
export const BATAS_AKTIVITAS_B4 = 40;
export const PEMBAGIAN_PORSI = 'Target gabungan dibagi ke TikTok Shop dan Tokopedia menurut porsi GMV bulan dasar.';
export const PEMBAGIAN_STRATEGI = 'Target per kanal mengikuti target yang disepakati untuk tiap kanal.';

const PD_TOKO = { apa: 'data toko bulan itu', dariMana: 'unggah export toko di batch channel ini' };
const PD_IKLAN = { apa: 'data iklan bulan itu', dariMana: 'unggah laporan iklan di batch channel ini' };
const PD_AFF = { apa: 'data affiliate bulan itu', dariMana: 'unggah laporan affiliate di batch channel ini' };

/** Semua bulan tabel: tiga bulan penuh + bulan berjalan (bila ada). */
export function bulanTabel(kc: KonteksChannel, ctx: Konteks): { bulan: string; b: InputBulan | null }[] {
  const out = ctx.bulan.tigaBulan.map((bulan, i) => ({ bulan, b: kc.tiga[i] }));
  if (ctx.bulan.berjalan !== null) out.push({ bulan: ctx.bulan.berjalan, b: kc.berjalan });
  return out;
}

function tanggalPotong(ctx: Konteks, kc: KonteksChannel, s: 'toko' | 'iklan' | 'affiliate'): Nilai {
  const t = kc.pdt?.tanggalPotong[s] ?? null;
  const src: Sumber[] = kc.baseline ? [kc.baseline.sumber] : [];
  return terisi(t, 'tanggal', src, { apa: `tanggal potong data ${s}`, dariMana: 'unggah data di batch channel ini' });
}

// ---------------------------------------------------------------------------
// Bukti hambatan (A6, kartu B1) — §4.3
// ---------------------------------------------------------------------------

export const BOTTLENECK_BERBUKTI = ['trafik', 'konversi', 'aov', 'efisiensi_iklan', 'creator'] as const;

export function diagnosaChannel(ctx: Konteks, kc: KonteksChannel): { bottleneck: string; alasan: string | null } | null {
  return ctx.input.strategi.diagnosa.find((d) => channelDariStrategi(d.channel) === kc.channel) ?? null;
}

export function buktiHambatan(ctx: Konteks, kc: KonteksChannel): Nilai[] {
  const d = diagnosaChannel(ctx, kc);
  const pdBukti = { apa: 'dua angka bukti hambatan', dariMana: 'pilih hambatan berbukti mesin di Strategi C-1 atau tulis bukti di narasi' };
  if (d === null || kc.mode !== 'lengkap') return [perlu('teks', pdBukti)];
  const [pertama, , base] = kc.tiga;
  const jalan = kc.berjalan;
  switch (d.bottleneck) {
    case 'trafik':
      return [
        perubahanHarian(kc, jalan, base, ambil.pengunjung, 'toko', PD_TOKO),
        perubahanTotal(kc, base, pertama, ambil.pengunjung, PD_TOKO),
      ];
    case 'konversi': {
      const kb = cvrToko(kc, base);
      return [kb, selisihPoin(cvrToko(kc, jalan), kb, PD_TOKO)];
    }
    case 'aov': {
      const ab = nilaiRasio(kc, base, ambilGmv(kc), ambil.pesanan, 'rupiah', 9, PD_TOKO);
      const aj = nilaiRasio(kc, jalan, ambilGmv(kc), ambil.pesanan, 'rupiah', 9, PD_TOKO);
      return [ab, perubahanRasio(aj, ab, PD_TOKO)];
    }
    case 'efisiensi_iklan': {
      const cpc = (b: InputBulan | null): Nilai => nilaiRasio(kc, b, ambil.biayaIklan, (x) => x.iklan?.klik ?? null, 'rupiah', 9, PD_IKLAN);
      return [perubahanRasio(cpc(jalan), cpc(kc.tiga[0]), PD_IKLAN), roas(kc, jalan ?? base)];
    }
    case 'creator': {
      const sp = statAffiliate(pertama?.creatorGmv ?? null);
      const sj = statAffiliate(jalan?.creatorGmv ?? null);
      const periode = pertama && jalan ? { mulai: periodeBulan(kc, pertama).mulai, selesai: periodeBulan(kc, jalan).selesai, parsial: true } : null;
      const nCreator = turunan(
        sp && sj ? bagi(sj.beromzet - sp.beromzet, sp.beromzet) : null, 'persen',
        { baru: sj?.beromzet ?? null, lama: sp?.beromzet ?? null },
        [...(pertama ? [pertama.sumber] : []), ...(jalan ? [jalan.sumber] : []), sumberRumus(13)], PD_AFF, { periode });
      return [nCreator, perubahanHarian(kc, jalan, base, ambil.gmvAffiliate, 'affiliate', PD_AFF)];
    }
    default:
      return [perlu('teks', pdBukti)];
  }
}

// ---------------------------------------------------------------------------
// Rutinitas bulanan (B4) = kuota MEA (C1) — QC-4
// ---------------------------------------------------------------------------

const SATUAN_KONTEN_KOL = ['konten', 'video', 'post', 'posting'];

export function rutinitas(ctx: Konteks, kc: KonteksChannel): Record<string, Nilai> {
  const res = ctx.input.strategi.resource.filter((r) => channelDariStrategi(r.channel) === kc.channel);
  const jumlah = (rows: typeof res): number | null => (rows.length === 0 ? null : rows.reduce((a, r) => a + (r.jumlah ?? 0), 0));
  const konten = res.filter((r) => r.jenis === 'konten');
  const kol = res.filter((r) => r.jenis === 'kol');
  const kolKonten = kol.filter((r) => SATUAN_KONTEN_KOL.includes((r.satuan ?? '').toLowerCase()));
  const kolOrang = kol.filter((r) => !SATUAN_KONTEN_KOL.includes((r.satuan ?? '').toLowerCase()));
  const live = res.filter((r) => r.jenis === 'live_vendor');
  const budget = res.filter((r) => r.jenis === 'budget_iklan');
  const pd = (apa: string, f: string): { apa: string; dariMana: string } => ({ apa, dariMana: `komitmen resource Strategi ${f}` });
  // Kategori tanpa baris resource = MEA tidak berkomitmen di situ (bukan data kosong),
  // jadi kuncinya tidak dibangun — bukan `perlu_data` yang menahan slide wajib C1.
  const out: Record<string, Nilai> = {};
  const isi = (kunci: string, rows: typeof res, satuan: 'hitungan' | 'hari', f: string, apa: string): void => {
    const j = jumlah(rows);
    if (j !== null) out[kunci] = terisi(j, satuan, [sumberStrategi(ctx, f)], pd(apa, f), { vis: visStrategi(f) });
  };
  isi('konten', konten, 'hitungan', 'F-2', 'kuota konten bulanan');
  isi('affiliator', kolOrang, 'hitungan', 'F-3', 'jumlah affiliator');
  isi('kontenAffiliator', kolKonten, 'hitungan', 'F-3', 'konten affiliator');
  isi('live', live, 'hari', 'F-4', 'jam live vendor');
  out.kelolaIklan = terisi(budget.length > 0 ? 'ya' : 'tidak', 'teks', [sumberStrategi(ctx, 'F-1')], pd('pengelolaan iklan', 'F-1'));
  return out;
}

// ---------------------------------------------------------------------------
// B1
// ---------------------------------------------------------------------------

export function slideB1(ctx: Konteks, kc: KonteksChannel): Record<string, unknown> {
  const fGmv = ambilGmv(kc);
  const base = kc.baseline;
  const tigaGmv = kc.tiga.map((b) => gmvChannel(kc.channel, b));
  const semua = tigaGmv.every((g) => g !== null);
  const sigma = semua ? (tigaGmv as number[]).reduce((a, b) => a + b, 0) : null;
  const sTiga = kc.tiga.filter((b): b is InputBulan => b !== null).map((b) => b.sumber);
  const kartu = {
    gmvBaseline: nilaiBulan(kc, base, fGmv, 'rupiah', PD_TOKO),
    rataTigaBulan: turunan(sigma === null ? null : sigma / 3, 'rupiah', { pembilang: sigma, penyebut: 3 }, [...sTiga, sumberRumus(2)], PD_TOKO),
    perubahanGmvHarian: perubahanHarian(kc, kc.berjalan, base, fGmv, 'toko', PD_TOKO),
    angkaMasalah: buktiHambatan(ctx, kc)[0],
  };
  const tabel: Record<string, unknown> = {};
  const affiliate: Record<string, unknown> = {};
  const kanal: Record<string, unknown> = {};
  for (const { bulan, b } of bulanTabel(kc, ctx)) {
    tabel[bulan] = {
      gmv: nilaiBulan(kc, b, ambil.gmvToko, 'rupiah', PD_TOKO),
      pengunjung: nilaiBulan(kc, b, ambil.pengunjung, 'hitungan', PD_TOKO),
      pesanan: nilaiBulan(kc, b, ambil.pesanan, 'hitungan', PD_TOKO),
      cvrToko: cvrToko(kc, b),
      nilaiPerPesanan: nilaiRasio(kc, b, ambil.gmvToko, ambil.pesanan, 'rupiah', 9, PD_TOKO),
      gmvAffiliate: nilaiBulan(kc, b, ambil.gmvAffiliate, 'rupiah', PD_AFF),
    };
    const st = statAffiliate(b?.creatorGmv ?? null);
    const per = b ? periodeBulan(kc, b) : null;
    const src: Sumber[] = b ? [b.sumber, sumberRumus(13)] : [];
    affiliate[bulan] = {
      creatorBeromzet: turunan(st?.beromzet ?? null, 'hitungan', { jumlah: st?.beromzet ?? null }, src, PD_AFF, { periode: per }),
      creatorBeromzet1jt: turunan(st?.beromzet1jt ?? null, 'hitungan', { jumlah: st?.beromzet1jt ?? null }, src, PD_AFF, { periode: per }),
      porsiCreatorTerbesar: turunan(st ? bagi(st.terbesar, st.total) : null, 'persen', { pembilang: st?.terbesar ?? null, penyebut: st?.total ?? null }, src, PD_AFF, { periode: per }),
    };
    if (kc.channel === 'tiktok') {
      const tts = b?.gmv ?? null;
      const tokped = b?.gmvTokopedia ?? null;
      const video = b?.kanal.video ?? null;
      kanal[bulan] = {
        gmvTiktokShop: nilaiBulan(kc, b, ambil.gmvToko, 'rupiah', PD_TOKO),
        gmvTokopedia: nilaiBulan(kc, b, (x) => x.gmvTokopedia, 'rupiah', { apa: 'GMV Tokopedia', dariMana: 'unggah export Tokopedia di batch TikTok' }),
        gmvGabungan: turunan(gmvChannel('tiktok', b), 'rupiah', { tiktokShop: tts, tokopedia: tokped }, b ? [b.sumber] : [], PD_TOKO, { periode: per }),
        pesananTiktokShop: nilaiBulan(kc, b, ambil.pesanan, 'hitungan', PD_TOKO),
        gmvVideo: nilaiBulan(kc, b, (x) => x.kanal.video ?? null, 'rupiah', PD_TOKO),
        kontribusiVideo: turunan(bagi(video, tts), 'persen', { pembilang: video, penyebut: tts }, b ? [b.sumber, sumberRumus(14)] : [], PD_TOKO, { periode: per }),
        gmvLive: nilaiBulan(kc, b, (x) => x.kanal.live ?? null, 'rupiah', PD_TOKO),
      };
    }
  }
  const out: Record<string, unknown> = { tanggalPotong: tanggalPotong(ctx, kc, 'toko'), kartu, tabel, affiliate };
  if (kc.channel === 'tiktok') out.tiktok = { kanal };
  return out;
}

/**
 * Catatan Wawasan Bisnis dari AM (isian `wawasan_*`, per channel). Tampil di versi klien
 * DAN internal pada slide B5 (arahan pemilik 2026-12-17, mengganti PRD §2.6.3 "internal");
 * hanya catatan, tidak pernah menggantikan angka utama. `null` bila tidak diisi.
 */
function catatanWawasan(ctx: Konteks, kc: KonteksChannel): Record<string, Nilai> | null {
  const wawasan: Record<string, Nilai> = {};
  for (const [kunci, bidang, apa] of [
    ['wawasan_penjualan_iklan', 'penjualanIklan', 'penjualan iklan'],
    ['wawasan_affiliate', 'affiliate', 'affiliate'],
  ] as const) {
    const w = isian(ctx, kunci, kc.channel);
    const t = w ? str(w.nilai) : null;
    if (w && t !== null) wawasan[bidang] = teks(t, [sumberIsian(w)], { apa: `catatan Wawasan Bisnis: ${apa}`, dariMana: `isian wawasan ${apa}` });
  }
  return Object.keys(wawasan).length > 0 ? wawasan : null;
}

// ---------------------------------------------------------------------------
// B2
// ---------------------------------------------------------------------------

export interface HasilB2 { data: Record<string, unknown>; pohon: Pohon | null }

export function slideB2(ctx: Konteks, kc: KonteksChannel, porsiBiayaPahlawan: Nilai | null): HasilB2 {
  if (kc.mode === 'brand_baru') {
    const asumsi = ctx.input.strategi.assumption.map((a) =>
      teks(a.teks, [sumberStrategi(ctx, 'D-8')], { apa: 'asumsi target', dariMana: 'Strategi D-8' }, { vis: visStrategi('D-8') }));
    const targetPeluncuran = [1, 2, 3].map((n) => {
      const t = targetStrategi(ctx, kc, 'gmv', n);
      return {
        bulan: terisi(awalBulan(bulanSiklus(ctx, n)), 'tanggal', [SUMBER_KALENDER], { apa: 'bulan', dariMana: 'periode deck' }),
        target: terisi(t, 'rupiah', [sumberStrategi(ctx, 'D-2')], { apa: 'target peluncuran', dariMana: 'Strategi D-2' }, { vis: visStrategi('D-2') }),
      };
    });
    return {
      data: { asumsi: asumsi.length > 0 ? asumsi : [perlu('teks', { apa: 'asumsi target', dariMana: 'Strategi D-8' })], targetPeluncuran },
      pohon: null,
    };
  }

  const iklan: Record<string, unknown> = {};
  for (const { bulan, b } of bulanTabel(kc, ctx)) {
    const per = b ? periodeBulan(kc, b) : null;
    const hari = b ? hariUntuk(kc, b, 'iklan') : null;
    if (kc.channel === 'shopee') {
      iklan[bulan] = {
        biaya: nilaiBulan(kc, b, ambil.biayaIklan, 'rupiah', PD_IKLAN),
        penjualan: nilaiBulan(kc, b, ambil.penjualanIklan, 'rupiah', PD_IKLAN),
        roas: roas(kc, b),
        biayaPerKlik: nilaiRasio(kc, b, ambil.biayaIklan, (x) => x.iklan?.klik ?? null, 'rupiah', 9, PD_IKLAN),
        tayanganPerHari: turunan(rataHarian(b?.iklan?.tayangan ?? null, hari), 'hitungan', { pembilang: b?.iklan?.tayangan ?? null, penyebut: hari },
          b ? [b.sumber, sumberRumus(9)] : [], PD_IKLAN, { periode: per }),
      };
    } else {
      iklan[bulan] = {
        biaya: nilaiBulan(kc, b, ambil.biayaIklan, 'rupiah', PD_IKLAN),
        pendapatanKotor: nilaiBulan(kc, b, ambil.penjualanIklan, 'rupiah', PD_IKLAN),
        roi: roas(kc, b),
        biayaPerPesanan: nilaiRasio(kc, b, ambil.biayaIklan, (x) => x.iklan?.pesanan ?? null, 'rupiah', 9, PD_IKLAN),
        biayaTerhadapGmv: nilaiRasio(kc, b, ambil.biayaIklan, ambilGmv(kc), 'persen', 9, PD_IKLAN),
      };
    }
  }

  const pohon = bangunPohon(ctx, kc);
  // Target pengunjung Strategi per kanal (dipakai QC-1).
  const pendorongPengunjung: Record<string, unknown[]> = {};
  for (const k of pohon.kanal) {
    const rows = [1, 2, 3]
      .map((n) => ({ n, v: k === 'shopee' ? targetStrategi(ctx, kc, 'pengunjung', n) : targetKanalStrategi(ctx, k, 'pengunjung', n) }))
      .filter((x) => x.v !== null)
      .map((x) => ({
        bulan: terisi(awalBulan(bulanSiklus(ctx, x.n)), 'tanggal', [SUMBER_KALENDER], { apa: 'bulan', dariMana: 'periode deck' }),
        pengunjung: terisi(x.v, 'hitungan', [sumberStrategi(ctx, 'D-2')], { apa: 'target pengunjung', dariMana: 'Strategi D-2' }, { vis: visStrategi('D-2') }),
      }));
    if (rows.length > 0) pendorongPengunjung[k] = rows;
  }

  // Rumus 12 — cek kapasitas.
  const r = rutinitas(ctx, kc);
  const kuota = [r.konten, r.kontenAffiliator].reduce<number | null>((a, n) => (n && typeof n.nilai === 'number' ? (a ?? 0) + n.nilai : a), null);
  const t1 = pohon.mentah.target[0];
  const cekKapasitas = {
    kuotaKonten: turunan(kuota, 'hitungan', { jumlah: kuota }, [sumberStrategi(ctx, 'F-2'), sumberStrategi(ctx, 'F-3')],
      { apa: 'kuota konten bulanan', dariMana: 'komitmen resource Strategi F-2/F-3' }, { vis: visGabung(visStrategi('F-2'), visStrategi('F-3')) }),
    gmvPerKonten: turunan(bagi(t1, kuota), 'rupiah', { pembilang: t1, penyebut: kuota }, [sumberRumus(12)],
      { apa: 'kuota konten bulanan', dariMana: 'komitmen resource Strategi F-2/F-3' },
      { vis: visGabung(pohon.baris[0].target.vis, visStrategi('F-2'), visStrategi('F-3')) }),
  };

  // Kandidat angka catatan penyebab: perubahan CPC sejak dua bulan sebelum baseline → berjalan.
  const cpc = (b: InputBulan | null): Nilai => nilaiRasio(kc, b, ambil.biayaIklan, (x) => x.iklan?.klik ?? null, 'rupiah', 9, PD_IKLAN);
  const kandidatPenyebab: Record<string, unknown> = {
    perubahanCpc: perubahanRasio(cpc(kc.berjalan ?? kc.baseline), cpc(kc.tiga[0]), PD_IKLAN),
    biayaBilaEfisiensiTetap: pohon.baris[0].biayaBilaEfisiensiTetap,
  };
  if (porsiBiayaPahlawan) kandidatPenyebab.porsiBiayaIklanPahlawan = porsiBiayaPahlawan;

  // Selisih target Strategi vs Plan Aktif — internal keras (§2.6.3).
  const selisihPlan: unknown[] = [];
  for (let n = 1; n <= 3; n++) {
    const p = ctx.input.plan[n - 1];
    const tPlan = p && p.status === 'Aktif' ? p.targetGmv[kc.channel] ?? null : null;
    const tStrat = pohon.mentah.target[n - 1];
    if (tPlan !== null && p && tStrat !== null && tPlan !== tStrat) {
      selisihPlan.push({
        bulan: terisi(awalBulan(bulanSiklus(ctx, n)), 'tanggal', [SUMBER_KALENDER], { apa: 'bulan', dariMana: 'periode deck' }, { vis: 'internal' }),
        targetPlan: terisi(tPlan, 'rupiah', [{ jenis: 'plan', ref: `${p.id}:target:gmv` }], { apa: 'target Plan', dariMana: 'Plan' }, { vis: 'internal' }),
        selisih: turunan(tPlan - tStrat, 'rupiah', { targetPlan: tPlan, targetStrategi: tStrat }, [{ jenis: 'plan', ref: p.id }], { apa: 'selisih', dariMana: 'Plan' }, { vis: 'internal' }),
      });
    }
  }

  const keterangan: Record<string, unknown> = {
    pertumbuhanDasar: terisi(ctx.konfig.pertumbuhan_dasar, 'persen', [sumberKonfig(ctx, 'pertumbuhan_dasar')], { apa: 'pertumbuhan dasar', dariMana: 'konfigurasi deck' }),
  };
  if (pohon.kanal.length > 1) {
    keterangan.porsiKanal = pohon.porsiKanal;
    keterangan.pembagianTarget = konstanta(pohon.pembagianTarget === 'porsi' ? PEMBAGIAN_PORSI : PEMBAGIAN_STRATEGI);
  }

  const data: Record<string, unknown> = {
    tanggalPotong: tanggalPotong(ctx, kc, 'iklan'),
    iklan,
    pohon: pohon.baris.map((x) => ({
      bulan: terisi(awalBulan(x.bulan), 'tanggal', [SUMBER_KALENDER], { apa: 'bulan', dariMana: 'periode deck' }),
      dasar: x.dasar,
      target: x.target,
      kanal: x.kanal,
      efisiensiTersirat: x.efisiensiTersirat,
    })),
    porsiIklan: pohon.porsiIklan,
    biayaDitahan: pohon.biayaDitahan,
    roasBerjalan: pohon.roasBerjalan,
    targetStrategiPendorong: { pengunjung: pendorongPengunjung },
    cekKapasitas,
    kandidatPenyebab,
    keterangan,
    catatanKaki: konstanta(CATATAN_DEFINISI_IKLAN),
  };
  if (selisihPlan.length > 0) data.selisihPlan = selisihPlan;
  return { data, pohon };
}

// ---------------------------------------------------------------------------
// B3
// ---------------------------------------------------------------------------

const RANK_PRIORITAS: Record<string, number> = { Wajib: 0, Penting: 1, 'Kalau Sempat': 2 };

function barisPlan(p: InputPlan | null, kc: KonteksChannel): InputPlan['baris'] {
  if (p === null) return [];
  return p.baris
    .filter((r) => channelDariStrategi(r.channel) === kc.channel && r.visibilitas === 'Bagikan ke Klien' && r.aksi.trim() !== '')
    .sort((a, b) => (RANK_PRIORITAS[a.prioritas] ?? 9) - (RANK_PRIORITAS[b.prioritas] ?? 9) || a.id - b.id);
}

function pilarChannel(ctx: Konteks, kc: KonteksChannel): Konteks['input']['strategi']['pillar'] {
  return ctx.input.strategi.pillar
    .filter((p) => p.jenis !== 'tidak_dikerjakan' && p.aksi.trim() !== '' && (p.channel === null || channelDariStrategi(p.channel) === kc.channel))
    .sort((a, b) => a.urutan - b.urutan);
}

export function slideB3(ctx: Konteks, kc: KonteksChannel, pohon: Pohon | null): Record<string, unknown> {
  const s = ctx.input.strategi;
  const fase = [...s.fase].sort((a, b) => a.urutan - b.urutan);
  const pilar = pilarChannel(ctx, kc);
  const daftar = [1, 2, 3].map((n) => {
    const p = ctx.input.plan[n - 1] ?? null;
    const aksi: Nilai[] = barisPlan(p, kc).slice(0, 3).map((r) =>
      teks(r.aksi, [{ jenis: 'plan', ref: `${p?.id}:row:${r.id}` }], { apa: 'aksi', dariMana: 'Plan' }));
    for (const pl of pilar) {
      if (aksi.length >= 3) break;
      aksi.push(usulan(pl.aksi, 'teks', [sumberStrategi(ctx, 'E-3')], { apa: 'aksi', dariMana: 'Strategi E-3' }, { vis: visStrategi('E-3') }));
    }
    const f = fase[n - 1];
    const target = pohon?.baris[n - 1]?.target;
    return {
      bulan: terisi(awalBulan(bulanSiklus(ctx, n)), 'tanggal', [SUMBER_KALENDER], { apa: 'bulan', dariMana: 'periode deck' }),
      nama: teks(f?.nama, [sumberStrategi(ctx, 'G-1')], { apa: `nama fase ${n}`, dariMana: 'Strategi G-1' }, { vis: visStrategi('G-1') }),
      aksi: aksi.length > 0 ? aksi : [perlu('teks', { apa: 'aksi fase', dariMana: 'baris Plan atau pilar Strategi E-3' })],
      angkaHasil: target ?? terisi(targetStrategi(ctx, kc, 'gmv', n), 'rupiah', [sumberStrategi(ctx, 'D-2')], { apa: 'target GMV', dariMana: 'Strategi D-2' }, { vis: visStrategi('D-2') }),
    };
  });
  return {
    fase: daftar,
    syaratNaikFase: fase.slice(0, 2).map((f, i) =>
      teks(f.kriteriaLulus, [sumberStrategi(ctx, 'G-1')], { apa: `syarat lulus fase ${i + 1}`, dariMana: 'Strategi G-1' }, { vis: visStrategi('G-1') })),
    prinsipEksekusi: teks(s.urutanEksekusiAlasan, [sumberStrategi(ctx, 'E-13')], { apa: 'prinsip eksekusi', dariMana: 'Strategi E-13' }, { vis: visStrategi('E-13') }),
    definisiBerhasil: {
      d30: teks(s.definisiBerhasil.d30, [sumberStrategi(ctx, 'D-5')], { apa: 'definisi berhasil 30 hari', dariMana: 'Strategi D-5' }, { vis: 'internal' }),
      d60: teks(s.definisiBerhasil.d60, [sumberStrategi(ctx, 'D-5')], { apa: 'definisi berhasil 60 hari', dariMana: 'Strategi D-5' }, { vis: 'internal' }),
      d90: teks(s.definisiBerhasil.d90, [sumberStrategi(ctx, 'D-5')], { apa: 'definisi berhasil 90 hari', dariMana: 'Strategi D-5' }, { vis: 'internal' }),
    },
  };
}

// ---------------------------------------------------------------------------
// B4
// ---------------------------------------------------------------------------

export function potongAktivitas(s: string): string {
  return s.length > BATAS_AKTIVITAS_B4 ? `${s.slice(0, BATAS_AKTIVITAS_B4)}…` : s;
}

export function slideB4(ctx: Konteks, kc: KonteksChannel): Record<string, unknown> {
  const mulaiSiklus = ctx.input.periode.mulai;
  const pilar = pilarChannel(ctx, kc);
  const minggu = Array.from({ length: 13 }, (_, i) => {
    const k = i + 1;
    const mulai = tambahHari(mulaiSiklus, 7 * (k - 1));
    const akhir = tambahHari(mulai, 6);
    let aktivitas: Nilai | null = null;
    let pic: Nilai | null = null;
    for (const p of ctx.input.plan) {
      if (p === null || mulai < p.mulai || mulai > p.selesai) continue;
      const w1 = Math.floor(selisihHari(p.mulai, mulai) / 7) + 1;
      const w2 = Math.floor(selisihHari(p.mulai, akhir) / 7) + 1;
      const r = barisPlan(p, kc).find((x) => x.mingguSasaran.some((w) => w >= w1 && w <= w2));
      if (r) {
        aktivitas = teks(potongAktivitas(r.aksi), [{ jenis: 'plan', ref: `${p.id}:row:${r.id}` }], { apa: 'aktivitas', dariMana: 'Plan' });
        pic = teks(r.divisiPic, [{ jenis: 'plan', ref: `${p.id}:row:${r.id}` }], { apa: 'PIC', dariMana: 'Plan' });
      }
      break;
    }
    if (aktivitas === null) {
      // Fase berjalan = bulan siklus yang memuat minggu ini.
      const n = Math.min(3, Math.max(1, Math.floor(selisihHari(mulaiSiklus, mulai) / 30) + 1));
      const pl = pilar.length > 0 ? pilar[(n - 1) % pilar.length] : null;
      aktivitas = usulan(pl ? potongAktivitas(pl.aksi) : null, 'teks', [sumberStrategi(ctx, 'E-3')],
        { apa: 'aktivitas minggu ini', dariMana: 'baris Plan dengan minggu sasaran' }, { vis: visStrategi('E-3') });
      pic = usulan(pl ? PILAR_TO_DIVISI[pl.jenis] ?? null : null, 'teks', [sumberStrategi(ctx, 'E-3')],
        { apa: 'PIC', dariMana: 'baris Plan' }, { vis: visStrategi('E-3') });
    }
    const tanggalBesar = ctx.input.strategi.tanggalBesar
      .filter((t) => t.tanggal >= mulai && t.tanggal <= akhir)
      .map((t) => teks(t.nama, [sumberStrategi(ctx, 'G-2')], { apa: 'tanggal besar', dariMana: 'Strategi G-2' }, { vis: visStrategi('G-2') }));
    return {
      no: terisi(k, 'hitungan', [SUMBER_KALENDER], { apa: 'nomor minggu', dariMana: 'mesin' }),
      mulai: terisi(mulai, 'tanggal', [SUMBER_KALENDER], { apa: 'tanggal mulai', dariMana: 'mesin' }),
      aktivitas,
      pic,
      tanggalBesar,
    };
  });
  return { minggu, rutinitasBulanan: rutinitas(ctx, kc) };
}

// ---------------------------------------------------------------------------
// B5
// ---------------------------------------------------------------------------

export function adaMargin(ctx: Konteks, kc: KonteksChannel): boolean {
  if (ctx.input.strategi.marginKotorPersen !== null) return true;
  return kc.strategi.some((c) => c.topSku.some((t) => t.marginPersen !== null));
}

export function slideB5(ctx: Konteks, kc: KonteksChannel, pohon: Pohon | null): Record<string, unknown> {
  const base = kc.baseline;
  const papan: { metrik: string; kolom: Record<string, Nilai> }[] = [];
  const kolomBulan = (f: (n: number) => Nilai | null): Record<string, Nilai> => {
    const out: Record<string, Nilai> = {};
    for (let n = 1; n <= 3; n++) {
      const v = f(n);
      if (v) out[`bulan${n}`] = v;
    }
    return out;
  };
  papan.push({
    metrik: 'gmv',
    kolom: { baseline: nilaiBulan(kc, base, ambilGmv(kc), 'rupiah', PD_TOKO), ...kolomBulan((n) => pohon?.baris[n - 1].target ?? null) },
  });
  if (pohon) {
    // Pengunjung per kanal; kanal tanpa pendorong tidak dipasang di papan (QC-1 yang menilainya).
    for (const k of pohon.kanal) {
      const kol = kolomBulan((n) => {
        const v = pohon.baris[n - 1].kanal[k]?.pengunjungPerlu;
        return v && v.status !== 'perlu_data' ? v : null;
      });
      if (Object.keys(kol).length === 0) continue;
      const fBase = k === 'tokopedia' ? (b: InputBulan) => b.pengunjungTokopedia : ambil.pengunjung;
      papan.push({
        metrik: pohon.kanal.length > 1 ? `pengunjung:${k}` : 'pengunjung',
        kolom: { baseline: nilaiBulan(kc, base, fBase, 'hitungan', { apa: `pengunjung ${LABEL_KANAL[k]}`, dariMana: 'unggah Analitik Toko' }), ...kol },
      });
    }
    papan.push({
      metrik: kc.channel === 'shopee' ? 'roas' : 'roi',
      kolom: { baseline: roas(kc, base), ...kolomBulan((n) => pohon.baris[n - 1].efisiensiTersirat) },
    });
  }
  // Pendorong hanya dipasang bila angkanya ada; papan wajib tidak diisi baris kosong.
  const aff = nilaiPerHari(kc, base, ambil.gmvAffiliate, 'affiliate', 'rupiah', PD_AFF);
  if (aff.status !== 'perlu_data') papan.push({ metrik: 'gmvAffiliatePerHari', kolom: { baseline: aff } });
  if (pohon && papan.length < 5) {
    // Baris biaya iklan = angka rencana anggaran → ikut F-1 (keputusan 2026-11-26 m22-efisiensi-tersirat-lepas-f1).
    papan.push({ metrik: 'biayaIklan', kolom: { baseline: nilaiBulan(kc, base, ambil.biayaIklan, 'rupiah', PD_IKLAN, visStrategi('F-1')), ...kolomBulan(() => denganVis(pohon.biayaDitahan, visStrategi('F-1'))) } });
  }
  for (const m of ['jumlah_video', 'jam_live', 'affiliate_aktif'] as const) {
    if (papan.length >= 5) break;
    const kol = kolomBulan((n) => {
      const v = targetStrategi(ctx, kc, m, n);
      return v === null ? null : terisi(v, m === 'jam_live' ? 'hari' : 'hitungan', [sumberStrategi(ctx, 'D-2')], { apa: m, dariMana: 'Strategi D-2' }, { vis: visStrategi('D-2') });
    });
    if (Object.keys(kol).length > 0) papan.push({ metrik: m, kolom: kol });
  }

  const risiko = ctx.input.strategi.risk
    .filter((r) => r.channel === null || channelDariStrategi(r.channel) === kc.channel)
    .sort((a, b) => b.kemungkinan - a.kemungkinan || a.urutan - b.urutan)
    .slice(0, 3)
    .map((r) => ({
      judul: teks(r.risiko, [sumberStrategi(ctx, 'H-1')], { apa: 'risiko', dariMana: 'Strategi H-1' }, { vis: visStrategi('H-1') }),
      pemilik: teks(r.pic, [sumberStrategi(ctx, 'H-1')], { apa: 'pemilik risiko', dariMana: 'Strategi H-1' }, { vis: visStrategi('H-1') }),
      pencegahan: teks(r.mitigasi, [sumberStrategi(ctx, 'H-1')], { apa: 'pencegahan', dariMana: 'Strategi H-1' }, { vis: visStrategi('H-1') }),
    }));

  const catatan = [konstanta(CATATAN_TARGET)];
  if (pohon && !adaMargin(ctx, kc)) catatan.push(konstanta(CATATAN_ROAS_TANPA_MARGIN));
  const wawasan = catatanWawasan(ctx, kc);
  return { tanggalPotong: tanggalPotong(ctx, kc, 'toko'), papan, risiko, catatanTarget: catatan, ...(wawasan ? { catatanWawasan: wawasan } : {}) };
}

// ---------------------------------------------------------------------------
// B6
// ---------------------------------------------------------------------------

/** B6 hanya bila bulan berjalan ⊂ siklus (K15). */
export function b6Dibangun(ctx: Konteks, kc: KonteksChannel): boolean {
  const j = ctx.bulan.berjalan;
  if (j === null || kc.mode !== 'lengkap' || kc.berjalan === null) return false;
  return awalBulan(j) >= ctx.input.periode.mulai && akhirBulan(j) <= ctx.input.periode.akhir;
}

export function slideB6(ctx: Konteks, kc: KonteksChannel): Record<string, unknown> {
  const jalan = kc.berjalan as InputBulan;
  const base = kc.baseline;
  const bulan = jalan.bulan;
  const hariBulan = hariDalamBulan(bulan);
  const hari = hariToko(jalan);
  const per = periodeBulan(kc, jalan);
  const gmv = gmvChannel(kc.channel, jalan);

  // Target: Plan yang memuat bulan berjalan (Aktif), selain itu Strategi bulan itu.
  const n = (Number(bulan.slice(0, 4)) - Number(ctx.input.periode.mulai.slice(0, 4))) * 12 + Number(bulan.slice(5, 7)) - Number(ctx.input.periode.mulai.slice(5, 7)) + 1;
  const plan = ctx.input.plan.find((p) => p !== null && p.status === 'Aktif' && p.mulai <= awalBulan(bulan) && p.selesai >= awalBulan(bulan)) ?? null;
  const tPlan = plan?.targetGmv[kc.channel] ?? null;
  const target = tPlan !== null && plan
    ? terisi(tPlan, 'rupiah', [{ jenis: 'plan', ref: `${plan.id}:target:gmv` }], { apa: 'target bulan ini', dariMana: 'Plan' })
    : terisi(targetStrategi(ctx, kc, 'gmv', n), 'rupiah', [sumberStrategi(ctx, 'D-2')], { apa: 'target bulan ini', dariMana: 'Strategi D-2' }, { vis: visStrategi('D-2') });
  const tVal = typeof target.nilai === 'number' ? target.nilai : null;

  const rata = rataHarian(gmv, hari);
  const proy = proyeksi(rata, hariBulan);
  const sJ: Sumber[] = [jalan.sumber];
  const nProy = turunan(proy, 'rupiah', { pembilang: gmv, penyebut: hari, pengali: hariBulan }, [...sJ, sumberRumus(3)], PD_TOKO, { periode: per });
  const rasio = bagi(proy, tVal);
  const nPersen = turunan(rasio, 'persen', { pembilang: proy, penyebut: tVal }, [...sJ, ...target.sumber, sumberRumus(5)], { apa: 'target bulan ini', dariMana: 'Strategi D-2 atau Plan' }, { periode: per, vis: target.vis });
  const st = statusTarget(rasio, ctx.konfig);
  const nStatus: Nilai = st === null
    ? perlu('teks', { apa: 'status target', dariMana: 'target bulan ini' }, [], { vis: target.vis })
    : { nilai: st, satuan: 'teks', status: 'turunan', sumber: [sumberRumus(5)], periode: per, vis: target.vis, komponen: { rasio: rasio as number, aman: ctx.konfig.status_aman, berisiko: ctx.konfig.status_berisiko } };

  const laju = lajuDibutuhkan(tVal, gmv, hariBulan, hari);
  const nLaju = turunan(laju, 'rupiah', { target: tVal, realisasi: gmv, sisaHari: hariBulan - hari }, [...sJ, sumberRumus(4)], { apa: 'laju dibutuhkan', dariMana: 'target bulan ini' }, { periode: per, vis: target.vis });
  const nKelipatan = turunan(bagi(laju, rata), 'rasio', { pembilang: laju, penyebut: rata }, [...sJ, sumberRumus(4)], { apa: 'laju dibutuhkan', dariMana: 'target bulan ini' }, { periode: per, vis: target.vis });

  const perHari = (f: (b: InputBulan) => number | null, s: 'toko' | 'iklan' | 'affiliate', satuan: 'rupiah' | 'hitungan', pd: typeof PD_TOKO, vis: Nilai['vis'] = 'klien') => ({
    pembanding: nilaiPerHari(kc, base, f, s, satuan, pd, vis),
    berjalan: nilaiPerHari(kc, jalan, f, s, satuan, pd, vis),
    perubahan: perubahanHarian(kc, jalan, base, f, s, pd, vis),
  });
  const rb = roas(kc, base);
  const rj = roas(kc, jalan);

  const isi = isian(ctx, 'tindakan_b6', kc.channel);
  const tindakan = isi && asArray<unknown>(isi.nilai).length > 0
    ? asArray<unknown>(isi.nilai).slice(0, 3).map((t) => {
      const o = asObj(t) ?? {};
      const tgl = str(o.tanggal);
      return {
        aksi: usulan(str(o.aksi), 'teks', [sumberIsian(isi)], { apa: 'tindakan', dariMana: 'isian tindakan' }),
        pic: usulan(str(o.pic), 'teks', [sumberIsian(isi)], { apa: 'PIC tindakan', dariMana: 'isian tindakan' }),
        tanggal: usulan(tgl !== null && RE_ISO_TANGGAL.test(tgl) ? tgl : null, 'tanggal', [sumberIsian(isi)], { apa: 'tanggal tindakan', dariMana: 'isian tindakan' }),
      };
    })
    : [{ aksi: perlu('teks', { apa: 'tiga tindakan dengan PIC dan tanggal', dariMana: 'isian tindakan bulan ini' }) }];

  return {
    tanggalPotong: tanggalPotong(ctx, kc, 'toko'),
    judulRentang: { mulai: terisi(per.mulai, 'tanggal', sJ, PD_TOKO), selesai: terisi(per.selesai, 'tanggal', sJ, PD_TOKO) },
    kartu: { realisasi: terisi(gmv, 'rupiah', sJ, PD_TOKO, { periode: per }), proyeksi: nProy, persenTarget: nPersen, status: nStatus },
    target,
    perHari: {
      gmv: perHari(ambilGmv(kc), 'toko', 'rupiah', PD_TOKO),
      pengunjung: perHari(ambil.pengunjung, 'toko', 'hitungan', PD_TOKO),
      pesanan: perHari(ambil.pesanan, 'toko', 'hitungan', PD_TOKO),
      gmvAffiliate: perHari(ambil.gmvAffiliate, 'affiliate', 'rupiah', PD_AFF),
      biayaIklan: perHari(ambil.biayaIklan, 'iklan', 'rupiah', PD_IKLAN),
      roas: { pembanding: rb, berjalan: rj, perubahan: perubahanRasio(rj, rb, PD_IKLAN) },
    },
    tindakan,
    laju: { perHari: nLaju, kelipatan: nKelipatan },
  };
}
