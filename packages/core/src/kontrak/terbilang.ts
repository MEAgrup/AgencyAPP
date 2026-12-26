/**
 * Terbilang — angka ke kata bahasa Indonesia untuk isian kontrak (03 Instruksi
 * Draft Otomatis §4: "Nilai uang ditulis dengan angka dan terbilang:
 * Rp18.000.000 (delapan belas juta rupiah)"; persen: "2% (dua persen)").
 *
 * Murni, tanpa I/O. Bilangan bulat saja: pecahan rupiah DITOLAK (kontrak tidak
 * menulis sen; nilai bersen tetap kurung siku di draft dan muncul di Ringkasan).
 * Persen boleh desimal (mis. 2,5%) — ditulis "dua koma lima persen".
 */

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];
const SKALA = ['', 'ribu', 'juta', 'miliar', 'triliun'];

export class TerbilangError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KontrakTerbilangError';
  }
}

/** Tiga digit (0..999) → kata; '' untuk 0. */
function ratusan(n: number): string {
  const r = Math.floor(n / 100);
  const sisa = n % 100;
  const bagian: string[] = [];
  if (r === 1) bagian.push('seratus');
  else if (r > 1) bagian.push(`${SATUAN[r]} ratus`);
  if (sisa > 0) {
    if (sisa < 10) bagian.push(SATUAN[sisa]);
    else if (sisa === 10) bagian.push('sepuluh');
    else if (sisa === 11) bagian.push('sebelas');
    else if (sisa < 20) bagian.push(`${SATUAN[sisa - 10]} belas`);
    else {
      const p = Math.floor(sisa / 10);
      const s = sisa % 10;
      bagian.push(s === 0 ? `${SATUAN[p]} puluh` : `${SATUAN[p]} puluh ${SATUAN[s]}`);
    }
  }
  return bagian.join(' ');
}

/**
 * terbilang — bilangan bulat ≥ 0 (bigint atau number bulat) → kata. "nol" untuk 0.
 * Menolak negatif, pecahan, NaN, dan nilai ≥ 10^15 (di luar kolom uang).
 */
export function terbilang(nilai: bigint | number): string {
  let n: bigint;
  if (typeof nilai === 'number') {
    if (!Number.isFinite(nilai) || !Number.isInteger(nilai)) {
      throw new TerbilangError('terbilang: hanya bilangan bulat');
    }
    n = BigInt(nilai);
  } else {
    n = nilai;
  }
  if (n < 0n) throw new TerbilangError('terbilang: bilangan negatif ditolak');
  if (n >= 10n ** 15n) throw new TerbilangError('terbilang: nilai terlalu besar');
  if (n === 0n) return 'nol';
  const kelompok: number[] = [];
  let v = n;
  while (v > 0n) {
    kelompok.push(Number(v % 1000n));
    v /= 1000n;
  }
  const kata: string[] = [];
  for (let i = kelompok.length - 1; i >= 0; i--) {
    const g = kelompok[i];
    if (g === 0) continue;
    if (i === 1 && g === 1) {
      kata.push('seribu');
      continue;
    }
    const k = ratusan(g);
    kata.push(SKALA[i] === '' ? k : `${k} ${SKALA[i]}`);
  }
  return kata.join(' ');
}

/** Kelompok ribuan bertitik: 18000000 → "18.000.000". */
export function angkaBertitik(n: bigint): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * rupiahKontrak — nilai uang dalam SATUAN RUPIAH (bukan sen) → format kontrak
 * "Rp18.000.000 (delapan belas juta rupiah)".
 */
export function rupiahKontrak(rupiah: bigint): string {
  return `Rp${angkaBertitik(rupiah)} (${terbilang(rupiah)} rupiah)`;
}

/**
 * Money (sen, `@cdps/core` money) → rupiah bulat, atau null bila ada pecahan sen
 * atau ≤ 0 (tidak pernah ditulis ke kontrak; tetap kurung siku).
 */
export function senKeRupiahBulat(sen: bigint): bigint | null {
  if (sen <= 0n || sen % 100n !== 0n) return null;
  return sen / 100n;
}

const RE_PERSEN = /^(\d{1,3})(?:[.,](\d{1,2}))?$/;

/**
 * Validasi teks persen ("2", "2.5", "2,5"); kembalikan bentuk kanonik dengan
 * koma desimal ("2,5") atau null bila tidak sah / > 100.
 */
export function normalisasiPersen(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim();
  const m = RE_PERSEN.exec(s);
  if (m === null) return null;
  const bulat = Number(m[1]);
  const pecahan = (m[2] ?? '').replace(/0+$/, '');
  if (bulat > 100 || (bulat === 100 && pecahan !== '')) return null;
  return pecahan === '' ? String(bulat) : `${bulat},${pecahan}`;
}

/**
 * persenKontrak — "2" → "2% (dua persen)"; "2,5" → "2,5% (dua koma lima persen)".
 * Digit pecahan dibaca satu per satu ("2,05" → "dua koma nol lima").
 */
export function persenKontrak(raw: string): string {
  const p = normalisasiPersen(raw);
  if (p === null) throw new TerbilangError('persen tidak sah');
  const [bulat, pecahan] = p.split(',');
  let kata = terbilang(Number(bulat));
  if (pecahan !== undefined) {
    kata += ' koma ' + [...pecahan].map((d) => (d === '0' ? 'nol' : SATUAN[Number(d)])).join(' ');
  }
  return `${p}% (${kata} persen)`;
}

/** Nilai persen sebagai pecahan bigint: "2,5" → {pembilang: 25n, skala: 1}. */
export function persenKePecahan(p: string): { pembilang: bigint; skala: number } {
  const [bulat, pecahan = ''] = p.split(',');
  return { pembilang: BigInt(bulat + pecahan), skala: pecahan.length };
}
