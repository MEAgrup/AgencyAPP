import { describe, expect, it } from 'vitest';
import { fixtureKlienWellness, TARGET_SHOPEE } from './klien-wellness.fixture';
import { rakitBrandDeck } from './rakit';
import { cariIstilahInternal, ISTILAH_INTERNAL, kebocoranKlien, proyeksiKlien, tampilKeKlien } from './visibilitas';

function klienJson(f = fixtureKlienWellness()): { json: string; bocor: string[] } {
  const { payload, narasi } = rakitBrandDeck(f);
  const p = proyeksiKlien(payload, narasi);
  return { json: JSON.stringify(p), bocor: kebocoranKlien(p) };
}

describe('tampilKeKlien (§2.6)', () => {
  it('klien/internal tetap; strategi:<id> mengikuti overlay lalu tier bawaan', () => {
    expect(tampilKeKlien('klien', {})).toBe(true);
    expect(tampilKeKlien('internal', { 'A-3': 'Bagikan ke Klien' })).toBe(false);
    expect(tampilKeKlien('strategi:F-1', {})).toBe(false); // default-internal
    expect(tampilKeKlien('strategi:F-1', { 'F-1': 'Bagikan ke Klien' })).toBe(true);
    expect(tampilKeKlien('strategi:D-2', {})).toBe(true); // default-shareable
    expect(tampilKeKlien('strategi:D-2', { 'D-2': 'Internal Saja' })).toBe(false);
    expect(tampilKeKlien('strategi:D-2+F-1', { 'F-1': 'Bagikan ke Klien' })).toBe(true);
    expect(tampilKeKlien('strategi:D-2+F-1', {})).toBe(false);
    expect(tampilKeKlien('strategi:D-7', { 'D-7': 'Bagikan ke Klien' })).toBe(false); // hard-internal tertutup walau overlay rusak
  });
});

describe('proyeksiKlien — tes string mode klien (§6.8.2)', () => {
  it('tidak ada kebocoran istilah internal, kunci internal, atau nilai status', () => {
    expect(klienJson().bocor).toEqual([]);
  });

  it('tidak memuat margin, ROAS impas, floor, anggaran F-1, definisi berhasil, selisih Plan', () => {
    const f = fixtureKlienWellness();
    f.plan[0] = { periode: 1, id: 'PLN-202612-0001', status: 'Aktif', mulai: '2026-12-01', selesai: '2026-12-31', baris: [], targetGmv: { shopee: 400_000_000 } };
    const { json } = klienJson(f);
    // margin B-3.3 = 0.55 dan A-3 = 0.5 (dalam format apa pun)
    expect(json).not.toMatch(/0\.55\b|55,0%|55%/);
    expect(json).not.toContain('"margin"');
    expect(json).not.toContain('roasImpas');
    // floor = 90% stretch
    for (const t of TARGET_SHOPEE) expect(json).not.toContain(String(Math.round(t * 0.9)));
    // anggaran F-1 (tidak dibagikan): butir C1 dan biaya ditahan rencana di C1
    expect(json).not.toContain('45000000');
    const c1 = JSON.stringify(proyeksiKlien(rakitBrandDeck(f).payload, {}).slides.find((x) => x.kode === 'C1'));
    expect(c1).not.toContain('biayaDitahan');
    expect(json).not.toContain('definisiBerhasil');
    expect(json).not.toContain('Iklan Produk A terpisah');
    expect(json).not.toContain('selisihPlan');
    expect(json).not.toContain('400000000');
    // qc, sumber, lencana
    expect(json).not.toContain('"qc"');
    expect(json).not.toContain('"jenis":"pdt_');
    expect(json).not.toContain('"perlu_data"');
    expect(json).not.toContain('"usulan"');
    expect(json).not.toContain('"turunan"');
    expect(json).not.toContain('BDK-');
    expect(json).not.toContain('dariMana');
    // isi yang memang boleh tetap ada
    expect(json).toContain(String(TARGET_SHOPEE[0]));
    expect(json).toContain('Produk A Patch Tidur');
  });

  it('efisiensi tersirat dan biaya ditahan (realisasi) tampil tanpa F-1; ikut D-2 (keputusan 2026-11-26)', () => {
    const { json, bocor } = klienJson();
    expect(bocor).toEqual([]);
    expect(json).toContain('efisiensiTersirat');
    expect(json).toContain('"biayaDitahan"');
    expect(json).not.toContain('45000000');
  });

  it('F-1 dibagikan → anggaran rencana ikut tampil', () => {
    const f = fixtureKlienWellness();
    f.strategi.visibilitas = { 'F-1': 'Bagikan ke Klien' };
    const { json, bocor } = klienJson(f);
    expect(bocor).toEqual([]);
    expect(json).toContain('45000000');
    expect(json).not.toMatch(/0\.55\b/); // margin tetap internal walau overlay apa pun (K2)
  });

  it('D-2 dimatikan AM → target dan turunannya hilang dari mode klien', () => {
    const f = fixtureKlienWellness();
    f.strategi.visibilitas = { 'D-2': 'Internal Saja', 'F-1': 'Bagikan ke Klien' };
    const { json } = klienJson(f);
    expect(json).not.toContain(String(TARGET_SHOPEE[0]));
    expect(json).not.toContain('pengunjungPerlu');
    // efisiensi tersirat ikut D-2 saja, walau F-1 dibagikan
    expect(json).not.toContain('efisiensiTersirat');
  });

  it('perlu_data hanya tampil di slide tidak wajib, dan hanya `apa`', () => {
    const { payload, narasi } = rakitBrandDeck(fixtureKlienWellness());
    const p = proyeksiKlien(payload, narasi);
    const wajib = new Set(payload.slides.filter((s) => s.wajib).map((s) => `${s.kode}.${s.channel}`));
    for (const s of p.slides) {
      const j = JSON.stringify(s.data);
      if (wajib.has(`${s.kode}.${s.channel}`)) expect(j, s.kode).not.toContain('perluData');
    }
    expect(JSON.stringify(p)).toContain('"perluData":{"apa":"data Meta CPAS"}');
  });

  it('narasi hanya slot milik slide yang ikut', () => {
    const { payload, narasi } = rakitBrandDeck(fixtureKlienWellness());
    const p = proyeksiKlien(payload, { ...narasi, 'B6.shopee.catatanLaju': 'tidak dibangun' });
    expect(JSON.stringify(p)).not.toContain('tidak dibangun');
  });
});

describe('cariIstilahInternal (§2.6.7)', () => {
  it('menangkap istilah, kode field, dan prefix deck; kata umum huruf kecil lolos', () => {
    expect(cariIstilahInternal('Lihat Strategi B-3.3 dan PDT batch BDK-202611-0001')).toEqual(['Strategi', 'PDT', 'batch', 'B-3.3', 'BDK-']);
    expect(cariIstilahInternal('strategi konten kami: video edukasi, rencana 12.12')).toEqual([]);
    expect(cariIstilahInternal('sasaran usulan bersama')).toEqual([]);
    expect(ISTILAH_INTERNAL).toContain('kuadran');
  });
});
