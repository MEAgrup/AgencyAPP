/**
 * LSEB-52 — Assign Advertiser (per layanan) & Assign KOL (per klien) langsung
 * dari Account & Service › Antrean Intake (request Yulianti Handayani, email
 * 2026-12-14; instruksi pemilik 2026-12-17). Keputusan:
 * docs/decisions/2026-12-17-intake-assign-advertiser-kol.md.
 *
 * Yang dikunci di sini:
 *   1. gerbang = gerbang Tetapkan PIC Kelola Task (task.canAssignPic) — SPV
 *      multi-divisi (Account + Ads + KOL) lolos keduanya tanpa ganti divisi aktif;
 *   2. Advertiser PER LAYANAN (boleh beda orang per layanan; "satu PIC" = sama);
 *      KOL SATU KALI per klien;
 *   3. kandidat divalidasi validator Kelola Task (staff aktif divisi tujuan);
 *   4. propagasi: Brief Ads/KOL yang lahir sesudahnya otomatis ber-PIC, Brief
 *      terbuka tanpa PIC ikut terisi, PIC yang sudah ada TIDAK ditimpa;
 *   5. kompatibel dengan Tetapkan PIC Kelola Task (masih bisa mengganti);
 *   6. Assign Advertiser/KOL tidak mengeluarkan klien dari Antrean Intake.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  assignIntakeAdvertisers,
  assignIntakeKol,
  canAssignIntakeAdvertiser,
  canAssignIntakeKol,
  createBrief,
  daftarPenugasanAdvertiser,
  defaultBriefPic,
  ForbiddenError,
  intakeQueue,
  klienAdvertiser,
  MSG_ADVERTISER_ASSIGNMENT_EMPTY,
  MSG_ADVERTISER_SERVICE_INVALID,
  MSG_ASSIGN_ADVERTISER_FORBIDDEN,
  MSG_ASSIGN_KOL_FORBIDDEN,
  NotFoundError,
  ValidationError,
  type Actor,
  type BriefInput,
} from './account';
import { assignPic, MSG_INVALID_PIC } from './task';

const actor = (id: string, role: Parameters<typeof permission.makeRole>[0]): Actor => ({
  employeeId: id, divisi: role.division ?? 'Management', role: permission.makeRole(role),
});
const yulianti = (): Actor =>
  actor('ZZ52-YULI', { division: 'Account', level: 'spv', spvDivisiTambahan: ['Ads', 'KOL', 'AI Optimizer', 'Store Operation'] });
const spvAccount = (): Actor => actor('ZZ52-SPVACC', { division: 'Account', level: 'spv' });
const spvAds = (): Actor => actor('ZZ52-SPVADS', { division: 'Ads', level: 'spv' });
const spvKol = (): Actor => actor('ZZ52-SPVKOL', { division: 'KOL', level: 'spv' });
const director = (): Actor => actor('ZZ52-DIR', { director: true });
const od = (): Actor => actor('ZZ52-OD', { od: true });
const amStaff = (): Actor => actor('ZZ52-AM', { division: 'Account', level: 'staff' });
const leadAds = (): Actor => actor('ZZ52-LEADADS', { division: 'Ads', level: 'lead' });
const spvCreative = (): Actor => actor('ZZ52-SPVCR', { division: 'Creative', level: 'spv' });

describe('LSEB-52 gerbang (unit)', () => {
  it('Assign Advertiser = Tetapkan PIC Brief Ads: Director, SPV Ads, SPV/Head Account', () => {
    for (const a of [yulianti(), spvAccount(), spvAds(), director()]) expect(canAssignIntakeAdvertiser(a)).toBe(true);
    for (const a of [spvKol(), od(), amStaff(), leadAds(), spvCreative()]) expect(canAssignIntakeAdvertiser(a)).toBe(false);
  });
  it('Assign KOL: Director dan SPV yang mencakup KOL (utama/tambahan) saja', () => {
    for (const a of [yulianti(), spvKol(), director()]) expect(canAssignIntakeKol(a)).toBe(true);
    for (const a of [spvAccount(), spvAds(), od(), amStaff(), spvCreative()]) expect(canAssignIntakeKol(a)).toBe(false);
  });
  it('gerbang & input ditolak SEBELUM menyentuh DB', async () => {
    const noSql = undefined as unknown as Sql;
    await expect(assignIntakeAdvertisers(noSql, od(), 'CLI-X', [{ serviceId: 'S', advertiserId: 'A' }]))
      .rejects.toThrow(MSG_ASSIGN_ADVERTISER_FORBIDDEN);
    await expect(assignIntakeKol(noSql, spvAccount(), 'CLI-X', 'K')).rejects.toThrow(MSG_ASSIGN_KOL_FORBIDDEN);
    await expect(assignIntakeAdvertisers(noSql, yulianti(), 'CLI-X', [])).rejects.toThrow(MSG_ADVERTISER_ASSIGNMENT_EMPTY);
    await expect(assignIntakeAdvertisers(noSql, yulianti(), 'CLI-X', [{ serviceId: 'S', advertiserId: ' ' }]))
      .rejects.toThrow(MSG_ADVERTISER_ASSIGNMENT_EMPTY);
    await expect(assignIntakeAdvertisers(noSql, yulianti(), 'CLI-X', [
      { serviceId: 'S', advertiserId: 'A' }, { serviceId: 'S', advertiserId: 'B' },
    ])).rejects.toThrow(MSG_ADVERTISER_SERVICE_INVALID);
    await expect(assignIntakeKol(noSql, yulianti(), 'CLI-X', '  ')).rejects.toBeInstanceOf(ValidationError);
  });
});

// ---------------------------------------------------------------------------
// Integration (real Postgres).
// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

let seq = 0;
const uniq = (): string => `${Date.now() % 100000}-${seq++}`;

async function insertClient(id: string, released: boolean): Promise<void> {
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, created_by)
    values (${id}, 'PIC', ${'Toko ' + id}, 'Surabaya', 'link', 'Sandal', '10000000.00', '20000000.00', '0.00',
      'ZZ52-SALES', 'ZZ52-SALES', ${released ? sql`now()` : null}, 'ZZ52-TEST')`;
}

async function insertService(id: string, clientId: string, name: string, tagihanKomisi = false): Promise<void> {
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, tagihan_komisi, created_by)
    values (${id}, ${clientId}, 'MSV-X', 1, ${name}, '10000000.00', 'rule',
      '[Awaiting Onboarding]', false, ${tagihanKomisi}, 'ZZ52-TEST')`;
}

/** Karyawan aktif + role mapping (divisi, level) yang dibaca validator Kelola Task. */
async function registerEmployee(id: string, division: string, level = 'staff', aktif = true): Promise<void> {
  const jabatan = `ZZ52-${division}-${level}`;
  await sql`
    insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${'Nama ' + id}, ${id + '@mea.id'}, ${division}, ${jabatan}, ${aktif}, 'ZZ52-TEST')
    on conflict (employee_id) do nothing`;
  await sql`
    insert into role_mappings (divisi, jabatan, division, level, created_by)
    values (${division}, ${jabatan}, ${division}, ${level}, 'ZZ52-TEST')
    on conflict (divisi, jabatan) do nothing`;
}

