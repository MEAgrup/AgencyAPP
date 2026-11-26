/**
 * M22 Fase 4 — penyaji HTML deck (PRD §2.11, §6.8.2).
 *
 * Tes terpenting adalah "mode klien tidak membocorkan apa pun": dibuktikan dari
 * KELUARAN renderer, bukan dari niat penulisnya.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DECK_CSS, UKURAN_HURUF } from './css';
import * as fonts from './fonts';
import { fixtureEvaluasiNovember, fixtureKlienWellness } from './klien-wellness.fixture';
import { cariIstilahInternal, kebocoranKlien, proyeksiKlien } from './visibilitas';
import { rakitBrandDeck } from './rakit';
import { namaBerkasDeck, PITA_INTERNAL, PITA_PRATINJAU, renderBrandDeckHtml } from './render';
import { rupiahPendek } from './format';
import type { BrandDeckPayload, Nilai } from './types';

const hasil = rakitBrandDeck(fixtureKlienWellness());
const { payload, narasi } = hasil;

/** Teks yang terbaca manusia: tanpa <style>, <script>, dan tag. */
function teksTampak(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ');
}

function jumlah(html: string, s: string): number {
  return html.split(s).length - 1;
}

function salin<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

/** Setiap Nilai di payload, dengan path-nya. */
function semuaNilai(p: BrandDeckPayload): { path: string; n: Nilai }[] {
  const out: { path: string; n: Nilai }[] = [];
  const jalan = (x: unknown, path: string): void => {
    if (x !== null && typeof x === 'object' && !Array.isArray(x) && 'satuan' in x && 'vis' in x) {
      out.push({ path, n: x as Nilai });
      return;
    }
    if (Array.isArray(x)) x.forEach((e, i) => jalan(e, `${path}[${i}]`));
    else if (x !== null && typeof x === 'object') for (const [k, v] of Object.entries(x)) jalan(v, `${path}.${k}`);
  };
  p.slides.forEach((s) => jalan(s.data, `${s.kode}${s.channel ? `.${s.channel}` : ''}`));
  return out;
}

describe('font tertanam (§2.11.4)', () => {
  const kunci: [string, string][] = [
    [fonts.INSTRUMENT_SERIF_400_WOFF2, fonts.INSTRUMENT_SERIF_400_SHA256],
    [fonts.INTER_400_WOFF2, fonts.INTER_400_SHA256],
    [fonts.INTER_600_WOFF2, fonts.INTER_600_SHA256],
  ];
  it('sha256 bita woff2 hasil decode cocok dengan yang dikunci generator', () => {
    for (const [b64, sha] of kunci) {
      const buf = Buffer.from(b64, 'base64');
      expect(buf.subarray(0, 4).toString('latin1')).toBe('wOF2');
      expect(createHash('sha256').update(buf).digest('hex')).toBe(sha);
    }
  });
  it('ketiga font ditanam di stylesheet sebagai data URI', () => {
    expect(jumlah(DECK_CSS, 'url(data:font/woff2;base64,')).toBe(3);
  });
});

describe('gaya (§2.11.5, template §6)', () => {
  it('hanya lima ukuran huruf: 24, 28, 36, 64, 112 px — tidak ada teks di bawah 24 px', () => {
    const tanpaFont = DECK_CSS.replace(/@font-face\{[^}]*\}/g, '');
    const ukuran = [
      ...[...tanpaFont.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])),
      ...[...tanpaFont.matchAll(/font:\s*\d+\s+(\d+)px/g)].map((m) => Number(m[1])),
    ];
    expect(ukuran.length).toBeGreaterThan(10);
    expect([...new Set(ukuran)].filter((u) => !(UKURAN_HURUF as readonly number[]).includes(u))).toEqual([]);
    expect(tanpaFont).not.toMatch(/font-size:\s*[\d.]+(rem|em|%|pt)/);
  });
  it('kanvas 1920 × 1080 dan cetak satu slide per halaman', () => {
    expect(DECK_CSS).toContain('width:1920px;height:1080px;padding:128px');
    expect(DECK_CSS).toContain('@page{size:1920px 1080px;margin:0}');
    expect(DECK_CSS).toContain('break-after:page');
  });
});

