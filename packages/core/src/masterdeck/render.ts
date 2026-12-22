/**
 * M23 Master Deck AM — penyaji HTML mandiri (PRD M23 §5).
 *
 * `renderMasterDeckHtml(dok, opsi)` → satu dokumen HTML: CSS tertanam, logo
 * data URI, skrip skala + cetak. Nol permintaan jaringan (CSP `connect-src 'none'`).
 *
 * Dua tampilan:
 * - **baca/cetak** (bawaan): slide sesuai mode deck, teks polos, tombol PDF.
 * - **sunting** (`opsi.sunting`): setiap teks `contenteditable`; perubahan TIDAK
 *   disimpan dokumen ini sendiri — ia mengirim operasi ke jendela induk lewat
 *   `postMessage` (asal yang sama), dan induk (web-internal) yang memanggil API.
 *   Dokumen deck tidak pernah memegang kredensial dan tidak bisa `fetch`.
 *
 * `renderSlideHtml` mengeluarkan blok satu slide — dipakai rute sunting untuk
 * mengganti hanya slide yang berubah tanpa memuat ulang seluruh iframe.
 */
import { PRINT_BOOT } from '../docassets';
import { jsonForScript } from '../report/render';
import { MASTER_DECK_CSS, MASTER_DECK_CSS_SUNTING } from './css';
import { ringkasStatus, type RingkasSlide } from './dok';
import { esc, lb, tx, type Ctx } from './saji';
import { DAFTAR_SLIDE, slideTampil, type DefSlide } from './slide';
import { slideS01, slideS02, slideS03, slideS04, slideS05, slideS06, slideS07, slideS08, slideS09 } from './slide-a';
import { slideS10, slideS11, slideS12, slideS13, slideS14, slideS15, slideS16, slideS17 } from './slide-b';
import { slideL1, slideL2, slideL3, slideL4, slideL5 } from './slide-c';
import { LABEL_MODE, type KunciSlide, type MasterDeckDok } from './types';

export interface OpsiRenderMasterDeck {
  /** Mode sunting: teks bisa diklik, tombol baris, bilah status per slide. */
  sunting?: boolean;
  /** Tampilkan SEMUA slide (termasuk di luar mode dan yang disembunyikan). Hanya bermakna di mode sunting. */
  semua?: boolean;
  /** Nama berkas PDF usulan. */
  namaBerkas?: string;
}

const PENYAJI: Readonly<Record<KunciSlide, (c: Ctx) => string>> = {
  s01: slideS01, s02: slideS02, s03: slideS03, s04: slideS04, s05: slideS05, s06: slideS06, s07: slideS07, s08: slideS08, s09: slideS09,
  s10: slideS10, s11: slideS11, s12: slideS12, s13: slideS13, s14: slideS14, s15: slideS15, s16: slideS16, s17: slideS17,
  l1: slideL1, l2: slideL2, l3: slideL3, l4: slideL4, l5: slideL5,
};

/** Latar selang-seling deck acuan: slide genap putih, ganjil krem; L1 krem, L2 putih, dst. */
const LATAR_KREM: ReadonlySet<KunciSlide> = new Set(['s03', 's05', 's07', 's09', 's11', 's13', 's15', 's17', 'l1', 'l3', 'l5']);

export const PITA_CONTOH = (n: number): string => `DRAF · ${n} teks masih contoh`;
/** Pita slide: teks contoh templat dan/atau usulan AI yang belum ditinjau AM. */
export function teksPita(c: number, a: number): string {
  if (a === 0) return PITA_CONTOH(c);
  const ai = `${a} usulan AI belum ditinjau`;
  return c === 0 ? `DRAF · ${ai}` : `${PITA_CONTOH(c)} · ${ai}`;
}

function slide(c: Ctx, def: DefSlide, r: RingkasSlide): string {
  const isi = PENYAJI[def.kunci](c);
  // Pita hanya di tampilan baca/cetak: mencegah teks ilustrasi templat terbawa ke klien tanpa disadari.
  const pita = !c.sunting && r.c + r.a > 0 ? `<div class="pita">${esc(teksPita(r.c, r.a))}</div>` : '';
  if (def.kunci === 's01') {
    return `<section class="slide sampul" data-kunci="s01">${pita}<div class="isi">${isi}</div></section>`;
  }
  const chip = def.mode.map((m) => `<span>${LABEL_MODE[m]}</span>`).join('');
  const judul = `<div class="jud">${def.kunci === 's06' ? tx(c, 's06.judul') : lb(c, `${def.kunci}.judul`, def.judul)}</div>`;
  return `<section class="slide${LATAR_KREM.has(def.kunci) ? ' krem' : ''}" data-kunci="${def.kunci}">${pita}
<div class="logo" role="img" aria-label="MEA Digital Marketing"></div>
<div class="kep">${lb(c, `${def.kunci}.kepala`, def.kepala)}</div><div class="mode">${chip}</div>${judul}
<div class="isi">${isi}</div>
<div class="kaki"><span>${lb(c, `${def.kunci}.kaki`, 'MEA Digital Agency')}</span><span>${esc(def.nomor)}</span></div></section>`;
}

