import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import IsianForm from '@/components/branddeck/IsianForm';
import {
  formDariNilai, formKosong, nilaiBerbentukForm, nilaiDariForm, ringkasIsian, type KonteksForm,
} from '@/lib/branddeck-isian';
import { KUNCI_ISIAN } from '@/lib/branddeck';

const ctx: KonteksForm = {
  channel: 'tiktok',
  kewajiban: [
    { kunci: 'a14:budget_iklan', label: 'Budget iklan', sumber: 'A-14' },
    { kunci: 'e12:7', label: 'Kirim sampel produk', sumber: 'E-12' },
  ],
  kataKunci: [{ channel: 'tiktok', keyword: 'gamis contoh' }, { channel: 'shopee', keyword: 'kata kunci contoh' }],
  sku: [
    { channel: 'tiktok', id: '173', nama: 'Gamis Contoh A', gmv: 15000000, punya_id_platform: true },
    { channel: 'tiktok', id: 'Produk lama', nama: 'Produk lama', gmv: null, punya_id_platform: false },
  ],
};

describe('formulir isian — setiap kunci punya formulir biasa (tanpa JSON)', () => {
  it('semua kunci isian di layar punya definisi formulir', () => {
    for (const k of KUNCI_ISIAN) {
      const f = formKosong(k.kunci, ctx);
      expect(f.jenis, k.kunci).toBeTruthy();
    }
  });

  it('persona: baris kosong dibuang, kolom wajib diperiksa', () => {
    const r = nilaiDariForm('persona', { jenis: 'baris', baris: [
      { kelompok: ' Muslimah muda ', usia: '20–28', kota: 'Kota Contoh', pemicu: 'Pesta' },
      { kelompok: '', usia: '', kota: '', pemicu: '' },
    ] });
    expect(r).toEqual({ ok: true, nilai: [{ kelompok: 'Muslimah muda', usia: '20–28', kota: 'Kota Contoh', pemicu: 'Pesta' }] });
    const g = nilaiDariForm('persona', { jenis: 'baris', baris: [{ kelompok: 'A', usia: '', kota: 'B', pemicu: 'C' }] });
    expect(g).toEqual({ ok: false, pesan: 'Baris 1: kolom Usia wajib diisi.' });
  });

  it('klaim: daftar teks', () => {
    expect(nilaiDariForm('klaim_boleh', { jenis: 'daftarTeks', item: [' Adem ', ''] })).toEqual({ ok: true, nilai: ['Adem'] });
  });

  it('langkah berikutnya: tanggal dari date picker', () => {
    expect(nilaiDariForm('langkah_berikutnya', { jenis: 'baris', baris: [{ langkah: 'Finalisasi', tanggal: '2026-12-20' }] }))
      .toEqual({ ok: true, nilai: [{ langkah: 'Finalisasi', tanggal: '2026-12-20' }] });
    expect(nilaiDariForm('langkah_berikutnya', { jenis: 'baris', baris: [{ langkah: 'Finalisasi', tanggal: '' }] }).ok).toBe(false);
  });

  it('posisi GMV kategori: posisi jadi angka', () => {
    expect(nilaiDariForm('posisi_gmv_kategori', { jenis: 'posisi', tanggal: '2026-12-16', sumber: 'Analitik Toko', peringkat: [{ toko: 'Toko A', posisi: '3' }, { toko: '', posisi: '' }] }))
      .toEqual({ ok: true, nilai: { tanggal: '2026-12-16', sumber: 'Analitik Toko', peringkat: [{ toko: 'Toko A', posisi: 3 }] } });
  });

  it('volume kata kunci: baris dari Strategi channel terpilih, pemisah ribuan dibuang', () => {
    const f = formKosong('volume_kata_kunci', ctx);
    expect(f).toEqual({ jenis: 'kataKunci', baris: [{ keyword: 'gamis contoh', volume: '' }] });
    expect(nilaiDariForm('volume_kata_kunci', { jenis: 'kataKunci', baris: [{ keyword: 'gamis contoh', volume: '25.000' }] }))
      .toEqual({ ok: true, nilai: [{ keyword: 'gamis contoh', volume: 25000 }] });
  });

  it('lini produk & listing grup: centang produk', () => {
    expect(nilaiDariForm('lini_produk', { jenis: 'produk', baris: [{ nama: 'Basic', ids: ['173', '173'] }] }))
      .toEqual({ ok: true, nilai: [{ nama: 'Basic', sku_ids: ['173'] }] });
    expect(nilaiDariForm('listing_grup', { jenis: 'produk', baris: [{ nama: 'Grup', ids: ['173'] }] }))
      .toEqual({ ok: true, nilai: [{ nama: 'Grup', platform_product_ids: ['173'] }] });
    expect(nilaiDariForm('lini_produk', { jenis: 'produk', baris: [{ nama: 'Basic', ids: [] }] }).ok).toBe(false);
  });

  it('tanggal kewajiban: satu baris per kewajiban Strategi, tanpa ID tampil', () => {
    const { form } = formDariNilai('tanggal_kewajiban', [{ kunci: 'a14:budget_iklan', tanggal: '2026-12-20' }], ctx);
    expect(form).toEqual({ jenis: 'kewajiban', baris: [
      { kunci: 'a14:budget_iklan', label: 'Budget iklan', sumber: 'A-14', tanggal: '2026-12-20' },
      { kunci: 'e12:7', label: 'Kirim sampel produk', sumber: 'E-12', tanggal: '' },
    ] });
    expect(nilaiDariForm('tanggal_kewajiban', form)).toEqual({ ok: true, nilai: [{ kunci: 'a14:budget_iklan', tanggal: '2026-12-20' }] });
    expect(ringkasIsian('tanggal_kewajiban', [{ kunci: 'a14:budget_iklan', tanggal: '2026-12-20' }], ctx)).toEqual(['Budget iklan: 2026-12-20']);
  });

  it('nilai tersimpan berbentuk formulir terisi ulang apa adanya', () => {
    const nilai = [{ kelompok: 'Muslimah muda', usia: '20–28', kota: 'Kota Contoh', pemicu: 'Pesta' }];
    const r = formDariNilai('persona', nilai, ctx);
    expect(r.lama).toBeNull();
    expect(nilaiDariForm('persona', r.form)).toEqual({ ok: true, nilai });
    expect(nilaiBerbentukForm('persona', nilai, ctx)).toBe(true);
  });

  it('nilai lama berupa teks bebas: tidak crash, ditandai untuk diisi ulang', () => {
    const r = formDariNilai('persona', 'Teks bebas lama', ctx);
    expect(r.lama).toBe('Teks bebas lama');
    expect(r.form).toEqual(formKosong('persona', ctx));
    expect(nilaiBerbentukForm('persona', 'Teks bebas lama', ctx)).toBe(false);
    expect(ringkasIsian('tanggal_kewajiban', 'Teks bebas lama kewajiban', ctx)).toEqual(['(format lama) Teks bebas lama kewajiban']);
    // pesan utama memang teks biasa
    expect(nilaiBerbentukForm('pesan_utama', 'Nyaman dan elegan', ctx)).toBe(true);
  });
});

