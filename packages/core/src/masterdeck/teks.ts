/**
 * M23 Master Deck AM — format & baca angka gaya deck acuan.
 *
 * Deck menulis angka RINGKAS (`Rp110,4 jt`, `16,8 rb`, `6,50×`, `4,36%`), bukan
 * format rupiah penuh aturan rumah #7 — itu format laporan/keuangan, sedangkan
 * ini slide presentasi yang bentuknya ditetapkan deck acuan tim. Pembagian nol
 * tetap tidak pernah menjadi galat: pemanggil menerima `null` dan menampilkan
 * `[perlu data]` atau `—`.
 */

const NBSP_MINUS = '−';

function desimal(n: number, digit: number): string {
  const [bulat, pecah] = Math.abs(n).toFixed(digit).split('.');
  const ribuan = bulat.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? NBSP_MINUS : '') + ribuan + (pecah ? `,${pecah}` : '');
}

/** `3.733`, `731` — bilangan bulat dengan pemisah ribuan titik. */
export function bilangan(n: number): string {
  return desimal(Math.round(n), 0);
}

/** `485 rb`, `16,8 rb`, `2,1 rb`, `940`, `1,2 jt`. */
export function angkaRingkas(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${desimal(n / 1e9, a >= 1e10 ? 1 : 2)} M`;
  if (a >= 1e6) return `${desimal(n / 1e6, 1)} jt`;
  if (a >= 1e5) return `${desimal(n / 1e3, 0)} rb`;
  if (a >= 1e3) return `${desimal(n / 1e3, 1)} rb`;
  return desimal(n, 0);
}

/** `Rp110,4 jt`, `Rp151 rb`, `Rp1,25 M`, `Rp950`. */
export function rpRingkas(n: number): string {
  const a = Math.abs(n);
  const tanda = n < 0 ? NBSP_MINUS : '';
  if (a >= 1e9) return `${tanda}Rp${desimal(a / 1e9, 2)} M`;
  if (a >= 1e6) return `${tanda}Rp${desimal(a / 1e6, 1)} jt`;
  if (a >= 1e3) return `${tanda}Rp${desimal(a / 1e3, 0)} rb`;
  return `${tanda}Rp${desimal(a, 0)}`;
}

/** Angka juta tanpa satuan untuk sumbu grafik `(Rp jt)`: `110,4`. */
export function jutaPolos(n: number): string {
  return desimal(n / 1e6, 1);
}

/** Pecahan → `4,36%`. */
export function persenTeks(pecahan: number, digit = 1): string {
  return `${desimal(pecahan * 100, digit)}%`;
}

/** `6,50×`. */
export function kaliTeks(n: number, digit = 2): string {
  return `${desimal(n, digit)}×`;
}

/** Perubahan relatif → `+195%`, `−1%`. `null` bila pembanding kosong/nol. */
export function deltaTeks(kini: number | null, lalu: number | null): string | null {
  if (kini === null || lalu === null || lalu === 0) return null;
  const p = Math.round(((kini - lalu) / Math.abs(lalu)) * 100);
  return `${p >= 0 ? '+' : NBSP_MINUS}${Math.abs(p)}%`;
}

const SATUAN: readonly [RegExp, number][] = [
  [/^\s*(m|miliar|milyar)\b/i, 1e9],
  [/^\s*(jt|juta)\b/i, 1e6],
  [/^\s*(rb|ribu)\b/i, 1e3],
];

/**
 * Baca angka PERTAMA dari teks tampil gaya Indonesia: titik = ribuan, koma =
 * desimal, `−`/`-` = minus, akhiran `rb`/`jt`/`M` = pengali. `≥Rp645 rb` → 645000,
 * `4,36%` → 4.36, `6,50×` → 6.5, `[perlu data]` → null.
 */
export function angkaDariTeks(teks: string | null | undefined): number | null {
  if (typeof teks !== 'string') return null;
  const m = /([−-])?\s*(?:Rp\s*)?(\d[\d.]*(?:,\d+)?)/.exec(teks);
  if (!m) return null;
  const mentah = m[2];
  // `1.234` (ribuan) vs `1.5` (titik desimal ala Inggris tidak dipakai deck) → titik selalu ribuan.
  const n = Number(mentah.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  const sisa = teks.slice(m.index + m[0].length);
  let kali = 1;
  for (const [re, k] of SATUAN) {
    if (re.test(sisa)) {
      kali = k;
      break;
    }
  }
  return (m[1] ? -1 : 1) * n * kali;
}

/** Capaian aktual terhadap target. Target berawalan `≤` (KPI biaya) dibalik: target ÷ aktual. */
export function capaianTeks(aktual: string, target: string): number | null {
  const a = angkaDariTeks(aktual);
  const t = angkaDariTeks(target);
  if (a === null || t === null || a === 0 || t === 0) return null;
  return /^\s*(≤|<=|<)/.test(target) ? t / a : a / t;
}

export type Nada = 'baik' | 'awas' | 'buruk' | 'netral';

const KATA_BAIK = ['on track', 'baik', 'siap', 'in scope', 'aman', 'tercapai', 'selesai', 'aktif'];
const KATA_AWAS = ['perhatian', 'proses', 'berisiko', 'waspada', 'tahan'];
const KATA_BURUK = ['di bawah', 'kurang', 'pending', 'di luar', 'meleset', 'terlambat', 'buruk', 'gagal'];

/** Warna lencana status dibaca dari KATA-nya, supaya AM cukup mengetik teks. */
export function nadaStatus(teks: string): Nada {
  const t = teks.trim().toLowerCase();
  if (t === '') return 'netral';
  if (KATA_BURUK.some((k) => t.includes(k))) return 'buruk';
  if (KATA_AWAS.some((k) => t.includes(k))) return 'awas';
  if (KATA_BAIK.some((k) => t.includes(k))) return 'baik';
  return 'netral';
}

/** Aturan status deck acuan: ≥95% On track, 85–94% Perhatian, <85% Di bawah. */
export function statusCapaian(capaian: number | null): string | null {
  if (capaian === null) return null;
  if (capaian >= 0.95) return 'On track';
  if (capaian >= 0.85) return 'Perhatian';
  return 'Di bawah';
}

const BULAN_PENDEK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** `2026-11-01` → `Nov`. */
export function bulanPendek(iso: string): string {
  return BULAN_PENDEK[Number(iso.slice(5, 7)) - 1] ?? iso;
}
export function bulanPanjang(iso: string): string {
  return BULAN_PANJANG[Number(iso.slice(5, 7)) - 1] ?? iso;
}

/** `2026-11-01`,`2026-11-30` → `01 Nov – 30 Nov 2026`. */
export function rentangTeks(mulai: string, selesai: string): string {
  const t = (iso: string) => `${iso.slice(8, 10)} ${bulanPendek(iso)}`;
  const tahunSama = mulai.slice(0, 4) === selesai.slice(0, 4);
  return `${t(mulai)}${tahunSama ? '' : ` ${mulai.slice(0, 4)}`} – ${t(selesai)} ${selesai.slice(0, 4)}`;
}

/** `2026-11-16` → `16/11`. */
export function tanggalPendek(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}
