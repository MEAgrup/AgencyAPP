/**
 * Payment History per klien — pengganti panel "Payment Intent" (permintaan
 * Yulianti, Head of Account, email 25 Nov 2026).
 *
 * Tujuh jenis: `awal`, `komisi`, `perpanjangan`, `cross_sell`, `termin`,
 * `alih_jasa`, `refund`. Tiap baris: tanggal, jenis, Sales PIC, nominal, status
 * verifikasi Finance (`menunggu` / `terverifikasi` / `ditolak`). Ringkasan:
 * Total Pembayaran, Total Refund, Total Bersih (= pembayaran − refund).
 *
 * ## Lima jenis pertama DITURUNKAN, bukan disalin (house rule #4)
 *
 * Semuanya sudah tercatat di tabel uang yang ada, jadi riwayatnya dihitung saat
 * dibaca — data lama tampil tanpa backfill, dan tidak ada angka kedua yang bisa
 * menyimpang dari `transactions`/`payment_verifications`:
 *
 *   - Jenis dasar sebuah `TRX-` = `renewal_requests.jenis` yang menunjuknya
 *     (`perpanjangan` / `cross_sell` / `bayar_komisi`→`komisi`), selain itu
 *     `awal` (closing). `payment_intent_scheme` (Payment Intent lama) ikut
 *     tampil sebagai `skema` per baris.
 *   - Setiap event `payment_verifications` = satu baris `terverifikasi`
 *     (nominal = jumlah diterima, tanggal = tanggal diterima).
 *   - Sisa tagihan yang belum diverifikasi = baris `menunggu`: per termin yang
 *     belum lunas bila transaksinya berjadwal (nominal = sisa termin itu,
 *     tanggal = jatuh tempo), atau satu baris sisa bila tidak (tanggal =
 *     tanggal transaksi). Dasarnya `total_agreed_value` — sama dengan Amount
 *     Outstanding di halaman transaksi Finance.
 *   - **Pembayaran PERTAMA sebuah transaksi berjenis dasarnya; pembayaran
 *     berikutnya = `termin`.** Urutannya: yang sudah diverifikasi (tanggal
 *     terima), lalu yang masih menunggu (no. termin).
 *   - Sales PIC = `transactions.created_by` (yang melakukan closing / eksekusi
 *     perpanjangan / penagihan komisi).
 *
 * ## Refund & alih jasa — satu-satunya data baru
 *
 * `client_payment_adjustments` (`PAD-`): diinput Finance/Director, diputus
 * `[Terverifikasi]` / `[Ditolak]` oleh Finance/Director yang BUKAN penginputnya,
 * lewat `sm_transition` (mesin #40 `payment_adjustment`). Refund mengurangi
 * Total Bersih; alih jasa dicatat dengan nominalnya tetapi netral terhadap
 * total (uang pindah layanan, bukan masuk/keluar) — keputusan terbuka di PR.
 *
 * ## Totals hanya dari yang `terverifikasi`
 *
 * Yang menunggu atau ditolak belum/tidak pernah menjadi uang — menjumlahkannya
 * membuat Total Bersih berubah setiap Sales menagih, sebelum klien membayar.
 *
 * ## Akses
 *
 * Baca = cermin `transactions_select` (akses uang klien yang SUDAH ada):
 * Director/OD, divisi Finance, pemilik klien (Sales PIC / AM / PIC komisi),
 * Head/SPV Sales, Head/SPV Account. Sales staff hanya klien miliknya. Bacaan
 * berjalan di koneksi privileged (RLS `payment_verifications` sengaja tertutup
 * bagi Sales — pola `finance.spkLinkOfClient`), jadi gerbang TS ini DINDING
 * UTAMA dan diuji per role. Tulis/verifikasi penyesuaian = Finance/Director.
 */
import { money, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql } from '@cdps/db';
import { FINANCE_DIVISION, INST_TERVERIFIKASI, PAYMENT_LUNAS } from './finance';

