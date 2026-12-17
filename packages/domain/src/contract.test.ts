/**
 * O57 / backlog B-00 — the `CTR-` Contract entity.
 *
 * The assertions are organised around what the owner decision actually bought,
 * because the refactor is easy to land in a shape that compiles and still means
 * the old thing:
 *
 *   1. a Contract can cover MORE THAN ONE Service — otherwise it is `services`
 *      with a new name and O57 changed nothing;
 *   2. Rule 2 counts per AGREEMENT — two Services in one contract share the one
 *      `Aktif` slot, they do not get one each. This is the single assertion that
 *      distinguishes "done" from "renamed the column";
 *   3. the contract window has exactly ONE storage location — editing it through
 *      the Strategi header writes `contracts`, and M6B cannot find two answers
 *      to "how many months";
 *   4. `sumber_floor` records the APPROVAL PATH (item (b)), the AM cannot write
 *      it, and once a Head has approved, the floor is frozen BY THE DATABASE —
 *      not by a TS branch a service-role call would walk straight past.
 *
 * Skipped without DATABASE_URL. "82 skip" is not "82 pass" (HANDOFF_M6ABC_SESI5
 * §9) — these are meaningless unless they actually reach Postgres.
 */
// Rule 7 / item (b) — the floor approval path is asserted in `strategi.test.ts`,
// where the fixture that can actually reach `Aktif` already lives.
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { deleteRisetAwalFixtures, seedRisetAwalSelesai } from './__fixtures__/riset-awal';
import { ident, permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from './account';
import {
  MSG_CLIENT_MISMATCH,
  MSG_CONTRACT_FORBIDDEN,
  MSG_CONTRACT_NOT_FOUND,
  MSG_INCOMPLETE,
  MSG_SERVICE_ALREADY_CONTRACTED,
  MSG_WINDOW_LOCKED,
  MSG_WINDOW_MISMATCH,
  attachService,
  canManageContractWindow,
  canReadContract,
  canWriteContract,
  type ClientOwnership,
  createContract,
  detachService,
  getContract,
  listContractsForClient,
  listServicesOfContract,
  targetGmvBulananOfContract,
  updateContract,
} from './contract';
import {
  MSG_STRATEGI_EXISTS,
  createStrategi,
  listStrategiForService,
  updateHeader,
} from './strategi';
import { SALES_DIVISION } from './sales';

const am = (id = 'ZZ-AM') => ({
  employeeId: id,
  role: permission.makeRole({ division: 'Account', level: 'staff' }),
});
const otherAm = () => am('ZZ-AM2');
const spv = () => ({
  employeeId: 'ZZ-SPV',
  role: permission.makeRole({ division: 'Account', level: 'spv' }),
});
const director = () => ({
  employeeId: 'ZZ-DIR',
  role: permission.makeRole({ division: 'Account', level: 'staff', director: true }),
});
const od = () => ({
  employeeId: 'ZZ-OD',
  role: permission.makeRole({ division: 'Account', level: 'staff', od: true }),
});

describe('permission predicates', () => {
  it('lets the owning AM, the Account lead and a Director write', () => {
    expect(canWriteContract(am(), 'ZZ-AM')).toBe(true);
    expect(canWriteContract(otherAm(), 'ZZ-AM')).toBe(false);
    // Wider than `canWriteStrategi` on purpose: an agreement is a shared client
    // document, and the Account lead owns the client's commercial relationship.
    expect(canWriteContract(spv(), 'ZZ-AM')).toBe(true);
    expect(canWriteContract(director(), 'ZZ-AM')).toBe(true);
    expect(canWriteContract(am(), null)).toBe(false);
  });

  it('adds the read-everywhere roles on the read side only', () => {
    expect(canReadContract(od(), 'ZZ-AM')).toBe(true);
    expect(canWriteContract(od(), 'ZZ-AM')).toBe(false);
    expect(canReadContract(otherAm(), 'ZZ-AM')).toBe(false);
  });

  /**
   * FS-5. `canReadContract` adalah CERMIN policy `contracts_select`, bukan
   * pelebaran atasnya — policy itu sejak 20260807120000 memakai
   * `private.jwt_owns_client`, yang mencakup Sales PIC / PIC Komisi / pembuat
   * baris, dan komentarnya menyebut Sales secara eksplisit. Gate TS-nya yang
   * dulu hanya menyalin sisi AM, jadi kedua lapis menyimpang.
   *
   * Ini bukan soal kerapian: `GET /clients/{id}/contracts` berjalan lewat
   * `db()` (service-role), jadi gate TS ini SATU-SATUNYA dinding.
   */
  const salesStaff = (id = 'ZZ-SALES') => ({
    employeeId: id,
    role: permission.makeRole({ division: 'Sales', level: 'staff' }),
  });
  const salesHead = () => ({
    employeeId: 'ZZ-SALESHEAD',
    role: permission.makeRole({ division: 'Sales', level: 'spv' }),
  });
  const owners = (o: Partial<ClientOwnership> = {}): ClientOwnership => ({
    assignedAmId: 'ZZ-AM',
    salesPicId: null,
    commissionPaymentPicId: null,
    createdBy: null,
    ...o,
  });

  it('FS-5: Sales PIC klien boleh MEMBACA kontraknya — ia yang menutup deal-nya', () => {
    expect(canReadContract(salesStaff(), 'ZZ-AM', owners({ salesPicId: 'ZZ-SALES' }))).toBe(true);
    // Sejak A-4 (K-2) `sales.close()` yang MENCETAK baris kontrak itu.
    expect(canReadContract(salesStaff(), 'ZZ-AM', owners({ createdBy: 'ZZ-SALES' }))).toBe(true);
    expect(canReadContract(salesStaff(), 'ZZ-AM', owners({ commissionPaymentPicId: 'ZZ-SALES' }))).toBe(true);
  });

  it('FS-5: Head Sales membaca se-divisinya, sejajar arm S-01 pada clients', () => {
    expect(canReadContract(salesHead(), 'ZZ-AM', owners())).toBe(true);
  });

  it('FS-5: TIDAK melebar — Sales staff tanpa kaitan ke klien tetap ditolak', () => {
    expect(canReadContract(salesStaff('ZZ-ORANG-LAIN'), 'ZZ-AM', owners({ salesPicId: 'ZZ-SALES' }))).toBe(false);
    // Divisi eksekusi tidak punya lengan se-divisi sama sekali — bahkan
    // leader-nya, yang di modul lain justru punya scope divisi.
    const creativeLead = {
      employeeId: 'ZZ-CRE',
      role: permission.makeRole({ division: 'Creative', level: 'spv' }),
    };
    expect(canReadContract(creativeLead, 'ZZ-AM', owners({ salesPicId: 'ZZ-SALES' }))).toBe(false);
  });

  it('FS-5: lengan kepemilikan berbasis IDENTITAS, bukan divisi — persis jwt_owns_client', () => {
    // Ditemukan oleh tes di atas saat ia ditulis dengan asumsi yang salah.
    // `private.jwt_owns_client` hanya membandingkan `jwt_employee_id()` dengan
    // keempat kolom kepemilikan; ia TIDAK melihat divisi sama sekali. Jadi
    // siapa pun yang benar-benar tercatat sebagai Sales PIC sebuah klien —
    // divisinya apa pun — memang boleh membacanya, dan gate TS ini harus
    // berkata sama supaya kedua lapis tidak menyimpang. Dinyatakan di sini
    // supaya perilakunya menjadi pilihan yang tertulis, bukan kebetulan.
    const orangCreative = {
      employeeId: 'ZZ-CRE',
      role: permission.makeRole({ division: 'Creative', level: 'staff' }),
    };
    expect(canReadContract(orangCreative, 'ZZ-AM', owners({ salesPicId: 'ZZ-CRE' }))).toBe(true);
  });

  it('FS-5: MENULIS tidak ikut melebar — Sales PIC tetap tidak boleh mengubah kontrak', () => {
    // Jendela kontrak ditulis `sales.close()` di titik closing; sesudah itu
    // pengubahnya AM/Account lead. Melebarkan baca tidak boleh menyeret tulis.
    expect(canWriteContract(salesStaff(), 'ZZ-AM')).toBe(false);
    expect(canWriteContract(salesHead(), 'ZZ-AM')).toBe(false);
  });

  it('FS-5: nama divisi Sales tidak menyimpang dari sales.SALES_DIVISION', () => {
    // `contract.ts` sengaja MENGEJA ULANG konstanta itu, bukan mengimpornya:
    // `strategi.ts` mengimpor `contract`, jadi menariknya dari `sales` berarti
    // memasukkan modul terbesar paket ini ke jalur Strategi. Harganya adalah
    // dua ejaan untuk satu nama — dan tes inilah yang menahannya tetap sama.
    // Diuji lewat PERILAKU, bukan dengan meng-export internal: seorang lead
    // yang divisinya diambil dari `sales.SALES_DIVISION` harus lolos.
    const leadDariSumberAsli = {
      employeeId: 'ZZ-SALESHEAD',
      role: permission.makeRole({ division: SALES_DIVISION, level: 'spv' }),
    };
    expect(canReadContract(leadDariSumberAsli, 'ZZ-AM', owners())).toBe(true);
  });
});

/**
 * Layered `sales_admin` (feedback Sales Admin 2026-11-18, DECISIONS 2026-11-24).
 * Kapabilitas per-orang yang SEMPIT: baca kontrak seluruh klien + buat/ubah
 * jendela kontrak klien mana pun. Bukan level, bukan lead.
 */
const salesAdmin = () => ({
  employeeId: 'ZZ-SALESADMIN',
  role: permission.makeRole({ division: 'Sales', level: 'staff', salesAdmin: true }),
});
const salesStaffBiasa = () => ({
  employeeId: 'ZZ-SALES-BIASA',
  role: permission.makeRole({ division: 'Sales', level: 'staff' }),
});
const salesLeadTanpaFlag = () => ({
  employeeId: 'ZZ-SALESLEAD',
  role: permission.makeRole({ division: 'Sales', level: 'spv' }),
});

describe('sales_admin (DECISIONS 2026-11-24)', () => {
  const asing: ClientOwnership = {
    assignedAmId: 'ZZ-AM',
    salesPicId: 'ZZ-SALES-LAIN',
    commissionPaymentPicId: 'ZZ-SALES-LAIN',
    createdBy: 'ZZ-SALES-LAIN',
  };

  it('membaca kontrak klien yang BUKAN miliknya, dan boleh membuat/mengubah jendelanya', () => {
    expect(canReadContract(salesAdmin(), 'ZZ-AM', asing)).toBe(true);
    expect(canReadContract(salesAdmin(), null)).toBe(true);
    expect(canManageContractWindow(salesAdmin(), 'ZZ-AM')).toBe(true);
    expect(canManageContractWindow(salesAdmin(), null)).toBe(true);
  });

  it('TIDAK melebar ke attach/detach Service (canWriteContract tetap AM/Account lead/Director)', () => {
    expect(canWriteContract(salesAdmin(), 'ZZ-AM')).toBe(false);
  });

  it('Sales staff biasa dan Sales lead TANPA flag tidak berubah', () => {
    expect(canReadContract(salesStaffBiasa(), 'ZZ-AM', asing)).toBe(false);
    expect(canManageContractWindow(salesStaffBiasa(), 'ZZ-AM')).toBe(false);
    // Sales lead tetap MEMBACA (FS-5) tapi tetap TIDAK menulis.
    expect(canReadContract(salesLeadTanpaFlag(), 'ZZ-AM', asing)).toBe(true);
    expect(canManageContractWindow(salesLeadTanpaFlag(), 'ZZ-AM')).toBe(false);
  });

  it('jalur lama canManageContractWindow ⊇ canWriteContract (AM pemilik, Account lead, Director)', () => {
    expect(canManageContractWindow(am(), 'ZZ-AM')).toBe(true);
    expect(canManageContractWindow(spv(), 'ZZ-AM')).toBe(true);
    expect(canManageContractWindow(director(), 'ZZ-AM')).toBe(true);
    expect(canManageContractWindow(otherAm(), 'ZZ-AM')).toBe(false);
    expect(canManageContractWindow(od(), 'ZZ-AM')).toBe(false);
  });

  it('bukan lead dan bukan read-all: gerbang lain tidak ikut melebar', () => {
    const a = salesAdmin();
    expect(permission.isSpv(a, SALES_DIVISION)).toBe(false);
    expect(permission.canReadAll(a)).toBe(false);
    expect(permission.canReadDivision(a, SALES_DIVISION)).toBe(false);
    expect(permission.canManageAdmin(a)).toBe(false);
  });
});

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);

