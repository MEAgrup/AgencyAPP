// Typed wrapper over lib/api.ts for Module 5 (Admin & Finance) endpoints.
// Shapes mirror archive/backend-go/internal/httpapi/finance_handlers.go +
// intent_reminder_handlers.go (trxView / instViews / reminderViews /
// outstandingViews / BermasalahStatus) exactly. Money fields arrive
// pre-formatted ("Rp. X.XXX.XXX,00") by the backend and are rendered as-is.

import { api } from '@/lib/api';

export interface Installment {
  id: string;
  installment_no: number;
  amount: string;
  /** Σ verified against this installment — a short payment leaves it open. */
  amount_verified: string;
  due_date: string | null;
  status: string;
  jatuh_tempo: boolean;
  verified_date: string | null;
  verified_by: string;
  proof_of_payment: string;
}

export interface Transaction {
  id: string;
  client_id: string;
  payment_intent_scheme: string;
  total_agreed_value: string;
  amount_verified: string;
  amount_outstanding: string;
  /**
   * Σ selisih pembayaran yang diputuskan Finance TIDAK ditagih ulang
   * (2026-12-02), IDR terformat. `Rp. 0,00` bila tidak ada.
   */
  selisih_tidak_ditagih: string;
  payment_status: string;
  bermasalah: boolean;
  contract_attachment: string;
  /**
   * Penanda "Belum SPK" (feedback Jia 2026-11-04): link kontrak SPK/MoU belum
   * dilampirkan. Verifikasi pembayaran TIDAK menunggu SPK; transaksi ini tetap
   * di antrean Finance sampai link-nya dilengkapi.
   */
  belum_spk: boolean;
  released_to_account_at: string | null;
  installments: Installment[];
  /**
   * Nama toko klien. Feedback OD 2026-09-07 Finance #1: antrean approval hanya
   * menyebut `client_id`, dan Finance tidak menghafal `CLI-…`. Selalu terisi
   * (join inner atas `client_id` yang NOT NULL), jadi non-opsional — kunci yang
   * opsional di sini mengundang render `undefined`.
   */
  toko: string;
}

export interface BermasalahVote {
  division: string;
  decision: string;
  note?: string;
  actor: string;
  created_at: string;
}

export interface BermasalahStatus {
  transaction_id: string;
  flagged: boolean;
  finance_vote?: string;
  account_vote?: string;
  director_vote?: string;
  escalated: boolean;
  votes: BermasalahVote[];
}

// ---------------------------------------------------------------------------
// Perubahan transaksi: SPV/Head Finance MENGAJUKAN, Direktur meng-ACC
// (M5-OA-7 — keputusan pemilik 2026-08-04, docs/DECISIONS.md).
//
// Kasusnya: klien berganti metode pembayaran di tengah jalan. Finance tidak
// lagi bisa langsung mengubah skema sendiri; ia mengisi pengajuan (TCR-…) dan
// transaksinya TIDAK bergerak sampai Direktur menyetujui. Jadwal pengganti
// hanya menggambarkan yang MASIH TERUTANG — termin yang sudah terverifikasi
// tidak pernah disentuh, jadi Σ jadwal baru = Amount Outstanding.
// ---------------------------------------------------------------------------

/** Satu baris jadwal pengganti di dalam pengajuan (nilai sudah terformat IDR). */
export interface SchemeChangeScheduleItem {
  amount: string;
  due_date: string;
}

export interface SchemeChangeRequest {
  id: string;
  transaction_id: string;
  from_scheme: string;
  to_scheme: string;
  schedule: SchemeChangeScheduleItem[];
  /** Kekurangan pembayaran saat pengajuan dibuat — dasar hitungan pengaju. */
  amount_outstanding: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  decision_note: string;
  requested_by: string;
  resolved_by: string;
  resolved_at: string | null;
  created_at: string;
  // Konteks join — terisi pada proyeksi antrian, selalu dikirim (walau '')
  // supaya kunci yang hilang tidak pernah memblankkan halaman.
  client_id: string;
  toko: string;
  total_agreed_value: string;
  payment_status: string;
  requested_by_nama: string;
  resolved_by_nama: string;
}

export interface ReminderRow {
  client_id: string;
  toko: string;
  transaction_id: string;
  installment_id: string;
  installment_no: number;
  amount: string;
  due_date: string;
  status: string;
  days_overdue: number;
  label?: string;
}

