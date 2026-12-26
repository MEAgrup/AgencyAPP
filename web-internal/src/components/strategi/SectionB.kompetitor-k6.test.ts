import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blankChannel, channelDraftToBody, type KompetitorDraft } from './SectionB';
import { BOTTLENECK_KINDS, KOMPETITOR_AKTIVITAS, KOMPETITOR_MAX } from '@/lib/strategi';

// M22-K6 / M22-K17 (keputusan 2026-11-26; `docs/prd/CDPS_Module22_Brand_Deck.md`
// §6.1): kompetitor B-9.1 diperluas (maks 5, lima kunci opsional) dan enum
// hambatan C-1 ditambah `efisiensi_iklan` + `creator`.

const SRC_B = readFileSync(join(__dirname, 'SectionB.tsx'), 'utf8');
const SRC_C = readFileSync(join(__dirname, 'SectionC.tsx'), 'utf8');

const baris = (k: Partial<KompetitorDraft>): KompetitorDraft => ({
  nama: 'Toko X',
  url: '',
  harga_sebanding: '89000',
  estimasi_penjualan_bulan: '300000000',
  isi_kemasan: '',
  satuan: '',
  rating: '',
  aktivitas: [],
  tanggal_pengamatan: '',
  ...k,
});

describe('B-9.1 kompetitor — M22-K6 di form', () => {
  it('batas 5 dan daftar aktivitas cermin domain', () => {
    expect(KOMPETITOR_MAX).toBe(5);
    expect([...KOMPETITOR_AKTIVITAS]).toEqual(['live', 'affiliate', 'voucher', 'bundling', 'iklan', 'konten']);
  });

  it('channelDraftToBody mengirim kunci baru; kosong → null/[]', () => {
    const ch = {
      ...blankChannel('Shopee'),
      kompetitor: [
        baris({
          isi_kemasan: '10',
          satuan: ' lembar ',
          rating: '4.8',
          aktivitas: ['live', 'iklan'],
          tanggal_pengamatan: '2026-11-20',
        }),
        baris({ nama: 'Toko Y' }),
      ],
    };
    const body = channelDraftToBody(ch) as { kompetitor: Record<string, unknown>[] };
    expect(body.kompetitor[0]).toMatchObject({
      isi_kemasan: '10',
      satuan: 'lembar',
      rating: '4.8',
      aktivitas: ['live', 'iklan'],
      tanggal_pengamatan: '2026-11-20',
    });
    expect(body.kompetitor[1]).toMatchObject({
      isi_kemasan: null,
      satuan: null,
      rating: null,
      aktivitas: [],
      tanggal_pengamatan: null,
    });
  });

  it('form memuat label kolom baru dalam Bahasa Indonesia', () => {
    for (const label of ['Isi kemasan', 'Satuan', 'Rating', 'Aktivitas', 'Tanggal pengamatan'])
      expect(SRC_B, `label "${label}" tidak ditemukan`).toContain(`>${label}<`);
  });
});

describe('C-1 hambatan — M22-K17 di form', () => {
  it('enum dan label baru ada', () => {
    expect(BOTTLENECK_KINDS).toContain('efisiensi_iklan');
    expect(BOTTLENECK_KINDS).toContain('creator');
    expect(SRC_C).toContain("efisiensi_iklan: 'Efisiensi iklan'");
    expect(SRC_C).toContain("creator: 'Creator'");
  });
});
