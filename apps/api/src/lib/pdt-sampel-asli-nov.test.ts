/**
 * Verifikasi parser Laporan PDT terhadap SAMPEL ASLI tim assessment (2026-11-12: Meta CPAS,
 * AMS Afiliasi Kreator + Produk, Shopee Video Overview) — diperkecil & dianonimkan di
 * `pdt-sampel-asli-nov.fixture.ts`. Keputusan: `docs/decisions/2026-11-13-pdt-video-penonton-efektif-sampel-asli.md`.
 *
 * Tiga lapis, semuanya memakai kode ASLI (bukan reimplementasi):
 *  1. Dekode + deteksi lewat pipeline server (`parsePdtZipEntries`: `XLSX.read` → `detectPdtModuleAntarSheet`)
 *     atas BYTES berkas (CSV ber-BOM ditulis apa adanya, XLSX bersel numerik).
 *  2. Gerbang header yang sama dengan `bangunSatuPreviewBerkas` (`@cdps/domain` `pdt.ts`):
 *     `temukanBarisHeader` → `validasiKolomWajib`/`validasiKolomOpsional` (+ alias) → `turunkanParseStatus`.
 *  3. Ekstraktor fakta (`ekstrakBarisMetaAds`, `ekstrakBarisKreatorShopeeAmsAfiliasi`,
 *     `ekstrakBarisShopeeAmsProduk`, `ekstrakVideoPeriodeShopee`) — lalu REKONSILIASI: total yang
 *     dihitung LANGSUNG dari fixture mentah (penghitung independen di bawah, bukan `parsePdtAngka`)
 *     harus sama dengan keluaran parser.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { pdt } from '@cdps/core';
import { parsePdtZipEntries, type PdtParsedFile } from './pdt-parse';
import type { PdtZipEntriTerekstrak } from './pdt-zip';
import {
  AFF_KREATOR_CSV, AFF_PRODUK_CSV, META_DETAIL, META_HEADER, META_RINGKASAN, META_SHEET,
  NAMA_AFF_KREATOR, NAMA_AFF_PRODUK, NAMA_META, NAMA_VIDEO, VIDEO_CSV,
} from './pdt-sampel-asli-nov.fixture';

// ---------------------------------------------------------------------------
// Penghitung INDEPENDEN — sengaja tidak memakai `parsePdtAngka`/`pn` milik parser.
// ---------------------------------------------------------------------------

/** Angka format Seller Center Indonesia: "Rp18.450.000", "14.380", "12,40%", "106". */
function angkaId(s: string): number {
  const t = s.replace(/^Rp/, '');
  const persen = t.endsWith('%');
  const n = Number((persen ? t.slice(0, -1) : t).split('.').join('').replace(',', '.'));
  return persen ? n / 100 : n;
}

/** CSV sederhana (koma, tanda kutip ganda) — cukup untuk fixture ini. */
function bacaCsv(teks: string): string[][] {
  return teks.replace(/^﻿/, '').split('\n').map((baris) => {
    const sel: string[] = [];
    let cur = '';
    let kutip = false;
    for (const ch of baris) {
      if (ch === '"') kutip = !kutip;
      else if (ch === ',' && !kutip) { sel.push(cur); cur = ''; }
      else cur += ch;
    }
    sel.push(cur);
    return sel;
  });
}

const jumlah = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------------------
// Pipeline asli
// ---------------------------------------------------------------------------

let dir = '';
let hasil: Map<string, PdtParsedFile>;

function xlsxMeta(): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...META_HEADER], [...META_RINGKASAN], ...META_DETAIL.map((r) => [...r])]), META_SHEET);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pdt-sampel-nov-'));
  const berkas: [string, Buffer][] = [
    [NAMA_META, xlsxMeta()],
    [NAMA_AFF_KREATOR, Buffer.from(AFF_KREATOR_CSV, 'utf8')],
    [NAMA_AFF_PRODUK, Buffer.from(AFF_PRODUK_CSV, 'utf8')],
    [NAMA_VIDEO, Buffer.from(VIDEO_CSV, 'utf8')],
  ];
  const entri: PdtZipEntriTerekstrak[] = [];
  for (const [i, [nama, isi]] of berkas.entries()) {
    const path = join(dir, `berkas-${i}`);
    await writeFile(path, isi);
    entri.push({ meta: { nama }, pathSementara: path } as PdtZipEntriTerekstrak);
  }
  const r = await parsePdtZipEntries(entri, pdt.PDT_MODULES);
  expect(r.gagal).toEqual([]);
  hasil = new Map(r.berkas.map((b) => [b.nama, b]));
});

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const aliasPerModul = (kode: string): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  for (const a of pdt.PDT_KOLOM_ALIAS) if (a.modulKode === kode) (out[a.kolomKanonik] ??= []).push(a.alias);
  return out;
};

