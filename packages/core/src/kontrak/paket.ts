/**
 * Paket kontrak (follow-up 3 PR #616, keputusan Yohan 16 Des 2026; peta
 * 05-PETA-JASA-KE-SPK-UNTUK-CDPS v2.2). MURNI — tanpa DB.
 *
 *  1. Qty di SEMUA kontrak = isian manual per kontrak; angka di peta hanya
 *     prefill (nilai default), bukan terkunci.
 *  2. Satu SPK per keluarga jasa (kode template 2A…2T) dengan PILIHAN PAKET.
 *  3. Validasi pelindung MEA:
 *       naik_bebas   — angka keluaran; naik/turun bebas (Sales boleh memberi bonus).
 *       turun_kuning — angka pelindung MEA (anggaran iklan minimum, SES minimum,
 *                      komisi Affiliator minimum, rating minimum, selisih komisi…);
 *                      diturunkan dari default ⇒ KUNING (perlu paraf Direksi).
 *       naik_kuning  — batas yang melonggarkan bila diperbesar (batas Free Ads).
 *       tidak_ada    — tanpa validasi arah.
 *     Jangka waktu dipendekkan dari default sementara SEMUA angka keluaran
 *     (naik_bebas) sama/lebih besar dari default ⇒ KUNING.
 *  4. Default kosong ("tanpa standar") ⇒ wajib diisi manual.
 *  5. Lampiran 2: teks placeholder per kode template (berkas di
 *     `docs/legal/templates/2x-lampiran-2-<t>-placeholder.md`), variabel
 *     `{{kunci}}`; blok `{{#kunci}}…{{/kunci}}` hanya dicetak bila isiannya
 *     terisi (dipakai batas Free Ads 2Q). Mengganti teks resmi = mengganti
 *     berkas, tanpa mengubah kode.
 */
import { angkaBertitik, persenKontrak, rupiahKontrak, terbilang } from './terbilang';

export type StatusModul = 'ya' | 'tidak' | 'opsional';
export type StatusPaket = 'siap' | 'default_perlu_konfirmasi' | 'bukan_kontrak_agency';
export type TipeIsian = 'angka' | 'teks' | 'pilihan' | 'uang_idr' | 'uang_usd' | 'persen' | 'ya_tidak';
export type ArahPelindung = 'naik_bebas' | 'turun_kuning' | 'naik_kuning' | 'tidak_ada';

export const TIPE_ISIAN: readonly TipeIsian[] = ['angka', 'teks', 'pilihan', 'uang_idr', 'uang_usd', 'persen', 'ya_tidak'];

/** Kunci isian jangka waktu (hari) — dimiliki setiap paket kontrak Agency. */
export const KUNCI_JANGKA_WAKTU = 'jangka_waktu';

/** Template yang tidak dipakai untuk kontrak BARU (draft lama tetap bisa dibuka). */
export const TEMPLATE_BEKU: Readonly<Record<string, string>> = {
  '2E': '2E dibekukan untuk kontrak baru (endorsement dipecah ke 2N/2O/2P/2T, keputusan 16 Des 2026)',
  '2C': '2C tidak dijual ke klien baru (keputusan 16 Des 2026)',
};

export interface DefPaket {
  kodePaket: string;
  kodeTemplate: string;
  namaPaket: string;
  modulA: StatusModul;
  modulB: StatusModul;
  modulC: StatusModul;
  durasiDefaultHari: number | null;
  status: StatusPaket;
  aktif: boolean;
}

export interface DefIsian {
  key: string;
  urutan: number;
  label: string;
  tipe: TipeIsian;
  /** null = "tanpa standar" (wajib diisi manual). */
  nilaiDefault: string | null;
  opsi: string[] | null;
  arahPelindung: ArahPelindung;
  satuan: string | null;
  petunjuk: string | null;
  /** "kunci=nilai": isian wajib bila isian lain bernilai itu. */
  wajibJika: string | null;
  /** Baris Lembar Data C yang ikut diisi dari isian ini. */
  lembarData: 'jangka_waktu' | 'anggaran_iklan_minimum' | null;
}

export type NilaiIsian = Record<string, string | null>;

export interface IsianKuning {
  key: string;
  label: string;
  /** Kalimat untuk bagian F / persetujuan Direksi. */
  teks: string;
}