let sql: Sql;
if (URL) {
  sql = createClient(URL);
}

afterAll(async () => {
  if (sql) await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`truncate strategi_version`;
  await sql`delete from strategi where created_by like 'ZZ-%'`;
  await sql`delete from services where created_by like 'ZZ-%'`;
  await sql`delete from contracts where created_by like 'ZZ-%'`;
  await deleteRisetAwalFixtures(sql);
  await sql`delete from clients where created_by like 'ZZ-%'`;
});

const RUN = Date.now().toString(36).slice(-6);
let seq = 0;

async function seedClient(amId = 'ZZ-AM'): Promise<string> {
  seq += 1;
  const clientId = `ZZ-CLI-${RUN}-${seq}`;
  await sql`
    insert into clients
      (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, total_sales,
       sales_pic_id, commission_payment_pic_id, assigned_am_id, released_to_account_at, created_by)
    values (${clientId}, 'Rani', 'Alpha Digital', 'Bandung', 'https://shopee.co.id/alpha',
            'Home Living', 0, 0, 0, 'ZZ-SALES', 'ZZ-SALES', ${amId}, now(), 'ZZ-AM')`;
  await seedRisetAwalSelesai(sql, clientId);
  return clientId;
}

/** One plan-gated Service under an existing client. */
async function seedService(clientId: string, tier = 'plan_wajib'): Promise<string> {
  seq += 1;
  const serviceId = `ZZ-SVC-${RUN}-${seq}`;
  const msv = await sql<{ service_id: string; version_no: number }[]>`
    select service_id, version_no from master_service_versions
     where name = 'Ads Management' order by version_no desc limit 1`;
  await sql`
    insert into services
      (id, client_id, master_service_id, master_version_no, name, standard_price,
       commission_rule, status, requires_strategy_plan, plan_tier, created_by)
    values (${serviceId}, ${clientId}, ${msv[0].service_id}, ${msv[0].version_no},
            'Full Store Management', '40000000.00', '10%', '[Awaiting Onboarding]',
            ${tier === 'plan_wajib'}, ${tier}, 'ZZ-AM')`;
  return serviceId;
}

