/**
 * O57 / backlog B-00 — the `CTR-` Contract entity.
 *
 * A Contract in CDPS is **the agreement one client signed, and the set of
 * Services it covers** (owner decision 2026-08-07, DECISIONS O57 option (a)).
 * A client who buys Store Management + GMV Max + Nano KOL in one twelve-month
 * agreement gets ONE Strategi, not three — which is what makes M6A readable as
 * written: Rule 2 ("exactly one active Strategi per Contract"), D-1 ("Auto from
 * Contract") and §7 ("n PLAN rows where n = contract months").
 *
 * **What this module is deliberately not.** There is no PAYMENT money here.
 * The agreed value, the instalments and the payment gate are `transactions`
 * (M0 §5 / M5) and stay there; duplicating a rupiah figure onto the contract
 * would create a second answer to "how much did they agree to pay". A
 * Contract carries the *window* — duration and dates — because that is the
 * field M6B's period generator consumes and the field nothing else owned.
 *
 * `target_gmv_bulanan` (O76) is not an exception to this — it answers a
 * different question ("what GMV did the client commit to", a performance
 * floor) from "how much did they agree to pay" (`transactions`), and nothing
 * else owns THAT question either. It is read-only from this module's own
 * write paths (`ContractInput` omits it) precisely because it is not part of
 * the AM's manual grouping flow — only `sales.close()` may set it.
 *
 * **No state machine, on purpose.** No PRD gives a contract a lifecycle;
 * Strategi (#15) and Plan (#16) are the entities with status. Registering an
 * empty machine now would mean inventing state names, which house rule #2
 * forbids — a status that is not in `docs/STATE_MACHINES.md` does not exist.
 *
 * **Who may write.** The owning AM of the client, an Account lead / Head of
 * Account, or a Director. Membuat/mengubah JENDELA kontrak juga terbuka bagi
 * layered `sales_admin` (`canManageContractWindow`, DECISIONS 2026-11-24);
 * attach/detach Service tetap `canWriteContract`. Reads are wider than writes and follow the client's
 * own scope (RLS `contracts_select`): Sales closed the agreement and Finance
 * bills its instalments, so both need to see the window. The narrow gate is on
 * the Strategi that hangs off it, not on the agreement itself.
 */

import { ident, permission } from '@cdps/core';
import {
  executors,
  withTransaction,
  type Queryable,
  type Sql,
  type TransactionSql,
} from '@cdps/db';
import {
  ACCOUNT_DIVISION,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type Actor,
} from './account';

// Dieja di sini, BUKAN diimpor dari `./sales`. `sales.ts` adalah modul terbesar
// di paket ini dan `strategi.ts` mengimpor `contract` — menariknya lewat sini
// berarti memasukkan seluruh graf `sales` ke jalur Strategi. Pola yang sama
// dipakai `account.ACCOUNT_DIVISION`. Nilainya dijaga tes registry di
// `contract.test.ts` agar tidak menyimpang dari `sales.SALES_DIVISION`.
const SALES_DIVISION = 'Sales';

const ENTITY_CONTRACT = 'contract';

// --- BI messages (CLAUDE.md #5). M6A gives no error strings for an entity it
// assumed already existed, so these follow the house convention and the M6C /
// vendor precedent. ---

/** The contract id does not resolve. */
export const MSG_CONTRACT_NOT_FOUND = '[kontrak tidak ditemukan]';
/** Actor is neither the owning AM, an Account lead, nor a Director. */
export const MSG_CONTRACT_FORBIDDEN = '[anda tidak memiliki akses untuk mengelola kontrak ini]';
/** Mandatory fields missing — the house default. */
export const MSG_INCOMPLETE = '[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]';
/** The client id does not resolve. */
export const MSG_CLIENT_NOT_FOUND = '[klien tidak ditemukan]';
/** The service id does not resolve. */
export const MSG_SERVICE_NOT_FOUND = '[layanan tidak ditemukan]';
/** Service and contract belong to different clients. */
export const MSG_CLIENT_MISMATCH = '[layanan dan kontrak bukan milik klien yang sama]';
/**
 * The service already hangs under a different agreement. Moving it silently
 * would move the Strategi that covers it too, so it is a refusal, not a nudge.
 */
export const MSG_SERVICE_ALREADY_CONTRACTED =
  '[layanan ini sudah berada di kontrak lain, lepaskan dulu dari kontrak tersebut]';
