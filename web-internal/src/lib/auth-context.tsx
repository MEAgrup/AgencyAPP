'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, refreshSession } from '@/lib/api';
import { checkSession, retryDelayMs } from '@/lib/session-check';
import type { Employee, MeResponse, Role } from '@/lib/types';
import { divisiCakupanSpv, roleUntukDivisiAktif } from '@/lib/spv-divisi';

interface AuthState {
  employee: Employee | null;
  /**
   * Role untuk gerbang UI. Bagi SPV multi-divisi, `division` = divisi aktif
   * yang dipilih di header (lihat `lib/spv-divisi.ts`); selain itu apa adanya.
   */
  role: Role | null;
  /** Divisi yang dicakup SPV multi-divisi (kosong untuk akun lain). */
  divisiCakupan: string[];
  /** Divisi aktif SPV multi-divisi (null = divisi utama). */
  divisiAktif: string | null;
  setDivisiAktif: (divisi: string) => void;
  /** True while the initial GET /me check is in flight. */
  loading: boolean;
  /** True while /me cannot be reached (timeout/network/5xx); the session is kept and retried. */
  connectionIssue: boolean;
  refresh: () => Promise<void>;
  setSession: (session: MeResponse) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

/**
 * P-1 — sessionStorage cache of the last known /me answer.
 *
 * KENAPA. `ShellLayout` menahan render `{children}` selama `loading`, jadi
 * SETIAP hard load menunggu GET /me selesai SEBELUM halaman ter-mount dan boleh
 * menembak fetch datanya sendiri. Itu waterfall dua-permintaan berurutan di
 * setiap muat halaman — dan tiap permintaan menempuh browser → web-internal →
 * apps/api → pooler.
 *
 * Dengan hidrasi dari cache, muat kedua dan seterusnya langsung punya sesi,
 * `loading` false sejak awal, dan fetch halaman berangkat BERSAMAAN dengan /me
 * yang tetap divalidasi ulang di latar (stale-while-revalidate).
 *
 * INI BUKAN OTORISASI. Semua gerbang tetap di server (cookie + RLS + gate TS);
 * nilai cache hanya menentukan apa yang DIGAMBAR sementara. Kalau /me latar
 * menolak, sesi dibersihkan dan shell melempar ke /login seperti biasa; peran
 * yang basi paling jauh memunculkan menu yang API-nya tetap menjawab 403.
 * Dipakai sessionStorage (bukan localStorage) supaya mati saat tab ditutup.
 */
const SESSION_KEY = 'cdps.session.v1';

/** Divisi aktif SPV multi-divisi — preferensi tampilan saja, bukan otorisasi. */
const DIVISI_AKTIF_KEY = 'cdps.divisiAktif.v1';

/**
 * How often a live session renews itself. Chosen to sit comfortably below any
 * realistic access-token TTL rather than to match one: `jwt_expiry` is set in
 * the Supabase Dashboard and is not readable from this repo, so a value derived
 * from an assumed TTL would break silently the day someone changed it.
 */
const PROACTIVE_REFRESH_MS = 10 * 60 * 1000;

function readCachedSession(): MeResponse | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<MeResponse>;
    if (!parsed || typeof parsed !== 'object' || !parsed.employee || !parsed.role) {
      return null;
    }
    return { employee: parsed.employee, role: parsed.role };
  } catch {
    return null; // corrupt or storage blocked — behave as a cold load
  }
}