export interface HasilValidasiIsian {
  /** Nilai ternormalisasi untuk disimpan (kunci = definisi paket; kosong ⇒ null). */
  nilai: NilaiIsian;
  /** Kesalahan format — menolak simpan. */
  galat: string[];
  /** Penyimpangan KUNING otomatis (paraf Direksi). */
  kuning: IsianKuning[];
  /** Label isian wajib yang masih kosong — memblokir [Final]. */
  wajibKosong: string[];
}

/** Nama jasa untuk pencocokan peta: trim + spasi beruntun jadi satu. Huruf besar/kecil TIDAK diubah ("persis"). */
export function normalNamaJasa(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

const kosong = (v: string | null | undefined): boolean => v === null || v === undefined || v.trim() === '';

/** Angka Indonesia ("1.500.000", "4,2", "300000") → number; null bila tidak sah. */
export function uraiAngka(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, '');
  if (t === '') return null;
  let n: string;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) n = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d+(,\d+)?$/.test(t)) n = t.replace(',', '.');
  else if (/^\d+\.\d+$/.test(t)) n = t; // "4.2" diterima sebagai desimal
  else return null;
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

/** Kanonik simpan: bilangan bulat tanpa pemisah; desimal dengan koma. */
function kanonAngka(v: number): string {
  return Number.isInteger(v) ? String(v) : String(v).replace('.', ',');
}

/** Validasi + normalisasi satu nilai; mengembalikan nilai kanonik atau galat. */
function normalNilai(def: DefIsian, raw: string): { nilai: string } | { galat: string } {
  const t = raw.trim();
  switch (def.tipe) {
    case 'teks':
      return t.length > 500 ? { galat: `[${def.label}: maksimal 500 karakter]` } : { nilai: t };
    case 'pilihan':
      if (def.opsi !== null && def.opsi.length > 0 && !def.opsi.includes(t)) {
        return { galat: `[${def.label}: pilih salah satu dari ${def.opsi.join(' / ')}]` };
      }
      return t.length > 200 ? { galat: `[${def.label}: maksimal 200 karakter]` } : { nilai: t };
    case 'ya_tidak':
      return t === 'ya' || t === 'tidak' ? { nilai: t } : { galat: `[${def.label}: isi "ya" atau "tidak"]` };
    case 'uang_idr':
    case 'uang_usd': {
      const v = uraiAngka(t);
      if (v === null || !Number.isInteger(v) || v < 0) return { galat: `[${def.label}: isi angka bulat tanpa desimal]` };
      return { nilai: String(v) };
    }
    case 'persen': {
      const v = uraiAngka(t);
      if (v === null || v < 0 || v > 100) return { galat: `[${def.label}: isi persen 0–100]` };
      return { nilai: kanonAngka(v) };
    }
    case 'angka': {
      const v = uraiAngka(t);
      if (v === null || v < 0) return { galat: `[${def.label}: isi angka]` };
      return { nilai: kanonAngka(v) };
    }
  }
}

/** Nilai default kanonik (seed sudah kanonik; tetap dinormalisasi supaya perbandingan konsisten). */
export function nilaiDefaultIsian(defs: readonly DefIsian[]): NilaiIsian {
  const out: NilaiIsian = {};
  for (const d of defs) {
    if (kosong(d.nilaiDefault)) { out[d.key] = null; continue; }
    const n = normalNilai(d, d.nilaiDefault as string);
    out[d.key] = 'nilai' in n ? n.nilai : (d.nilaiDefault as string);
  }
  return out;
}

function angkaDari(d: DefIsian, v: string | null): number | null {
  if (kosong(v) || d.tipe === 'teks' || d.tipe === 'pilihan' || d.tipe === 'ya_tidak') return null;
  return uraiAngka(v as string);
}

/** Tampilan singkat nilai di pesan validasi. */
function tampilRingkas(d: DefIsian, v: string): string {
  if (d.tipe === 'uang_idr') return `Rp${angkaBertitik(BigInt(v))}`;
  if (d.tipe === 'uang_usd') return `USD ${angkaBertitik(BigInt(v))}`;
  if (d.tipe === 'persen') return `${v}%`;
  return v;
}

