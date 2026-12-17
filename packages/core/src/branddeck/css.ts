/**
 * M22 Brand Deck — stylesheet deck (PRD §2.11, template §6).
 *
 * Milik deck sendiri: `DOC_CSS` laporan tidak dipakai dan tidak diubah.
 * - Kanvas 1920 × 1080 px, margin 128 px, satu `section.slide` per halaman cetak.
 * - Hanya lima ukuran huruf: 24, 28, 36, 64, 112 px (dikunci `render.test.ts`).
 * - Warna MEA: tinta #1A1A1A, abu #46474B, garis #E4E4E7, kertas #FAFAFA,
 *   oranye gradien 135° #EC7832 → #F69541 (hanya bidang/aksen), oranye tipis #FDEBDD.
 * - Font tertanam (`fonts.ts`), nol permintaan internet.
 */
import { INSTRUMENT_SERIF_400_WOFF2, INTER_400_WOFF2, INTER_600_WOFF2 } from './fonts';

/** Lima ukuran huruf yang diizinkan template §6. */
export const UKURAN_HURUF = [24, 28, 36, 64, 112] as const;

const FONT_FACE = `
@font-face{font-family:'Instrument Serif';font-style:normal;font-weight:400;font-display:block;src:url(data:font/woff2;base64,${INSTRUMENT_SERIF_400_WOFF2}) format('woff2')}
@font-face{font-family:'Inter';font-style:normal;font-weight:400;font-display:block;src:url(data:font/woff2;base64,${INTER_400_WOFF2}) format('woff2')}
@font-face{font-family:'Inter';font-style:normal;font-weight:600;font-display:block;src:url(data:font/woff2;base64,${INTER_600_WOFF2}) format('woff2')}`;

