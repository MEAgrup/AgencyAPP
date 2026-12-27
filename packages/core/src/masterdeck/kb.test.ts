/**
 * M23 §4.4 — pemotong berkas basis pengetahuan (mesin murni). Isi berkas KB yang
 * sebenarnya (`docs/masterdeck-kb/`) dijaga `apps/api/src/lib/masterdeck-kb.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { angkaBersumber, berkasKbUntuk, BERKAS_KB_PLATFORM, BERKAS_KB_UMUM, dokTemplat, potongKb, rakitKb } from './index';

const BERKAS = `<!-- catatan pemelihara: tidak dikirim ke model, walau memuat 99% -->
# KB contoh

Pengantar ini tidak dikirim.

## LIVE — diagnosa
- Gejala: GMV per jam turun. Aksi: periksa urutan produk. (sumber: tts-live-001)
- Butir kedua. (sumber: tts-live-002)

## Kosong

## Iklan — standar eksekusi\r
- Segarkan 30% materi iklan. (sumber: tts-iklan-009)\r
`;

describe('potongKb', () => {
  it('satu potongan per judul ##; pengantar, judul #, komentar HTML, dan potongan kosong dibuang', () => {
    const p = potongKb(BERKAS, 'TikTok Shop');
    expect(p.map((x) => x.judul)).toEqual(['TikTok Shop — LIVE — diagnosa', 'TikTok Shop — Iklan — standar eksekusi']);
    expect(p[0].isi).toBe('- Gejala: GMV per jam turun. Aksi: periksa urutan produk. (sumber: tts-live-001)\n- Butir kedua. (sumber: tts-live-002)');
    expect(p[1].isi).toBe('- Segarkan 30% materi iklan. (sumber: tts-iklan-009)');
    expect(JSON.stringify(p)).not.toContain('Pengantar');
    expect(JSON.stringify(p)).not.toContain('99%');
  });

  it('berkas tanpa judul ## ⇒ tidak ada potongan', () => {
    expect(potongKb('# Judul saja\n\nteks', 'Umum')).toEqual([]);
    expect(potongKb('', 'Umum')).toEqual([]);
  });

  it('angka di komentar HTML tidak menjadi angka sah (pagar angka hanya melihat yang dikirim ke model)', () => {
    const sah = angkaBersumber(dokTemplat('monthly'), potongKb(BERKAS, 'TikTok Shop'));
    expect(sah.has('30%')).toBe(true);
    expect(sah.has('99%')).toBe(false);
  });
});

describe('rakitKb', () => {
  const baca = (nama: string): string => `## Bagian\n- isi ${nama} (sumber: x-001)\n`;

  it('umum dulu, lalu platform toko; KB platform lain tidak ikut', () => {
    expect(berkasKbUntuk('tiktok')).toEqual([BERKAS_KB_UMUM, BERKAS_KB_PLATFORM.tiktok]);
    expect(berkasKbUntuk('shopee')).toEqual([BERKAS_KB_UMUM, BERKAS_KB_PLATFORM.shopee]);
    const t = rakitKb('tiktok', baca);
    expect(t.map((x) => x.judul)).toEqual(['Umum — Bagian', 'TikTok Shop — Bagian']);
    expect(JSON.stringify(t)).not.toContain('shopee');
    const s = rakitKb('shopee', baca);
    expect(s.map((x) => x.judul)).toEqual(['Umum — Bagian', 'Shopee — Bagian']);
    expect(JSON.stringify(s)).not.toContain('tiktok-shop');
  });

  it('deterministik: pembaca sama ⇒ hasil sama', () => {
    expect(rakitKb('tiktok', baca)).toEqual(rakitKb('tiktok', baca));
  });
});
