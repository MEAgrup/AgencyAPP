/**
 * Refund layanan — Ajukan Refund (Delivery Klien) → Antrean Refund (Finance) →
 * Payment History, Kinerja Sales, status layanan.
 *
 * Permintaan Yulianti (Head of Account), email 2026-12-06; disetujui Yohan
 * 2026-12-11. Keputusan: `docs/decisions/2026-12-11-refund-layanan.md`.
 *
 * ## Refund ≠ Void
 *
 * Void = batal TANPA pengembalian dana — uang tetap diterima, tidak menyentuh
 * Payment History. Refund = dana dikembalikan ke klien: diajukan Account,
 * diverifikasi Finance, lalu tercatat sebagai uang keluar.
 *
 * ## Alur (mesin #41 `service_refund`)
 *
 *   requestRefund   AM pemilik / Account lead / Director (cermin
 *                   `client.canRequestVoid`) — lahir `[Menunggu Verifikasi]`,
 *                   status layanan TIDAK berubah. Paling banyak satu pengajuan
 *                   menunggu per layanan (partial unique index). Selama itu
 *                   Void/Hold/Selesai layanan diblok (`client.assertNoPendingRefund`).
 *   approveRefund   Finance (staff/lead) / Director, BUKAN pengajunya. SATU
 *                   transaksi DB: RFD → `[Disetujui]`; baris Payment History
 *                   refund (`client_payment_adjustments`, PAD-) lahir dan
 *                   langsung `[Terverifikasi]`; layanan → `[Cancelled — Service
 *                   Refunded]` (terminal); Brief anak mengikuti kaskade Void
 *                   (yang belum `[Approved]` dibatalkan). Idempoten: baris RFD
 *                   dikunci `FOR UPDATE`, klik kedua melihat status sudah
 *                   diputus dan ditolak 409 — tidak ada baris kedua.
 *   rejectRefund    Finance / Director, Catatan Finance wajib. Tanpa efek ke
 *                   Payment History, Sales, maupun status layanan.
 *
 * ## Batas nilai
 *
 * Σ refund disetujui atas transaksi asal ≤ uang yang sudah TERVERIFIKASI
 * Finance untuk transaksi itu (`payment_verifications`). Transaksi asal =
 * predikat layanan↔transaksi yang sama dengan komisi (`finance.dealServiceRows`).
 * Layanan tanpa transaksi CDPS (Bridge MEAGO) atau tanpa pembayaran
 * terverifikasi tidak bisa direfund — pakai Void.
 *
 * ## Akses
 *
 * Bacaan berjalan di koneksi privileged dengan gerbang TS sebagai dinding
 * utama (pola `paymenthistory`). RLS `service_refund_requests_select`
 * mencerminkan gerbang yang sama untuk jalur authenticated.
 */
