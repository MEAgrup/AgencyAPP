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
import { CSS_CETAK_DECK, CSS_DASAR_DECK, MASTER_DECK_CSS, MASTER_DECK_CSS_SUNTING } from './css';
import { ringkasStatus, type RingkasSlide } from './dok';
import { LITE_CSS, LITE_CSS_CATATAN, LITE_CSS_SUNTING } from './lite/css';
import { catatanCetak, panelCatatan, PENYAJI_LITE } from './lite/penyaji';
import { esc, lb, tx, type Ctx } from './saji';
import { daftarSlide, slideTampil, type DefSlide } from './slide';
import { slideS01, slideS02, slideS03, slideS04, slideS05, slideS06, slideS07, slideS08, slideS09 } from './slide-a';
import { slideS10, slideS11, slideS12, slideS13, slideS14, slideS15, slideS16, slideS17 } from './slide-b';
import { slideL1, slideL2, slideL3, slideL4, slideL5 } from './slide-c';
import { dokLite, LABEL_MODE, type DokDeck, type KunciSlide, type KunciSlideLengkap, type KunciSlideLite, type MasterDeckLiteDok } from './types';

export interface OpsiRenderMasterDeck {
  /** Mode sunting: teks bisa diklik, tombol baris, bilah status per slide. */
  sunting?: boolean;
  /** Tampilkan SEMUA slide (termasuk di luar mode dan yang disembunyikan). Hanya bermakna di mode sunting. */
  semua?: boolean;
  /** Nama berkas PDF usulan. */
  namaBerkas?: string;
  /** Deck Lite: URL gambar untuk satu id. Tidak diisi = slot tampil kosong. */
  urlGambar?: (gid: string) => string;
}

