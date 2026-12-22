/**
 * M23 Master Deck AM — operasi atas dokumen: bangun dari templat, baca/tulis
 * daun lewat path, sunting (`terapkanOp`), gabung ulang data, dan ringkasan status.
 *
 * Murni. Semua operasi mengembalikan dokumen BARU (salinan dalam) — dokumen
 * masukan tidak pernah dimutasi, supaya riwayat revisi di domain bisa menyimpan
 * sebelum→sesudah tanpa salinan defensif.
 */
import { DAFTAR_SLIDE, KUNCI_SLIDE } from './slide';
import { bangunIsiTemplat } from './templat';
import {
  BATAS_BARIS,
  BATAS_TEKS,
  MODE_DECK,
  MSG_MD,
  SKEMA_MASTER_DECK,
  type IsiDeck,
  type KunciSlide,
  type MasterDeckDok,
  type ModeDeck,
  type OpDeck,
  type Simpul,
  type St,
  type StatusIsi,
} from './types';

/** Galat validasi sunting — pesan BI `[...]` apa adanya; domain memetakannya ke `ValidationError`. */
export class GalatSunting extends Error {
  constructor(pesan: string) {
    super(pesan);
    this.name = 'GalatSunting';
  }
}

export function dokTemplat(mode: ModeDeck): MasterDeckDok {
  return { schema: SKEMA_MASTER_DECK, mode, isi: bangunIsiTemplat(), label: {}, sembunyi: [] };
}

export function salin<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

/**
 * Kunci daun yang berupa ATRIBUT tata letak (posisi titik, gaya palang, nomor
 * sorot), bukan kalimat. Baris baru menyalin atribut baris sebelumnya supaya
 * langsung tampil; teksnya dikosongkan.
 */
export const KUNCI_ATRIBUT: ReadonlySet<string> = new Set(['gaya', 'dari', 'sampai', 'x', 'y', 'jenis', 'p', 'd', 'kode']);

const RE_SEGMEN = /^[a-zA-Z0-9]+$/;

function segmen(path: string): string[] {
  if (typeof path !== 'string' || path.length === 0 || path.length > 120) throw new GalatSunting(MSG_MD.pathTidakAda);
  const s = path.split('.');
  if (s.some((x) => !RE_SEGMEN.test(x)) || !(KUNCI_SLIDE as readonly string[]).includes(s[0])) {
    throw new GalatSunting(MSG_MD.pathTidakAda);
  }
  return s;
}

function langkah(simpul: unknown, s: string): unknown {
  if (Array.isArray(simpul)) {
    const i = Number(s);
    return Number.isInteger(i) && i >= 0 && i < simpul.length ? simpul[i] : undefined;
  }
  if (simpul !== null && typeof simpul === 'object' && s !== '_s' && Object.prototype.hasOwnProperty.call(simpul, s)) {
    return (simpul as Record<string, unknown>)[s];
  }
  return undefined;
}

/** Nilai di `path` (daun string, objek, atau larik); `undefined` bila tidak ada. */
export function ambil(isi: IsiDeck, path: string): unknown {
  let x: unknown = isi;
  for (const s of segmen(path)) {
    x = langkah(x, s);
    if (x === undefined) return undefined;
  }
  return x;
}

interface Daun {
  induk: Simpul;
  kunci: string;
  nilai: string;
  status: StatusIsi | undefined;
}

export function daun(isi: IsiDeck, path: string): Daun | null {
  const s = segmen(path);
  let x: unknown = isi;
  for (const g of s.slice(0, -1)) {
    x = langkah(x, g);
    if (x === undefined) return null;
  }
  const kunci = s[s.length - 1];
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return null;
  const nilai = langkah(x, kunci);
  if (typeof nilai !== 'string') return null;
  const induk = x as Simpul;
  return { induk, kunci, nilai, status: induk._s?.[kunci] };
}

function setStatus(induk: Simpul, kunci: string, st: StatusIsi | null): void {
  const s: St = { ...(induk._s ?? {}) };
  if (st === null) delete s[kunci];
  else s[kunci] = st;
  if (Object.keys(s).length > 0) induk._s = s;
  else delete induk._s;
}

/** Tulis daun + statusnya. MEMUTASI `isi` — dipakai pengisi data atas dokumen yang baru dibangun. */
export function tulis(isi: IsiDeck, path: string, nilai: string, st: StatusIsi): void {
  const d = daun(isi, path);
  if (!d) throw new Error(`path isi tidak ada: ${path}`);
  d.induk[d.kunci] = nilai;
  setStatus(d.induk, d.kunci, st);
}

