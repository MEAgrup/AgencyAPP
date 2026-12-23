/**
 * GET/POST /api/v1/internal/ads/tick — kampanye iklan otomatis (2026-12-23,
 * docs/decisions/2026-12-23-alur-advertiser-dan-kampanye-otomatis.md):
 *
 *  1. `ads.mulaiKampanyeOtomatis` — kampanye `[Setting]` yang tanggal mulainya
 *     sudah tiba menjadi `[Active]`.
 *  2. `pdt.rekonsiliasiMetrikAdsPdt` — ROAS bulan yang laporannya sudah terbit
 *     disamakan dengan kampanye yang benar-benar tayang bulan itu. Dijalankan
 *     SESUDAH langkah 1 supaya kampanye yang baru tercatat jalan ikut terhitung.
 *
 * Vercel Cron tiap jam (`vercel.json`); keduanya idempoten. Gerbangnya rahasia
 * bersama yang fail-closed (`@/lib/tick-auth`), sama dengan tick lain. `tanggal`
 * (YYYY-MM-DD) di badan POST mengganti hari WIB untuk backfill/uji.
 */
import { tz } from '@cdps/core';
import { ads, pdt } from '@cdps/domain';
import { db } from '@/lib/db';
import { handle, json, readJson } from '@/lib/http';
import { tickSecretOk } from '@/lib/tick-auth';

interface Body {
  tanggal?: unknown;
}

async function runTick(override: string | null): Promise<Response> {
  const mulai = await ads.mulaiKampanyeOtomatis(db(), override ?? tz.dateString(new Date()));
  const metrik = await pdt.rekonsiliasiMetrikAdsPdt(db());
  return json({
    tanggal: mulai.tanggal,
    dimulai: mulai.dimulai,
    tertahan: mulai.tertahan,
    gagal: mulai.gagal,
    metrik: {
      diperiksa: metrik.diperiksa,
      ditulis_ulang: metrik.ditulisUlang.map((x) => ({ client_platform_id: x.clientPlatformId, periode: x.periode })),
      gagal: metrik.gagal.map((x) => ({ client_platform_id: x.clientPlatformId, periode: x.periode, alasan: x.alasan })),
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    if (!tickSecretOk(request)) return json({ error: 'unauthorized' }, 401);
    const body = await readJson<Body>(request).catch(() => ({}) as Body);
    return runTick(typeof body.tanggal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.tanggal) ? body.tanggal : null);
  });
}

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    if (!tickSecretOk(request)) return json({ error: 'unauthorized' }, 401);
    return runTick(null);
  });
}