/**
 * The window cannot change once a Strategi hangs off it: M6B derives every Plan
 * period boundary from it, and moving the boundary retroactively would make
 * realisation history compare different ranges (the same reason Rule 17 freezes
 * `tanggal_mulai_siklus`).
 */
export const MSG_WINDOW_LOCKED =
  '[jendela kontrak tidak dapat diubah setelah Strategi dibuat untuk kontrak ini]';
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------

export interface Contract {
  id: string;
  clientId: string;
  durasiBulan: number;
  tanggalMulai: string;
  tanggalAkhir: string;
  catatan: string | null;
  /**
   * Klasifikasi kontrak (R-01): `baru` | `perpanjangan` | `cross_sell`.
   * Dicatat sekali di titik pembuatan, bukan angka turunan. Sudah ada di DB
   * sejak `20260901040000_contracts_jenis.sql`; dibawa ke permukaan di sini
   * karena Client Record perlu membedakan kontrak pertama dari lanjutannya.
   */
  jenis: string;
  /** Rantai perpanjangan: `CTR-` sebelumnya pada klien yang sama, atau null. */
  contractSebelumnyaId: string | null;
  /**
   * Amandemen O57 (2026-12-11) — kontrak payung (akar) klien yang sama, atau
   * null bila kontrak ini sendiri payung. Strategi/Plan/Brand Deck selalu
   * menggantung di payung. Diisi trigger `trg_contracts_payung` saat lahir.
   */
  payungContractId: string | null;
  /**
   * O76 — floor GMV bulanan kontraktual, dikunci Sales saat closing
   * (`sales.close`, `ClosingInput.targetGmvBulanan`). `null` = deal ini tidak
   * punya komitmen GMV (sah). Read-only DI SINI dengan sengaja: modul ini tidak
   * mengekspos jalur tulis untuk kolom ini — `ContractInput` (dipakai
   * `createContract`/`updateContract`, jalur manual AM mengelompokkan Service
   * yang sudah ada) sengaja tidak menyertakannya, karena keputusan pemilik
   * membatasi field ini pada momen closing, bukan pengelompokan manual
   * belakangan. Dibaca `strategi.saveTargets` untuk validasi jumlah floor.
   */
  targetGmvBulanan: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

/** The window an AM declares. `catatan` is free text, never a status. */
export interface ContractInput {
  durasiBulan: number;
  tanggalMulai: string;
  tanggalAkhir: string;
  catatan?: string | null;
}

interface ContractRow {
  id: string;
  client_id: string;
  durasi_bulan: number;
  tanggal_mulai: string | Date;
  tanggal_akhir: string | Date;
  catatan: string | null;
  jenis: string;
  contract_sebelumnya_id: string | null;
  payung_contract_id: string | null;
  target_gmv_bulanan: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  created_by: string;
}

const iso = (v: string | Date): string =>
  v instanceof Date ? v.toISOString() : String(v);
const isoDate = (v: string | Date): string =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

function rowToContract(r: ContractRow): Contract {
  return {
    id: r.id,
    clientId: r.client_id,
    durasiBulan: Number(r.durasi_bulan),
    tanggalMulai: isoDate(r.tanggal_mulai),
    tanggalAkhir: isoDate(r.tanggal_akhir),
    catatan: r.catatan,
    jenis: r.jenis,
    contractSebelumnyaId: r.contract_sebelumnya_id,
    payungContractId: r.payung_contract_id ?? null,
    targetGmvBulanan: r.target_gmv_bulanan,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    createdBy: r.created_by,
  };
}

// ---------------------------------------------------------------------------
// Permission
// ---------------------------------------------------------------------------

/** canWriteContract: the owning AM, an Account lead/Head, or a Director. */
export function canWriteContract(actor: Actor, ownerAm: string | null): boolean {
  if (permission.isLead(actor, ACCOUNT_DIVISION)) return true;
  return ownerAm !== null && ownerAm === actor.employeeId;
}

/**
 * canManageContractWindow — siapa boleh MEMBUAT kontrak baru dan MENGUBAH
 * jendelanya (`createContract` / `updateContract`): semua yang lolos
 * `canWriteContract`, PLUS layered `sales_admin` untuk klien mana pun
 * (feedback Sales Admin 2026-11-18, DECISIONS 2026-11-24).
 *
 * Sengaja fungsi TERPISAH, bukan pelebaran `canWriteContract`: yang terakhir
 * juga menjaga `attachService`/`detachService`, yang menggeser cakupan Service
 * di bawah Strategi — pekerjaan AM, bukan administrasi SPK. Kunci jendela
 * setelah Strategi lahir (`MSG_WINDOW_LOCKED`) tetap berlaku untuk sales_admin.
 */
export function canManageContractWindow(actor: Actor, ownerAm: string | null): boolean {
  return canWriteContract(actor, ownerAm) || permission.isSalesAdmin(actor);
}

/** Kolom kepemilikan klien yang menentukan siapa boleh MEMBACA kontraknya. */
export interface ClientOwnership {
  assignedAmId: string | null;
  salesPicId: string | null;
  commissionPaymentPicId: string | null;
  createdBy: string | null;
}

/**
 * canReadContract: cermin policy `contracts_select`
 * (`20260807120000_o57_contract_entity.sql:220`), bukan pelebaran atasnya.
 *
 * KENAPA INI BERUBAH. Policy DB-nya sejak awal memakai
 * `private.jwt_owns_client(client_id)` — bukan padanan sempit ala
 * `jwt_is_am_of_service` — dan komentarnya menyatakan maksudnya verbatim:
 * *"kontrak adalah dokumen kesepakatan: Sales yang menutupnya dan Finance yang
 * menagih terminnya memang perlu melihat durasi & jendelanya"*. Gate TS di
 * sini hanya menyalin sisi AM-nya, jadi kedua lapis MENYIMPANG — hal yang
 * `packages/core/src/permission.ts` §14-17 justru melarang ("re-implemented
 * identically in RLS … the two sides must never diverge").
 *
 * Akibat nyatanya: route `GET /clients/{id}/contracts` berjalan lewat `db()`
 * (service-role), jadi gate TS adalah SATU-SATUNYA dinding — dan seorang Sales
 * yang menutup deal itu sendiri ditolak `[anda tidak memiliki akses untuk
 * mengelola kontrak ini]` saat membuka jendela kontraknya sendiri. Sejak A-4
 * (ketokan K-2) `sales.close()` justru yang MENCETAK baris `contracts` itu,
 * jadi penulisnya tidak bisa membacanya kembali.
 *
 * `jwt_owns_client` mencakup: AM yang ditugaskan, Sales PIC, PIC Komisi/
 * Pembayaran, dan pembuat barisnya. Lengan Sales **lead** ditambahkan sejajar
 * S-01 (`20260901010000_rls_sales_lead_scope.sql`), yang sudah memberi Head
 * Sales scope se-divisi atas `clients`/`transactions`/`installments` — kontrak
 * adalah dokumen yang sama, dan Head Sales yang bisa melihat klien tapi tidak
 * durasinya adalah setengah jawaban.
 *
 * TIDAK melebar ke divisi eksekusi: Creative/Ads/KOL tetap tidak punya lengan,
 * dan Strategi di atas kontrak tetap dijaga `strategi_select` sendiri.
 */
export function canReadContract(
  actor: Actor,
  ownerAm: string | null,
  owners?: ClientOwnership,
): boolean {
  if (canWriteContract(actor, ownerAm) || permission.canReadAll(actor)) return true;
  if (permission.isLead(actor, SALES_DIVISION)) return true;
  // Cermin arm `jwt_is_sales_admin()` di `contracts_select` (migrasi
  // 20261230010000): Sales Admin membaca kontrak seluruh klien.
  if (permission.isSalesAdmin(actor)) return true;
  if (owners === undefined) return false;
  return [
    owners.assignedAmId,
    owners.salesPicId,
    owners.commissionPaymentPicId,
    owners.createdBy,
  ].some((id) => id !== null && id === actor.employeeId);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * normalizeInput mirrors the CHECKs on `contracts` — the DB is the wall, this is
 * the Bahasa Indonesia message. D2's 3/6/12 months is a MENU in the PRD, not a
 * validation rule, so it is not enforced here either; what is enforced is that
 * the duration is sane and the window is consistent with it.
 */
function normalizeInput(input: ContractInput): Required<ContractInput> {
  const mulai = (input.tanggalMulai ?? '').trim();
  const akhir = (input.tanggalAkhir ?? '').trim();
  if (!RE_DATE.test(mulai) || !RE_DATE.test(akhir) || akhir <= mulai) {
    throw new ValidationError(MSG_INCOMPLETE);
  }
  const durasi = Number(input.durasiBulan);
  if (!Number.isInteger(durasi) || durasi < 1 || durasi > 36) {
    throw new ValidationError(MSG_INCOMPLETE);
  }
  const catatan = (input.catatan ?? '')?.toString().trim() ?? '';
  return {
    durasiBulan: durasi,
    tanggalMulai: mulai,
    tanggalAkhir: akhir,
    catatan: catatan === '' ? null : catatan,
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function ownerAmOfClient(sql: Queryable, clientId: string): Promise<string | null> {
  const rows = await sql<{ assigned_am_id: string | null }[]>`
    select assigned_am_id from clients where id = ${clientId}`;
  if (rows.length === 0) throw new NotFoundError(MSG_CLIENT_NOT_FOUND);
  return rows[0].assigned_am_id;
}

/**
 * Tuple kepemilikan klien — cermin `private.jwt_owns_client`
 * (`20260723064438_rls_baseline.sql:104-114`), satu kueri, empat kolom yang
 * SAMA. Dipisah dari `ownerAmOfClient` supaya jalur TULIS (yang memang hanya
 * peduli AM) tidak ikut melebar.
 */
async function clientOwnership(sql: Queryable, clientId: string): Promise<ClientOwnership> {
  const rows = await sql<{
    assigned_am_id: string | null;
    sales_pic_id: string | null;
    commission_payment_pic_id: string | null;
    created_by: string | null;
  }[]>`
    select assigned_am_id, sales_pic_id, commission_payment_pic_id, created_by
      from clients where id = ${clientId}`;
  if (rows.length === 0) throw new NotFoundError(MSG_CLIENT_NOT_FOUND);
  return {
    assignedAmId: rows[0].assigned_am_id,
    salesPicId: rows[0].sales_pic_id,
    commissionPaymentPicId: rows[0].commission_payment_pic_id,
    createdBy: rows[0].created_by,
  };
}

/** ownerAmOfContract resolves the AM who owns the client behind a Contract. */
export async function ownerAmOfContract(
  sql: Queryable,
  contractId: string,
): Promise<string | null> {
  const rows = await sql<{ assigned_am_id: string | null }[]>`
    select c.assigned_am_id from contracts ct join clients c on c.id = ct.client_id
     where ct.id = ${contractId}`;
  if (rows.length === 0) throw new NotFoundError(MSG_CONTRACT_NOT_FOUND);
  return rows[0].assigned_am_id;
}

/**
 * targetGmvBulananOfContract (O76) — the locked monthly GMV floor, read
 * directly rather than through `getContract` so `strategi.saveTargets` (which
 * already resolved the caller's write access to the Strategi via
 * `ownerAmOfContract`) does not pay a second, redundant permission check just
 * to read one column.
 */
export async function targetGmvBulananOfContract(
  sql: Queryable,
  contractId: string,
): Promise<string | null> {
  const rows = await sql<{ target_gmv_bulanan: string | null }[]>`
    select target_gmv_bulanan from contracts where id = ${contractId}`;
  if (rows.length === 0) throw new NotFoundError(MSG_CONTRACT_NOT_FOUND);
  // Amandemen O57 (2026-12-11): klien dengan >1 kontrak AKTIF di bawah satu
  // payung punya satu Strategi, jadi floor-nya adalah JUMLAH komitmen GMV
  // kontrak-kontrak aktif itu. Kontrak tanpa komitmen (NULL) tidak menambah
  // apa pun; semua NULL ⇒ null (tidak ada floor kontraktual, sah). Kalau tidak
  // ada satu pun yang aktif lagi, angka kontrak payung itu sendiri yang dipakai.
  const sum = await sql<{ total: string | null; n_aktif: number }[]>`
    select sum(ct.target_gmv_bulanan)::text as total, count(*)::int as n_aktif
      from contracts ct
     where payung_contract_of(ct.id) = payung_contract_of(${contractId})
       and ct.tanggal_akhir >= (now() at time zone 'Asia/Jakarta')::date`;
  if (Number(sum[0]?.n_aktif ?? 0) === 0) return rows[0].target_gmv_bulanan;
  return sum[0].total;
}

/**
 * payungOf (amandemen O57) — kontrak payung (akar) sebuah kontrak. Satu
 * definisi dengan fungsi SQL `payung_contract_of`, dipanggil lewat SQL supaya
 * TS dan RLS tidak pernah menyimpang.
 */
export async function payungOf(sql: Queryable, contractId: string): Promise<string> {
  const rows = await sql<{ p: string | null }[]>`select payung_contract_of(${contractId}) as p`;
  if (rows.length === 0 || rows[0].p === null) throw new NotFoundError(MSG_CONTRACT_NOT_FOUND);
  return rows[0].p;
}

/**
 * kontrakJangkarAktif (amandemen O57) — kontrak payung aktif klien, atau null.
 * Cermin `public.kontrak_jangkar_aktif`.
 */
export async function kontrakJangkarAktif(sql: Queryable, clientId: string): Promise<string | null> {
  const rows = await sql<{ id: string | null }[]>`select kontrak_jangkar_aktif(${clientId}) as id`;
  return rows[0]?.id ?? null;
}

async function loadContractRow(sql: Queryable, id: string, forUpdate = false): Promise<Contract> {
  const rows = forUpdate
    ? await sql<ContractRow[]>`select * from contracts where id = ${id} for update`
    : await sql<ContractRow[]>`select * from contracts where id = ${id}`;
  if (rows.length === 0) throw new NotFoundError(MSG_CONTRACT_NOT_FOUND);
  return rowToContract(rows[0]);
}

/** getContract loads one agreement. */
export async function getContract(sql: Queryable, actor: Actor, id: string): Promise<Contract> {
  const row = await loadContractRow(sql, id);
  const ownerAm = await ownerAmOfClient(sql, row.clientId);
  if (!canReadContract(actor, ownerAm)) {
    throw new ForbiddenError(MSG_CONTRACT_FORBIDDEN);
  }
  return row;
}

/** listContractsForClient returns every agreement of one client, newest first. */
export async function listContractsForClient(
  sql: Queryable,
  actor: Actor,
  clientId: string,
): Promise<Contract[]> {
  const owners = await clientOwnership(sql, clientId);
  if (!canReadContract(actor, owners.assignedAmId, owners)) {
    throw new ForbiddenError(MSG_CONTRACT_FORBIDDEN);
  }
  const rows = await sql<ContractRow[]>`
    select * from contracts where client_id = ${clientId}
     order by tanggal_mulai desc, id desc`;
  return rows.map(rowToContract);
}

/** listServicesOfContract returns the Service ids the agreement covers. */
export async function listServicesOfContract(
  sql: Queryable,
  contractId: string,
): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`
    select id from services where contract_id = ${contractId} order by id`;
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** createContract opens an agreement for a client. */
export async function createContract(
  sql: Sql,
  actor: Actor,
  clientId: string,
  input: ContractInput,
): Promise<Contract> {
  const head = normalizeInput(input);
  const now = new Date();
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const ownerAm = await ownerAmOfClient(tx, clientId);
    if (!canManageContractWindow(actor, ownerAm)) {
      throw new ForbiddenError(MSG_CONTRACT_FORBIDDEN);
    }
    const id = await ident.nextId(ex.ident, 'CTR', now);
    await tx`
      insert into contracts
        (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, catatan, created_by)
      values
        (${id}, ${clientId}, ${head.durasiBulan}, ${head.tanggalMulai},
         ${head.tanggalAkhir}, ${head.catatan}, ${actor.employeeId})`;
    await ex.audit.insertAudit({
      entityType: ENTITY_CONTRACT,
      entityId: id,
      actorEmployeeId: actor.employeeId,
      action: 'create',
      beforeJson: null,
      afterJson: {
        client_id: clientId,
        durasi_bulan: head.durasiBulan,
        tanggal_mulai: head.tanggalMulai,
        tanggal_akhir: head.tanggalAkhir,
      },
      createdBy: actor.employeeId,
    });
    return loadContractRow(tx, id);
  });
}

/**
 * updateContract edits the window while nothing depends on it yet.
 *
 * Once a Strategi hangs off the agreement the window is frozen: M6B derives
 * every period boundary from `durasi_bulan` + `tanggal_mulai`, so moving them
 * afterwards silently re-cuts periods that already have realisation rows
 * attached. `catatan` stays editable — it is free text nothing computes from.
 */
export async function updateContract(
  sql: Sql,
  actor: Actor,
  id: string,
  input: ContractInput,
): Promise<Contract> {
  const head = normalizeInput(input);
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const before = await loadContractRow(tx, id, true);
    const ownerAm = await ownerAmOfClient(tx, before.clientId);
    if (!canManageContractWindow(actor, ownerAm)) {
      throw new ForbiddenError(MSG_CONTRACT_FORBIDDEN);
    }
    const windowChanged =
      head.durasiBulan !== before.durasiBulan ||
      head.tanggalMulai !== before.tanggalMulai ||
      head.tanggalAkhir !== before.tanggalAkhir;
    if (windowChanged && (await hasStrategi(tx, id))) {
      throw new ConflictError(MSG_WINDOW_LOCKED);
    }
    await tx`
      update contracts
         set durasi_bulan = ${head.durasiBulan},
             tanggal_mulai = ${head.tanggalMulai},
             tanggal_akhir = ${head.tanggalAkhir},
             catatan = ${head.catatan}
       where id = ${id}`;
    await ex.audit.insertAudit({
      entityType: ENTITY_CONTRACT,
      entityId: id,
      actorEmployeeId: actor.employeeId,
      action: 'update',
      beforeJson: {
        durasi_bulan: before.durasiBulan,
        tanggal_mulai: before.tanggalMulai,
        tanggal_akhir: before.tanggalAkhir,
        catatan: before.catatan,
      },
      afterJson: {
        durasi_bulan: head.durasiBulan,
        tanggal_mulai: head.tanggalMulai,
        tanggal_akhir: head.tanggalAkhir,
        catatan: head.catatan,
      },
      createdBy: actor.employeeId,
    });
    return loadContractRow(tx, id);
  });
}

