/**
 * Basis pengetahuan Master Deck (M23 §4.4, keputusan
 * `docs/decisions/2026-12-27-m23-kb-master-deck.md`) — penjaga ISI berkas
 * `docs/masterdeck-kb/` dan pemuatnya (`muatKbMasterDeck`).
 *
 * Yang dijaga:
 *   1. bentuk berkas: hanya judul dan butir satu baris bersumber — supaya tiap
 *      kalimat yang dibaca model bisa ditelusuri ke entry KB-Ecommerce;
 *   2. DAFTAR ANGKA: angka rupiah/persen/× di KB otomatis sah dikutip model ke
 *      slide klien (pagar angka). Daftarnya dikunci di sini — menambah angka
 *      butuh mengubah tes ini dengan sadar (syarat sumber: README KB);
 *   3. ukuran: KB dikirim utuh di tiap panggilan, jadi ada batas karakter;
 *   4. pemisahan platform: deck Shopee tidak menerima KB TikTok Shop, dan sebaliknya.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { masterdeck as md } from '@cdps/core';
import { muatKbMasterDeck } from './masterdeck-llm';

const DIR_KB = fileURLToPath(new URL('../../../../docs/masterdeck-kb', import.meta.url));
const BERKAS = [md.BERKAS_KB_UMUM, md.BERKAS_KB_PLATFORM.tiktok, md.BERKAS_KB_PLATFORM.shopee] as const;
const baca = (nama: string): string => readFileSync(join(DIR_KB, nama), 'utf8');
const tanpaKomentar = (t: string): string => t.replace(/<!--[\s\S]*?-->/g, '');

/**
 * Angka yang SAH dikutip model dari KB, per berkas. Syarat masuk daftar ini
 * (keputusan pemilik 2026-12-27): entry sumbernya di KB-Ecommerce berstatus
 * `canonical`, `confidence: tinggi`, `sensitif_waktu: false`, dan angkanya
 * tertulis di entry itu. Angka lain ditulis kualitatif di KB.
 */
const ANGKA_KB_DISETUJUI: Readonly<Record<string, readonly string[]>> = {
  [md.BERKAS_KB_UMUM]: [],
  [md.BERKAS_KB_PLATFORM.tiktok]: [],
  // Aturan resmi Shopee: target ROAS jangan lebih dari 25% di atas rekomendasi (shp-iklan-205).
  [md.BERKAS_KB_PLATFORM.shopee]: ['25%'],
};

/** KB dikirim utuh di tiap panggilan (umum + satu platform) — jaga biaya token dan fokus model. */
const BATAS_KARAKTER_PER_PLATFORM = 45_000;

const RE_SUMBER = /\(sumber: [a-z]+(?:-[a-z0-9]+)+(?:, [a-z]+(?:-[a-z0-9]+)+)*\)$/;

describe('berkas KB Master Deck (docs/masterdeck-kb)', () => {
  it.each(BERKAS)('%s: hanya judul dan butir satu baris yang diakhiri (sumber: id)', (nama) => {
    const baris = tanpaKomentar(baca(nama)).split('\n').map((b) => b.trimEnd()).filter((b) => b !== '');
    expect(baris.filter((b) => b.startsWith('## ')).length).toBeGreaterThan(0);
    for (const b of baris) {
      if (b.startsWith('# ') || b.startsWith('## ')) continue;
      expect(b, `bukan butir: ${b.slice(0, 80)}`).toMatch(/^- \S/);
      expect(b, `butir tanpa sumber: ${b.slice(0, 80)}`).toMatch(RE_SUMBER);
      // Keluaran model yang memuat kurung siku ditolak saringan — jangan memancingnya dari KB.
      expect(b, `kurung siku: ${b.slice(0, 80)}`).not.toMatch(/[[\]]/);
    }
  });

  it.each(BERKAS)('%s: daftar angka yang sah dikutip = daftar yang disetujui', (nama) => {
    const potongan = md.potongKb(baca(nama), 'x');
    const angka = [...new Set(potongan.flatMap((p) => md.angkaDalam(p.isi)))].sort();
    expect(angka).toEqual([...ANGKA_KB_DISETUJUI[nama]].sort());
  });

  it.each(['tiktok', 'shopee'] as const)('ukuran KB %s (umum + platform) di bawah batas', (platform) => {
    const total = md.rakitKb(platform, baca).reduce((n, p) => n + p.judul.length + p.isi.length, 0);
    expect(total).toBeGreaterThan(5_000);
    expect(total).toBeLessThanOrEqual(BATAS_KARAKTER_PER_PLATFORM);
  });
});

describe('muatKbMasterDeck', () => {
  const simpan = process.env.MASTERDECK_KB_DIR;
  afterEach(() => {
    if (simpan === undefined) delete process.env.MASTERDECK_KB_DIR; else process.env.MASTERDECK_KB_DIR = simpan;
    vi.restoreAllMocks();
  });

  it('menemukan folder KB dari cwd; umum dulu lalu platform toko; KB platform lain tidak ikut', () => {
    delete process.env.MASTERDECK_KB_DIR;
    const t = muatKbMasterDeck('tiktok');
    const s = muatKbMasterDeck('shopee');
    expect(t).toEqual(md.rakitKb('tiktok', baca));
    expect(s).toEqual(md.rakitKb('shopee', baca));
    for (const [kb, sendiri, lain] of [[t, 'TikTok Shop — ', 'Shopee — '], [s, 'Shopee — ', 'TikTok Shop — ']] as const) {
      const judul = kb.map((p) => p.judul);
      expect(judul[0]).toMatch(/^Umum — /);
      expect(judul.some((j) => j.startsWith(sendiri))).toBe(true);
      expect(judul.some((j) => j.startsWith(lain))).toBe(false);
      // Urutan: seluruh potongan umum mendahului potongan platform.
      expect(judul.findIndex((j) => j.startsWith(sendiri))).toBeGreaterThan(judul.map((j) => j.startsWith('Umum — ')).lastIndexOf(true));
    }
    // README pemelihara tidak pernah dikirim ke model.
    expect(JSON.stringify([t, s])).not.toContain('Aturan menyunting');
  });

  it('dibaca sekali per platform per proses (berkas tidak berubah selama satu deployment)', () => {
    delete process.env.MASTERDECK_KB_DIR;
    expect(muatKbMasterDeck('tiktok')).toBe(muatKbMasterDeck('tiktok'));
  });

  it('MASTERDECK_KB_DIR menimpa lokasi; folder tanpa berkas KB ⇒ daftar kosong + log, bukan galat', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kb-md-'));
    try {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      process.env.MASTERDECK_KB_DIR = dir;
      expect(muatKbMasterDeck('tiktok')).toEqual([]);
      expect(log).toHaveBeenCalledTimes(1);
      // Kegagalan tidak di-cache: begitu berkasnya ada, panggilan berikutnya berhasil.
      writeFileSync(join(dir, md.BERKAS_KB_UMUM), '## Dasar\n- Butir umum. (sumber: fnd-001)\n');
      writeFileSync(join(dir, md.BERKAS_KB_PLATFORM.tiktok), '## LIVE\n- Butir LIVE. (sumber: tts-live-001)\n');
      expect(muatKbMasterDeck('tiktok')).toEqual([
        { judul: 'Umum — Dasar', isi: '- Butir umum. (sumber: fnd-001)' },
        { judul: 'TikTok Shop — LIVE', isi: '- Butir LIVE. (sumber: tts-live-001)' },
      ]);
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