const WINDOW = {
  durasiBulan: 6,
  tanggalMulai: '2026-08-12',
  tanggalAkhir: '2027-02-11',
};

const HEADER = {
  durasiKontrakBulan: 6,
  tanggalMulaiKontrak: '2026-08-12',
  tanggalAkhirKontrak: '2027-02-11',
  tanggalMulaiSiklus: '2026-08-12',
};

describeDb('the entity itself', () => {
  it('mints a house-format CTR- id and reads back what was written', async () => {
    const clientId = await seedClient();
    const c = await createContract(sql, am(), clientId, { ...WINDOW, catatan: 'kesepakatan 6 bulan' });
    expect(c.id).toMatch(/^CTR-\d{6}-\d{4}$/);
    expect(ident.isRegisteredPrefix('CTR')).toBe(true);
    expect(c.durasiBulan).toBe(6);
    expect(c.tanggalMulai).toBe('2026-08-12');
    expect(c.catatan).toBe('kesepakatan 6 bulan');

    const again = await getContract(sql, am(), c.id);
    expect(again).toEqual(c);
    expect(await listContractsForClient(sql, am(), clientId)).toHaveLength(1);
  });

  it('registers CTR in the DB half of the registry too (M6A §7)', async () => {
    // Two mechanisms, and the test that proves they agree. The typed PREFIXES
    // half is asserted by ident.registry.test.ts; this is the row.
    const rows = await sql<{ n: number }[]>`
      select count(*)::int as n from entity_prefix where prefix = 'CTR'`;
    expect(rows[0].n).toBe(1);
  });

  it('refuses an incoherent window with the BI message, and a stranger with a 403', async () => {
    const clientId = await seedClient();
    await expect(
      createContract(sql, am(), clientId, { ...WINDOW, tanggalAkhir: '2026-08-11' }),
    ).rejects.toThrow(new ValidationError(MSG_INCOMPLETE));
    await expect(
      createContract(sql, am(), clientId, { ...WINDOW, durasiBulan: 0 }),
    ).rejects.toThrow(new ValidationError(MSG_INCOMPLETE));
    await expect(createContract(sql, otherAm(), clientId, WINDOW)).rejects.toThrow(
      new ForbiddenError(MSG_CONTRACT_FORBIDDEN),
    );
    await expect(getContract(sql, am(), 'CTR-209901-0001')).rejects.toThrow(
      new NotFoundError(MSG_CONTRACT_NOT_FOUND),
    );
  });

  it('O76 — targetGmvBulanan is null through the manual path, and read-only here', async () => {
    // ContractInput has no such field: only sales.close() may set it. A
    // contract minted through THIS module's createContract always reads back
    // null, whatever the caller passes.
    const clientId = await seedClient();
    const c = await createContract(sql, am(), clientId, WINDOW);
    expect(c.targetGmvBulanan).toBeNull();

    // A value set some other way (here: directly, standing in for sales.close())
    // still reads back through getContract — this module exposes the column,
    // it just never writes it.
    await sql`update contracts set target_gmv_bulanan = 400000000.00 where id = ${c.id}`;
    expect((await getContract(sql, am(), c.id)).targetGmvBulanan).toBe('400000000.00');
  });
});

