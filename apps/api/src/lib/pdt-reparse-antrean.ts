/**
 * Antrean tick reparse PDT ber-anggaran waktu (PDT-REPARSE-ANGGARAN,
 * `docs/decisions/2026-12-22-pdt-reparse-anggaran-waktu.md`).
 *
 * Tick reparse memproses kandidat SATU per SATU (unduh ZIP → ekstrak → parse →
 * tulis ulang fakta). Tanpa batas, antrean yang panjang membuat function
 * Vercel dibunuh di `maxDuration` — respons hilang, dan malam berikutnya
 * mengulang dari depan. `jalankanAntreanBeranggaran` berhenti MEMULAI kandidat
 * baru begitu anggaran habis, sehingga tick selalu menjawab dan melaporkan
 * berapa yang masih tersisa untuk tick berikutnya.
 */

/** `maxDuration` function tick (detik). */
export const PDT_REPARSE_MAX_DURASI_DETIK = 300;

/**
 * Batas MEMULAI kandidat baru. Sisanya (90 detik) adalah ruang untuk kandidat
 * yang sedang berjalan saat batas terlewati — paket terbesar di produksi
 * (±15 MB) selesai jauh di bawah itu.
 */
export const PDT_REPARSE_ANGGARAN_MS = 210_000;

export interface HasilAntrean {
  berhasil: number;
  gagal: number;
  /** Kandidat yang belum sempat dimulai — tetap kandidat tick berikutnya. */
  sisa: number;
}

export async function jalankanAntreanBeranggaran<T>(
  kandidat: readonly T[],
  proses: (k: T) => Promise<boolean>,
  opsi: { anggaranMs?: number; kini?: () => number } = {},
): Promise<HasilAntrean> {
  const anggaranMs = opsi.anggaranMs ?? PDT_REPARSE_ANGGARAN_MS;
  const kini = opsi.kini ?? Date.now;
  const mulai = kini();
  let berhasil = 0;
  let gagal = 0;
  let dimulai = 0;
  for (const k of kandidat) {
    if (kini() - mulai >= anggaranMs) break;
    dimulai += 1;
    if (await proses(k)) berhasil += 1;
    else gagal += 1;
  }
  return { berhasil, gagal, sisa: kandidat.length - dimulai };
}
