/**
 * M23 Master Deck AM — mesin murni (PRD M23 §3–§5).
 *
 * Yang dijaga: (1) struktur deck acuan — 22 slide dan slide per mode persis
 * sampul deck tim; (2) SEMUA teks bisa disunting lewat operasi ber-path, dan
 * tidak ada jalan menulis di luar daun yang ada; (3) pengisi data tidak pernah
 * membiarkan angka ilustrasi templat menyamar sebagai data klien — yang tidak
 * punya sumber tampil `[perlu data]`; (4) penyaji mandiri, aman dari HTML
 * titipan, dan tampilan baca tidak membawa perangkat sunting.
 */
import { describe, expect, it } from 'vitest';
import {
  AMBANG_MARGIN_BAWAAN,
  BATAS_BARIS,
  DAFTAR_SLIDE,
  GalatSunting,
  MSG_MD,
  TEKS_PERLU_DATA,
  ambil,
  angkaDariTeks,
  angkaRingkas,
  capaianTeks,
  daun,
  deltaTeks,
  dokSah,
  dokTemplat,
  isiDariSumber,
  jamWib,
  kaliTeks,
  nadaStatus,
  namaBerkasMasterDeck,
  persenTeks,
  renderMasterDeckHtml,
  renderSlideHtml,
  rentangTeks,
  ringkasStatus,
  rpRingkas,
  segarkanDok,
  slideTampil,
  slideTerkena,
  slotLiveTerbaik,
  statusCapaian,
  strategiRingkasDari,
  terapkanOp,
  tiapDaun,
  titikTrenDari,
  validasiOp,
  type MasterDeckDok,
} from './index';
import type { InputStrategi } from '../branddeck/types';
import { sumberContoh, sumberKosong } from './klien-contoh.fixture';

const nomor = (dok: Pick<MasterDeckDok, 'mode' | 'sembunyi'>) => slideTampil(dok).map((s) => s.nomor || 'sampul');

