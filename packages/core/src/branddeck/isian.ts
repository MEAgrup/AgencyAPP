/**
 * M22 — bentuk isian AM per kunci (§2.7), satu sumber kebenaran untuk dua hal:
 *
 *  1. **Validasi saat simpan** (domain `tulisIsian`): isian terstruktur yang tidak
 *     sesuai bentuk DITOLAK dengan pesan Bahasa Indonesia, bukan disimpan lalu
 *     diabaikan diam-diam oleh perakit. Keputusan
 *     `docs/decisions/2026-12-17-brand-deck-isian-form-biasa.md`.
 *  2. **Daftar kewajiban klien yang butuh tanggal** (A-14 aset dari klien dan
 *     E-12 ketergantungan tanpa tanggal) dengan kunci stabil yang bisa dibaca
 *     manusia — AM tidak pernah melihat ID internal.
 *
 * Murni: tanpa DB. Berlaku untuk semua klien.
 */
import { RE_ISO_TANGGAL } from './konteks';
import type { InputStrategi, KunciIsian } from './types';

export const LABEL_ISIAN: Readonly<Record<KunciIsian, string>> = {
  persona: 'Kelompok pembeli (persona)',
  lini_produk: 'Lini produk',
  kutipan_ulasan: 'Kutipan ulasan',
  pesan_utama: 'Pesan utama',
  klaim_boleh: 'Klaim yang boleh',
  klaim_tidak_boleh: 'Klaim yang tidak boleh',
  listing_grup: 'Pengelompokan listing',
  posisi_gmv_kategori: 'Posisi GMV kategori',
  volume_kata_kunci: 'Volume kata kunci',
  tindakan_b6: 'Tindakan evaluasi B6',
  langkah_berikutnya: 'Langkah berikutnya',
  tanggal_kewajiban: 'Tanggal kewajiban klien',
  wawasan_penjualan_iklan: 'Wawasan Bisnis: penjualan iklan',
  wawasan_affiliate: 'Wawasan Bisnis: affiliate',
};

/** Isian yang nilainya per channel; selebihnya lintas channel (channel `null`). */
export const ISIAN_PER_CHANNEL: readonly KunciIsian[] = [
  'lini_produk', 'listing_grup', 'posisi_gmv_kategori', 'volume_kata_kunci', 'tindakan_b6',
  'wawasan_penjualan_iklan', 'wawasan_affiliate',
];

/** Batas baris yang benar-benar dipakai perakit — lebih dari ini akan terpotong di deck. */
export const BATAS_BARIS_ISIAN: Readonly<Partial<Record<KunciIsian, number>>> = {
  persona: 2,
  lini_produk: 2,
  kutipan_ulasan: 3,
  tindakan_b6: 3,
  langkah_berikutnya: 3,
};

export const MSG_ISIAN_CHANNEL_WAJIB = '[pilih channel untuk isian ini]';
export const MSG_ISIAN_TANPA_CHANNEL = '[isian ini berlaku lintas channel, jangan pilih channel]';

/** `[isian <label> tidak sah: <alasan>]` — pesan tolak simpan. */
export function pesanIsianTidakSah(kunci: KunciIsian, alasan: string): string {
  return `[isian ${LABEL_ISIAN[kunci]} tidak sah: ${alasan}]`;
}

export type HasilValidasiIsian = { ok: true; nilai: unknown } | { ok: false; pesan: string };

export interface OpsiValidasiIsian {
  /** Kunci kewajiban yang sah untuk deck ini (`kewajibanPerluTanggal`). Wajib untuk `tanggal_kewajiban`. */
  kunciKewajiban?: readonly string[];
}

