/**
 * Nomor SPK & tanggal kontrak (Lembar Data A).
 *
 * Format persis template: `[nomor urut]/JS/ADM-MEA/SPK/[bulan romawi]/[tahun]`.
 * Bulan & tahun = tanggal FINALISASI zona Asia/Jakarta (pemanggil memberi
 * bulan/tahun hasil `tz`). Nomor urut dialokasikan atomik di DB
 * (`kontrak_nomor_spk_berikut`), BUKAN di sini — modul ini murni format.
 */

const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/** Bulan 1..12 → romawi (I..XII). Di luar rentang → error. */
export function romawiBulan(bulan: number): string {
  if (!Number.isInteger(bulan) || bulan < 1 || bulan > 12) {
    throw new RangeError(`bulan di luar rentang: ${bulan}`);
  }
  return ROMAWI[bulan - 1];
}

export const SEGMEN_TETAP_NOMOR_SPK = 'JS/ADM-MEA/SPK';

/** Nomor final: `{urut}/JS/ADM-MEA/SPK/{romawi}/{tahun}`. */
export function formatNomorSpk(urut: number, bulan: number, tahun: number): string {
  if (!Number.isInteger(urut) || urut < 1) throw new RangeError(`nomor urut tidak sah: ${urut}`);
  return `${urut}/${SEGMEN_TETAP_NOMOR_SPK}/${romawiBulan(bulan)}/${tahun}`;
}

/**
 * Nomor yang ditampilkan di DRAFT (belum Final): nomor urut tetap kurung siku,
 * bulan & tahun berjalan diisi. Bila Final, nomor penuh menggantikannya.
 */
export function nomorSpkDraft(bulan: number, tahun: number): string {
  return `[nomor urut]/${SEGMEN_TETAP_NOMOR_SPK}/${romawiBulan(bulan)}/${tahun}`;
}

/**
 * Kunci urutan nomor SPK di `id_sequences.period` (char(6)).
 *
 * Keputusan pemilik 15 Des 2026: "Tidak ada reset, jalan terus" — SATU urutan
 * yang berlanjut selamanya, tidak direset tahunan maupun bulanan. Karena itu
 * kuncinya KONSTAN; bulan & tahun di nomor (`.../XII/2026`) hanya tanggal Final
 * (WIB), bukan bagian dari urutan. `uq_ktr_urut (nomor_periode, nomor_urut)`
 * dengan kunci konstan menjamin nomor urut unik lintas tahun.
 */
export const KUNCI_URUT_NOMOR_SPK = 'GLOBAL';

/** Kunci urutan untuk Final pada bulan/tahun mana pun — selalu `KUNCI_URUT_NOMOR_SPK`. */
export function kunciPeriodeNomorSpk(bulan: number, tahun: number): string {
  romawiBulan(bulan);
  if (!Number.isInteger(tahun)) throw new RangeError(`tahun tidak sah: ${tahun}`);
  return KUNCI_URUT_NOMOR_SPK;
}

const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const NAMA_HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const RE_YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2026-12-20" → {tahun, bulan, tanggal} atau null bila bukan tanggal kalender sah. */
export function uraiTanggal(ymd: string | null | undefined): { tahun: number; bulan: number; tanggal: number } | null {
  const m = RE_YMD.exec((ymd ?? '').trim());
  if (m === null) return null;
  const tahun = Number(m[1]);
  const bulan = Number(m[2]);
  const tanggal = Number(m[3]);
  const d = new Date(Date.UTC(tahun, bulan - 1, tanggal));
  if (d.getUTCFullYear() !== tahun || d.getUTCMonth() !== bulan - 1 || d.getUTCDate() !== tanggal) return null;
  return { tahun, bulan, tanggal };
}

/** "2026-12-20" → "20 Desember 2026". */
export function tanggalPanjang(ymd: string): string {
  const t = uraiTanggal(ymd);
  if (t === null) throw new RangeError(`tanggal tidak sah: ${ymd}`);
  return `${t.tanggal} ${NAMA_BULAN[t.bulan - 1]} ${t.tahun}`;
}

/** "2026-12-21" → "Senin, 21 Desember 2026" (hari dari kalender, bukan jam). */
export function hariTanggalPanjang(ymd: string): string {
  const t = uraiTanggal(ymd);
  if (t === null) throw new RangeError(`tanggal tidak sah: ${ymd}`);
  const hari = NAMA_HARI[new Date(Date.UTC(t.tahun, t.bulan - 1, t.tanggal)).getUTCDay()];
  return `${hari}, ${tanggalPanjang(ymd)}`;
}
