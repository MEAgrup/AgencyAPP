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
 * Periode urutan nomor SPK. Default TAHUNAN (nomor reset tiap 1 Januari WIB).
 * Konstanta ini satu-satunya tempat diganti bila pemilik memilih BULANAN —
 * fungsi SQL `kontrak_nomor_spk_berikut` menerima kunci periodenya dari sini.
 */
export const PERIODE_NOMOR_SPK: 'tahunan' | 'bulanan' = 'tahunan';

/** Kunci periode id_sequences (char(6)): tahunan → "YYYY00", bulanan → "YYYYMM". */
export function kunciPeriodeNomorSpk(bulan: number, tahun: number, periode = PERIODE_NOMOR_SPK): string {
  romawiBulan(bulan);
  return periode === 'tahunan' ? `${tahun}00` : `${tahun}${String(bulan).padStart(2, '0')}`;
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
