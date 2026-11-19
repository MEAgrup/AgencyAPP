/**
 * Pemicu dispatch berbasis kejadian (plan v4 §9): dipanggil route SETELAH
 * transaksi domain commit — brief disubmit (a), "Kirim feedback" (b), slot
 * dilepas oleh tool call / pembatalan (c). Kegagalan dispatch TIDAK pernah
 * menggagalkan aksi user: run tetap `antre` dan diambil pemicu berikutnya
 * atau sweeper.
 */
import { grokbot } from '@cdps/domain';
import { db } from './db';
import { grokConfig, grokEnabled } from './grokbot-flag';
import { makeGrokWebhookSender } from './grok-webhook';

export async function dispatchGrokQueue(): Promise<grokbot.DispatchSummary | null> {
  if (!grokEnabled()) return null;
  const send = makeGrokWebhookSender();
  if (!send) return null;
  try {
    return await grokbot.claimAndDispatch(db(), grokConfig(), send);
  } catch (e) {
    console.error('[grokbot] dispatch gagal', e instanceof Error ? e.message : e);
    return null;
  }
}