describeDb('one agreement, several Services (the point of O57)', () => {
  it('covers more than one Service', async () => {
    const clientId = await seedClient();
    const a = await seedService(clientId);
    const b = await seedService(clientId);
    const c = await createContract(sql, am(), clientId, WINDOW);

    await attachService(sql, am(), a, c.id);
    await attachService(sql, am(), b, c.id);
    expect(await listServicesOfContract(sql, c.id)).toEqual([a, b].sort());
  });

  /**
   * The assertion that separates O57 from a rename. Before it, each Service had
   * its own `Aktif` slot; after it, the two Services in one agreement share one,
   * so the second Strategi is refused. If this passes with `service_id` still in
   * place, nothing was actually migrated.
   */
  it('gives the whole agreement ONE Strategi, not one per Service (Rule 2)', async () => {
    const clientId = await seedClient();
    const a = await seedService(clientId);
    const b = await seedService(clientId);
    const c = await createContract(sql, am(), clientId, WINDOW);
    await attachService(sql, am(), a, c.id);
    await attachService(sql, am(), b, c.id);

    const s = await createStrategi(sql, am(), a, HEADER);
    expect(s.contractId).toBe(c.id);

    await expect(createStrategi(sql, am(), b, HEADER)).rejects.toThrow(
      new ConflictError(MSG_STRATEGI_EXISTS),
    );

    // …and it is visible from EITHER Service, because the Service is the way in,
    // not the owner. A reader on service B must not see an empty page.
    expect((await listStrategiForService(sql, am(), b)).map((v) => v.id)).toEqual([s.id]);
  });

  /**
   * Amandemen O57 (Yohan, 2026-12-11) — Kontrak Payung. Dua deal = dua `CTR-`
   * (salesperf/renewal utuh), tetapi kontrak kedua otomatis menjadi ANAK
   * payung klien, jadi klien tetap SATU Strategi. Jendela 2098 supaya "aktif"
   * tidak bergantung pada tanggal test dijalankan.
   */
  const WIN_PAYUNG = { durasiBulan: 12, tanggalMulai: '2098-01-01', tanggalAkhir: '2098-12-31' };
  const WIN_ANAK = { durasiBulan: 6, tanggalMulai: '2098-03-01', tanggalAkhir: '2098-08-31' };
  const HDR = (w: typeof WIN_PAYUNG) => ({
    durasiKontrakBulan: w.durasiBulan,
    tanggalMulaiKontrak: w.tanggalMulai,
    tanggalAkhirKontrak: w.tanggalAkhir,
    tanggalMulaiSiklus: w.tanggalMulai,
  });

  it('payung: a second deal of the same client becomes a child, and the client keeps ONE Strategi', async () => {
    const clientId = await seedClient();
    const a = await seedService(clientId);
    const b = await seedService(clientId);
    const c1 = await createContract(sql, am(), clientId, WIN_PAYUNG);
    const c2 = await createContract(sql, am(), clientId, WIN_ANAK);
    expect(c1.payungContractId).toBeNull();
    expect(c2.payungContractId).toBe(c1.id);
    await attachService(sql, am(), a, c1.id);
    await attachService(sql, am(), b, c2.id);

    const s1 = await createStrategi(sql, am(), a, HDR(WIN_PAYUNG));
    expect(s1.contractId).toBe(c1.id);
    // The child deal's Service opens the SAME Strategi — the hub sends the
    // child's own window, which is accepted, and Rule 2 now refuses a second.
    await expect(createStrategi(sql, am(), b, HDR(WIN_ANAK))).rejects.toThrow(
      new ConflictError(MSG_STRATEGI_EXISTS),
    );
    const viaB = await listStrategiForService(sql, am(), b);
    expect(viaB.map((x) => x.id)).toEqual([s1.id]);
    // A window that matches neither the deal nor the payung is still refused.
    await expect(
      createStrategi(sql, am(), b, { ...HDR(WIN_ANAK), durasiKontrakBulan: 7 }),
    ).rejects.toThrow(new ConflictError(MSG_WINDOW_MISMATCH));
  });

  it('payung: a Service with no contract joins the client payung instead of minting a 1:1 CTR-', async () => {
    const clientId = await seedClient();
    const c1 = await createContract(sql, am(), clientId, WIN_PAYUNG);
    const loose = await seedService(clientId);
    const s = await createStrategi(sql, am(), loose, HEADER);
    expect(s.contractId).toBe(c1.id);
    const svc = await sql<{ contract_id: string | null }[]>`
      select contract_id from services where id = ${loose}`;
    expect(svc[0].contract_id).toBe(c1.id);
    const kontrak = await listContractsForClient(sql, am(), clientId);
    expect(kontrak.map((k) => k.id)).toEqual([c1.id]);
  });

  it('payung: perpanjangan of the anchor starts a new root; cross_sell joins; nesting is refused', async () => {
    const clientId = await seedClient();
    const c1 = await createContract(sql, am(), clientId, WIN_PAYUNG);
    const insert = async (jenis: string, sebelumnya: string | null) => {
      const [{ id }] = await sql<{ id: string }[]>`select ident_next('CTR', now()) as id`;
      await sql`
        insert into contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, jenis,
                               contract_sebelumnya_id, created_by)
        values (${id}, ${clientId}, 12, '2098-06-01', '2099-05-31', ${jenis}, ${sebelumnya}, 'ZZ-AM')`;
      const r = await sql<{ payung_contract_id: string | null }[]>`
        select payung_contract_id from contracts where id = ${id}`;
      return { id, payung: r[0].payung_contract_id };
    };
    const cross = await insert('cross_sell', null);
    expect(cross.payung).toBe(c1.id);
    const lanjut = await insert('perpanjangan', c1.id);
    expect(lanjut.payung).toBeNull();
    // Flat shape: a payung cannot become a child, a child cannot be a payung.
    await expect(sql`update contracts set payung_contract_id = ${lanjut.id} where id = ${c1.id}`)
      .rejects.toThrow(/sudah memayungi/);
    await expect(sql`update contracts set payung_contract_id = ${cross.id} where id = ${lanjut.id}`)
      .rejects.toThrow(/kontrak akar/);
    const self = await sql<{ p: string }[]>`select payung_contract_of(${cross.id}) as p`;
    expect(self[0].p).toBe(c1.id);
  });

  it('payung: the Strategi GMV floor is the SUM of the active contracts under the payung', async () => {
    const clientId = await seedClient();
    const c1 = await createContract(sql, am(), clientId, WIN_PAYUNG);
    const c2 = await createContract(sql, am(), clientId, WIN_ANAK);
    expect(await targetGmvBulananOfContract(sql, c1.id)).toBeNull();
    await sql`update contracts set target_gmv_bulanan = 100000000 where id = ${c1.id}`;
    await sql`update contracts set target_gmv_bulanan = 50000000 where id = ${c2.id}`;
    expect(Number(await targetGmvBulananOfContract(sql, c1.id))).toBe(150000000);
    expect(Number(await targetGmvBulananOfContract(sql, c2.id))).toBe(150000000);
  });

  it('refuses to attach across clients, or to steal a Service from another agreement', async () => {
    const clientA = await seedClient();
    const clientB = await seedClient();
    const svcB = await seedService(clientB);
    const contractA = await createContract(sql, am(), clientA, WINDOW);
    await expect(attachService(sql, am(), svcB, contractA.id)).rejects.toThrow(
      new ValidationError(MSG_CLIENT_MISMATCH),
    );

    const contractB1 = await createContract(sql, am(), clientB, WINDOW);
    const contractB2 = await createContract(sql, am(), clientB, WINDOW);
    await attachService(sql, am(), svcB, contractB1.id);
    await expect(attachService(sql, am(), svcB, contractB2.id)).rejects.toThrow(
      new ConflictError(MSG_SERVICE_ALREADY_CONTRACTED),
    );
  });

  /**
   * The composite FK, not a trigger. A Strategi row naming client A while its
   * contract belongs to client B must be unstorable — including through the
   * service-role connection these tests use.
   */
  it('cannot store a Strategi whose client disagrees with its contract (DB-level)', async () => {
    const clientA = await seedClient();
    const clientB = await seedClient();
    const contractA = await createContract(sql, am(), clientA, WINDOW);
    await expect(
      sql`insert into strategi (id, contract_id, client_id, versi_no, status, created_by)
          values ('STRG-209901-9999', ${contractA.id}, ${clientB}, 1, 'Draft', 'ZZ-AM')`,
    ).rejects.toThrow(/fk_strategi_contract/);
  });
});

