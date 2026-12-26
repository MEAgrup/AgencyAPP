/**
 * Refund layanan (Yulianti 2026-12-06, keputusan 2026-12-11 `refund-layanan`).
 *
 * Alur: tombol Refund / Ajukan Refund di Delivery Klien → Antrean Refund
 * Finance (`[Menunggu Verifikasi]`) → Verifikasi Refund (Setujui & Proses /
 * Tolak). Server otoritasnya; gerbang di sini hanya menyembunyikan tombol yang
 * pasti ditolak.
 */
import { api } from '@/lib/api';
import type { Role } from '@/lib/types';

export const STATUS_RFD_MENUNGGU = '[Menunggu Verifikasi]';
export const STATUS_RFD_DISETUJUI = '[Disetujui]';
export const STATUS_RFD_DITOLAK = '[Ditolak]';
export const SERVICE_REFUNDED = '[Cancelled — Service Refunded]';

/** Tiga status pra-eksekusi — tombolnya "Refund"; [In Execution]/[On Hold] — "Ajukan Refund". */
export const REFUND_PRA_EKSEKUSI = new Set(['[Awaiting Onboarding]', '[Strategy Approved]', '[Briefed]']);
export const REFUND_BERJALAN = new Set(['[In Execution]', '[On Hold]']);

export function bisaDirefund(status: string): boolean {
  return REFUND_PRA_EKSEKUSI.has(status) || REFUND_BERJALAN.has(status);
}

/** Label tombol per mockup: belum berjalan → "Refund", sudah berjalan → "Ajukan Refund". */
export function labelTombolRefund(status: string): string {
  return REFUND_BERJALAN.has(status) ? 'Ajukan Refund' : 'Refund';
}

export interface RefundRequest {
  id: string;
  client_id: string;
  client_toko: string | null;
  service_id: string;
  service_nama: string;
  service_status: string;
  service_status_awal: string;
  nilai_layanan: string;
  transaction_id: string | null;
  sales_pic_id: string | null;
  sales_pic_nama: string | null;
  status: string;
  alasan: string;
  requested_amount: string;
  requested_by: string;
  requested_by_nama: string | null;
  requested_at: string;
  approved_amount: string | null;
  refund_date: string | null;
  client_bank_account: string | null;
  transfer_proof_url: string | null;
  finance_note: string | null;
  decided_by: string | null;
  decided_by_nama: string | null;
  decided_at: string | null;
  payment_adjustment_id: string | null;
}

export interface RefundDetail extends RefundRequest {
  maksimal_refund: string;
  boleh_diputus: boolean;
}

export interface RefundResult {
  id: string;
  status: string;
  service_id: string;
  service_status: string;
  payment_adjustment_id: string | null;
  voided_briefs: string[];
  skipped_approved_briefs: string[];
}

/** Antrean Refund: Finance, OD, Director (cermin `refund.canViewRefundQueue`). */
export function canViewRefundQueue(role: Role | null | undefined): boolean {
  if (!role) return false;
  return !!role.director || !!role.od || role.division === 'Finance';
}

/** Memutus: Finance staff/lead atau Director (cermin `refund.canDecideRefund`). */
export function canDecideRefund(role: Role | null | undefined): boolean {
  if (!role) return false;
  if (role.director) return true;
  return role.division === 'Finance' && (role.level === 'staff' || role.level === 'lead' || role.level === 'spv');
}

export function requestRefund(serviceId: string, alasan: string, nilai?: string): Promise<RefundResult> {
  return api.post<RefundResult>(`/services/${encodeURIComponent(serviceId)}/refund`, {
    alasan, nilai: nilai && nilai.trim() !== '' ? nilai.trim() : null,
  });
}

export function listClientRefunds(clientId: string): Promise<{ data: RefundRequest[] }> {
  return api.get<{ data: RefundRequest[] }>(`/clients/${encodeURIComponent(clientId)}/refunds`);
}

export function listRefunds(status: string = STATUS_RFD_MENUNGGU): Promise<{ data: RefundRequest[] }> {
  return api.get<{ data: RefundRequest[] }>(`/finance/refunds?status=${encodeURIComponent(status)}`);
}

export function getRefund(id: string): Promise<RefundDetail> {
  return api.get<RefundDetail>(`/finance/refunds/${encodeURIComponent(id)}`);
}

export interface ApproveRefundBody {
  nilai_disetujui: string;
  tanggal_pengembalian: string;
  rekening_tujuan: string;
  bukti_transfer?: string | null;
  catatan_finance?: string | null;
}

export function approveRefund(id: string, body: ApproveRefundBody): Promise<RefundResult> {
  return api.post<RefundResult>(`/finance/refunds/${encodeURIComponent(id)}/approve`, body);
}

export function rejectRefund(id: string, catatanFinance: string): Promise<RefundResult> {
  return api.post<RefundResult>(`/finance/refunds/${encodeURIComponent(id)}/reject`, { catatan_finance: catatanFinance });
}

/** "2026-12-06" / ISO → "06/12/2026" (format mockup). */
export function tanggalDmy(value: string | null | undefined): string {
  if (!value) return '—';
  const ymd = value.length >= 10 ? value.slice(0, 10) : value;
  const [y, m, d] = ymd.split('-');
  return d && m && y ? `${d}/${m}/${y}` : value;
}