const ATURAN = `
:root{--tinta:#1A1A1A;--abu:#46474B;--garis:#E4E4E7;--kertas:#FAFAFA;--oranye-tipis:#FDEBDD;
 --oranye:linear-gradient(135deg,#EC7832 0%,#F69541 100%);--internal:#3730A3;--internal-tipis:#E0E7FF}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:#D4D4D8;font-family:'Inter',system-ui,sans-serif;font-size:24px;line-height:1.35;color:var(--tinta);
 -webkit-font-smoothing:antialiased;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.alat{position:sticky;top:0;z-index:10;display:flex;gap:16px;justify-content:flex-end;align-items:center;padding:12px 16px;background:#F4F4F5;border-bottom:1px solid var(--garis)}
.alat button{font:600 24px/1 'Inter',sans-serif;padding:12px 24px;border-radius:999px;border:0;background:var(--tinta);color:#fff;cursor:pointer}
.alat .label-alat{font-size:24px;color:var(--abu)}
.deck{padding:24px 0}
.bingkai{width:min(100%,1920px);margin:0 auto 24px;aspect-ratio:16/9;overflow:hidden;position:relative}
.slide{position:absolute;top:0;left:0;width:1920px;height:1080px;padding:128px;transform-origin:0 0;transform:scale(var(--skala,1));
 background:var(--kertas);overflow:hidden;display:flex;flex-direction:column}
.slide.gelap{background:var(--tinta);color:#fff}
.slide.oranye{background:var(--oranye);color:var(--tinta)}
.kepala{margin-bottom:24px}
.garis-oranye{width:96px;height:8px;background:var(--oranye);margin-bottom:16px}
.oranye .garis-oranye{background:var(--tinta)}
.bagian{font-size:24px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--abu)}
.gelap .bagian{color:#D4D4D8}.oranye .bagian{color:var(--tinta)}
h1,h2{font-family:'Instrument Serif',Georgia,serif;font-weight:400;margin:0;line-height:1.1}
h1.judul{font-size:64px}
.sampul h1{font-size:112px}
.isi{flex:1;min-height:0;display:flex;flex-direction:column;gap:24px;overflow:hidden}
.kolom{display:grid;gap:36px;grid-template-columns:repeat(var(--n,2),minmax(0,1fr))}
.kartu-baris{display:grid;gap:28px;grid-template-columns:repeat(var(--n,4),minmax(0,1fr))}
.kartu{background:#fff;border:1px solid var(--garis);border-radius:16px;padding:16px 24px}
.kartu .label{font-size:24px;color:var(--abu)}
.kartu .angka{font-size:64px;font-family:'Instrument Serif',Georgia,serif;line-height:1.1}
.kartu .ket{font-size:24px;color:var(--abu)}
.kartu.kecil{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:12px 20px}
.kartu.kecil .angka{font-size:36px}
table.sempit th,table.sempit td{padding:4px 10px}
.temuan{font-size:24px;margin:0}
.catatan{background:var(--oranye-tipis);border-radius:12px;padding:16px 24px;font-size:24px}
.kalimat{font-size:28px}
.kartu .judul-kelompok{font-size:28px;font-weight:600}
.kartu .porsi,.kartu .rincian{font-size:24px}
.kartu .judul-kelompok,.kartu .porsi,.kartu .rincian{line-height:1.25}
.kartu:has(.judul-kelompok){padding:12px 20px}
.besar{font-size:36px}
.tesis{font-family:'Instrument Serif',Georgia,serif;font-size:112px;line-height:1.05}
.redup{color:var(--abu)}
ul.daftar{margin:0;padding-left:32px}ul.daftar li{margin:4px 0}
ol.daftar{margin:0;padding-left:36px}ol.daftar li{margin:4px 0}
table{border-collapse:collapse;width:100%;font-size:24px}
th{background:var(--tinta);color:#fff;font-weight:600;text-align:left;padding:6px 14px}
td{padding:6px 14px;border-bottom:1px solid var(--garis);vertical-align:top}
table.rapat td{padding:2px 14px;line-height:1.15}
table.label-nowrap td:first-child,table.label-nowrap th:first-child{white-space:nowrap}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tr.sorot td{background:var(--oranye-tipis)}
.perlu{display:inline-block;background:var(--oranye-tipis);border-radius:8px;padding:2px 12px;font-size:24px}
.kaki{display:flex;justify-content:space-between;font-size:24px;color:var(--abu);margin-top:16px;padding-top:12px;border-top:1px solid var(--garis)}
.gelap .kaki{border-color:#46474B;color:#D4D4D8}.oranye .kaki{border-color:var(--tinta);color:var(--tinta)}
.blok-oranye{position:absolute;top:0;right:0;width:560px;height:100%;background:var(--oranye)}
.sampul .isi{position:relative;z-index:1;max-width:1100px;justify-content:center}
.pita{position:absolute;top:0;left:0;right:0;text-align:center;font-size:24px;font-weight:600;letter-spacing:.08em;padding:8px;z-index:2}
.pita.pratinjau{background:#B91C1C;color:#fff}
.pita.internal{background:var(--internal);color:#fff}
.lencana{display:inline-block;font-size:24px;line-height:1;padding:2px 8px;border-radius:6px;margin-left:8px;vertical-align:middle;
 background:var(--internal-tipis);color:var(--internal);font-family:'Inter',sans-serif;font-weight:600}
.lencana.perlu_data{background:#FEE2E2;color:#991B1B}
.lencana.tertutup{background:#E4E4E7;color:var(--abu)}
.panel-internal{border:2px dashed var(--internal);border-radius:12px;padding:16px 24px;font-size:24px;color:var(--internal);background:#fff}
.panel-internal ul{margin:0;padding-left:28px}
body[data-mode="internal"] .slide{height:auto;min-height:1080px}
body[data-mode="internal"] .isi{overflow:visible}
@media print{
 @page{size:1920px 1080px;margin:0}
 body{background:none}
 .alat{display:none}
 .deck{padding:0}
 .bingkai{width:1920px;height:auto !important;aspect-ratio:auto !important;margin:0;overflow:visible;break-after:page;page-break-after:always}
 .bingkai:last-child{break-after:auto;page-break-after:auto}
 .slide{transform:none;position:relative}
}`;

export const DECK_CSS = FONT_FACE + ATURAN;
