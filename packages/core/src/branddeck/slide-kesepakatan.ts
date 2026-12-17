/**
 * M22 — slide KESEPAKATAN (PRD §2.5 C1, C2).
 */
import {
  channelDariStrategi,
  isian,
  RE_ISO_TANGGAL,
  asArray,
  asObj,
  str,
  sumberIsian,
  sumberStrategi,
  visStrategi,
  type Konteks,
} from './konteks';
import { kunciKewajibanAset, kunciKewajibanKetergantungan, labelAsetKlien, petaTanggalKewajiban } from './isian';
import { konstanta, perlu, terisi, teks, turunan, usulan } from './nilai';
import { denganVis } from './pohon';
import { tambahHari } from './rumus';
import { rutinitas } from './slide-channel';
import type { Nilai } from './types';

export const CATATAN_USULAN_C1 = 'Tanggal dan angka anggaran di atas adalah usulan. Keduanya dikunci bersama Anda sebelum roadmap berjalan.';
export const MASA_BERLAKU = 'Dokumen ini berlaku tiga bulan sejak dibuat. Target adalah sasaran kerja, bukan jaminan hasil.';

export interface KewajibanKlien { item: Nilai; tanggal: Nilai; pemilik: Nilai }

export function kewajibanKlien(ctx: Konteks): KewajibanKlien[] {
  const s = ctx.input.strategi;
  const out: KewajibanKlien[] = [];
  const pemilikKlien = (x: string | null, f: string): Nilai =>
    teks(x ?? 'Klien', [sumberStrategi(ctx, f)], { apa: 'pemilik', dariMana: `Strategi ${f}` }, { vis: visStrategi(f) });
  for (const p of s.prasyarat) {
    out.push({
      item: teks(p.item, [sumberStrategi(ctx, 'C-7')], { apa: 'kewajiban klien', dariMana: 'Strategi C-7' }, { vis: visStrategi('C-7') }),
      tanggal: terisi(p.deadline, 'tanggal', [sumberStrategi(ctx, 'C-7')], { apa: 'tanggal kewajiban klien', dariMana: 'Strategi C-7' }, { vis: visStrategi('C-7') }),
      pemilik: pemilikKlien(p.picKlien, 'C-7'),
    });
  }
  const it = isian(ctx, 'tanggal_kewajiban', null);
  // Kunci stabil (`e12:<id>` / `a14:<kode>`), bentuk lama `ketergantungan_id` tetap terbaca.
  const tgl = petaTanggalKewajiban(it?.nilai);
  const tanggalIsian = (kunci: string): Nilai => {
    const t = tgl.get(kunci) ?? null;
    return usulan(t, 'tanggal', it && t !== null ? [sumberIsian(it)] : [],
      { apa: 'tanggal kewajiban klien', dariMana: 'isian tanggal kewajiban' });
  };
  for (const k of s.ketergantungan) {
    const tanggal = k.kapan !== null && RE_ISO_TANGGAL.test(k.kapan)
      ? terisi(k.kapan, 'tanggal', [sumberStrategi(ctx, 'E-12')], { apa: 'tanggal kewajiban klien', dariMana: 'Strategi E-12' }, { vis: visStrategi('E-12') })
      : tanggalIsian(kunciKewajibanKetergantungan(k.id));
    out.push({
      item: teks(k.item, [sumberStrategi(ctx, 'E-12')], { apa: 'kewajiban klien', dariMana: 'Strategi E-12' }, { vis: visStrategi('E-12') }),
      tanggal,
      pemilik: pemilikKlien(null, 'E-12'),
    });
  }
  for (const a of [...new Set(s.asetDariKlien)]) {
    out.push({
      item: teks(labelAsetKlien(a), [sumberStrategi(ctx, 'A-14')], { apa: 'aset dari klien', dariMana: 'Strategi A-14' }, { vis: visStrategi('A-14') }),
      tanggal: tanggalIsian(kunciKewajibanAset(a)),
      pemilik: pemilikKlien(null, 'A-14'),
    });
  }
  return out;
}

/** Tiga kewajiban bertanggal terdekat (A1 kebutuhanKlien). */
export function kebutuhanTerdekat(k: KewajibanKlien[]): { item: Nilai; tanggal: Nilai }[] {
  return k
    .filter((x) => typeof x.tanggal.nilai === 'string')
    .sort((a, b) => String(a.tanggal.nilai).localeCompare(String(b.tanggal.nilai)))
    .slice(0, 3)
    .map((x) => ({ item: x.item, tanggal: x.tanggal }));
}

