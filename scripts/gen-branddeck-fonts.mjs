#!/usr/bin/env node
/**
 * M22 Brand Deck — generator `packages/core/src/branddeck/fonts.ts` (PRD §2.11.4, K11).
 *
 * Font ditanam sebagai woff2 base64 supaya dokumen deck nol permintaan
 * internet (prinsip CR-12). Sumbernya npm, BUKAN Google Fonts: proxy egress
 * sesi Claude memblokir fonts.gstatic.com, dan npm registry terjangkau.
 *
 *   mkdir /tmp/f && cd /tmp/f
 *   npm pack @fontsource/inter@5.3.0 @fontsource/instrument-serif@5.3.0
 *   for t in *.tgz; do mkdir "${t%.tgz}"; tar xzf "$t" -C "${t%.tgz}"; done
 *   node <repo>/scripts/gen-branddeck-fonts.mjs /tmp/f
 *
 * Subset `latin` (mencakup U+2212 minus, U+00D7 ×, U+2014 —, U+2026 …).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSI = '5.3.0';
const dir = process.argv[2];
if (!dir) {
  console.error('pemakaian: node scripts/gen-branddeck-fonts.mjs <folder hasil npm pack>');
  process.exit(1);
}

const BERKAS = [
  ['INSTRUMENT_SERIF_400', `fontsource-instrument-serif-${VERSI}/package/files/instrument-serif-latin-400-normal.woff2`],
  ['INTER_400', `fontsource-inter-${VERSI}/package/files/inter-latin-400-normal.woff2`],
  ['INTER_600', `fontsource-inter-${VERSI}/package/files/inter-latin-600-normal.woff2`],
];

const baris = [];
for (const [nama, rel] of BERKAS) {
  const buf = readFileSync(join(dir, rel));
  const sha = createHash('sha256').update(buf).digest('hex');
  baris.push(`/** ${rel.split('/').pop()} — ${buf.length} bita. */`);
  baris.push(`export const ${nama}_SHA256 = '${sha}';`);
  baris.push(`export const ${nama}_WOFF2 = '${buf.toString('base64')}';`);
  baris.push('');
}

const isi = `/**
 * M22 Brand Deck — font tertanam (PRD §2.11.4, K11).
 *
 * ⚠️ BERKAS INI DIHASILKAN MESIN — JANGAN DISUNTING TANGAN. ⚠️
 * Generator: \`scripts/gen-branddeck-fonts.mjs\` (cara regenerasi ada di sana).
 *
 * Sumber : npm @fontsource/instrument-serif@${VERSI}, @fontsource/inter@${VERSI}, subset latin.
 * Lisensi: SIL Open Font License 1.1 —
 *   Instrument Serif: Copyright 2022 The Instrument Serif Project Authors
 *   (https://github.com/Instrument/instrument-serif).
 *   Inter: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter).
 * Atribusi dirender di kaki slide C2 (\`ATRIBUSI_FONT\`). sha256 dihitung dari bita
 * woff2 hasil decode base64 dan dikunci oleh \`render.test.ts\`.
 */

export const ATRIBUSI_FONT =
  'Huruf: Instrument Serif dan Inter, keduanya berlisensi SIL Open Font License 1.1.';

${baris.join('\n')}`;

const keluar = fileURLToPath(new URL('../packages/core/src/branddeck/fonts.ts', import.meta.url));
writeFileSync(keluar, isi);
console.log(`ditulis: ${keluar}`);
