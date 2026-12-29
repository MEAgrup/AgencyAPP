// Typed wrapper over lib/api.ts for Module 4 (Client Record) endpoints.
// Shapes mirror archive/backend-go/internal/httpapi/client_handlers.go + intent_reminder_handlers.go
// (clientView / clientEditBody / VoidResult) exactly — read from the handler code,
// never invented. Money fields arrive pre-formatted ("Rp. X.XXX.XXX,00") by the
// backend (money.Money.Format()) and are rendered as-is.

import { api, ApiError } from '@/lib/api';
import type { Role } from './types';

export interface Platform {
  client_platform_id: number;
  platform: string;
  store_link?: string;
  managed_since?: string | null;
  active: boolean;
  /** R3 — tahap perjalanan pembeli yang sedang dikejar toko ini; null = belum ditetapkan. */
  tahap_fokus: string | null;
  /** PX-M2a — TERISI = toko ini punya agency plan TAP/SAP, boleh diproses Product
   *  Exchange M3. null = belum ikut Product Exchange. */
  shop_id: string | null;
}

export interface Allocation {
  salesperson_id: string;
  basis_points: number;
}

export interface ServiceLine {
  id: string;
  master_service_id: string;
  name: string;
  standard_price: string;
  status: string;
}

export interface Client {
  id: string;
  nama_pic: string;
  toko: string;
  kota: string;
  link_toko: string;
  kategori: string;
  gmv_baseline: string;
  target_gmv: string;
  total_sales: string;
  marketing_budget: string | null;
  origin_campaign_id: string;
  sales_pic_id: string;
  /** Nama Sales PIC dari server (`private.employee_display_name`, jatuh ke
   *  NIK bila nama tidak ditemukan) — dikirim `GET /clients` dan
   *  `GET /clients/{id}`. Tampilkan lewat `salesPicLabel`. */
  sales_pic_nama: string;
  commission_payment_pic_id: string;
  /** Nama Commission & Payment PIC — hanya `GET /clients/{id}` (Client Record);
   *  roster tidak menampilkan kolom ini. Tampilkan lewat `picLabel`. */
  commission_payment_pic_nama: string;
  transaction_id: string;
  payment_intent: string;
  /** Linked transaction's payment_status ('' when no transaction). Only ever
   *  moves MENUNGGU → SEBAGIAN/LUNAS on the first verification (M5) — the FE
   *  uses this to lock the Payment Intent editor once verification has
   *  started, mirroring `client.setPaymentIntent`'s IntentLockedError. */
  payment_status: string;
  /** Link Kontrak SPK/MoU transaksi terkait (input Sales, 2026-11-12). Hanya
   *  `GET /clients/{id}`; null = belum ada / tidak ada transaksi. */
  contract_attachment: string | null;
  /** DERIVED — transaksi ada tetapi link kontrak masih kosong ("Belum SPK"). */
  belum_spk: boolean;
  /** Catatan Closing dari Sales (wajib sejak 2026-11-27). Hanya `GET /clients/{id}`;
   *  null = klien lahir sebelum aturan itu. */
  catatan_closing?: string | null;
  released_to_account_at: string | null;
  platforms: Platform[];
  sales_allocation: Allocation[];
  /** Link Riset Awal terbaru (2026-11-27). Hanya `GET /clients/{id}`; null = belum ada /
   *  pembaca di luar akses riset awal (OD/Director, Account lead, AM pemilik). */
  link_riset_awal?: string | null;
  services: ServiceLine[];
  /**
   * FS-5b (feedback tim Sales 2026-09-09) — durasi kontrak TERBARU klien ini,
   * untuk kolom di daftar `/clients`. Hanya diisi oleh `GET /clients`
   * (roster); `GET /clients/{id}` sengaja TIDAK mengisinya — jendela kontrak
   * lengkap (termasuk riwayat perpanjangan) sudah dibaca `ContractSection.tsx`
   * lewat `/clients/{id}/contracts` (FS-5), dan menduplikasi angkanya di sini
   * akan membuat dua sumber untuk satu fakta yang sama (alasan yang sama
   * dengan kenapa jendela kontrak dipindah keluar dari `strategi` di O57).
   * `null` = klien belum punya kontrak sama sekali.
   */
  contract_durasi_bulan: number | null;
  contract_tanggal_mulai: string | null;
  contract_tanggal_akhir: string | null;
  /**
   * Feedback OD 27-10-2026 — saat closing (Closed-Success), ISO. Hanya diisi
   * `GET /clients` (roster). `null` = klien tidak lahir dari closing CDPS.
   */
  tanggal_closing: string | null;
  /** Hari sejak closing selama masih Menunggu Finance; selain itu `null`. */
  lama_menunggu_hari: number | null;
}