export type Actor = permission.Actor;

const MACHINE = 'payment_adjustment';
const ENTITY = 'payment_adjustment';
const TABLE = 'client_payment_adjustments';
const SALES_DIVISION = 'Sales';
const ACCOUNT_DIVISION = 'Account';

export const STATUS_PAD_MENUNGGU = '[Menunggu Verifikasi]';
export const STATUS_PAD_TERVERIFIKASI = '[Terverifikasi]';
export const STATUS_PAD_DITOLAK = '[Ditolak]';

export const JENIS_AWAL = 'awal';
export const JENIS_KOMISI = 'komisi';
export const JENIS_PERPANJANGAN = 'perpanjangan';
export const JENIS_CROSS_SELL = 'cross_sell';
export const JENIS_TERMIN = 'termin';
export const JENIS_ALIH_JASA = 'alih_jasa';
export const JENIS_REFUND = 'refund';

export type JenisPembayaran =
  | typeof JENIS_AWAL | typeof JENIS_KOMISI | typeof JENIS_PERPANJANGAN | typeof JENIS_CROSS_SELL
  | typeof JENIS_TERMIN | typeof JENIS_ALIH_JASA | typeof JENIS_REFUND;

export type StatusVerifikasi = 'menunggu' | 'terverifikasi' | 'ditolak';

export const KEPUTUSAN_VERIFIKASI = 'terverifikasi';
export const KEPUTUSAN_TOLAK = 'ditolak';

export const MSG_INCOMPLETE = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';
export const MSG_CLIENT_NOT_FOUND = '[klien tidak ditemukan]';
export const MSG_PENYESUAIAN_NOT_FOUND = '[penyesuaian pembayaran tidak ditemukan]';
export const MSG_FORBIDDEN = '[anda tidak memiliki akses ke Payment History klien ini]';
export const MSG_FORBIDDEN_TULIS = '[hanya Finance yang dapat mencatat dan memverifikasi refund / alih jasa]';
export const MSG_EMPAT_MATA = '[penyesuaian harus diverifikasi oleh Finance lain, bukan penginputnya]';
export const MSG_SUDAH_DIPUTUS = '[penyesuaian pembayaran ini sudah diputuskan]';
export const MSG_NOMINAL_TIDAK_VALID = '[nominal harus berupa angka lebih dari 0]';
export const MSG_ALASAN_TOLAK = '[alasan penolakan wajib diisi]';

export class ValidationError extends Error {
  constructor(message: string = MSG_INCOMPLETE) {
    super(message);
    this.name = 'PaymentHistoryValidationError';
  }
}
export class ForbiddenError extends Error {
  constructor(message: string = MSG_FORBIDDEN) {
    super(message);
    this.name = 'PaymentHistoryForbiddenError';
  }
}
export class NotFoundError extends Error {
  constructor(message: string = MSG_CLIENT_NOT_FOUND) {
    super(message);
    this.name = 'PaymentHistoryNotFoundError';
  }
}
export class ConflictError extends Error {
  constructor(message: string = MSG_SUDAH_DIPUTUS) {
    super(message);
    this.name = 'PaymentHistoryConflictError';
  }
}

// ---------------------------------------------------------------------------
// Permission
// ---------------------------------------------------------------------------

/** The three client-ownership pointers `jwt_owns_client` also checks. */
export interface ClientOwners {
  salesPicId: string | null;
  assignedAmId: string | null;
  commissionPaymentPicId: string | null;
}

/** canReadPaymentHistory — cermin `transactions_select` (lihat header). */
export function canReadPaymentHistory(actor: Actor, owners: ClientOwners): boolean {
  if (actor.role.director || permission.canReadAll(actor)) return true;
  if (actor.role.division === FINANCE_DIVISION) return true;
  if (actor.role.level === permission.LevelLead &&
      (actor.role.division === SALES_DIVISION || actor.role.division === ACCOUNT_DIVISION)) {
    return true;
  }
  const id = actor.employeeId;
  return id === owners.salesPicId || id === owners.assignedAmId || id === owners.commissionPaymentPicId;
}