export interface OutstandingRow {
  client_id: string;
  toko: string;
  transaction_id: string;
  amount_outstanding: string;
}

export interface RemindersResponse {
  reminders: ReminderRow[];
  outstanding_no_due_date: OutstandingRow[];
}

export interface ScanResult {
  overdue_flagged: number;
  h3_reminders_sent: number;
  contract_flags_raised: number;
}

// Payment schemes (M5 §4 Rule 5 / M5-OA-6 change-scheme options) — same 4
// verbatim strings as the Payment Intent handoff (module5_finance.Scheme*).
export const SCHEME_OPTIONS = [
  '[Bayar Penuh (Lunas)]',
  '[Bayar Sebagian]',
  '[Termin]',
  '[Bayar di Belakang]',
] as const;

export function getQueue(): Promise<{ data: Transaction[] }> {
  return api.get<{ data: Transaction[] }>('/finance/queue');
}

export function getTransaction(id: string): Promise<{ transaction: Transaction }> {
  return api.get<{ transaction: Transaction }>(`/transactions/${id}`);
}

export interface ScheduleItemInput {
  amount: string;
  due_date: string;
}

export function createSchedule(id: string, items: ScheduleItemInput[]): Promise<{ installments: Installment[] }> {
  return api.post<{ installments: Installment[] }>(`/transactions/${id}/schedule`, { items });
}

/**
 * Schedules the collection of what the transaction still owes (M5 §6): the items
 * must sum to Amount Outstanding, not to the agreed total — that is what
 * `createSchedule` above is for.
 */
export function scheduleOutstanding(
  id: string,
  items: ScheduleItemInput[],
): Promise<{ installments: Installment[] }> {
  return api.post<{ installments: Installment[] }>(`/transactions/${id}/outstanding-schedule`, { items });
}

export interface VerifyInput {
  installment_id: string;
  amount: string;
  received_date: string;
  proof_of_payment: string;
  /**
   * "Apakah transaksi ini perlu ditagihkan kembali?" — wajib (server menolak
   * tanpa jawaban) bila nominal kurang dari tagihan; `null` bila tidak relevan.
   */
  perlu_ditagih_kembali: boolean | null;
}

/**
 * Formatted IDR ("Rp. 9.000.000,50") → number, cents kept. Only for the
 * client-side "is this short?" hint on the verification form — the server
 * recomputes the shortfall to the cent and is the one that enforces it.
 */
export function idrToAmount(formatted: string): number {
  const [whole, cents = '0'] = formatted.replace(/[^\d,]/g, '').split(',');
  return Number(`${whole.replace(/\D/g, '') || '0'}.${cents.replace(/\D/g, '') || '0'}`);
}

/**
 * Strips the house IDR formatting ("Rp. 9.000.000,00") back to a plain number
 * string for prefilling a numeric input. Display always uses the server's string
 * as-is; this only seeds a form field the server re-validates to the cent.
 */
export function idrToInput(formatted: string): string {
  const digits = formatted.replace(/[^\d,]/g, '').split(',')[0];
  return digits.replace(/\D/g, '');
}

export function verify(id: string, body: VerifyInput): Promise<{ transaction: Transaction }> {
  return api.post<{ transaction: Transaction }>(`/transactions/${id}/verify`, body);
}

/**
 * Lengkapi/ganti Link Kontrak SPK/MoU sebuah transaksi. Sejak 2026-11-12 ini
 * aksi SALES (Sales Lead, Sales PIC klien, anggota alokasi) / Director —
 * Finance hanya membaca. Dipanggil dari Client Record.
 */
export function attachContract(id: string, contractAttachment: string): Promise<{ status: string }> {
  return api.post<{ status: string }>(`/transactions/${id}/contract`, {
    contract_attachment: contractAttachment,
  });
}

// ---- Perubahan transaksi (AJUKAN → ACC Direktur, M5-OA-7) ----

export interface SchemeChangeInput {
  payment_intent_scheme: string;
  reason: string;
  /** Kosong untuk skema tanpa termin; Σ harus sama dengan Amount Outstanding. */
  installments: ScheduleItemInput[];
}

/**
 * POST /transactions/{id}/change-requests — mengajukan perubahan skema. Server
 * yang berwenang menolak (alasan kosong, Σ jadwal salah, transaksi sudah lunas,
 * sudah ada pengajuan menunggu). Untuk Direktur pengajuannya langsung berlaku;
 * untuk SPV/Head Finance ia menunggu ACC.
 */
