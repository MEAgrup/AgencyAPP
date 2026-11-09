/**
 * Adapter webhook routine Grok Bot (plan v4 §10a): `POST GROKBOT_WEBHOOK_URL`
 * dengan `Authorization: Bearer GROKBOT_WEBHOOK_KEY`, JSON, timeout 10 s.
 * Mengembalikan port `WebhookSender` untuk domain; `null` bila env kosong
 * (domain tidak mendispatch). Log terstruktur TANPA body dan tanpa secret.
 */
import { grokbot as core } from '@cdps/core';
import type { grokbot } from '@cdps/domain';

export const WEBHOOK_TIMEOUT_MS = 10_000;

type FetchLike = (input: string, init: RequestInit) => Promise<{ status: number }>;

export function makeGrokWebhookSender(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = WEBHOOK_TIMEOUT_MS,
): grokbot.WebhookSender | null {
  const url = (env.GROKBOT_WEBHOOK_URL ?? '').trim();
  const key = (env.GROKBOT_WEBHOOK_KEY ?? '').trim();
  if (url === '' || key === '') return null;
  return async (payload) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const started = Date.now();
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      console.info(JSON.stringify({
        evt: 'grok.dispatch', run_id: payload.run_id, task_id: payload.task_id,
        status: res.status, ms: Date.now() - started,
      }));
      return { status: res.status };
    } catch (e) {
      const raw = ctrl.signal.aborted ? `timeout ${timeoutMs} ms` : e instanceof Error ? e.message : String(e);
      const error = core.redactError(raw.split(key).join('<redaksi>'));
      console.warn(JSON.stringify({ evt: 'grok.dispatch', run_id: payload.run_id, task_id: payload.task_id, status: null, error }));
      return { status: null, error };
    } finally {
      clearTimeout(timer);
    }
  };
}
