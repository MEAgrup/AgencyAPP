/**
 * M23 §2A Master Deck Lite — mesin murni.
 *
 * Yang dijaga: (1) 24 slide seperti berkas contoh tim; (2) setiap teks bisa
 * disunting; (3) catatan internal TIDAK PERNAH ada di tampilan klien; (4) slot
 * gambar hanya menerima id gambar, bukan alamat; (5) bidang tanpa sumber tampil
 * `[perlu data]`; (6) "Segarkan data" menjaga pekerjaan AM.
 */
import { describe, expect, it } from 'vitest';
import {
  daftarSlide, daun, dokLite, dokSah, dokTemplat, gambarDipakai, GalatSunting, KUNCI_SLIDE_LITE, MSG_MD, pathCatatan, polaProduk, produkPotensial,
  rakitDok, renderCatatanDeckHtml, renderMasterDeckHtml, renderSlideHtml, ringkasStatus, segarkanDok, slotGambarSah, TEKS_PERLU_DATA,
  terapkanOp, tiapDaun, validasiOp, type MasterDeckLiteDok, type SumberDeck,
} from './index';
import { sumbu } from './lite/penyaji';
import { sumberContoh, sumberLiteContoh } from './klien-contoh.fixture';

const rakit = (s: SumberDeck = sumberLiteContoh()): MasterDeckLiteDok => rakitDok('lite', s) as MasterDeckLiteDok;
const nilai = (d: MasterDeckLiteDok, p: string): string | undefined => daun(d.isi, p)?.nilai;
const SLOT = ['t05.gambar.0', 't05.gambar.1', 't11.gambar.0', 't12.produk.0', 't12.produk.1', 't14.gambar.0', 't15.gambar.0', 't19.sku.0', 't19.sku.4'];

