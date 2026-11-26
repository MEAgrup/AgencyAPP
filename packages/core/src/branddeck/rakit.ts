/**
 * M22 — perakit deck: input terstruktur → payload `cdps.branddeck.v1` + narasi
 * revisi 0 + QC (PRD §2.2, §2.5, §2.9, §3).
 *
 * Deterministik (§6.8.4): input yang sama menghasilkan payload yang sama persis,
 * kecuali `meta.dirakitPada` yang memang disalin dari input. Tidak ada jam
 * dinding, tidak ada acak, tidak ada I/O.
 */
import { bangunKonteks, channelTerbesar, type Konteks } from './konteks';
import { kumpulkanTanda } from './nilai';
import { narasiRevisi0, slotSlide } from './narasi';
import { MSG_TANPA_CHANNEL } from './pesan';
import type { Pohon } from './pohon';
import { jalankanQc } from './qc';
import { selisihHari } from './rumus';
import {
  hargaPahlawan,
  kandidatTemuan,
  slideA1,
  slideA2,
  slideA3,
  slideA4,
  slideA5,
  slideA6,
  slideS0,
  slideT,
} from './slide-analisis';
import { b6Dibangun, slideB1, slideB2, slideB3, slideB4, slideB5, slideB6 } from './slide-channel';
import { kebutuhanTerdekat, kewajibanKlien, slideC1, slideC2 } from './slide-kesepakatan';
import {
  MESIN_VERSI,
  SCHEMA,
  SLIDE_WAJIB,
  type BrandDeckInput,
  type BrandDeckPayload,
  type BrandDeckSlide,
  type Channel,
  type HasilRakit,
  type KodeSlide,
  type ModeDeck,
  type Nilai,
  type QcHasil,
} from './types';

function slide(kode: KodeSlide, channel: Channel | null, data: Record<string, unknown>): BrandDeckSlide {
  const s: BrandDeckSlide = { kode, channel, wajib: SLIDE_WAJIB.includes(kode), data, narasiSlot: [], tanda: kumpulkanTanda(data) };
  s.narasiSlot = slotSlide(s);
  return s;
}

/** QC-10 — dihitung dari input karena status batch tidak tersimpan di payload. */
function qc10(ctx: Konteks): QcHasil[] {
  const out: QcHasil[] = [];
  const tglRakit = ctx.input.dirakitPada.slice(0, 10);
  for (const kc of ctx.channels) {
    if (kc.mode !== 'lengkap' || !kc.pdt) continue;
    const potong = kc.pdt.tanggalPotong.toko;
    const umur = potong ? selisihHari(potong, tglRakit) : null;
    if (!kc.pdt.batchTerbaruVerified) {
      out.push({ id: 'QC-10', hasil: 'peringatan', field: [`meta.sumberPdt.${kc.channel}`], pesan: `data ${kc.channel} terbaru belum terverifikasi` });
    }
    if (umur !== null && umur > ctx.konfig.qc_umur_data_maks_hari) {
      out.push({ id: 'QC-10', hasil: 'peringatan', field: [`meta.tanggalPotong.${kc.channel}.toko`], pesan: `data ${kc.channel} berumur ${umur} hari` });
    }
  }
  return out;
}

