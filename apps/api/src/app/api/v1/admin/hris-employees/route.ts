/**
 * GET /api/v1/admin/hris-employees — the "Tambah Karyawan" picker source
 * (Modul 3, keputusan 2026-12-15).
 *
 * New employees are no longer typed in: they are picked from Jarvis's ACTIVE
 * HRIS list, searched by name, with department/division shown. Each row says
 * whether that person already has a CDPS account (`taken`: same jarvis_id, or
 * their personal/office email is already some employee's email/office email),
 * so the picker can show them disabled.
 *
 * Gate = the add-employee gate (Director OR HR-division Lead). Privileged read
 * of `employees` for the duplicate flags — only ids/emails, never returned raw.
 */
import { admin } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';
import { jarvisActiveEmployees } from '@/lib/jarvis';

/** One picker row (wire, snake_case). */
interface HrisEmployeeWire {
  jarvis_id: string;
  name: string;
  /** The email the account will get: HRIS personal email, else office email. */
  email: string;
  department: string | null;
  division: string | null;
  taken: boolean;
}

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!admin.canManageEmployeeAssignment(actor)) {
      return json({ error: admin.MSG_EMPLOYEE_ADD_DENIED }, 403);
    }
    let people;
    try {
      people = await jarvisActiveEmployees();
    } catch {
      return json({ error: '[daftar karyawan HRIS tidak bisa dimuat, coba lagi]' }, 502);
    }
    const rows = await db()<{ jarvis_id: string | null; email: string | null; office_email: string | null }[]>`
      select jarvis_id, email, office_email from employees`;
    const jarvisIds = new Set(rows.map((r) => r.jarvis_id).filter((v): v is string => !!v));
    const emails = new Set(
      rows.flatMap((r) => [r.email, r.office_email]).filter((v): v is string => !!v).map((v) => v.toLowerCase()),
    );
    const data: HrisEmployeeWire[] = people.map((p) => ({
      jarvis_id: p.jarvisId,
      name: p.name,
      email: p.personalEmail || p.officeEmail,
      department: p.department,
      division: p.division,
      taken:
        jarvisIds.has(p.jarvisId) ||
        [p.personalEmail, p.officeEmail].some((m) => m !== '' && emails.has(m)),
    }));
    return json({ data });
  });
}