/** Gerbang header PERSIS urutan `bangunSatuPreviewBerkas`. */
function gerbang(nama: string) {
  const b = hasil.get(nama)!;
  const modul = pdt.PDT_MODULES.find((m) => m.kode === b.modul)!;
  const alias = aliasPerModul(modul.kode);
  const barisHeader = pdt.temukanBarisHeader(b.aoa, modul.kolomDipanen, modul.barisHeaderHint);
  const header = b.aoa[barisHeader - 1] ?? [];
  const opsional = modul.kolomOpsional ?? [];
  const status = pdt.turunkanParseStatus({
    decodeGagal: null,
    kolomWajibGagal: pdt.validasiKolomWajib(header, modul.kolomDipanen.filter((k) => !opsional.includes(k)), alias),
    kolomOpsionalGagal: pdt.validasiKolomOpsional(header, opsional, alias),
  });
  return { b, barisHeader, status };
}

describe('sampel asli assessment Nov 2026 — deteksi modul + gerbang header', () => {
  it.each([
    [NAMA_META, 'meta_ads', 1],
    [NAMA_AFF_KREATOR, 'shopee_ams_afiliasi', 1],
    [NAMA_AFF_PRODUK, 'shopee_ams_produk', 1],
    [NAMA_VIDEO, 'shopee_video_ringkasan', 2],
  ] as const)('%s → %s, tidak ambigu, header baris %i, status ok', (nama, kode, barisHeaderDiharapkan) => {
    const b = hasil.get(nama);
    expect(b, `berkas ${nama} tidak terdekode`).toBeDefined();
    expect(b!.modul).toBe(kode);
    expect(b!.ambiguous).toBe(false);
    expect(b!.matches).toEqual([kode]);
    const { barisHeader, status } = gerbang(nama);
    expect(barisHeader).toBe(barisHeaderDiharapkan);
    // Video: sebelum 2026-11-13 'sebagian' — whitelist menulis 'Penonton Efektif', sel aslinya
    // 'Penonton Efektif (Menonton >3 detik)'.
    expect(status).toEqual({ status: 'ok', error: null });
  });

  it('Meta: sheet "Raw Data Report" yang dibaca', () => {
    expect([...(hasil.get(NAMA_META)!.sheets?.keys() ?? [])]).toContain(META_SHEET);
  });

  it('Video: ejaan kanonik lama ("Penonton Efektif") tetap lolos — alias hanya MENAMBAH ejaan yang diterima', () => {
    const alias = aliasPerModul('shopee_video_ringkasan');
    expect(alias['Penonton Efektif']).toContain('Penonton Efektif (Menonton >3 detik)');
    expect(pdt.validasiKolomOpsional(['Periode Data', 'Penonton Efektif'], ['Penonton Efektif'], alias)).toEqual([]);
    expect(pdt.validasiKolomOpsional(['Periode Data', 'Penonton Efektif (Menonton >3 detik)'], ['Penonton Efektif'], alias)).toEqual([]);
  });
});

