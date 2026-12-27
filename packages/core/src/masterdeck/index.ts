/**
 * M23 Master Deck AM — mesin murni. PRD `docs/prd/CDPS_Module23_Master_Deck_AM.md`.
 *
 * Deck 16:9 "3 in 1" (Onboarding / Weekly / Monthly) dengan bentuk yang
 * ditetapkan tim Client Operation ("Master Deck Account Manager MEA").
 * Masuk: sumber data (Laporan PDT, Strategi, data klien) yang dimuat lapisan
 * domain. Mode `lite` (`./lite/**`) = bentuk 24 slide tersendiri untuk pertemuan
 * pertama klien paket Basic, memakai operasi, riwayat, dan penyunting yang sama. Keluar: dokumen `cdps.masterdeck.v1` yang seluruh teksnya bisa
 * disunting, plus penyaji HTML mandiri. Tanpa DB, tanpa UI.
 */
export * from './types';
export * from './teks';
export * from './slide';
export * from './dok';
export * from './sumber';
export { AMBANG_MARGIN_BAWAAN, isiDariSumber, KENAIKAN_TARGET, titikTrenDari } from './isi-data';
export { strategiRingkasDari } from './strategi';
export type { ChannelStrategi, InputStrategi, InputStrategiChannel, MetrikTarget } from './strategi-input';
export { JAM_PER_SLOT, MIN_SESI_SLOT, jamWib, slotLiveTerbaik, type SesiLiveRingkas } from './live';
export { bangunIsiTemplat } from './templat';
export { DAFTAR_SLIDE_LITE } from './lite/slide';
export { bangunIsiLite, type PlatformDeck } from './lite/templat';
export { isiLiteDariSumber, MIN_PENGUNJUNG_POTENSIAL, polaProduk, produkPotensial } from './lite/isi-data';
export { rakitDok } from './rakit';
export { klienDeck, renderCatatanDeckHtml, renderMasterDeckHtml, renderSlideHtml, namaBerkasMasterDeck, PITA_CONTOH, teksPita, type OpsiRenderMasterDeck } from './render';
export * from './llm';
export { BERKAS_KB_PLATFORM, BERKAS_KB_UMUM, berkasKbUntuk, potongKb, rakitKb } from './kb';
export { MASTER_DECK_CSS } from './css';
