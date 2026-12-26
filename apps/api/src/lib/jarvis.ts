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

export function jarvisSyncEnabled(): boolean {
  return process.env.JARVIS_SYNC_ENABLED === 'true';
}

/** One HRIS employee as the "Tambah Karyawan" picker needs it (Modul 3). */
export interface HrisEmployee {
  jarvisId: string;
  name: string;
  personalEmail: string;
  officeEmail: string;
  department: string | null;
  division: string | null;
}

const lc = (s: string | null | undefined): string => (s ?? '').trim().toLowerCase();

async function listPage(status: 'active' | 'inactive', page: number): Promise<{ data: JarvisPerson[]; totalPages: number }> {
  const { baseUrl, apiKey } = cfg();
  const res = await fetch(`${baseUrl}/integrations/users?status=${status}&page=${page}&per_page=100`, {
    headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`jarvis users ${res.status}`);
  const json = (await res.json()) as { data: JarvisPerson[]; meta: { total_pages: number } };
  return { data: json.data, totalPages: json.meta.total_pages };
}

/** Every person with `status` in HRIS, all pages. Throws on any page failure. */
async function listAll(status: 'active' | 'inactive'): Promise<JarvisPerson[]> {
  const out: JarvisPerson[] = [];
  // Guard against a runaway meta (100 per page × 50 pages = 5,000 people).
  for (let page = 1, pages = 1; page <= pages && page <= 50; page++) {
    const res = await listPage(status, page);
    pages = res.totalPages;
    out.push(...res.data);
  }
  return out;
}

/** ACTIVE HRIS employees for the picker, sorted by name. */
export async function jarvisActiveEmployees(): Promise<HrisEmployee[]> {
  const people = await listAll('active');
  return people
    .filter((p) => p.active !== false)
    .map((p) => ({
      jarvisId: String(p.id),
      name: p.name,
      personalEmail: lc(p.personal_email),
      officeEmail: lc(p.office_email),
      department: p.department,
      division: p.division,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

/** Jarvis ids of every INACTIVE person — the hourly sync's input. */
export async function jarvisInactiveIds(): Promise<Set<string>> {
  return new Set((await listAll('inactive')).map((p) => String(p.id)));
}

export interface JarvisLoginPolicy {
  officeEmailRequired: boolean;
}

/**
 * Company login policy (`GET /integrations/login-policy`). Never throws: when
 * Jarvis is unreachable the login page simply shows the permissive hint.
 */
export async function jarvisLoginPolicy(): Promise<JarvisLoginPolicy> {
  try {
    const { baseUrl, apiKey } = cfg();
    const res = await fetch(`${baseUrl}/integrations/login-policy`, {
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
      next: { revalidate: 30 },
    } as RequestInit);
    if (!res.ok) return { officeEmailRequired: false };
    const json = (await res.json()) as { office_email_required?: boolean };
    return { officeEmailRequired: json.office_email_required === true };
  } catch {
    return { officeEmailRequired: false };
  }
}
