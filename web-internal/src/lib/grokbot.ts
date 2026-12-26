'use client';

// Data layer M21 Tugas Grok Bot (docs/prd/CDPS_Module21_Tugas_Grok_Bot.md).
// Setiap interface mencerminkan `Grok*Wire` di apps/api/src/lib/wire.ts —
// shape-parity.test.ts memeriksanya. Status, izin, dan hitungan datang dari
// server dan dirender apa adanya; FE tidak menghitung ulang gerbang.

import { api } from '@/lib/api';
import type { Role } from './types';

/** Status mesin `grok_task` (#37), urut siklus hidup. */
export const GROK_STATUSES = [
  '[Antre]',
  '[Diproses]',
  '[Menunggu User]',
  '[Hasil Siap]',
  '[Revisi]',
  '[Gagal]',
  '[Selesai]',
  '[Dibatalkan]',
] as const;

/** Status tempat "Kirim feedback" aktif (PRD Rule 3). */
export const GROK_FEEDBACK_STATUSES = ['[Menunggu User]', '[Hasil Siap]', '[Gagal]'] as const;

/** Satu tugas GBT-. Mirrors `GrokTaskWire`. */
export interface GrokTask {
  id: string;
  judul: string;
  instruksi: string;
  status: string;
  created_by: string;
  pembuat_nama: string | null;
  division: string;
  run_seq: number;
  pesan_seq: number;
  batch_seq: number;
  revisi_ke: number;
  hasil_versi: number;
  hasil_diterima_versi: number | null;
  dimulai_pada: string | null;
  hasil_siap_pada: string | null;
  selesai_pada: string | null;
  dibatalkan_pada: string | null;
  gagal_pada: string | null;
  alasan_pembatalan: string;
  alasan_gagal: string;
  jumlah_draft: number;
  created_at: string;
  updated_at: string;
}

/** Mirrors `GrokMessageWire`. */
export interface GrokMessage {
  seq: number;
  run_id: string | null;
  batch_no: number | null;
  peran: string;
  jenis: string;
  isi: string;
  created_by: string;
  created_at: string;
}

/** Mirrors `GrokResultWire`. */
export interface GrokResult {
  versi: number;
  run_id: string;
  ringkasan: string;
  markdown: string;
  link_artefak: string | null;
  created_at: string;
}

/** Mirrors `GrokRunWire`. */
export interface GrokRun {
  id: string;
  run_no: number;
  event: string;
  batch_no: number | null;
  attempt: number;
  status: string;
  lease_until: string | null;
  dispatched_at: string | null;
  dispatch_http_status: number | null;
  dispatch_error: string | null;
  started_at: string | null;
  last_heartbeat_at: string | null;
  tool_calls: number;
  finished_at: string | null;
  finish_reason: string | null;
  created_at: string;
}

