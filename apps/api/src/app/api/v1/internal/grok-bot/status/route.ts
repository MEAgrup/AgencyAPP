/**
 * GET /api/v1/internal/grok-bot/status — observabilitas antrean M21 (plan v4 §12).
 * Director / Admin (`canManageAdmin`) saja. Menjawab juga saat flag mati
 * (`aktif: false`) supaya pemilik bisa memeriksa konfigurasi sebelum menyalakan.
 * Tidak pernah mengembalikan nilai secret — hanya apakah sudah diisi.
 */
import { permission } from '@cdps/core';
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { grokEnabled } from '@/lib/grokbot-flag';
import { errorJson, handle, json } from '@/lib/http';
import { grokQueueStatusToWire } from '@/lib/wire';

const filled = (v: string | undefined): boolean => (v ?? '').trim() !== '';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!permission.canManageAdmin(actor)) return errorJson('forbidden', 403);
    const s = await grokbot.queueStatus(db());
    return json(grokQueueStatusToWire(s, {
      aktif: grokEnabled(),
      webhook: filled(process.env.GROKBOT_WEBHOOK_URL) && filled(process.env.GROKBOT_WEBHOOK_KEY),
      mcp: filled(process.env.GROKBOT_MCP_SECRET),
    }));
  });
}
