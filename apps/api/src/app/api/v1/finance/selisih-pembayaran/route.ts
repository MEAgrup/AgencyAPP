/**
 * GET /api/v1/finance/selisih-pembayaran?periode=YYYY-MM — Rekap Selisih
 * Pembayaran (permintaan Syifa, Finance, 2026-12-01): verifikasi yang selisihnya
 * diputuskan TIDAK ditagih ulang, per bulan tanggal diterima, plus total selisih
 * bulan itu. Read-only, turunan murni `payment_verifications`.
 *
 * Gerbang sama dengan antrean Finance (`canReadFinanceQueue`: Finance semua
 * level, OD, Director) — selain itu 403, bukan daftar kosong. `periode` kosong
 * = bulan berjalan (WIB); bentuk salah → 400 `[periode harus dalam bentuk YYYY-MM]`.
 */
import { tz } from '@cdps/core';
import { finance } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { readAsActor } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { rekapSelisihPembayaranToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const raw = new URL(request.url).searchParams.get('periode');
    const periode = raw && raw.trim() !== '' ? raw.trim() : tz.dateString(new Date()).slice(0, 7);
    const rekap = await readAsActor(actor, (sql) => finance.rekapSelisihPembayaran(sql, actor, periode));
    return json({ data: rekapSelisihPembayaranToWire(rekap) });
  });
}