export interface FieldChange {
  field: string;
  before: string;
  after: string;
}

export interface VoidResult {
  service_id: string;
  voided_briefs: string[];
  skipped_approved_briefs: string[];
}

// Client Record field matrix (M4 §4 / lock.go) — the scalar fields the PATCH
// endpoint accepts. Kept as a const list (not invented ad hoc) so the
// correction form only ever offers a field the backend actually knows about;
// per-role allow/deny is still enforced server-side (CLAUDE.md: never trim by
// role in FE).
export const EDITABLE_FIELDS = [
  { field: 'nama_pic', label: 'Nama PIC' },
  { field: 'toko', label: 'Toko' },
  { field: 'kota', label: 'Kota' },
  { field: 'link_toko', label: 'Link Toko' },
  { field: 'kategori', label: 'Kategori' },
  { field: 'gmv_baseline', label: 'GMV Baseline' },
  { field: 'target_gmv', label: 'Target GMV' },
  { field: 'marketing_budget', label: 'Marketing Budget' },
  { field: 'sales_pic_id', label: 'Sales PIC' },
  { field: 'commission_payment_pic_id', label: 'Commission & Payment PIC' },
] as const;

export const PAYMENT_INTENT_OPTIONS = [
  '[Bayar Penuh (Lunas)]',
  '[Bayar Sebagian]',
  '[Termin]',
  '[Bayar di Belakang]',
] as const;

/** Transaction `payment_status` before any verification has landed
 *  (finance.ts PAYMENT_MENUNGGU) — the only state in which Payment Intent
 *  is still editable server-side. */
export const PAYMENT_STATUS_MENUNGGU_VERIFIKASI = '[Menunggu Verifikasi]';

/** Platform List checklist. Shared by the Sales Qualified Lead Form and the
 *  Client Record Platform List editor so the two never drift. Each selection
 *  becomes its own `client_platforms` row (M4-OA-2: "each entry carries its own
 *  sub-data") — `close()` splits the Qualified Lead Form's joined selection back
 *  into one row per platform.
 *
 *  **O77 DITUTUP (2026-09-24):** sempat berselisih dari PRD M0 §4.3 (`Others`)
 *  karena migrasi `20261010010000` salah mengutip PDT-22 dan menegakkan
 *  `Blibli` di CHECK sebagai gantinya. Pemilik memilih "Others only" —
 *  `20261209010000_o77_...sql` mengembalikan CHECK ke `Others`, daftar ini
 *  ikut kembali VERBATIM dari PRD. Cermin `client.PLATFORM_VOCAB` — menambah
 *  atau mencabut nilai di sini berarti mengubah CHECK dan `PLATFORM_VOCAB`
 *  sekaligus, bukan salah satunya. */
export const PLATFORM_OPTIONS = ['Shopee', 'TikTok Shop', 'Tokopedia', 'Lazada', 'Others'] as const;

/** Filter Status Rilis Direktori Klien ('' = semua). */
export type StatusRilisFilter = '' | 'menunggu_finance' | 'dirilis';
/** Urutan Direktori Klien: closing terbaru dulu / terlama dulu (= paling lama menunggu). */
export type UrutClients = 'terbaru' | 'terlama';

// GET /clients[?limit=&cursor=&q=&closing_dari=&closing_sampai=&status_rilis=&urut=]
// (q = nama klien / nama toko; closing_* = YYYY-MM-DD WIB, inklusif) — P2 §6:
// dipaginasi server-side. `next_cursor` null = halaman terakhir; kirim balik
// sebagai `cursor` (bersama filter yang sama) untuk lanjutannya.
export interface ListClientsParams {
  limit?: number; cursor?: string; q?: string;
  closing_dari?: string; closing_sampai?: string; status_rilis?: StatusRilisFilter; urut?: UrutClients;
}