import { money, notification, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import * as client from './client';
import { dealServiceRows, FINANCE_DIVISION } from './finance';
import {
  canReadPaymentHistory, JENIS_REFUND, STATUS_PAD_MENUNGGU, STATUS_PAD_TERVERIFIKASI, verifikatorIds,
} from './paymenthistory';

export type Actor = permission.Actor;

const MACHINE = 'service_refund';
const ENTITY = 'service_refund';
const TABLE = 'service_refund_requests';
const ACCOUNT_DIVISION = 'Account';

export const STATUS_RFD_MENUNGGU = '[Menunggu Verifikasi]';
export const STATUS_RFD_DISETUJUI = '[Disetujui]';
export const STATUS_RFD_DITOLAK = '[Ditolak]';
export const STATUS_RFD = [STATUS_RFD_MENUNGGU, STATUS_RFD_DISETUJUI, STATUS_RFD_DITOLAK] as const;

/** Lima status layanan yang boleh diajukan refund (cermin edge `service` → Refunded di migrasi). */
export const REFUNDABLE_SERVICE_STATUSES: ReadonlySet<string> = new Set([
  '[Awaiting Onboarding]', '[Strategy Approved]', '[Briefed]', '[In Execution]', '[On Hold]',
]);

export const MSG_INCOMPLETE = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';
export const MSG_NOT_FOUND = '[pengajuan refund tidak ditemukan]';
export const MSG_SERVICE_NOT_FOUND = '[layanan tidak ditemukan]';
export const MSG_FORBIDDEN_AJUKAN = '[anda tidak memiliki akses untuk mengajukan refund layanan ini]';
export const MSG_FORBIDDEN_PUTUS = '[hanya Finance yang dapat memverifikasi pengajuan refund]';
export const MSG_FORBIDDEN_BACA = '[anda tidak memiliki akses ke pengajuan refund ini]';
export const MSG_EMPAT_MATA = '[pengajuan refund harus diputus oleh Finance lain, bukan pengajunya]';
export const MSG_SUDAH_DIAJUKAN = '[layanan ini sudah memiliki pengajuan refund yang menunggu verifikasi]';
export const MSG_STATUS_TIDAK_BISA = '[layanan dengan status ini tidak dapat diajukan refund]';
export const MSG_SUDAH_DIPUTUS = '[pengajuan refund ini sudah diputuskan]';
export const MSG_NOMINAL_TIDAK_VALID = '[nominal harus berupa angka lebih dari 0]';
export const MSG_BELUM_DIBAYAR =
  '[refund hanya bisa diajukan untuk layanan yang pembayarannya sudah terverifikasi Finance]';
export const MSG_MELEBIHI_DIBAYAR = '[nilai refund melebihi nominal yang sudah terverifikasi dibayar]';
export const MSG_CATATAN_TOLAK = '[catatan Finance wajib diisi saat menolak pengajuan]';

export class ValidationError extends Error {
  constructor(message: string = MSG_INCOMPLETE) {
    super(message);
    this.name = 'RefundValidationError';
  }
}
export class ForbiddenError extends Error {
  constructor(message: string = MSG_FORBIDDEN_BACA) {
    super(message);
    this.name = 'RefundForbiddenError';
  }
}
export class NotFoundError extends Error {
  constructor(message: string = MSG_NOT_FOUND) {
    super(message);
    this.name = 'RefundNotFoundError';
  }
}
export class ConflictError extends Error {
  constructor(message: string = MSG_SUDAH_DIPUTUS) {
    super(message);
    this.name = 'RefundConflictError';
  }
}

/**
 * Brief anak dibatalkan oleh kaskade OTOMATIS dari keputusan Finance. Edge
 * `brief_task → [Cancelled — Service Voided]` ber-`require_lead=true`, dan
 * Finance staff tidak lolos gerbang itu; jadi kaskadenya berjalan sebagai
 * SYSTEM (preseden `finance.SYSTEM_ACTOR`), sementara baris audit
 * `service_refunded` mencatat Finance pemutusnya + daftar Brief yang dibatalkan.
 */
const SYSTEM_ACTOR: Actor = { employeeId: 'SYSTEM', role: permission.makeRole({ director: true }) };

// ---------------------------------------------------------------------------
// Permission
// ---------------------------------------------------------------------------

/** canRequestRefund — AM pemilik (AM/CRO), Account lead, Director. Cermin `client.canRequestVoid`. */
export function canRequestRefund(actor: Actor, ownerAm: string): boolean {
  if (actor.role.director) return true;
  if (permission.inDivision(actor, ACCOUNT_DIVISION)) {
    if (actor.role.level === permission.LevelSpv) return true;
    return ownerAm !== '' && actor.employeeId === ownerAm;
  }
  return false;
}

/** canDecideRefund — Finance (staff/lead) atau Director. */
export function canDecideRefund(actor: Actor): boolean {
  if (actor.role.director) return true;
  return permission.inDivision(actor, FINANCE_DIVISION) &&
    (actor.role.level === permission.LevelSpv || permission.isStaffOrTeamLead(actor));
}

/** canViewRefundQueue — Antrean Refund: Finance, OD/read-all, Director. */
export function canViewRefundQueue(actor: Actor): boolean {
  return actor.role.director || permission.canReadAll(actor) || permission.inDivision(actor, FINANCE_DIVISION);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseNominal(raw: string | number | null | undefined): money.Money {
  const s = raw === null || raw === undefined ? '' : String(raw).trim();
  if (s === '') throw new ValidationError();
  let m: money.Money;
  try {
    m = money.parse(s);
  } catch {
    throw new ValidationError(MSG_NOMINAL_TIDAK_VALID);
  }
  if (m <= 0n || !money.muatKolomUang(m)) throw new ValidationError(MSG_NOMINAL_TIDAK_VALID);
  return m;
}

interface LockedService {
  id: string;
  status: string;
  clientId: string;
  name: string;
  standardPrice: string;
  ownerAm: string;
}

async function lockService(tx: Queryable, serviceId: string): Promise<LockedService> {
  const rows = await tx<{
    id: string; status: string; client_id: string; name: string; standard_price: string; owner_am: string | null;
  }[]>`
    select s.id, s.status, s.client_id, s.name, s.standard_price::text as standard_price,
           c.assigned_am_id as owner_am
      from services s join clients c on c.id = s.client_id
     where s.id = ${serviceId} for update of s`;
  if (rows.length === 0) throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
  const r = rows[0];
  return {
    id: r.id, status: r.status, clientId: r.client_id, name: r.name,
    standardPrice: r.standard_price, ownerAm: r.owner_am ?? '',
  };
}

/** transaksiAsal — TRX- yang memiliki layanan ini lewat predikat komisi (`dealServiceRows`). */
async function transaksiAsal(tx: Queryable, clientId: string, serviceId: string): Promise<{ id: string; createdBy: string } | null> {
  const trxs = await tx<{ id: string; created_by: string }[]>`
    select id, created_by from transactions where client_id = ${clientId}`;
  if (trxs.length === 0) return null;
  const rows = await dealServiceRows(tx, trxs.map((t) => t.id));
  const hit = rows.find((r) => r.serviceId === serviceId);
  if (hit === undefined) return null;
  const t = trxs.find((x) => x.id === hit.transactionId);
  return t === undefined ? null : { id: t.id, createdBy: t.created_by };
}

/**
 * sisaBisaDirefund — uang terverifikasi transaksi asal dikurangi refund yang
 * SUDAH disetujui atas transaksi yang sama. Pure di sisi uang; diuji lewat
 * `batasRefund`.
 */
async function sisaBisaDirefund(tx: Queryable, transactionId: string): Promise<{ terverifikasi: money.Money; sudahDirefund: money.Money }> {
  const v = await tx<{ total: string | null }[]>`
    select coalesce(sum(amount), 0)::text as total from payment_verifications where transaction_id = ${transactionId}`;
  const r = await tx<{ total: string | null }[]>`
    select coalesce(sum(approved_amount), 0)::text as total from service_refund_requests
     where transaction_id = ${transactionId} and status = ${STATUS_RFD_DISETUJUI}`;
  return { terverifikasi: money.parse(v[0]?.total ?? '0'), sudahDirefund: money.parse(r[0]?.total ?? '0') };
}

/** batasRefund — pure: berapa yang masih boleh direfund (tidak pernah negatif). */
export function batasRefund(terverifikasi: money.Money, sudahDirefund: money.Money): money.Money {
  const sisa = terverifikasi - sudahDirefund;
  return sisa > 0n ? sisa : 0n;
}

// ---------------------------------------------------------------------------
// Read model
// ---------------------------------------------------------------------------

export interface RefundRequest {
  id: string;
  clientId: string;
  clientToko: string | null;
  serviceId: string;
  serviceNama: string;
  serviceStatus: string;
  /** Status layanan saat diajukan — penentu label tombol "Refund" vs "Ajukan Refund". */
  serviceStatusAwal: string;
  /** `services.standard_price` — kolom NILAI LAYANAN di antrean. */
  nilaiLayanan: string;
  transactionId: string | null;
  salesPicId: string | null;
  salesPicNama: string | null;
  status: string;
  alasan: string;
  requestedAmount: string;
  requestedBy: string;
  requestedByNama: string | null;
  requestedAt: Date;
  approvedAmount: string | null;
  /** "YYYY-MM-DD". */
  refundDate: string | null;
  clientBankAccount: string | null;
  transferProofUrl: string | null;
  financeNote: string | null;
  decidedBy: string | null;
  decidedByNama: string | null;
  decidedAt: Date | null;
  paymentAdjustmentId: string | null;
}

export interface RefundDetail extends RefundRequest {
  /** Sisa yang masih boleh direfund atas transaksi asal (batas `Nilai Refund Disetujui`). */
  maksimalRefund: string;
  /** Bolehkah actor ini memutus pengajuan ini (Finance/Director, bukan pengaju, masih menunggu). */
  bolehDiputus: boolean;
}

const SELECT_COLS = (sql: Queryable) => sql`
  select r.id, r.client_id, c.toko as client_toko, r.service_id, s.name as service_nama,
         s.status as service_status, r.service_status_awal, s.standard_price::text as nilai_layanan,
         r.transaction_id, r.sales_pic_id, private.employee_display_name(r.sales_pic_id) as sales_pic_nama,
         r.status, r.alasan, r.requested_amount::text as requested_amount, r.requested_by,
         private.employee_display_name(r.requested_by) as requested_by_nama, r.requested_at,
         r.approved_amount::text as approved_amount, r.refund_date, r.client_bank_account,
         r.transfer_proof_url, r.finance_note, r.decided_by,
         private.employee_display_name(r.decided_by) as decided_by_nama, r.decided_at,
         r.payment_adjustment_id, c.assigned_am_id, c.sales_pic_id as client_sales_pic_id,
         c.commission_payment_pic_id
    from service_refund_requests r
    join services s on s.id = r.service_id
    join clients c on c.id = r.client_id`;

interface RawRow {
  id: string; client_id: string; client_toko: string | null; service_id: string; service_nama: string;
  service_status: string; service_status_awal: string; nilai_layanan: string; transaction_id: string | null;
  sales_pic_id: string | null; sales_pic_nama: string | null; status: string; alasan: string;
  requested_amount: string; requested_by: string; requested_by_nama: string | null; requested_at: Date;
  approved_amount: string | null; refund_date: Date | null; client_bank_account: string | null;
  transfer_proof_url: string | null; finance_note: string | null; decided_by: string | null;
  decided_by_nama: string | null; decided_at: Date | null; payment_adjustment_id: string | null;
  assigned_am_id: string | null; client_sales_pic_id: string | null; commission_payment_pic_id: string | null;
}

function toRequest(r: RawRow): RefundRequest {
  const m = (v: string | null) => (v === null ? null : money.decimal(money.parse(v)));
  return {
    id: r.id, clientId: r.client_id, clientToko: r.client_toko, serviceId: r.service_id,
    serviceNama: r.service_nama, serviceStatus: r.service_status, serviceStatusAwal: r.service_status_awal,
    nilaiLayanan: money.decimal(money.parse(r.nilai_layanan)), transactionId: r.transaction_id,
    salesPicId: r.sales_pic_id, salesPicNama: r.sales_pic_nama, status: r.status, alasan: r.alasan,
    requestedAmount: money.decimal(money.parse(r.requested_amount)), requestedBy: r.requested_by,
    requestedByNama: r.requested_by_nama, requestedAt: r.requested_at, approvedAmount: m(r.approved_amount),
    refundDate: r.refund_date === null ? null : tz.dateString(r.refund_date),
    clientBankAccount: r.client_bank_account, transferProofUrl: r.transfer_proof_url,
    financeNote: r.finance_note, decidedBy: r.decided_by, decidedByNama: r.decided_by_nama,
    decidedAt: r.decided_at, paymentAdjustmentId: r.payment_adjustment_id,
  };
}

/** canReadRefund — cermin RLS `service_refund_requests_select`. */
export function canReadRefund(actor: Actor, r: Pick<RawRow, 'requested_by' | 'assigned_am_id' | 'client_sales_pic_id' | 'commission_payment_pic_id'>): boolean {
  if (r.requested_by === actor.employeeId) return true;
  return canReadPaymentHistory(actor, {
    salesPicId: r.client_sales_pic_id, assignedAmId: r.assigned_am_id, commissionPaymentPicId: r.commission_payment_pic_id,
  });
}

/** listRefunds — Antrean Refund Finance. Default: `[Menunggu Verifikasi]`, terlama dulu. */
export async function listRefunds(sql: Queryable, actor: Actor, status: string = STATUS_RFD_MENUNGGU): Promise<RefundRequest[]> {
  if (!canViewRefundQueue(actor)) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  const st = (STATUS_RFD as readonly string[]).includes(status) ? status : STATUS_RFD_MENUNGGU;
  const rows = await sql<RawRow[]>`
    ${SELECT_COLS(sql)}
     where r.status = ${st}
     order by ${st === STATUS_RFD_MENUNGGU ? sql`r.requested_at asc` : sql`r.decided_at desc`}, r.id`;
  return rows.map(toRequest);
}

/** getRefund — detail satu RFD + batas nilai untuk form verifikasi. */
export async function getRefund(sql: Queryable, actor: Actor, id: string): Promise<RefundDetail> {
  const rows = await sql<RawRow[]>`${SELECT_COLS(sql)} where r.id = ${id}`;
  if (rows.length === 0) throw new NotFoundError();
  const raw = rows[0];
  if (!canReadRefund(actor, raw)) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  let maks = 0n;
  if (raw.transaction_id !== null) {
    const s = await sisaBisaDirefund(sql, raw.transaction_id);
    maks = batasRefund(s.terverifikasi, s.sudahDirefund);
  }
  return {
    ...toRequest(raw),
    maksimalRefund: money.decimal(maks),
    bolehDiputus: raw.status === STATUS_RFD_MENUNGGU && canDecideRefund(actor) && actor.employeeId !== raw.requested_by,
  };
}

/** refundsOfClient — semua RFD satu klien (badge Delivery Klien). Gerbang = Payment History klien. */
export async function refundsOfClient(sql: Queryable, actor: Actor, clientId: string): Promise<RefundRequest[]> {
  const owners = await sql<{ sales_pic_id: string | null; assigned_am_id: string | null; commission_payment_pic_id: string | null }[]>`
    select sales_pic_id, assigned_am_id, commission_payment_pic_id from clients where id = ${clientId}`;
  if (owners.length === 0) throw new NotFoundError('[klien tidak ditemukan]');
  const o = owners[0];
  const bolehBaca = canReadPaymentHistory(actor, {
    salesPicId: o.sales_pic_id, assignedAmId: o.assigned_am_id, commissionPaymentPicId: o.commission_payment_pic_id,
  }) || (permission.inDivision(actor, ACCOUNT_DIVISION) && actor.role.level === permission.LevelSpv);
  if (!bolehBaca) throw new ForbiddenError(MSG_FORBIDDEN_BACA);
  const rows = await sql<RawRow[]>`${SELECT_COLS(sql)} where r.client_id = ${clientId} order by r.requested_at desc, r.id desc`;
  return rows.map(toRequest);
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export interface RequestRefundInput {
  alasan: string;
  /** Default = nilai layanan (`standard_price`). */
  nilai?: string | number | null;
}

export interface RefundMutationResult {
  id: string;
  status: string;
  serviceId: string;
  serviceStatus: string;
  paymentAdjustmentId: string | null;
  voidedBriefs: string[];
  skippedApprovedBriefs: string[];
}

/** requestRefund — Account mengajukan refund dari Delivery Klien; lahir `[Menunggu Verifikasi]`. */
export async function requestRefund(
  sql: Sql, actor: Actor, serviceId: string, input: RequestRefundInput, now: Date = new Date(),
): Promise<RefundMutationResult> {
  const alasan = (input.alasan ?? '').trim();
  if (alasan === '') throw new ValidationError();
  const nilaiRaw = input.nilai === undefined || input.nilai === null ? '' : String(input.nilai).trim();

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await lockService(tx, serviceId);
    if (!canRequestRefund(actor, svc.ownerAm)) throw new ForbiddenError(MSG_FORBIDDEN_AJUKAN);
    if (!REFUNDABLE_SERVICE_STATUSES.has(svc.status)) throw new ConflictError(MSG_STATUS_TIDAK_BISA);
    const pending = await tx<{ id: string }[]>`
      select id from service_refund_requests where service_id = ${serviceId} and status = ${STATUS_RFD_MENUNGGU}`;
    if (pending.length > 0) throw new ConflictError(MSG_SUDAH_DIAJUKAN);

    const trx = await transaksiAsal(tx, svc.clientId, serviceId);
    if (trx === null) throw new ValidationError(MSG_BELUM_DIBAYAR);
    const { terverifikasi, sudahDirefund } = await sisaBisaDirefund(tx, trx.id);
    const batas = batasRefund(terverifikasi, sudahDirefund);
    if (batas <= 0n) throw new ValidationError(MSG_BELUM_DIBAYAR);
    const nilai = nilaiRaw === '' ? parseNominal(svc.standardPrice) : parseNominal(nilaiRaw);
    if (nilai > batas) throw new ValidationError(MSG_MELEBIHI_DIBAYAR);

    const id = await ex.ident.identNext('RFD', now);
    await tx`
      insert into service_refund_requests
        (id, client_id, service_id, transaction_id, sales_pic_id, service_status_awal, alasan,
         requested_amount, requested_by, requested_at, status)
      values
        (${id}, ${svc.clientId}, ${serviceId}, ${trx.id}, ${trx.createdBy}, ${svc.status},
         ${alasan.slice(0, 1000)}, ${money.decimal(nilai)}, ${actor.employeeId}, ${now}, ${STATUS_RFD_MENUNGGU})`;
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'create',
      beforeJson: null,
      afterJson: {
        client_id: svc.clientId, service_id: serviceId, transaction_id: trx.id, alasan,
        requested_amount: money.decimal(nilai), status: STATUS_RFD_MENUNGGU, service_status: svc.status,
      },
      createdBy: actor.employeeId,
    });
    await notification.emit(ex.notify, {
      event: notification.EVENTS.RefundDiajukan,
      entityType: ENTITY, entityId: id, actor: actor.employeeId,
      explicitRecipients: await verifikatorIds(tx), notifyActor: false,
      deepLink: `/finance/refund/${id}`,
    });
    return {
      id, status: STATUS_RFD_MENUNGGU, serviceId, serviceStatus: svc.status,
      paymentAdjustmentId: null, voidedBriefs: [], skippedApprovedBriefs: [],
    };
  });
}