const brief = (division: 'Ads' | 'KOL' | 'Creative'): BriefInput => ({
  title: `Brief ${division}`, assignedDivision: division, deliverableType: division === 'Creative' ? 'Video' : 'Campaign',
  quantityTarget: 1, dueDate: '2027-01-15', priority: 'High', ...(division === 'Creative' ? { creativeNeedType: 'script' } : {}),
});

const advOf = async (svcId: string): Promise<string | null> =>
  (await sql<{ v: string | null }[]>`select assigned_advertiser_id as v from services where id = ${svcId}`)[0]?.v ?? null;
const kolOf = async (clientId: string): Promise<string | null> =>
  (await sql<{ v: string | null }[]>`select assigned_kol_id as v from clients where id = ${clientId}`)[0]?.v ?? null;
const picOf = async (briefId: string): Promise<string | null> =>
  (await sql<{ v: string | null }[]>`select assigned_pic as v from briefs where id = ${briefId}`)[0]?.v ?? null;
const audits = async (type: string, id: string): Promise<{ action: string; after_json: Record<string, unknown> }[]> =>
  sql<{ action: string; after_json: Record<string, unknown> }[]>`
    select action, after_json from audit_log where entity_type = ${type} and entity_id = ${id} order by id asc`;

/** Klien dirilis (belum ber-AM) dengan dua layanan iklan + satu tagihan komisi + AM-nya. */
async function fixture(): Promise<{ clientId: string; gmv: string; shopee: string; komisi: string }> {
  const u = uniq();
  const clientId = `CLI-ZZ52-${u}`;
  const gmv = `SVC-ZZ52-${u}-A`;
  const shopee = `SVC-ZZ52-${u}-B`;
  const komisi = `SVC-ZZ52-${u}-K`;
  await insertClient(clientId, true);
  await insertService(gmv, clientId, 'GMV Max Basic');
  await insertService(shopee, clientId, 'Shopee Booster Basic');
  await insertService(komisi, clientId, 'Komisi', true);
  await registerEmployee('ZZ52-ADV-A', 'Ads');
  await registerEmployee('ZZ52-ADV-B', 'Ads');
  await registerEmployee('ZZ52-KOL-A', 'KOL');
  await registerEmployee('ZZ52-KOL-B', 'KOL');
  await registerEmployee('ZZ52-CRE', 'Creative');
  await registerEmployee('ZZ52-ADS-LEAD', 'Ads', 'lead');
  await registerEmployee('ZZ52-ADV-OFF', 'Ads', 'staff', false);
  return { clientId, gmv, shopee, komisi };
}