/** clientsQueryString — query string `GET /clients`; field kosong tidak dikirim. */
export function clientsQueryString(params?: ListClientsParams): string {
  const search = new URLSearchParams();
  if (params?.limit) search.set('limit', String(params.limit));
  if (params?.cursor) search.set('cursor', params.cursor);
  if (params?.q) search.set('q', params.q);
  if (params?.closing_dari) search.set('closing_dari', params.closing_dari);
  if (params?.closing_sampai) search.set('closing_sampai', params.closing_sampai);
  if (params?.status_rilis) search.set('status_rilis', params.status_rilis);
  if (params?.urut && params.urut !== 'terbaru') search.set('urut', params.urut);
  return search.toString();
}

export function listClients(params?: ListClientsParams): Promise<{ data: Client[]; next_cursor: string | null }> {
  const qs = clientsQueryString(params);
  return api.get<{ data: Client[]; next_cursor: string | null }>(`/clients${qs ? `?${qs}` : ''}`);
}

export function getClient(id: string): Promise<{ client: Client }> {
  return api.get<{ client: Client }>(`/clients/${id}`);
}

/**
 * Label PIC karyawan (bug report Tim OD 2026-11-16: kolom menampilkan NIK,
 * bukan nama). Nama datang dari server (`private.employee_display_name`, sudah
 * jatuh ke NIK bila nama kosong) — di sini hanya dipilih: nama bila ada, NIK
 * bila tidak, `—` bila PIC kosong.
 */
export function picLabel(id: string | null | undefined, nama: string | null | undefined): string {
  const n = (nama ?? '').trim();
  if (n !== '') return n;
  return id || '—';
}

/** Label Sales PIC untuk Direktori Klien & Client Record. */
export function salesPicLabel(c: Pick<Client, 'sales_pic_id' | 'sales_pic_nama'>): string {
  return picLabel(c.sales_pic_id, c.sales_pic_nama);
}

/**
 * Siapa yang boleh mengisi/mengganti Link Kontrak SPK/MoU (keputusan pemilik
 * 2026-11-12) — cermin `finance.canAttachContract` di server: Director; Sales
 * Lead; Sales staff yang Sales PIC klien ini atau anggota alokasinya. Finance
 * TIDAK — Finance hanya membaca. Server tetap yang berwenang menolak.
 */
export function canAttachContract(role: Role | null | undefined, employeeId: string | null | undefined, client: Client): boolean {
  if (!role) return false;
  if (role.director) return true;
  // Layered sales_admin (DECISIONS 2026-11-24): link SPK klien mana pun.
  if (role.sales_admin === true) return true;
  if (role.division !== 'Sales') return false;
  if (role.level === 'spv') return true;
  if (role.level !== 'staff' || !employeeId) return false;
  return client.sales_pic_id === employeeId ||
    client.sales_allocation.some((a) => a.salesperson_id === employeeId);
}

export function voidService(serviceId: string, reason: string): Promise<VoidResult> {
  return api.post<VoidResult>(`/services/${serviceId}/void`, { reason });
}

// client.PendingHoldRequest — one Service in [Hold Requested], for the
// "Perlu Persetujuan Saya" queue (GET /services/hold-requests).
export interface PendingHoldRequest {
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  service_name: string;
  owner_am: string | null;
  owner_am_nama: string;
  /** Waktu hold DIMINTA (dari audit `service_hold_requested`; fallback lahirnya Service). */
  updated_at: string;
  /** Alasan wajib yang diketik AM saat mengajukan hold; '' kalau baris auditnya tak terbaca. */
  reason: string;
  requested_by: string;
  requested_by_nama: string;
}

/** GET /services/hold-requests — every Service in [Hold Requested], oldest first (Head of Account / Director). */
export function listPendingHoldRequests(): Promise<{ data: PendingHoldRequest[] }> {
  return api.get<{ data: PendingHoldRequest[] }>('/services/hold-requests');
}