describe('rekonsiliasi Meta CPAS — total independen = keluaran parser', () => {
  const I = (k: (typeof META_HEADER)[number]) => META_HEADER.indexOf(k);
  const n = (v: string | number): number => (v === '' ? 0 : Number(v));
  const detail = META_DETAIL.filter((r) => r[I('Nama kampanye')] !== '');

  it('baris ringkasan (tanpa nama kampanye) = Σ baris detail — jadi AMAN dilewati, dan WAJIB dilewati', () => {
    expect(META_RINGKASAN[I('Nama kampanye')]).toBe('');
    expect(jumlah(detail.map((r) => n(r[I('Jumlah yang dibelanjakan (IDR)')])))).toBe(META_RINGKASAN[I('Jumlah yang dibelanjakan (IDR)')]);
    expect(jumlah(detail.map((r) => n(r[I('Nilai Konversi Pembelian Khusus untuk item bersama')])))).toBe(
      META_RINGKASAN[I('Nilai Konversi Pembelian Khusus untuk item bersama')],
    );
  });

  it('spend, nilai pembelian, ROAS, impresi, klik, jumlah kampanye', () => {
    const { b, barisHeader } = gerbang(NAMA_META);
    const keluaran = pdt.ekstrakBarisMetaAds(b.aoa, barisHeader);
    const spend = jumlah(detail.map((r) => n(r[I('Jumlah yang dibelanjakan (IDR)')])));
    const nilai = jumlah(detail.map((r) => n(r[I('Nilai Konversi Pembelian Khusus untuk item bersama')])));
    const kampanye = new Set(detail.map((r) => r[I('Nama kampanye')]));

    expect(keluaran).toHaveLength(kampanye.size); // 3 — baris ringkasan TIDAK jadi kampanye
    expect(new Set(keluaran.map((k) => k.kampanyeId))).toEqual(kampanye); // termasuk 'Kampanye  B' berspasi ganda
    expect(jumlah(keluaran.map((k) => k.biaya))).toBe(spend);
    expect(jumlah(keluaran.map((k) => k.gmv ?? 0))).toBe(nilai);
    expect(jumlah(keluaran.map((k) => k.tayangan ?? 0))).toBe(jumlah(detail.map((r) => n(r[I('Impresi')]))));
    expect(jumlah(keluaran.map((k) => k.klik ?? 0))).toBe(jumlah(detail.map((r) => n(r[I('Klik tautan')]))));
    // ROAS akun = Σnilai ÷ Σspend (rasio dari jumlah), sama dengan kolom ROAS baris ringkasan.
    expect(nilai / spend).toBeCloseTo(META_RINGKASAN[I('ROAS pembelian khusus untuk item bersama')] as number, 6);

    const a = keluaran.find((k) => k.kampanyeId === 'Kampanye A')!;
    expect(a).toMatchObject({ biaya: 400000, gmv: 5500000, tayangan: 28000, klik: 290 }); // dua baris kembar W2 dijumlah
    expect(a.roas).toBeCloseTo(13.75, 6);
    const bKampanye = keluaran.find((k) => k.kampanyeId === 'Kampanye  B')!;
    expect(bKampanye).toMatchObject({ biaya: 100000, gmv: 1700000 }); // baris belanja 0 tetap menyumbang nilai
  });
});

describe('rekonsiliasi AMS Afiliasi — total independen = keluaran parser', () => {
  const kreator = bacaCsv(AFF_KREATOR_CSV);
  const produk = bacaCsv(AFF_PRODUK_CSV);
  const kol = (aoa: string[][], nama: string) => aoa[0].indexOf(nama);
  const sumKol = (aoa: string[][], nama: string) => jumlah(aoa.slice(1).map((r) => Number(r[kol(aoa, nama)])));

  it('Kreator: GMV, total komisi, ROI komisi (GMV ÷ komisi), pesanan, jumlah kreator', () => {
    const { b, barisHeader } = gerbang(NAMA_AFF_KREATOR);
    const keluaran = pdt.ekstrakBarisKreatorShopeeAmsAfiliasi(b.aoa, barisHeader);
    const gmv = sumKol(kreator, 'Omzet Penjualan(Rp)');
    const komisi = sumKol(kreator, 'Estimasi Komisi(Rp)');

    expect(keluaran).toHaveLength(kreator.length - 1);
    expect(keluaran.map((k) => k.creatorHandle)).toEqual(kreator.slice(1).map((r) => r[kol(kreator, 'Username Affiliate')]));
    expect(jumlah(keluaran.map((k) => k.gmv ?? 0))).toBeCloseTo(gmv, 4);
    expect(jumlah(keluaran.map((k) => k.komisi ?? 0))).toBeCloseTo(komisi, 4);
    expect(jumlah(keluaran.map((k) => k.pesananTeratribusi ?? 0))).toBe(sumKol(kreator, 'Pesanan'));
    const roi = jumlah(keluaran.map((k) => k.gmv ?? 0)) / jumlah(keluaran.map((k) => k.komisi ?? 0));
    expect(roi).toBeCloseTo(gmv / komisi, 6);
    expect(keluaran.every((k) => k.komisi != null && Number.isFinite(k.komisi))).toBe(true);
  });

  it('Produk: GMV (desimal titik), pesanan, produk terjual, jumlah produk; baris ROI "--"/komisi 0 tetap terbaca', () => {
    const { b, barisHeader } = gerbang(NAMA_AFF_PRODUK);
    const keluaran = pdt.ekstrakBarisShopeeAmsProduk(b.aoa, barisHeader);
    expect(keluaran).toHaveLength(produk.length - 1);
    expect(jumlah(keluaran.map((k) => k.gmv ?? 0))).toBeCloseTo(sumKol(produk, 'Omzet Penjualan(Rp)'), 4);
    expect(jumlah(keluaran.map((k) => k.pesanan ?? 0))).toBe(sumKol(produk, 'Pesanan'));
    expect(jumlah(keluaran.map((k) => k.produkTerjual ?? 0))).toBe(sumKol(produk, 'Produk Terjual'));
    expect(keluaran.at(-1)).toMatchObject({ platformProductId: '30000000004', gmv: 106188 });
  });

  it('Σ GMV kreator = Σ GMV produk (dua pandangan atas penjualan afiliasi yang sama, seperti berkas asli)', () => {
    expect(sumKol(kreator, 'Omzet Penjualan(Rp)')).toBeCloseTo(sumKol(produk, 'Omzet Penjualan(Rp)'), 4);
    expect(sumKol(kreator, 'Estimasi Komisi(Rp)')).toBeCloseTo(sumKol(produk, 'Estimasi Komisi(Rp)'), 4);
  });
});