describe('IsianForm — render', () => {
  const noop = () => {};
  it('teks lama tampil sebagai peringatan + rujukan, formulir tetap tampil', () => {
    const html = renderToStaticMarkup(
      <IsianForm kunci="persona" label="Kelompok pembeli (persona)" nilaiTersimpan="Teks bebas lama" ctx={ctx} sibuk={false} onSimpan={noop} />,
    );
    expect(html).toContain('alertWarning');
    expect(html).toContain('Teks bebas lama');
    expect(html).toContain('Pemicu beli');
    expect(html).not.toMatch(/JSON/i);
  });

  it('tanggal kewajiban: label ramah + date picker, tanpa kode mentah', () => {
    const html = renderToStaticMarkup(
      <IsianForm kunci="tanggal_kewajiban" label="Tanggal kewajiban klien" nilaiTersimpan={undefined} ctx={ctx} sibuk={false} onSimpan={noop} />,
    );
    expect(html).toContain('Budget iklan');
    expect(html).toContain('type="date"');
    expect(html).not.toContain('budget_iklan');
    expect(html).not.toContain('a14:');
  });

  it('lini produk: daftar produk channel terpilih sebagai centang', () => {
    const html = renderToStaticMarkup(
      <IsianForm kunci="lini_produk" label="Lini produk" nilaiTersimpan={undefined} ctx={ctx} sibuk={false} onSimpan={noop} />,
    );
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('Gamis Contoh A');
  });
});
