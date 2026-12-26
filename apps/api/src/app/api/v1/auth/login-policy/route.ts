/**
 * GET /api/v1/auth/login-policy — the login page's remark about which email to
 * use (keputusan 2026-12-15). Public on purpose: it is read BEFORE login and
 * carries only the company-wide flag, no account data.
 *
 * `office_email_required` mirrors Jarvis's login policy. When true, HRIS
 * employees must sign in with their office email; otherwise the registered
 * personal email works too. Vendors and client contacts are unaffected.
 */
import { handle, json } from '@/lib/http';
import { jarvisLoginEnabled, jarvisLoginPolicy } from '@/lib/jarvis';

export async function GET(): Promise<Response> {
  return handle(async () => {
    if (!jarvisLoginEnabled()) {
      return json({ jarvis_login: false, office_email_required: false });
    }
    const policy = await jarvisLoginPolicy();
    return json({ jarvis_login: true, office_email_required: policy.officeEmailRequired });
  });
}