export interface ApproveRefundInput {
  nilaiDisetujui: string | number | null | undefined;
  /** "YYYY-MM-DD"; default hari ini (WIB). */
  tanggalPengembalian?: string | null;
  rekeningTujuan: string;
  buktiTransfer?: string | null;
  catatanFinance?: string | null;
}

interface LockedRfd {
  client_id: string; service_id: string; transaction_id: string | null; sales_pic_id: string | null;
  status: string; requested_by: string; alasan: string;
}

async function lockRfd(tx: Queryable, actor: Actor, id: string): Promise<LockedRfd> {
  const rows = await tx<LockedRfd[]>`
    select client_id, service_id, transaction_id, sales_pic_id, status, requested_by, alasan
      from service_refund_requests where id = ${id} for update`;
  if (rows.length === 0) throw new NotFoundError();
  const r = rows[0];
  if (actor.employeeId === r.requested_by) throw new ForbiddenError(MSG_EMPAT_MATA);
  if (r.status !== STATUS_RFD_MENUNGGU) throw new ConflictError(MSG_SUDAH_DIPUTUS);
  return r;
}

async function selesaikanNotifDiajukan(tx: Queryable, id: string): Promise<void> {
  await tx`
    select mark_notification_read(n.id, n.recipient_employee_id)
      from notifications n
     where n.entity_type = ${ENTITY} and n.entity_id = ${id}
       and n.event_type = ${notification.EVENTS.RefundDiajukan}
       and n.read_at is null`;
}

