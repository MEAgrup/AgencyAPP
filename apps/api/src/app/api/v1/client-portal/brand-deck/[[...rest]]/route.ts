/**
 * `/api/v1/client-portal/brand-deck/**` — **DIPENSIUNKAN** (410 Gone).
 * Alasan: `@/lib/retired-branddeck`.
 */
import { brandDeckPortalPensiun } from '@/lib/retired-branddeck';

export function GET(): Response {
  return brandDeckPortalPensiun();
}
