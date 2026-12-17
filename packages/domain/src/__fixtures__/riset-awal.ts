/**
 * Test fixture — Riset Awal klien yang sudah disubmit (LSEB-48).
 *
 * Sejak keputusan pemilik 2026-12-17, createStrategi menolak klien yang Riset
 * Awal-nya belum Selesai. Test yang menguji hal LAIN dari Strategi menanam
 * prasyarat itu lewat helper ini. Sesinya sengaja status Interview
 * 'Dibatalkan' (terminal): tidak memakan slot "satu Interview aktif per
 * klien", dan tidak terbaca sebagai Interview selesai oleh prefill
 * Interview → Strategi — hanya baris interview_riset_awal yang Selesai.
 */
import type { Queryable } from '@cdps/db';

const PREFIX = 'RA-FIX-';

// Banyak file test menanam klien tanpa baris employees (clients tidak ber-FK ke
// employees), sedangkan interview.am_pengisi_id ber-FK. Satu karyawan fixture
// yang menetap (tidak dihapus: file test berjalan paralel).
const FIXTURE_AM = 'RA-FIX-AM';

export async function seedRisetAwalSelesai(sql: Queryable, clientId: string): Promise<void> {
  const id = PREFIX + clientId;
  await sql`
    insert into employees (employee_id, nama, email, divisi, jabatan)
    values (${FIXTURE_AM}, 'Fixture Riset Awal', 'ra-fix-am@test.invalid', 'Account', 'Staff')
    on conflict (employee_id) do nothing`;
  await sql`
    insert into interview (id, client_id, am_pengisi_id, status, alasan_pembatalan, created_by)
    select ${id}, c.id, ${FIXTURE_AM}, 'Dibatalkan', 'fixture riset awal', c.created_by
      from clients c
     where c.id = ${clientId}
    on conflict (id) do nothing`;
  await sql`
    insert into interview_riset_awal (interview_id, status, dimulai_oleh, disubmit_pada, disubmit_oleh)
    select i.id, 'Selesai', i.am_pengisi_id, now(), i.am_pengisi_id
      from interview i where i.id = ${id}
    on conflict (interview_id) do nothing`;
}

/** Hapus semua fixture di atas (riset awal ikut terhapus lewat ON DELETE CASCADE). */
export async function deleteRisetAwalFixtures(sql: Queryable): Promise<void> {
  await sql`delete from interview where id like ${PREFIX + '%'}`;
}
