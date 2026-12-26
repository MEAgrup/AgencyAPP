/**
 * M23 Master Deck AM — slot LIVE terbaik (slide 16 "Jam LIVE terbaik", L4 "Slot
 * terbaik"). Murni: tanpa DB, tanpa jam.
 *
 * Aturan (PRD M23 §7): sesi dikelompokkan ke blok 3 jam menurut JAM MULAI-nya
 * dalam WIB (00–03, 03–06, … 21–24). Per blok dihitung GMV per jam = Σ GMV ÷
 * Σ durasi. Blok yang ikut dinilai harus punya minimal `MIN_SESI_SLOT` sesi dan
 * total durasi minimal satu jam — satu sesi yang kebetulan laris bukan "slot".
 * Pemenangnya GMV per jam tertinggi; seri → sesi terbanyak → blok paling pagi.
 * `null` bila tak ada blok yang memenuhi syarat atau GMV-nya nol semua.
 */
import { WIB_OFFSET_HOURS } from '../tz';
import type { SlotLive } from './sumber';

export const JAM_PER_SLOT = 3;
export const MIN_SESI_SLOT = 2;

export interface SesiLiveRingkas {
  /** Waktu mulai sesi, ISO-8601 UTC (bentuk `waktu_posting` setelah dibaca). */
  mulai: string;
  durasiDetik: number | null;
  gmv: number | null;
}

/** Jam (0–23) WIB dari instant ISO; `null` bila tidak terbaca. */
export function jamWib(iso: string | null): { jam: number; menit: number } | null {
  if (!iso) return null;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const wib = new Date(t.getTime() + WIB_OFFSET_HOURS * 3600_000);
  return { jam: wib.getUTCHours(), menit: wib.getUTCMinutes() };
}

export function slotLiveTerbaik(sesi: readonly SesiLiveRingkas[]): SlotLive | null {
  const blok = new Map<number, { gmv: number; detik: number; sesi: number }>();
  for (const s of sesi) {
    const w = jamWib(s.mulai);
    if (w === null || s.durasiDetik === null || s.durasiDetik <= 0 || s.gmv === null) continue;
    const kunci = Math.floor(w.jam / JAM_PER_SLOT) * JAM_PER_SLOT;
    const b = blok.get(kunci) ?? { gmv: 0, detik: 0, sesi: 0 };
    b.gmv += s.gmv;
    b.detik += s.durasiDetik;
    b.sesi += 1;
    blok.set(kunci, b);
  }
  let terbaik: SlotLive | null = null;
  for (const [mulaiJam, b] of [...blok.entries()].sort((x, y) => x[0] - y[0])) {
    if (b.sesi < MIN_SESI_SLOT || b.detik < 3600 || b.gmv <= 0) continue;
    const gmvPerJam = b.gmv / (b.detik / 3600);
    if (terbaik === null || gmvPerJam > terbaik.gmvPerJam || (gmvPerJam === terbaik.gmvPerJam && b.sesi > terbaik.sesi)) {
      terbaik = { mulaiJam, gmvPerJam, sesi: b.sesi };
    }
  }
  return terbaik;
}
