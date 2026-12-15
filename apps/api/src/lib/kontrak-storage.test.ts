/** WhatsApp MEA Lembar Data D — default nomor website, env menimpa (keputusan pemilik 15 Des 2026). */
import { afterEach, describe, expect, it } from 'vitest';
import { whatsappMea } from './kontrak-storage';

describe('whatsappMea', () => {
  const awal = process.env.KONTRAK_WHATSAPP_MEA;
  afterEach(() => {
    if (awal === undefined) delete process.env.KONTRAK_WHATSAPP_MEA;
    else process.env.KONTRAK_WHATSAPP_MEA = awal;
  });

  it('env kosong ⇒ nomor resmi di website MEA', () => {
    delete process.env.KONTRAK_WHATSAPP_MEA;
    expect(whatsappMea()).toBe('0821-1793-2648');
    process.env.KONTRAK_WHATSAPP_MEA = '   ';
    expect(whatsappMea()).toBe('0821-1793-2648');
  });

  it('env diisi ⇒ menimpa default', () => {
    process.env.KONTRAK_WHATSAPP_MEA = '080000000009';
    expect(whatsappMea()).toBe('080000000009');
  });
});