/**
 * hasStrategi reports whether any Strategi version covers the agreement —
 * since amandemen O57 that is a Strategi on its PAYUNG (a child contract never
 * carries its own).
 */
export async function hasStrategi(sql: Queryable, contractId: string): Promise<boolean> {
  const rows = await sql<{ n: number }[]>`
    select count(*)::int as n from strategi where contract_id = payung_contract_of(${contractId})`;
  return Number(rows[0]?.n ?? 0) > 0;
}

/**
 * attachService puts a Service under an agreement — the operation that makes a
 * Contract more than a renamed Service.
 *
 * Detaching is `detachService`, and neither is a silent move: a Service already
 * under another agreement is refused rather than transferred, because the
 * Strategi covering the old agreement was written for a set of Services that
 * would change underneath it.
 */
export async function attachService(
  sql: Sql,
  actor: Actor,
  serviceId: string,
  contractId: string,
): Promise<Contract> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const contract = await loadContractRow(tx, contractId, true);
    const ownerAm = await ownerAmOfClient(tx, contract.clientId);
    if (!canWriteContract(actor, ownerAm)) {
      throw new ForbiddenError(MSG_CONTRACT_FORBIDDEN);
    }
    const svc = await sql<{ client_id: string; contract_id: string | null }[]>`
      select client_id, contract_id from services where id = ${serviceId} for update`;
    if (svc.length === 0) throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
    if (svc[0].client_id !== contract.clientId) {
      throw new ValidationError(MSG_CLIENT_MISMATCH);
    }
    if (svc[0].contract_id !== null && svc[0].contract_id !== contractId) {
      throw new ConflictError(MSG_SERVICE_ALREADY_CONTRACTED);
    }
    await tx`update services set contract_id = ${contractId} where id = ${serviceId}`;
    await ex.audit.insertAudit({
      entityType: ENTITY_CONTRACT,
      entityId: contractId,
      actorEmployeeId: actor.employeeId,
      action: 'attach_service',
      beforeJson: { service_id: serviceId, contract_id: svc[0].contract_id },
      afterJson: { service_id: serviceId, contract_id: contractId },
      createdBy: actor.employeeId,
    });
    return loadContractRow(tx, contractId);
  });
}

