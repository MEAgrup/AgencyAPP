import { afterEach, describe, expect, it } from 'vitest';
import type { Role } from './types';
import {
  canCreateGrokTask,
  canUseGrokBot,
  feedbackDisabledReason,
  isNonGoogleLink,
  isOpenableUrl,
  newClientKey,
  parseLinkLines,
  replyButtonLabel,
  replyHint,
  replyMode,
  shouldPoll,
} from './grokbot';

const role = (division: string, extra: Partial<Role> = {}): Role =>
  ({ division, level: 'staff', od: false, director: false, ...extra }) as Role;

const prev = process.env.NEXT_PUBLIC_GROKBOT_ENABLED;
afterEach(() => {
  if (prev === undefined) delete process.env.NEXT_PUBLIC_GROKBOT_ENABLED;
  else process.env.NEXT_PUBLIC_GROKBOT_ENABLED = prev;
});

describe('Tugas Grok Bot — gerbang menu', () => {
  it('flag FE mati ⇒ tersembunyi untuk semua', () => {
    delete process.env.NEXT_PUBLIC_GROKBOT_ENABLED;
    expect(canUseGrokBot(role('Creative'))).toBe(false);
    expect(canUseGrokBot(role('', { director: true }))).toBe(false);
  });
  it('flag nyala ⇒ karyawan ber-divisi, OD, Director', () => {
    process.env.NEXT_PUBLIC_GROKBOT_ENABLED = '1';
    expect(canUseGrokBot(role('Creative'))).toBe(true);
    expect(canUseGrokBot(role('', { od: true }))).toBe(true);
    expect(canUseGrokBot(role(''))).toBe(false);
    expect(canUseGrokBot(null)).toBe(false);
  });
});

describe('Tugas Grok Bot — kartu Buat Tugas (cermin domain canCreate)', () => {
  it('Director tanpa divisi BOLEH membuat; ber-divisi boleh; OD murni hanya baca', () => {
    process.env.NEXT_PUBLIC_GROKBOT_ENABLED = '1';
    expect(canCreateGrokTask(role('', { director: true }))).toBe(true);
    expect(canCreateGrokTask(role('Creative'))).toBe(true);
    // Tim AI Optimizer (keputusan 2026-11-11): staf & lead boleh menu + membuat tugas.
    expect(canUseGrokBot(role('AI Optimizer'))).toBe(true);
    expect(canCreateGrokTask(role('AI Optimizer'))).toBe(true);
    expect(canCreateGrokTask(role('AI Optimizer', { level: 'lead' } as Partial<Role>))).toBe(true);
    expect(canCreateGrokTask(role('', { od: true }))).toBe(false);
    expect(canCreateGrokTask(role(''))).toBe(false);
    expect(canCreateGrokTask(null)).toBe(false);
  });
  it('flag FE mati ⇒ tidak ada yang melihat form', () => {
    delete process.env.NEXT_PUBLIC_GROKBOT_ENABLED;
    expect(canCreateGrokTask(role('', { director: true }))).toBe(false);
    expect(canCreateGrokTask(role('Creative'))).toBe(false);
  });
});

describe('Tugas Grok Bot — tombol Kirim feedback (PRD Rule 3)', () => {
  it('aktif hanya di Menunggu User / Hasil Siap / Gagal', () => {
    expect(feedbackDisabledReason('[Menunggu User]', 1)).toBeNull();
    expect(feedbackDisabledReason('[Hasil Siap]', 2)).toBeNull();
    expect(feedbackDisabledReason('[Gagal]', 0)).toBeNull(); // catatan opsional
    expect(feedbackDisabledReason('[Diproses]', 3)).toBe('Bot sedang bekerja; catatan tersimpan sebagai draft.');
    expect(feedbackDisabledReason('[Antre]', 1)).toMatch(/draft/);
    expect(feedbackDisabledReason('[Revisi]', 1)).toMatch(/draft/);
    expect(feedbackDisabledReason('[Menunggu User]', 0)).toMatch(/minimal satu/);
    expect(feedbackDisabledReason('[Selesai]', 1)).toMatch(/selesai/);
  });
  it('polling berhenti di status terminal', () => {
    expect(shouldPoll('[Diproses]')).toBe(true);
    expect(shouldPoll('[Selesai]')).toBe(false);
    expect(shouldPoll('[Dibatalkan]')).toBe(false);
  });
});

describe('Tugas Grok Bot — link', () => {
  it('parse satu link per baris dengan label opsional', () => {
    expect(parseLinkLines('https://docs.google.com/a Brief klien\n\n https://x.test ')).toEqual([
      { url: 'https://docs.google.com/a', label: 'Brief klien' },
      { url: 'https://x.test', label: '' },
    ]);
  });
  it('peringatan non-Google dan hanya http(s) yang bisa dibuka', () => {
    expect(isNonGoogleLink('https://drive.google.com/x')).toBe(false);
    expect(isNonGoogleLink('https://dropbox.com/x')).toBe(true);
    expect(isOpenableUrl('javascript:alert(1)')).toBe(false);
    expect(isOpenableUrl('https://docs.google.com/d/1')).toBe(true);
  });
});

describe('Tugas Grok Bot — balas langsung (keputusan 2026-11-11)', () => {
  it('Menunggu User / Hasil Siap / Gagal ⇒ langsung kirim; Antre / Diproses / Revisi ⇒ catatan; terminal ⇒ tutup', () => {
    expect(['[Menunggu User]', '[Hasil Siap]', '[Gagal]'].map(replyMode)).toEqual(['kirim', 'kirim', 'kirim']);
    expect(['[Antre]', '[Diproses]', '[Revisi]'].map(replyMode)).toEqual(['catatan', 'catatan', 'catatan']);
    expect(['[Selesai]', '[Dibatalkan]'].map(replyMode)).toEqual(['tutup', 'tutup']);
  });
  it('label tombol dan keterangan menjelaskan apa yang akan terjadi', () => {
    expect(replyButtonLabel('[Menunggu User]')).toBe('Kirim balasan');
    expect(replyButtonLabel('[Hasil Siap]')).toBe('Kirim revisi');
    expect(replyButtonLabel('[Gagal]')).toBe('Kirim & coba ulang');
    expect(replyButtonLabel('[Diproses]')).toBe('Simpan sebagai catatan');
    expect(replyHint('[Menunggu User]', 2)).toMatch(/langsung dikirim.*2 catatan tertunda ikut/);
    expect(replyHint('[Menunggu User]', 0)).not.toMatch(/tertunda/);
    expect(replyHint('[Diproses]', 0)).toMatch(/disimpan sebagai catatan dan dikirim otomatis/);
  });
  it('kunci idempoten unik dan lolos validasi server ([A-Za-z0-9_-]{8,62})', () => {
    const a = newClientKey();
    const b = newClientKey();
    expect(a).not.toBe(b);
    for (const k of [a, b]) expect(k).toMatch(/^[A-Za-z0-9_-]{8,62}$/);
  });
});
