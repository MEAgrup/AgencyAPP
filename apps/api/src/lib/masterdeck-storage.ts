/**
 * M23 §2A.4 — penyimpanan gambar slot Master Deck Lite: bucket PRIVAT
 * `master-deck-gambar` lewat Storage REST dengan service-role key (pola sama
 * `kontrak-storage.ts`). Tidak ada signed URL: gambar hanya keluar lewat rute
 * `account/master-deck/{id}/gambar/{gid}` yang memeriksa izin baca deck, jadi
 * tautannya tidak bisa dibagikan ke luar. Service-role key tidak pernah sampai
 * ke browser.
 */
import type { masterdeck } from '@cdps/domain';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const MASTER_DECK_GAMBAR_BUCKET = 'master-deck-gambar';
export const MSG_PENYIMPANAN_GAMBAR_BELUM_SIAP = '[penyimpanan gambar Master Deck belum dikonfigurasi, hubungi admin]';
export const MSG_PENYIMPANAN_GAMBAR_GAGAL = '[penyimpanan gambar Master Deck sedang bermasalah, coba lagi]';

/** 503 — bucket belum dikonfigurasi atau sedang tidak menjawab. */
export class MasterDeckPenyimpananError extends Error {
  constructor(message = MSG_PENYIMPANAN_GAMBAR_BELUM_SIAP) {
    super(message);
    this.name = 'MasterDeckPenyimpananError';
  }
}

const enc = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

export function gambarStore(fetchImpl?: FetchLike): masterdeck.GambarStore {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const kunci = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !kunci) throw new MasterDeckPenyimpananError();
  const doFetch = fetchImpl ?? fetch;
  const auth = { apikey: kunci, Authorization: `Bearer ${kunci}` };
  const alamat = (path: string): string => `${url}/storage/v1/object/${MASTER_DECK_GAMBAR_BUCKET}/${enc(path)}`;
  const panggil = async (aksi: string, path: string, init: RequestInit): Promise<Response> => {
    const res = await doFetch(alamat(path), init).catch((e: unknown) => {
      console.error(`master-deck-gambar ${aksi}: ${e instanceof Error ? e.message : 'galat jaringan'}`);
      throw new MasterDeckPenyimpananError(MSG_PENYIMPANAN_GAMBAR_GAGAL);
    });
    if (!res.ok) {
      console.error(`master-deck-gambar ${aksi}: ${res.status}`);
      throw new MasterDeckPenyimpananError(MSG_PENYIMPANAN_GAMBAR_GAGAL);
    }
    return res;
  };
  return {
    async simpan(path, bytes, contentType): Promise<void> {
      await panggil('simpan', path, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': contentType, 'x-upsert': 'false' },
        body: bytes as unknown as BodyInit,
      });
    },
    async baca(path): Promise<Uint8Array> {
      return new Uint8Array(await (await panggil('baca', path, { method: 'GET', headers: auth })).arrayBuffer());
    },
  };
}