/**
 * detachService removes a Service from its agreement.
 *
 * Refused while a Strategi exists for that agreement: the Strategi was approved
 * over a specific set of Services, and shrinking the set afterwards would leave
 * Section E/F commitments pointing at work no longer in scope.
 */
export async function detachService(sql: Sql, actor: Actor, serviceId: string): Promise<void> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const svc = await tx<{ client_id: string; contract_id: string | null }[]>`
      select client_id, contract_id from services where id = ${serviceId} for update`;
    if (svc.length === 0) throw new NotFoundError(MSG_SERVICE_NOT_FOUND);
    const contractId = svc[0].contract_id;
    if (contractId === null) return;
    const ownerAm = await ownerAmOfClient(tx, svc[0].client_id);
    if (!canWriteContract(actor, ownerAm)) {
      throw new ForbiddenError(MSG_CONTRACT_FORBIDDEN);
    }
    if (await hasStrategi(tx, contractId)) {
      throw new ConflictError(MSG_WINDOW_LOCKED);
    }
    await tx`update services set contract_id = null where id = ${serviceId}`;
    await ex.audit.insertAudit({
      entityType: ENTITY_CONTRACT,
      entityId: contractId,
      actorEmployeeId: actor.employeeId,
      action: 'detach_service',
      beforeJson: { service_id: serviceId, contract_id: contractId },
      afterJson: { service_id: serviceId, contract_id: null },
      createdBy: actor.employeeId,
    });
  });
}

