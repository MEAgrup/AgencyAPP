import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ api: {} }));
vi.mock('@/lib/clients', () => ({ getClient: vi.fn() }));

import { perbaikanSetelahTimpa, type PdtPerbaikan } from './pdt';

const p = (x: Partial<PdtPerbaikan>): PdtPerbaikan => ({
  kode: 'berkas_tidak_dikenali', berkas: null, modul_kode: null, judul: '', masalah: '', perbaikan: '', menghalangi: false, pihak: 'pengunggah', ...x,
});

describe('perbaikanSetelahTimpa — pratinjau sesudah memilih Timpa Modul', () => {
  const daftar = [
    p({ kode: 'berkas_wajib_kurang', modul_kode: 'tt_shop_analytics', menghalangi: true }),
    p({ berkas: 'a.xlsx' }),
    p({ berkas: 'rusak.xlsx', kode: 'berkas_rusak' }),
  ];
  it('tanpa pilihan, semuanya tampil', () => {
    expect(perbaikanSetelahTimpa(daftar, {})).toHaveLength(3);
    expect(perbaikanSetelahTimpa(daftar, { 'a.xlsx': '' })).toHaveLength(3);
  });
  it('menunjuk berkas sebagai modul wajib menutup keduanya; berkas rusak tetap tampil', () => {
    expect(perbaikanSetelahTimpa(daftar, { 'a.xlsx': 'tt_shop_analytics', 'rusak.xlsx': 'tt_video' }).map((x) => x.kode)).toEqual(['berkas_rusak']);
  });
  it('memilih modul lain tidak menutup berkas wajib yang kurang', () => {
    expect(perbaikanSetelahTimpa(daftar, { 'a.xlsx': 'tt_video' }).map((x) => x.kode)).toEqual(['berkas_wajib_kurang', 'berkas_rusak']);
  });
});
