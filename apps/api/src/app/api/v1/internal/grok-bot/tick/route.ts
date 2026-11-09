/**
 * GET/POST /api/v1/internal/grok-bot/tick — sweeper CADANGAN M21 (plan v4 §9, R-3).
 *
 * Job CDPS, terpisah dari routine Grok Bot. Vercel Cron `0 1-11 * * 1-5`
 * (UTC = 08–18 WIB, Sen–Jum); tick memeriksa jendelanya sendiri
 * (`GROKBOT_SWEEP_DAYS`/`GROKBOT_SWEEP_HOURS_WIB`) dan berakhir IDLE (1 query)
 * bila tidak ada run antre/dikirim/berjalan/gagal_kirim. Gerbang
 * `tickSecretOk` (fail-closed). Flag mati ⇒ 200 `{ nonaktif: true }` tanpa
 * menyentuh DB.
 */
import { grokbot } from '@cdps/domain';
import { db } from '@/lib/db';
import { makeGrokWebhookSender } from '@/lib/grok-webhook';
import { grokConfig, grokEnabled } from '@/lib/grokbot-flag';
import { errorJson, handle, json } from '@/lib/http';
import { tickSecretOk } from '@/lib/tick-auth';

async function run(request: Request): Promise<Response> {
  return handle(async () => {
    if (!tickSecretOk(request)) return errorJson('unauthorized', 401);
    if (!grokEnabled()) return json({ ok: true, nonaktif: true });
    const r = await grokbot.sweep(db(), grokConfig(), makeGrokWebhookSender());
    console.info(JSON.stringify({ evt: 'grok.sweep', idle: r.idle, alasan: r.alasan, stuck: r.stuck, diulang: r.diulang, gagal: r.gagal }));
    return json({
      ok: true, nonaktif: false, idle: r.idle, alasan: r.alasan, stuck: r.stuck, diulang: r.diulang, gagal: r.gagal,
      dispatch: r.dispatch ? { dikirim: r.dispatch.dikirim, ditolak: r.dispatch.ditolak, gagal_kirim: r.dispatch.gagalKirim } : null,
    });
  });
}

export async function GET(request: Request): Promise<Response> { return run(request); }
export async function POST(request: Request): Promise<Response> { return run(request); }
