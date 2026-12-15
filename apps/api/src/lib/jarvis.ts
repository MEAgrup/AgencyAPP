/**
 * Jarvis Identity API client (server-only) for the CDPS auth BFF.
 *
 * Jarvis is the company-wide identity service backed by HRIS. CDPS uses it only
 * to verify a connected employee's office/personal email + HRIS password during
 * login; Jarvis issues no session (adminMintSession does that). The API key is a
 * server secret and must never reach the browser.
 */

export interface JarvisPerson {
  id: number | string;
  name: string;
  personal_email: string;
  office_email: string;
  department: string | null;
  division: string | null;
  job_role: string | null;
  active: boolean;
}

export type JarvisLoginErrorCode =
  | 'invalid_credentials'
  | 'account_inactive'
  | 'office_email_required'
  | 'validation_error'
  | 'too_many_attempts'
  | 'not_found'
  | 'unavailable';

export type JarvisLoginResult =
  | { ok: true; person: JarvisPerson }
  | { ok: false; code: JarvisLoginErrorCode };

function cfg(): { baseUrl: string; apiKey: string } {
  const baseUrl = (process.env.JARVIS_BASE_URL ?? 'https://jarvis.smarketing.id/api/v1').replace(/\/$/, '');
  const apiKey = process.env.JARVIS_API_KEY ?? '';
  if (!apiKey) throw new Error('JARVIS_API_KEY is not set');
  return { baseUrl, apiKey };
}

export function jarvisLoginEnabled(): boolean {
  return process.env.JARVIS_LOGIN_ENABLED === 'true';
}

/**
 * Verify an email + HRIS password with Jarvis. Jarvis requires the office email
 * unless company policy allows the personal one. Never throws on a normal auth
 * failure — returns a typed code.
 */
export async function jarvisLogin(email: string, password: string): Promise<JarvisLoginResult> {
  const { baseUrl, apiKey } = cfg();
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/integrations/login`, {
      method: 'POST',
      headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    });
  } catch {
    return { ok: false, code: 'unavailable' };
  }
  if (res.ok) {
    const body = (await res.json()) as { user?: JarvisPerson } & Partial<JarvisPerson>;
    const person = (body.user ?? (body as JarvisPerson));
    return { ok: true, person };
  }
  let error: string | undefined;
  try {
    ({ error } = (await res.json()) as { error?: string });
  } catch {
    /* ignore */
  }
  const known: JarvisLoginErrorCode[] = [
    'invalid_credentials',
    'account_inactive',
    'office_email_required',
    'validation_error',
    'too_many_attempts',
    'not_found',
  ];
  return { ok: false, code: known.includes(error as JarvisLoginErrorCode) ? (error as JarvisLoginErrorCode) : 'unavailable' };
}
