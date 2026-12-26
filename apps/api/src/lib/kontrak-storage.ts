/**
 * Draft Kontrak (SPK) Otomatis — dependensi luar untuk `packages/domain/kontrak`
 * (keputusan `docs/decisions/2026-12-15-draft-kontrak-otomatis.md`).
 *
 * - Template: dibaca dari `docs/legal/templates/` di disk saat runtime (bukan
 *   ditanam di kode). Next menyertakan direktori itu ke bundle lewat
 *   `outputFileTracingIncludes` di `next.config.ts`.
 * - Berkas: bucket PRIVAT `kontrak-draft` lewat Storage REST dengan service-role
 *   key (pola sama `pdt-storage.ts`); unduh selalu lewat signed URL berumur
 *   pendek. Service-role key tidak pernah sampai ke browser.
 * - Tanpa konfigurasi Supabase (dev lokal/CI tanpa storage) pemicu tetap membuat
 *   baris draft, tetapi dokumennya gagal dengan pesan BI (tombol Coba Lagi);
 *   aksi yang WAJIB menulis dokumen (Buat Ulang, Final) menjawab 503.
 */
import { kontrak as kontrakCore } from '@cdps/core';
import { kontrak } from '@cdps/domain';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const KONTRAK_BUCKET = 'kontrak-draft';
/** Umur signed URL unduh (detik) — plafon, bukan default yang bisa dilewati. */
export const KONTRAK_SIGNED_URL_MAX_DETIK = 5 * 60;
export const MSG_PENYIMPANAN_BELUM_SIAP = '[penyimpanan dokumen kontrak belum dikonfigurasi, hubungi admin]';

/** 503 — penyimpanan dokumen belum dikonfigurasi. */
export class KontrakPenyimpananError extends Error {
  constructor(message = MSG_PENYIMPANAN_BELUM_SIAP) {
    super(message);
    this.name = 'KontrakPenyimpananError';
  }
}

function config(): { url: string; serviceRoleKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

const enc = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

export function storeSupabase(fetchImpl?: FetchLike): kontrak.BerkasStore | null {
  const c = config();
  if (c === null) return null;
  const doFetch = fetchImpl ?? fetch;
  return {
    async simpan(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
      const res = await doFetch(`${c.url}/storage/v1/object/${KONTRAK_BUCKET}/${enc(path)}`, {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          apikey: c.serviceRoleKey,
          Authorization: `Bearer ${c.serviceRoleKey}`,
          'x-upsert': 'false',
        },
        body: bytes as unknown as BodyInit,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`gagal mengunggah dokumen kontrak: ${res.status} ${body}`.trim());
      }
    },
  };
}

/** Signed URL unduh untuk satu objek di bucket `kontrak-draft`. */
export async function signedUrlKontrak(path: string, namaBerkas: string, fetchImpl?: FetchLike): Promise<string> {
  const c = config();
  if (c === null) throw new KontrakPenyimpananError();
  const doFetch = fetchImpl ?? fetch;
  const res = await doFetch(`${c.url}/storage/v1/object/sign/${KONTRAK_BUCKET}/${enc(path)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: c.serviceRoleKey, Authorization: `Bearer ${c.serviceRoleKey}` },
    body: JSON.stringify({ expiresIn: KONTRAK_SIGNED_URL_MAX_DETIK }),
  });
  const body = (await res.json().catch(() => ({}))) as { signedURL?: string; message?: string };
  if (!res.ok || !body.signedURL) {
    throw new Error(`gagal membuat signed URL dokumen kontrak: ${res.status} ${body.message ?? ''}`.trim());
  }
  const sep = body.signedURL.includes('?') ? '&' : '?';
  return `${c.url}/storage/v1${body.signedURL}${sep}download=${encodeURIComponent(namaBerkas)}`;
}

let loader: kontrak.TemplateLoader | null = null;

/**
 * WhatsApp resmi MEA untuk Lembar Data D — konfigurasi sistem, BUKAN data per
 * klien. Env `KONTRAK_WHATSAPP_MEA` menimpa; kosong ⇒ nomor resmi di website
 * MEA (`kontrak.WHATSAPP_MEA_DEFAULT`, keputusan pemilik 15 Des 2026).
 */
export function whatsappMea(): string {
  const v = (process.env.KONTRAK_WHATSAPP_MEA ?? '').trim();
  return v === '' ? kontrakCore.WHATSAPP_MEA_DEFAULT : v;
}

/** Penyimpanan pengganti saat Supabase belum dikonfigurasi: setiap simpan gagal dengan pesan BI. */
const STORE_BELUM_SIAP: kontrak.BerkasStore = {
  async simpan(): Promise<void> {
    throw new KontrakPenyimpananError();
  },
};

/**
 * Dependensi generator. Tanpa konfigurasi storage, draft TETAP dibuat (baris +
 * nomor KTR) tetapi dokumennya gagal dengan pesan BI yang tampil di panel —
 * lebih jujur daripada diam-diam tidak membuat apa pun.
 */
export function kontrakDeps(fetchImpl?: FetchLike): kontrak.Deps {
  loader ??= kontrak.templateDariDisk();
  return { templates: loader, storage: storeSupabase(fetchImpl) ?? STORE_BELUM_SIAP, whatsappMea: whatsappMea() };
}

/** Versi wajib — untuk aksi yang harus menulis dokumen (Buat Ulang, Final). */
export function kontrakDepsWajib(): kontrak.Deps {
  if (config() === null) throw new KontrakPenyimpananError();
  return kontrakDeps();
}

/**
 * Pemicu draft otomatis dari route (setelah transaksi sales COMMIT). Tidak
 * pernah melempar: kegagalan sudah dicatat domain (audit `generate_gagal` +
 * tombol Coba Lagi), dan closing/negosiasi tidak boleh gagal karena kontrak.
 */
export async function pemicuKontrak(
  sql: Parameters<typeof kontrak.pemicuAman>[0], attemptId: string, opts: { cadangan?: boolean } = {},
): Promise<void> {
  try {
    await kontrak.pemicuAman(sql, kontrakDeps(), attemptId, opts);
  } catch {
    // pemicuAman sudah menelan error; ini sabuk pengaman kedua (mis. template hilang).
  }
}