function teksTampak(html: string): string {
  return html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

describe('templat & daftar slide', () => {
  it('22 slide: sampul, 02–17, L1–L5 — urutan deck acuan', () => {
    expect(DAFTAR_SLIDE.map((s) => s.nomor)).toEqual(['', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', 'L1', 'L2', 'L3', 'L4', 'L5']);
  });

  it('slide per mode mengikuti sampul: Onboarding 2–17, Weekly 2·6·7·13·14·16·17, Monthly 2 dan 5–17', () => {
    expect(nomor({ mode: 'onboarding', sembunyi: [] })).toEqual(['sampul', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', 'L1', 'L2', 'L3', 'L5']);
    expect(nomor({ mode: 'weekly', sembunyi: [] })).toEqual(['sampul', '02', '06', '07', '13', '14', '16', '17', 'L4']);
    expect(nomor({ mode: 'monthly', sembunyi: [] })).toEqual(['sampul', '02', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', 'L1', 'L2', 'L3', 'L4', 'L5']);
  });

  it('penanda ~ dilepas menjadi status contoh; tidak ada daun yang masih berawalan ~', () => {
    const dok = dokTemplat('onboarding');
    let contoh = 0;
    tiapDaun(dok.isi, (_p, v, st) => {
      expect(v.startsWith('~')).toBe(false);
      if (st === 'c') contoh += 1;
    });
    expect(contoh).toBeGreaterThan(300);
    expect(daun(dok.isi, 's02.kpi.0.nilai')).toMatchObject({ nilai: 'Rp110,4 jt', status: 'c' });
    // Teks baku metodologi bukan "contoh": tidak ditagih untuk diganti.
    expect(daun(dok.isi, 's03.tahap.0.nama')).toMatchObject({ nilai: 'Seeding', status: undefined });
    expect(dokSah(dok)).toBe(true);
  });

  it('templat segar setiap panggilan — mutasi satu dokumen tidak bocor ke dokumen lain', () => {
    const a = dokTemplat('weekly');
    a.isi.s02.kpi[0].nilai = 'X';
    expect(dokTemplat('weekly').isi.s02.kpi[0].nilai).toBe('Rp110,4 jt');
  });
});

describe('format & baca angka', () => {
  it('format ringkas gaya deck', () => {
    expect(rpRingkas(110_400_000)).toBe('Rp110,4 jt');
    expect(rpRingkas(151_000)).toBe('Rp151 rb');
    expect(rpRingkas(1_250_000_000)).toBe('Rp1,25 M');
    expect(rpRingkas(950)).toBe('Rp950');
    expect(angkaRingkas(485_000)).toBe('485 rb');
    expect(angkaRingkas(16_800)).toBe('16,8 rb');
    expect(angkaRingkas(940)).toBe('940');
    expect(persenTeks(0.0436, 2)).toBe('4,36%');
    expect(kaliTeks(6.5)).toBe('6,50×');
    expect(deltaTeks(110.4, 111.5)).toBe('−1%');
    expect(deltaTeks(75, 37.4)).toBe('+101%');
    expect(rentangTeks('2026-11-01', '2026-11-30')).toBe('01 Nov – 30 Nov 2026');
  });

  it('pembagi nol/kosong tidak pernah menjadi galat atau angka', () => {
    expect(deltaTeks(10, 0)).toBeNull();
    expect(deltaTeks(null, 5)).toBeNull();
    expect(capaianTeks('[perlu data]', '≥7,8×')).toBeNull();
    expect(statusCapaian(null)).toBeNull();
  });

  it('angkaDariTeks membaca teks tampil (ribuan titik, desimal koma, satuan)', () => {
    expect(angkaDariTeks('Rp110,4 jt')).toBeCloseTo(110_400_000);
    expect(angkaDariTeks('≥Rp645 rb')).toBe(645_000);
    expect(angkaDariTeks('4,36%')).toBeCloseTo(4.36);
    expect(angkaDariTeks('6,50×')).toBeCloseTo(6.5);
    expect(angkaDariTeks('3.733')).toBe(3733);
    expect(angkaDariTeks('−1%')).toBe(-1);
    expect(angkaDariTeks('[perlu data]')).toBeNull();
    expect(angkaDariTeks('')).toBeNull();
  });

  it('capaian: KPI biaya (≤) dibalik; status ≥95 / 85–94 / <85', () => {
    expect(capaianTeks('6,50×', '≥7,8×')).toBeCloseTo(0.8333, 3);
    expect(capaianTeks('16,9%', '≤13,5%')).toBeCloseTo(0.7988, 3);
    expect(statusCapaian(0.95)).toBe('On track');
    expect(statusCapaian(0.9)).toBe('Perhatian');
    expect(statusCapaian(0.84)).toBe('Di bawah');
  });

  it('warna lencana dibaca dari kata', () => {
    expect(nadaStatus('On track')).toBe('baik');
    expect(nadaStatus('Perhatian')).toBe('awas');
    expect(nadaStatus('Di bawah target')).toBe('buruk');
    expect(nadaStatus('Di luar scope')).toBe('buruk');
    expect(nadaStatus('Konfirmasi')).toBe('netral');
    expect(nadaStatus('Perlu data')).toBe('netral');
  });
});

describe('sunting', () => {
  const dok = dokTemplat('onboarding');

  it('set: menulis daun, status menjadi isian AM, dokumen asal tidak berubah', () => {
    const baru = terapkanOp(dok, validasiOp({ op: 'set', path: 's02.kpi.0.nilai', nilai: '  Rp99 jt \n' }));
    expect(daun(baru.isi, 's02.kpi.0.nilai')).toMatchObject({ nilai: 'Rp99 jt', status: 'i' });
    expect(daun(dok.isi, 's02.kpi.0.nilai')).toMatchObject({ nilai: 'Rp110,4 jt', status: 'c' });
  });

  it('setiap daun templat bisa disunting — tidak ada teks isi yang terkunci', () => {
    const path: string[] = [];
    tiapDaun(dok.isi, (p) => path.push(p));
    expect(path.length).toBeGreaterThan(450);
    for (const p of path) {
      const d = terapkanOp(dok, { op: 'set', path: p, nilai: 'x' });
      expect(daun(d.isi, p)?.nilai).toBe('x');
    }
  });

  it('path di luar daun yang ada ditolak (termasuk _s dan prototipe)', () => {
    for (const path of ['s02.kpi.9.nilai', 's02.kpi.0._s', 's02.__proto__.x', 'x99.judul', 's02.kpi', 's02', '', 's02..kpi']) {
      expect(() => terapkanOp(dok, { op: 'set', path, nilai: 'x' })).toThrow(GalatSunting);
    }
  });

  it('validasiOp: bentuk salah, teks terlalu panjang, dan op tak dikenal ditolak dengan pesan BI', () => {
    expect(() => validasiOp({ op: 'hapus_semua' })).toThrow(MSG_MD.opTidakSah);
    expect(() => validasiOp({ op: 'set', path: 's02.target', nilai: 5 })).toThrow(MSG_MD.opTidakSah);
    expect(() => validasiOp({ op: 'set', path: 's02.target', nilai: 'a'.repeat(601) })).toThrow(MSG_MD.teksTerlaluPanjang);
    expect(() => validasiOp({ op: 'label', kunci: 'style', nilai: 'x' })).toThrow(MSG_MD.opTidakSah);
    expect(() => validasiOp({ op: 'konfirmasi', slide: 'zz' })).toThrow(MSG_MD.opTidakSah);
  });

  it('label: timpaan tersimpan, null mengembalikan bawaan', () => {
    const a = terapkanOp(dok, validasiOp({ op: 'label', kunci: 's02.hTantangan', nilai: 'Kendala utama' }));
    expect(a.label['s02.hTantangan']).toBe('Kendala utama');
    expect(renderSlideHtml(a, 's02')).toContain('Kendala utama');
    const b = terapkanOp(a, validasiOp({ op: 'label', kunci: 's02.hTantangan', nilai: null }));
    expect(b.label['s02.hTantangan']).toBeUndefined();
    expect(renderSlideHtml(b, 's02')).toContain('Tantangan saat ini');
  });

  it('tambah & hapus baris: baris baru kosong berstatus isian, atribut tata letak disalin', () => {
    const a = terapkanOp(dok, { op: 'tambah', path: 's16.kpi' });
    expect(a.isi.s16.kpi).toHaveLength(8);
    expect(a.isi.s16.kpi[7]).toMatchObject({ nama: '', aktual: '', _s: { nama: 'i' } });
    const b = terapkanOp(a, { op: 'hapus', path: 's16.kpi', index: 0 });
    expect(b.isi.s16.kpi).toHaveLength(7);
    expect(b.isi.s16.kpi[0].nama).toBe('Pesanan');
    // Palang roadmap: teks kosong, posisi & gaya ikut baris sebelumnya supaya langsung tampil.
    const c = terapkanOp(dok, { op: 'tambah', path: 's15.baris.0.palang' });
    expect(c.isi.s15.baris[0].palang[2]).toMatchObject({ teks: '', dari: '4', sampai: '12', gaya: 'pucat' });
    // Baris berlarik-anak (jadwal LIVE) membawa sel kosong sejumlah hari.
    const d = terapkanOp(dok, { op: 'tambah', path: 's13.jadwal' });
    expect(d.isi.s13.jadwal[3].sel).toHaveLength(7);
  });

  it('larik yang dikosongkan bisa diisi lagi dari bentuk templat; batas baris ditegakkan', () => {
    let d = dok;
    for (let i = 0; i < 3; i += 1) d = terapkanOp(d, { op: 'hapus', path: 's02.tantangan', index: 0 });
    expect(d.isi.s02.tantangan).toHaveLength(0);
    d = terapkanOp(d, { op: 'tambah', path: 's02.tantangan' });
    expect(d.isi.s02.tantangan).toEqual([{ t: '', _s: { t: 'i' } }]);
    let e = dok;
    for (let i = e.isi.s02.kpi.length; i < BATAS_BARIS; i += 1) e = terapkanOp(e, { op: 'tambah', path: 's02.kpi' });
    expect(() => terapkanOp(e, { op: 'tambah', path: 's02.kpi' })).toThrow(MSG_MD.barisMaks);
    expect(() => terapkanOp(dok, { op: 'hapus', path: 's02.kpi', index: 99 })).toThrow(MSG_MD.pathTidakAda);
  });

  it('konfirmasi: contoh → isian, per slide atau seluruh deck', () => {
    const r0 = ringkasStatus(dok).find((r) => r.kunci === 's02')!;
    expect(r0.c).toBeGreaterThan(20);
    const a = terapkanOp(dok, { op: 'konfirmasi', slide: 's02' });
    expect(ringkasStatus(a).find((r) => r.kunci === 's02')!.c).toBe(0);
    expect(ringkasStatus(a).find((r) => r.kunci === 's04')!.c).toBeGreaterThan(0);
    const b = terapkanOp(dok, { op: 'konfirmasi', slide: null });
    expect(ringkasStatus(b).reduce((n, r) => n + r.c, 0)).toBe(0);
  });

  it('sembunyi: slide keluar dari tampilan cetak, urutan terjaga, bisa ditampilkan lagi', () => {
    const a = terapkanOp(terapkanOp(dok, { op: 'sembunyi', slide: 's09', nilai: true }), { op: 'sembunyi', slide: 's04', nilai: true });
    expect(a.sembunyi).toEqual(['s04', 's09']);
    expect(nomor(a)).not.toContain('04');
    expect(nomor(terapkanOp(a, { op: 'sembunyi', slide: 's04', nilai: false }))).toContain('04');
  });

  it('slideTerkena menunjuk slide yang harus dirender ulang', () => {
    expect(slideTerkena({ op: 'set', path: 's06.gmv.1.nilai', nilai: '1' })).toBe('s06');
    expect(slideTerkena({ op: 'label', kunci: 'l2.thDimensi', nilai: 'x' })).toBe('l2');
    expect(slideTerkena({ op: 'sembunyi', slide: 's04', nilai: true })).toBeNull();
  });
});

describe('isi dari sumber (Laporan PDT + Strategi)', () => {
  const dok = isiDariSumber(dokTemplat('monthly'), sumberContoh('monthly'));
  const v = (p: string) => daun(dok.isi, p);

  it('sampul & KPI dibaca dari sistem, bukan dari templat', () => {
    expect(v('s01.klien')).toMatchObject({ nilai: 'Alpha Digital', status: 'd' });
    expect(v('s01.periode')?.nilai).toBe('01 Nov – 30 Nov 2026');
    expect(dok.isi.s02.kpi.map((k) => [k.label, k.nilai])).toEqual([
      ['GMV', 'Rp110,4 jt'], ['Pesanan', '731'], ['Konversi toko', '4,36%'], ['AOV', 'Rp151 rb'], ['ROI GMV Max', '6,50×'], ['Rasio biaya iklan', '16,8%'],
    ]);
    expect(dok.isi.s02.kpi[0]).toMatchObject({ ket: '−1% vs bulan lalu', status: 'Perhatian', _s: { nilai: 'd', ket: 'u', status: 'u' } });
    // KPI biaya: naik = memburuk.
    expect(dok.isi.s02.kpi[5].status).toBe('Di bawah target');
  });

  it('kalimat temuan hanya merangkai angka sumber dan berstatus usulan', () => {
    expect(dok.isi.s02.tantangan.map((t) => t.t)).toEqual([
      'Biaya iklan naik +24%, namun ROI GMV Max turun dari 7,79× ke 6,50×',
      'Produktivitas LIVE melemah: GMV per jam turun 43% dari puncaknya',
      'Baru 1,2% kreator afiliasi yang sudah menghasilkan penjualan',
    ]);
    expect(dok.isi.s02.tantangan[0]._s).toEqual({ t: 'u' });
    expect(v('s02.target')).toMatchObject({ nilai: 'Target bersama bulan depan: GMV Rp132,5 jt (+20%)', status: 'u' });
  });

  it('tren, donut kanal, dan funnel mengikuti Laporan PDT', () => {
    expect(dok.isi.s06.gmv.map((g) => `${g.label}:${g.nilai}:${g.delta}`)).toEqual(['Agu:75,0:', 'Sep:96,1:+28%', 'Okt:111,5:+16%', 'Nov:110,4:−1%']);
    expect(dok.isi.s06.roi.map((r) => r.nilai)).toEqual(['8,98×', '8,43×', '7,79×', '6,50×']);
    expect(dok.isi.s05.kanal.map((k) => `${k.persen} ${k.nama}`)).toEqual(['57,5% LIVE', '34,9% Video', '7,6% Kartu Produk']);
    expect(dok.isi.s07.funnel.map((f) => f.nilai)).toEqual([TEKS_PERLU_DATA, '16,8 rb', '2,1 rb', TEKS_PERLU_DATA, '731']);
    expect(dok.isi.s07.funnel[1].lolos).toBe('↓ 12,5% masuk keranjang');
  });

  it('slide 09: sumbu margin dari Interview & Riset Awal (margin per SKU unggulan di Strategi)', () => {
    // Ambang = margin kotor brand 40%: Cream 45% → Hero, Sabun 22% → Traffic Puller; SKU tanpa margin tidak dikarang.
    expect(v('s09.kuadran.1.sku')).toMatchObject({ nilai: 'Cream 5% (margin 45%)', status: 'd' });
    expect(v('s09.kuadran.3.sku')).toMatchObject({ nilai: 'Sabun Wajah (margin 22%)', status: 'd' });
    const s = sumberContoh('monthly');
    // Margin kotor brand kosong → ambang bawaan 30%.
    expect(AMBANG_MARGIN_BAWAAN).toBe(0.3);
    const tanpaAmbang = isiDariSumber(dokTemplat('monthly'), { ...s, strategi: { ...s.strategi!, marginKotor: null, skuMargin: [{ nama: 'W15', margin: 0.2 }, { nama: 'X', margin: 0.3 }] } });
    expect(daun(tanpaAmbang.isi, 's09.kuadran.1.sku')).toMatchObject({ nilai: 'X (margin 30%)', status: 'd' });
    expect(daun(tanpaAmbang.isi, 's09.kuadran.3.sku')).toMatchObject({ nilai: 'W15 (margin 20%)', status: 'd' });
    // AM belum mengisi margin satu pun → kedua kotak margin meminta PERKIRAAN, Hero tetap dari GMV PDT.
    const kosong = isiDariSumber(dokTemplat('monthly'), { ...s, strategi: { ...s.strategi!, skuMargin: [{ nama: 'W15', margin: null }] } });
    expect(daun(kosong.isi, 's09.kuadran.0.sku')).toMatchObject({ status: 'p' });
    expect(daun(kosong.isi, 's09.kuadran.3.sku')).toMatchObject({ nilai: '[tulis perkiraan: SKU laris, margin tipis]', status: 'p' });
    expect(daun(kosong.isi, 's09.kuadran.1.sku')?.status).toBe('u');
  });

  it('slide 16 & L4: konten winning = 5 video terlaris (toko + afiliasi), median tayangan video toko', () => {
    expect(v('s16.menang.0.nilai')).toMatchObject({
      nilai: '@bidan.rina Rp6,4 jt · @alphadigital.id Rp5,1 jt · @mama.kinan Rp3,9 jt · Video kreator Rp2,2 jt · @glow.dita Rp1,8 jt', status: 'd',
    });
    // L4 hanya muat satu video per catatan: yang terlaris, dengan judulnya (parser PDT versi 11).
    expect(v('l4.kanal.0.c.0.t')).toMatchObject({ nilai: '"Kok bisa dibilang mir…" @bidan.rina Rp6,4 jt', status: 'd' });
    // "Perlu dievaluasi": video akun toko bertayangan terbanyak tanpa penjualan — usulan mesin.
    expect(v('l4.kanal.0.c.1.t')).toMatchObject({ nilai: '"Unboxing paket glow s…" · 18,2 rb tayangan · Rp0', status: 'u' });
    const sumberLama = sumberContoh('monthly');
    // Batch yang belum diproses ulang (judul kosong): tetap tampil, tanpa judul.
    const lama = isiDariSumber(dokTemplat('monthly'), {
      ...sumberLama,
      tambahan: { ...sumberLama.tambahan!, videoTop: [{ handle: 'bidan.rina', gmv: 6_400_000, vv: 80_300, akunToko: false }], videoEvaluasi: [{ judul: null, vv: 9_400 }] },
    });
    expect(daun(lama.isi, 'l4.kanal.0.c.0.t')?.nilai).toBe('@bidan.rina Rp6,4 jt');
    expect(daun(lama.isi, 'l4.kanal.0.c.1.t')?.nilai).toBe('Video toko · 9,4 rb tayangan · Rp0');
    expect(v('l4.kanal.0.m.1.nilai')).toMatchObject({ nilai: '1.241', status: 'd' });
    const s = sumberContoh('monthly');
    const tanpa = isiDariSumber(dokTemplat('monthly'), { ...s, tambahan: null });
    for (const p of ['s16.menang.0.nilai', 'l4.kanal.0.c.0.t', 'l4.kanal.0.c.1.t', 'l4.kanal.0.m.1.nilai']) expect(daun(tanpa.isi, p), p).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
  });

  it('LIVE: slot terbaik (blok 3 jam, GMV/jam tertinggi) dan CTOR; tanpa slot jatuh ke jam mulai sesi terlaris dalam WIB', () => {
    expect(v('s16.menang.1.nilai')).toMatchObject({ nilai: '18.00–21.00 (Rp613 rb/jam · 14 sesi)', status: 'u' });
    expect(v('l4.kanal.1.c.0.t')).toMatchObject({ nilai: '18.00–21.00', status: 'u' });
    expect(v('l4.kanal.1.m.3.nilai')).toMatchObject({ nilai: '3,85%', status: 'd' });
    const s = sumberContoh('monthly');
    // `waktuPosting` Laporan PDT adalah instant UTC: 12.06Z = 19.06 WIB. Dulu jam UTC-nya yang tercetak.
    const lap = { ...s.laporan!, sesiLive: { top: [{ platformContentId: 'S1', creatorHandle: 'bidan.rina', akunToko: false, waktuPosting: '2026-11-14T12:06:00.000Z', durasiDetik: 7200, vv: 900, gmv: 4_200_000, gmvPerJam: 2_100_000, pengikutBaru: null, klikProduk: null }], totalSesi: 1, kontribusiTop: 1 } };
    const tanpaSlot = isiDariSumber(dokTemplat('monthly'), { ...s, laporan: lap, tambahan: { ...s.tambahan!, live: { ctor: null, slot: null } } });
    expect(daun(tanpaSlot.isi, 's16.menang.1.nilai')).toMatchObject({ nilai: 'Mulai 19.06 (sesi GMV tertinggi, Rp4,2 jt)', status: 'u' });
    expect(daun(tanpaSlot.isi, 'l4.kanal.1.c.0.t')).toMatchObject({ nilai: 'mulai 19.06', status: 'u' });
    expect(daun(tanpaSlot.isi, 'l4.kanal.1.m.3.nilai')).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
  });

  it('slotLiveTerbaik: blok jam mulai WIB, minimal 2 sesi dan 1 jam, pemenang GMV per jam', () => {
    const sesi = (mulaiWib: string, jam: number, gmv: number | null) => ({ mulai: new Date(`${mulaiWib}:00+07:00`).toISOString(), durasiDetik: jam * 3600, gmv });
    // 06–09: 2 sesi, 4 jam, Rp400 rb → Rp100 rb/jam. 18–21: 3 sesi, 6 jam, Rp900 rb → Rp150 rb/jam.
    // 21–24: 1 sesi Rp5 jt (sangat laris tapi sendirian → bukan slot). 00–03: dini hari tanggal 1 (UTC masih bulan lalu).
    const data = [
      sesi('2026-08-03T06:10', 2, 150_000), sesi('2026-08-04T08:59', 2, 250_000),
      sesi('2026-08-03T18:00', 2, 300_000), sesi('2026-08-05T19:30', 2, 300_000), sesi('2026-08-06T20:59', 2, 300_000),
      sesi('2026-08-07T21:00', 1, 5_000_000),
      sesi('2026-08-01T00:30', 1, 10_000), sesi('2026-08-02T02:00', 1, 20_000),
    ];
    expect(slotLiveTerbaik(data)).toEqual({ mulaiJam: 18, gmvPerJam: 150_000, sesi: 3 });
    expect(jamWib('2026-07-31T17:30:00.000Z')).toEqual({ jam: 0, menit: 30 });
    // Sesi tanpa durasi (Shopee) / tanpa GMV tidak dihitung; tak ada blok memenuhi syarat → null.
    expect(slotLiveTerbaik([{ mulai: '2026-08-03T11:00:00.000Z', durasiDetik: null, gmv: 9 }, sesi('2026-08-03T18:00', 2, 300_000)])).toBeNull();
    expect(slotLiveTerbaik([sesi('2026-08-03T18:00', 2, 0), sesi('2026-08-04T18:00', 2, 0)])).toBeNull();
    expect(slotLiveTerbaik([])).toBeNull();
  });

  it('L4 Konten Shopee: tanpa rincian per video, GMV & CTR diambil dari ringkasan Video Shopee', () => {
    const s = sumberContoh('monthly');
    const videoShopee = { aktif: true, gmvDibuat: 9_000_000, gmvSiapDikirim: 8_400_000, klikProduk: 1_200, ditonton: 48_000 };
    const d = isiDariSumber(dokTemplat('monthly'), { ...s, platform: 'shopee', laporan: { ...s.laporan!, video: null, videoShopee } as never, tambahan: null });
    expect(daun(d.isi, 'l4.kanal.0.m.0.nilai')).toMatchObject({ nilai: 'Rp8,4 jt', status: 'd' });
    expect(daun(d.isi, 'l4.kanal.0.m.2.nilai')).toMatchObject({ nilai: '2,50%', status: 'u' });
    // Median tayangan & jumlah konten tidak ada di ekspor Shopee → tetap perlu data.
    for (const p of ['l4.kanal.0.m.1.nilai', 'l4.kanal.0.m.3.nilai']) expect(daun(d.isi, p), p).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
  });

  it('slide 05 & L4: pengembalian dana, afiliator baru, biaya per pesanan', () => {
    expect(v('s05.indikator.3.kini')).toMatchObject({ nilai: 'Rp3,3 jt (+50%)', status: 'd' });
    expect(v('s05.indikator.3.status')).toMatchObject({ nilai: 'Perhatian', status: 'u' });
    expect(v('l4.kanal.2.m.3.nilai')).toMatchObject({ nilai: '37', status: 'u' });
    const s = sumberContoh('monthly');
    // Tanpa periode pembanding: angkanya tetap tampil, statusnya tidak ditebak.
    const d = isiDariSumber(dokTemplat('monthly'), { ...s, tambahan: { ...s.tambahan!, refund: { kini: 900_000, lalu: null }, afiliatorBaru: null } });
    expect(daun(d.isi, 's05.indikator.3.kini')).toMatchObject({ nilai: 'Rp900 rb', status: 'd' });
    expect(daun(d.isi, 's05.indikator.3.status')).toMatchObject({ nilai: 'Perlu data' });
    expect(daun(d.isi, 'l4.kanal.2.m.3.nilai')).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
  });

  it('slide 07: Checkout = Pesanan Dibuat (Shopee); persen turun dihitung hanya bila dua sisinya ada', () => {
    const s = sumberContoh('monthly');
    const d = isiDariSumber(dokTemplat('monthly'), { ...s, tambahan: { videoTop: [], medianVvToko: null, checkout: 900 } });
    expect(d.isi.s07.funnel.map((f) => f.nilai)).toEqual([TEKS_PERLU_DATA, '16,8 rb', '2,1 rb', '900', '731']);
    expect(daun(d.isi, 's07.funnel.3.nilai')?.status).toBe('d');
    expect(d.isi.s07.funnel[2].lolos).toMatch(/^↓ \d+,\d% checkout$/);
    expect(d.isi.s07.funnel[3].lolos).toBe('↓ 81,2% jadi pesanan');
    // Tanpa checkout: dua persen di sekitarnya tetap [perlu data], bukan 0%.
    expect(dok.isi.s07.funnel[2].lolos).toBe(`↓ ${TEKS_PERLU_DATA}`);
    expect(dok.isi.s07.funnel[3].lolos).toBe(`↓ ${TEKS_PERLU_DATA}`);
  });

  it('slide 07 Shopee: impresi & keranjang dari ekspor produk (parser PDT versi 11) — funnel lengkap lima langkah', () => {
    const s = sumberContoh('monthly');
    // Angka Fim Motor Agu 2026 (Σ lintas produk): 3.672.075 unik dilihat → 245.116 unik diklik; 51.989 orang ke keranjang.
    const d = isiDariSumber(dokTemplat('monthly'), {
      ...s, tambahan: { ...s.tambahan!, checkout: 900, funnelProduk: { impresi: 3_672_075, klik: 245_116, atc: 5_040 } },
    });
    expect(d.isi.s07.funnel.map((f) => f.nilai)).toEqual(['3,7 jt', '16,8 rb', '5,0 rb', '900', '731']);
    expect(d.isi.s07.funnel.map((f) => f.lolos)).toEqual(['↓ 6,7% klik produk', '↓ 30,0% masuk keranjang', '↓ 17,9% checkout', '↓ 81,2% jadi pesanan', '']);
    for (const i of [0, 1, 2, 3, 4]) expect(daun(d.isi, `s07.funnel.${i}.nilai`)?.status, String(i)).toBe('d');
    // Keranjang Shopee menggantikan angka Ads Manager (TikTok) hanya bila memang ada.
    const sebagian = isiDariSumber(dokTemplat('monthly'), { ...s, tambahan: { ...s.tambahan!, funnelProduk: { impresi: 1000, klik: null, atc: null } } });
    expect(sebagian.isi.s07.funnel[0]).toMatchObject({ nilai: '1,0 rb', lolos: `↓ ${TEKS_PERLU_DATA}` });
    expect(sebagian.isi.s07.funnel[2].nilai).toBe('2,1 rb');
  });

  it('scorecard: baseline = periode lalu, target = +20%, capaian & status dihitung', () => {
    expect(dok.isi.s16.kpi[0]).toMatchObject({ nama: 'GMV', baseline: 'Rp111,5 jt', target: '≥Rp133,8 jt', aktual: 'Rp110,4 jt', capaian: '83%', status: 'Di bawah' });
    expect(dok.isi.s16.kpi[5]).toMatchObject({ nama: 'Kreator menjual', baseline: '46', target: '56', aktual: '50', capaian: '89%', status: 'Perhatian' });
  });

  it('bidang tanpa sumber menjadi [perlu data] — angka ilustrasi templat tidak ikut', () => {
    for (const p of ['s05.indikator.2.kini', 's05.indikator.5.kini', 's07.funnel.0.nilai', 's07.funnel.3.nilai', 'l4.kanal.4.m.3.nilai']) {
      expect(v(p), p).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
    }
    // Margin Puller tidak punya sumber (daftar Strategi hanya memuat SKU terlaris) → ajakan menulis perkiraan.
    expect(v('s09.kuadran.0.sku')).toMatchObject({ nilai: '[tulis perkiraan: SKU margin tinggi, penjualan masih rendah]', status: 'p' });
    // Semua angka KPI deck acuan yang BUKAN milik fixture harus hilang dari bidang data.
    const html = teksTampak(renderSlideHtml(dok, 's05'));
    expect(html).not.toContain('3.733');
    expect(html).not.toContain('Rp2,8 jt');
  });

  it('Strategi mengisi profil, kompetitor, risiko, dan batasan klaim', () => {
    expect(v('s03.profil.0.nilai')).toMatchObject({ nilai: 'Skincare', status: 'd' });
    expect(v('s03.profil.5.nilai')?.nilai).toBe('Diformulasikan dokter · Tanpa merkuri');
    expect(v('l2.kolom.0.t')?.nilai).toBe('Glow Lab');
    expect(v('l2.baris.2.a')?.nilai).toBe('Rp89 rb');
    expect(dok.isi.s17.risiko).toHaveLength(1);
    expect(dok.isi.s17.risiko[0]).toMatchObject({ judul: 'GMV hanya bergantung pada iklan', p: '3' });
    expect(v('s12.klaim')?.nilai).toBe('Hindari: klaim menyembuhkan; kata "hilangkan flek".');
  });

  it('weekly: iklan/LIVE/afiliasi tidak ada di laporan mingguan → perlu data, tidak dipinjam dari bulan', () => {
    const w = isiDariSumber(dokTemplat('weekly'), sumberContoh('weekly'));
    expect(w.isi.s02.kpi[0]).toMatchObject({ nilai: 'Rp27,4 jt', ket: '+9% vs minggu lalu' });
    expect(w.isi.s02.kpi[4]).toMatchObject({ label: 'ROI GMV Max', nilai: TEKS_PERLU_DATA, status: 'Perlu data' });
    expect(w.isi.s06.kepalaGmv).toBe('GMV per minggu (Rp jt) · % vs minggu sebelumnya');
    expect(w.isi.s06.roi.map((r) => r.nilai)).toEqual([TEKS_PERLU_DATA]);
    expect(w.isi.s16.kpi[2]).toMatchObject({ baseline: TEKS_PERLU_DATA, target: TEKS_PERLU_DATA, aktual: TEKS_PERLU_DATA });
  });

  it('onboarding: scorecard hanya baseline + target (aktual kosong), sesuai panduan slide 16', () => {
    const o = isiDariSumber(dokTemplat('onboarding'), sumberContoh('onboarding'));
    expect(o.isi.s16.kpi[0]).toMatchObject({ baseline: 'Rp110,4 jt', target: '≥Rp132,5 jt', aktual: '—', capaian: '—', status: '—' });
  });

  it('klien tanpa data sama sekali: deck tetap terbangun, KPI semuanya perlu data', () => {
    const k = isiDariSumber(dokTemplat('onboarding'), sumberKosong());
    expect(k.isi.s02.kpi.every((x) => x.nilai === TEKS_PERLU_DATA && x._s?.nilai === 'p')).toBe(true);
    expect(daun(k.isi, 's01.am')).toMatchObject({ nilai: TEKS_PERLU_DATA, status: 'p' });
    expect(k.isi.s02.kpi[4].label).toBe('ROAS iklan');
    expect(() => renderMasterDeckHtml(k)).not.toThrow();
  });

  it('segarkan: isian AM dipertahankan, data lain mengikuti sumber terbaru', () => {
    let lama = terapkanOp(dok, { op: 'set', path: 's02.kpi.0.ket', nilai: 'Turun karena stok kosong 5 hari' });
    lama = terapkanOp(lama, { op: 'set', path: 's10.s.0.t', nilai: 'Owner aktif di LIVE' });
    lama = terapkanOp(lama, { op: 'label', kunci: 's02.judul', nilai: 'Posisi bisnis Alpha' });
    const s = sumberContoh('monthly');
    s.laporan = { ...s.laporan!, kpi: { ...s.laporan!.kpi, gmv: 120_000_000 } };
    const baru = segarkanDok(lama, isiDariSumber(dokTemplat('monthly'), s));
    // Larik KPI sudah disentuh AM → dipertahankan utuh (jumlah & urutan baris milik AM).
    expect(baru.isi.s02.kpi[0]).toMatchObject({ nilai: 'Rp110,4 jt', ket: 'Turun karena stok kosong 5 hari' });
    expect(baru.isi.s10.s[0].t).toBe('Owner aktif di LIVE');
    // Bagian yang belum disentuh ikut data baru.
    expect(baru.isi.s05.total).toBe('Rp120,0 jt');
    expect(baru.isi.s16.kpi[0].aktual).toBe('Rp120,0 jt');
    expect(baru.label['s02.judul']).toBe('Posisi bisnis Alpha');
  });

  it('slide 05: hanya Rating toko — tidak ada baris Skor pengalaman toko', () => {
    expect(dok.isi.s05.indikator.map((x) => x.nama)).toEqual(['Rating toko', 'Respons chat 24 jam', 'Kirim ≤48 jam', 'Pengembalian dana', 'Pelanggaran akun', 'Pengikut toko']);
  });

  it('segarkan: area scope of work yang ditambah atau dihapus AM tetap begitu', () => {
    const o = isiDariSumber(dokTemplat('onboarding'), sumberContoh('onboarding'));
    const area = (d: typeof o) => d.isi.s04.scope.map((x) => x.area);
    // Hapus saja (tanpa menyentuh baris lain): barisnya tidak boleh muncul lagi.
    const hapus = terapkanOp(o, { op: 'hapus', path: 's04.scope', index: 5 });
    const h = segarkanDok(hapus, isiDariSumber(dokTemplat('onboarding'), sumberContoh('onboarding')));
    expect(area(h)).toEqual(['PDP & toko', 'Konten brand', 'Afiliasi', 'Iklan GMV Max', 'LIVE']);
    const tambahArea = terapkanOp(terapkanOp(hapus, { op: 'tambah', path: 's04.scope' }), { op: 'set', path: 's04.scope.5.area', nilai: 'Event KOL' });
    expect(area(segarkanDok(tambahArea, o))).toEqual([...area(h), 'Event KOL']);
  });
});

describe('penyaji HTML', () => {
  const dok = isiDariSumber(dokTemplat('monthly'), sumberContoh('monthly'));
  const baca = renderMasterDeckHtml(dok);
  const sunting = renderMasterDeckHtml(dok, { sunting: true, semua: true });

  it('dokumen mandiri: nol permintaan jaringan', () => {
    for (const html of [baca, sunting]) {
      expect(html).not.toMatch(/(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i);
      expect(html).not.toMatch(/url\(\s*["']?https?:/i);
      expect(html).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket/);
    }
  });

  it('tampilan baca: jumlah slide sesuai mode, tanpa perangkat sunting', () => {
    expect((baca.match(/<section class="slide/g) ?? []).length).toBe(20);
    expect(baca).not.toContain('contenteditable');
    expect(baca).not.toContain('data-p=');
    expect(baca).not.toContain('tb-tambah"');
    expect(baca).toContain('id="btnPdf"');
  });

  it('slide 04: tabel merapat saat area bertambah; tombol tambah hilang di batas muat', () => {
    let d = dokTemplat('onboarding');
    const html = () => renderSlideHtml(d, 's04', { sunting: true });
    expect(html()).toContain('<table class="tb">');
    expect(html()).toContain('data-tambah="s04.scope"');
    while (d.isi.s04.scope.length < 9) d = terapkanOp(d, { op: 'tambah', path: 's04.scope' });
    expect(html()).toContain('<table class="tb rapat">');
    while (d.isi.s04.scope.length < 12) d = terapkanOp(d, { op: 'tambah', path: 's04.scope' });
    expect(html()).toContain('<table class="tb rapat2">');
    expect(html()).not.toContain('data-tambah="s04.scope"');
    expect((html().match(/data-rm="s04\.scope"/g) ?? []).length).toBe(12);
  });

  it('tampilan sunting: semua slide, setiap daun isi punya bidang sunting ber-path', () => {
    expect((sunting.match(/<section class="slide/g) ?? []).length).toBe(22);
    const path = new Set<string>();
    tiapDaun(dok.isi, (p) => path.add(p));
    const diHtml = new Set([...sunting.matchAll(/data-p="([^"]+)"/g)].map((m) => m[1]));
    const hilang = [...path].filter((p) => !diHtml.has(p));
    // Yang boleh tidak tampil: atribut jenis titik peta (dipilih lewat bentuk), tidak ada yang lain.
    expect(hilang.filter((p) => !/^s08\.titik\.\d+\.jenis$/.test(p))).toEqual([]);
    expect(sunting).toContain('data-l="s02.hTantangan"');
    expect(sunting).toContain('data-s="p"');
  });

  it('pita DRAF muncul selama ada teks contoh, hilang setelah dikonfirmasi', () => {
    expect(teksTampak(baca)).toMatch(/DRAF · \d+ teks masih contoh/);
    const bersih = renderMasterDeckHtml(terapkanOp(dok, { op: 'konfirmasi', slide: null }));
    expect(bersih).not.toContain('class="pita"');
  });

  it('teks AM di-escape — HTML titipan tidak pernah menjadi markup', () => {
    const jahat = terapkanOp(dok, { op: 'set', path: 's02.target', nilai: '<img src=x onerror=alert(1)></span><script>alert(2)</script>' });
    const html = renderSlideHtml(jahat, 's02', { sunting: true });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>alert(2)');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    const label = terapkanOp(dok, { op: 'label', kunci: 's02.judul', nilai: '"><svg onload=1>' });
    expect(renderSlideHtml(label, 's02')).not.toContain('<svg onload');
  });

  it('grafik membaca angka dari teks: donut, batang, sorot periode terakhir', () => {
    const s05 = renderSlideHtml(dok, 's05');
    expect((s05.match(/stroke-dasharray/g) ?? []).length).toBe(3);
    const s06 = renderSlideHtml(dok, 's06');
    // Batang terakhir (periode yang dibahas) oranye terang, lainnya pucat.
    expect((s06.match(/background:#EA580C/g) ?? []).length).toBe(3);
    // Angka tak terbaca → tinggi 0, bukan NaN.
    const kosong = renderSlideHtml(isiDariSumber(dokTemplat('weekly'), sumberContoh('weekly')), 's06');
    expect(kosong).not.toContain('NaN');
    expect(kosong).toContain('height:0px');
  });

  it('posisi tahap, titik risiko, dan palang roadmap mengikuti atribut yang disunting', () => {
    const a = terapkanOp(dokTemplat('onboarding'), { op: 'set', path: 's03.posisi', nilai: '5' });
    expect(renderSlideHtml(a, 's03')).toMatch(/thp brs aktif"><div class="thp-pos">[^<]*POSISI KLIEN<\/div><div class="jk">Decline/);
    const b = terapkanOp(dokTemplat('onboarding'), { op: 'set', path: 's15.baris.1.palang.0.sampai', nilai: '6' });
    expect(renderSlideHtml(b, 's15')).toContain('left:0.0px;width:416.2px');
    // Nilai di luar jangkauan dijepit, tidak merusak tata letak.
    const c = terapkanOp(dokTemplat('onboarding'), { op: 'set', path: 's17.risiko.0.p', nilai: '99' });
    expect(renderSlideHtml(c, 's17')).not.toContain('NaN');
  });

  it('nama berkas PDF', () => {
    expect(namaBerkasMasterDeck(dok, '2026-11-01')).toBe('MasterDeck-Monthly-Alpha-Digital-20261101.pdf');
  });

  it('ambil() tidak menembus _s', () => {
    expect(() => ambil(dok.isi, 's02.kpi.0._s')).toThrow(MSG_MD.pathTidakAda);
  });
});

describe('ringkasan Strategi & titik tren', () => {
  const strategi = {
    kategoriUtama: ' Skincare ', usp: ['Diformulasikan dokter', ' '], pantanganKlien: ['klaim menyembuhkan'], reviewKlienFrekuensi: 'Mingguan',
    channel: [
      { channel: 'Shopee', status: 'Eksisting', topSku: [], ratingToko: 4.9, topKeyword: ['serum shopee'], celahKompetitor: null,
        kompetitor: [{ nama: 'Toko S', hargaSebanding: 50000, isiKemasan: null, satuan: null, rating: 4.5, terjualPerBulan: 100, aktivitas: [], tanggalPengamatan: null }] },
      { channel: 'TikTok Shop', status: 'Eksisting', topSku: [], ratingToko: 4.7, topKeyword: ['krim flek'], celahKompetitor: null,
        kompetitor: [{ nama: 'Glow Lab', hargaSebanding: 89000, isiKemasan: null, satuan: null, rating: 4.8, terjualPerBulan: 12000, aktivitas: ['Owner ikut LIVE'], tanggalPengamatan: null }] },
    ],
    quickWin: [{ aksi: 'Thumbnail baru', picDivisi: null, dampak: null }],
    pillar: [
      { channel: 'Shopee', jenis: 'x', aksi: 'Pilar Shopee', target: null, urutan: 1 },
      { channel: null, jenis: 'x', aksi: 'Program afiliator', target: null, urutan: 3 },
      { channel: 'TikTok Shop', jenis: 'x', aksi: 'LIVE harian', target: null, urutan: 2 },
    ],
    fase: [{ urutan: 2, nama: 'Optimization', kriteriaLulus: null }, { urutan: 1, nama: 'Foundation', kriteriaLulus: null }],
    risk: [{ channel: null, risiko: 'Bergantung iklan', pic: null, mitigasi: ' ', kemungkinan: 9, urutan: 1 }],
    resource: [
      { channel: 'TikTok Shop', jenis: 'konten', jumlah: 20, satuan: 'video', nilai: null },
      { channel: null, jenis: 'konten', jumlah: 10, satuan: 'video', nilai: null },
      { channel: 'Shopee', jenis: 'konten', jumlah: 99, satuan: 'video', nilai: null },
      { channel: 'TikTok Shop', jenis: 'budget_iklan', jumlah: null, satuan: null, nilai: 16_000_000 },
    ],
    tanggalBesar: [{ tanggal: '2026-12-12', nama: '12.12' }],
  } as unknown as InputStrategi;

  it('bidang per channel dibaca dari channel toko deck — tidak dipinjam dari channel lain', () => {
    const r = strategiRingkasDari(strategi, 'tiktok');
    expect(r).toMatchObject({ kategori: 'Skincare', usp: ['Diformulasikan dokter'], ratingToko: 4.7, kataKunci: ['krim flek'], reviewFrekuensi: 'Mingguan' });
    expect(r.kompetitor.map((k) => k.nama)).toEqual(['Glow Lab']);
    expect(r.pilar).toEqual(['LIVE harian', 'Program afiliator']);
    expect(r.fase).toEqual(['Foundation', 'Optimization']);
    expect(r.risiko).toEqual([{ risiko: 'Bergantung iklan', mitigasi: null, kemungkinan: 3 }]);
    expect([r.kontenPerBulan, r.kolPerBulan, r.budgetIklanPerBulan]).toEqual([30, null, 16_000_000]);
    const s = strategiRingkasDari(strategi, 'shopee');
    expect([s.ratingToko, s.kontenPerBulan, s.budgetIklanPerBulan]).toEqual([4.9, 109, null]);
    expect(s.pilar).toEqual(['Pilar Shopee', 'Program afiliator']);
  });

  it('titik tren: laporan kosong → semua null (bukan nol)', () => {
    expect(titikTrenDari('Sep', null)).toEqual({ label: 'Sep', gmv: null, biayaIklan: null, roi: null, gmvLivePerJam: null });
    expect(titikTrenDari('Nov', sumberContoh('monthly').laporan)).toMatchObject({ label: 'Nov', gmv: 110_400_000, biayaIklan: 18_600_000, roi: 6.5 });
  });
});
