/**
 * /api/v1/admin/employees — the admin employee directory (GET). Ports Go's
 * handleListEmployees.
 *
 * Unported until O44, which is why `web-internal`'s "Karyawan" page (linked in
 * the sidebar for Director/OD) was dead in production — and why O42 could only
 * be worked around with raw SQL.
 *
 * Read goes through `readAsActor`: `employees` has the `employees_select` policy
 * (Director/OD see all; an employee sees their own row), so RLS does the row
 * scoping and this handler only enforces the coarse Director/OD gate that Go's
 * handler enforced.
 *
 * POST adds ONE employee picked from the HRIS list (Jarvis) — upsert +
 * credential provision + GoTrue link + jarvis_id stamp + audit, gated Director
 * OR HR-division Lead. Privileged client, gate in domain (and here, before the
 * Jarvis call).
 */
import { admin } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db, readAsActor } from '@/lib/db';
import { randomBytes } from 'node:crypto';
import { BadRequestError, handle, json, readJson } from '@/lib/http';
import { jarvisActiveEmployees } from '@/lib/jarvis';
import { adminEmployeeToWire } from '@/lib/wire';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!admin.canReadAdmin(actor)) {
      // 403 with the verbatim BI message Go returns.
      return json({ error: admin.MSG_ADMIN_READ_DENIED }, 403);
    }
    const rows = await readAsActor(actor, (sql) => admin.listEmployees(sql));
    // Level Akses (2026-12-15): employee_claims() tidak bisa dieksekusi
    // `authenticated`, jadi dilampirkan lewat klien istimewa — HANYA untuk id
    // yang sudah lolos RLS employees_select di atas.
    const withAccess = await admin.attachEmployeeAccess(db(), rows);
    return json({ data: withAccess.map(adminEmployeeToWire) });
  });
}

interface NewEmployeeBody {
  employee_id?: string;
  /** Jarvis id of the HRIS employee picked in the form (Modul 3). Required. */
  jarvis_id?: string;
  divisi?: string;
  jabatan?: string;
  status_aktif?: boolean;
}

/**
 * Modul 3 (keputusan 2026-12-15): Nama + Email are no longer typed — the form
 * sends the picked `jarvis_id` and the server re-reads that person from HRIS,
 * so name/email always match HRIS. The account is created CONNECTED (login via
 * Jarvis with the HRIS password); its GoTrue password is random and never
 * shown, never the shared default. NIK + Divisi/Jabatan stay as before.
 */
export async function POST(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    if (!admin.canManageEmployeeAssignment(actor)) {
      return json({ error: admin.MSG_EMPLOYEE_ADD_DENIED }, 403);
    }
    const body = await readJson<NewEmployeeBody>(request);
    const jarvisId = (body.jarvis_id ?? '').trim();
    if (jarvisId === '') {
      throw new BadRequestError('[pilih karyawan dari daftar HRIS]');
    }
    let person;
    try {
      person = (await jarvisActiveEmployees()).find((p) => p.jarvisId === jarvisId);
    } catch {
      return json({ error: '[daftar karyawan HRIS tidak bisa dimuat, coba lagi]' }, 502);
    }
    if (!person) {
      throw new BadRequestError('[karyawan tidak ditemukan atau sudah tidak aktif di HRIS]');
    }
    const email = person.personalEmail || person.officeEmail;
    if (email === '') {
      throw new BadRequestError('[karyawan ini belum punya email di HRIS]');
    }
    const result = await admin.addEmployeeManually(db(), actor, {
      employeeId: body.employee_id ?? '',
      nama: person.name,
      email,
      divisi: body.divisi ?? '',
      jabatan: body.jabatan ?? '',
      statusAktif: body.status_aktif ?? true,
      // Unused for login (Jarvis), but must never be the shared default.
      tempPassword: randomBytes(24).toString('base64url'),
      jarvisId: person.jarvisId,
      officeEmail: person.officeEmail,
    });
    return json({ result, employee: { nama: person.name, email } });
  });
}
