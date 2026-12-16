/**
 * Uji paket kontrak (follow-up 3 PR #616): validasi KUNING, Free Ads kosong
 * tidak dicetak, kerangka sementara 2J–2T, modul per paket. Memakai template
 * & placeholder ASLI di `docs/legal/templates/`; definisi paket di sini
 * meniru seed `20270101110100_kontrak_paket_seed.sql` (data fiktif klien).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buatDraft, TEKS_F_TANPA_KOMISI, type TemplateSet } from './isi';
import {
  normalNamaJasa, renderLampiran2, uraiAngka, validasiIsianPaket, nilaiDefaultIsian, modulAktif,
  type DefIsian, type DefPaket,
} from './paket';
import { FILE_SYARAT_UMUM, FILE_TEMPLATE, fileKerangka, fileLampiran2, type IsianKontrak, type Varian } from './types';

const DIR = join(__dirname, '../../../../docs/legal/templates');
const baca = (f: string) => readFileSync(join(DIR, f), 'utf8');
const tpl = (v: Varian): TemplateSet => ({
  spk: baca(fileKerangka(v)), syaratUmum: baca(FILE_SYARAT_UMUM), spkTanpaKomisi: baca(FILE_TEMPLATE['2A']),
  lampiran2: baca(fileLampiran2(v)),
});

let urut = 0;
function def(key: string, label: string, tipe: DefIsian['tipe'], nilaiDefault: string | null,
  arahPelindung: DefIsian['arahPelindung'] = 'tidak_ada', lain: Partial<DefIsian> = {}): DefIsian {
  urut += 1;
  return { key, urutan: urut, label, tipe, nilaiDefault, opsi: null, arahPelindung, satuan: null, petunjuk: null,
    wajibJika: null, lembarData: null, ...lain };
}
const jangka = (hari: string) => def('jangka_waktu', 'Jangka waktu', 'angka', hari, 'tidak_ada', { satuan: 'hari', lembarData: 'jangka_waktu' });
const paket = (kode: string, t: string, nama: string, m: [DefPaket['modulA'], DefPaket['modulB'], DefPaket['modulC']], durasi: number): DefPaket => ({
  kodePaket: kode, kodeTemplate: t, namaPaket: nama, modulA: m[0], modulB: m[1], modulC: m[2],
  durasiDefaultHari: durasi, status: 'default_perlu_konfirmasi', aktif: true,
});

const ISIAN_2I: DefIsian[] = [
  jangka('150'),
  def('sku_aktif', 'Jumlah SKU aktif', 'angka', '30', 'naik_bebas'),
  def('video_seller', 'Jumlah Shopee Video Seller', 'angka', '30', 'naik_bebas'),
  def('desain_banner_iklan', 'Jumlah desain banner iklan', 'angka', null, 'naik_bebas'),
  def('anggaran_iklan_minimum', 'Anggaran iklan minimum', 'uang_idr', '9000000', 'turun_kuning',
    { satuan: 'per bulan', lembarData: 'anggaran_iklan_minimum' }),
  def('selisih_komisi', 'Selisih komisi di atas open plan', 'persen', '5', 'turun_kuning'),
];
const ISIAN_2Q: DefIsian[] = [
  jangka('30'),
  def('jumlah_feed', 'Jumlah feed', 'angka', '30', 'naik_bebas'),
  def('jumlah_reels', 'Jumlah reels', 'angka', '0', 'naik_bebas'),
  def('jumlah_stories', 'Jumlah stories', 'angka', '90', 'naik_bebas'),
  def('jumlah_revisi', 'Jumlah revisi', 'angka', '2', 'naik_bebas'),
  def('caption', 'Caption', 'teks', '30'),
  def('riset_hashtag', 'Jumlah riset hashtag', 'angka', '20', 'naik_bebas'),
  def('icon_highlight', 'Jumlah icon highlight', 'angka', '10', 'naik_bebas'),
  def('batas_free_ads', 'Batas Free Ads', 'angka', null, 'naik_kuning'),
  def('indikator_reach', 'Indikator reach', 'angka', '150000'),
];
const ISIAN_2J: DefIsian[] = [
  jangka('30'),
  def('sasaran_kampanye', 'Sasaran kampanye', 'pilihan', null, 'tidak_ada',
    { opsi: ['awareness video view', 'traffic DM', 'landing page', 'website', 'following'] }),
  def('materi_konten_iklan', 'Jumlah materi konten iklan', 'angka', '3', 'naik_bebas'),
  def('akun_iklan', 'Akun iklan', 'pilihan', null, 'tidak_ada', { opsi: ['agensi MEA', 'milik Klien'] }),
  def('saldo_iklan_disetor', 'Saldo iklan yang disetor', 'uang_idr', null, 'tidak_ada', { wajibJika: 'akun_iklan=agensi MEA' }),
  def('anggaran_iklan_minimum', 'Anggaran iklan minimum', 'uang_idr', null, 'turun_kuning', { lembarData: 'anggaran_iklan_minimum' }),
];

describe('normalNamaJasa — persis, hanya spasi dirapikan', () => {
  it('trim + spasi ganda jadi satu; huruf besar/kecil dipertahankan', () => {
    expect(normalNamaJasa('  Matchmaking Live Streaming  Kreator 1 Affiliator 16 Jam  Night ')).toBe(
      'Matchmaking Live Streaming Kreator 1 Affiliator 16 Jam Night');
    expect(normalNamaJasa('SHOPEE BOOSTER BASIC')).not.toBe(normalNamaJasa('Shopee Booster Basic'));
  });
});

describe('uraiAngka — format Indonesia', () => {
  it.each([['1.500.000', 1500000], ['4,2', 4.2], ['300000', 300000], ['4.2', 4.2], ['abc', null], ['1,2,3', null]])(
    '%s → %s', (a, b) => expect(uraiAngka(a)).toBe(b));
});

describe('validasiIsianPaket — pelindung MEA', () => {
  it('default lolos tanpa KUNING; isian tanpa standar dilaporkan wajib', () => {
    const h = validasiIsianPaket(ISIAN_2I, {});
    expect(h.galat).toEqual([]);
    expect(h.kuning).toEqual([]);
    expect(h.wajibKosong).toEqual(['Jumlah desain banner iklan']);
    expect(h.nilai.anggaran_iklan_minimum).toBe('9000000');
  });

  it('qty naik = bebas (bonus Sales), qty turun juga bebas', () => {
    expect(validasiIsianPaket(ISIAN_2I, { sku_aktif: '60', video_seller: '45', desain_banner_iklan: '2' }).kuning).toEqual([]);
    expect(validasiIsianPaket(ISIAN_2I, { sku_aktif: '10', desain_banner_iklan: '2' }).kuning).toEqual([]);
  });

  it('angka pelindung diturunkan ⇒ KUNING; dinaikkan ⇒ bebas', () => {
    const turun = validasiIsianPaket(ISIAN_2I, { anggaran_iklan_minimum: '6.000.000', selisih_komisi: '3', desain_banner_iklan: '1' });
    expect(turun.kuning.map((k) => k.key)).toEqual(['anggaran_iklan_minimum', 'selisih_komisi']);
    expect(turun.kuning[0].teks).toContain('Rp9.000.000');
    expect(turun.kuning[0].teks).toContain('Rp6.000.000');
    expect(validasiIsianPaket(ISIAN_2I, { anggaran_iklan_minimum: '12000000', selisih_komisi: '7', desain_banner_iklan: '1' }).kuning).toEqual([]);
  });

  it('batas Free Ads diperbesar dari default ⇒ KUNING (naik_kuning)', () => {
    const defs = ISIAN_2Q.map((d) => (d.key === 'batas_free_ads' ? { ...d, nilaiDefault: '100' } : d));
    expect(validasiIsianPaket(defs, { batas_free_ads: '150' }).kuning.map((k) => k.key)).toEqual(['batas_free_ads']);
    expect(validasiIsianPaket(defs, { batas_free_ads: '80' }).kuning).toEqual([]);
  });

  it('jangka waktu dipendekkan dengan qty sama/lebih besar ⇒ KUNING; qty ikut turun ⇒ bebas', () => {
    const lebihPendek = validasiIsianPaket(ISIAN_2I, { jangka_waktu: '90', desain_banner_iklan: '1' });
    expect(lebihPendek.kuning.map((k) => k.key)).toEqual(['jangka_waktu']);
    expect(lebihPendek.kuning[0].teks).toContain('150 hari menjadi 90 hari');
    expect(validasiIsianPaket(ISIAN_2I, { jangka_waktu: '90', sku_aktif: '60', desain_banner_iklan: '1' }).kuning.map((k) => k.key))
      .toEqual(['jangka_waktu']);
    expect(validasiIsianPaket(ISIAN_2I, { jangka_waktu: '90', sku_aktif: '15', desain_banner_iklan: '1' }).kuning).toEqual([]);
    expect(validasiIsianPaket(ISIAN_2I, { jangka_waktu: '200', desain_banner_iklan: '1' }).kuning).toEqual([]);
  });

  it('wajib_jika: saldo iklan wajib bila akun agensi MEA', () => {
    expect(validasiIsianPaket(ISIAN_2J, { akun_iklan: 'milik Klien', sasaran_kampanye: 'website', anggaran_iklan_minimum: '1000000' }).wajibKosong).toEqual([]);
    expect(validasiIsianPaket(ISIAN_2J, { akun_iklan: 'agensi MEA', sasaran_kampanye: 'website', anggaran_iklan_minimum: '1000000' }).wajibKosong)
      .toEqual(['Saldo iklan yang disetor']);
  });

  it('format salah / pilihan di luar opsi / kunci liar ditolak dengan pesan BI', () => {
    const h = validasiIsianPaket(ISIAN_2J, { materi_konten_iklan: 'tiga', akun_iklan: 'akun teman', liar: '1' });
    expect(h.galat).toContain('[isian "liar" tidak dikenal untuk paket ini]');
    expect(h.galat).toContain('[Jumlah materi konten iklan: isi angka]');
    expect(h.galat.some((g) => g.startsWith('[Akun iklan: pilih salah satu dari'))).toBe(true);
  });
});

describe('renderLampiran2 — placeholder per kode template', () => {
  const P2Q = paket('2Q-FEED', '2Q', 'Management Konten Feed', ['tidak', 'tidak', 'tidak'], 30);
  it('Free Ads kosong ⇒ klausul TIDAK dicetak; terisi ⇒ dicetak', () => {
    const md = baca(fileLampiran2('2Q'));
    const kosong = renderLampiran2(md, P2Q, ISIAN_2Q, nilaiDefaultIsian(ISIAN_2Q)).join('\n');
    expect(kosong).not.toContain('Free Ads');
    expect(kosong).toContain('## LAMPIRAN 2-Q — Management Konten Feed');
    expect(kosong).toContain('Jumlah feed: 30 (tiga puluh)');
    const isi = renderLampiran2(md, P2Q, ISIAN_2Q, { ...nilaiDefaultIsian(ISIAN_2Q), batas_free_ads: '5' }).join('\n');
    expect(isi).toContain('Batas Free Ads: 5 (lima)');
  });
  it('baris untuk kunci yang tidak dimiliki paket dihapus; isian kosong ⇒ kurung siku', () => {
    const P = paket('2I-BASIC', '2I', 'Shopee Booster Basic', ['ya', 'tidak', 'ya'], 150);
    const tanpaBanner = ISIAN_2I.filter((d) => d.key !== 'desain_banner_iklan');
    const teks = renderLampiran2(baca(fileLampiran2('2I')), P, tanpaBanner, nilaiDefaultIsian(tanpaBanner)).join('\n');
    expect(teks).not.toContain('banner iklan');
    expect(teks).not.toMatch(/\{\{/);
    const teks2 = renderLampiran2(baca(fileLampiran2('2I')), P, ISIAN_2I, nilaiDefaultIsian(ISIAN_2I)).join('\n');
    expect(teks2).toContain('Jumlah desain banner iklan: [jumlah desain banner iklan]');
  });
});

describe('modulAktif', () => {
  const P = paket('2K-BASIC', '2K', 'Traffic TikTok Shop 360 Basic Fase Awareness', ['opsional', 'ya', 'ya'], 30);
  it('opsional aktif hanya bila komisi diisi', () => {
    expect(modulAktif(P, { komisiDipilih: false, tanpaKomisi: false, tanpaBinding: false })).toEqual({ a: false, b: true, c: true });
    expect(modulAktif(P, { komisiDipilih: true, tanpaKomisi: false, tanpaBinding: false }).a).toBe(true);
  });
});

/** Isian SPK fiktif lengkap dengan paket. */
function isianPaket(v: Varian, p: DefPaket, defs: DefIsian[], nilai: Record<string, string | null>, ubah: Partial<IsianKontrak> = {}): IsianKontrak {
  return {
    varian: v, nomorSpk: null, bulanBerjalan: 12, tahunBerjalan: 2026, tanggalTtd: null,
    penandaTanganMea: { nama: 'Yohan Agustian', jabatan: 'Direktur Utama', direksi: true },
    klien: {
      namaLegal: 'PT Sumber Rasa Nusantara', bentukUsaha: 'PT', namaUsaha: null, alamat: 'Jl. Contoh No. 1, Bandung',
      nib: '0000000000000', npwp: '00.000.000.0-000.000', nik: null, wakilNama: 'Andi Pratama', wakilJabatan: 'Direktur',
      toko: [{ nama: 'Sumber Rasa Official', platform: 'TikTok Shop', tautan: 'https://contoh.invalid/toko' }],
    },
    kanal: { whatsappMea: '0821-1793-2648', emailKlien: 'andi@contoh.invalid', whatsappKlien: '0811-0000-0000', narahubungNama: null, narahubungJabatan: null },
    biayaJasa: 15_000_000n * 100n,
    pembayaran: { skema: 'lunas', termin: [] },
    komisi: { skema: null, persen: null, baselineNominal: null, baselinePeriode: null },
    tanpaBinding: false, tanpaBindingDisetujuiOleh: null, durasiPaketHari: null, talanganPersen: null, penyimpangan: [],
    paket: { def: p, isian: defs, nilai: { ...nilaiDefaultIsian(defs), ...nilai }, kuning: [] },
    ...ubah,
  };
}