export function rakitBrandDeck(input: BrandDeckInput): HasilRakit {
  if (input.channel.length === 0) throw new Error(MSG_TANPA_CHANNEL);
  const ctx = bangunKonteks(input);
  const s = input.strategi;

  // Bagian B lebih dulu: pohon target dibutuhkan T, A1, dan C1.
  const pohon = new Map<Channel, Pohon>();
  const bagianB: BrandDeckSlide[] = [];
  const b6: BrandDeckSlide[] = [];
  const strukturVarian: string[] = [];
  const a3 = input.jenis === 'penuh' ? slideA3(ctx) : null;

  for (const kc of ctx.channels) {
    const ch = kc.channel;
    for (const x of kc.seragam.dikecualikan) strukturVarian.push(`${x}_berjalan_tidak_dipakai:${ch}`);
    if (kc.seragam.tokoBelumDipotong) strukturVarian.push(`toko_belum_dipotong:${ch}`);
    if (b6Dibangun(ctx, kc)) b6.push(slide('B6', ch, slideB6(ctx, kc)));
    else strukturVarian.push(`B6_tidak_dibangun:${ch}`);
    if (input.jenis !== 'penuh') continue;
    if (kc.mode === 'lengkap') bagianB.push(slide('B1', ch, slideB1(ctx, kc)));
    else strukturVarian.push(`B1_tidak_dibangun:${ch}`);
    const b2 = slideB2(ctx, kc, a3 && a3.channel === ch ? a3.porsiBiayaIklanPahlawan : null);
    if (b2.pohon) pohon.set(ch, b2.pohon);
    bagianB.push(slide('B2', ch, b2.data));
    bagianB.push(slide('B3', ch, slideB3(ctx, kc, b2.pohon)));
    bagianB.push(slide('B4', ch, slideB4(ctx, kc)));
    bagianB.push(slide('B5', ch, slideB5(ctx, kc, b2.pohon)));
    const last = b6[b6.length - 1];
    if (last && last.channel === ch) bagianB.push(b6.pop() as BrandDeckSlide);
  }

  const slides: BrandDeckSlide[] = [slide('S0', null, slideS0(ctx))];
  let temuanJenis: ReturnType<typeof kandidatTemuan>[number]['jenis'][] = [];
  if (input.jenis === 'penuh' && a3) {
    const kewajiban = kewajibanKlien(ctx);
    const temuan = kandidatTemuan(ctx);
    temuanJenis = temuan.map((t) => t.jenis);
    const terbesar = channelTerbesar(ctx);
    const pT = terbesar && pohon.has(terbesar.channel) ? { channel: terbesar.channel, pohon: pohon.get(terbesar.channel) as Pohon } : null;
    const a4 = slideA4(ctx, hargaPahlawan(ctx, a3));
    const adaBrandBaru = ctx.channels.some((c) => c.mode === 'brand_baru');
    const biayaPohon = new Map<string, Nilai>([...pohon].map(([c, p]) => [c, p.biayaDitahan] as const));

    slides.push(slide('A1', null, slideA1(ctx, temuan, pohon, kebutuhanTerdekat(kewajiban))));
    slides.push(slide('A2', null, slideA2(ctx)));
    slides.push(slide('A3', null, a3.data));
    if (adaBrandBaru) {
      // K18: brand baru → dua slide (pasar dan kompetitor).
      slides.push(slide('A4', null, a4.pasar));
      slides.push(slide('A4b', null, a4.kompetitor));
      strukturVarian.push('A4_dua_slide:brand_baru');
    } else {
      slides.push(slide('A4', null, { ...a4.pasar, ...a4.kompetitor }));
    }
    slides.push(slide('A5', null, slideA5(ctx, a3.channel)));
    slides.push(slide('A6', null, slideA6(ctx)));
    slides.push(slide('T', null, slideT(ctx, pT)));
    slides.push(...bagianB);
    slides.push(slide('C1', null, slideC1(ctx, kewajiban, biayaPohon)));
    slides.push(slide('C2', null, slideC2(ctx)));
  } else {
    slides.push(...b6);
  }

  const modes = ctx.channels.map((c) => c.mode);
  const mode: ModeDeck = modes.every((m) => m === 'lengkap') ? 'lengkap' : modes.every((m) => m === 'brand_baru') ? 'brand_baru' : 'campuran';

  const tanggalPotong: BrandDeckPayload['meta']['tanggalPotong'] = {};
  const sumberPdt: BrandDeckPayload['meta']['sumberPdt'] = {};
  for (const kc of ctx.channels) {
    if (!kc.pdt) continue;
    tanggalPotong[kc.channel] = { ...kc.pdt.tanggalPotong };
    const m: Record<string, string> = {};
    for (const b of [...kc.pdt.bulan].sort((a, b) => a.bulan.localeCompare(b.bulan))) m[b.bulan] = `${b.sumber.jenis}:${b.sumber.ref}`;
    sumberPdt[kc.channel] = m;
  }

  const payload: BrandDeckPayload = {
    schema: SCHEMA,
    meta: {
      deckId: input.deckId,
      kirimanJenis: input.jenis,
      mode,
      strukturVarian,
      klien: { clientId: input.klien.clientId, namaBrand: s.namaBrand ?? input.klien.toko, toko: input.klien.toko },
      kontrakId: input.kontrakId,
      strategi: { id: s.id, versiNo: s.versiNo, status: s.status, disetujuiPada: s.disetujuiPada },
      planIds: [0, 1, 2].map((i) => input.plan[i]?.id ?? null),
      channel: [...input.channel],
      periode: { ...input.periode },
      bulan: { baseline: ctx.bulan.baseline, tigaBulan: [...ctx.bulan.tigaBulan], berjalan: ctx.bulan.berjalan },
      tanggalPotong,
      sumberPdt,
      visibilitasStrategi: { ...s.visibilitas },
      konfigVersi: input.konfig.versi,
      mesinVersi: MESIN_VERSI,
      dirakitPada: input.dirakitPada,
    },
    slides,
    qc: [],
  };
  const narasi = narasiRevisi0(payload, temuanJenis);
  payload.qc = jalankanQc(payload, narasi, { toleransi: ctx.konfig.qc_toleransi_pendorong, qc10: qc10(ctx) });
  return { payload, narasi };
}
