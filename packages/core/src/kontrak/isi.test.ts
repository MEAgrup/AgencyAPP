/**
 * Uji generator Draft SPK per varian 2A–2I terhadap TEMPLATE ASLI di
 * `docs/legal/templates/` (bukan salinan di kode). Butir (a)–(i) = brief §8.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  barisInternal, buatDraft, keRuns, PERSETUJUAN_HIJAU, PERSETUJUAN_KEPUTUSAN_TIM, PERSETUJUAN_KUNING_MENUNGGU,
  TEKS_F_TANPA_BINDING, TEKS_F_TANPA_KOMISI, uraiTemplate, type TemplateSet,
} from './isi';
import { crc32, documentXml, tulisDocx } from './docx';
import { FILE_SYARAT_UMUM, FILE_TEMPLATE, VARIAN_DASAR as VARIAN, VARIAN_BERKOMISI, type IsianKontrak, type VarianDasar as Varian } from './types';

const DIR = join(__dirname, '../../../../docs/legal/templates');
const baca = (f: string) => readFileSync(join(DIR, f), 'utf8');
const SYARAT = baca(FILE_SYARAT_UMUM);
const TANPA_KOMISI = baca(FILE_TEMPLATE['2A']);
const tpl = (v: Varian): TemplateSet => ({ spk: baca(FILE_TEMPLATE[v]), syaratUmum: SYARAT, spkTanpaKomisi: TANPA_KOMISI });

const RP = (rupiah: number) => BigInt(rupiah) * 100n;

/** Isian lengkap fiktif (PT, Direksi, Skema 1 untuk varian berkomisi). */
function isianLengkap(v: Varian, ubah: Partial<IsianKontrak> = {}): IsianKontrak {
  return {
    varian: v,
    nomorSpk: null,
    bulanBerjalan: 12,
    tahunBerjalan: 2026,
    tanggalTtd: null,
    penandaTanganMea: { nama: 'Yohan Agustian', jabatan: 'Direktur Utama', direksi: true },
    klien: {
      namaLegal: 'PT Sumber Rasa Nusantara', bentukUsaha: 'PT', namaUsaha: null,
      alamat: 'Jalan Contoh No. 1, Kota Bandung', nib: '9999999999999', npwp: '000000000000000', nik: null,
      wakilNama: 'Andi Pratama', wakilJabatan: 'Direktur',
      toko: [{ nama: 'Sumber Rasa Official', platform: 'Shopee', tautan: 'https://shopee.co.id/contoh' }],
    },
    kanal: {
      whatsappMea: null, emailKlien: 'admin@contoh.invalid', whatsappKlien: '080000000000',
      narahubungNama: 'Andi Pratama', narahubungJabatan: 'Direktur',
    },
    biayaJasa: RP(18_000_000),
    pembayaran: { skema: 'termin', termin: [{ persen: '60' }, { persen: '40' }] },
    komisi: VARIAN_BERKOMISI.has(v)
      ? { skema: 'skema1', persen: '2', baselineNominal: null, baselinePeriode: null }
      : { skema: null, persen: null, baselineNominal: null, baselinePeriode: null },
    tanpaBinding: false,
    tanpaBindingDisetujuiOleh: null,
    durasiPaketHari: v === '2E' ? 45 : null,
    talanganPersen: null,
    penyimpangan: [],
    ...ubah,
  };
}

function isianKosong(v: Varian): IsianKontrak {
  return {
    ...isianLengkap(v),
    klien: {
      namaLegal: null, bentukUsaha: null, namaUsaha: null, alamat: null, nib: null, npwp: null, nik: null,
      wakilNama: null, wakilJabatan: null, toko: [],
    },
    kanal: { whatsappMea: null, emailKlien: null, whatsappKlien: null, narahubungNama: null, narahubungJabatan: null },
    biayaJasa: null,
    pembayaran: { skema: null, termin: [] },
    komisi: { skema: null, persen: null, baselineNominal: null, baselinePeriode: null },
    durasiPaketHari: null,
  };
}

