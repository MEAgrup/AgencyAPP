import { describe, expect, it } from 'vitest';
import { denganIsianLengkap, fixtureEvaluasiNovember, fixtureKlienWellness } from './klien-wellness.fixture';
import { isNilai, jelajahNilai } from './nilai';
import { periksaAngkaNarasi } from './narasi';
import { jalankanUlangQc, jumlahGagal } from './qc';
import { rakitBrandDeck } from './rakit';
import { hitungUlang } from './rumus';
import { PEMBAGIAN_PORSI, PEMBAGIAN_STRATEGI } from './slide-channel';
import { cariIstilahInternal } from './visibilitas';
import type { BrandDeckPayload, BrandDeckSlide, Nilai, QcHasil } from './types';

const rakit = () => rakitBrandDeck(fixtureKlienWellness());

function slide(p: BrandDeckPayload, kode: string, channel: string | null = null): BrandDeckSlide {
  const s = p.slides.find((x) => x.kode === kode && x.channel === channel);
  if (!s) throw new Error(`slide ${kode} ${channel} tidak ada`);
  return s;
}

function n(x: unknown, ...path: (string | number)[]): Nilai {
  let cur: unknown = x;
  for (const k of path) cur = (cur as Record<string | number, unknown>)[k];
  if (!isNilai(cur)) throw new Error(`bukan Nilai di ${path.join('.')}`);
  return cur;
}

const v = (x: unknown, ...path: (string | number)[]): number => n(x, ...path).nilai as number;
/** Tokopedia dengan pengunjung & pesanan (uji): rasio sendiri, bukan rasio TikTok Shop. */
function denganTokopediaLengkap(f: ReturnType<typeof fixtureKlienWellness>): ReturnType<typeof fixtureKlienWellness> {
  for (const b of f.pdt.tiktok!.bulan) {
    if (b.gmvTokopedia === null) continue;
    b.pengunjungTokopedia = Math.round(b.gmvTokopedia / 150); // uji
    b.pesananTokopedia = Math.round(b.gmvTokopedia / 90_000); // uji
  }
  return f;
}

const qcOf = (qc: QcHasil[], id: string): QcHasil[] => qc.filter((q) => q.id === id && q.hasil !== 'lolos');


describe('struktur (§2.2, §7.2)', () => {
  it('onboarding dua channel penuh = 20 slide, B6 tidak dibangun', () => {
    const { payload } = rakit();
    expect(payload.schema).toBe('cdps.branddeck.v1');
    expect(payload.slides).toHaveLength(20);
    expect(payload.slides.map((s) => s.kode + (s.channel ? `.${s.channel}` : ''))).toEqual([
      'S0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'T',
      'B1.shopee', 'B2.shopee', 'B3.shopee', 'B4.shopee', 'B5.shopee',
      'B1.tiktok', 'B2.tiktok', 'B3.tiktok', 'B4.tiktok', 'B5.tiktok',
      'C1', 'C2',
    ]);
    expect(payload.meta.strukturVarian).toEqual(expect.arrayContaining(['B6_tidak_dibangun:shopee', 'B6_tidak_dibangun:tiktok']));
    expect(payload.meta.mode).toBe('lengkap');
    expect(payload.meta.bulan).toEqual({ baseline: '2026-10', tigaBulan: ['2026-08', '2026-09', '2026-10'], berjalan: '2026-11' });
  });

  it('slide wajib = A1, B1, B2, B3, B5, C1', () => {
    const { payload } = rakit();
    const wajib = new Set(payload.slides.filter((s) => s.wajib).map((s) => s.kode));
    expect([...wajib].sort()).toEqual(['A1', 'B1', 'B2', 'B3', 'B5', 'C1']);
  });

  it('kiriman evaluasi = sampul + B6 per channel', () => {
    const { payload } = rakitBrandDeck(fixtureEvaluasiNovember());
    expect(payload.slides.map((s) => s.kode)).toEqual(['S0', 'B6']);
  });

  it('brand baru (K18): TikTok Belum Aktif → campuran, A4b, B1 TikTok tidak dibangun, B2 berisi asumsi', () => {
    const f = fixtureKlienWellness();
    for (const c of f.strategi.channel) if (c.channel !== 'Shopee') c.status = 'Belum Aktif';
    const { payload } = rakitBrandDeck(f);
    expect(payload.meta.mode).toBe('campuran');
    expect(payload.slides.some((s) => s.kode === 'A4b')).toBe(true);
    expect(payload.slides.some((s) => s.kode === 'B1' && s.channel === 'tiktok')).toBe(false);
    expect(payload.meta.strukturVarian).toContain('B1_tidak_dibangun:tiktok');
    const b2 = slide(payload, 'B2', 'tiktok');
    expect(n(b2.data, 'asumsi', 0).nilai).toBe('Stok aman untuk tiga bulan.');
    expect(v(b2.data, 'targetPeluncuran', 0, 'target')).toBe(21_000_000);
  });
});