/** canWritePenyesuaian — Finance (staff/lead) atau Director (cermin `finance.canVerifyPayment`). */
export function canWritePenyesuaian(actor: Actor): boolean {
  if (actor.role.director) return true;
  return actor.role.division === FINANCE_DIVISION &&
    (actor.role.level === permission.LevelLead || actor.role.level === permission.LevelStaff);
}

/** canVerifikasiPenyesuaian — penulis yang sah DAN bukan penginputnya (empat mata). */
export function canVerifikasiPenyesuaian(actor: Actor, createdBy: string): boolean {
  return canWritePenyesuaian(actor) && actor.employeeId !== createdBy;
}

// ---------------------------------------------------------------------------
// Read model
// ---------------------------------------------------------------------------

export interface PaymentHistoryRow {
  /** Kunci stabil baris: `PV-<id>` (verifikasi), `<TRX>-SISA[-<INST>]` (menunggu), atau `PAD-…`. */
  key: string;
  /** "YYYY-MM-DD" WIB. */
  tanggal: string;
  jenis: JenisPembayaran;
  salesPicId: string | null;
  salesPicNama: string | null;
  nominal: string;
  status: StatusVerifikasi;
  /** TRX- asal (null untuk refund/alih jasa). */
  transactionId: string | null;
  /** INST- bila baris ini milik satu termin terjadwal. */
  installmentId: string | null;
  /** Payment Intent lama (skema transaksi), null untuk penyesuaian. */
  skema: string | null;
  /** PAD- untuk refund/alih jasa, null untuk baris transaksi. */
  penyesuaianId: string | null;
  catatan: string | null;
  bukti: string | null;
  alasanTolak: string | null;
  diinputOleh: string | null;
  diputusOleh: string | null;
}

export interface PaymentHistoryRingkasan {
  totalPembayaran: string;
  totalRefund: string;
  totalBersih: string;
}

export interface PaymentHistory {
  clientId: string;
  ringkasan: PaymentHistoryRingkasan;
  /** Terbaru dulu. */
  rows: PaymentHistoryRow[];
}

interface ClientRow {
  sales_pic_id: string | null;
  assigned_am_id: string | null;
  commission_payment_pic_id: string | null;
}

async function loadOwners(sql: Queryable, clientId: string): Promise<ClientOwners> {
  const rows = await sql<ClientRow[]>`
    select sales_pic_id, assigned_am_id, commission_payment_pic_id from clients where id = ${clientId}`;
  if (rows.length === 0) throw new NotFoundError();
  return {
    salesPicId: rows[0].sales_pic_id,
    assignedAmId: rows[0].assigned_am_id,
    commissionPaymentPicId: rows[0].commission_payment_pic_id,
  };
}

/** `bayar_komisi` → `komisi`; jenis renewal lain apa adanya; tanpa RNW- = closing awal. */
export function jenisDasar(renewalJenis: string | null): JenisPembayaran {
  if (renewalJenis === 'bayar_komisi') return JENIS_KOMISI;
  if (renewalJenis === JENIS_PERPANJANGAN) return JENIS_PERPANJANGAN;
  if (renewalJenis === JENIS_CROSS_SELL) return JENIS_CROSS_SELL;
  return JENIS_AWAL;
}

/** Jenis yang menambah Total Pembayaran (semua jenis transaksi; bukan refund/alih jasa). */
const JENIS_PEMBAYARAN = new Set<string>([JENIS_AWAL, JENIS_KOMISI, JENIS_PERPANJANGAN, JENIS_CROSS_SELL, JENIS_TERMIN]);

