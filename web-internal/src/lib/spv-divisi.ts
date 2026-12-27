import type { Role } from '@/lib/types';

/**
 * SPV multi-divisi (keputusan 2026-12-16, migrasi 20270101100000).
 *
 * Server memberi SPV dengan divisi tambahan D wewenang SPV asli D di SEMUA
 * divisi yang dicakupnya sekaligus (RLS + gerbang domain berbasis keanggotaan).
 * Di UI, gerbang per halaman membandingkan `role.division` dengan satu nama —
 * alih-alih menulis ulang puluhan gerbang itu, shell memberi pilihan "Divisi
 * aktif" dan `useAuth().role` membawa divisi yang dipilih. Untuk akun tanpa
 * divisi tambahan nilai ini SELALU role apa adanya (tidak ada perubahan).
 *
 * INI BUKAN OTORISASI: memilih divisi hanya mengubah apa yang DIGAMBAR; server
 * tetap memeriksa keanggotaan dari JWT.
 */

// Divisi utama untuk Role tampilan hasil pergantian divisi aktif. Hanya UI;
// tidak menambah field pada kontrak /me.
const divisiUtama = new WeakMap<Role, string>();

export function divisiUtamaUi(role: Role): string {
  return divisiUtama.get(role) ?? role.division;
}

/** Divisi yang dicakup SPV (utama dulu). Kosong bila bukan SPV multi-divisi. */
export function divisiCakupanSpv(role: Role | null): string[] {
  if (!role || role.level !== 'spv' || !role.division) return [];
  const extra = (role.spv_divisi_tambahan ?? []).filter((d) => d !== '' && d !== role.division);
  if (extra.length === 0) return [];
  return [role.division, ...Array.from(new Set(extra))];
}

/**
 * Role yang dipakai gerbang UI untuk divisi aktif `aktif`. Bila `aktif` bukan
 * salah satu divisi yang dicakup (atau kosong), role dikembalikan apa adanya.
 */
export function roleUntukDivisiAktif(role: Role | null, aktif: string | null): Role | null {
  if (!role || !aktif) return role;
  const cakupan = divisiCakupanSpv(role);
  if (!cakupan.includes(aktif) || aktif === role.division) return role;
  const tampil = { ...role, division: aktif };
  divisiUtama.set(tampil, divisiUtama.get(role) ?? role.division);
  return tampil;
}
