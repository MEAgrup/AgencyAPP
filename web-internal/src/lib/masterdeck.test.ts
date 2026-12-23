import { describe, expect, it } from 'vitest';
import { awalPeriodeMasterDeck, LABEL_MODE_MASTER_DECK, masterDeckHtmlUrl, SISI_GAMBAR_MASTER_DECK, ukuranGambarMasterDeck } from './masterdeck';

describe('Master Deck — pembantu layar', () => {
  it('periode: weekly → Senin; bulanan & Lite → tanggal 1', () => {
    expect(awalPeriodeMasterDeck('weekly', '2026-11-18')).toBe('2026-11-16');
    expect(awalPeriodeMasterDeck('monthly', '2026-11')).toBe('2026-11-01');
    expect(awalPeriodeMasterDeck('lite', '2026-11')).toBe('2026-11-01');
    expect(awalPeriodeMasterDeck('lite', '')).toBeNull();
    expect(LABEL_MODE_MASTER_DECK.lite).toContain('Lite');
  });

  it('alamat dokumen: tampilan klien dan catatan internal adalah alamat yang berbeda', () => {
    expect(masterDeckHtmlUrl('MDK-202612-0001')).toBe('/api/v1/account/master-deck/MDK-202612-0001/html');
    expect(masterDeckHtmlUrl('MDK-202612-0001', { catatan: true })).toBe('/api/v1/account/master-deck/MDK-202612-0001/html?catatan=1');
  });

  it('gambar diperkecil ke sisi terpanjang, perbandingan tetap, tidak pernah diperbesar', () => {
    expect(ukuranGambarMasterDeck(3200, 1600)).toEqual({ lebar: SISI_GAMBAR_MASTER_DECK, tinggi: 800 });
    expect(ukuranGambarMasterDeck(400, 9000)).toEqual({ lebar: 71, tinggi: 1600 });
    expect(ukuranGambarMasterDeck(300, 200)).toEqual({ lebar: 300, tinggi: 200 });
    expect(ukuranGambarMasterDeck(9000, 1)).toEqual({ lebar: 1600, tinggi: 1 });
  });
});
