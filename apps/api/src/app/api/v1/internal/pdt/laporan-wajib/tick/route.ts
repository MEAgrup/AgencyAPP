/**
 * /api/v1/internal/pdt/laporan-wajib/tick — pengingat harian Laporan PDT wajib
 * (PDT-WAJIB-STRG, katalog v35). Vercel Cron memanggil GET pukul 08:07 WIB.
 *
 * Gerbang secret sama dengan semua tick lain (`@/lib/tick-auth`): secret yang
 * belum disetel = tertutup. Idempoten: `pdtWajib.tickPengingat` mengirim paling
 * banyak satu notifikasi per AM per bulan laporan per tahap.
 */
import { pdtWajib } from '@cdps/domain';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { tickSecretOk } from '@/lib/tick-auth';

async function run(request: Request): Promise<Response> {
  return handle(async () => {
    if (!tickSecretOk(request)) return json({ error: 'unauthorized' }, 401);
    return json(await pdtWajib.tickPengingat(db()));
  });
}

export const GET = run;
export const POST = run;