function penerimaKeputusan(r: LockedRfd): string[] {
  return [...new Set([r.requested_by, r.sales_pic_id].filter((x): x is string => !!x && x !== 'SYSTEM'))];
}

async function transitionOrThrow(
  ex: ReturnType<typeof executors>, req: Parameters<typeof statemachine.transition>[1],
): Promise<void> {
  const res = await statemachine.transition(ex.sm, req);
  if (!res.ok) {
    throw res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
  }
}

/**
 * approveRefund — Finance menyetujui & memproses refund. Atomik (satu
 * transaksi DB) dan idempoten (lihat header modul).
 */
export async function approveRefund(
  sql: Sql, actor: Actor, id: string, input: ApproveRefundInput, now: Date = new Date(),
): Promise<RefundMutationResult> {
  if (!canDecideRefund(actor)) throw new ForbiddenError(MSG_FORBIDDEN_PUTUS);
  const nilai = parseNominal(input.nilaiDisetujui);
  const tanggal = (input.tanggalPengembalian ?? '').trim() || tz.dateString(now);
  const rekening = (input.rekeningTujuan ?? '').trim();
  if (!RE_DATE.test(tanggal) || rekening === '') throw new ValidationError();
  const bukti = (input.buktiTransfer ?? '').trim() || null;
  const catatan = (input.catatanFinance ?? '').trim() || null;

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockRfd(tx, actor, id);
    const svc = await lockService(tx, r.service_id);
    if (!REFUNDABLE_SERVICE_STATUSES.has(svc.status)) throw new ConflictError(MSG_STATUS_TIDAK_BISA);
    if (r.transaction_id === null) throw new ValidationError(MSG_BELUM_DIBAYAR);
    const { terverifikasi, sudahDirefund } = await sisaBisaDirefund(tx, r.transaction_id);
    if (nilai > batasRefund(terverifikasi, sudahDirefund)) throw new ValidationError(MSG_MELEBIHI_DIBAYAR);

    // 1. Baris Payment History (model PAD- yang sudah ada). `created_by` =
    //    pengaju RFD, `diputus_oleh` = Finance ini — empat mata PAD utuh.
    const padId = await ex.ident.identNext('PAD', now);
    const padCatatan = `Refund ${id} · ${svc.id} · ${svc.name} — ${r.alasan}`.slice(0, 500);
    await tx`
      insert into client_payment_adjustments
        (id, client_id, jenis, tanggal, nominal, sales_pic_id, catatan, bukti, status, created_by)
      values
        (${padId}, ${r.client_id}, ${JENIS_REFUND}, ${tanggal}, ${money.decimal(nilai)}, ${r.sales_pic_id},
         ${padCatatan}, ${bukti}, ${STATUS_PAD_MENUNGGU}, ${r.requested_by})`;
    await ex.audit.insertAudit({
      entityType: 'payment_adjustment', entityId: padId, actorEmployeeId: actor.employeeId, action: 'create',
      beforeJson: null,
      afterJson: {
        client_id: r.client_id, jenis: JENIS_REFUND, tanggal, nominal: money.decimal(nilai),
        status: STATUS_PAD_MENUNGGU, sumber_refund: id,
      },
      createdBy: actor.employeeId,
    });
    await tx`
      update client_payment_adjustments
         set diputus_oleh = ${actor.employeeId}, diputus_pada = ${now}
       where id = ${padId}`;
    await transitionOrThrow(ex, {
      machine: 'payment_adjustment', entityType: 'payment_adjustment', table: 'client_payment_adjustments',
      entityId: padId, to: STATUS_PAD_TERVERIFIKASI, actor,
    });

    // 2. RFD → [Disetujui]. Isian Finance ditulis SEBELUM transisi (CHECK
    //    `ck_srr_disetujui` diperiksa per statement).
    await tx`
      update service_refund_requests
         set approved_amount = ${money.decimal(nilai)}, refund_date = ${tanggal},
             client_bank_account = ${rekening.slice(0, 255)}, transfer_proof_url = ${bukti === null ? null : bukti.slice(0, 500)},
             finance_note = ${catatan === null ? null : catatan.slice(0, 1000)},
             decided_by = ${actor.employeeId}, decided_at = ${now}, payment_adjustment_id = ${padId}
       where id = ${id}`;
    await transitionOrThrow(ex, { machine: MACHINE, entityType: ENTITY, table: TABLE, entityId: id, to: STATUS_RFD_DISETUJUI, actor });

    // 3. Layanan → [Cancelled — Service Refunded] + kaskade Brief (reuse Void).
    await transitionOrThrow(ex, {
      machine: 'service', entityType: 'service', table: 'services', entityId: svc.id, to: client.SERVICE_REFUNDED, actor,
    });
    const { voidedBriefs, skippedApprovedBriefs } = await client.cascadeVoidBriefs(ex, tx, svc.id, SYSTEM_ACTOR);
    await ex.audit.insertAudit({
      entityType: 'service', entityId: svc.id, actorEmployeeId: actor.employeeId,
      action: 'service_refunded', beforeJson: { status: svc.status },
      afterJson: {
        status: client.SERVICE_REFUNDED, refund_id: id, payment_adjustment_id: padId,
        approved_amount: money.decimal(nilai), voided_briefs: voidedBriefs,
        skipped_approved_briefs: skippedApprovedBriefs,
      },
      createdBy: actor.employeeId,
    });

    await selesaikanNotifDiajukan(tx, id);
    await notification.emit(ex.notify, {
      event: notification.EVENTS.RefundDisetujui,
      entityType: ENTITY, entityId: id, actor: actor.employeeId,
      explicitRecipients: penerimaKeputusan(r), notifyActor: false,
      deepLink: `/clients/${r.client_id}`,
    });
    return {
      id, status: STATUS_RFD_DISETUJUI, serviceId: svc.id, serviceStatus: client.SERVICE_REFUNDED,
      paymentAdjustmentId: padId, voidedBriefs, skippedApprovedBriefs,
    };
  });
}

