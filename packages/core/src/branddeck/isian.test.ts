import { describe, expect, it } from 'vitest';
import {
  kewajibanPerluTanggal, labelAsetKlien, petaTanggalKewajiban, tanggalIsoSah, validasiIsian,
} from './isian';
import { fixtureKlienWellness } from './klien-wellness.fixture';
import { isNilai } from './nilai';
import { rakitBrandDeck } from './rakit';
import type { BrandDeckInput, BrandDeckPayload, Nilai } from './types';

const ok = (r: ReturnType<typeof validasiIsian>): unknown => {
  if (!r.ok) throw new Error(r.pesan);
  return r.nilai;
};
const gagal = (r: ReturnType<typeof validasiIsian>): string => {
  if (r.ok) throw new Error('seharusnya ditolak');
  return r.pesan;
};

describe('validasiIsian — teks bebas untuk isian terstruktur ditolak dengan pesan jelas', () => {
  it.each([
    'persona', 'lini_produk', 'kutipan_ulasan', 'klaim_boleh', 'klaim_tidak_boleh', 'listing_grup',
    'posisi_gmv_kategori', 'volume_kata_kunci', 'tindakan_b6', 'langkah_berikutnya', 'tanggal_kewajiban',
  ] as const)('%s: teks biasa ditolak', (k) => {
    const p = gagal(validasiIsian(k, 'Ibu-ibu suka arisan', { kunciKewajiban: ['a14:budget_iklan'] }));
    expect(p).toMatch(/^\[isian .+ tidak sah: .+\]$/);
  });

  it('pesan utama & wawasan: teks dirapikan, kosong ditolak', () => {
    expect(ok(validasiIsian('pesan_utama', '  Nyaman dan elegan  '))).toBe('Nyaman dan elegan');
    expect(gagal(validasiIsian('pesan_utama', '   '))).toContain('teks wajib diisi');
    expect(gagal(validasiIsian('wawasan_affiliate', ['x']))).toContain('teks wajib diisi');
  });

  it('persona: baris kosong dibuang, kolom wajib, maksimal 2 baris', () => {
    const v = ok(validasiIsian('persona', [
      { kelompok: ' Muslimah muda ', usia: '20–28', kota: 'Makassar', pemicu: 'Pesta' },
      { kelompok: '', usia: '', kota: '', pemicu: '' },
    ]));
    expect(v).toEqual([{ kelompok: 'Muslimah muda', usia: '20–28', kota: 'Makassar', pemicu: 'Pesta' }]);
    expect(gagal(validasiIsian('persona', [{ kelompok: 'A', usia: '', kota: 'B', pemicu: 'C' }]))).toContain('baris 1: kolom Usia wajib diisi');
    const tiga = Array.from({ length: 3 }, () => ({ kelompok: 'A', usia: '1', kota: 'B', pemicu: 'C' }));
    expect(gagal(validasiIsian('persona', tiga))).toContain('maksimal 2');
  });

  it('klaim: daftar teks, minimal satu', () => {
    expect(ok(validasiIsian('klaim_boleh', [' Adem ', '', 'Tidak menerawang']))).toEqual(['Adem', 'Tidak menerawang']);
    expect(gagal(validasiIsian('klaim_tidak_boleh', ['', ' ']))).toContain('minimal satu');
  });

  it('kutipan ulasan, langkah, tindakan: kolom & tanggal wajib', () => {
    expect(ok(validasiIsian('kutipan_ulasan', [{ teks: 'Adem', produk: 'Gamis Y', sumber: 'Ulasan TikTok' }]))).toHaveLength(1);
    expect(gagal(validasiIsian('kutipan_ulasan', [{ teks: 'Adem', produk: '', sumber: 'x' }]))).toContain('Produk');
    expect(ok(validasiIsian('langkah_berikutnya', [{ langkah: 'Finalisasi', tanggal: '2026-12-20' }]))).toEqual([{ langkah: 'Finalisasi', tanggal: '2026-12-20' }]);
    expect(gagal(validasiIsian('langkah_berikutnya', [{ langkah: 'Finalisasi', tanggal: '2026-02-30' }]))).toContain('tanggal yang sah');
    expect(gagal(validasiIsian('tindakan_b6', [{ aksi: 'Konten', pic: '', tanggal: '2026-12-20' }]))).toContain('PIC');
  });

  it('posisi GMV kategori: tanggal, sumber, peringkat bulat', () => {
    const v = ok(validasiIsian('posisi_gmv_kategori', {
      tanggal: '2026-12-16', sumber: ' Analitik Toko ', peringkat: [{ toko: 'Toko A', posisi: '3' }, { toko: '', posisi: '' }],
    }));
    expect(v).toEqual({ tanggal: '2026-12-16', sumber: 'Analitik Toko', peringkat: [{ toko: 'Toko A', posisi: 3 }] });
    expect(gagal(validasiIsian('posisi_gmv_kategori', { tanggal: '', sumber: 'x', peringkat: [] }))).toContain('Tanggal panel');
    expect(gagal(validasiIsian('posisi_gmv_kategori', { tanggal: '2026-12-16', sumber: 'x', peringkat: [{ toko: 'A', posisi: '1,5' }] }))).toContain('angka bulat');
  });

  it('volume kata kunci: angka dengan pemisah ribuan diterima', () => {
    expect(ok(validasiIsian('volume_kata_kunci', [{ keyword: 'gamis contoh', volume: '25.000' }, { keyword: 'gamis', volume: 1500 }])))
      .toEqual([{ keyword: 'gamis contoh', volume: 25000 }, { keyword: 'gamis', volume: 1500 }]);
    expect(gagal(validasiIsian('volume_kata_kunci', [{ keyword: 'gamis', volume: 'banyak' }]))).toContain('Volume harus angka');
  });

  it('lini produk & listing grup: nama + minimal satu produk', () => {
    expect(ok(validasiIsian('lini_produk', [{ nama: 'Basic', sku_ids: ['p1', 'p1', 'p2'] }]))).toEqual([{ nama: 'Basic', sku_ids: ['p1', 'p2'] }]);
    expect(gagal(validasiIsian('lini_produk', [{ nama: 'Basic', sku_ids: [] }]))).toContain('pilih minimal satu produk');
    expect(ok(validasiIsian('listing_grup', [{ nama: 'Grup A', platform_product_ids: ['pp-1'] }]))).toEqual([{ nama: 'Grup A', platform_product_ids: ['pp-1'] }]);
  });

  it('tanggal kewajiban: hanya kunci kewajiban Strategi aktif, tanpa ganda', () => {
    const opsi = { kunciKewajiban: ['a14:budget_iklan', 'e12:7'] };
    expect(ok(validasiIsian('tanggal_kewajiban', [{ kunci: 'a14:budget_iklan', tanggal: '2026-12-20' }, { kunci: 'e12:7', tanggal: '' }], opsi)))
      .toEqual([{ kunci: 'a14:budget_iklan', tanggal: '2026-12-20' }]);
    expect(gagal(validasiIsian('tanggal_kewajiban', [{ kunci: 'a14:video', tanggal: '2026-12-20' }], opsi))).toContain('tidak ada di Strategi');
    expect(gagal(validasiIsian('tanggal_kewajiban', [{ kunci: 'e12:7', tanggal: '2026-12-20' }, { kunci: 'e12:7', tanggal: '2026-12-21' }], opsi))).toContain('dua kali');
    expect(gagal(validasiIsian('tanggal_kewajiban', [{ kunci: 'e12:7', tanggal: '2026-12-20' }]))).toContain('belum punya kewajiban');
    // bentuk lama tetap diterima dan dinormalisasi ke kunci stabil
    expect(ok(validasiIsian('tanggal_kewajiban', [{ ketergantungan_id: '7', tanggal: '2026-12-22' }], opsi))).toEqual([{ kunci: 'e12:7', tanggal: '2026-12-22' }]);
  });

  it('tanggalIsoSah menolak tanggal fiktif', () => {
    expect(tanggalIsoSah('2026-12-17')).toBe(true);
    expect(tanggalIsoSah('2026-13-01')).toBe(false);
    expect(tanggalIsoSah('17/12/2026')).toBe(false);
  });
});

