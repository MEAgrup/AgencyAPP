/**
 * CSP dokumen Brand Deck (M22 §2.11) — dipakai rute internal
 * `account/brand-deck/kiriman/{kid}/html` dan rute portal
 * `client-portal/brand-deck/{kid}/html`. Nol host eksternal: font tertanam
 * sebagai data URI, skrip/gaya inline, `connect-src 'none'`.
 */
export const BRAND_DECK_HTML_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "font-src data:",
  "img-src 'self' data:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');