describe('nol permintaan internet (pola CR-12)', () => {
  for (const mode of ['klien', 'internal'] as const) {
    it(`mode ${mode}: tidak ada <link>, @import, atau URL http(s)`, () => {
      const html = renderBrandDeckHtml(payload, narasi, mode);
      expect(html).not.toMatch(/<link\b/i);
      expect(html).not.toMatch(/@import/i);
      expect(html).not.toMatch(/https?:\/\//i);
      expect(html).not.toMatch(/\bsrc=["']?(?!data:)/i);
      expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    });
  }
});

describe('struktur dokumen', () => {
  it('klien: satu section.slide per slide payload, urutan sama', () => {
    const html = renderBrandDeckHtml(payload, narasi, 'klien');
    const kode = [...html.matchAll(/<section class="slide[^"]*" data-kode="([^"]+)"/g)].map((m) => m[1]);
    expect(kode).toEqual(payload.slides.map((s) => s.kode));
  });
  it('internal: halaman pemeriksaan mutu di depan, lalu semua slide', () => {
    const html = renderBrandDeckHtml(payload, narasi, 'internal');
    const kode = [...html.matchAll(/<section class="slide[^"]*" data-kode="([^"]+)"/g)].map((m) => m[1]);
    expect(kode).toEqual(['QC', ...payload.slides.map((s) => s.kode)]);
  });
  it('kiriman evaluasi: sampul + B6 per channel', () => {
    const e = rakitBrandDeck(fixtureEvaluasiNovember());
    const html = renderBrandDeckHtml(e.payload, e.narasi, 'klien');
    const kode = [...html.matchAll(/data-kode="([^"]+)"/g)].map((m) => m[1]);
    expect(kode).toEqual(e.payload.slides.map((s) => s.kode));
    expect(teksTampak(html)).toContain('Evaluasi berjalan, 1 November 2026 – 24 November 2026');
  });
});

describe('pita dan nama berkas (§2.10.2, §2.11.3)', () => {
  it('pratinjau: pita di SETIAP slide dan akhiran -PRATINJAU', () => {
    const html = renderBrandDeckHtml(payload, narasi, 'klien', { pratinjau: true });
    expect(jumlah(html, `<div class="pita pratinjau">${PITA_PRATINJAU}</div>`)).toBe(payload.slides.length);
    expect(html).toContain('"BrandDeck-Wellness-A-');
    expect(html).toMatch(/BrandDeck-Wellness-A-\d{8}-PRATINJAU\.pdf/);
  });
  it('terbit: tanpa pita, tanpa akhiran', () => {
    const html = renderBrandDeckHtml(payload, narasi, 'klien');
    expect(html).not.toContain(PITA_PRATINJAU);
    expect(html).toMatch(/"BrandDeck-Wellness-A-\d{8}\.pdf"/);
  });
  it('internal: pita VERSI INTERNAL dan akhiran -INTERNAL', () => {
    const html = renderBrandDeckHtml(payload, narasi, 'internal');
    expect(jumlah(html, `<div class="pita internal">${PITA_INTERNAL}</div>`)).toBe(payload.slides.length + 1);
    expect(namaBerkasDeck(payload, 'internal')).toMatch(/-INTERNAL\.pdf$/);
  });
  it('nama berkas memakai tanggal rakit WIB, bukan jam render', () => {
    const p = salin(payload);
    p.meta.dirakitPada = '2026-11-26T09:15:00+07:00';
    expect(namaBerkasDeck(p, 'klien')).toBe('BrandDeck-Wellness-A-20261126.pdf');
  });
});

describe('§6.8.2 — mode klien tidak membocorkan apa pun', () => {
  const html = renderBrandDeckHtml(payload, narasi, 'klien', { pratinjau: true });
  const teks = teksTampak(html);

  it('nol istilah internal CDPS di teks yang tampak', () => {
    expect(cariIstilahInternal(teks)).toEqual([]);
    expect(kebocoranKlien(proyeksiKlien(payload, narasi))).toEqual([]);
  });

  it('nol lencana status, pita internal, panel QC, atau panel sumber', () => {
    const markup = html.replace(/<style[\s\S]*?<\/style>/g, '');
    expect(markup).not.toContain('class="lencana');
    expect(markup).not.toContain(PITA_INTERNAL);
    expect(markup).not.toContain('panel-internal');
    expect(html).not.toContain('Pemeriksaan mutu');
    expect(html).not.toContain('tidak tampil ke klien');
    for (const q of payload.qc) if (q.pesan.length > 20) expect(teks).not.toContain(q.pesan);
  });

  it('nol rujukan sumber (pdt_kiriman, pdt_fakta, id Strategi/Plan/isian)', () => {
    expect(html).not.toMatch(/pdt_kiriman|pdt_fakta|strategi:|isian:|konfig:|rumus:/);
    for (const r of [payload.meta.strategi.id, payload.meta.kontrakId, payload.meta.deckId, ...payload.meta.planIds]) {
      if (r) expect(html).not.toContain(r);
    }
  });

  it('nilai ber-vis internal keras tidak tampil: margin SKU, ROAS impas, definisi berhasil', () => {
    const internal = semuaNilai(payload).filter(({ n }) => n.vis === 'internal' && n.nilai !== null);
    expect(internal.some(({ path }) => /\.margin$/.test(path))).toBe(true);
    for (const { path, n } of internal) {
      if (typeof n.nilai === 'string') expect(teks, path).not.toContain(n.nilai);
    }
    // margin 55% di fixture: format penyaji "55,0%"; ROAS impas 1,82.
    expect(teks).not.toContain('55,0%');
    expect(teks).not.toContain('1,82');
    expect(teks).not.toContain('Margin');
    expect(teks).not.toContain('ROAS impas');
  });

  it('floor kontrak tidak pernah tampil (K3)', () => {
    const floor = fixtureKlienWellness().strategi.target.map((t) => t.nilaiFloor).filter((v): v is number => v !== null);
    expect(floor.length).toBeGreaterThan(0);
    for (const v of floor) expect(teks).not.toContain(rupiahPendek(v));
  });

  it('anggaran F-1 yang tidak dibagikan tidak tampil; begitu dibagikan, tampil', () => {
    const anggaran = rupiahPendek(45_000_000);
    expect(payload.meta.visibilitasStrategi['F-1']).toBeUndefined(); // default internal
    expect(teks).not.toContain(anggaran);
    const p = salin(payload);
    p.meta.visibilitasStrategi = { ...p.meta.visibilitasStrategi, 'F-1': 'Bagikan ke Klien' };
    expect(teksTampak(renderBrandDeckHtml(p, narasi, 'klien'))).toContain(anggaran);
  });

  it('target (D-2) disembunyikan: angka target hilang dari A1/B2/B5, tanpa kolom kosong berlabel', () => {
    const p = salin(payload);
    p.meta.visibilitasStrategi = { ...p.meta.visibilitasStrategi, 'D-2': 'Internal Saja' };
    const t = teksTampak(renderBrandDeckHtml(p, narasi, 'klien'));
    expect(t).not.toContain(rupiahPendek(396_622_911));
    expect(t).not.toContain('Efisiensi tersirat');
  });

  it('render klien HANYA bergantung pada proyeksi: mengubah sumber, qc, dan meta internal tidak mengubah keluaran', () => {
    const p = salin(payload);
    p.qc = [{ id: 'QC-1', hasil: 'gagal', field: ['x'], pesan: 'RAHASIA-QC' }];
    p.meta.strategi = { id: 'STR-RAHASIA', versiNo: 99, status: 'Draft', disetujuiPada: null };
    p.meta.sumberPdt = { shopee: { '2026-10': 'pdt_kiriman:RAHASIA' } };
    for (const { n } of semuaNilai(p)) {
      n.sumber = [{ jenis: 'pdt_fakta', ref: 'RAHASIA' }];
      if (n.status === 'terisi') n.status = 'turunan';
    }
    const a = renderBrandDeckHtml(payload, narasi, 'klien');
    const b = renderBrandDeckHtml(p, narasi, 'klien');
    expect(b).toBe(a);
    expect(b).not.toContain('RAHASIA');
  });

  it('slot narasi yang tidak dibagikan tidak ikut; narasi yang disunting tampil apa adanya', () => {
    const n2 = { ...narasi, 'T.arah': 'Arah baru dari penulis deck.' };
    const t = teksTampak(renderBrandDeckHtml(payload, n2, 'klien'));
    expect(t).toContain('Arah baru dari penulis deck.');
  });
});

describe('mode internal', () => {
  const html = renderBrandDeckHtml(payload, narasi, 'internal');
  it('memuat panel QC, lencana status, dan penanda nilai tertutup', () => {
    expect(html).toContain('Pemeriksaan mutu');
    expect(html).toContain('class="lencana turunan"');
    expect(html).toContain('class="lencana perlu_data"');
    expect(html).toContain('tidak tampil ke klien');
  });
  it('menampilkan margin SKU (internal keras) untuk peninjau', () => {
    expect(teksTampak(html)).toContain('55,0%');
  });
});
