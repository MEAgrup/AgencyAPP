/**
 * Constant-time-ish equality over two server-held short tokens (length is not
 * secret here). Shared by `tick-auth.ts` and `grok-mcp-auth.ts`.
 */
export function tokenEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