export function requestSchemeChange(
  id: string,
  input: SchemeChangeInput,
): Promise<{ request: SchemeChangeRequest }> {
  return api.post<{ request: SchemeChangeRequest }>(`/transactions/${id}/change-requests`, input);
}

/** GET /transactions/{id}/change-requests — SEMUA status, untuk panel detail. */
export function listSchemeChangeRequests(id: string): Promise<{ data: SchemeChangeRequest[] }> {
  return api.get<{ data: SchemeChangeRequest[] }>(`/transactions/${id}/change-requests`);
}

/**
 * GET /transactions/change-requests[?status=] — antrian ACC Direktur. Tanpa
 * argumen = hanya `pending` (default server, himpunan yang bisa ditindak).
 */
export function listSchemeChangeQueue(params?: { status?: string }): Promise<{ data: SchemeChangeRequest[] }> {
  const qs = params?.status === undefined ? '' : `?status=${encodeURIComponent(params.status)}`;
  return api.get<{ data: SchemeChangeRequest[] }>(`/transactions/change-requests${qs}`);
}

/** POST /transactions/change-requests/{reqId}/approve — ACC Direktur (menerapkan). */
export function approveSchemeChange(reqId: string, note?: string): Promise<{ request: SchemeChangeRequest }> {
  return api.post<{ request: SchemeChangeRequest }>(`/transactions/change-requests/${reqId}/approve`, {
    note: note ?? '',
  });
}

/** POST /transactions/change-requests/{reqId}/reject — Direktur menolak. */
export function rejectSchemeChange(reqId: string, note?: string): Promise<{ request: SchemeChangeRequest }> {
  return api.post<{ request: SchemeChangeRequest }>(`/transactions/change-requests/${reqId}/reject`, {
    note: note ?? '',
  });
}

/** POST /transactions/change-requests/{reqId}/cancel — pengaju menarik kembali. */
export function cancelSchemeChange(reqId: string): Promise<{ request: SchemeChangeRequest }> {
  return api.post<{ request: SchemeChangeRequest }>(`/transactions/change-requests/${reqId}/cancel`);
}

export function getBermasalah(id: string): Promise<BermasalahStatus> {
  return api.get<BermasalahStatus>(`/transactions/${id}/bermasalah`);
}

export function flagBermasalah(id: string, reason: string): Promise<{ status: string }> {
  return api.post<{ status: string }>(`/transactions/${id}/bermasalah`, { reason });
}

export function voteBermasalah(id: string, decision: string, note: string): Promise<BermasalahStatus> {
  return api.post<BermasalahStatus>(`/transactions/${id}/bermasalah/resolve`, { decision, note });
}

/**
 * Satu baris Rekap Selisih Pembayaran (Syifa, 2026-12-01): verifikasi yang
 * selisihnya diputuskan Finance TIDAK ditagih ulang. Nominal sudah ber-format
 * IDR dari server.
 */
export interface SelisihPembayaranRow {
  verification_id: string;
  transaction_id: string;
  client_id: string;
  toko: string;
  installment_id: string | null;
  installment_no: number | null;
  /** Tanggal uang diterima, YYYY-MM-DD — sumbu bulan rekap. */
  received_date: string;
  tagihan: string;
  diterima: string;
  selisih: string;
  diputuskan_oleh: string;
  diputuskan_oleh_nama: string | null;
  /** ISO timestamp keputusan (= saat verifikasi disimpan). */
  diputuskan_pada: string;
}

export interface RekapSelisihPembayaran {
  /** YYYY-MM */
  periode: string;
  rows: SelisihPembayaranRow[];
  total_selisih: string;
  jumlah: number;
}

export function getRekapSelisihPembayaran(periode: string): Promise<{ data: RekapSelisihPembayaran }> {
  return api.get<{ data: RekapSelisihPembayaran }>(
    `/finance/selisih-pembayaran?periode=${encodeURIComponent(periode)}`,
  );
}

export function getReminders(): Promise<RemindersResponse> {
  return api.get<RemindersResponse>('/finance/reminders');
}

export function scanReminders(): Promise<ScanResult> {
  return api.post<ScanResult>('/finance/reminders/scan');
}
