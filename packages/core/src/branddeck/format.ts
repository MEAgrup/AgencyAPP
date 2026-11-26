/**
 * M22 — format angka Indonesia untuk deck (§2.11.5). Dipakai penyaji (Fase 4)
 * dan QC-11 (angka di narasi wajib cocok dengan nilai payload YANG DIFORMAT).
 * Pemformatan tidak pernah masuk payload (§3.2).
 *
 * Contoh: `Rp275,4 jt`, `162,3 rb`, `3,75%`, `+4,0%`, `−40,1%`, ROAS `5,83`.
 */

const MINUS = '−';

/** Angka dengan titik ribuan dan koma desimal, `desimal` digit tetap. */
export function angka(v: number, desimal = 0): string {
  const neg = v < 0;
  const s = Math.abs(v).toFixed(desimal);
  const [bulat, pecahan] = s.split('.');
  const grup = bulat.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? MINUS : ''}${grup}${pecahan ? `,${pecahan}` : ''}`;
}

/** `Rp275,4 jt` / `Rp1,2 M` / `Rp950 rb` / `Rp950`. */
export function rupiahPendek(v: number): string {
  const a = Math.abs(v);
  const tanda = v < 0 ? MINUS : '';
  if (a >= 1e9) return `${tanda}Rp${angka(a / 1e9, 1)} M`;
  if (a >= 1e6) return `${tanda}Rp${angka(a / 1e6, 1)} jt`;
  if (a >= 1e3) return `${tanda}Rp${angka(a / 1e3, 0)} rb`;
  return `${tanda}Rp${angka(a, 0)}`;
}

/** `162,3 rb` untuk ≥ 100.000, selain itu angka utuh bertitik. */
export function hitunganPendek(v: number): string {
  if (Math.abs(v) >= 1e5) return `${angka(v / 1e3, 1)} rb`;
  return angka(v, 0);
}

/** Pecahan → persen. < 10% dua desimal (`0,71%`, `3,75%`), selain itu satu (`37,0%`). */
export function persen(v: number): string {
  const p = v * 100;
  return `${angka(p, Math.abs(p) < 10 ? 2 : 1)}%`;
}

/** Perubahan bertanda: `+4,0%`, `−40,1%`. */
export function perubahanPersen(v: number): string {
  const p = v * 100;
  return `${p > 0 ? '+' : ''}${angka(p, 1)}%`;
}

export function rasio(v: number): string {
  return angka(v, 2);
}

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** `2026-12-01` → `1 Desember 2026`. */
export function tanggalPanjang(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${BULAN[m - 1]} ${y}`;
}

/** `2026-10` → `Oktober 2026`; `pendek` → `Okt`. */
export function namaBulan(bulan: string, pendek = false): string {
  const [y, m] = bulan.split('-').map(Number);
  const n = BULAN[m - 1];
  return pendek ? n.slice(0, 3) : `${n} ${y}`;
}

// ---------------------------------------------------------------------------
// QC-11 — kanonisasi token angka
// ---------------------------------------------------------------------------

/** Satu literal angka di teks: `Rp275,4 jt`, `0,71%`, `+4,0%`, `233.649`, `1,96×`. */
export const RE_TOKEN_ANGKA = /(?<![\p{L}\d])(?:Rp\.?\s?)?[+\-−]?\d[\d.,]*(?:\s?(?:jt|rb|M|%|×|x)(?![\p{L}]))?/gu;

/** Bentuk kanonis untuk dibandingkan: tanpa `Rp`, spasi, `+`, `×`; minus seragam; titik/koma ujung dibuang. */
export function kanonis(token: string): string {
  let t = token.trim().replace(/^Rp\.?\s?/i, '').replace(/\s+/g, '').replace(/−/g, '-').replace(/^\+/, '');
  t = t.replace(/[×x]$/, '');
  t = t.replace(/[.,]+$/, '');
  return t.toLowerCase();
}

export function tokenAngka(teks: string): string[] {
  return [...teks.matchAll(RE_TOKEN_ANGKA)].map((m) => m[0]);
}

/** Semua bentuk tampil sah untuk satu angka bersatuan (dipakai QC-11). */
export function variasiFormat(v: number, satuan: string): string[] {
  const out = new Set<string>();
  const tambah = (s: string): void => {
    out.add(kanonis(s));
  };
  const nilaiBertanda = v < 0 ? [v, -v] : [v];
  for (const x of nilaiBertanda) {
    if (satuan === 'rupiah') {
      tambah(rupiahPendek(x));
      for (const d of [0, 1, 2]) {
        tambah(`${angka(x / 1e6, d)} jt`);
        tambah(`${angka(x / 1e9, d)} M`);
      }
      for (const d of [0, 1]) tambah(`${angka(x / 1e3, d)} rb`);
      tambah(angka(x, 0));
    } else if (satuan === 'hitungan' || satuan === 'hari') {
      tambah(angka(x, 0));
      tambah(hitunganPendek(x));
      for (const d of [0, 1]) tambah(`${angka(x / 1e3, d)} rb`);
    } else if (satuan === 'persen') {
      for (const d of [0, 1, 2]) tambah(`${angka(x * 100, d)}%`);
    } else if (satuan === 'rasio') {
      for (const d of [0, 1, 2]) tambah(angka(x, d));
      // Selisih antarpersen dalam poin (rumus 1): `−1,2 poin`.
      for (const d of [0, 1, 2]) tambah(angka(x * 100, d));
    }
  }
  return [...out];
}

/** Token sah dari satu tanggal ISO: hari, bulan, tahun, `d/m`, `d/m/yyyy`. */
export function variasiTanggal(iso: string): string[] {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return [String(d), String(d).padStart(2, '0'), String(m), String(y), `${d}/${m}`, `${d}/${m}/${y}`].map(kanonis);
}