/** Tanggal ISO `YYYY-MM-DD` yang benar-benar ada di kalender. */
export function tanggalIsoSah(t: unknown): t is string {
  if (typeof t !== 'string' || !RE_ISO_TANGGAL.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

class Tolak extends Error {}

const teksBersih = (x: unknown): string => (typeof x === 'string' ? x.trim() : typeof x === 'number' && Number.isFinite(x) ? String(x) : '');
const obj = (x: unknown): Record<string, unknown> | null =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;

function larik(x: unknown, apa: string): unknown[] {
  if (!Array.isArray(x)) throw new Tolak(`isi sebagai daftar ${apa} lewat formulir`);
  return x;
}

/** Baris objek: buang baris yang semua kolomnya kosong, lalu wajibkan setiap kolom. */
function barisObjek<T extends Record<string, unknown>>(
  x: unknown, kolom: readonly { kunci: string; label: string }[], apa: string,
  bentuk: (o: Record<string, string>, i: number) => T, min = 1, maks?: number,
): T[] {
  const rows = larik(x, apa).map((r, i) => {
    const o = obj(r);
    if (!o) throw new Tolak(`baris ${i + 1} tidak berbentuk ${apa}`);
    return Object.fromEntries(kolom.map((k) => [k.kunci, teksBersih(o[k.kunci])])) as Record<string, string>;
  }).filter((o) => kolom.some((k) => o[k.kunci] !== ''));
  if (rows.length < min) throw new Tolak(`isi minimal ${min} baris ${apa}`);
  if (maks !== undefined && rows.length > maks) throw new Tolak(`maksimal ${maks} baris ${apa}`);
  return rows.map((o, i) => {
    for (const k of kolom) if (o[k.kunci] === '') throw new Tolak(`baris ${i + 1}: kolom ${k.label} wajib diisi`);
    return bentuk(o, i);
  });
}

function wajibTanggal(t: string, baris: number, label = 'Tanggal'): string {
  if (!tanggalIsoSah(t)) throw new Tolak(`baris ${baris}: kolom ${label} harus tanggal yang sah`);
  return t;
}

function daftarId(x: unknown, i: number, apa: string): string[] {
  const ids = (Array.isArray(x) ? x : []).map(teksBersih).filter((s) => s !== '');
  if (ids.length === 0) throw new Tolak(`baris ${i + 1}: pilih minimal satu ${apa}`);
  return [...new Set(ids)];
}

/** Angka volume: angka biasa, atau teks angka dengan pemisah ribuan (`25.000`). */
function angkaVolume(x: unknown): number | null {
  if (typeof x === 'number') return Number.isFinite(x) && x >= 0 ? x : null;
  if (typeof x !== 'string') return null;
  const t = x.trim().replace(/[.,\s](?=\d{3}(\D|$))/g, '');
  if (!/^\d+$/.test(t)) return null;
  return Number(t);
}

/** Kunci stabil kewajiban E-12 (ketergantungan klien). */
export const kunciKewajibanKetergantungan = (id: string): string => `e12:${id}`;
/** Kunci stabil kewajiban A-14 (aset dari klien). */
export const kunciKewajibanAset = (kode: string): string => `a14:${kode}`;

/** Label tampil aset A-14 — cermin `CLIENT_ASSET_LABELS` layar Strategi Section A. */
export const LABEL_ASET_KLIEN: Readonly<Record<string, string>> = {
  foto_produk: 'Foto produk',
  video: 'Video',
  sampel: 'Sampel',
  katalog: 'Katalog',
  budget_iklan: 'Budget iklan',
  host_live: 'Host live',
};

/** Label ramah untuk kode aset; kode tak dikenal dirapikan (`akses_toko` → `Akses toko`), tidak pernah tampil mentah. */
export function labelAsetKlien(kode: string): string {
  const k = LABEL_ASET_KLIEN[kode];
  if (k) return k;
  const t = kode.replace(/_/g, ' ').trim();
  return t === '' ? kode : t.charAt(0).toUpperCase() + t.slice(1);
}

export interface KewajibanPerluTanggal {
  kunci: string;
  label: string;
  sumber: 'A-14' | 'E-12';
}

/**
 * Kewajiban klien yang tanggalnya diisi lewat isian `tanggal_kewajiban`:
 * semua aset A-14, plus butir E-12 yang kolom "kapan"-nya bukan tanggal.
 * Butir C-7 tidak termasuk — tanggalnya kolom deadline Strategi C-7.
 */
export function kewajibanPerluTanggal(s: Pick<InputStrategi, 'ketergantungan' | 'asetDariKlien'>): KewajibanPerluTanggal[] {
  const out: KewajibanPerluTanggal[] = [];
  for (const k of s.ketergantungan) {
    if (k.kapan !== null && RE_ISO_TANGGAL.test(k.kapan)) continue;
    out.push({ kunci: kunciKewajibanKetergantungan(k.id), label: k.item, sumber: 'E-12' });
  }
  for (const a of [...new Set(s.asetDariKlien)]) {
    out.push({ kunci: kunciKewajibanAset(a), label: labelAsetKlien(a), sumber: 'A-14' });
  }
  return out;
}

/**
 * Peta kunci kewajiban → tanggal dari nilai isian `tanggal_kewajiban`. Membaca
 * bentuk kini (`{kunci, tanggal}`) dan bentuk lama (`{ketergantungan_id, tanggal}`);
 * tanggal yang tidak sah diabaikan.
 */
export function petaTanggalKewajiban(nilai: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!Array.isArray(nilai)) return out;
  for (const x of nilai) {
    const o = obj(x);
    if (!o || !tanggalIsoSah(o.tanggal)) continue;
    const kunci = typeof o.kunci === 'string' && o.kunci !== ''
      ? o.kunci
      : o.ketergantungan_id != null && String(o.ketergantungan_id) !== '' ? kunciKewajibanKetergantungan(String(o.ketergantungan_id)) : null;
    if (kunci) out.set(kunci, o.tanggal as string);
  }
  return out;
}

function validasiBentuk(kunci: KunciIsian, nilai: unknown, opsi: OpsiValidasiIsian): unknown {
  const maks = BATAS_BARIS_ISIAN[kunci];
  switch (kunci) {
    case 'pesan_utama':
    case 'wawasan_penjualan_iklan':
    case 'wawasan_affiliate': {
      const t = teksBersih(nilai);
      if (typeof nilai !== 'string' || t === '') throw new Tolak('teks wajib diisi');
      return t;
    }
    case 'klaim_boleh':
    case 'klaim_tidak_boleh': {
      const items = larik(nilai, 'klaim').map(teksBersih).filter((s) => s !== '');
      if (items.length === 0) throw new Tolak('isi minimal satu klaim');
      return items;
    }
    case 'persona':
      return barisObjek(nilai, [
        { kunci: 'kelompok', label: 'Kelompok' }, { kunci: 'usia', label: 'Usia' },
        { kunci: 'kota', label: 'Kota' }, { kunci: 'pemicu', label: 'Pemicu beli' },
      ], 'kelompok pembeli', (o) => ({ kelompok: o.kelompok, usia: o.usia, kota: o.kota, pemicu: o.pemicu }), 1, maks);
    case 'kutipan_ulasan':
      return barisObjek(nilai, [
        { kunci: 'teks', label: 'Teks ulasan' }, { kunci: 'produk', label: 'Produk' }, { kunci: 'sumber', label: 'Sumber' },
      ], 'kutipan ulasan', (o) => ({ teks: o.teks, produk: o.produk, sumber: o.sumber }), 1, maks);
    case 'langkah_berikutnya':
      return barisObjek(nilai, [{ kunci: 'langkah', label: 'Langkah' }, { kunci: 'tanggal', label: 'Tanggal' }],
        'langkah', (o, i) => ({ langkah: o.langkah, tanggal: wajibTanggal(o.tanggal, i + 1) }), 1, maks);
    case 'tindakan_b6':
      return barisObjek(nilai, [{ kunci: 'aksi', label: 'Tindakan' }, { kunci: 'pic', label: 'PIC' }, { kunci: 'tanggal', label: 'Tanggal' }],
        'tindakan', (o, i) => ({ aksi: o.aksi, pic: o.pic, tanggal: wajibTanggal(o.tanggal, i + 1) }), 1, maks);
    case 'lini_produk':
    case 'listing_grup': {
      const kolomId = kunci === 'lini_produk' ? 'sku_ids' : 'platform_product_ids';
      const rows = larik(nilai, kunci === 'lini_produk' ? 'lini produk' : 'grup listing').map((r, i) => {
        const o = obj(r);
        if (!o) throw new Tolak(`baris ${i + 1} tidak berbentuk daftar`);
        return { nama: teksBersih(o.nama), ids: Array.isArray(o[kolomId]) ? o[kolomId] : [] };
      }).filter((r) => r.nama !== '' || (r.ids as unknown[]).length > 0);
      if (rows.length === 0) throw new Tolak('isi minimal satu baris');
      if (maks !== undefined && rows.length > maks) throw new Tolak(`maksimal ${maks} baris`);
      return rows.map((r, i) => {
        if (r.nama === '') throw new Tolak(`baris ${i + 1}: kolom Nama wajib diisi`);
        return { nama: r.nama, [kolomId]: daftarId(r.ids, i, 'produk') };
      });
    }
    case 'volume_kata_kunci': {
      const rows = larik(nilai, 'kata kunci').map((r, i) => {
        const o = obj(r);
        if (!o) throw new Tolak(`baris ${i + 1} tidak berbentuk kata kunci`);
        return { keyword: teksBersih(o.keyword), volume: o.volume };
      }).filter((r) => r.keyword !== '' || (r.volume !== null && r.volume !== undefined && r.volume !== ''));
      if (rows.length === 0) throw new Tolak('isi minimal satu kata kunci');
      return rows.map((r, i) => {
        if (r.keyword === '') throw new Tolak(`baris ${i + 1}: kolom Kata kunci wajib diisi`);
        const v = angkaVolume(r.volume);
        if (v === null) throw new Tolak(`baris ${i + 1}: kolom Volume harus angka`);
        return { keyword: r.keyword, volume: v };
      });
    }
    case 'posisi_gmv_kategori': {
      const o = obj(nilai);
      if (!o) throw new Tolak('isi tanggal, sumber, dan peringkat lewat formulir');
      const tanggal = teksBersih(o.tanggal);
      if (!tanggalIsoSah(tanggal)) throw new Tolak('kolom Tanggal panel harus tanggal yang sah');
      const sumber = teksBersih(o.sumber);
      if (sumber === '') throw new Tolak('kolom Sumber panel wajib diisi');
      const peringkat = barisObjek(o.peringkat, [{ kunci: 'toko', label: 'Nama toko' }, { kunci: 'posisi', label: 'Posisi' }],
        'peringkat', (r, i) => {
          const p = Number(r.posisi);
          if (!Number.isInteger(p) || p < 1) throw new Tolak(`baris ${i + 1}: kolom Posisi harus angka bulat mulai 1`);
          return { toko: r.toko, posisi: p };
        });
      return { tanggal, sumber, peringkat };
    }
    case 'tanggal_kewajiban': {
      const sah = opsi.kunciKewajiban ?? [];
      if (sah.length === 0) throw new Tolak('Strategi belum punya kewajiban klien yang perlu tanggal');
      const rows = larik(nilai, 'tanggal kewajiban').map((r, i) => {
        const o = obj(r);
        if (!o) throw new Tolak(`baris ${i + 1} tidak berbentuk tanggal kewajiban`);
        const k = teksBersih(o.kunci) || (o.ketergantungan_id != null ? kunciKewajibanKetergantungan(String(o.ketergantungan_id)) : '');
        return { kunci: k, tanggal: teksBersih(o.tanggal) };
      }).filter((r) => r.tanggal !== '');
      if (rows.length === 0) throw new Tolak('isi minimal satu tanggal');
      const dilihat = new Set<string>();
      return rows.map((r, i) => {
        if (!sah.includes(r.kunci)) throw new Tolak(`baris ${i + 1}: kewajiban tidak ada di Strategi aktif, muat ulang halaman`);
        if (dilihat.has(r.kunci)) throw new Tolak(`baris ${i + 1}: kewajiban yang sama diisi dua kali`);
        dilihat.add(r.kunci);
        return { kunci: r.kunci, tanggal: wajibTanggal(r.tanggal, i + 1) };
      });
    }
    default: {
      const _never: never = kunci;
      throw new Tolak(`jenis isian ${String(_never)} tidak dikenal`);
    }
  }
}

/**
 * Validasi + normalisasi satu isian. Nilai yang dikembalikan adalah bentuk
 * kanonik yang dibaca perakit (teks dirapikan, baris kosong dibuang).
 */
export function validasiIsian(kunci: KunciIsian, nilai: unknown, opsi: OpsiValidasiIsian = {}): HasilValidasiIsian {
  try {
    return { ok: true, nilai: validasiBentuk(kunci, nilai, opsi) };
  } catch (e) {
    if (e instanceof Tolak) return { ok: false, pesan: pesanIsianTidakSah(kunci, e.message) };
    throw e;
  }
}
