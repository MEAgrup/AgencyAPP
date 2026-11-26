/**
 * M22 — visibilitas dan proyeksi klien (PRD §2.6).
 *
 * Mode klien dibangun dari `proyeksiKlien(payload, narasi)`: fungsi murni yang
 * MENGHAPUS (bukan menyembunyikan) setiap nilai, baris, slot narasi, dan penanda
 * yang tidak boleh tampil. Penyaji klien tidak pernah menerima sisanya.
 */
import { defaultVisibility, isHardInternal, VISIBILITY_SHAREABLE } from '../visibility';
import { isNilai } from './nilai';
import type { BrandDeckPayload, Channel, JenisKiriman, KodeSlide, NarasiSlot, Nilai, PeriodeNilai, Satuan, Vis } from './types';

/**
 * §2.6.7 — istilah internal CDPS yang tidak boleh muncul di keluaran klien.
 * Dicocokkan sebagai kata utuh, peka huruf besar (mis. `Strategi` = nama modul;
 * kata umum "strategi" huruf kecil tetap boleh dipakai narasi).
 *
 * `usulan` adalah label lencana status. Kata itu juga kata Indonesia biasa dan
 * dipakai konstanta C1 yang ditulis PRD sendiri ("… adalah usulan."), jadi ia
 * diperiksa sebagai NILAI utuh (`STATUS_INTERNAL`), bukan sebagai kata di teks.
 */
export const ISTILAH_INTERNAL: readonly string[] = [
  'kuadran', 'bintang', 'hidden_gem', 'bocor_traffic', 'tidak_tayang', 'no_data',
  'PDT', 'batch', 'kiriman', 'Strategi', 'Plan', 'WRR', 'AM', 'QC', 'perlu_data',
];

/** Nilai status/lencana yang tidak boleh muncul sebagai string utuh di keluaran klien. */
export const STATUS_INTERNAL: readonly string[] = ['terisi', 'turunan', 'usulan', 'perlu_data'];

/** Kode field Strategi (`B-3.3`, `F-1`, `D-2`) dan prefix id deck. */
const RE_KODE_FIELD = /(?<![\p{L}\d])[A-J]-\d+(?:\.\d+)?(?![\d])/u;
const RE_PREFIX_DECK = /BDK-/;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
const RE_ISTILAH = new RegExp(`(?<![\\p{L}\\d_])(?:${ISTILAH_INTERNAL.map(escapeRe).join('|')})(?![\\p{L}\\d_])`, 'gu');

/** Temukan istilah internal di sebuah teks bebas. Kosong = bersih. */
export function cariIstilahInternal(teks: string): string[] {
  const out = [...teks.matchAll(RE_ISTILAH)].map((m) => m[0]);
  const kode = RE_KODE_FIELD.exec(teks);
  if (kode) out.push(kode[0]);
  if (RE_PREFIX_DECK.test(teks)) out.push('BDK-');
  return out;
}

/**
 * Apakah nilai ber-`vis` ini boleh tampil ke klien, diukur terhadap overlay
 * Strategi yang dibekukan. Field yang tidak ada di overlay memakai tier
 * bawaannya; field tak dikenal = internal (arah aman).
 */
export function tampilKeKlien(vis: Vis, overlay: Readonly<Record<string, string>>): boolean {
  if (vis === 'klien') return true;
  if (vis === 'internal') return false;
  const ids = vis.slice('strategi:'.length).split('+').filter((x) => x !== '');
  if (ids.length === 0) return false;
  // Hard-internal tidak pernah tampil, apa pun isi overlay (Rule 16(a) M6A).
  return ids.every((id) => !isHardInternal(id) && (overlay[id] ?? defaultVisibility(id)) === VISIBILITY_SHAREABLE);
}

export interface NilaiKlien {
  nilai: number | string | null;
  satuan: Satuan;
  periode: PeriodeNilai | null;
  /** Hanya di slide tidak wajib (§2.6.6). Hanya `apa`; `dariMana` adalah petunjuk kerja internal. */
  perluData?: { apa: string };
  /** Persen ini perubahan (`+4,0%`), bukan porsi (`4,00%`). Turunan dari `komponen.baru`; `komponen` sendiri tidak ikut. */
  perubahan?: true;
}

export interface SlideKlien {
  kode: KodeSlide;
  channel: Channel | null;
  data: Record<string, unknown>;
  narasi: Record<string, string>;
}