/** T-2b: AM MENGAJUKAN hold ([In Execution] → [Hold Requested]); reason wajib. Head lalu ACC/tolak. */
export function requestHoldService(serviceId: string, reason: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/hold`, { reason });
}

/** T-2b: Head of Account MENYETUJUI hold ([Hold Requested] → [On Hold]). */
export function approveHoldService(serviceId: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/hold/approve`);
}

/** T-2b: Head of Account MENOLAK hold ([Hold Requested] → [In Execution]); reason opsional. */
export function rejectHoldService(serviceId: string, reason?: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/hold/reject`, { reason: reason ?? '' });
}

/** T-2b: Head of Account RESUME service ([On Hold] → [In Execution]). */
export function resumeService(serviceId: string, reason?: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/resume`, { reason: reason ?? '' });
}

// client.PendingClosureRequest — one Service in [Closure Requested], for the
// SPV Account's "Perlu Persetujuan Saya" queue (GET /services/closure-requests).
export interface PendingClosureRequest {
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  service_name: string;
  owner_am: string | null;
  owner_am_nama: string;
  /** Waktu penutupan DIMINTA (dari audit `service_closure_requested`; fallback lahirnya Service). */
  updated_at: string;
  /** Alasan wajib yang diketik AM saat mengajukan penutupan; '' kalau baris auditnya tak terbaca. */
  reason: string;
  requested_by: string;
  requested_by_nama: string;
}

/** GET /services/closure-requests — every Service in [Closure Requested], oldest first (SPV Account / Director). */
export function listPendingClosureRequests(): Promise<{ data: PendingClosureRequest[] }> {
  return api.get<{ data: PendingClosureRequest[] }>('/services/closure-requests');
}

/** O75: AM MENGAJUKAN penutupan ([In Execution] → [Closure Requested]); reason wajib. SPV Account lalu ACC/tolak. */
export function requestServiceClosure(serviceId: string, reason: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/close`, { reason });
}

/** O75 (penyetuju 2026-12-29): SPV Account / Director MENYETUJUI penutupan ([Closure Requested] → Done, terminal). */
export function approveServiceClosure(serviceId: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/close/approve`);
}

/** O75 (penyetuju 2026-12-29): SPV Account / Director MENOLAK penutupan ([Closure Requested] → [In Execution]); reason opsional. */
export function rejectServiceClosure(serviceId: string, reason?: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/close/reject`, { reason: reason ?? '' });
}

// client.PendingVoidRequest — one Service in [Void Requested], for the
// "Perlu Persetujuan Saya" queue (GET /services/void-requests).
export interface PendingVoidRequest {
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  service_name: string;
  owner_am: string | null;
  owner_am_nama: string;
  /** Waktu void DIMINTA (dari audit `service_void_requested`; fallback lahirnya Service). */
  updated_at: string;
  /** Alasan wajib yang diketik pengaju saat mengajukan void; '' kalau baris auditnya tak terbaca. */
  reason: string;
  requested_by: string;
  requested_by_nama: string;
  /** `[In Execution]` atau `[On Hold]` — origin request ini (T-2d, dua origin). */
  origin_status: string;
}

/** GET /services/void-requests — every Service in [Void Requested], oldest first (Head of Account / Director). */
export function listPendingVoidRequests(): Promise<{ data: PendingVoidRequest[] }> {
  return api.get<{ data: PendingVoidRequest[] }>('/services/void-requests');
}

/** T-2d: staff MENGAJUKAN void ([In Execution]/[On Hold] → [Void Requested]); reason wajib. Head lalu ACC/tolak. */
export function requestVoidService(serviceId: string, reason: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/void/request`, { reason });
}

/** T-2d: Head of Account MENYETUJUI void ([Void Requested] → [Cancelled — Service Voided]). */
export function approveVoidService(serviceId: string): Promise<VoidResult> {
  return api.post<VoidResult>(`/services/${serviceId}/void/approve`);
}

/** T-2d: Head of Account MENOLAK void ([Void Requested] → origin asalnya); reason opsional. */
export function rejectVoidService(serviceId: string, reason?: string): Promise<{ ok: boolean }> {
  return api.post<{ ok: boolean }>(`/services/${serviceId}/void/reject`, { reason: reason ?? '' });
}

