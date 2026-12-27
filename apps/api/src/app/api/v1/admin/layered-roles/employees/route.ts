/**
 * GET /api/v1/admin/layered-roles/employees — pilihan karyawan untuk kartu
 * Layered Role (keputusan 2026-12-26). Hanya Direktur, OD, dan HR.
 * Mengembalikan identitas kerja dan level akses saja, tanpa email/data kontak.
 */
import { admin } from '@cdps/domain';
import { requireActor } from '@/lib/auth';
import { db } from '@/lib/db';
import { handle, json } from '@/lib/http';

export async function GET(request: Request): Promise<Response> {
  return handle(async () => {
    const actor = requireActor(request);
    const rows = await admin.listLeadershipEmployees(db(), actor);
    return json({
      data: rows.map((e) => ({
        employee_id: e.employeeId,
        nama: e.nama,
        divisi: e.divisi,
        jabatan: e.jabatan,
        status_aktif: e.statusAktif,
        resigned_at: e.resignedAt ? e.resignedAt.toISOString() : null,
        level_akses: e.levelAkses,
        akses_od: e.aksesOd,
        akses_director: e.aksesDirector,
        jumlah_anggota_tim: e.jumlahAnggotaTim,
        layered_spv: e.layeredSpv,
        layered_lead: e.layeredLead,
      })),
    });
  });
}
