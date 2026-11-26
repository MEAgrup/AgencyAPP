import { describe, expect, it } from 'vitest';
import { fixtureKlienWellness } from './klien-wellness.fixture';
import { validasiNarasi } from './narasi';
import { MSG_NARASI_PANJANG, MSG_NARASI_SLOT } from './pesan';
import { rakitBrandDeck } from './rakit';

describe('validasiNarasi (§2.8)', () => {
  const { payload } = rakitBrandDeck(fixtureKlienWellness());

  it('slot dikenal dan dalam batas → null', () => {
    expect(validasiNarasi(payload, { 'A2.ringkasan': 'Ringkas.' })).toBeNull();
  });

  it('slot tidak dikenal → pesan baku', () => {
    expect(validasiNarasi(payload, { 'B6.shopee.catatanLaju': 'x' })).toBe(MSG_NARASI_SLOT);
    expect(validasiNarasi(payload, { 'Z9.apa': 'x' })).toBe(MSG_NARASI_SLOT);
  });

  it('melebihi 280 karakter (tesis 120) → pesan baku', () => {
    expect(validasiNarasi(payload, { 'A2.ringkasan': 'a'.repeat(281) })).toBe(MSG_NARASI_PANJANG);
    expect(validasiNarasi(payload, { 'A2.ringkasan': 'a'.repeat(280) })).toBeNull();
    expect(validasiNarasi(payload, { 'T.arah': 'a'.repeat(121) })).toBe(MSG_NARASI_PANJANG);
  });
});