/**
 * ensureContractForService resolves the agreement whose Strategi covers a
 * Service — since amandemen O57 (2026-12-11) that is always the client's
 * PAYUNG contract, never a child deal contract.
 *
 * - Service already under a contract: the payung of that contract. The window
 *   the AM sends must match either the Service's own deal contract (what the
 *   hub shows) or the payung — anything else is MSG_WINDOW_MISMATCH.
 * - Service without a contract, client already has an active payung: the
 *   Service is attached to that payung (audit `attach_service`) — no new 1:1
 *   `CTR-` is minted, so the client keeps ONE Strategi.
 * - Otherwise: a 1:1 contract is minted from the typed window, as before.
 */
export async function ensureContractForService(
  tx: TransactionSql,
  actor: Actor,
  serviceId: string,
  clientId: string,
  existingContractId: string | null,
  input: ContractInput,
): Promise<string> {
  const sql = tx;
  const ex = executors(sql);
  if (existingContractId !== null) {
    const current = await loadContractRow(sql, existingContractId);
    const payungId = current.payungContractId ?? current.id;
    const payung = payungId === current.id ? current : await loadContractRow(sql, payungId);
    const head = normalizeInput(input);
    const cocok = (c: Contract) =>
      head.durasiBulan === c.durasiBulan &&
      head.tanggalMulai === c.tanggalMulai &&
      head.tanggalAkhir === c.tanggalAkhir;
    if (!cocok(current) && !cocok(payung)) {
      throw new ConflictError(MSG_WINDOW_MISMATCH);
    }
    return payungId;
  }
  const jangkar = await kontrakJangkarAktif(sql, clientId);
  if (jangkar !== null) {
    await sql`update services set contract_id = ${jangkar} where id = ${serviceId}`;
    await ex.audit.insertAudit({
      entityType: ENTITY_CONTRACT,
      entityId: jangkar,
      actorEmployeeId: actor.employeeId,
      action: 'attach_service',
      beforeJson: { service_id: serviceId, contract_id: null },
      afterJson: { service_id: serviceId, contract_id: jangkar, alasan: 'kontrak payung klien (amandemen O57)' },
      createdBy: actor.employeeId,
    });
    return jangkar;
  }
  const head = normalizeInput(input);
  const id = await ident.nextId(ex.ident, 'CTR', new Date());
  await sql`
    insert into contracts
      (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, catatan, created_by)
    values
      (${id}, ${clientId}, ${head.durasiBulan}, ${head.tanggalMulai},
       ${head.tanggalAkhir}, ${head.catatan}, ${actor.employeeId})`;
  await sql`update services set contract_id = ${id} where id = ${serviceId}`;
  await ex.audit.insertAudit({
    entityType: ENTITY_CONTRACT,
    entityId: id,
    actorEmployeeId: actor.employeeId,
    action: 'create',
    beforeJson: null,
    afterJson: {
      client_id: clientId,
      service_id: serviceId,
      durasi_bulan: head.durasiBulan,
      tanggal_mulai: head.tanggalMulai,
      tanggal_akhir: head.tanggalAkhir,
    },
    createdBy: actor.employeeId,
  });
  return id;
}

/**
 * The window sent with a Strategi does not match the agreement already covering
 * the Service. Silently preferring one of the two is exactly the ambiguity O57
 * exists to remove, so it is a refusal that names the authority.
 */
export const MSG_WINDOW_MISMATCH =
  '[jendela kontrak berbeda dengan kontrak yang menaungi layanan ini]';