describeDb('the window has one home', () => {
  it('mints a 1:1 agreement for a Service that has none, keeping POST /services/{id}/strategi intact', async () => {
    const clientId = await seedClient();
    const serviceId = await seedService(clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    expect(s.contractId).toMatch(/^CTR-/);
    // The window the AM typed landed on the CONTRACT, and is only read back on
    // the Strategi.
    const c = await getContract(sql, am(), s.contractId);
    expect(c.durasiBulan).toBe(6);
    expect(s.durasiKontrakBulan).toBe(6);
    const svc = await sql<{ contract_id: string | null }[]>`
      select contract_id from services where id = ${serviceId}`;
    expect(svc[0].contract_id).toBe(s.contractId);
  });

  it('refuses a window that contradicts the agreement already covering the Service', async () => {
    const clientId = await seedClient();
    const serviceId = await seedService(clientId);
    const c = await createContract(sql, am(), clientId, WINDOW);
    await attachService(sql, am(), serviceId, c.id);

    await expect(
      createStrategi(sql, am(), serviceId, { ...HEADER, durasiKontrakBulan: 12 }),
    ).rejects.toThrow(new ConflictError(MSG_WINDOW_MISMATCH));
  });

  it('writes the contract when the Strategi header edits the window — no second copy', async () => {
    const clientId = await seedClient();
    const serviceId = await seedService(clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    const edited = await updateHeader(sql, am(), s.id, {
      ...HEADER,
      durasiKontrakBulan: 12,
      tanggalAkhirKontrak: '2027-08-11',
    });
    expect(edited.durasiKontrakBulan).toBe(12);
    const c = await getContract(sql, am(), s.contractId);
    expect(c.durasiBulan).toBe(12);
    expect(c.tanggalAkhir).toBe('2027-08-11');
    // The column is GONE from `strategi`, so there is nothing left to diverge.
    const cols = await sql<{ n: number }[]>`
      select count(*)::int as n from information_schema.columns
       where table_name = 'strategi'
         and column_name in ('service_id', 'durasi_kontrak_bulan',
                             'tanggal_mulai_kontrak', 'tanggal_akhir_kontrak')`;
    expect(cols[0].n).toBe(0);
  });

  it('freezes the window once a Strategi hangs off the agreement', async () => {
    const clientId = await seedClient();
    const serviceId = await seedService(clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    await expect(
      updateContract(sql, am(), s.contractId, { ...WINDOW, durasiBulan: 12 }),
    ).rejects.toThrow(new ConflictError(MSG_WINDOW_LOCKED));
    // …but the free-text note still moves: nothing computes from it.
    const noted = await updateContract(sql, am(), s.contractId, { ...WINDOW, catatan: 'diperpanjang lisan' });
    expect(noted.catatan).toBe('diperpanjang lisan');

    await expect(detachService(sql, am(), serviceId)).rejects.toThrow(
      new ConflictError(MSG_WINDOW_LOCKED),
    );
  });

  it('lets a Service leave while the agreement is still empty of Strategi', async () => {
    const clientId = await seedClient();
    const serviceId = await seedService(clientId);
    const c = await createContract(sql, am(), clientId, WINDOW);
    await attachService(sql, am(), serviceId, c.id);
    await detachService(sql, am(), serviceId);
    expect(await listServicesOfContract(sql, c.id)).toEqual([]);
  });
});

describeDb('sales_admin menulis jendela kontrak klien mana pun (DECISIONS 2026-11-24)', () => {
  it('membuat + mengubah kontrak klien orang lain, dengan baris audit; attach Service tetap ditolak', async () => {
    const clientId = await seedClient('ZZ-AM');
    const svc = await seedService(clientId);

    // Sales staff biasa (bukan pemilik) tetap ditolak — kontrol negatif.
    await expect(createContract(sql, salesStaffBiasa(), clientId, WINDOW)).rejects.toThrow(
      new ForbiddenError(MSG_CONTRACT_FORBIDDEN),
    );

    const c = await createContract(sql, salesAdmin(), clientId, WINDOW);
    expect(c.createdBy).toBe('ZZ-SALESADMIN');
    const saved = await updateContract(sql, salesAdmin(), c.id, { ...WINDOW, catatan: 'SPK revisi' });
    expect(saved.catatan).toBe('SPK revisi');
    expect(await listContractsForClient(sql, salesAdmin(), clientId)).toHaveLength(1);
    expect((await getContract(sql, salesAdmin(), c.id)).id).toBe(c.id);

    const audit = await sql<{ action: string; actor_employee_id: string }[]>`
      select action, actor_employee_id from audit_log
       where entity_type = 'contract' and entity_id = ${c.id} order by id`;
    expect(audit.map((r) => r.action)).toEqual(['create', 'update']);
    expect(audit.every((r) => r.actor_employee_id === 'ZZ-SALESADMIN')).toBe(true);

    await expect(attachService(sql, salesAdmin(), svc, c.id)).rejects.toThrow(
      new ForbiddenError(MSG_CONTRACT_FORBIDDEN),
    );
  });
});
