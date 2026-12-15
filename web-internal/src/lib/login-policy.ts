/**
 * Login-page remark (keputusan 2026-12-15): which email HRIS employees may use.
 * Public endpoint, read before login. Never throws — on any failure the page
 * just shows the permissive remark.
 */
import { api } from './api';

export interface LoginPolicy {
  jarvis_login: boolean;
  office_email_required: boolean;
}

export async function getLoginPolicy(): Promise<LoginPolicy> {
  try {
    return await api.get<LoginPolicy>('/auth/login-policy');
  } catch {
    return { jarvis_login: false, office_email_required: false };
  }
}

/** The remark under the login form. */
export function loginHint(p: LoginPolicy): string {
  if (!p.jarvis_login) return 'Masuk dengan akun terdaftar Anda.';
  return p.office_email_required
    ? 'Karyawan: masuk dengan email kantor dan password HRIS. Akun lain: email dan password seperti biasa.'
    : 'Karyawan: masuk dengan email kantor atau email pribadi terdaftar, dan password HRIS. Akun lain: email dan password seperti biasa.';
}
