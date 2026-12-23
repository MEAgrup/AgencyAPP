/**
 * Atasan sebuah divisi / anggota tim, untuk penerima notifikasi.
 *
 * `notify_emit` sudah menghitung ini sendiri untuk SATU divisi per kiriman
 * (`Emission.division`). Modul ini untuk pemanggil yang butuh divisi KEDUA, atau
 * yang aktornya sistem sehingga tidak ada orang untuk dicocokkan dengan tim Lead.
 * Aturannya hidup di SQL (`private.penerima_atasan`, `private.lead_tim_dari`,
 * keputusan 2026-12-23); jangan menulis ulang query-nya di sini, sebab salinan
 * yang dulu ada di `strategi.ts` ikut rusak tanpa ketahuan.
 */
import type { Queryable } from '@cdps/db';

/** SPV yang mencakup `division`, atau Lead divisi itu bila tidak ada SPV. */
export async function atasanDivisi(sql: Queryable, division: string): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`
    select t.id from private.penerima_atasan(${division}) as t(id) order by t.id`;
  return rows.map((r) => r.id);
}

/** Lead yang tim aktifnya memuat salah satu `employeeIds`. String kosong diabaikan. */
export async function leadTimDari(sql: Queryable, employeeIds: readonly string[]): Promise<string[]> {
  const ids = employeeIds.filter((id) => id !== '');
  if (ids.length === 0) return [];
  const rows = await sql<{ id: string }[]>`
    select t.id from private.lead_tim_dari(${ids}::text[]) as t(id) order by t.id`;
  return rows.map((r) => r.id);
}