/** ringkasan — pure: hanya baris `terverifikasi`; alih jasa netral. Diuji tanpa DB. */
export function ringkasan(rows: readonly Pick<PaymentHistoryRow, 'jenis' | 'status' | 'nominal'>[]): PaymentHistoryRingkasan {
  let bayar = 0n;
  let refund = 0n;
  for (const r of rows) {
    if (r.status !== 'terverifikasi') continue;
    if (JENIS_PEMBAYARAN.has(r.jenis)) bayar += money.parse(r.nominal);
    else if (r.jenis === JENIS_REFUND) refund += money.parse(r.nominal);
  }
  return {
    totalPembayaran: money.decimal(bayar),
    totalRefund: money.decimal(refund),
    totalBersih: money.decimal(bayar - refund),
  };
}

function statusPenyesuaian(s: string): StatusVerifikasi {
  if (s === STATUS_PAD_TERVERIFIKASI) return 'terverifikasi';
  if (s === STATUS_PAD_DITOLAK) return 'ditolak';
  return 'menunggu';
}

/**
 * paymentHistory — riwayat pembayaran satu klien. `sql` = koneksi privileged
 * (lihat header "Akses"); gerbang `canReadPaymentHistory` ditegakkan di sini.
 */
export async function paymentHistory(sql: Queryable, actor: Actor, clientId: string): Promise<PaymentHistory> {
  const owners = await loadOwners(sql, clientId);
  if (!canReadPaymentHistory(actor, owners)) throw new ForbiddenError();

  const trxs = await sql<{
    id: string; scheme: string; total: string; payment_status: string; created_at: Date;
    created_by: string; rnw_jenis: string | null;
  }[]>`
    select t.id, t.payment_intent_scheme as scheme, t.total_agreed_value::text as total,
           t.payment_status, t.created_at, t.created_by,
           (select r.jenis from renewal_requests r where r.transaction_id = t.id
             order by r.created_at desc limit 1) as rnw_jenis
      from transactions t
     where t.client_id = ${clientId}
     order by t.created_at, t.id`;
  const trxIds = trxs.map((t) => t.id);

  const vers = trxIds.length === 0 ? [] : await sql<{
    id: string; transaction_id: string; installment_id: string | null; amount: string;
    received_date: Date; proof_of_payment: string | null; verified_by: string;
  }[]>`
    select id::text as id, transaction_id, installment_id, amount::text as amount, received_date,
           proof_of_payment, verified_by
      from payment_verifications
     where transaction_id = any(${trxIds})
     order by received_date, id`;

  const insts = trxIds.length === 0 ? [] : await sql<{
    id: string; transaction_id: string; installment_no: number; amount: string;
    due_date: Date | null; status: string;
  }[]>`
    select id, transaction_id, installment_no, amount::text as amount, due_date, status
      from installments
     where transaction_id = any(${trxIds})
     order by installment_no`;

  const pads = await sql<{
    id: string; jenis: string; tanggal: Date; nominal: string; sales_pic_id: string | null;
    catatan: string; bukti: string | null; status: string; alasan_tolak: string | null;
    diputus_oleh: string | null; created_by: string;
  }[]>`
    select id, jenis, tanggal, nominal::text as nominal, sales_pic_id, catatan, bukti, status,
           alasan_tolak, diputus_oleh, created_by
      from client_payment_adjustments
     where client_id = ${clientId}`;

  const rows: PaymentHistoryRow[] = [];
  const blank = {
    penyesuaianId: null, catatan: null, bukti: null, alasanTolak: null, diinputOleh: null, diputusOleh: null,
  } as const;

  for (const t of trxs) {
    const dasar = jenisDasar(t.rnw_jenis);
    let urutan = 0;
    const jenisKe = (): JenisPembayaran => (urutan++ === 0 ? dasar : JENIS_TERMIN);
    const tVers = vers.filter((v) => v.transaction_id === t.id);
    const tInsts = insts.filter((i) => i.transaction_id === t.id);
    const base = { salesPicId: t.created_by, salesPicNama: null, transactionId: t.id, skema: t.scheme };

    for (const v of tVers) {
      rows.push({
        ...blank, ...base, key: `PV-${v.id}`, tanggal: tz.dateString(v.received_date), jenis: jenisKe(),
        nominal: money.decimal(money.parse(v.amount)), status: 'terverifikasi', installmentId: v.installment_id,
        bukti: v.proof_of_payment, diputusOleh: v.verified_by,
      });
    }

    if (t.payment_status === PAYMENT_LUNAS) continue;
    const tanggalTrx = tz.dateString(t.created_at);
    if (tInsts.length > 0) {
      for (const i of tInsts) {
        if (i.status === INST_TERVERIFIKASI) continue;
        let sudah = 0n;
        for (const v of tVers) if (v.installment_id === i.id) sudah += money.parse(v.amount);
        const sisa = money.parse(i.amount) - sudah;
        if (sisa <= 0n) continue;
        rows.push({
          ...blank, ...base, key: `${t.id}-SISA-${i.id}`,
          tanggal: i.due_date ? tz.dateString(i.due_date) : tanggalTrx, jenis: jenisKe(),
          nominal: money.decimal(sisa), status: 'menunggu', installmentId: i.id,
        });
      }
    } else {
      let sudah = 0n;
      for (const v of tVers) sudah += money.parse(v.amount);
      const sisa = money.parse(t.total) - sudah;
      if (sisa > 0n) {
        rows.push({
          ...blank, ...base, key: `${t.id}-SISA`, tanggal: tanggalTrx, jenis: jenisKe(),
          nominal: money.decimal(sisa), status: 'menunggu', installmentId: null,
        });
      }
    }
  }

  for (const p of pads) {
    rows.push({
      key: p.id, tanggal: tz.dateString(p.tanggal), jenis: p.jenis === JENIS_REFUND ? JENIS_REFUND : JENIS_ALIH_JASA,
      salesPicId: p.sales_pic_id, salesPicNama: null, nominal: money.decimal(money.parse(p.nominal)),
      status: statusPenyesuaian(p.status), transactionId: null, installmentId: null, skema: null,
      penyesuaianId: p.id, catatan: p.catatan, bukti: p.bukti, alasanTolak: p.alasan_tolak,
      diinputOleh: p.created_by, diputusOleh: p.diputus_oleh,
    });
  }

  // Nama Sales PIC — satu lookup untuk semua baris.
  const picIds = [...new Set(rows.map((r) => r.salesPicId).filter((x): x is string => x !== null))];
  if (picIds.length > 0) {
    const names = await sql<{ employee_id: string; nama: string }[]>`
      select employee_id, nama from employees where employee_id = any(${picIds})`;
    const byId = new Map(names.map((n) => [n.employee_id, n.nama]));
    for (const r of rows) r.salesPicNama = r.salesPicId ? byId.get(r.salesPicId) ?? null : null;
  }

  rows.sort((a, b) => (a.tanggal === b.tanggal ? b.key.localeCompare(a.key) : b.tanggal.localeCompare(a.tanggal)));
  return { clientId, ringkasan: ringkasan(rows), rows };
}

