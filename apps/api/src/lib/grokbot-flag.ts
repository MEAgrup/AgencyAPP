/**
 * M21 Tugas Grok Bot — flag & konfigurasi (docs/prd/CDPS_Module21_Tugas_Grok_Bot.md
 * Rule 17, §9.1). `GROKBOT_ENABLED !== '1'` ⇒ fail-closed: route user menjawab
 * 503 `[Fitur Grok Bot belum aktif]`, route mesin (MCP) 404
 * `[integrasi Grok Bot belum dikonfigurasi]`. Env yang hilang tidak pernah
 * membuka modul.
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

/**
 * Respons 503 untuk route USER saat modul mati: menu FE bisa menyala lebih dulu
 * (dua flag terpisah), jadi halaman harus menerima pesan BI yang jelas —
 * `[Fitur Grok Bot belum aktif]` — bukan 404 seolah tugasnya tidak ada.
 * Route mesin (MCP, tick) tetap memakai `grokDisabledResponse` (404).
 */
export function grokUserDisabledResponse(): Response {
  return json({ ok: false, error: grokbot.MSG_FITUR_BELUM_AKTIF }, 503);
}

/** withGrokEnabled: jalankan `fn` (route user) hanya bila flag menyala. */
export async function withGrokEnabled(fn: () => Promise<Response>): Promise<Response> {
  if (!grokEnabled()) return grokUserDisabledResponse();
  return fn();
}
