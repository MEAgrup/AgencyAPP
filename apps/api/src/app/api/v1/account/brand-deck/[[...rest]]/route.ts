/**
 * `/api/v1/account/brand-deck/**` — **DIPENSIUNKAN** (410 Gone), semua method.
 * Penggantinya `/api/v1/account/master-deck`. Alasan: `@/lib/retired-branddeck`.
 */
import { brandDeckPensiun } from '@/lib/retired-branddeck';

export function GET(): Response {
  return brandDeckPensiun();
}
export function POST(): Response {
  return brandDeckPensiun();
}
