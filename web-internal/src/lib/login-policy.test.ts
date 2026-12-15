import { describe, expect, it } from 'vitest';
import { loginHint } from './login-policy';

describe('loginHint', () => {
  it('is the plain remark when Jarvis login is off', () => {
    expect(loginHint({ jarvis_login: false, office_email_required: false })).toBe('Masuk dengan akun terdaftar Anda.');
  });

  it('allows the personal email when the company does not require the office one', () => {
    expect(loginHint({ jarvis_login: true, office_email_required: false })).toContain('email kantor atau email pribadi');
  });

  it('asks for the office email only when the policy requires it', () => {
    const h = loginHint({ jarvis_login: true, office_email_required: true });
    expect(h).toContain('email kantor dan password HRIS');
    expect(h).not.toContain('pribadi');
  });
});