/** Baris template dalam zona dokumen, dinormalisasi seperti teksPolos. */
function barisTemplate(v: Varian): { teks: string; bagian: string }[] {
  return uraiTemplate(tpl(v).spk).baris
    .map((b) => ({ teks: b.teks.replace(/^#{2,4}\s+/, '').trim(), bagian: b.bagian }))
    .filter((b) => b.teks !== '');
}


/** (a) setiap baris template tanpa kurung siku & di luar yang diatur 03 muncul UTUH dan BERURUTAN. */
function assertVerbatim(v: Varian, out: string[], dikecualikan: (b: { teks: string; bagian: string }) => boolean): void {
  const harap = barisTemplate(v).filter((b) =>
    !barisInternal(b.teks) && !b.teks.includes('[') && !dikecualikan(b));
  let j = 0;
  const hilang: string[] = [];
  for (const h of harap) {
    const k = out.indexOf(h.teks, j);
    if (k < 0) hilang.push(h.teks);
    else j = k + 1;
  }
  expect(hilang, `baris template hilang/berubah di ${v}`).toEqual([]);
}

const pengecualianDefault = (v: Varian) => (b: { teks: string; bagian: string }) =>
  b.bagian === 'Lampiran 5' || // Direksi ⇒ Lampiran 5 dihapus
  (VARIAN_BERKOMISI.has(v) && b.bagian === 'Lampiran 3' && (
    b.teks.startsWith('B. Skema Komisi') || /^Skema [12] — /.test(b.teks) ||
    b.teks.startsWith('Baseline di atas telah diverifikasi')));

describe.each(VARIAN)('varian %s', (v) => {
  const d = buatDraft(isianLengkap(v), tpl(v));
  const teks = d.teksPolos.join('\n');

  it('(a) teks template di luar bagian internal & kurung siku identik kata per kata', () => {
    assertVerbatim(v, d.teksPolos, pengecualianDefault(v));
  });

  it('(b) tidak memuat bagian internal', () => {
    for (const s of ['KARTU VARIAN', 'Petunjuk', 'Catatan internal', 'Daftar periksa internal', 'hapus sebelum dikirim']) {
      expect(teks).not.toContain(s);
    }
    expect(d.ringkasan.kartuVarian.length).toBeGreaterThan(0);
    expect(d.teksPolos[0]).toBe('LEMBAR DATA KOMERSIAL');
  });

  it('(c) data kosong tetap kurung siku dan disorot', () => {
    const k = buatDraft(isianKosong(v), tpl(v));
    expect(k.teksPolos).toContain('Alamat Klien: [.....]');
    expect(k.teksPolos).toContain('Klien: [nama badan usaha / nama perorangan pelaku usaha]');
    const blokAlamat = k.blok.find((b) => b.runs.map((r) => r.teks).join('') === 'Alamat Klien: [.....]');
    expect(blokAlamat?.runs.some((r) => r.sorot === true && r.teks === '[.....]')).toBe(true);
    expect(k.ringkasan.masihKosong.some((m) => m.bagian === 'Lembar Data B' && m.teks === '[.....]')).toBe(true);
    // tempat meterai bukan data — tidak disorot
    const meterai = k.blok.find((b) => b.runs.map((r) => r.teks).join('') === '[meterai Rp10.000]');
    expect(meterai?.runs[0].sorot).toBeUndefined();
    // nomor draft: urut tetap kurung siku, bulan & tahun berjalan
    expect(k.teksPolos).toContain('Nomor SPK: [nomor urut]/JS/ADM-MEA/SPK/XII/2026');
    // jangan mengarang: tanpa skema bayar, baris termin tetap template
    expect(k.teksPolos.some((t) => t.startsWith('Termin pembayaran: [lunas di muka sebelum layanan dimulai] / [Termin 1:'))).toBe(true);
  });

  if (VARIAN_BERKOMISI.has(v)) {
    it('(d) Lampiran 3 hanya satu skema, berjudul "B. Skema Komisi"', () => {
      expect(d.teksPolos).toContain('B. Skema Komisi');
      expect(teks).not.toContain('(pilih satu)');
      expect(teks).not.toMatch(/Skema [12] — /);
      expect(d.teksPolos.filter((t) => t.startsWith('Komisi sebesar'))).toEqual([
        'Komisi sebesar 2% (dua persen) dari GMV setiap bulan selama Jangka Waktu Layanan.',
      ]);
      expect(d.teksPolos).toContain(
        'Komisi atas omzet: BERLAKU, 2% (dua persen) dari GMV per bulan; lihat Pasal 6 Syarat Umum (Modul A) dan Lampiran 3');
      const s2 = buatDraft(isianLengkap(v, {
        komisi: { skema: 'skema2', persen: '4', baselineNominal: RP(50_000_000), baselinePeriode: 'September–November 2026' },
      }), tpl(v));
      expect(s2.teksPolos.filter((t) => t.startsWith('Komisi sebesar'))).toEqual([
        'Komisi sebesar 4% (empat persen) dari kenaikan GMV setiap bulan di atas Baseline. Apabila GMV pada suatu bulan sama dengan atau lebih rendah dari Baseline, tidak ada komisi untuk bulan tersebut.',
      ]);
      expect(s2.teksPolos).toContain(
        'Baseline: Rp50.000.000 (lima puluh juta rupiah) per bulan, yaitu angka pembanding sebagaimana dimaksud Pasal 6 ayat 3 Syarat Umum, ditetapkan dari data dasbor Platform periode September–November 2026.');
      expect(s2.teksPolos).toContain(
        'Komisi atas omzet: BERLAKU, 4% (empat persen) dari kenaikan GMV per bulan di atas Baseline Rp50.000.000 (lima puluh juta rupiah); lihat Pasal 6 Syarat Umum (Modul A) dan Lampiran 3');
      // skema belum disebut → Skema 1 kurung siku + peringatan
      const tb = buatDraft(isianLengkap(v, { komisi: { skema: null, persen: null, baselineNominal: null, baselinePeriode: null } }), tpl(v));
      expect(tb.teksPolos).toContain('Komisi sebesar [..]% ([..... persen]) dari GMV setiap bulan selama Jangka Waktu Layanan.');
      expect(tb.ringkasan.peringatan.join(' ')).toContain('Komisi belum disebut');
    });

    it('(e) tanpa komisi: Pasal 6 teks pengganti, Lampiran 3 hilang, F teks #21 keputusan tim', () => {
      const t = buatDraft(isianLengkap(v, { komisi: { skema: 'tanpa_komisi', persen: null, baselineNominal: null, baselinePeriode: null } }), tpl(v));
      const i6 = t.teksPolos.indexOf('PASAL 6 — KOMISI ATAS OMZET (MODUL A)');
      expect(t.teksPolos[i6 + 1]).toBe('Tidak digunakan. Perjanjian ini tidak memuat komisi atas omzet (lihat Pasal 2 ayat 7).');
      expect(t.teksPolos[i6 + 2]).toBe('PASAL 7 — BIAYA DI LUAR BIAYA JASA');
      expect(t.teksPolos.join('\n')).not.toContain('LAMPIRAN 3 — SKEMA KOMISI');
      expect(t.teksPolos).toContain('c. Lampiran 3: tidak digunakan, karena komisi atas omzet tidak berlaku;');
      expect(t.teksPolos).toContain('Komisi atas omzet: TIDAK BERLAKU');
      expect(t.teksPolos.find((x) => x.startsWith('Modul Syarat Umum yang berlaku:'))).toContain(
        'Modul A Komisi atas Omzet (Pasal 6): tidak digunakan');
      expect(t.teksPolos).toContain(`Penyimpangan: ${TEKS_F_TANPA_KOMISI}`);
      expect(t.teksPolos).toContain(`Persetujuan Direksi atas penyimpangan: ${PERSETUJUAN_KEPUTUSAN_TIM}`);
      expect(t.ringkasan.kuningBelumDisetujui).toBe(false);
      expect(t.ringkasan.adaKuning).toBe(false);
    });
  }

  it('(g) penanda tangan bukan Direksi → Lampiran 5 tetap; Direksi → dihapus', () => {
    expect(teks).not.toContain('LAMPIRAN 5 — SURAT KUASA DIREKSI');
    expect(d.teksPolos).toContain('Dasar kewenangan: Anggaran Dasar');
    const sk = buatDraft(isianLengkap(v, {
      penandaTanganMea: { nama: 'Rina Sales', jabatan: 'Head of Sales', direksi: false, suratKuasaNomor: '001/SK/2026', suratKuasaTanggal: '2026-12-01' },
    }), tpl(v));
    expect(sk.teksPolos).toContain('LAMPIRAN 5 — SURAT KUASA DIREKSI');
    expect(sk.teksPolos).toContain('Dasar kewenangan: Surat Kuasa Direksi Nomor 001/SK/2026 tanggal 1 Desember 2026, dilampirkan sebagai Lampiran 5');
    expect(sk.teksPolos).toContain('Diwakili oleh: Rina Sales, Head of Sales');
    expect(sk.ringkasan.sebelumKirim).toContain('cek Surat Kuasa bila bukan Direksi');
    expect(sk.teksPolos.join('\n')).not.toContain('Daftar periksa internal');
  });

  it('(h) PT: NIK "tidak berlaku"; perorangan: NIK + nama usaha', () => {
    expect(d.teksPolos).toContain('NIK (wajib untuk Klien perorangan): tidak berlaku');
    expect(d.teksPolos).toContain('NIB / NPWP Klien: 9999999999999 / 000000000000000');
    const o = buatDraft(isianLengkap(v, {
      klien: { ...isianLengkap(v).klien, namaLegal: 'Budi Santoso', bentukUsaha: 'perorangan', namaUsaha: 'Glow Lokal', nik: '3200000000000000', nib: null, npwp: null },
    }), tpl(v));
    expect(o.teksPolos).toContain('Bentuk usaha Klien: perorangan pelaku usaha');
    expect(o.teksPolos).toContain('NIK (wajib untuk Klien perorangan): 3200000000000000');
    expect(o.teksPolos).toContain('Klien: Budi Santoso (nama usaha: Glow Lokal)');
    expect(o.teksPolos).toContain('NIB / NPWP Klien: [.....]');
  });

  it('(i) nama klien, nomor SPK, dan layanan konsisten di Lembar Data, komparisi, TTD, BAST', () => {
    const f = buatDraft(isianLengkap(v, { nomorSpk: '7/JS/ADM-MEA/SPK/XII/2026', tanggalTtd: '2026-12-21' }), tpl(v));
    const L = f.teksPolos;
    expect(L).toContain('Klien: PT Sumber Rasa Nusantara');
    expect(L.some((t) => t.startsWith('PT SUMBER RASA NUSANTARA, dengan identitas dan wakil'))).toBe(true);
    expect(L).toContain('Klien: PT SUMBER RASA NUSANTARA');
    expect(L.filter((t) => t === 'Klien: PT Sumber Rasa Nusantara').length).toBe(2); // Lembar Data B + BAST
    expect(L).toContain('Nomor SPK: 7/JS/ADM-MEA/SPK/XII/2026');
    expect(L).toContain('Nomor: 7/JS/ADM-MEA/SPK/XII/2026');
    expect(L.filter((t) => t === 'Nomor SPK: 7/JS/ADM-MEA/SPK/XII/2026').length).toBe(2); // A + BAST
    const layanan = L.find((t) => t.startsWith('Nama layanan:'))!.slice('Nama layanan: '.length);
    const kode = L.find((t) => t.startsWith('Lampiran 2 yang dipakai:'))!.slice('Lampiran 2 yang dipakai: '.length);
    expect(L).toContain(`Layanan dan kode Lampiran 2: ${layanan}, ${kode}`);
    expect(L).toContain('Tanggal penandatanganan: Senin, 21 Desember 2026');
    expect(L).toContain('Bandung, 21 Desember 2026');
    expect(L).toContain('Yohan Agustian, Direktur Utama');
    expect(L).toContain('Andi Pratama, Direktur');
    expect(f.judulBerkas).toBe(`SPK PT Sumber Rasa Nusantara - ${layanan} - DRAFT`);
  });

  it('termin 60/40 dihitung dari persen; F default "Tidak ada"', () => {
    expect(d.teksPolos).toContain(
      'Termin pembayaran: Termin 1: Rp10.800.000 (sepuluh juta delapan ratus ribu rupiah) paling lambat [.....]; ' +
      'Termin 2: Rp7.200.000 (tujuh juta dua ratus ribu rupiah) paling lambat [.....]');
    expect(d.teksPolos).toContain('Biaya Jasa (belum termasuk PPN): Rp18.000.000 (delapan belas juta rupiah)');
    expect(d.teksPolos).toContain('Penyimpangan: Tidak ada');
    expect(d.teksPolos).toContain('Persetujuan Direksi atas penyimpangan: tidak diperlukan');
    expect(d.teksPolos.some((t) => t.endsWith('biaya pengelolaan talangan (Pasal 7 ayat 3 Lampiran 1): tidak ada'))).toBe(true);
  });

  it('isian tetap tidak diubah (rekening, PN Bandung, 30%)', () => {
    expect(d.teksPolos).toContain('Rekening pembayaran: BCA, nomor 8383900083, atas nama PT MEA Digital Marketing');
    expect(d.teksPolos).toContain('Forum: Pengadilan Negeri Bandung, sesuai Pasal 22 Lampiran 1');
    expect(d.teksPolos).toContain('Biaya pembatalan (Pasal 19 ayat 5 Lampiran 1): 30% (tiga puluh persen) dari nilai SPK, untuk pembayaran bertermin');
  });

  it('docx dapat dibuat dan memuat highlight kuning untuk kurung siku', () => {
    const k = buatDraft(isianKosong(v), tpl(v));
    const xml = documentXml(k.blok);
    expect(xml).toContain('<w:highlight w:val="yellow"/>');
    const bytes = tulisDocx(k.blok, k.judulBerkas);
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(tulisDocx(k.blok, k.judulBerkas)).toEqual(bytes); // deterministik
  });
});

describe('khusus varian', () => {
  it('(f) 2F tanpa binding → Modul B teks pengganti, F #22, KUNING menunggu paraf; disetujui → nama Direktur', () => {
    const t = buatDraft(isianLengkap('2F', { tanpaBinding: true }), tpl('2F'));
    expect(t.teksPolos).toContain('6. Ayat 6 sampai dengan ayat 9 (Modul B, Binding Akun): tidak digunakan (lihat Pasal 2 ayat 7).');
    expect(t.teksPolos).not.toContain('6. Binding Akun (Modul B)');
    expect(t.teksPolos.join('\n')).not.toContain('Klien wajib melakukan dan mempertahankan Binding Akun sebagaimana');
    const i11 = t.teksPolos.indexOf('PASAL 11 — KETENTUAN KREATOR (MODUL C)');
    expect(t.teksPolos[i11 - 1]).toBe('6. Ayat 6 sampai dengan ayat 9 (Modul B, Binding Akun): tidak digunakan (lihat Pasal 2 ayat 7).');
    expect(t.teksPolos.find((x) => x.startsWith('Modul Syarat Umum yang berlaku:'))).toContain(
      'Modul B Binding Akun (Pasal 10 ayat 6 sampai dengan ayat 9): tidak digunakan');
    expect(t.teksPolos).toContain(`Penyimpangan: ${TEKS_F_TANPA_BINDING}`);
    expect(t.teksPolos).toContain(`Persetujuan Direksi atas penyimpangan: ${PERSETUJUAN_KUNING_MENUNGGU}`);
    expect(t.ringkasan.kuningBelumDisetujui).toBe(true);
    const ok = buatDraft(isianLengkap('2F', { tanpaBinding: true, tanpaBindingDisetujuiOleh: 'Yohan Agustian' }), tpl('2F'));
    expect(ok.teksPolos).toContain('Persetujuan Direksi atas penyimpangan: Yohan Agustian __________');
    expect(ok.ringkasan.kuningBelumDisetujui).toBe(false);
    expect(ok.ringkasan.adaKuning).toBe(true);
    // tanpa binding pada varian lain diabaikan
    const lain = buatDraft(isianLengkap('2B', { tanpaBinding: true }), tpl('2B'));
    expect(lain.teksPolos).toContain('Penyimpangan: Tidak ada');
  });

  it('penyimpangan manual: HIJAU disetujui pemegang kuasa; KUNING menunggu; gabungan bernomor', () => {
    const t = buatDraft(isianLengkap('2A', {
      penyimpangan: [
        { kategori: 'HIJAU', teks: 'Pasal 13 ayat 5: 90 (sembilan puluh) hari kalender.' },
        { kategori: 'KUNING', teks: 'Pasal 5 ayat 2: paling lambat 30 (tiga puluh) hari kalender sejak faktur diterima.' },
      ],
    }), tpl('2A'));
    expect(t.teksPolos).toContain(
      'Penyimpangan: (1) Pasal 13 ayat 5: 90 (sembilan puluh) hari kalender. (2) Pasal 5 ayat 2: paling lambat 30 (tiga puluh) hari kalender sejak faktur diterima.');
    expect(t.teksPolos).toContain(`Persetujuan Direksi atas penyimpangan: ${PERSETUJUAN_KUNING_MENUNGGU}; ${PERSETUJUAN_HIJAU}`);
    expect(t.ringkasan.kuningBelumDisetujui).toBe(true);
    // Lampiran 1 tidak pernah berubah karena penyimpangan
    assertVerbatim('2A', t.teksPolos, pengecualianDefault('2A'));
  });

  it('2E: durasi paket 45 hari ↔ paket 30 Kreator', () => {
    const t = buatDraft(isianLengkap('2E'), tpl('2E'));
    expect(t.teksPolos).toContain('Jangka Waktu Layanan: 45 (empat puluh lima) hari kalender, sesuai paket dalam Lampiran 2-E');
    expect(t.teksPolos).toContain('Paket yang dipilih: 30 Kreator');
  });

  it('contoh 1 dokumen 03: 2C PT Sumber Rasa Nusantara, 18 jt termin 60/40, komisi 2% GMV', () => {
    const t = buatDraft(isianLengkap('2C', { klien: { ...isianLengkap('2C').klien, alamat: null, nib: null, npwp: null } }), tpl('2C'));
    expect(t.ringkasan.modul).toBe('A berlaku · B tidak digunakan · C berlaku');
    expect(t.teksPolos).toContain('Alamat Klien: [.....]');
    expect(t.teksPolos).toContain('NIK (wajib untuk Klien perorangan): tidak berlaku');
    expect(t.judulBerkas).toBe('SPK PT Sumber Rasa Nusantara - Meta Ads CPAS x Shopee Premium - DRAFT');
  });

  it('2I: isian kualifikasi Kreator di Lampiran 2 tetap kurung siku dan dilaporkan', () => {
    const t = buatDraft(isianLengkap('2I'), tpl('2I'));
    expect(t.ringkasan.masihKosong.some((m) => m.bagian === 'Lampiran 2' && m.teks.startsWith('[diisi per kontrak'))).toBe(true);
  });

  it('Biaya Jasa ≥ Rp250 jt → saran review advokat; jumlah termin ≠ Biaya Jasa → peringatan', () => {
    const t = buatDraft(isianLengkap('2A', {
      biayaJasa: RP(300_000_000),
      pembayaran: { skema: 'termin', termin: [{ nominal: RP(100_000_000), jatuhTempo: '2027-01-10' }, { nominal: RP(100_000_000) }] },
    }), tpl('2A'));
    expect(t.ringkasan.peringatan.join(' ')).toContain('review advokat');
    expect(t.ringkasan.peringatan.join(' ')).toContain('Jumlah termin tidak sama');
    expect(t.teksPolos.find((x) => x.startsWith('Termin pembayaran:'))).toBe(
      'Termin pembayaran: Termin 1: Rp100.000.000 (seratus juta rupiah) paling lambat 10 Januari 2027; ' +
      'Termin 2: Rp100.000.000 (seratus juta rupiah) paling lambat [.....]');
  });

  it('lunas di muka', () => {
    const t = buatDraft(isianLengkap('2D', { pembayaran: { skema: 'lunas', termin: [] } }), tpl('2D'));
    expect(t.teksPolos).toContain('Termin pembayaran: lunas di muka sebelum layanan dimulai');
  });

  it('keRuns menyorot kurung siku kecuali tempat meterai', () => {
    expect(keRuns('A: [x] b')).toEqual([{ teks: 'A: ' }, { teks: '[x]', sorot: true }, { teks: ' b' }]);
    expect(keRuns('[meterai Rp10.000]')).toEqual([{ teks: '[meterai Rp10.000]' }]);
  });

  it('crc32 standar', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});