export function setPaymentIntent(clientId: string, paymentIntent: string): Promise<{ client: Client }> {
  return api.post<{ client: Client }>(`/clients/${clientId}/payment-intent`, {
    payment_intent: paymentIntent,
  });
}

// PATCH is not exposed by lib/api.ts's `api` helper (only get/post/put/delete),
// and api.ts is out of scope for this build stream to edit. This mirrors its
// request/error-normalization behaviour exactly so ApiError messages stay
// verbatim.
const API_BASE = '/api/v1';
const FALLBACK_MESSAGE = '[Terjadi kesalahan, silahkan coba lagi.]';

async function patch<T>(path: string, data: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  } catch {
    throw new ApiError(FALLBACK_MESSAGE, 0);
  }

  let body: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!res.ok) {
    const message =
      body && typeof body === 'object' && 'message' in body && typeof (body as { message?: unknown }).message === 'string'
        ? (body as { message: string }).message
        : FALLBACK_MESSAGE;
    throw new ApiError(message, res.status);
  }

  return body as T;
}

export function editClient(id: string, changes: Record<string, string>): Promise<{ changes: FieldChange[] }> {
  return patch<{ changes: FieldChange[] }>(`/clients/${id}`, changes);
}

/** Body of `POST /clients/{id}/platforms` — a named interface (not an inline
 *  type) so `body-parity.test.ts` can statically resolve it against the route. */
export interface AddPlatformInput {
  platform: string;
  store_link?: string;
  managed_since?: string;
}

/** POST /clients/{id}/platforms — M4 §3/§4: add one platform to the Platform
 *  List (Account Lead / OD / Director). Used both for a brand-new platform and
 *  to correct a client closed before `close()` split the checklist per-row: add
 *  each real platform here, then deactivate the old joined-string row. */
export function addPlatform(clientId: string, input: AddPlatformInput): Promise<{ platform_id: number }> {
  return api.post<{ platform_id: number }>(`/clients/${clientId}/platforms`, input);
}

/** PATCH /clients/{id}/platforms/{pid} — correct store link / managed-since, or
 *  deactivate (active:false) a platform — removal from the list, never a delete. */
export function updatePlatform(
  clientId: string,
  platformId: number,
  patchInput: { store_link?: string; managed_since?: string; active?: boolean },
): Promise<{ ok: boolean }> {
  return patch<{ ok: boolean }>(`/clients/${clientId}/platforms/${platformId}`, patchInput);
}

/**
 * PUT /clients/{id}/platforms/{pid}/shop-id — PX-M2a: set or clear the Shop ID
 * gate value (Account Lead/Director OR the client's owning AM — a wider gate
 * than `updatePlatform`'s Account Lead/OD/Director, see
 * `productexchange.canIsiShopId`). Sent as `''` to clear, same convention as
 * `report.setTahapFokus`; the server echoes what it stored.
 */
export function setShopId(clientId: string, platformId: number, shopId: string): Promise<{ shop_id: string | null }> {
  return api.put<{ shop_id: string | null }>(
    `/clients/${clientId}/platforms/${platformId}/shop-id`, { shop_id: shopId });
}

/** R3 — the buyer-journey stage a store is currently chasing; PDT's Tahap section reads it. */
export const TAHAP_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Belum ditetapkan' },
  { value: 'awareness', label: 'Awareness' },
  { value: 'consideration', label: 'Consideration' },
  { value: 'conversion', label: 'Conversion' },
];

export function labelTahap(v: string | null): string {
  return TAHAP_OPTIONS.find((o) => o.value === (v ?? ''))?.label ?? (v ?? '');
}

/**
 * PUT /clients/{id}/platforms/{pid}/tahap-fokus — set or clear the store's stage.
 *
 * Sent as `''` to clear, because that is what the blank `<option>` submits and
 * translating it here would hide the one state the field must be able to return
 * to. The server echoes what it stored, so the caller renders the truth rather
 * than its own optimism.
 */
export function setTahapFokus(clientId: string, platformId: number, tahap: string): Promise<{ tahap_fokus: string | null }> {
  return api.put<{ tahap_fokus: string | null }>(
    `/clients/${clientId}/platforms/${platformId}/tahap-fokus`, { tahap });
}
