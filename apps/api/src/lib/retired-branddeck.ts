/**
 * Endpoint yang mati bersama pensiunnya **Brand Deck** (M22).
 *
 * Ketokan pemilik 2026-12-22 (`docs/decisions/2026-12-22-pensiun-brand-deck.md`):
 * Master Deck (M23) menggantikan Brand Deck. Seluruh path
 * `/api/v1/account/brand-deck/**` dan `/api/v1/client-portal/brand-deck/**`
 * menjawab 410 Gone — alasan 410 (bukan menghapus path-nya) sama dengan
 * `retired-str.ts` dan `retired-amtools.ts`: tab yang masih terbuka dan bookmark
 * mendapat jawaban yang jujur berikut penggantinya, bukan 404 yang terbaca
 * sebagai "id-nya salah". Data lama (`brand_deck*`) tetap tersimpan, read-only.
 */
import { errorJson } from './http';

/** Pesan BI untuk layar internal — menyebut penggantinya. */
export const MSG_BRAND_DECK_PENSIUN = '[Brand Deck sudah tidak dipakai, gunakan menu Master Deck AM]';
/** Pesan BI untuk portal klien — klien tidak mengenal menu internal. */
export const MSG_BRAND_DECK_PORTAL_PENSIUN = '[halaman ini sudah tidak tersedia, hubungi Account Manager Anda]';

export function brandDeckPensiun(): Response {
  return errorJson(MSG_BRAND_DECK_PENSIUN, 410);
}
export function brandDeckPortalPensiun(): Response {
  return errorJson(MSG_BRAND_DECK_PORTAL_PENSIUN, 410);
}