describe('Shopee — angka harapan §7.2', () => {
  it('ROAS iklan 7,50 · 9,96 · 6,35 · 5,83', () => {
    const iklan = slide(rakit().payload, 'B2', 'shopee').data.iklan;
    expect(['2026-08', '2026-09', '2026-10', '2026-11'].map((b) => v(iklan, b, 'roas').toFixed(2))).toEqual(['7.50', '9.96', '6.35', '5.83']);
  });

  it('rata-rata harian GMV dan pengunjung, bulan berjalan vs baseline', () => {
    const b6 = slide(rakitBrandDeck(fixtureEvaluasiNovember()).payload, 'B6', 'shopee').data;
    expect(Math.round(v(b6, 'perHari', 'gmv', 'pembanding'))).toBe(8_884_922);
    expect(Math.round(v(b6, 'perHari', 'gmv', 'berjalan'))).toBe(9_241_839);
    expect((v(b6, 'perHari', 'gmv', 'perubahan') * 100).toFixed(1)).toBe('4.0');
    expect(Math.round(v(b6, 'perHari', 'pengunjung', 'pembanding'))).toBe(5_234);
    expect(Math.round(v(b6, 'perHari', 'pengunjung', 'berjalan'))).toBe(6_021);
    expect((v(b6, 'perHari', 'pengunjung', 'perubahan') * 100).toFixed(1)).toBe('15.0');
  });

  it('CVR toko = nilai Laporan PDT `kpi.cvr` (pembeli ÷ pengunjung, Oktober 0,71%); tanpa nilai = perlu_data', () => {
    const tabel = slide(rakit().payload, 'B1', 'shopee').data.tabel;
    const okt = n(tabel, '2026-10', 'cvrToko');
    expect(okt.nilai).toBe(0.00715); // persen5(1.160 ÷ 162.256), sama dengan Laporan PDT
    expect(okt.status).toBe('terisi');
    expect(okt.sumber[0].ref).toMatch(/#kpi\.cvr$/);
    for (const b of ['2026-08', '2026-09', '2026-11']) expect(n(tabel, b, 'cvrToko').status).toBe('perlu_data');
    expect(JSON.stringify(tabel)).not.toContain('0.0375'); // tingkat konversi pesanan panen tidak dipakai
  });

  it('pohon target: dasar, pengunjung/pesanan perlu per kanal, efisiensi tersirat dari biaya realisasi', () => {
    const b2 = slide(rakit().payload, 'B2', 'shopee').data;
    const pohon = b2.pohon as Record<string, unknown>[];
    expect(pohon.map((r) => Math.round(v(r, 'dasar')))).toEqual([304_980_683, 335_478_751, 369_026_626]);
    expect(pohon.map((r) => v(r, 'target'))).toEqual([396_622_911, 475_947_493, 571_136_992]);
    const peng = pohon.map((r) => v(r, 'kanal', 'shopee', 'pengunjungPerlu'));
    [233_649, 280_379, 336_455].forEach((e, i) => expect(Math.abs(peng[i] - e)).toBeLessThanOrEqual(2));
    expect(pohon.map((r) => v(r, 'kanal', 'shopee', 'pesananPerlu'))).toEqual([1_914, 2_297, 2_756]);
    expect(pohon.map((r) => v(r, 'efisiensiTersirat').toFixed(2))).toEqual(['8.13', '9.75', '11.70']);
    expect(v(b2, 'porsiIklan').toFixed(5)).toBe('0.94653');
    expect(Math.round(v(b2, 'biayaDitahan'))).toBe(46_188_511);
    expect(n(b2, 'biayaDitahan').vis).toBe('klien'); // realisasi, lepas dari F-1
    expect(pohon.every((r) => n(r, 'efisiensiTersirat').vis === 'strategi:D-2')).toBe(true);
    expect((v(b2, 'kandidatPenyebab', 'biayaBilaEfisiensiTetap') / 1e6).toFixed(1)).toBe('64.4');
  });

  it('TikTok: target per kanal dari Strategi, pendorong dihitung dari rasio kanal sendiri', () => {
    const b2 = slide(rakit().payload, 'B2', 'tiktok').data;
    const r0 = (b2.pohon as Record<string, unknown>[])[0];
    expect(v(r0, 'kanal', 'tiktok_shop', 'target') + v(r0, 'kanal', 'tokopedia', 'target')).toBe(v(r0, 'target'));
    const k = n(r0, 'kanal', 'tiktok_shop', 'pengunjungPerlu').komponen!;
    expect([k.gmvBaseline, k.pendorongBaseline]).toEqual([4_957_019, 30_000]); // GMV TikTok Shop ÷ pengunjung TikTok Shop
    expect(n(r0, 'kanal', 'tokopedia', 'pengunjungPerlu').status).toBe('perlu_data');
    expect(n(b2, 'keterangan', 'pembagianTarget').nilai).toBe(PEMBAGIAN_STRATEGI);
  });

  it('TikTok tanpa target per kanal: gabungan dibagi menurut porsi GMV bulan dasar (turunan)', () => {
    const f = fixtureKlienWellness();
    f.strategi.target = f.strategi.target.filter((t) => t.channel !== 'Tokopedia'); // hanya satu kanal bertarget
    const b2 = slide(rakitBrandDeck(f).payload, 'B2', 'tiktok').data;
    const r0 = (b2.pohon as Record<string, unknown>[])[0];
    const ts = n(r0, 'kanal', 'tiktok_shop', 'target');
    expect(ts.status).toBe('turunan');
    expect(hitungUlang(ts.komponen!)).toBeCloseTo(ts.nilai as number, 6);
    expect(v(r0, 'kanal', 'tiktok_shop', 'target') + v(r0, 'kanal', 'tokopedia', 'target')).toBeCloseTo(v(r0, 'target'), 4);
    expect(n(b2, 'keterangan', 'pembagianTarget').nilai).toBe(PEMBAGIAN_PORSI);
  });

  it('B6 (evaluasi, bulan berjalan di dalam siklus): proyeksi, persen target, status, laju', () => {
    const b6 = slide(rakitBrandDeck(fixtureEvaluasiNovember()).payload, 'B6', 'shopee').data;
    expect(Math.round(v(b6, 'kartu', 'proyeksi'))).toBe(277_255_166);
    expect((v(b6, 'kartu', 'persenTarget') * 100).toFixed(1)).toBe('83.9');
    expect(n(b6, 'kartu', 'status').nilai).toBe('berisiko');
    expect(Math.round(v(b6, 'laju', 'perHari'))).toBe(18_119_160);
    expect(v(b6, 'laju', 'kelipatan').toFixed(2)).toBe('1.96');
  });

  it('A3 dan A5: kontribusi, grup, porsi biaya, peran usulan, pembeli lama', () => {
    const { payload } = rakit();
    const a3 = slide(payload, 'A3').data;
    const sku = a3.sku as Record<string, unknown>[];
    expect(n(sku[0], 'nama').nilai).toBe('Produk A Patch Tidur');
    expect((v(sku[0], 'kontribusi') * 100).toFixed(1)).toBe('37.0');
    expect((v(a3, 'temuan', 'porsiGmvPahlawan') * 100).toFixed(1)).toBe('43.2');
    expect((v(a3, 'temuan', 'porsiBiayaIklanPahlawan') * 100).toFixed(1)).toBe('45.4');
    expect(sku.map((s) => n(s, 'peran').nilai)).toEqual(['Pahlawan', 'Pendukung', 'Pendukung', 'Pendukung', 'Pendukung', 'Pendukung']);
    expect(sku.every((s) => n(s, 'peran').status === 'usulan')).toBe(true);
    expect(sku).toHaveLength(6); // OA-5
    const a5 = slide(payload, 'A5').data;
    expect((v(a5, 'porsiPembeliLama', '2026-10') * 100).toFixed(1)).toBe('50.9');
  });
});

describe('QC (§2.9, §7.2)', () => {
  it('QC-1 gagal: target pengunjung Strategi 162.256 ×3 (Shopee) + Tokopedia (kanal ber-GMV terbesar) tanpa pendorong ×3', () => {
    const q = qcOf(rakit().payload.qc, 'QC-1');
    expect(q).toHaveLength(6);
    expect(q.every((x) => x.hasil === 'gagal')).toBe(true);
    expect(q.filter((x) => x.field[0].startsWith('B2.shopee'))).toHaveLength(3);
    const toko = q.filter((x) => x.field[0].startsWith('B2.tiktok'));
    expect(toko.map((x) => x.field[0])).toEqual([0, 1, 2].map((i) => `B2.tiktok.pohon[${i}].kanal.tokopedia`));
    expect(toko[0].pesan).toContain('Analitik Toko Tokopedia');
  });

  it('QC-1 lolos bila target pengunjung tidak diisi dan Tokopedia punya pengunjung/pesanan', () => {
    const f = denganTokopediaLengkap(fixtureKlienWellness());
    f.strategi.target = f.strategi.target.filter((t) => t.metrik !== 'pengunjung');
    expect(qcOf(rakitBrandDeck(f).payload.qc, 'QC-1')).toEqual([]);
  });

  it('QC-1 peringatan (bukan gagal) bila kanal tanpa pendorong bukan kanal ber-GMV terbesar', () => {
    const f = fixtureKlienWellness();
    f.strategi.target = f.strategi.target.filter((t) => t.metrik !== 'pengunjung');
    for (const b of f.pdt.tiktok!.bulan) if (b.gmvTokopedia !== null) b.gmvTokopedia = 1_000_000; // uji
    const q = qcOf(rakitBrandDeck(f).payload.qc, 'QC-1');
    expect(q.map((x) => x.hasil)).toEqual(['peringatan', 'peringatan', 'peringatan']);
  });

  it('QC-1 gagal bila jumlah target kanal ≠ target gabungan', () => {
    const { payload, narasi } = rakitBrandDeck(denganTokopediaLengkap(fixtureKlienWellness()));
    const p: BrandDeckPayload = JSON.parse(JSON.stringify(payload));
    n((slide(p, 'B2', 'tiktok').data.pohon as Record<string, unknown>[])[1], 'kanal', 'tokopedia', 'target').nilai = 1;
    const q = qcOf(jalankanUlangQc(p, narasi, 0.01), 'QC-1').filter((x) => x.field[0] === 'B2.tiktok.pohon[1].target');
    expect(q.map((x) => [x.hasil, x.pesan.startsWith('jumlah target kanal')])).toEqual([['gagal', true]]);
  });

  it('QC-7 peringatan hanya untuk Produk E', () => {
    const q = qcOf(rakit().payload.qc, 'QC-7');
    expect(q.map((x) => [x.hasil, x.pesan])).toEqual([['peringatan', 'konfirmasi stok Produk E Patch Perut']]);
  });

  it('QC-3 empat peringatan TikTok (pembanding GMV TikTok Shop)', () => {
    const q = qcOf(rakit().payload.qc, 'QC-3').filter((x) => x.field[0].startsWith('B2.tiktok'));
    expect(q).toHaveLength(4);
    expect(q.every((x) => x.hasil === 'peringatan')).toBe(true);
  });

  it('QC-2/QC-3 tanggal potong seragam: iklan s.d. 25, toko s.d. 24 → iklan bulan berjalan tidak dipakai, tidak diperkirakan', () => {
    const f = fixtureKlienWellness();
    f.pdt.shopee!.tanggalPotong = { ...f.pdt.shopee!.tanggalPotong!, iklan: '2026-11-25' };
    const { payload } = rakitBrandDeck(f);
    expect(payload.meta.strukturVarian).toContain('iklan_berjalan_tidak_dipakai:shopee');
    const q2 = qcOf(payload.qc, 'QC-2');
    expect(q2.map((x) => [x.hasil, x.field[0]])).toEqual([['peringatan', 'meta.tanggalPotong.shopee.iklan']]);
    // tidak ada pembanding iklan > GMV pada tanggal berbeda
    expect(qcOf(payload.qc, 'QC-3').filter((x) => x.field[0].includes('2026-11') && x.field[0].startsWith('B2.shopee'))).toEqual([]);
    const roas = n(slide(payload, 'B2', 'shopee').data, 'iklan', '2026-11', 'roas');
    expect(roas.status).toBe('perlu_data');
  });

  it('QC-2 gagal bila data toko bulan berjalan lebih panjang dari sumber lain (loader belum memotong)', () => {
    const f = fixtureKlienWellness();
    f.pdt.shopee!.tanggalPotong = { ...f.pdt.shopee!.tanggalPotong!, toko: '2026-11-25' };
    const q2 = qcOf(rakitBrandDeck(f).payload.qc, 'QC-2');
    expect(q2.map((x) => x.hasil)).toContain('gagal');
  });

  it('QC-3 pesan menyebut selisih definisi bila peringatan tetap muncul pada tanggal potong yang sama', () => {
    const q = qcOf(rakit().payload.qc, 'QC-3');
    expect(q.length).toBeGreaterThan(0);
    expect(q.every((x) => x.pesan.includes('selisih definisi'))).toBe(true);
  });

  it('QC-14 gagal untuk Strategi Draft; lolos untuk Aktif', () => {
    expect(qcOf(rakit().payload.qc, 'QC-14').map((x) => x.hasil)).toEqual(['gagal']);
    const f = fixtureKlienWellness();
    f.strategi.status = 'Aktif';
    expect(qcOf(rakitBrandDeck(f).payload.qc, 'QC-14')).toEqual([]);
  });

  it('QC-2, QC-4, QC-6, QC-9, QC-11 lolos untuk rakitan mesin', () => {
    const { payload } = rakit();
    for (const id of ['QC-2', 'QC-4', 'QC-6', 'QC-9', 'QC-11']) expect(qcOf(payload.qc, id)).toEqual([]);
  });

  it('deck dengan data lengkap dan Strategi Aktif bisa mencapai nol butir gagal', () => {
    const f = fixtureKlienWellness();
    f.strategi.status = 'Aktif';
    f.strategi.target = f.strategi.target.filter((t) => t.metrik !== 'pengunjung');
    denganTokopediaLengkap(f);
    denganIsianLengkap(f);
    for (const b of f.pdt.shopee!.bulan) {
      b.pembeli = b.pembeli ?? Math.round((b.pesanan ?? 0) * 0.9); // uji
      b.pembeliBaru = b.pembeliBaru ?? Math.round((b.pembeli ?? 0) * 0.5);
      b.cvr = b.cvr ?? (b.pengunjung ? Math.round((b.pembeli / b.pengunjung) * 100_000) / 100_000 : null); // seperti Laporan PDT
      b.creatorGmv = b.creatorGmv ?? Array.from({ length: 300 }, () => 200_000);
    }
    const { payload } = rakitBrandDeck(f);
    expect(payload.qc.filter((q) => q.hasil === 'gagal')).toEqual([]);
  });

  it('panel QC selalu memuat 17 butir', () => {
    const ids = new Set(rakit().payload.qc.map((q) => q.id));
    expect(ids.size).toBe(17);
  });

  it('QC-17 gagal: isian AM yang tampil ke klien belum diisi; isian opsional dan internal tidak dihitung', () => {
    const kosong = rakitBrandDeck(fixtureKlienWellness()).payload;
    const gagal = qcOf(kosong.qc, 'QC-17');
    expect(gagal.length).toBeGreaterThan(0);
    expect(gagal.every((q) => q.hasil === 'gagal')).toBe(true);
    const pesan = gagal.map((q) => q.pesan).join(' | ');
    expect(pesan).toContain('kutipan ulasan');
    expect(pesan).toContain('panduan klaim brand');
    // listing grup / klaim tidak boleh opsional; wawasan_* opsional (hanya ada bila diisi).
    expect(gagal.flatMap((q) => q.field).some((x) => /listingGrup|klaimTidakBoleh|wawasan/i.test(x))).toBe(false);

    const lengkap = rakitBrandDeck(denganIsianLengkap(fixtureKlienWellness())).payload;
    expect(qcOf(lengkap.qc, 'QC-17')).toEqual([]);
  });

  it('QC-17 ikut dijalankan ulang saat mengajukan (dari payload beku)', () => {
    const { payload, narasi } = rakitBrandDeck(fixtureKlienWellness());
    expect(qcOf(jalankanUlangQc(payload, narasi, 0.01), 'QC-17').length).toBeGreaterThan(0);
  });

  it('QC-15 gagal bila Strategi tanpa target GMV: target usulan = baseline × 1,2^n', () => {
    const f = fixtureKlienWellness();
    f.strategi.target = f.strategi.target.filter((t) => !(t.channel === 'Shopee' && t.metrik === 'gmv'));
    const { payload } = rakitBrandDeck(f);
    const pohon = slide(payload, 'B2', 'shopee').data.pohon as Record<string, unknown>[];
    expect(n(pohon[0], 'target').status).toBe('usulan');
    expect(Math.round(v(pohon[0], 'target'))).toBe(Math.round(275_432_577 * 1.2));
    expect(qcOf(payload.qc, 'QC-15')).toHaveLength(3);
  });

  it('QC-16 gagal: kiriman penuh tanpa channel berdata dan tanpa asumsi', () => {
    const f = fixtureKlienWellness();
    for (const c of f.strategi.channel) c.status = 'Belum Aktif';
    f.strategi.assumption = [];
    const { payload } = rakitBrandDeck(f);
    expect(payload.meta.mode).toBe('brand_baru');
    expect(qcOf(payload.qc, 'QC-16').map((x) => x.hasil)).toEqual(['gagal']);
  });

  it('QC-12 peringatan untuk tesis > 12 kata; QC-13 untuk aktivitas Plan > 40 karakter', () => {
    const f = fixtureKlienWellness();
    f.strategi.growthThesis = 'Satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas dua belas tiga belas';
    f.plan[0] = {
      periode: 1, id: 'PLN-202612-0001', status: 'Aktif', mulai: '2026-12-01', selesai: '2026-12-31',
      baris: [{ id: 9, channel: 'Shopee', aksi: 'Aksi yang sangat panjang sekali melebihi empat puluh karakter', prioritas: 'Wajib', visibilitas: 'Bagikan ke Klien', divisiPic: 'Ads', mingguSasaran: [1] }],
      targetGmv: { shopee: 400_000_000 },
    };
    const { payload } = rakitBrandDeck(f);
    expect(qcOf(payload.qc, 'QC-12').map((x) => x.hasil)).toEqual(['peringatan']);
    expect(qcOf(payload.qc, 'QC-13').length).toBeGreaterThan(0);
    // Selisih target Plan vs Strategi tercatat, internal keras.
    const sel = slide(payload, 'B2', 'shopee').data.selisihPlan as Record<string, unknown>[];
    expect(n(sel[0], 'selisih').vis).toBe('internal');
    expect(v(sel[0], 'selisih')).toBe(400_000_000 - 396_622_911);
  });

  it('QC-10 peringatan bila data lebih tua dari 7 hari atau batch belum verified', () => {
    const f = fixtureKlienWellness();
    f.dirakitPada = '2026-12-05T09:00:00+07:00';
    f.pdt.tiktok!.batchTerbaruVerified = false;
    const q = qcOf(rakitBrandDeck(f).payload.qc, 'QC-10');
    expect(q.length).toBe(3);
    expect(q.every((x) => x.hasil === 'peringatan')).toBe(true);
  });

  it('QC dijalankan ulang atas payload beku yang dirusak: QC-2, QC-4, QC-9, QC-11', () => {
    const { payload, narasi } = rakit();
    const p: BrandDeckPayload = JSON.parse(JSON.stringify(payload));
    const b1 = slide(p, 'B1', 'shopee');
    const ph = n(b1.data, 'kartu', 'perubahanGmvHarian');
    delete ph.komponen?.hariBaru; // perbandingan parsial tanpa rata-rata harian
    // persentase platform yang tidak ditampilkan Laporan PDT (tingkat konversi pesanan panen)
    Object.assign(n(b1.data, 'tabel', '2026-10', 'cvrToko'), { nilai: 0.0375, sumber: [{ jenis: 'pdt_fakta', ref: 'pdt_fact_shop_daily.cr' }] });
    n(slide(p, 'C1').data, 'kuotaMea', 'shopee', 'konten').nilai = 25; // C1 ≠ B4
    const qc = jalankanUlangQc(p, { ...narasi, 'A2.ringkasan': 'GMV naik 12,3% dan biaya Rp45,0 jt.' }, 0.01);
    expect(qcOf(qc, 'QC-2').map((x) => x.hasil)).toEqual(['gagal']);
    expect(qcOf(qc, 'QC-9').map((x) => x.hasil)).toEqual(['gagal']);
    expect(qcOf(qc, 'QC-4').map((x) => x.hasil)).toEqual(['gagal']);
    expect(qcOf(qc, 'QC-11')[0].pesan).toContain('12,3%');
    expect(jumlahGagal(qc)).toBeGreaterThan(jumlahGagal(payload.qc));
  });

  it('QC-11 menolak angka nilai internal (anggaran F-1 tidak dibagikan, margin)', () => {
    const { payload } = rakit();
    const salah = periksaAngkaNarasi(payload, { 'C1.catatan': 'Anggaran iklan Rp45,0 jt dengan margin 55,0%.' });
    expect(salah['C1.catatan']).toEqual(['Rp45,0 jt', '55,0%']);
  });
});

describe('invariant payload (§3.2, §6.8.4)', () => {
  it('perlu_data ⇔ nilai null ⇔ perluData terisi, untuk setiap Nilai', () => {
    const { payload } = rakit();
    let total = 0;
    for (const s of payload.slides) {
      jelajahNilai(s.data, (x, path) => {
        total += 1;
        const a = x.status === 'perlu_data';
        const b = x.nilai === null;
        const c = x.perluData !== undefined;
        expect([a, b, c], `${s.kode}.${s.channel}.${path}`).toEqual([a, a, a]);
      });
    }
    expect(total).toBeGreaterThan(300);
  });

  it('setiap tanda = satu Nilai usulan/perlu_data', () => {
    const { payload } = rakit();
    for (const s of payload.slides) {
      let k = 0;
      jelajahNilai(s.data, (x) => {
        if (x.status === 'usulan' || x.status === 'perlu_data') k += 1;
      });
      expect(s.tanda).toHaveLength(k);
    }
  });

  it('nilai turunan dapat dihitung ulang dari komponen', () => {
    const { payload } = rakit();
    let dicek = 0;
    for (const s of payload.slides) {
      jelajahNilai(s.data, (x) => {
        if (x.status !== 'turunan' || typeof x.nilai !== 'number' || !x.komponen) return;
        const r = hitungUlang(x.komponen);
        if (r === undefined) return;
        dicek += 1;
        expect(r).not.toBeNull();
        expect(Math.abs((r as number) - x.nilai)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(x.nilai)));
      });
    }
    expect(dicek).toBeGreaterThan(100);
  });

  it('deterministik: rakit ulang identik kecuali dirakitPada', () => {
    const a = rakit();
    const f = fixtureKlienWellness();
    f.dirakitPada = '2026-11-26T15:30:00+07:00';
    const b = rakitBrandDeck(f);
    expect({ ...b.payload, meta: { ...b.payload.meta, dirakitPada: 'x' } }).toEqual({ ...a.payload, meta: { ...a.payload.meta, dirakitPada: 'x' } });
    expect(b.narasi).toEqual(a.narasi);
  });

  it('hard-internal dan margin Interview tidak punya jalur masuk: floor hanya muncul ber-vis internal', () => {
    const { payload } = rakit();
    const json = JSON.stringify(payload);
    for (const kunci of ['riwayatAgensi', 'sanggahan', 'kondisiStop', 'toleransiOver', 'catatanReviewer', 'nilaiFloor']) {
      expect(json).not.toContain(kunci);
    }
  });

  it('nilai yang wajib internal (K2, K3) ber-vis internal', () => {
    const { payload } = rakit();
    const a3 = slide(payload, 'A3').data.sku as Record<string, unknown>[];
    expect(n(a3[0], 'margin').vis).toBe('internal');
    expect(n(a3[0], 'margin').nilai).toBe(0.55);
    expect(n(a3[0], 'roasImpas').vis).toBe('internal');
    expect(n(slide(payload, 'B3', 'shopee').data, 'definisiBerhasil', 'd30').vis).toBe('internal');
    // Hanya rencana anggaran yang ikut F-1 (keputusan 2026-11-26 m22-efisiensi-tersirat-lepas-f1).
    expect(n(slide(payload, 'C1').data, 'anggaranIklan', 'shopee', 'biayaDitahan').vis).toBe('strategi:F-1');
  });
});