function bilah(c: Ctx, def: DefSlide, r: RingkasSlide, tampil: boolean): string {
  if (!c.sunting) return '';
  const tag = (kelas: string, n: number, teks: string) => (n > 0 ? `<span class="tag t-${kelas}">${n} ${teks}</span>` : '');
  const tersembunyi = c.dok.sembunyi.includes(def.kunci);
  const luarMode = !def.mode.includes(c.dok.mode);
  const ket = luarMode ? `<span class="tag t-x">di luar mode ${LABEL_MODE[c.dok.mode]} — tidak dicetak</span>` : tersembunyi ? '<span class="tag t-x">disembunyikan — tidak dicetak</span>' : '';
  const tombolSembunyi = luarMode ? '' : `<button type="button" data-sembunyi="${def.kunci}" data-nilai="${tersembunyi ? '0' : '1'}">${tersembunyi ? 'Tampilkan lagi' : 'Sembunyikan slide'}</button>`;
  const belum = r.c + r.a;
  const tombolKonf = belum > 0 ? `<button type="button" data-konf="${def.kunci}" title="Semua teks contoh dan usulan AI di slide ini dianggap sudah benar">Tandai ${belum} ${r.a > 0 ? 'teks' : 'contoh'} sudah benar</button>` : '';
  return `<div class="bilah" data-tampil="${tampil ? '1' : '0'}"><b>${esc(def.nomor || '01')} · ${esc(c.dok.label[`${def.kunci}.judul`] ?? def.judul)}</b>
${tag('d', r.d, 'data sistem')}${tag('u', r.u, 'usulan mesin')}${tag('c', r.c, 'contoh')}${tag('a', r.a, 'usulan AI')}${tag('p', r.p, 'perlu data')}${ket}${tombolKonf}${tombolSembunyi}
<details><summary>Panduan slide</summary>${esc(def.panduan)}</details></div>`;
}

/** Blok satu slide (bilah + bingkai). `ringkas` opsional supaya pemanggil massal tidak menghitung ulang. */
export function renderSlideHtml(dok: MasterDeckDok, kunci: KunciSlide, opsi: OpsiRenderMasterDeck = {}, ringkas?: RingkasSlide[]): string {
  const def = DAFTAR_SLIDE.find((s) => s.kunci === kunci);
  if (!def) throw new Error(`slide tidak dikenal: ${kunci}`);
  const c: Ctx = { dok, sunting: opsi.sunting === true };
  const r = (ringkas ?? ringkasStatus(dok)).find((x) => x.kunci === kunci) as RingkasSlide;
  const tampil = def.mode.includes(dok.mode) && !dok.sembunyi.includes(kunci);
  return `<div class="blok${tampil ? '' : ' luar'}" data-kunci="${kunci}">${bilah(c, def, r, tampil)}<div class="bingkai">${slide(c, def, r)}</div></div>`;
}

const SKALA_BOOT = `
(function(){
 function atur(){ var b=document.querySelectorAll('.bingkai'); for(var i=0;i<b.length;i++){ var s=b[i].firstElementChild; if(s) s.style.setProperty('--skala', String(b[i].clientWidth/1280)); } }
 window.__mdAtur=atur; atur(); window.addEventListener('resize', atur);
 window.addEventListener('beforeprint', function(){ var s=document.querySelectorAll('.slide'); for(var i=0;i<s.length;i++) s[i].style.setProperty('--skala','1'); });
 window.addEventListener('afterprint', atur);
})();`;

/**
 * Skrip sunting. Kontrak pesan (asal sama, `postMessage`):
 *   anak → induk  {sumber:'cdps-master-deck', op:{…OpDeck}}
 *   induk → anak  {sumber:'cdps-master-deck-induk', jenis:'slide', kunci, html}
 * Slide yang sedang difokus tidak diganti di tengah ketikan: gantiannya ditunda
 * sampai fokus keluar dari slide itu.
 */
