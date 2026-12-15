/**
 * Penulis .docx minimal — MURNI JS (tanpa dependensi, tanpa Chromium; API
 * berjalan di Vercel). Menghasilkan WordprocessingML sederhana yang bisa
 * diedit tim di Word/Google Docs/LibreOffice:
 *   - judul1/judul2/judul3 → paragraf tebal (judul1 rata tengah);
 *   - paragraf → teks apa adanya (nomor ayat/huruf ADALAH teks template, bukan
 *     penomoran otomatis Word, supaya kata per kata tetap sama);
 *   - run `sorot` → highlight KUNING (kurung siku yang belum terisi).
 *
 * Kontainer ZIP ditulis sendiri dengan metode STORE (tanpa kompresi) + CRC32.
 * Deterministik: cap waktu ZIP tetap, jadi isi sama ⇒ byte sama (hash stabil).
 */
import type { Blok } from './types';

const enc = new TextEncoder();

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // karakter kontrol tidak sah di XML 1.0 (selain tab/LF/CR)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

function runXml(teks: string, tebal: boolean, sorot: boolean): string {
  const rpr = (tebal ? '<w:b/>' : '') + (sorot ? '<w:highlight w:val="yellow"/>' : '');
  return `<w:r>${rpr === '' ? '' : `<w:rPr>${rpr}</w:rPr>`}<w:t xml:space="preserve">${esc(teks)}</w:t></w:r>`;
}

function paragrafXml(b: Blok): string {
  const judul = b.jenis !== 'paragraf';
  const ppr: string[] = [];
  if (b.jenis === 'judul1') ppr.push('<w:jc w:val="center"/>', '<w:spacing w:before="360" w:after="160"/>');
  else if (judul) ppr.push('<w:keepNext/>', '<w:spacing w:before="200" w:after="80"/>');
  else ppr.push('<w:spacing w:after="80"/>', '<w:jc w:val="both"/>');
  if (b.indent > 0) ppr.push(`<w:ind w:left="${b.indent * 567}"/>`);
  const runs = b.runs.map((r) => runXml(r.teks, judul || r.tebal === true, r.sorot === true)).join('');
  return `<w:p><w:pPr>${ppr.join('')}</w:pPr>${runs}</w:p>`;
}

export function documentXml(blok: Blok[]): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + blok.map(paragrafXml).join('') +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/>' +
    '</w:sectPr></w:body></w:document>';
}

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  '</Types>';

const RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '</Relationships>';

const DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>';

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>' +
  '<w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
  '</w:styles>';

function coreXml(judul: string): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    `<dc:title>${esc(judul)}</dc:title><dc:creator>CDPS — PT MEA Digital Marketing</dc:creator>` +
    '</cp:coreProperties>';
}

// --- ZIP (STORE) -------------------------------------------------------------

let CRC_TABLE: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (CRC_TABLE !== null) return CRC_TABLE;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  CRC_TABLE = t;
  return t;
}

export function crc32(data: Uint8Array): number {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = t[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface Entri {
  nama: string;
  data: Uint8Array;
}

// 2026-01-01 00:00 (DOS time/date) — tetap supaya keluaran deterministik.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

export function zipStore(entri: Entri[]): Uint8Array {
  const bagian: Uint8Array[] = [];
  const pusat: Uint8Array[] = [];
  let offset = 0;
  for (const e of entri) {
    const nama = enc.encode(e.nama);
    const crc = crc32(e.data);
    const lokal = new Uint8Array(30 + nama.length);
    const dv = new DataView(lokal.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true); // UTF-8 names
    dv.setUint16(8, 0, true); // STORE
    dv.setUint16(10, DOS_TIME, true);
    dv.setUint16(12, DOS_DATE, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, e.data.length, true);
    dv.setUint32(22, e.data.length, true);
    dv.setUint16(26, nama.length, true);
    dv.setUint16(28, 0, true);
    lokal.set(nama, 30);
    bagian.push(lokal, e.data);

    const cd = new Uint8Array(46 + nama.length);
    const dc = new DataView(cd.buffer);
    dc.setUint32(0, 0x02014b50, true);
    dc.setUint16(4, 20, true);
    dc.setUint16(6, 20, true);
    dc.setUint16(8, 0x0800, true);
    dc.setUint16(10, 0, true);
    dc.setUint16(12, DOS_TIME, true);
    dc.setUint16(14, DOS_DATE, true);
    dc.setUint32(16, crc, true);
    dc.setUint32(20, e.data.length, true);
    dc.setUint32(24, e.data.length, true);
    dc.setUint16(28, nama.length, true);
    dc.setUint32(42, offset, true);
    cd.set(nama, 46);
    pusat.push(cd);
    offset += lokal.length + e.data.length;
  }
  const ukuranPusat = pusat.reduce((n, x) => n + x.length, 0);
  const akhir = new Uint8Array(22);
  const da = new DataView(akhir.buffer);
  da.setUint32(0, 0x06054b50, true);
  da.setUint16(8, entri.length, true);
  da.setUint16(10, entri.length, true);
  da.setUint32(12, ukuranPusat, true);
  da.setUint32(16, offset, true);
  const total = offset + ukuranPusat + akhir.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const x of [...bagian, ...pusat, akhir]) {
    out.set(x, pos);
    pos += x.length;
  }
  return out;
}

export const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Blok dokumen → byte .docx. */
export function tulisDocx(blok: Blok[], judul: string): Uint8Array {
  return zipStore([
    { nama: '[Content_Types].xml', data: enc.encode(CONTENT_TYPES) },
    { nama: '_rels/.rels', data: enc.encode(RELS) },
    { nama: 'docProps/core.xml', data: enc.encode(coreXml(judul)) },
    { nama: 'word/_rels/document.xml.rels', data: enc.encode(DOC_RELS) },
    { nama: 'word/styles.xml', data: enc.encode(STYLES) },
    { nama: 'word/document.xml', data: enc.encode(documentXml(blok)) },
  ]);
}

/** Pratinjau HTML (untuk halaman; teks di-escape, kurung siku <mark>). */
export function keHtml(blok: Blok[]): string {
  return blok.map((b) => {
    const isi = b.runs.map((r) => (r.sorot ? `<mark>${esc(r.teks)}</mark>` : esc(r.teks))).join('');
    if (b.jenis === 'judul1') return `<h2>${isi}</h2>`;
    if (b.jenis === 'judul2') return `<h3>${isi}</h3>`;
    if (b.jenis === 'judul3') return `<h4>${isi}</h4>`;
    return `<p${b.indent > 0 ? ` style="margin-left:${b.indent * 1.5}em"` : ''}>${isi}</p>`;
  }).join('\n');
}