/** Ganti seluruh larik di `path` dengan baris baru berstatus seragam. MEMUTASI `isi`. */
export function tulisLarik(isi: IsiDeck, path: string, baris: Record<string, string>[], st: StatusIsi, statusPer?: Record<string, StatusIsi>): void {
  const s = segmen(path);
  let x: unknown = isi;
  for (const g of s.slice(0, -1)) x = langkah(x, g);
  const kunci = s[s.length - 1];
  if (x === null || typeof x !== 'object' || !Array.isArray((x as Record<string, unknown>)[kunci])) throw new Error(`path larik tidak ada: ${path}`);
  (x as Record<string, unknown>)[kunci] = baris.map((b) => {
    const _s: St = {};
    for (const k of Object.keys(b)) _s[k] = statusPer?.[k] ?? st;
    return { ...b, _s };
  });
}

function bersihTeks(v: unknown): string {
  if (typeof v !== 'string') throw new GalatSunting(MSG_MD.opTidakSah);
  // Buang karakter kendali; baris baru dan tab dirapatkan menjadi spasi (teks slide satu alur).
  const t = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (t.length > BATAS_TEKS) throw new GalatSunting(MSG_MD.teksTerlaluPanjang);
  return t;
}

function kosongkan(baris: Simpul): Simpul {
  const keluar: Simpul = {};
  const s: St = {};
  for (const [k, v] of Object.entries(baris)) {
    if (k === '_s') continue;
    if (typeof v === 'string') {
      keluar[k] = KUNCI_ATRIBUT.has(k) ? v : '';
      s[k] = 'i';
    } else if (Array.isArray(v)) {
      keluar[k] = v.map((anak) => kosongkan(anak));
    } else if (v && typeof v === 'object') {
      keluar[k] = kosongkan(v as Simpul);
    }
  }
  keluar._s = s;
  return keluar;
}

function konfirmasiSimpul(x: unknown): void {
  if (Array.isArray(x)) {
    x.forEach(konfirmasiSimpul);
    return;
  }
  if (x === null || typeof x !== 'object') return;
  const simpul = x as Simpul;
  if (simpul._s) {
    // Contoh templat DAN usulan AI: keduanya "belum ditinjau AM" sampai dikonfirmasi.
    for (const k of Object.keys(simpul._s)) if (simpul._s[k] === 'c' || simpul._s[k] === 'a') simpul._s[k] = 'i';
  }
  for (const [k, v] of Object.entries(simpul)) if (k !== '_s') konfirmasiSimpul(v);
}

function slideSah(k: unknown): k is KunciSlide {
  return typeof k === 'string' && (KUNCI_SLIDE as readonly string[]).includes(k);
}

/** Kunci label yang sah: `<slide>.<nama>` — slide harus dikenal, nama alfanumerik pendek. */
const RE_LABEL = /^(s\d{2}|l\d)\.[a-zA-Z0-9]{1,24}(\.\d{1,2})?$/;

/** Validasi bentuk satu operasi dari klien. Melempar `GalatSunting`. */
export function validasiOp(mentah: unknown): OpDeck {
  if (mentah === null || typeof mentah !== 'object') throw new GalatSunting(MSG_MD.opTidakSah);
  const o = mentah as Record<string, unknown>;
  switch (o.op) {
    case 'set':
      if (typeof o.path !== 'string') throw new GalatSunting(MSG_MD.opTidakSah);
      return { op: 'set', path: o.path, nilai: bersihTeks(o.nilai) };
    case 'label':
      if (typeof o.kunci !== 'string' || !RE_LABEL.test(o.kunci)) throw new GalatSunting(MSG_MD.opTidakSah);
      return { op: 'label', kunci: o.kunci, nilai: o.nilai === null ? null : bersihTeks(o.nilai) };
    case 'tambah':
      if (typeof o.path !== 'string') throw new GalatSunting(MSG_MD.opTidakSah);
      return { op: 'tambah', path: o.path };
    case 'hapus':
      if (typeof o.path !== 'string' || !Number.isInteger(o.index)) throw new GalatSunting(MSG_MD.opTidakSah);
      return { op: 'hapus', path: o.path, index: o.index as number };
    case 'konfirmasi':
      if (o.slide !== null && !slideSah(o.slide)) throw new GalatSunting(MSG_MD.opTidakSah);
      return { op: 'konfirmasi', slide: (o.slide as KunciSlide | null) ?? null };
    case 'sembunyi':
      if (!slideSah(o.slide) || typeof o.nilai !== 'boolean') throw new GalatSunting(MSG_MD.opTidakSah);
      return { op: 'sembunyi', slide: o.slide, nilai: o.nilai };
    case 'usul':
      if (typeof o.path !== 'string') throw new GalatSunting(MSG_MD.opTidakSah);
      return { op: 'usul', path: o.path, nilai: bersihTeks(o.nilai), dasar: bersihTeks(o.dasar ?? '') };
    default:
      throw new GalatSunting(MSG_MD.opTidakSah);
  }
}