// ---------------------------------------------------------------------------
// Penyesuaian (refund / alih jasa)
// ---------------------------------------------------------------------------

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface PenyesuaianInput {
  jenis: string;
  tanggal: string;
  nominal: string;
  catatan: string;
  bukti?: string | null;
}

export interface Penyesuaian {
  id: string;
  clientId: string;
  jenis: string;
  status: string;
}

/** createPenyesuaian — Finance/Director mencatat refund / alih jasa, lahir `[Menunggu Verifikasi]`. */
export async function createPenyesuaian(
  sql: Sql, actor: Actor, clientId: string, input: PenyesuaianInput, now: Date = new Date(),
): Promise<Penyesuaian> {
  if (!canWritePenyesuaian(actor)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);
  const jenis = (input.jenis ?? '').trim();
  const tanggal = (input.tanggal ?? '').trim();
  const catatan = (input.catatan ?? '').trim();
  const nominalRaw = (input.nominal ?? '').toString().trim();
  if ((jenis !== JENIS_REFUND && jenis !== JENIS_ALIH_JASA) || !RE_DATE.test(tanggal) || catatan === '' || nominalRaw === '') {
    throw new ValidationError();
  }
  let nominal: money.Money;
  try {
    nominal = money.parse(nominalRaw);
  } catch {
    throw new ValidationError(MSG_NOMINAL_TIDAK_VALID);
  }
  if (nominal <= 0n || !money.muatKolomUang(nominal)) throw new ValidationError(MSG_NOMINAL_TIDAK_VALID);
  const bukti = (input.bukti ?? '').trim() || null;

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const owners = await loadOwners(tx, clientId);
    const id = await ex.ident.identNext('PAD', now);
    await tx`
      insert into client_payment_adjustments
        (id, client_id, jenis, tanggal, nominal, sales_pic_id, catatan, bukti, status, created_by)
      values
        (${id}, ${clientId}, ${jenis}, ${tanggal}, ${money.decimal(nominal)}, ${owners.salesPicId},
         ${catatan.slice(0, 500)}, ${bukti}, ${STATUS_PAD_MENUNGGU}, ${actor.employeeId})`;
    await ex.audit.insertAudit({
      entityType: ENTITY, entityId: id, actorEmployeeId: actor.employeeId, action: 'create',
      beforeJson: null,
      afterJson: { client_id: clientId, jenis, tanggal, nominal: money.decimal(nominal), status: STATUS_PAD_MENUNGGU },
      createdBy: actor.employeeId,
    });
    return { id, clientId, jenis, status: STATUS_PAD_MENUNGGU };
  });
}

