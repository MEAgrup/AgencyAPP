/**
 * M22-K6 (keputusan 2026-11-26 m22-k06-field-tanpa-rumah;
 * `docs/prd/CDPS_Module22_Brand_Deck.md` §6.1) — kunci opsional baru pada
 * `strategi_channel.kompetitor[]` melintasi wire dua arah.
 *
 * Yang dijaga: (1) baris yang dibangun `channelDraftToBody` di
 * `web-internal/src/components/strategi/SectionB.tsx` sampai ke input domain
 * dengan nama camelCase yang benar; (2) keluaran selalu memuat kelima kunci —
 * `null`/`[]` eksplisit bila kosong, tidak pernah dihilangkan (aturan rumah
 * wire.ts: kunci yang HILANG lebih berbahaya daripada null).
 */
import { describe, expect, it } from 'vitest';
import { strategi } from '@cdps/domain';
import { strategiChannelsFromWire, strategiKompetitorToWire } from './wire';

const KANAL = { channel: 'Shopee', status_channel: 'Eksisting' };

describe('B-9.1 kompetitor — kunci M22-K6 di wire', () => {
  // Persis bentuk yang `channelDraftToBody` kirim.
  const barisFe = {
    nama: 'Toko X',
    url: 'https://shopee.co.id/x',
    harga_sebanding: '89000',
    estimasi_penjualan_bulan: '300000000',
    isi_kemasan: '10',
    satuan: 'lembar',
    rating: '4.8',
    aktivitas: ['live', 'affiliate'],
    tanggal_pengamatan: '2026-11-20',
  };

  it('inbound: kelima kunci baru sampai ke input domain', () => {
    const [c] = strategiChannelsFromWire([{ ...KANAL, kompetitor: [barisFe] }]);
    expect(c.kompetitor).toEqual([
      {
        nama: 'Toko X',
        url: 'https://shopee.co.id/x',
        hargaSebanding: '89000',
        estimasiPenjualanBulan: '300000000',
        isiKemasan: '10',
        satuan: 'lembar',
        rating: '4.8',
        aktivitas: ['live', 'affiliate'],
        tanggalPengamatan: '2026-11-20',
      },
    ]);
  });

  it('inbound: kunci yang tidak dikirim (FE lama) menjadi null/[]', () => {
    const [c] = strategiChannelsFromWire([
      {
        ...KANAL,
        kompetitor: [
          { nama: 'Lama', url: '', harga_sebanding: '1', estimasi_penjualan_bulan: '2', rating: '' },
        ],
      },
    ]);
    expect(c.kompetitor?.[0]).toMatchObject({
      isiKemasan: null,
      satuan: null,
      rating: null,
      aktivitas: [],
      tanggalPengamatan: null,
    });
  });

  it('round-trip wire → domain (jsonb) → wire mempertahankan nilai', () => {
    const [c] = strategiChannelsFromWire([{ ...KANAL, kompetitor: [barisFe] }]);
    const tersimpan = strategi.kompetitorsOf([strategi.kompetitorToJson(c.kompetitor![0])]);
    expect(strategiKompetitorToWire(tersimpan[0])).toEqual(barisFe);
  });

  it('outbound: kunci opsional dikirim null/[] eksplisit, tidak pernah hilang', () => {
    const w = strategiKompetitorToWire({
      nama: 'Lama',
      url: '',
      hargaSebanding: '1',
      estimasiPenjualanBulan: '2',
    });
    expect(w).toEqual({
      nama: 'Lama',
      url: '',
      harga_sebanding: '1',
      estimasi_penjualan_bulan: '2',
      isi_kemasan: null,
      satuan: null,
      rating: null,
      aktivitas: [],
      tanggal_pengamatan: null,
    });
    expect(Object.keys(w)).toHaveLength(9);
  });
});
