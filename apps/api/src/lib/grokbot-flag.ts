/**
 * M21 Tugas Grok Bot — flag & konfigurasi (docs/prd/CDPS_Module21_Tugas_Grok_Bot.md
 * Rule 17, §9.1). `GROKBOT_ENABLED !== '1'` ⇒ semua route modul menjawab 404
 * `[integrasi Grok Bot belum dikonfigurasi]` — fail-closed: env yang hilang
 * tidak pernah membuka modul.
 */
import { grokbot } from '@cdps/core';
import { json } from './http';

export function grokConfig(): grokbot.GrokConfig {
  return grokbot.configFromEnv(process.env);
}

export function grokEnabled(): boolean {
  return process.env.GROKBOT_ENABLED === '1';
}

/** Respons 404 baku saat modul mati. */
export function grokDisabledResponse(): Response {
  return json({ ok: false, error: grokbot.MSG_BELUM_DIKONFIGURASI }, 404);
}

/** withGrokEnabled: jalankan `fn` hanya bila flag menyala. */
export async function withGrokEnabled(fn: () => Promise<Response>): Promise<Response> {
  if (!grokEnabled()) return grokDisabledResponse();
  return fn();
}
