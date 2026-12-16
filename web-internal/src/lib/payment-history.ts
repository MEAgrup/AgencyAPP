// Payment History per klien (Yulianti 2026-11-25) — pengganti panel
// "Payment Intent". Mirrors apps/api PaymentHistoryWire / PenyesuaianWire
// exactly (snake_case, keys identical); registered in shape-parity.
import { api } from '@/lib/api';
import type { Role } from '@/lib/types';

export const FINANCE_DIVISION = 'Finance';

export type JenisPembayaran =
  | 'awal' | 'komisi' | 'perpanjangan' | 'cross_sell' | 'termin' | 'alih_jasa' | 'refund';

export type StatusVerifikasi = 'menunggu' | 'terverifikasi' | 'ditolak';

export type SumberPembayaran = 'cdps' | 'msdps';

/** Label BI tiap jenis — urutan = urutan di permintaan. */
export const JENIS_LABEL: Record<JenisPembayaran, string> = {
  awal: 'Awal',
  komisi: 'Komisi',
  perpanjangan: 'Perpanjangan',
  cross_sell: 'Cross-sell',
  termin: 'Termin',
  alih_jasa: 'Alih Jasa',
  refund: 'Refund',
};

export const STATUS_LABEL: Record<StatusVerifikasi, string> = {
  menunggu: 'Menunggu',
  terverifikasi: 'Terverifikasi',
  ditolak: 'Ditolak',
};

export interface PaymentHistoryRow {
  key: string;
  tanggal: string;
  jenis: JenisPembayaran;
  sales_pic_id: string | null;
  sales_pic_nama: string | null;
  /** null hanya untuk baris MSDPS yang atestasinya tidak memuat nominal. */
  nominal: string | null;
  status: StatusVerifikasi;
  /** `msdps` = atestasi Bridge MEAGO (read-only, tidak dihitung di total). */
  sumber: SumberPembayaran;
  transaction_id: string | null;
  installment_id: string | null;
  /** Payment Intent lama (skema transaksi). */
  skema: string | null;
  penyesuaian_id: string | null;
  catatan: string | null;
  bukti: string | null;
  alasan_tolak: string | null;
  diinput_oleh: string | null;
  diputus_oleh: string | null;
  /** Refund layanan (2026-12-11): RFD- asal + layanan yang direfund (kolom Rujukan); null selain itu. */
  refund_id: string | null;
  refund_service_id: string | null;
  refund_service_nama: string | null;
}

export interface PaymentHistoryRingkasan {
  total_pembayaran: string;
  total_refund: string;
  total_bersih: string;
}

export interface PaymentHistory {
  client_id: string;
  ringkasan: PaymentHistoryRingkasan;
  rows: PaymentHistoryRow[];
}

export interface Penyesuaian {
  id: string;
  client_id: string;
  jenis: string;
  status: string;
}

export interface PenyesuaianInput {
  jenis: 'refund' | 'alih_jasa';
  tanggal: string;
  nominal: string;
  catatan: string;
  bukti?: string | null;
}

export function getPaymentHistory(clientId: string): Promise<PaymentHistory> {
  return api.get<PaymentHistory>(`/clients/${encodeURIComponent(clientId)}/payment-history`);
}

export function createPenyesuaian(clientId: string, input: PenyesuaianInput): Promise<Penyesuaian> {
  return api.post<Penyesuaian>(`/clients/${encodeURIComponent(clientId)}/payment-history`, input);
}

export function verifikasiPenyesuaian(
  id: string, keputusan: 'terverifikasi' | 'ditolak', alasan = '',
): Promise<Penyesuaian> {
  return api.post<Penyesuaian>(`/payment-adjustments/${encodeURIComponent(id)}/verify`, { keputusan, alasan });
}

/** Cermin `paymenthistory.canWritePenyesuaian`: Finance (staff/lead) atau Director. */
export function canWritePenyesuaian(role: Role | null | undefined): boolean {
  if (!role) return false;
  if (role.director) return true;
  return role.division === FINANCE_DIVISION && (role.level === 'staff' || role.level === 'lead' || role.level === 'spv');
}

/** Cermin `canVerifikasiPenyesuaian`: penulis sah DAN bukan penginputnya (empat mata). */
export function canVerifikasi(role: Role | null | undefined, employeeId: string | undefined, row: PaymentHistoryRow): boolean {
  return row.penyesuaian_id !== null && row.status === 'menunggu' && canWritePenyesuaian(role) &&
    employeeId !== undefined && employeeId !== row.diinput_oleh;
}