/**
 * validasiIsianPaket — normalisasi nilai masuk terhadap definisi paket, lalu
 * tandai KUNING. Kunci yang tidak dikenal ditolak (mencegah isian liar). Nilai
 * yang tidak dikirim memakai default paket.
 */
export function validasiIsianPaket(defs: readonly DefIsian[], masuk: Readonly<Record<string, unknown>>): HasilValidasiIsian {
  const galat: string[] = [];
  const kenal = new Set(defs.map((d) => d.key));
  for (const k of Object.keys(masuk)) if (!kenal.has(k)) galat.push(`[isian "${k}" tidak dikenal untuk paket ini]`);
  const dflt = nilaiDefaultIsian(defs);
  const nilai: NilaiIsian = {};
  for (const d of defs) {
    const raw = Object.prototype.hasOwnProperty.call(masuk, d.key) ? masuk[d.key] : dflt[d.key];
    if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) { nilai[d.key] = null; continue; }
    if (typeof raw !== 'string' && typeof raw !== 'number') { galat.push(`[${d.label}: format tidak sah]`); continue; }
    const n = normalNilai(d, String(raw));
    if ('galat' in n) galat.push(n.galat);
    else nilai[d.key] = n.nilai;
  }

  // Wajib: default kosong ("tanpa standar") atau wajib_jika terpenuhi.
  const wajibKosong: string[] = [];
  for (const d of defs) {
    if (nilai[d.key] !== null && nilai[d.key] !== undefined) continue;
    let wajib = d.nilaiDefault === null && d.wajibJika === null && d.key !== 'batas_free_ads';
    if (d.wajibJika !== null) {
      const [k, v] = d.wajibJika.split('=');
      wajib = nilai[k] === v;
    }
    if (wajib) wajibKosong.push(d.label);
  }

  // KUNING.
  const kuning: IsianKuning[] = [];
  for (const d of defs) {
    if (d.key === KUNCI_JANGKA_WAKTU) continue;
    const def = angkaDari(d, dflt[d.key]);
    const v = angkaDari(d, nilai[d.key] ?? null);
    if (def === null || v === null) continue;
    if (d.arahPelindung === 'turun_kuning' && v < def) {
      kuning.push({ key: d.key, label: d.label,
        teks: `${d.label} diturunkan dari ${tampilRingkas(d, dflt[d.key] as string)} menjadi ${tampilRingkas(d, nilai[d.key] as string)} (di bawah standar pelindung MEA).` });
    }
    if (d.arahPelindung === 'naik_kuning' && v > def) {
      kuning.push({ key: d.key, label: d.label,
        teks: `${d.label} diperbesar dari ${tampilRingkas(d, dflt[d.key] as string)} menjadi ${tampilRingkas(d, nilai[d.key] as string)} (melonggarkan pelindung MEA).` });
    }
  }
  const dJangka = defs.find((d) => d.key === KUNCI_JANGKA_WAKTU);
  if (dJangka !== undefined) {
    const def = angkaDari(dJangka, dflt[dJangka.key]);
    const v = angkaDari(dJangka, nilai[dJangka.key] ?? null);
    if (def !== null && v !== null && v < def) {
      const qtyTurun = defs.some((d) => {
        if (d.arahPelindung !== 'naik_bebas') return false;
        const a = angkaDari(d, dflt[d.key]);
        const b = angkaDari(d, nilai[d.key] ?? null);
        return a !== null && b !== null && b < a;
      });
      if (!qtyTurun) {
        kuning.push({ key: dJangka.key, label: dJangka.label,
          teks: `Jangka waktu dipendekkan dari ${def} hari menjadi ${v} hari dengan jumlah keluaran sama atau lebih besar.` });
      }
    }
  }
  return { nilai, galat, kuning, wajibKosong };
}