function writeCachedSession(session: MeResponse | null): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (session === null) {
      window.sessionStorage.removeItem(SESSION_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Storage disabled/full — the cache is an optimisation, never a requirement.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // The initial state deliberately matches what the server renders (no session,
  // still loading) — reading sessionStorage in the initialiser would make the
  // client's first render disagree with the server HTML and break hydration.
  // Hydration from cache happens in the effect below instead, which lands one
  // commit later: a microtask, not a network round trip.
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);
  const [divisiAktif, setDivisiAktifState] = useState<string | null>(null);

  useEffect(() => {
    try {
      setDivisiAktifState(window.sessionStorage.getItem(DIVISI_AKTIF_KEY));
    } catch {
      // storage diblokir — tetap divisi utama
    }
  }, []);

  const setDivisiAktif = useCallback((divisi: string) => {
    setDivisiAktifState(divisi);
    try {
      window.sessionStorage.setItem(DIVISI_AKTIF_KEY, divisi);
    } catch {
      // preferensi tampilan saja
    }
  }, []);

  const [connectionIssue, setConnectionIssue] = useState(false);
  const retryAttempt = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refreshRef = useRef<() => Promise<void>>(async () => {});

  // Sesi hanya dihapus kalau /me MENOLAK (401/403). Timeout, galat jaringan,
  // dan 5xx mempertahankan sesi lalu mencoba lagi dengan backoff — lihat
  // `session-check.ts` (insiden pool DB habis 2026-10-19).
  const refresh = useCallback(async (): Promise<void> => {
    clearTimeout(retryTimer.current);
    const result = await checkSession();
    if (result.kind === 'valid') {
      setEmployee(result.me.employee);
      setRole(result.me.role);
      writeCachedSession(result.me);
      setConnectionIssue(false);
      retryAttempt.current = 0;
    } else if (result.kind === 'rejected') {
      setEmployee(null);
      setRole(null);
      writeCachedSession(null);
      setConnectionIssue(false);
      retryAttempt.current = 0;
    } else {
      setConnectionIssue(true);
      retryTimer.current = setTimeout(() => void refreshRef.current(), retryDelayMs(retryAttempt.current++));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refreshRef.current = refresh;
    return () => clearTimeout(retryTimer.current);
  }, [refresh]);

  useEffect(() => {
    // Paint from the cached session immediately so the shell stops blocking and
    // the page underneath mounts (and starts ITS fetch) right away…
    const cached = readCachedSession();
    if (cached !== null) {
      setEmployee(cached.employee);
      setRole(cached.role);
      setLoading(false);
    }
    // …then always revalidate. The cache decides what is painted first, never
    // whether the session is still valid.
    refresh();
  }, [refresh]);

  /**
   * Proactive session renewal — the half of the fix the user actually feels.
   *
   * The 401-retry in `lib/api.ts` is a safety net: it repairs a request that
   * has ALREADY failed. On its own it would still leave the person who came
   * back from a two-hour meeting watching their first click fail and silently
   * retry. The owner made "no automatic logout" a hard acceptance condition for
   * this work (2026-09-14), so the session is renewed BEFORE it lapses.
   *
   * Two triggers, because neither covers the other:
   *
   *  - **A timer**, well under any plausible GoTrue `jwt_expiry` (the project's
   *    TTL lives in the Supabase Dashboard, not in this repo, so this must not
   *    assume a number — ten minutes is safely below even a short setting).
   *  - **Tab becoming visible**, because browsers throttle timers hard in
   *    background tabs; a laptop closed over lunch may fire no interval at all.
   *    Renewing on the way back is what makes the FIRST click after a meeting
   *    succeed. Same shape as the notification badge's polling
   *    (`use-unread-count.ts`), for the same reason.
   *
   * `refreshSession` never throws and de-duplicates concurrent calls, so a
   * failure here is a no-op: the session simply lapses as it did before, and
   * the 401 path takes over. Nothing about authorization is decided here —
   * this only keeps a cookie the server already trusts from going stale.
   */
  useEffect(() => {
    if (employee === null) return;

    let interval: ReturnType<typeof setInterval> | undefined;

    const stop = () => {
      if (interval !== undefined) {
        clearInterval(interval);
        interval = undefined;
      }
    };
    const start = () => {
      if (interval === undefined) {
        interval = setInterval(() => void refreshSession(), PROACTIVE_REFRESH_MS);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stop();
        return;
      }
      void refreshSession();
      start();
    };

    if (document.visibilityState !== 'hidden') {
      start();
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [employee]);

  const setSession = useCallback((session: MeResponse) => {
    setEmployee(session.employee);
    setRole(session.role);
    writeCachedSession(session);
    setConnectionIssue(false);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setEmployee(null);
      setRole(null);
      writeCachedSession(null);
      setConnectionIssue(false);
      clearTimeout(retryTimer.current);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        employee,
        role: roleUntukDivisiAktif(role, divisiAktif),
        divisiCakupan: divisiCakupanSpv(role),
        divisiAktif,
        setDivisiAktif,
        loading,
        connectionIssue,
        refresh,
        setSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