/** Slide yang terkena satu operasi (untuk render ulang sebagian). `null` = seluruh deck. */
export function slideTerkena(op: OpDeck): KunciSlide | null {
  switch (op.op) {
    case 'set':
    case 'usul':
    case 'tambah':
    case 'hapus':
      return op.path.split('.')[0] as KunciSlide;
    case 'label':
      return op.kunci.split('.')[0] as KunciSlide;
    case 'konfirmasi':
      return op.slide;
    case 'sembunyi':
      return null;
  }
}

/** Terapkan satu operasi yang sudah divalidasi; hasil = dokumen baru. */
export function terapkanOp(dok: MasterDeckDok, op: OpDeck): MasterDeckDok {
  const d = salin(dok);
  switch (op.op) {
    case 'set': {
      const x = daun(d.isi, op.path);
      if (!x) throw new GalatSunting(MSG_MD.pathTidakAda);
      x.induk[x.kunci] = op.nilai;
      setStatus(x.induk, x.kunci, 'i');
      return d;
    }
    case 'usul': {
      const x = daun(d.isi, op.path);
      if (!x) throw new GalatSunting(MSG_MD.pathTidakAda);
      x.induk[x.kunci] = op.nilai;
      setStatus(x.induk, x.kunci, 'a');
      return d;
    }
    case 'label': {
      if (op.nilai === null) delete d.label[op.kunci];
      else d.label[op.kunci] = op.nilai;
      return d;
    }
    case 'tambah': {
      const larik = ambil(d.isi, op.path);
      if (!Array.isArray(larik)) throw new GalatSunting(MSG_MD.pathTidakAda);
      if (larik.length >= BATAS_BARIS) throw new GalatSunting(MSG_MD.barisMaks);
      let pola = larik[larik.length - 1] as Simpul | undefined;
      if (!pola) {
        // Larik sudah kosong: ambil bentuk baris dari templat (indeks larik induk dinolkan).
        const t = ambil(bangunIsiTemplat(), op.path.replace(/\.\d+(?=\.)/g, '.0'));
        pola = Array.isArray(t) ? (t[0] as Simpul | undefined) : undefined;
      }
      if (!pola) throw new GalatSunting(MSG_MD.pathTidakAda);
      larik.push(kosongkan(pola));
      return d;
    }
    case 'hapus': {
      const larik = ambil(d.isi, op.path);
      if (!Array.isArray(larik) || op.index < 0 || op.index >= larik.length) throw new GalatSunting(MSG_MD.pathTidakAda);
      larik.splice(op.index, 1);
      return d;
    }
    case 'konfirmasi': {
      if (op.slide === null) konfirmasiSimpul(d.isi);
      else konfirmasiSimpul(d.isi[op.slide]);
      return d;
    }
    case 'sembunyi': {
      const set = new Set(d.sembunyi);
      if (op.nilai) set.add(op.slide);
      else set.delete(op.slide);
      d.sembunyi = KUNCI_SLIDE.filter((k) => set.has(k));
      return d;
    }
  }
}

// ---------------------------------------------------------------------------
// Ringkasan status
// ---------------------------------------------------------------------------

export interface HitungStatus { d: number; u: number; c: number; p: number; i: number; a: number }
export interface RingkasSlide extends HitungStatus {
  kunci: KunciSlide;
  nomor: string;
  judul: string;
  /** Path daun `p` (perlu data) dan `c` (contoh) — untuk daftar "yang masih harus diisi". */
  perluData: string[];
  contoh: string[];
}

function jalan(x: unknown, path: string, kunjung: (path: string, nilai: string, st: StatusIsi | undefined) => void): void {
  if (Array.isArray(x)) {
    x.forEach((anak, i) => jalan(anak, `${path}.${i}`, kunjung));
    return;
  }
  if (x === null || typeof x !== 'object') return;
  const s = x as Simpul;
  for (const [k, v] of Object.entries(s)) {
    if (k === '_s') continue;
    if (typeof v === 'string') kunjung(`${path}.${k}`, v, s._s?.[k]);
    else jalan(v, `${path}.${k}`, kunjung);
  }
}

/** Kunjungi setiap daun isi: `(path, nilai, status)`. */
export function tiapDaun(isi: IsiDeck, kunjung: (path: string, nilai: string, st: StatusIsi | undefined) => void): void {
  for (const k of KUNCI_SLIDE) jalan(isi[k], k, kunjung);
}

