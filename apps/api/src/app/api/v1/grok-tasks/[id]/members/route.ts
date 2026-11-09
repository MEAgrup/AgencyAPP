/** PUT /api/v1/grok-tasks/{id}/members — { employee_ids: [] } mengganti daftar kolaborator (pembuat saja). */
import { grokbot } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { withGrokEnabled } from '@/lib/grokbot-flag';
import { handle, json, readJson } from '@/lib/http';
import { grokMemberToWire } from '@/lib/wire';

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return withGrokEnabled(() => handle(async () => {
    const actor = requireActor(request);
    const { id } = await ctx.params;
    const b = await readJson<{ employee_ids?: string[] }>(request);
    const rows = await grokbot.setMembers(db(), actor, id, Array.isArray(b.employee_ids) ? b.employee_ids : []);
    return json({ data: rows.map(grokMemberToWire) });
  }));
}
