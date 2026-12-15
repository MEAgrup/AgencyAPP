'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { Employee, Role } from '@/lib/types';
import { useAuth } from '@/lib/auth-context';
import { useUnreadCount } from '@/lib/use-unread-count';
import styles from './Shell.module.css';

export default function Header({ employee, role }: { employee: Employee; role: Role | null }) {
  const router = useRouter();
  const { logout } = useAuth();
  const { unreadCount } = useUnreadCount(true);

  async function handleLogout() {
    await logout();
    router.replace('/login');
  }

  return (
    <header className={styles.header}>
      <div className={styles.userBlock}>
        <div>
          <div className={styles.userName}>{employee.nama}</div>
          <div className={styles.userMeta}>
            {employee.divisi} &middot; {employee.jabatan}
          </div>
          {role && (role.od || role.director) && (
            <div className={styles.badgeRow}>
              {role.od && <span className="pill">OD</span>}
              {role.director && <span className="pill">Direktur</span>}
            </div>
          )}
        </div>
      </div>
      <div className={styles.headerActions}>
        <Link href="/notifications" className={styles.bellWrap} aria-label="Notifikasi" title="Notifikasi">
          <span className={styles.bellButton}>
            {'\u{1F514}'}
            {unreadCount > 0 && (
              <span className={styles.bellBadge}>{unreadCount > 99 ? '99+' : unreadCount}</span>
            )}
          </span>
        </Link>
        {/* Sidebar IA v3 §2 "Avatar menu": Notifikasi · Ganti Password · Keluar.
            Ketiganya tinggal di header, bukan di rail — `/akun/password` pindah
            ke sini saat rail disusun ulang jadi 9 grup (2026-09-04). Ia TIDAK
            bergerbang peran, dan itu disengaja (O44(c)): karyawan yang sedang
            dipaksa ganti password harus bisa menjangkau formnya. */}
        {/* Akun terkonek HRIS login dengan password HRIS (Jarvis) — password
            tidak bisa diganti dari CDPS (keputusan 2026-12-15). */}
        {!employee.hris_connected && (
          <Link href="/akun/password" className="btn btnSecondary" title="Ganti Password">
            Ganti Password
          </Link>
        )}
        <button type="button" className="btn btnSecondary" onClick={handleLogout}>
          Keluar
        </button>
      </div>
    </header>
  );
}