const PENYAJI: Readonly<Record<KunciSlideLengkap, (c: Ctx) => string>> = {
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

/** Slide deck Lite: kepala, judul, isi, sumber, nomor, logo. */
function slideLite(c: Ctx, def: DefSlide, r: RingkasSlide): string {
  const k = def.kunci as KunciSlideLite;
  const isi = PENYAJI_LITE[k](c);
  const pita = !c.sunting && r.c + r.a > 0 ? `<div class="pita">${esc(teksPita(r.c, r.a))}</div>` : '';
  if (k === 't01') return `<section class="slide lt lt-sampul" data-kunci="${k}">${pita}${isi}</section>`;
  return `<section class="slide lt" data-kunci="${k}">${pita}<div class="lt-kep">${lb(c, `${k}.kepala`, def.kepala)}</div><div class="lt-jud"><span>${tx(c, `${k}.judul`)}</span></div>
${isi}
<div class="lt-sbr"><span>${tx(c, `${k}.sumber`)}</span></div><div class="lt-no">${Number(def.nomor)}</div><div class="logo" role="img" aria-label="MEA Digital Marketing"></div></section>`;
}

function slide(c: Ctx, def: DefSlide, r: RingkasSlide): string {
  if (dokLite(c.dok)) return slideLite(c, def, r);
  const isi = PENYAJI[def.kunci as KunciSlideLengkap](c);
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
export function renderSlideHtml(dok: DokDeck, kunci: KunciSlide, opsi: OpsiRenderMasterDeck = {}, ringkas?: RingkasSlide[]): string {
  const def = daftarSlide(dok.mode).find((s) => s.kunci === kunci);
  if (!def) throw new Error(`slide tidak dikenal: ${kunci}`);
  const c: Ctx = { dok, sunting: opsi.sunting === true, urlGambar: opsi.urlGambar };
  const r = (ringkas ?? ringkasStatus(dok)).find((x) => x.kunci === kunci) as RingkasSlide;
  const tampil = def.mode.includes(dok.mode) && !dok.sembunyi.includes(kunci);
  const catatan = dokLite(dok) ? panelCatatan(c, kunci as KunciSlideLite) : '';
  return `<div class="blok${tampil ? '' : ' luar'}${catatan ? ' lt-blok' : ''}" data-kunci="${kunci}">${bilah(c, def, r, tampil)}<div class="bingkai">${slide(c, def, r)}</div>${catatan}</div>`;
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
 /* Slot gambar (deck Lite): pilih berkas, tarik-lepas, atau Ctrl+V. Berkas dikirim ke induk; induk yang mengunggah. */
 var incar=null;
 function slotDari(el){ return el&&el.closest?el.closest('[data-slot]'):null; }
 function berkasGambar(dt){ if(!dt||!dt.files) return null; for(var i=0;i<dt.files.length;i++) if(dt.files[i].type.indexOf('image/')===0) return dt.files[i]; return null; }
 function unggah(s,f){ s.classList.add('muat'); kirim({op:'unggah',path:s.getAttribute('data-slot'),berkas:f}); }
 function pilih(s){ var i=document.createElement('input'); i.type='file'; i.accept='image/png,image/jpeg,image/webp'; i.onchange=function(){ if(i.files&&i.files[0]) unggah(s,i.files[0]); }; i.click(); }
 document.addEventListener('mouseover', function(e){ incar=slotDari(e.target); });
 document.addEventListener('focusin', function(e){ var s=slotDari(e.target); if(s) incar=s; });
 document.addEventListener('dragover', function(e){ var s=slotDari(e.target); e.preventDefault(); var a=document.querySelector('.incar'); if(a&&a!==s) a.classList.remove('incar'); if(s) s.classList.add('incar'); });
 document.addEventListener('drop', function(e){ e.preventDefault(); var s=slotDari(e.target), a=document.querySelector('.incar'); if(a) a.classList.remove('incar'); var f=berkasGambar(e.dataTransfer); if(s&&f) unggah(s,f); });
 document.addEventListener('pointerdown', function(e){
  var t=e.target.closest&&e.target.closest('[data-tanda]'); if(!t) return; e.preventDefault();
  var r=t.parentNode.getBoundingClientRect(), x=null, y=null; t.setPointerCapture(e.pointerId);
  function gerak(v){ x=Math.max(0,Math.min(100,(v.clientX-r.left)/r.width*100)); y=Math.max(0,Math.min(100,(v.clientY-r.top)/r.height*100)); t.style.left=x+'%'; t.style.top=y+'%'; }
  function selesai(){ t.removeEventListener('pointermove',gerak); t.removeEventListener('pointerup',selesai); if(x===null) return; var p=t.getAttribute('data-tanda'); kirim({op:'set',path:p+'.x',nilai:String(Math.round(x))}); kirim({op:'set',path:p+'.y',nilai:String(Math.round(y))}); }
  t.addEventListener('pointermove',gerak); t.addEventListener('pointerup',selesai);
 });
 document.addEventListener('focusin', function(e){ if(ed(e.target)) e.target.setAttribute('data-awal', e.target.textContent); });
 document.addEventListener('keydown', function(e){
  if(!ed(e.target)) return;
  if(e.key==='Enter'){ e.preventDefault(); e.target.blur(); }
  if(e.key==='Escape'){ e.target.textContent=e.target.getAttribute('data-awal')||''; e.target.blur(); }
 });
 document.addEventListener('paste', function(e){
  if(!ed(e.target)&&!(e.target.closest&&e.target.closest('.ed'))){ var g=berkasGambar(e.clipboardData); if(g&&incar){ e.preventDefault(); unggah(incar,g); } return; }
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
  var gs=slotDari(e.target);
  if(gs){ var ks=e.target.closest('[data-kosongkan]'); if(ks){ e.preventDefault(); kirim({op:'gambar',path:ks.getAttribute('data-kosongkan'),gid:null}); return; }
   if(e.target.closest('[data-pilih]')||(e.target.closest('.lt-ks')&&!e.target.closest('[data-tanda]'))){ e.preventDefault(); pilih(gs); return; } }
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

/** Nama klien di sampul — kunci slide sampulnya beda antara deck lengkap dan Lite. */
export function klienDeck(dok: DokDeck): string {
  return dokLite(dok) ? dok.isi.t01.klien : dok.isi.s01.klien;
}

/** Dokumen HTML lengkap satu deck. */
export function renderMasterDeckHtml(dok: DokDeck, opsi: OpsiRenderMasterDeck = {}): string {
  const sunting = opsi.sunting === true;
  const ringkas = ringkasStatus(dok);
  const daftar = slideTampil(dok, sunting && opsi.semua === true);
  const blok = daftar.map((d) => renderSlideHtml(dok, d.kunci, opsi, ringkas)).join('\n');
  const klien = klienDeck(dok);
  const judul = `Master Deck ${LABEL_MODE[dok.mode]} — ${klien}`;
  const alat = sunting
    ? ''
    : `<div class="alat"><span>${esc(judul)} · ${daftar.length} slide</span><button id="btnPdf" type="button">Unduh PDF (Ctrl+P)</button></div>`;
  return `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${esc(judul)}</title>
<style>${dokLite(dok) ? CSS_DASAR_DECK + LITE_CSS + CSS_CETAK_DECK : MASTER_DECK_CSS}${sunting ? MASTER_DECK_CSS_SUNTING + (dokLite(dok) ? LITE_CSS_SUNTING : '') : ''}</style></head>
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
export function namaBerkasMasterDeck(dok: DokDeck, periodeMulai: string): string {
  return `MasterDeck-${LABEL_MODE[dok.mode]}-${namaBersih(klienDeck(dok))}-${periodeMulai.replace(/-/g, '')}.pdf`;
}

/**
 * Cetakan catatan internal deck Lite: A4, satu halaman per slide (gambar kecil
 * slide + panduan bicara, pertanyaan, sumber, detail). Dokumen TERPISAH dari
 * tampilan cetak klien, dan namanya selalu berawalan `INTERNAL-`.
 */
export function renderCatatanDeckHtml(dok: MasterDeckLiteDok, opsi: OpsiRenderMasterDeck = {}): string {
  const c: Ctx = { dok, sunting: false, urlGambar: opsi.urlGambar };
  const ringkas = ringkasStatus(dok);
  const daftar = slideTampil(dok);
  const klien = klienDeck(dok);
  const judul = `Catatan internal — Master Deck Lite — ${klien}`;
  const halaman = daftar.map((d) => `<article class="cp"><div class="cp-kep"><span>CATATAN INTERNAL · JANGAN DIKIRIM KE KLIEN</span><span>${esc(klien)} · slide ${esc(d.nomor || '01')}</span></div>
<div class="bingkai">${slide(c, d, ringkas.find((r) => r.kunci === d.kunci) as RingkasSlide)}</div>${catatanCetak(c, d.kunci as KunciSlideLite)}</article>`).join('\n');
  return `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${esc(judul)}</title>
<style>${CSS_DASAR_DECK}${LITE_CSS}${LITE_CSS_CATATAN}</style></head>
<body><div class="alat"><span>${esc(judul)} · ${daftar.length} slide</span><button id="btnPdf" type="button">Cetak / Unduh PDF (Ctrl+P)</button></div>
${halaman}
<script>window.REPORT_PDF_NAME=${jsonForScript(`INTERNAL-${opsi.namaBerkas ?? judul}`)};</script>
<script>${PRINT_BOOT}</script>
</body></html>`;
}