/** verifikasiPenyesuaian — Finance/Director lain memutus `terverifikasi` / `ditolak` (alasan wajib). */
export async function verifikasiPenyesuaian(
  sql: Sql, actor: Actor, id: string, keputusan: string, alasan = '', now: Date = new Date(),
): Promise<Penyesuaian> {
  let to: string;
  if (keputusan === KEPUTUSAN_VERIFIKASI) to = STATUS_PAD_TERVERIFIKASI;
  else if (keputusan === KEPUTUSAN_TOLAK) to = STATUS_PAD_DITOLAK;
  else throw new ValidationError();
  const alasanTrim = alasan.trim();
  if (to === STATUS_PAD_DITOLAK && alasanTrim === '') throw new ValidationError(MSG_ALASAN_TOLAK);
  if (!canWritePenyesuaian(actor)) throw new ForbiddenError(MSG_FORBIDDEN_TULIS);

  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const rows = await tx<{ client_id: string; jenis: string; status: string; created_by: string }[]>`
      select client_id, jenis, status, created_by from client_payment_adjustments where id = ${id} for update`;
    if (rows.length === 0) throw new NotFoundError(MSG_PENYESUAIAN_NOT_FOUND);
    const row = rows[0];
    if (!canVerifikasiPenyesuaian(actor, row.created_by)) throw new ForbiddenError(MSG_EMPAT_MATA);
    if (row.status !== STATUS_PAD_MENUNGGU) throw new ConflictError();
    // Kolom pemutus ditulis SEBELUM transisi: CHECK `ck_cpa_tolak` diperiksa
    // per statement, jadi alasan harus sudah ada saat sm_transition menulis
    // `[Ditolak]`.
    await tx`
      update client_payment_adjustments
         set diputus_oleh = ${actor.employeeId}, diputus_pada = ${now},
             alasan_tolak = ${to === STATUS_PAD_DITOLAK ? alasanTrim.slice(0, 500) : null}
       where id = ${id}`;
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE, entityType: ENTITY, table: TABLE, entityId: id, to, actor,
    });
    if (!res.ok) {
      throw res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
    }
    return { id, clientId: row.client_id, jenis: row.jenis, status: to };
  });
}