export function slideC1(ctx: Konteks, kewajiban: KewajibanKlien[], biayaPohon: Map<string, Nilai>): Record<string, unknown> {
  const s = ctx.input.strategi;
  const kuotaMea: Record<string, unknown> = {};
  const anggaranIklan: Record<string, unknown> = {};
  for (const kc of ctx.channels) {
    kuotaMea[kc.channel] = rutinitas(ctx, kc);
    const budget = s.resource.filter((r) => r.jenis === 'budget_iklan' && channelDariStrategi(r.channel) === kc.channel);
    // Tanpa baris `budget_iklan` = MEA tidak memegang anggaran iklan channel ini
    // (`kelolaIklan: 'tidak'` di kuota), bukan data kosong.
    const row: Record<string, unknown> = {};
    if (budget.length > 0) {
      const total = budget.reduce((a, r) => a + (r.nilai ?? 0), 0);
      row.perBulan = terisi(total, 'rupiah', [sumberStrategi(ctx, 'F-1')], { apa: 'anggaran iklan per bulan', dariMana: 'Strategi F-1' }, { vis: visStrategi('F-1') });
    }
    const bp = biayaPohon.get(kc.channel);
    // Butir anggaran C1 ikut F-1 walau angkanya realisasi iklan.
    if (bp) row.biayaDitahan = denganVis(bp, visStrategi('F-1'));
    anggaranIklan[kc.channel] = row;
  }
  const jam = s.slaKlienJam;
  return {
    kuotaMea,
    kewajibanKlien: kewajiban.length > 0 ? kewajiban : [{ item: perlu('teks', { apa: 'kewajiban klien', dariMana: 'Strategi C-7 / E-12' }) }],
    anggaranIklan,
    batasPersetujuanKonten: turunan(jam === null ? null : Math.ceil(jam / 8), 'hari', { jam: jam ?? null, jamPerHari: 8 }, [sumberStrategi(ctx, 'A-13')],
      { apa: 'SLA persetujuan konten', dariMana: 'Strategi A-13' }, { vis: visStrategi('A-13') }),
    catatanUsulan: konstanta(CATATAN_USULAN_C1),
  };
}

export function slideC2(ctx: Konteks): Record<string, unknown> {
  const s = ctx.input.strategi;
  const g3 = (v: string | null, apa: string): Nilai => teks(v, [sumberStrategi(ctx, 'G-3')], { apa, dariMana: 'Strategi G-3' }, { vis: visStrategi('G-3') });
  const ls = isian(ctx, 'langkah_berikutnya', null);
  // Isian lama yang bukan daftar (teks bebas) diperlakukan kosong — tetap ditandai, bukan hilang diam-diam.
  const langkah = ls && asArray<unknown>(ls.nilai).length > 0
    ? asArray<unknown>(ls.nilai).slice(0, 3).map((x) => {
      const o = asObj(x) ?? {};
      const t = str(o.tanggal);
      return {
        langkah: usulan(str(o.langkah), 'teks', [sumberIsian(ls)], { apa: 'langkah berikutnya', dariMana: 'isian langkah berikutnya' }),
        tanggal: usulan(t !== null && RE_ISO_TANGGAL.test(t) ? t : null, 'tanggal', [sumberIsian(ls)], { apa: 'tanggal langkah', dariMana: 'isian langkah berikutnya' }),
      };
    })
    : [{ langkah: perlu('teks', { apa: 'tiga langkah berikutnya dengan tanggal', dariMana: 'isian langkah berikutnya' }) }];
  return {
    ritme: [
      { kegiatan: konstanta('Laporan mingguan'), kapan: g3(s.reviewKlienFrekuensi, 'frekuensi laporan'), bahan: konstanta('Ringkasan performa toko dan iklan') },
      { kegiatan: konstanta('Review bulanan'), kapan: g3(s.reviewKlienFormat, 'format review'), bahan: konstanta('Evaluasi berjalan per channel') },
      { kegiatan: konstanta('Update payday dan twin date'), kapan: konstanta('Sebelum tiap tanggal kembar dan tanggal gajian'), bahan: konstanta('Rencana promo dan stok') },
      {
        kegiatan: konstanta('Tinjau ulang dokumen'),
        kapan: terisi(tambahHari(ctx.input.periode.akhir, 1), 'tanggal', [{ jenis: 'rumus', ref: 'periode-akhir+1' }], { apa: 'tanggal tinjau ulang', dariMana: 'periode deck' }),
        bahan: konstanta('Analisis dan roadmap siklus berikutnya'),
      },
    ],
    masaBerlaku: konstanta(MASA_BERLAKU),
    langkahBerikutnya: langkah,
  };
}
