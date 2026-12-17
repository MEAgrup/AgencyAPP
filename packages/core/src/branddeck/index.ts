/**
 * M22 Brand Deck — mesin murni (Fase 2). PRD `docs/prd/CDPS_Module22_Brand_Deck.md`.
 *
 * Masuk: `BrandDeckInput` terstruktur (dimuat lapisan domain). Keluar: payload
 * `cdps.branddeck.v1` + narasi revisi 0 + QC. Tanpa DB, tanpa UI; penyaji HTML
 * (`render.ts`, `css.ts`, `fonts.ts`) menyusul di Fase 4.
 */
export * from './types';
export * from './konfig';
export * from './pesan';
export * from './rumus';
export * from './format';
export * from './nilai';
export * from './pohon';
export * from './qc';
export * from './narasi';
export * from './visibilitas';
export * from './isian';
export { rakitBrandDeck } from './rakit';
export { peranSku, kandidatTemuan, JUDUL_TEMUAN, CATATAN_BASIS_GMV } from './slide-analisis';
export { CATATAN_DEFINISI_IKLAN, CATATAN_TARGET, CATATAN_ROAS_TANPA_MARGIN, BATAS_AKTIVITAS_B4, potongAktivitas } from './slide-channel';
export { CATATAN_USULAN_C1, MASA_BERLAKU } from './slide-kesepakatan';
export { renderBrandDeckHtml, namaBerkasDeck, PITA_PRATINJAU, PITA_INTERNAL, type ModeRender, type OpsiRender } from './render';
export { DECK_CSS, UKURAN_HURUF } from './css';
export { ATRIBUSI_FONT } from './fonts';