/** Mirrors `GrokDraftWire`. */
export interface GrokDraft {
  id: number;
  isi: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** Mirrors `GrokMemberWire`. */
export interface GrokMember {
  employee_id: string;
  nama: string | null;
  added_by: string;
  created_at: string;
}

/** Mirrors `GrokTaskDetailWire`. */
export interface GrokTaskDetail {
  task: GrokTask;
  links: { urutan: number; url: string; label: string }[];
  members: GrokMember[];
  results: GrokResult[];
  runs: GrokRun[];
  izin: { tulis_catatan: boolean; kirim_feedback: boolean; terima: boolean; batal: boolean; kelola_kolaborator: boolean };
}

/** Mirrors `GrokQueueStatusWire` (GET /internal/grok-bot/status, Director/Admin). */
export interface GrokQueueStatus {
  aktif: boolean;
  webhook_dikonfigurasi: boolean;
  mcp_dikonfigurasi: boolean;
  antre: number;
  inflight: number;
  gagal_kirim: number;
  stuck_24j: number;
  gagal_24j: number;
  usia_run_tertua_detik: number | null;
  tick_terakhir: string | null;
}

export interface GrokListFilter {
  status?: string;
  mine?: boolean;
  cursor?: string;
}

export function listGrokTasks(f: GrokListFilter = {}): Promise<{ data: GrokTask[]; next_cursor: string | null }> {
  const p = new URLSearchParams();
  if (f.status) p.set('status', f.status);
  if (f.mine) p.set('mine', '1');
  if (f.cursor) p.set('cursor', f.cursor);
  const s = p.toString();
  return api.get(`/grok-tasks${s === '' ? '' : `?${s}`}`);
}

export interface GrokTaskInput {
  judul: string;
  instruksi: string;
  links: { url: string; label?: string }[];
  kolaborator: string[];
}

export function createGrokTask(input: GrokTaskInput): Promise<GrokTask> {
  return api.post<GrokTask>('/grok-tasks', input);
}

export function getGrokTask(id: string): Promise<GrokTaskDetail> {
  return api.get<GrokTaskDetail>(`/grok-tasks/${id}`);
}

export function listGrokMessages(id: string, afterSeq = 0): Promise<{ data: GrokMessage[] }> {
  return api.get(`/grok-tasks/${id}/messages?after_seq=${afterSeq}`);
}

export function listGrokDrafts(id: string): Promise<{ data: GrokDraft[] }> {
  return api.get(`/grok-tasks/${id}/drafts`);
}

export function addGrokDraft(id: string, isi: string): Promise<GrokDraft> {
  return api.post<GrokDraft>(`/grok-tasks/${id}/drafts`, { isi });
}

export function updateGrokDraft(id: string, draftId: number, isi: string): Promise<GrokDraft> {
  return api.put<GrokDraft>(`/grok-tasks/${id}/drafts/${draftId}`, { isi });
}

export function deleteGrokDraft(id: string, draftId: number): Promise<{ ok: boolean }> {
  return api.delete<{ ok: boolean }>(`/grok-tasks/${id}/drafts/${draftId}`);
}

export function kirimGrokFeedback(id: string): Promise<{ task: GrokTask; batch_no: number; run_id: string; jumlah_catatan: number }> {
  return api.post(`/grok-tasks/${id}/kirim-feedback`);
}

/** Jawaban `POST /grok-tasks/{id}/balas`. `catatan` = disimpan untuk batch berikutnya. */
export interface GrokBalasResponse {
  mode: 'terkirim' | 'catatan';
  duplikat: boolean;
  task: GrokTask;
  draft: GrokDraft | null;
  batch_no: number | null;
  run_id: string | null;
  jumlah_catatan: number | null;
}

/** Balas dalam satu langkah. `clientKey` sama ⇒ server tidak membuat batch/run kedua. */
export function balasGrok(id: string, isi: string, clientKey: string): Promise<GrokBalasResponse> {
  return api.post<GrokBalasResponse>(`/grok-tasks/${id}/balas`, { isi, client_key: clientKey });
}

export function terimaGrokHasil(id: string): Promise<GrokTask> {
  return api.post<GrokTask>(`/grok-tasks/${id}/terima`);
}

export function batalGrokTask(id: string, alasan: string): Promise<GrokTask> {
  return api.post<GrokTask>(`/grok-tasks/${id}/batal`, { alasan });
}

export function setGrokMembers(id: string, employeeIds: string[]): Promise<{ data: GrokMember[] }> {
  return api.put(`/grok-tasks/${id}/members`, { employee_ids: employeeIds });
}

export function isGrokTerminal(status: string): boolean {
  return status === '[Selesai]' || status === '[Dibatalkan]';
}

// ---------------------------------------------------------------------------
// Logika tampilan murni (diuji di grokbot.test.ts).
// ---------------------------------------------------------------------------

/** Flag modul di sisi FE (non-rahasia). Kosong/lainnya ⇒ menu disembunyikan. */
export function grokBotFlagOn(): boolean {
  return process.env.NEXT_PUBLIC_GROKBOT_ENABLED === '1';
}

/**
 * canUseGrokBot — gerbang menu "Tugas Grok Bot" (grup Alat & Referensi, dulu "MEA AI Tools"). Setiap
 * karyawan ber-divisi boleh membuat tugas; OD/Director membaca semua. Flag mati
 * ⇒ false untuk semua, jadi judul grup tidak bocor. Server tetap memegang
 * gerbang sebenarnya (RLS 4-arm + domain).
 */
export function canUseGrokBot(role: Role | null): boolean {
  if (!role || !grokBotFlagOn()) return false;
  return Boolean(role.director || role.od || role.division);
}

/**
 * canCreateGrokTask — kartu "Buat Tugas". Cermin `grokbot.canCreate` di domain
 * (= `permission.canWrite`): Director selalu boleh, karyawan ber-divisi boleh,
 * OD murni (tanpa divisi) hanya membaca. Sebelumnya FE hanya mengecek divisi,
 * sehingga Director tanpa divisi tidak melihat form walau API menerimanya.
 */
export function canCreateGrokTask(role: Role | null): boolean {
  if (!canUseGrokBot(role) || !role) return false;
  return Boolean(role.director || role.division);
}

/** Keterangan saat tombol "Kirim feedback" nonaktif (PRD Rule 3), atau null bila aktif. */
export function feedbackDisabledReason(status: string, draftCount: number): string | null {
  if (isGrokTerminal(status)) return 'Tugas sudah selesai atau dibatalkan.';
  if (!(GROK_FEEDBACK_STATUSES as readonly string[]).includes(status)) {
    return 'Bot sedang bekerja; catatan tersimpan sebagai draft.';
  }
  if (draftCount === 0 && status !== '[Gagal]') return 'Tulis minimal satu catatan untuk dikirim.';
  return null;
}

/** Apa yang terjadi bila pengguna menekan tombol balas pada status ini. */
export type GrokReplyMode = 'kirim' | 'catatan' | 'tutup';

export function replyMode(status: string): GrokReplyMode {
  if (isGrokTerminal(status)) return 'tutup';
  if ((GROK_FEEDBACK_STATUSES as readonly string[]).includes(status)) return 'kirim';
  return 'catatan';
}

export function replyButtonLabel(status: string): string {
  if (status === '[Hasil Siap]') return 'Kirim revisi';
  if (status === '[Gagal]') return 'Kirim & coba ulang';
  if (replyMode(status) === 'catatan') return 'Simpan sebagai catatan';
  return 'Kirim balasan';
}

/** Penjelasan yang selalu tampil di atas kotak balasan. */
export function replyHint(status: string, draftCount: number): string {
  const ikut = draftCount > 0 ? ` ${draftCount} catatan tertunda ikut terkirim dalam batch yang sama.` : '';
  switch (status) {
    case '[Menunggu User]':
      return `Bot menunggu jawaban Anda. Balasan langsung dikirim ke Grok Bot.${ikut}`;
    case '[Hasil Siap]':
      return `Balasan langsung dikirim sebagai permintaan revisi (hasil saat ini belum diterima).${ikut}`;
    case '[Gagal]':
      return `Balasan langsung dikirim dan tugas dicoba ulang.${ikut}`;
    case '[Antre]':
    case '[Diproses]':
    case '[Revisi]':
      return 'Bot sedang bekerja — balasan disimpan sebagai catatan dan dikirim otomatis begitu Bot bertanya. '
        + 'Bila Bot langsung menyerahkan hasil, catatan menunggu Anda: kirim sebagai revisi atau terima hasilnya.';
    default:
      return 'Tugas sudah selesai atau dibatalkan.';
  }
}

/** Kunci idempoten per balasan (dibuat ulang hanya setelah balasan berhasil). */
export function newClientKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** Status non-terminal yang perlu dipantau (polling 5 s saat tab aktif). */
export function shouldPoll(status: string): boolean {
  return !isGrokTerminal(status);
}

/** Satu baris per link: "URL" atau "URL label". Baris kosong diabaikan. */
export function parseLinkLines(text: string): { url: string; label: string }[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .map((l) => {
      const [url, ...rest] = l.split(/\s+/);
      return { url, label: rest.join(' ') };
    });
}

/** Peringatan ringan (bukan penolakan) untuk link non-Google. */
export function isNonGoogleLink(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return !(h === 'google.com' || h.endsWith('.google.com'));
  } catch {
    return false;
  }
}

/** Hanya http(s) yang boleh dibuka; selebihnya ditampilkan sebagai teks saja. */
export function isOpenableUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Label peran pesan di chat. */
export function peranLabel(peran: string): string {
  if (peran === 'bot') return 'Grok Bot';
  if (peran === 'sistem') return 'Sistem';
  return 'Pengguna';
}