describe('narasi revisi 0 (§2.8, §4)', () => {
  it('memiliki semua slot slide dan lolos QC-11 serta bebas istilah internal', () => {
    const { payload, narasi } = rakit();
    const slot = payload.slides.flatMap((s) => s.narasiSlot);
    expect(Object.keys(narasi).sort()).toEqual([...slot].sort());
    expect(periksaAngkaNarasi(payload, narasi)).toEqual({});
    for (const [k, t] of Object.entries(narasi)) expect(cariIstilahInternal(t), k).toEqual([]);
  });

  it('A1 memilih tiga temuan: ketergantungan, video TikTok, ROAS', () => {
    const { payload, narasi } = rakit();
    const temuan = slide(payload, 'A1').data.temuan as Record<string, unknown>[];
    expect(temuan.map((t) => n(t, 'judul').nilai)).toEqual([
      'Penjualan bertumpu pada satu channel',
      'Penjualan dari video tumbuh paling cepat',
      'Efisiensi iklan menurun',
    ]);
    expect(narasi['A1.temuan1.kalimat']).toMatch(/^Shopee menyumbang 9\d,\d% GMV bulan dasar/);
  });

  it('T.bukti memakai biaya iklan realisasi tanpa F-1; D-2 tidak dibagikan → hanya kalimat arah', () => {
    const kalimat = 'Bila GMV mencapai target dengan biaya iklan sekitar Rp46,2 jt per bulan, ROAS bergerak dari 5,83 ke 8,13, 9,75, dan 11,70.';
    expect(rakit().narasi['T.bukti']).toBe(kalimat);
    const f = fixtureKlienWellness();
    f.strategi.visibilitas = { 'F-1': 'Bagikan ke Klien' };
    expect(rakitBrandDeck(f).narasi['T.bukti']).toBe(kalimat); // F-1 tidak mengubah kalimat
    const g = fixtureKlienWellness();
    g.strategi.visibilitas = { 'D-2': 'Internal Saja' };
    const r = rakitBrandDeck(g).narasi;
    expect(r['T.bukti']).toBe('');
    expect(r['T.arah']).not.toBe('');
  });

  it('B6 catatan laju memakai angka B6', () => {
    const { narasi } = rakitBrandDeck(fixtureEvaluasiNovember());
    expect(narasi['B6.shopee.catatanLaju']).toBe('Proyeksi bulan ini Rp277,3 jt atau 83,9% dari target; laju yang dibutuhkan Rp18,1 jt per hari, 1,96× laju sekarang.');
  });
});

it('channel kosong ditolak dengan pesan baku', () => {
  const f = fixtureKlienWellness();
  f.channel = [];
  expect(() => rakitBrandDeck(f)).toThrow('[klien belum punya platform aktif]');
});
