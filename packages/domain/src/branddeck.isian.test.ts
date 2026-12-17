import { describe, expect, it } from 'vitest';
import { kataKunciDariStrategi, petaPesananSku, pilihSku } from './branddeck';
import { fixtureKlienWellness } from '../../core/src/branddeck/klien-wellness.fixture';

describe('petaPesananSku — pesanan per SKU untuk harga per satuan A4', () => {
  it('TikTok memakai pesanan_sku, Shopee memakai pesanan; jatuh ke kolom lain bila kosong', () => {
    const rows = [
      { platform_product_id: 'P-1', nama_produk: 'Gamis Y', pesanan: null, pesanan_sku: 1314 },
      { platform_product_id: null, nama_produk: 'Tanpa ID', pesanan: 7, pesanan_sku: null },
      { platform_product_id: 'P-3', nama_produk: 'Kosong', pesanan: null, pesanan_sku: null },
    ];
    expect([...petaPesananSku('tiktok', rows).entries()]).toEqual([['P-1', 1314], ['Tanpa ID', 7]]);
    expect([...petaPesananSku('shopee', [{ platform_product_id: 'S-1', nama_produk: null, pesanan: '90', pesanan_sku: 95 }]).entries()]).toEqual([['S-1', 90]]);
  });
});

describe('pilihSku — pilihan produk formulir lini produk / pengelompokan listing', () => {
  it('per channel, tanpa duplikat, menandai produk tanpa ID platform', () => {
    const out = pilihSku([
      { platform: 'TikTok Shop', platform_product_id: '173', nama_produk: '[ Y ] Gamis', gmv: '242874598.00' },
      { platform: 'TikTok Shop', platform_product_id: '173', nama_produk: '[ Y ] Gamis', gmv: '1' },
      { platform: 'Shopee', platform_product_id: null, nama_produk: 'Produk lama', gmv: null },
      { platform: 'Lazada', platform_product_id: 'x', nama_produk: 'abaikan', gmv: '5' },
    ]);
    expect(out).toEqual([
      { channel: 'tiktok', id: '173', nama: '[ Y ] Gamis', gmv: 242874598, punyaIdPlatform: true },
      { channel: 'shopee', id: 'Produk lama', nama: 'Produk lama', gmv: null, punyaIdPlatform: false },
    ]);
  });

  it('dibatasi 50 produk per channel', () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({ platform: 'Shopee', platform_product_id: `S-${i}`, nama_produk: `P${i}`, gmv: 60 - i }));
    expect(pilihSku(rows)).toHaveLength(50);
  });
});

describe('kataKunciDariStrategi — baris formulir volume kata kunci', () => {
  it('kata kunci B-5.4 per channel deck, Tokopedia ikut TikTok, tanpa duplikat', () => {
    const s = fixtureKlienWellness().strategi;
    s.channel = [
      { ...s.channel[0], channel: 'Shopee', topKeyword: ['Patch Tidur', 'patch  tidur', ' '] },
      { ...s.channel[0], channel: 'Tokopedia', topKeyword: ['gamis contoh'] },
    ];
    expect(kataKunciDariStrategi(s)).toEqual([
      { channel: 'shopee', keyword: 'Patch Tidur' },
      { channel: 'tiktok', keyword: 'gamis contoh' },
    ]);
    expect(kataKunciDariStrategi(null)).toEqual([]);
  });
});