/** Teks kontrak satu nilai isian: bilangan bulat + terbilang, uang Rp/USD, persen. */
export function teksNilaiIsian(d: DefIsian, v: string): string {
  const satuan = d.satuan !== null && d.key !== KUNCI_JANGKA_WAKTU ? ` ${d.satuan}` : '';
  switch (d.tipe) {
    case 'uang_idr':
      return `${rupiahKontrak(BigInt(v))}${satuan}`;
    case 'uang_usd':
      return `USD ${angkaBertitik(BigInt(v))} (${terbilang(BigInt(v))} dolar Amerika Serikat)${satuan}`;
    case 'persen':
      return `${persenKontrak(v.replace('.', ','))}${satuan}`;
    case 'angka': {
      const n = uraiAngka(v);
      const dasar = n !== null && Number.isInteger(n) ? `${angkaBertitik(BigInt(n))} (${terbilang(BigInt(n))})` : v;
      return d.key === KUNCI_JANGKA_WAKTU ? `${dasar} hari kalender` : `${dasar}${satuan}`;
    }
    default:
      return `${v}${satuan}`;
  }
}

/** Kurung siku untuk isian kosong (disorot di docx, dilaporkan di Ringkasan). */
export function kurungIsian(d: DefIsian): string {
  return `[${d.label.toLowerCase()}]`;
}

/** Huruf Lampiran 2 dari kode template ("2J" → "J"). */
export function hurufLampiran2(kodeTemplate: string): string {
  return /^2[A-Z]$/.test(kodeTemplate) ? kodeTemplate.slice(1) : kodeTemplate;
}

const RE_VAR = /\{\{([a-z_][a-z0-9_]*)\}\}/g;
const RE_BLOK = /\{\{#([a-z_][a-z0-9_]*)\}\}([\s\S]*?)\{\{\/\1\}\}/g;

/**
 * renderLampiran2 — isi berkas placeholder Lampiran 2 per kode template.
 * Mengembalikan baris markdown mulai heading `## LAMPIRAN 2-…`.
 *  - `{{#k}}…{{/k}}` dicetak hanya bila isian `k` terisi.
 *  - baris yang memuat `{{k}}` untuk kunci yang TIDAK dimiliki paket dihapus.
 *  - `{{k}}` kosong ⇒ kurung siku (disorot).
 */
export function renderLampiran2(md: string, paket: DefPaket, defs: readonly DefIsian[], nilai: NilaiIsian): string[] {
  const perKey = new Map(defs.map((d) => [d.key, d]));
  const umum: Record<string, string> = {
    nama_paket: paket.namaPaket,
    kode_paket: paket.kodePaket,
    kode_lampiran: `Lampiran 2-${hurufLampiran2(paket.kodeTemplate)}`,
  };
  const terisi = (k: string): boolean => perKey.has(k) && !kosong(nilai[k]);
  const teks = md.replace(/\r\n/g, '\n').replace(RE_BLOK, (_m, k: string, isi: string) => (terisi(k) ? isi : ''));
  const out: string[] = [];
  let mulai = false;
  for (const raw of teks.split('\n')) {
    const t = raw.replace(/\s+$/, '');
    if (t.startsWith('<!--')) continue;
    if (!mulai) {
      if (!/^##\s+LAMPIRAN 2/.test(t)) continue;
      mulai = true;
    }
    const kunci = [...t.matchAll(RE_VAR)].map((m) => m[1]);
    if (kunci.some((k) => umum[k] === undefined && !perKey.has(k))) continue;
    if (t === '' && raw.trim() === '' && out.length > 0 && out[out.length - 1] === '') continue;
    out.push(t.replace(RE_VAR, (_m, k: string) => {
      if (umum[k] !== undefined) return umum[k];
      const d = perKey.get(k) as DefIsian;
      const v = nilai[k];
      return kosong(v) ? kurungIsian(d) : teksNilaiIsian(d, (v as string).trim());
    }));
  }
  if (!mulai) throw new Error('placeholder Lampiran 2 tidak memuat heading "## LAMPIRAN 2"');
  return out;
}

/** Modul aktif untuk satu paket + keputusan komisi/binding tim. */
export function modulAktif(paket: DefPaket, opsi: { komisiDipilih: boolean; tanpaKomisi: boolean; tanpaBinding: boolean }): {
  a: boolean; b: boolean; c: boolean;
} {
  const a = paket.modulA === 'ya' ? !opsi.tanpaKomisi : paket.modulA === 'opsional' ? opsi.komisiDipilih : false;
  // Modul B/C "opsional" tidak ada di peta v2.2; diperlakukan mati sampai ada aturan.
  const b = paket.modulB === 'ya' && !opsi.tanpaBinding;
  const c = paket.modulC === 'ya';
  return { a, b, c };
}