export function ringkasStatus(dok: MasterDeckDok): RingkasSlide[] {
  return DAFTAR_SLIDE.map((def) => {
    const r: RingkasSlide = { kunci: def.kunci, nomor: def.nomor, judul: dok.label[`${def.kunci}.judul`] ?? def.judul, d: 0, u: 0, c: 0, p: 0, i: 0, a: 0, perluData: [], contoh: [] };
    jalan(dok.isi[def.kunci], def.kunci, (path, _nilai, st) => {
      if (!st) return;
      r[st] += 1;
      if (st === 'p') r.perluData.push(path);
      if (st === 'c') r.contoh.push(path);
    });
    return r;
  });
}

// ---------------------------------------------------------------------------
// Segarkan data: isi baru dari sumber, isian AM dipertahankan
// ---------------------------------------------------------------------------

function adaIsian(x: unknown): boolean {
  if (Array.isArray(x)) return x.some(adaIsian);
  if (x === null || typeof x !== 'object') return false;
  const s = x as Simpul;
  if (s._s && Object.values(s._s).some((v) => v === 'i' || v === 'a')) return true;
  return Object.entries(s).some(([k, v]) => k !== '_s' && typeof v !== 'string' && adaIsian(v));
}

function gabung(lama: unknown, baru: unknown): unknown {
  if (Array.isArray(baru)) {
    // Larik yang sudah disentuh AM (ada daun `i`) dipertahankan utuh: jumlah dan
    // urutan barisnya milik AM, tidak bisa dicocokkan baris-per-baris dengan data baru.
    return Array.isArray(lama) && adaIsian(lama) ? lama : baru;
  }
  if (baru !== null && typeof baru === 'object') {
    const b = baru as Simpul;
    const l = (lama !== null && typeof lama === 'object' && !Array.isArray(lama) ? lama : {}) as Simpul;
    const keluar: Simpul = {};
    const s: St = {};
    for (const [k, v] of Object.entries(b)) {
      if (k === '_s') continue;
      if (typeof v === 'string') {
        const stLama = l._s?.[k];
        if ((stLama === 'i' || stLama === 'a') && typeof l[k] === 'string') {
          // Isian AM dan usulan AI sama-sama tidak ditimpa data baru (usulan AI tetap `a`).
          keluar[k] = l[k] as string;
          s[k] = stLama;
        } else {
          keluar[k] = v;
          const st = b._s?.[k];
          if (st) s[k] = st;
        }
      } else {
        keluar[k] = gabung(l[k], v) as Simpul | Simpul[];
      }
    }
    if (Object.keys(s).length > 0) keluar._s = s;
    return keluar;
  }
  return baru;
}

/**
 * Tabel yang susunan barisnya sepenuhnya milik AM (nol sumber data): area lingkup
 * kerja dan kesiapan klien, slide 04. Selalu dipertahankan utuh — tanpa ini baris
 * yang DIHAPUS AM muncul lagi, karena penghapusan tidak meninggalkan daun `i`.
 */
function pertahankanLarikAm(isi: IsiDeck, lama: IsiDeck): IsiDeck {
  return { ...isi, s04: { ...isi.s04, scope: salin(lama.s04.scope), kesiapan: salin(lama.s04.kesiapan) } };
}

/**
 * Gabungkan dokumen yang baru dirakit dari sumber (`baru`) dengan dokumen
 * berjalan (`lama`): daun dan larik yang sudah diisi AM (`i`) atau AI (`a`) tetap, sisanya
 * mengikuti data terbaru. Tabel slide 04 selalu milik `lama`. Label, slide tersembunyi, dan mode milik `lama`.
 */
export function segarkanDok(lama: MasterDeckDok, baru: MasterDeckDok): MasterDeckDok {
  return {
    schema: SKEMA_MASTER_DECK,
    mode: lama.mode,
    isi: pertahankanLarikAm(gabung(lama.isi, baru.isi) as IsiDeck, lama.isi),
    label: { ...lama.label },
    sembunyi: [...lama.sembunyi],
  };
}

/** Bentuk dokumen dari penyimpanan sah? (pagar baca; bukan validasi isi penuh). */
export function dokSah(x: unknown): x is MasterDeckDok {
  if (x === null || typeof x !== 'object') return false;
  const d = x as Partial<MasterDeckDok>;
  return d.schema === SKEMA_MASTER_DECK && typeof d.mode === 'string' && (MODE_DECK as readonly string[]).includes(d.mode)
    && d.isi !== null && typeof d.isi === 'object' && KUNCI_SLIDE.every((k) => typeof (d.isi as IsiDeck)[k] === 'object')
    && d.label !== null && typeof d.label === 'object' && Array.isArray(d.sembunyi);
}