describe('buatDraft dengan paket', () => {
  it('2Q (kerangka sementara 2F): semua modul mati, Free Ads kosong tidak dicetak, pemicu kurung siku', () => {
    const P = paket('2Q-FEED', '2Q', 'Management Konten Feed', ['tidak', 'tidak', 'tidak'], 30);
    const h = buatDraft(isianPaket('2Q', P, ISIAN_2Q, {}), tpl('2Q'));
    const t = h.teksPolos.join('\n');
    expect(t).toContain('Nama layanan: Management Konten Feed');
    expect(t).toContain('Lampiran 2 yang dipakai: Lampiran 2-Q');
    expect(t).toContain('Jangka Waktu Layanan: 30 (tiga puluh) hari kalender');
    expect(t).toContain('Modul Syarat Umum yang berlaku: Modul A Komisi atas Omzet (Pasal 6): tidak digunakan; Modul B Binding Akun (Pasal 10 ayat 6 sampai dengan ayat 9): tidak digunakan; Modul C Ketentuan Kreator (Pasal 11): tidak digunakan');
    expect(t).toContain('Tidak digunakan. Layanan dalam Perjanjian ini tidak melibatkan Kreator');
    expect(t).toContain('Peristiwa pemicu Tanggal Mulai Efektif: [peristiwa pemicu Tanggal Mulai Efektif]');
    expect(t).not.toContain('Free Ads');
    expect(t).not.toContain('LAMPIRAN 3 — SKEMA KOMISI');
    expect(t).not.toContain('GMV Max');
    expect(t).not.toContain('PLACEHOLDER'); // catatan internal dihapus dari dokumen
    expect(h.ringkasan.penyimpanganF).toBe('Tidak ada');
    expect(t).not.toContain(TEKS_F_TANPA_KOMISI);
    expect(h.ringkasan.peringatan.some((x) => x.includes('KERANGKA SEMENTARA'))).toBe(true);
    expect(h.ringkasan.peringatan.some((x) => x.includes('PLACEHOLDER'))).toBe(true);
    expect(h.ringkasan.modul).toBe('A tidak digunakan · B tidak digunakan · C tidak digunakan');
    const free = buatDraft(isianPaket('2Q', P, ISIAN_2Q, { batas_free_ads: '3' }), tpl('2Q')).teksPolos.join('\n');
    expect(free).toContain('Batas Free Ads: 3 (tiga)');
  });

  it('2J-TIKTOK: Modul B berlaku, A & C mati; anggaran iklan minimum ke Lembar Data', () => {
    const P = paket('2J-TIKTOK', '2J', 'TikTok Ads Pro', ['tidak', 'ya', 'tidak'], 30);
    const h = buatDraft(isianPaket('2J', P, ISIAN_2J, { anggaran_iklan_minimum: '3000000', akun_iklan: 'milik Klien' }), tpl('2J'));
    expect(h.ringkasan.modul).toBe('A tidak digunakan · B berlaku · C tidak digunakan');
    const t = h.teksPolos.join('\n');
    expect(t).toContain('Anggaran iklan minimum di luar Biaya Jasa: Rp3.000.000 (tiga juta rupiah)');
    expect(t).toContain('Akun iklan: milik Klien');
  });

  it('2I-PREMIUM (kerangka 2I sendiri): angka paket menggantikan angka Basic di Lembar Data', () => {
    const P = paket('2I-PREMIUM', '2I', 'Shopee Booster Premium', ['ya', 'tidak', 'ya'], 150);
    const h = buatDraft(isianPaket('2I', P, ISIAN_2I, { desain_banner_iklan: '2' },
      { komisi: { skema: 'skema1', persen: '2', baselineNominal: null, baselinePeriode: null } }), tpl('2I'));
    const t = h.teksPolos.join('\n');
    expect(t).toContain('Anggaran iklan minimum di luar Biaya Jasa: Rp9.000.000 (sembilan juta rupiah) per bulan');
    expect(t).toContain('Jangka Waktu Layanan: 150 (seratus lima puluh) hari kalender');
    expect(t).toContain('Nama layanan: Shopee Booster Premium');
    expect(t).toContain('LAMPIRAN 3 — SKEMA KOMISI');
    expect(h.ringkasan.modul).toBe('A berlaku · B tidak digunakan · C berlaku');
    expect(h.ringkasan.dokumen).toBe('20-SPK-2I Shopee Booster Premium (2I-PREMIUM)');
  });

  it('Modul A "opsional" (2K): komisi diisi ⇒ Lampiran 3 ada; tidak diisi ⇒ hilang tanpa butir F', () => {
    const P = paket('2K-BASIC', '2K', 'Traffic TikTok Shop 360 Basic Fase Awareness', ['opsional', 'ya', 'ya'], 30);
    const defs = [jangka('30'), def('jumlah_video', 'Jumlah video', 'angka', '20', 'naik_bebas')];
    const tanpa = buatDraft(isianPaket('2K', P, defs, {}), tpl('2K'));
    expect(tanpa.teksPolos.join('\n')).not.toContain('LAMPIRAN 3 — SKEMA KOMISI');
    expect(tanpa.ringkasan.penyimpanganF).toBe('Tidak ada');
    const dengan = buatDraft(isianPaket('2K', P, defs, {}, {
      komisi: { skema: 'skema1', persen: '3', baselineNominal: null, baselinePeriode: null } }), tpl('2K'));
    expect(dengan.teksPolos.join('\n')).toContain('LAMPIRAN 3 — SKEMA KOMISI');
    expect(dengan.ringkasan.modul).toBe('A berlaku · B berlaku · C berlaku');
  });

  it('KUNING isian paket masuk bagian F dan memblokir Final sampai disetujui', () => {
    const P = paket('2I-BASIC', '2I', 'Shopee Booster Basic', ['ya', 'tidak', 'ya'], 150);
    const isian = isianPaket('2I', P, ISIAN_2I, { desain_banner_iklan: '1' }, {
      komisi: { skema: 'skema1', persen: '2', baselineNominal: null, baselinePeriode: null } });
    isian.paket = { ...(isian.paket as NonNullable<IsianKontrak['paket']>), kuning: [{ teks: 'Anggaran iklan minimum diturunkan.', disetujuiOleh: null }] };
    const h = buatDraft(isian, tpl('2I'));
    expect(h.ringkasan.adaKuning).toBe(true);
    expect(h.ringkasan.kuningBelumDisetujui).toBe(true);
    expect(h.ringkasan.penyimpanganF).toContain('Anggaran iklan minimum diturunkan.');
    isian.paket.kuning[0].disetujuiOleh = 'Yohan Agustian';
    expect(buatDraft(isian, tpl('2I')).ringkasan.kuningBelumDisetujui).toBe(false);
  });
});