describe('bentuk', () => {
  it('24 slide, semuanya dicetak, skema sendiri', () => {
    const d = rakit();
    expect(daftarSlide('lite').map((s) => s.kunci)).toEqual([...KUNCI_SLIDE_LITE]);
    expect((renderMasterDeckHtml(d).match(/<section class="slide/g) ?? []).length).toBe(24);
    expect(d.schema).toBe('cdps.masterdeck.lite.v1');
    expect(dokLite(d)).toBe(true);
    expect(dokSah(d)).toBe(true);
    // Mode dan skema harus sepasang.
    expect(dokSah({ ...d, mode: 'monthly' })).toBe(false);
    expect(dokSah({ ...d, schema: 'cdps.masterdeck.v1' })).toBe(false);
  });

  it('istilah mengikuti platform; tidak ada istilah Shopee di deck TikTok Shop', () => {
    const tiktok = renderMasterDeckHtml(dokTemplat('lite', 'tiktok'));
    expect(tiktok).toContain('TikTok');
    expect(tiktok).not.toMatch(/Shopee/);
    expect(renderMasterDeckHtml(dokTemplat('lite', 'shopee'))).not.toMatch(/TikTok/);
  });

  it('templat tidak memuat angka atau nama klien contoh: Rupiah hanya klausul budget baku SPK (contoh)', () => {
    const uang: string[] = [];
    tiapDaun(dokTemplat('lite').isi, (_p, v, st) => {
      expect(v).not.toMatch(/pony|SPK No\./i);
      if (/Rp ?\d[\d.]* ?(jt|rb)/i.test(v)) uang.push(`${v} (${st})`);
    });
    expect(uang).toEqual(['Rp100rb × 5 SKU (c)', 'Rp100rb × 10 SKU (c)']);
  });
});

describe('isi dari sumber', () => {
  const d = rakit();

  it('angka toko, iklan, AOV per bulan dihitung dari Laporan PDT', () => {
    expect(nilai(d, 't01.judul')).toBe('Toko Contoh di Shopee');
    expect(nilai(d, 't01.paket')).toBe('Traffic Marketplace Basic');
    expect(d.isi.t06.bulan).toHaveLength(4);
    expect(daun(d.isi, 't06.omzet.3.kotor')).toMatchObject({ nilai: '16,0', status: 'd' });
    expect(nilai(d, 't06.omzet.3.bersih')).toBe('15,2');
    expect(nilai(d, 't06.bulan.3.rasio')).toBe('8,1%');
    expect(nilai(d, 't07.bulan.3.roas')).toBe('2,41');
    expect(nilai(d, 't07.bulan.3.bpk')).toBe('Rp1.067');
    expect(nilai(d, 't08.bulan.3.aov')).toBe('Rp50.000');
    expect(nilai(d, 't08.bulan.3.bpp')).toBe('Rp20.000');
    expect(daun(d.isi, 't06.judul')).toMatchObject({ nilai: 'Omzet naik 8,0× dalam 4 bulan; November menyumbang 52% omzet periode', status: 'u' });
  });

  it('konversi yang tidak bergerak ditulis "tetap", bukan "naik dari 5,0% ke 5,0%"', () => {
    const s = sumberLiteContoh();
    const rata = s.lite!.bulan.map((b) => ({ ...b, laporan: { ...b.laporan!, kpi: { ...b.laporan!.kpi, cvr: 0.05 } } }));
    expect(nilai(rakit({ ...s, lite: { ...s.lite!, bulan: rata } }), 't06.catatanCro.0.t')).toBe('Konversi tetap 5,0% saat kunjungan menjadi 12,8×');
    expect(nilai(d, 't06.catatanCro.0.t')).toBe('Konversi turun dari 8,0% ke 5,0% saat kunjungan menjadi 12,8×');
  });

  it('produk: dominan, dua potensial (pengunjung cukup), peran SKU', () => {
    expect(nilai(d, 't11.metrik.0.nilai')).toBe('20,0%');
    // Sapu Lipat berkonversi 21,7% tetapi hanya 60 pengunjung → tidak dibandingkan.
    expect(produkPotensial(sumberLiteContoh().lite!.produk).map((p) => p.nama)).toEqual(['Kotak Bekal Sekat', 'Botol Minum 1 Liter']);
    expect([0, 1, 2, 3, 4].map((i) => nilai(d, `t18.sku.${i}.peran`))).toEqual(['Jaga (hero)', 'Dorong', 'Dorong', 'Uji', 'Uji']);
  });

  it('polaProduk: aturan tertulis; bulan kosong → null, bukan tebakan', () => {
    expect(polaProduk([1, 2, 3])).toBe('Naik konsisten');
    expect(polaProduk([3, 2, 1])).toBe('Turun konsisten');
    expect(polaProduk([2, 1, 35])).toBe('Lonjakan di bulan terakhir');
    expect(polaProduk([5, 34, 33])).toBe('Naik lalu stabil');
    expect(polaProduk([12, 5, 14])).toBe('Fluktuatif');
    expect(polaProduk([null, 2, 3])).toBeNull();
  });

  it('toko tanpa data sama sekali: deck tetap jadi, metrik [perlu data], nol NaN/undefined', () => {
    const s = sumberLiteContoh();
    const kosong = rakit({ ...s, laporan: null, pembanding: null, strategi: null, kontrakBulan: null, lite: null });
    expect(daun(kosong.isi, 't11.metrik.0.nilai')).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
    expect(daun(kosong.isi, 't05.indikator.0.nilai')).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
    expect(renderMasterDeckHtml(kosong)).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('pembagi nol tidak menjadi angka', () => {
    const s = sumberLiteContoh();
    const nol = rakit({ ...s, lite: { ...s.lite!, bulan: s.lite!.bulan.map((b) => ({ ...b, penyebutBatal: 0, klikIklan: 0, tayanganIklan: 0 })) } });
    expect(nilai(nol, 't06.bulan.3.rasio')).toBe(TEKS_PERLU_DATA);
    expect(nilai(nol, 't07.bulan.3.bpk')).toBe(TEKS_PERLU_DATA);
    expect(renderMasterDeckHtml(nol)).not.toMatch(/NaN|Infinity/);
  });

  it('sumbu grafik: angka bulat, selalu di atas nilai tertinggi', () => {
    for (const m of [0.7, 3, 15.4, 16, 320, 6400]) {
      const { atas, langkah } = sumbu(m);
      expect(atas).toBeGreaterThan(m);
      expect(atas / langkah).toBeLessThanOrEqual(6.01);
    }
    expect(sumbu(0)).toEqual({ atas: 1, langkah: 1 });
  });
});

describe('penyaji & catatan internal', () => {
  const d = rakit();
  const klien = renderMasterDeckHtml(d);
  const sunting = renderMasterDeckHtml(d, { sunting: true, semua: true });

  it('catatan internal tidak pernah ada di dokumen klien — satu kalimat pun', () => {
    const catatan: string[] = [];
    const slide = new Set<string>();
    tiapDaun(d.isi, (p, v) => { if (pathCatatan(p)) catatan.push(v); else slide.add(v); });
    expect(catatan.length).toBeGreaterThan(60);
    for (const c of catatan.filter((v) => v !== '' && !slide.has(v))) expect(klien).not.toContain(c);
    expect(klien).not.toMatch(/PANDUAN BICARA|PERTANYAAN PENDALAMAN|Catatan internal/);
    const internal = renderCatatanDeckHtml(d);
    expect(internal).toContain('CATATAN INTERNAL · JANGAN DIKIRIM KE KLIEN');
    expect(internal).toContain('PANDUAN BICARA');
    expect((internal.match(/<article/g) ?? []).length).toBe(24);
    expect(internal).not.toContain('contenteditable');
  });

  it('sunting: setiap teks (termasuk catatan) punya bidang ber-path; id gambar tidak', () => {
    const di = new Set([...sunting.matchAll(/data-p="([^"]+)"/g)].map((m) => m[1]));
    const hilang: string[] = [];
    tiapDaun(d.isi, (p) => { if (!di.has(p) && !p.endsWith('.gid')) hilang.push(p); });
    expect(hilang).toEqual([]);
    expect([...di].filter((p) => p.endsWith('.gid'))).toEqual([]);
    for (const s of SLOT) expect(sunting).toContain(`data-slot="${s}"`);
    expect(klien).not.toContain('contenteditable');
    expect(klien).not.toContain('data-slot=');
  });

  it('hitungan status tidak memasukkan catatan', () => {
    for (const r of ringkasStatus(d)) expect([...r.perluData, ...r.contoh].filter(pathCatatan)).toEqual([]);
  });

  it('teks AM di-escape, juga di catatan cetak', () => {
    const x = '<img src=x onerror=alert(1)>';
    const j = terapkanOp(terapkanOp(d, { op: 'set', path: 't03.judul', nilai: x }), { op: 'set', path: 't03.catatan.panduan.0.t', nilai: x });
    for (const h of [renderMasterDeckHtml(j), renderMasterDeckHtml(j, { sunting: true, semua: true }), renderCatatanDeckHtml(j)]) expect(h).not.toContain('<img src=x');
  });
});

describe('slot gambar', () => {
  const d = rakit();
  const url = (g: string): string => `/g/${g}`;

  it('semua slot contoh dikenal; path lain bukan slot', () => {
    for (const s of SLOT) expect(slotGambarSah(d, s)).toBe(true);
    for (const s of ['t03.kartu.0', 't05.gambar.9', 't05', '', '__proto__', 't05.gambar']) expect(slotGambarSah(d, s)).toBe(false);
    expect(slotGambarSah(rakitDok('monthly', sumberContoh('monthly')), 't05.gambar.0')).toBe(false);
  });

  it('isi, ganti, kosongkan; gambar tampil lewat urlGambar', () => {
    const a = terapkanOp(d, { op: 'gambar', path: 't05.gambar.0', gid: '12' });
    expect(daun(a.isi, 't05.gambar.0.gid')).toMatchObject({ nilai: '12', status: 'i' });
    expect(gambarDipakai(a)).toEqual(['12']);
    expect(renderSlideHtml(a, 't05', { urlGambar: url })).toContain('src="/g/12"');
    expect(renderSlideHtml(d, 't05', { urlGambar: url })).not.toContain('src="/g/');
    const b = terapkanOp(a, { op: 'gambar', path: 't05.gambar.0', gid: null });
    expect(daun(b.isi, 't05.gambar.0.gid')).toMatchObject({ nilai: '', status: 'p' });
    expect(() => terapkanOp(d, { op: 'gambar', path: 't03', gid: '1' })).toThrow(MSG_MD.slotTidakAda);
  });

  it('id gambar tidak bisa ditulis sebagai teks, dan alamat bukan id', () => {
    expect(() => terapkanOp(d, { op: 'set', path: 't05.gambar.0.gid', nilai: 'https://jahat.example/x.png' })).toThrow(MSG_MD.pathTidakAda);
    for (const gid of ['https://x', '../1', '0', '', 5, undefined]) expect(() => validasiOp({ op: 'gambar', path: 't05.gambar.0', gid })).toThrow(GalatSunting);
    expect(validasiOp({ op: 'gambar', path: 't05.gambar.0', gid: null })).toEqual({ op: 'gambar', path: 't05.gambar.0', gid: null });
  });
});

describe('segarkan data', () => {
  it('gambar, isian, dan baris yang dihapus AM bertahan; angka lain ikut data baru', () => {
    let d = rakit();
    const risiko = d.isi.t22.risiko as unknown[];
    d = terapkanOp(d, { op: 'gambar', path: 't05.gambar.0', gid: '7' });
    d = terapkanOp(d, { op: 'set', path: 't03.judul', nilai: 'Judul dari CRO' });
    d = terapkanOp(d, { op: 'hapus', path: 't22.risiko', index: 0 });
    d = terapkanOp(d, { op: 'hapus', path: 't03.catatan.panduan', index: 0 });
    const panduan = d.isi.t03.catatan;
    const s = sumberLiteContoh();
    s.lite!.bulan[3] = { ...s.lite!.bulan[3], batal: 32 };
    const h = segarkanDok(d, rakit(s));
    expect(nilai(h, 't05.gambar.0.gid')).toBe('7');
    expect(nilai(h, 't03.judul')).toBe('Judul dari CRO');
    expect(h.isi.t22.risiko).toHaveLength(risiko.length - 1);
    expect(h.isi.t03.catatan).toEqual(panduan);
    expect(nilai(h, 't06.bulan.3.rasio')).toBe('10,0%');
  });

  it('deck dibuat sebelum PDT diunggah: sumber data masuk ke catatan saat disegarkan', () => {
    const s = sumberLiteContoh();
    const h = segarkanDok(rakit({ ...s, laporan: null, lite: null }), rakit(s));
    expect(nilai(h, 't06.catatan.sumber.0.t')).toContain('Laporan PDT Toko Contoh');
  });

  it('kelompok catatan yang kosong bisa ditambah lagi', () => {
    let d = rakit();
    while ((daun(d.isi, 't03.catatan.tambahan.0.t'))) d = terapkanOp(d, { op: 'hapus', path: 't03.catatan.tambahan', index: 0 });
    d = terapkanOp(d, { op: 'tambah', path: 't03.catatan.tambahan' });
    expect(nilai(d, 't03.catatan.tambahan.0.t')).toBe('');
  });
});
