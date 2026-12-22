/**
 * CSP dokumen Master Deck (M23) — rute `account/master-deck/{id}/html`. Nol host
 * eksternal: logo sebagai data URI, skrip/gaya inline, `connect-src 'none'`.
 */
export const MASTER_DECK_HTML_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "font-src data:",
  "img-src 'self' data:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');