export interface ProyeksiKlien {
  schema: BrandDeckPayload['schema'];
  jenis: JenisKiriman;
  slides: SlideKlien[];
}

const KOSONG = Symbol('kosong');

function saring(x: unknown, overlay: Readonly<Record<string, string>>, wajib: boolean): unknown {
  if (isNilai(x)) {
    const n = x as Nilai;
    if (!tampilKeKlien(n.vis, overlay)) return KOSONG;
    if (n.status === 'perlu_data') {
      if (wajib) return KOSONG;
      return { nilai: null, satuan: n.satuan, periode: n.periode, perluData: { apa: n.perluData?.apa ?? '' } } satisfies NilaiKlien;
    }
    const out: NilaiKlien = { nilai: n.nilai, satuan: n.satuan, periode: n.periode };
    if (n.komponen && 'baru' in n.komponen) out.perubahan = true;
    return out;
  }
  if (Array.isArray(x)) {
    const out: unknown[] = [];
    for (const el of x) {
      const s = saring(el, overlay, wajib);
      if (s !== KOSONG) out.push(s);
    }
    // Larik yang SEMUA isinya internal hilang bersama kuncinya — `[]` yang
    // tertinggal sudah membocorkan bahwa blok internal itu ada (mis. selisih Plan).
    return x.length > 0 && out.length === 0 ? KOSONG : out;
  }
  if (x !== null && typeof x === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      const s = saring(v, overlay, wajib);
      if (s === KOSONG) continue;
      out[k] = s;
    }
    // Baris yang semua isinya internal hilang seluruhnya, bukan tinggal `{}`.
    return Object.keys(out).length === 0 ? KOSONG : out;
  }
  // Skalar mentah di data slide (jarang; mis. kode). Dipertahankan.
  return x;
}

/**
 * §2.6.5 — proyeksi klien. Membuang `meta` (kecuali yang sudah dibawa S0),
 * `qc`, `tanda`, `sumber`, `status`, `vis`, `komponen`, petunjuk `dariMana`,
 * setiap nilai/baris yang tidak boleh tampil, dan slot narasi slide yang
 * tidak ikut.
 */
export function proyeksiKlien(payload: BrandDeckPayload, narasi: NarasiSlot): ProyeksiKlien {
  const overlay = payload.meta.visibilitasStrategi;
  const slides: SlideKlien[] = payload.slides.map((s) => {
    const d = saring(s.data, overlay, s.wajib);
    const n: Record<string, string> = {};
    for (const slot of s.narasiSlot) {
      const t = narasi[slot];
      if (typeof t === 'string' && t.trim() !== '') n[slot] = t;
    }
    return { kode: s.kode, channel: s.channel, data: d === KOSONG ? {} : (d as Record<string, unknown>), narasi: n };
  });
  return { schema: payload.schema, jenis: payload.meta.kirimanJenis, slides };
}

/**
 * Pemeriksa kebocoran atas proyeksi klien (dipakai tes §6.8.2 dan QC):
 * istilah internal di teks/narasi dan nilai status utuh.
 */
export function kebocoranKlien(p: ProyeksiKlien): string[] {
  const out: string[] = [];
  const periksa = (x: unknown, path: string): void => {
    if (typeof x === 'string') {
      for (const i of cariIstilahInternal(x)) out.push(`${path}: ${i}`);
      if (STATUS_INTERNAL.includes(x)) out.push(`${path}: status ${x}`);
      return;
    }
    if (Array.isArray(x)) {
      x.forEach((e, i) => periksa(e, `${path}[${i}]`));
      return;
    }
    if (x !== null && typeof x === 'object') {
      for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
        // `status`/`sumber` juga nama field data biasa (status target B6, sumber kutipan
        // ulasan); yang bocor adalah BENTUK internalnya: larik sumber {jenis, ref}
        // atau nilai status utuh (ditangkap pemeriksa string di atas).
        if (['vis', 'komponen', 'qc', 'tanda', 'meta', 'dariMana'].includes(k)) out.push(`${path}.${k}: kunci internal`);
        if (k === 'sumber' && Array.isArray(v)) out.push(`${path}.${k}: larik sumber`);
        periksa(v, `${path}.${k}`);
      }
    }
  };
  periksa(p, '$');
  return out;
}