afterAll(async () => {
  if (sql) await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  await sql`delete from briefs where service_id like 'SVC-ZZ52-%'`;
  await sql`delete from services where created_by = 'ZZ52-TEST'`;
  await sql`delete from clients where created_by = 'ZZ52-TEST'`;
  await sql`delete from employees where created_by = 'ZZ52-TEST'`;
  await sql`delete from role_mappings where created_by = 'ZZ52-TEST'`;
});

describeDb('LSEB-52 Assign Advertiser per layanan', () => {
  it('per layanan: advertiser berbeda tiap layanan, satu audit per layanan, klien tetap di intake', async () => {
    const f = await fixture();
    const res = await assignIntakeAdvertisers(sql, yulianti(), f.clientId, [
      { serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' },
      { serviceId: f.shopee, advertiserId: 'ZZ52-ADV-B' },
    ]);
    expect(res.assignments).toEqual([
      { serviceId: f.gmv, previousAdvertiser: null, assignedAdvertiser: 'ZZ52-ADV-A' },
      { serviceId: f.shopee, previousAdvertiser: null, assignedAdvertiser: 'ZZ52-ADV-B' },
    ]);
    expect(res.assignedBy).toBe('ZZ52-YULI');
    expect(await advOf(f.gmv)).toBe('ZZ52-ADV-A');
    expect(await advOf(f.shopee)).toBe('ZZ52-ADV-B');
    const a = await audits('service', f.gmv);
    expect(a.map((x) => x.action)).toEqual(['advertiser_assigned']);
    expect(a[0].after_json).toMatchObject({ assigned_advertiser_id: 'ZZ52-ADV-A', assigned_by: 'ZZ52-YULI', via: 'antrean_intake' });

    // Klien masih di Antrean Intake (hanya Assign AM yang mengeluarkannya) + nama PIC terbaca.
    const row = (await intakeQueue(sql, yulianti())).find((c) => c.clientId === f.clientId);
    expect(row).toBeTruthy();
    expect(row!.services.map((s) => [s.serviceId, s.assignedAdvertiserId, s.assignedAdvertiserNama])).toEqual([
      [f.gmv, 'ZZ52-ADV-A', expect.any(String)],
      [f.shopee, 'ZZ52-ADV-B', expect.any(String)],
    ]);
    expect(row!.services[0].assignedAdvertiserNama).not.toBe('');
    expect(row!.assignedKolId).toBe('');
  });

  it('"satu PIC untuk semua layanan" = advertiser yang sama; ulang tanpa perubahan tidak menambah audit; ganti tercatat', async () => {
    const f = await fixture();
    const all = [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }, { serviceId: f.shopee, advertiserId: 'ZZ52-ADV-A' }];
    await assignIntakeAdvertisers(sql, director(), f.clientId, all);
    await assignIntakeAdvertisers(sql, director(), f.clientId, all);
    expect((await audits('service', f.gmv)).length).toBe(1);
    const res = await assignIntakeAdvertisers(sql, spvAds(), f.clientId, [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-B' }]);
    expect(res.assignments[0]).toEqual({ serviceId: f.gmv, previousAdvertiser: 'ZZ52-ADV-A', assignedAdvertiser: 'ZZ52-ADV-B' });
    expect(await advOf(f.gmv)).toBe('ZZ52-ADV-B');
    expect(await advOf(f.shopee)).toBe('ZZ52-ADV-A');
  });

  it('menolak: layanan klien lain / tagihan komisi, kandidat bukan staff Ads aktif, klien belum dirilis', async () => {
    const f = await fixture();
    const g = await fixture();
    await expect(assignIntakeAdvertisers(sql, yulianti(), f.clientId, [{ serviceId: g.gmv, advertiserId: 'ZZ52-ADV-A' }]))
      .rejects.toThrow(MSG_ADVERTISER_SERVICE_INVALID);
    await expect(assignIntakeAdvertisers(sql, yulianti(), f.clientId, [{ serviceId: f.komisi, advertiserId: 'ZZ52-ADV-A' }]))
      .rejects.toThrow(MSG_ADVERTISER_SERVICE_INVALID);
    for (const bad of ['ZZ52-KOL-A', 'ZZ52-ADS-LEAD', 'ZZ52-ADV-OFF', 'ZZ52-NOBODY']) {
      await expect(assignIntakeAdvertisers(sql, yulianti(), f.clientId, [{ serviceId: f.gmv, advertiserId: bad }]))
        .rejects.toThrow(MSG_INVALID_PIC);
    }
    // Atomik: satu kandidat tidak valid ⇒ layanan lain di panggilan yang sama juga tidak berubah.
    await expect(assignIntakeAdvertisers(sql, yulianti(), f.clientId, [
      { serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }, { serviceId: f.shopee, advertiserId: 'ZZ52-KOL-A' },
    ])).rejects.toThrow(MSG_INVALID_PIC);
    expect(await advOf(f.gmv)).toBeNull();

    const pre = `CLI-ZZ52-PRE-${uniq()}`;
    await insertClient(pre, false);
    await expect(assignIntakeAdvertisers(sql, yulianti(), pre, [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }]))
      .rejects.toBeInstanceOf(NotFoundError);
    await expect(assignIntakeAdvertisers(sql, spvKol(), f.clientId, [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }]))
      .rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('LSEB-52 Assign KOL per klien', () => {
  it('satu kali di level klien, diaudit, bisa diganti; gerbang SPV KOL', async () => {
    const f = await fixture();
    const res = await assignIntakeKol(sql, yulianti(), f.clientId, 'ZZ52-KOL-A');
    expect(res).toMatchObject({ clientId: f.clientId, previousKol: null, assignedKol: 'ZZ52-KOL-A', briefsFilled: 0 });
    expect(await kolOf(f.clientId)).toBe('ZZ52-KOL-A');
    const res2 = await assignIntakeKol(sql, spvKol(), f.clientId, 'ZZ52-KOL-B');
    expect(res2.previousKol).toBe('ZZ52-KOL-A');
    const a = await audits('client', f.clientId);
    expect(a.map((x) => x.action)).toEqual(['kol_assigned', 'kol_assigned']);
    expect(a[1].after_json).toMatchObject({ assigned_kol_id: 'ZZ52-KOL-B', via: 'antrean_intake' });

    const row = (await intakeQueue(sql, director())).find((c) => c.clientId === f.clientId);
    expect(row?.assignedKolId).toBe('ZZ52-KOL-B');
    expect(row?.assignedKolNama).not.toBe('');

    await expect(assignIntakeKol(sql, yulianti(), f.clientId, 'ZZ52-ADV-A')).rejects.toThrow(MSG_INVALID_PIC);
    await expect(assignIntakeKol(sql, spvAccount(), f.clientId, 'ZZ52-KOL-A')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('LSEB-52 propagasi ke Brief & kompatibilitas Kelola Task', () => {
  it('Brief Ads/KOL yang lahir sesudah penugasan otomatis ber-PIC default; Creative tidak', async () => {
    const f = await fixture();
    await sql`update clients set assigned_am_id = 'ZZ52-AM' where id = ${f.clientId}`;
    await assignIntakeAdvertisers(sql, yulianti(), f.clientId, [
      { serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }, { serviceId: f.shopee, advertiserId: 'ZZ52-ADV-B' },
    ]);
    await assignIntakeKol(sql, yulianti(), f.clientId, 'ZZ52-KOL-A');

    const bGmv = await createBrief(sql, amStaff(), f.gmv, brief('Ads'));
    const bShopee = await createBrief(sql, amStaff(), f.shopee, brief('Ads'));
    const bKol = await createBrief(sql, amStaff(), f.gmv, brief('KOL'));
    const bCre = await createBrief(sql, amStaff(), f.gmv, brief('Creative'));
    expect(bGmv.assignedPic).toBe('ZZ52-ADV-A');
    expect(await picOf(bGmv.id)).toBe('ZZ52-ADV-A');
    expect(await picOf(bShopee.id)).toBe('ZZ52-ADV-B');
    expect(bKol.assignedPic).toBe('ZZ52-KOL-A');
    expect(bKol.assignedPicNama).not.toBe('');
    expect(await picOf(bCre.id)).toBeNull();
    const a = await audits('brief', bGmv.id);
    expect(a.map((x) => x.action)).toEqual(['create', 'pic_assigned']);
    expect(a[1].after_json).toMatchObject({ assigned_pic: 'ZZ52-ADV-A', via: 'default_antrean_intake' });

    // Kelola Task tetap bisa mengganti PIC per Brief (alur lama tidak rusak).
    await assignPic(sql, yulianti(), bGmv.id, 'ZZ52-ADV-B');
    expect(await picOf(bGmv.id)).toBe('ZZ52-ADV-B');
  });

  it('Brief terbuka tanpa PIC ikut terisi saat ditugaskan; PIC yang sudah ada tidak ditimpa', async () => {
    const f = await fixture();
    await sql`update clients set assigned_am_id = 'ZZ52-AM' where id = ${f.clientId}`;
    const kosong = await createBrief(sql, amStaff(), f.gmv, brief('Ads'));
    const sudah = await createBrief(sql, amStaff(), f.gmv, brief('Ads'));
    await assignPic(sql, spvAds(), sudah.id, 'ZZ52-ADV-B');
    const kolKosong = await createBrief(sql, amStaff(), f.shopee, brief('KOL'));
    expect(await picOf(kosong.id)).toBeNull();

    const res = await assignIntakeAdvertisers(sql, yulianti(), f.clientId, [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }]);
    expect(res.briefsFilled).toBe(1);
    expect(await picOf(kosong.id)).toBe('ZZ52-ADV-A');
    expect(await picOf(sudah.id)).toBe('ZZ52-ADV-B');

    const rk = await assignIntakeKol(sql, yulianti(), f.clientId, 'ZZ52-KOL-A');
    expect(rk.briefsFilled).toBe(1);
    expect(await picOf(kolKosong.id)).toBe('ZZ52-KOL-A');
  });

  it('PIC default yang sudah nonaktif diabaikan: Brief lahir tanpa PIC, tidak gagal', async () => {
    const f = await fixture();
    await sql`update clients set assigned_am_id = 'ZZ52-AM' where id = ${f.clientId}`;
    await assignIntakeAdvertisers(sql, yulianti(), f.clientId, [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }]);
    await sql`update employees set status_aktif = false where employee_id = 'ZZ52-ADV-A'`;
    expect(await defaultBriefPic(sql, f.gmv, 'Ads')).toBeNull();
    const b = await createBrief(sql, amStaff(), f.gmv, brief('Ads'));
    expect(b.assignedPic).toBe('');
    expect(await picOf(b.id)).toBeNull();
  });
});

describeDb('Advertiser ditugaskan (2026-12-23) — notifikasi + daftar klien', () => {
  const lonceng = async (penerima: string, clientId: string): Promise<string[]> =>
    (await sql<{ deep_link: string }[]>`
      select deep_link from notifications
       where event_type = 'm8.advertiser.ditugaskan' and entity_id = ${clientId} and recipient_employee_id = ${penerima}`)
      .map((r) => r.deep_link);

  it('satu lonceng per advertiser per klien; mengulang tanpa perubahan tidak menambah', async () => {
    const f = await fixture();
    const all = [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }, { serviceId: f.shopee, advertiserId: 'ZZ52-ADV-A' }];
    await assignIntakeAdvertisers(sql, director(), f.clientId, all);
    await assignIntakeAdvertisers(sql, director(), f.clientId, all);
    expect(await lonceng('ZZ52-ADV-A', f.clientId)).toEqual([`/ads?${new URLSearchParams({ klien: `Toko ${f.clientId}` })}`]);
    await assignIntakeAdvertisers(sql, spvAds(), f.clientId, [{ serviceId: f.shopee, advertiserId: 'ZZ52-ADV-B' }]);
    expect(await lonceng('ZZ52-ADV-B', f.clientId)).toHaveLength(1);
    expect(await lonceng('ZZ52-ADV-A', f.clientId)).toHaveLength(1);
  });

  it('klien muncul di daftar advertiser sebelum Brief ada; staff hanya melihat miliknya', async () => {
    const f = await fixture();
    await assignIntakeAdvertisers(sql, director(), f.clientId, [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }]);
    const cari = async (a: Actor) => (await klienAdvertiser(sql, a)).find((k) => k.clientId === f.clientId);
    const advA = actor('ZZ52-ADV-A', { division: 'Ads', level: 'staff' });
    const advB = actor('ZZ52-ADV-B', { division: 'Ads', level: 'staff' });
    expect(await cari(advA)).toMatchObject({
      toko: `Toko ${f.clientId}`, layanan: ['GMV Max Basic'], jumlahBrief: 0, risetShopeeTerakhir: null, risetTiktokTerakhir: null,
    });
    expect(await cari(advB)).toBeUndefined();
    for (const a of [spvAds(), director(), od()]) expect(await cari(a)).toBeTruthy();
    for (const a of [amStaff(), spvAccount(), spvKol()]) await expect(klienAdvertiser(sql, a)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('klien yang sudah ber-AM pindah dari intake ke daftar penugasan, dan masih bisa ditugaskan', async () => {
    const f = await fixture();
    const ada = async (a: Actor) => (await daftarPenugasanAdvertiser(sql, a)).find((k) => k.clientId === f.clientId);
    expect(await ada(spvAds())).toBeUndefined(); // belum ber-AM = masih urusan Antrean Intake
    await sql`update clients set assigned_am_id = 'ZZ52-AM' where id = ${f.clientId}`;
    const baris = await ada(spvAds());
    // Tagihan komisi bukan layanan yang bisa ditugaskan.
    expect(baris!.services.map((s) => [s.serviceId, s.assignedAdvertiserId])).toEqual([[f.gmv, ''], [f.shopee, '']]);
    await assignIntakeAdvertisers(sql, spvAds(), f.clientId, [{ serviceId: f.gmv, advertiserId: 'ZZ52-ADV-A' }]);
    const sesudah = await ada(spvAccount());
    expect(sesudah!.services[0]).toMatchObject({ assignedAdvertiserId: 'ZZ52-ADV-A' });
    expect(sesudah!.services[0].assignedAdvertiserNama).not.toBe('');
    for (const a of [od(), amStaff(), leadAds(), spvKol()]) {
      await expect(daftarPenugasanAdvertiser(sql, a)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });
});