describe('rekonsiliasi Video Shopee — nilai independen = keluaran parser', () => {
  const aoa = bacaCsv(VIDEO_CSV);
  const header = aoa[1];
  const data = aoa[2];
  /** Kolom PERTAMA dengan judul persis itu — kolom bergrup ganda memakai yang pertama (grup "Kunjungan - Performa"/"Konversi - Performa"). */
  const v = (judul: string): number => angkaId(data[header.indexOf(judul)]);

  it('15 metrik ringkasan', () => {
    const { b } = gerbang(NAMA_VIDEO);
    const x = pdt.ekstrakVideoPeriodeShopee(b.aoa)!;
    expect(x).not.toBeNull();
    expect(x).toMatchObject({
      gmvDibuat: v('Penjualan(Pesanan Dibuat)'),
      gmvSiapDikirim: v('Penjualan(Pesanan Siap Dikirim)'),
      pesananDibuat: v('Pesanan(Pesanan Dibuat)'),
      pesananSiapDikirim: v('Pesanan(Pesanan Siap Dikirim)'),
      produkTerjual: v('Produk Terjual(Pesanan Dibuat)'),
      pembeli: v('Pembeli(Pesanan Dibuat)'),
      penonton: v('Penonton'),
      ditonton: v('Ditonton'), // "14.380" — titik ribuan berakhiran nol, BUKAN 14,38
      penontonEfektif: v('Penonton Efektif (Menonton >3 detik)'),
      atc: v('Tambah ke Keranjang'),
      klikProduk: v('Klik Produk'),
      suka: v('Suka'),
      dibagikan: v('Share'),
      komentar: v('Komentar'),
      pengikutBaru: v('Pengikut Baru dari Video'),
    });
    expect(x.ditonton).toBe(14380);
    expect(x.ctr).toBeCloseTo(v('Persentase Klik'), 9); // 0,124 — rasio 0..1
    expect(x.tingkatSelesai).toBeCloseTo(v('Tingkat Video Selesai Ditonton'), 9);
  });

  it('sumber penonton: 7 sumber, Σ = total ditonton/penonton/penonton efektif', () => {
    const { b } = gerbang(NAMA_VIDEO);
    const x = pdt.ekstrakVideoPeriodeShopee(b.aoa)!;
    expect(x.sumberPenonton.map((s) => s.label)).toEqual([
      'Toko Saya', 'Pencarian', 'Rekomendasi', 'Tab Live & Video', 'Beranda', 'Video Terkait Produk (Halaman Produk)', 'Lainnya',
    ]);
    expect(jumlah(x.sumberPenonton.map((s) => s.ditonton ?? 0))).toBe(x.ditonton);
    expect(jumlah(x.sumberPenonton.map((s) => s.penonton ?? 0))).toBe(x.penonton);
    expect(jumlah(x.sumberPenonton.map((s) => s.penontonEfektif ?? 0))).toBe(x.penontonEfektif);
    expect(x.sumberPenonton.at(-1)).toEqual({ label: 'Lainnya', ditonton: 8210, penonton: 70, penontonEfektif: 3096 });
  });
});
