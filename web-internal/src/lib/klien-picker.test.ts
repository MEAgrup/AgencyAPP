import { describe, expect, it } from 'vitest';
import { cariKlien, opsiKlienCari, type KlienCari } from './klien-picker';

const LIST: KlienCari[] = [
  { id: 'CLI-202612-0012', toko: 'Dapur Cokelat', nama_pic: 'Rina' },
  { id: 'CLI-202612-0007', toko: 'iSleep Official Store', nama_pic: 'Budi' },
  { id: 'CLI-202612-0003', toko: 'glowdoc', nama_pic: 'Sari Dewi' },
];
const ids = (q: string) => cariKlien(LIST, q).map((c) => c.id);
const siap = { loading: false };

describe('cariKlien', () => {
  it('query kosong / spasi saja mengembalikan semua klien, urutan tetap', () => {
    expect(cariKlien(LIST, '')).toEqual(LIST);
    expect(cariKlien(LIST, '   ')).toEqual(LIST);
  });

  it('mencari di nama toko, nama PIC, dan ID tanpa peduli huruf besar', () => {
    expect(ids('ISLEEP')).toEqual(['CLI-202612-0007']);
    expect(ids('sari')).toEqual(['CLI-202612-0003']);
    expect(ids('0012')).toEqual(['CLI-202612-0012']);
  });

  it('semua kata wajib cocok, urutannya bebas', () => {
    expect(ids('store isleep')).toEqual(['CLI-202612-0007']);
    expect(ids('isleep cokelat')).toEqual([]);
  });
});

describe('opsiKlienCari', () => {
  it('tanpa query: placeholder biasa + semua klien', () => {
    const o = opsiKlienCari('', LIST, '', siap);
    expect(o[0]).toEqual({ value: '', label: '— pilih klien —' });
    expect(o).toHaveLength(4);
  });

  it('menyaring dan menyebut jumlah yang cocok', () => {
    expect(opsiKlienCari('', LIST, 'glow', siap)).toEqual([
      { value: '', label: '— pilih klien (1 cocok) —' },
      { value: 'CLI-202612-0003', label: 'glowdoc (CLI-202612-0003)' },
    ]);
  });

  it('klien terpilih tetap ada walau tidak cocok, dan tidak ikut dihitung', () => {
    const o = opsiKlienCari('CLI-202612-0012', LIST, 'glow', siap);
    expect(o.map((x) => x.value)).toEqual(['', 'CLI-202612-0012', 'CLI-202612-0003']);
    expect(o[0].label).toBe('— pilih klien (1 cocok) —');
  });

  it('nol hasil disebut eksplisit', () => {
    expect(opsiKlienCari('', LIST, 'zzz', siap)).toEqual([{ value: '', label: 'Tidak ada klien yang cocok' }]);
  });

  it('klien dari tautan yang di luar daftar tetap punya opsi', () => {
    const o = opsiKlienCari('CLI-202611-0099', LIST, 'glow', siap);
    expect(o.map((x) => x.value)).toContain('CLI-202611-0099');
  });
});