/** rejectRefund — Finance menolak; Catatan Finance wajib. Tanpa efek uang/status layanan. */
export async function rejectRefund(
  sql: Sql, actor: Actor, id: string, catatanFinance: string, now: Date = new Date(),
): Promise<RefundMutationResult> {
  if (!canDecideRefund(actor)) throw new ForbiddenError(MSG_FORBIDDEN_PUTUS);
  const catatan = (catatanFinance ?? '').trim();
  if (catatan === '') throw new ValidationError(MSG_CATATAN_TOLAK);

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockRfd(tx, actor, id);
    await tx`
      update service_refund_requests
         set finance_note = ${catatan.slice(0, 1000)}, decided_by = ${actor.employeeId}, decided_at = ${now}
       where id = ${id}`;
    await transitionOrThrow(ex, { machine: MACHINE, entityType: ENTITY, table: TABLE, entityId: id, to: STATUS_RFD_DITOLAK, actor });
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'refund_ditolak',
      beforeJson: { status: STATUS_RFD_MENUNGGU }, afterJson: { status: STATUS_RFD_DITOLAK, finance_note: catatan },
      createdBy: actor.employeeId,
    });
    await selesaikanNotifDiajukan(tx, id);
    await notification.emit(ex.notify, {
      event: notification.EVENTS.RefundDitolak,
      entityType: ENTITY, entityId: id, actor: actor.employeeId,
      explicitRecipients: penerimaKeputusan(r), notifyActor: false,
      deepLink: `/clients/${r.client_id}`,
    });
    const svc = await tx<{ status: string }[]>`select status from services where id = ${r.service_id}`;
    return {
      id, status: STATUS_RFD_DITOLAK, serviceId: r.service_id, serviceStatus: svc[0]?.status ?? '',
      paymentAdjustmentId: null, voidedBriefs: [], skippedApprovedBriefs: [],
    };
  });
}