describe('kewajiban klien yang perlu tanggal (A-14 + E-12) — tanpa ID internal di layar', () => {
  it('label ramah untuk semua kode aset, kode baru dirapikan', () => {
    expect(labelAsetKlien('budget_iklan')).toBe('Budget iklan');
    expect(labelAsetKlien('host_live')).toBe('Host live');
    expect(labelAsetKlien('akses_gudang')).toBe('Akses gudang');
  });

  it('A-14 selalu, E-12 hanya yang belum bertanggal', () => {
    const k = kewajibanPerluTanggal({
      asetDariKlien: ['budget_iklan', 'budget_iklan', 'foto_produk'],
      ketergantungan: [{ id: '7', item: 'Kirim sampel', kapan: 'minggu 2' }, { id: '8', item: 'Akses ads', kapan: '2026-12-01' }],
    });
    expect(k).toEqual([
      { kunci: 'e12:7', label: 'Kirim sampel', sumber: 'E-12' },
      { kunci: 'a14:budget_iklan', label: 'Budget iklan', sumber: 'A-14' },
      { kunci: 'a14:foto_produk', label: 'Foto produk', sumber: 'A-14' },
    ]);
  });

  it('peta tanggal membaca bentuk kini dan bentuk lama, abaikan teks', () => {
    expect(petaTanggalKewajiban('Top up budget iklan weekly').size).toBe(0);
    const m = petaTanggalKewajiban([{ kunci: 'a14:budget_iklan', tanggal: '2026-12-20' }, { ketergantungan_id: 7, tanggal: '2026-12-21' }, { kunci: 'x', tanggal: 'besok' }]);
    expect([...m.entries()]).toEqual([['a14:budget_iklan', '2026-12-20'], ['e12:7', '2026-12-21']]);
  });
});