const SUNTING_BOOT = `
(function(){
 var induk=window.parent; if(!induk||induk===window) return;
 var tunda={};
 function kirim(op){ induk.postMessage({sumber:'cdps-master-deck',op:op}, location.origin); }
 function ed(t){ return t&&t.classList&&t.classList.contains('ed'); }
 function rapi(s){ return (s||'').replace(/\\s+/g,' ').trim(); }
 function blokDari(el){ return el&&el.closest?el.closest('.blok'):null; }
 function pasang(kunci, html){
  var lama=document.querySelector('.blok[data-kunci="'+kunci+'"]'); if(!lama) return;
  var w=document.createElement('div'); w.innerHTML=html; var baru=w.firstElementChild; if(!baru) return;
  lama.parentNode.replaceChild(baru, lama); if(window.__mdAtur) window.__mdAtur();
 }
 function cobaPasang(kunci){
  if(!tunda[kunci]) return;
  var a=document.activeElement, b=blokDari(a);
  if(ed(a)&&b&&b.getAttribute('data-kunci')===kunci) return;
  var h=tunda[kunci]; delete tunda[kunci]; pasang(kunci,h);
 }
 document.addEventListener('focusin', function(e){ if(ed(e.target)) e.target.setAttribute('data-awal', e.target.textContent); });
 document.addEventListener('keydown', function(e){
  if(!ed(e.target)) return;
  if(e.key==='Enter'){ e.preventDefault(); e.target.blur(); }
  if(e.key==='Escape'){ e.target.textContent=e.target.getAttribute('data-awal')||''; e.target.blur(); }
 });
 document.addEventListener('paste', function(e){
  if(!ed(e.target)&&!(e.target.closest&&e.target.closest('.ed'))) return;
  e.preventDefault();
  var s=((e.clipboardData||window.clipboardData).getData('text/plain')||'').replace(/\\s+/g,' ');
  document.execCommand('insertText', false, s);
 });
 document.addEventListener('focusout', function(e){
  var t=e.target; if(!ed(t)) return;
  var v=rapi(t.textContent), awal=rapi(t.getAttribute('data-awal'));
  if(v!==awal){
   if(t.getAttribute('data-p')){ kirim({op:'set',path:t.getAttribute('data-p'),nilai:v}); t.setAttribute('data-s','i'); }
   else if(t.getAttribute('data-l')) kirim({op:'label',kunci:t.getAttribute('data-l'),nilai:v});
  }
  var b=blokDari(t); if(b){ var k=b.getAttribute('data-kunci'); setTimeout(function(){ cobaPasang(k); }, 0); }
 });
 document.addEventListener('click', function(e){
  var b=e.target.closest&&e.target.closest('[data-tambah],[data-rm],[data-konf],[data-sembunyi]'); if(!b) return;
  e.preventDefault();
  if(b.hasAttribute('data-tambah')) kirim({op:'tambah',path:b.getAttribute('data-tambah')});
  else if(b.hasAttribute('data-rm')) kirim({op:'hapus',path:b.getAttribute('data-rm'),index:Number(b.getAttribute('data-i'))});
  else if(b.hasAttribute('data-konf')) kirim({op:'konfirmasi',slide:b.getAttribute('data-konf')});
  else kirim({op:'sembunyi',slide:b.getAttribute('data-sembunyi'),nilai:b.getAttribute('data-nilai')==='1'});
 });
 window.addEventListener('message', function(e){
  if(e.origin!==location.origin) return; var d=e.data;
  if(!d||d.sumber!=='cdps-master-deck-induk'||d.jenis!=='slide'||typeof d.kunci!=='string'||typeof d.html!=='string') return;
  tunda[d.kunci]=d.html; cobaPasang(d.kunci);
 });
 kirim({op:'siap'});
})();`;

/** Dokumen HTML lengkap satu deck. */
export function renderMasterDeckHtml(dok: MasterDeckDok, opsi: OpsiRenderMasterDeck = {}): string {
  const sunting = opsi.sunting === true;
  const ringkas = ringkasStatus(dok);
  const daftar = slideTampil(dok, sunting && opsi.semua === true);
  const blok = daftar.map((d) => renderSlideHtml(dok, d.kunci, opsi, ringkas)).join('\n');
  const klien = dok.isi.s01.klien;
  const judul = `Master Deck ${LABEL_MODE[dok.mode]} — ${klien}`;
  const alat = sunting
    ? ''
    : `<div class="alat"><span>${esc(judul)} · ${daftar.length} slide</span><button id="btnPdf" type="button">Unduh PDF (Ctrl+P)</button></div>`;
  return `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${esc(judul)}</title>
<style>${MASTER_DECK_CSS}${sunting ? MASTER_DECK_CSS_SUNTING : ''}</style></head>
<body data-mode="${dok.mode}"${sunting ? ' data-sunting="1"' : ''}>
${alat}<main class="deck">
${blok}
</main>
<script>window.REPORT_PDF_NAME=${jsonForScript(opsi.namaBerkas ?? judul)};</script>
<script>${SKALA_BOOT}</script>
<script>${sunting ? SUNTING_BOOT : PRINT_BOOT}</script>
</body></html>`;
}

function namaBersih(s: string): string {
  return s.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'Klien';
}

/** `MasterDeck-<Mode>-<Klien>-<YYYYMMDD>.pdf` (tanggal = awal periode). */
export function namaBerkasMasterDeck(dok: MasterDeckDok, periodeMulai: string): string {
  return `MasterDeck-${LABEL_MODE[dok.mode]}-${namaBersih(dok.isi.s01.klien)}-${periodeMulai.replace(/-/g, '')}.pdf`;
}
