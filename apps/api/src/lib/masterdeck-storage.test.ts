/** M23 §2A.4 — bucket privat gambar Master Deck Lite: service-role key, tanpa signed URL, galat → 503 berpesan BI. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gambarStore, MasterDeckPenyimpananError, MSG_PENYIMPANAN_GAMBAR_BELUM_SIAP, MSG_PENYIMPANAN_GAMBAR_GAGAL } from './masterdeck-storage';

const awal = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
const pulih = (k: string, v: string | undefined): void => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };

describe('gambarStore', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://contoh.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'kunci-uji';
  });
  afterEach(() => {
    pulih('NEXT_PUBLIC_SUPABASE_URL', awal.url);
    pulih('SUPABASE_SERVICE_ROLE_KEY', awal.key);
    vi.restoreAllMocks();
  });

  it('belum dikonfigurasi → galat berpesan BI, nol panggilan jaringan', () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const f = vi.fn();
    expect(() => gambarStore(f)).toThrow(MSG_PENYIMPANAN_GAMBAR_BELUM_SIAP);
    expect(f).not.toHaveBeenCalled();
  });

  it('simpan: POST ke bucket dengan content-type gambar, tidak menimpa', async () => {
    const f = vi.fn<(u: string, i?: RequestInit) => Promise<Response>>(async () => new Response('{}'));
    await gambarStore(f).simpan('MDK-1/a b.png', new Uint8Array([1]), 'image/png');
    expect(f.mock.calls[0][0]).toBe('https://contoh.supabase.co/storage/v1/object/master-deck-gambar/MDK-1/a%20b.png');
    expect(f.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'image/png', 'x-upsert': 'false', Authorization: 'Bearer kunci-uji' } });
  });

  it('baca: mengembalikan byte apa adanya', async () => {
    const f = vi.fn(async () => new Response(new Uint8Array([9, 8, 7])));
    expect([...(await gambarStore(f).baca('x.png'))]).toEqual([9, 8, 7]);
  });

  it('penyimpanan menolak atau jaringan putus → pesan BI, tanpa membocorkan detail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tolak = gambarStore(async () => new Response('rahasia', { status: 500 }));
    await expect(tolak.baca('x.png')).rejects.toThrow(MSG_PENYIMPANAN_GAMBAR_GAGAL);
    const putus = gambarStore(async () => { throw new Error('ECONNRESET'); });
    await expect(putus.simpan('x.png', new Uint8Array([1]), 'image/png')).rejects.toBeInstanceOf(MasterDeckPenyimpananError);
  });
});