function c1(p: BrandDeckPayload): { item: Nilai; tanggal: Nilai }[] {
  const s = p.slides.find((x) => x.kode === 'C1');
  if (!s) throw new Error('C1 tidak ada');
  return s.data.kewajibanKlien as { item: Nilai; tanggal: Nilai }[];
}

function denganAset(f: BrandDeckInput): BrandDeckInput {
  f.strategi.asetDariKlien = ['budget_iklan'];
  return f;
}

describe('C1 — aset A-14 berlabel ramah dan tanggalnya bisa diisi (QC-17 lolos)', () => {
  it('tanpa tanggal: label "Budget iklan" (bukan kode mentah), QC-17 menunjuk tanggal kewajiban', () => {
    const { payload } = rakitBrandDeck(denganAset(fixtureKlienWellness()));
    const baris = c1(payload).find((b) => b.item.nilai === 'Budget iklan');
    expect(baris).toBeDefined();
    expect(c1(payload).some((b) => b.item.nilai === 'budget_iklan')).toBe(false);
    expect(baris!.tanggal.status).toBe('perlu_data');
    const q = payload.qc.find((x) => x.id === 'QC-17' && x.pesan.includes('C1'));
    expect(q?.hasil).toBe('gagal');
  });

  it('dengan isian tanggal kewajiban: tanggal tampil dan QC-17 C1 tidak gagal lagi', () => {
    const f = denganAset(fixtureKlienWellness());
    // isian terbaru menggantikan yang lama: AM mengisi semua kewajiban dalam satu formulir
    f.isian.push({ id: 999, kunci: 'tanggal_kewajiban', channel: null, nilai: [{ kunci: 'e12:KTG-1', tanggal: '2026-12-07' }, { kunci: 'a14:budget_iklan', tanggal: '2026-12-20' }] });
    const { payload } = rakitBrandDeck(f);
    const baris = c1(payload).find((b) => b.item.nilai === 'Budget iklan')!;
    expect(isNilai(baris.tanggal)).toBe(true);
    expect(baris.tanggal.nilai).toBe('2026-12-20');
    expect(payload.qc.some((x) => x.id === 'QC-17' && x.hasil === 'gagal' && x.pesan.includes('slide C1'))).toBe(false);
  });

  it('E-12 tanpa tanggal: kunci stabil e12:<id> mengisi tanggal', () => {
    const f = fixtureKlienWellness();
    f.strategi.ketergantungan = [{ id: '41', item: 'Kirim sampel produk', kapan: 'awal bulan' }];
    f.isian.push({ id: 998, kunci: 'tanggal_kewajiban', channel: null, nilai: [{ kunci: 'e12:41', tanggal: '2026-12-05' }] });
    const { payload } = rakitBrandDeck(f);
    expect(c1(payload).find((b) => b.item.nilai === 'Kirim sampel produk')!.tanggal.nilai).toBe('2026-12-05');
  });
});
