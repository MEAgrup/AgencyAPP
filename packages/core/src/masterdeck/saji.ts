/**
 * M23 Master Deck AM — primitif penyaji: konteks, teks tersunting, lencana,
 * tombol baris, dan grafik SVG/CSS. Dipakai builder slide (`slide-a/b/c.ts`).
 *
 * Mode sunting (`ctx.sunting`) membungkus setiap teks dengan `span.ed` yang
 * membawa `data-p` (path isi) atau `data-l` (kunci label). Mode baca/cetak
 * mengeluarkan teks polos — nol atribut sunting, nol skrip sunting.
 */
import { esc } from '../baseline/angka';
import { ambil, daun } from './dok';
import { angkaDariTeks, nadaStatus } from './teks';
import type { DokDeck, Simpul } from './types';

export interface Ctx {
  dok: DokDeck;
  sunting: boolean;
  /** URL gambar slot (deck Lite). Tidak diisi = slot tampil kosong. */
  urlGambar?: (gid: string) => string;
}

export { esc };

const atr = (s: string): string => esc(s);

/** Teks ISI di `path`. `kelas` opsional untuk gaya. */
export function tx(c: Ctx, path: string, kelas = ''): string {
  const d = daun(c.dok.isi, path);
  const v = d?.nilai ?? '';
  if (!c.sunting) return kelas ? `<span class="${kelas}">${esc(v)}</span>` : esc(v);
  const st = d?.status ? ` data-s="${d.status}"` : '';
  return `<span class="ed${kelas ? ` ${kelas}` : ''}" contenteditable="true" spellcheck="false" data-p="${atr(path)}"${st}>${esc(v)}</span>`;
}

/** Teks LABEL tetap (`kunci` = `<slide>.<nama>`), bisa ditimpa AM. */
export function lb(c: Ctx, kunci: string, bawaan: string, kelas = ''): string {
  const v = c.dok.label[kunci] ?? bawaan;
  if (!c.sunting) return kelas ? `<span class="${kelas}">${esc(v)}</span>` : esc(v);
  return `<span class="ed lb${kelas ? ` ${kelas}` : ''}" contenteditable="true" spellcheck="false" data-l="${atr(kunci)}">${esc(v)}</span>`;
}

/** Nilai mentah daun (untuk hitung grafik). */
export function nilai(c: Ctx, path: string): string {
  return daun(c.dok.isi, path)?.nilai ?? '';
}

export function angka(c: Ctx, path: string): number | null {
  return angkaDariTeks(nilai(c, path));
}

export function larik(c: Ctx, path: string): Simpul[] {
  const x = ambil(c.dok.isi, path);
  return Array.isArray(x) ? (x as Simpul[]) : [];
}

/** Atribut kecil (posisi, gaya) — hanya tampil di mode sunting sebagai label abu. */
export function atribut(c: Ctx, path: string, judul: string): string {
  if (!c.sunting) return '';
  return `<span class="atur" title="${atr(judul)}">${esc(judul)} ${tx(c, path)}</span>`;
}

/** Tombol "+ baris" (mode sunting saja). */
export function tambah(c: Ctx, path: string, teks = '+ baris'): string {
  return c.sunting ? `<button type="button" class="tb-tambah" data-tambah="${atr(path)}">${esc(teks)}</button>` : '';
}

/** Tombol hapus baris ke-`i` (mode sunting saja). Induknya harus `position:relative` (`.brs`). */
export function hapus(c: Ctx, path: string, i: number): string {
  return c.sunting ? `<button type="button" class="tb-hapus" title="Hapus baris" data-rm="${atr(path)}" data-i="${i}">×</button>` : '';
}

/** Lencana status: warna dibaca dari teksnya. `pil` = kapsul, `tanda` = sorot rapat (di tabel). */
export function lencana(c: Ctx, path: string, bentuk: 'pil' | 'tanda' = 'pil'): string {
  const nada = nadaStatus(nilai(c, path));
  return `<span class="${bentuk} n-${nada}">${tx(c, path)}</span>`;
}

/** Daftar butir (`• teks`). `nomor` = `1. teks`. */
export function butir(c: Ctx, path: string, opsi: { nomor?: boolean; kelas?: string } = {}): string {
  const baris = larik(c, path)
    .map((_, i) => `<div class="btr brs">${opsi.nomor ? `${i + 1}. ` : '• '}${tx(c, `${path}.${i}.t`)}${hapus(c, path, i)}</div>`)
    .join('');
  return `<div class="butir${opsi.kelas ? ` ${opsi.kelas}` : ''}">${baris}${tambah(c, path, '+ poin')}</div>`;
}

// ---------------------------------------------------------------------------
// Grafik
// ---------------------------------------------------------------------------

export const WARNA_DONUT = ['#C2410C', '#EA580C', '#FB923C', '#FED7AA', '#E0661C', '#FDBA8C', '#8A2E1A', '#F6E3B8'] as const;

/**
 * Donut SVG dari daftar nilai (proporsi dihitung dari jumlahnya — `57,5%` dan
 * `30` sama-sama sah). `tengah` = HTML di lubang. Nilai kosong/≤0 dilewati;
 * semua kosong → cincin abu tanpa segmen (bukan galat).
 */
export function donut(nilaiSeg: (number | null)[], ukuran: number, tengah = ''): string {
  const r = 40.5;
  const keliling = 2 * Math.PI * r;
  const total = nilaiSeg.reduce<number>((a, v) => a + (v !== null && v > 0 ? v : 0), 0);
  let geser = 0;
  const seg = total <= 0
    ? ''
    : nilaiSeg
        .map((v, i) => {
          if (v === null || v <= 0) return '';
          const panjang = (v / total) * keliling;
          const s = `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${WARNA_DONUT[i % WARNA_DONUT.length]}" stroke-width="19" stroke-dasharray="${panjang.toFixed(3)} ${(keliling - panjang).toFixed(3)}" stroke-dashoffset="${(-geser).toFixed(3)}" transform="rotate(-90 50 50)"/>`;
          geser += panjang;
          return s;
        })
        .join('');
  return `<div class="donut" style="width:${ukuran}px;height:${ukuran}px"><svg viewBox="0 0 100 100" width="${ukuran}" height="${ukuran}" aria-hidden="true"><circle cx="50" cy="50" r="${r}" fill="none" stroke="#F2DFD2" stroke-width="19"/>${seg}</svg>${tengah ? `<div class="donut-tengah">${tengah}</div>` : ''}</div>`;
}

/** Tinggi batang (px) proporsional terhadap nilai terbesar; kosong → 0. Minimal 4px bila bernilai. */
export function tinggiBatang(nilaiBatang: (number | null)[], maksPx: number): number[] {
  const maks = Math.max(0, ...nilaiBatang.map((v) => (v !== null && v > 0 ? v : 0)));
  return nilaiBatang.map((v) => (v === null || v <= 0 || maks === 0 ? 0 : Math.max(4, Math.round((v / maks) * maksPx))));
}

export function batasi(n: number, min: number, maks: number): number {
  return Math.min(maks, Math.max(min, n));
}
