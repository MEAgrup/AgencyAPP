/**
 * Monitoring Laporan Klien (2026-12-29): definisi "selesai", perakitan per toko,
 * dan cakupan per peran. Bagian DB berjalan hanya bila DATABASE_URL ada.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  bolehPantau, daftarMonitoring, laporanSelesai, rakitMonitoring,
  type DeckMasuk, type KirimanMasuk, type TokoMasuk,
} from './monitoring-laporan';

type Actor = permission.Actor;
const mk = (employeeId: string, division: string, level = 'staff', extra: Partial<permission.Role> = {}): Actor => ({
  employeeId, role: permission.makeRole({ division, level, ...extra }),
});

const t = (s: string) => new Date(`${s}T03:00:00Z`);
const kiriman = (o: Partial<KirimanMasuk> = {}): KirimanMasuk => ({
  id: 1, clientPlatformId: 10, jenis: 'bulanan', periodeMulai: '2026-11-01', periodeSelesai: '2026-11-30',
  status: '[Terbit]', dikirimPada: t('2026-12-02'), diterbitkanPada: t('2026-12-03'), ...o,
});
const deck = (o: Partial<DeckMasuk> = {}): DeckMasuk => ({
  id: 'MDK-1', clientPlatformId: 10, mode: 'monthly', periodeMulai: '2026-11-01', periodeSelesai: '2026-11-30',
  diubahPada: t('2026-12-04'), ...o,
});
const toko = (o: Partial<TokoMasuk> = {}): TokoMasuk => ({
  id: 10, clientId: 'CLI-1', klienNama: 'Alpha', platform: 'Shopee', shopId: null,
  amNama: 'AM', salesNama: 'Sales', bolehBukaLaporan: true, ...o,
});

describe('laporanSelesai — hanya [Terbit]', () => {
  it.each([['[Draf]'], ['[Dicabut]'], [null]])('status %s belum selesai', (status) => {
    expect(laporanSelesai([kiriman({ status })])).toEqual([]);
  });
  it('revisi draf yang lebih baru tidak menggugurkan laporan terbit', () => {
    expect(laporanSelesai([kiriman(), kiriman({ id: 2, status: '[Draf]', diterbitkanPada: null })]).map((k) => k.id)).toEqual([1]);
  });
  it('satu dokumen per periode: yang terakhir terbit', () => {
    expect(laporanSelesai([kiriman({ id: 2, diterbitkanPada: t('2026-12-09') }), kiriman()]).map((k) => k.id)).toEqual([2]);
  });
  it('mingguan dan bulanan yang mulai di tanggal sama tetap terpisah', () => {
    const p = { periodeMulai: '2026-06-01' };
    expect(laporanSelesai([kiriman(p), kiriman({ ...p, id: 2, jenis: 'mingguan', periodeSelesai: '2026-06-07' })])).toHaveLength(2);
  });
});

describe('rakitMonitoring', () => {
  const ly = { clientId: 'CLI-1', nama: 'Jasa A', advertiserNama: 'Adv', platformDibeli: [] };

  it('satu baris per toko; layanan mengikuti platform yang dibeli', () => {
    const rows = rakitMonitoring([toko(), toko({ id: 11, platform: 'TikTok Shop' })], [
      { ...ly, platformDibeli: ['Shopee'] }, { ...ly, platformDibeli: ['Shopee'] },
      { ...ly, nama: 'Jasa B', advertiserNama: null },
    ], [], []);
    expect(rows.map((r) => [r.platform, r.layanan, r.advertiserNama, r.tokoPenanda])).toEqual([
      ['Shopee', ['Jasa A', 'Jasa B'], ['Adv'], null],
      ['TikTok Shop', ['Jasa B'], [], null],
    ]);
  });

  it('riwayat lintas periode, terbaru dulu, dengan tanggal terbit', () => {
    const [r] = rakitMonitoring([toko()], [ly], [
      kiriman({ id: 1, periodeMulai: '2026-10-01', periodeSelesai: '2026-10-31' }), kiriman({ id: 2 }),
    ], []);
    expect(r.monthlyReport.map((d) => d.id)).toEqual(['2', '1']);
    expect(r.monthlyReport[0].selesaiPada).toBe('2026-12-03T03:00:00.000Z');
    expect(r.weeklyReport).toEqual([]);
  });

  it('deck masuk kolom modenya; Lite di Onboarding', () => {
    const [r] = rakitMonitoring([toko()], [ly], [], [
      deck({ id: 'MDK-1', mode: 'onboarding' }), deck({ id: 'MDK-2', mode: 'lite' }),
      deck({ id: 'MDK-3', mode: 'weekly' }), deck({ id: 'MDK-4' }),
    ]);
    expect(r.onboardingDeck.map((d) => [d.id, d.lite])).toEqual([['MDK-2', true], ['MDK-1', false]]);
    expect(r.weeklyDeck.map((d) => d.id)).toEqual(['MDK-3']);
    expect(r.monthlyDeck[0].selesaiPada).toBe('2026-12-04T03:00:00.000Z');
  });

  it('toko tanpa layanan hanya tampil bila punya dokumen selesai', () => {
    expect(rakitMonitoring([toko()], [], [kiriman({ status: '[Draf]' })], [])).toEqual([]);
    expect(rakitMonitoring([toko()], [], [kiriman()], [])).toHaveLength(1);
  });

  it('dua toko di platform sama diberi penanda', () => {
    const rows = rakitMonitoring([toko({ shopId: '99' }), toko({ id: 12 })], [ly], [], []);
    expect(rows.map((r) => r.tokoPenanda)).toEqual(['99', '#12']);
  });
});

const LEAD = mk('ZML-LEAD', 'Account', 'lead');

describe('bolehPantau', () => {
  const l = { ownerAm: 'ZML-AM', salesPic: 'ZML-SALES' };
  const kasus: [string, Actor, boolean][] = [
    ['Lead Account, AM anggota tim', { ...LEAD, teamMemberIds: ['ZML-AM'] }, true],
    ['Lead Account, AM di luar tim', { ...LEAD, teamMemberIds: ['ZML-AM2'] }, false],
    ['Lead Account, klien sendiri', { ...mk('ZML-AM', 'Account', 'lead'), teamMemberIds: [] }, true],
    ['Lead Account, tim belum dimuat', LEAD, false],
    ['Lead divisi lain', { ...mk('ZML-X', 'Creative', 'lead'), teamMemberIds: ['ZML-AM'] }, false],
    ['AM pemilik', mk('ZML-AM', 'Account'), true],
    ['AM lain', mk('ZML-AM2', 'Account'), false],
    ['SPV Account', mk('ZML-X', 'Account', 'spv'), true],
    ['SPV multi-divisi', mk('ZML-X', 'KOL', 'spv', { spvDivisiTambahan: ['Account'] }), true],
    ['SPV Sales', mk('ZML-X', 'Sales', 'spv'), true],
    ['Sales Admin', mk('ZML-X', 'Sales', 'staff', { salesAdmin: true }), true],
    ['Sales PIC', mk('ZML-SALES', 'Sales'), true],
    ['Sales lain', mk('ZML-X', 'Sales'), false],
    ['Staf Ads tanpa penugasan', mk('ZML-X', 'Ads'), false],
    ['Staf Ads yang tercatat sebagai AM klien', mk('ZML-AM', 'Ads'), true],
    ['Staf Ads dengan peran OD', mk('ZML-X', 'Ads', 'staff', { od: true }), true],
    ['Lead Ads', mk('ZML-X', 'Ads', 'lead'), true],
    ['SPV Ads', mk('ZML-X', 'Ads', 'spv'), true],
    ['SPV Ads multi-divisi', mk('ZML-X', 'KOL', 'spv', { spvDivisiTambahan: ['Ads'] }), true],
    ['OD', mk('ZML-X', 'HR', 'staff', { od: true }), true],
    ['Director', mk('ZML-X', 'Management', 'staff', { director: true }), true],
    ['Creative', mk('ZML-X', 'Creative', 'spv'), false],
  ];
  for (const [nama, a, harap] of kasus) it(nama, () => expect(bolehPantau(a, l)).toBe(harap));

  it('staf Ads hanya melihat toko yang layanannya menugaskan dia sebagai Advertiser', () => {
    const adv = mk('ZML-ADV', 'Ads');
    expect(bolehPantau(adv, l, [null, 'ZML-ADV'])).toBe(true);
    expect(bolehPantau(adv, l, ['ZML-ADV2', null])).toBe(false);
    const cakupan = { actor: adv, lingkup: l };
    const rows = rakitMonitoring([toko({ cakupan }), toko({ id: 11, platform: 'TikTok Shop', cakupan })], [
      { clientId: 'CLI-1', nama: 'Jasa A', advertiserId: 'ZML-ADV', advertiserNama: 'Adv', platformDibeli: ['Shopee'] },
      { clientId: 'CLI-1', nama: 'Jasa B', advertiserId: 'ZML-ADV2', advertiserNama: 'Adv 2', platformDibeli: ['TikTok Shop'] },
    ], [kiriman({ clientPlatformId: 11 })], []);
    expect(rows.map((r) => r.platform)).toEqual(['Shopee']);
  });
});

const DATABASE_URL = process.env.DATABASE_URL;

describe.skipIf(!DATABASE_URL)('daftarMonitoring di DB', () => {
  const sql: Sql = DATABASE_URL ? createClient(DATABASE_URL) : (undefined as unknown as Sql);
  const milikSaya = async (a: Actor) => (await daftarMonitoring(sql, a)).filter((r) => r.clientId.startsWith('ZML-'));
  let cpTim = 0;

  async function bersihkan() {
    await sql`delete from master_deck where id like 'ZML-%'`;
    const kir = sql`select k.id from pdt_laporan_kiriman k join client_platforms c on c.id = k.client_platform_id where c.client_id like 'ZML-%'`;
    await sql`delete from pdt_laporan_publikasi where kiriman_id in (${kir})`;
    await sql.begin(async (tx) => {
      await tx`alter table pdt_laporan_insight disable trigger trg_pdt_laporan_insight_frozen`;
      await tx`delete from pdt_laporan_insight where kiriman_id in (select k.id from pdt_laporan_kiriman k join client_platforms c on c.id = k.client_platform_id where c.client_id like 'ZML-%')`;
      await tx`alter table pdt_laporan_insight enable trigger trg_pdt_laporan_insight_frozen`;
    });
    await sql`delete from pdt_laporan_kiriman where client_platform_id in (select id from client_platforms where client_id like 'ZML-%')`;
    await sql`delete from services where client_id like 'ZML-%'`;
    await sql`delete from client_platforms where client_id like 'ZML-%'`;
    await sql`delete from clients where id like 'ZML-%'`;
    await sql`delete from lead_team_members where lead_employee_id = 'ZML-LEAD'`;
    await sql`delete from employees where employee_id like 'ZML-%'`;
  }

  async function laporan(jenis: string, mulai: string, selesai: string, status: string) {
    const [k] = await sql<{ id: string }[]>`
      insert into pdt_laporan_kiriman (client_platform_id, jenis_periode, periode_mulai, periode_selesai, payload, parser_versi, dikirim_oleh)
      values (${cpTim}, ${jenis}, ${mulai}::date, ${selesai}::date, '{}'::jsonb, 1, 'ZML-AM') returning id`;
    await sql`insert into pdt_laporan_insight (kiriman_id, revisi, sumber, ringkasan, poin, rekomendasi_tinggi, rekomendasi_sedang, outlook, indikator, ditulis_oleh)
      values (${k.id}, 0, 'mesin', 'r', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'o', '[]'::jsonb, 'ZML-AM')`;
    await sql`insert into pdt_laporan_publikasi (kiriman_id, status, diterbitkan_pada, alasan_cabut)
      values (${k.id}, ${status}, ${status === '[Draf]' ? null : t('2026-12-22')}, ${status === '[Dicabut]' ? 'uji' : null})`;
  }

  beforeAll(async () => {
    await bersihkan();
    for (const [id, nama] of [['ZML-LEAD', 'Lead'], ['ZML-AM', 'AM Tim'], ['ZML-AM2', 'AM Luar'], ['ZML-SALES', 'Sales Uji'], ['ZML-ADV', 'Adv Uji']]) {
      await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${id}, ${nama}, ${`${id.toLowerCase()}@mea.id`}, 'ZML', 'ZML', true, 'SYSTEM')`;
    }
    await sql`insert into lead_team_members (lead_employee_id, member_employee_id, aktif, created_by)
      values ('ZML-LEAD', 'ZML-AM', true, 'SYSTEM'), ('ZML-LEAD', 'ZML-AM2', false, 'SYSTEM')`;
    for (const [id, am, nama] of [['ZML-C1', 'ZML-AM', 'Klien Tim'], ['ZML-C2', 'ZML-AM2', 'Klien Luar']]) {
      await sql`insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, marketing_budget,
          total_sales, sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
        values (${id}, 'PIC', ${nama}, 'Bandung', 'https://x', 'Fashion', 0, 0, 0, 0, 'ZML-SALES', 'ZML-SALES', ${am}, 'SYSTEM')`;
      await sql`insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule, status, assigned_advertiser_id, created_by)
        values (${`${id}-S1`}, ${id}, 'MSV-ZML', 1, 'Jasa Uji', 1000, 'rule', '[In Execution]', 'ZML-ADV', 'SYSTEM'),
               (${`${id}-S2`}, ${id}, 'MSV-ZML', 1, 'Jasa Batal', 1000, 'rule', '[Cancelled — Service Voided]', null, 'SYSTEM')`;
      await sql`insert into client_platforms (client_id, platform, active, created_by)
        values (${id}, 'TikTok Shop', false, 'SYSTEM'), (${id}, 'Tokopedia', true, 'SYSTEM')`;
      const [cp] = await sql<{ id: number }[]>`insert into client_platforms (client_id, platform, active, created_by)
        values (${id}, 'Shopee', true, 'SYSTEM') returning id::int as id`;
      if (id === 'ZML-C1') cpTim = cp.id;
    }
    // ZML-C2: layanan berjalannya tanpa advertiser; ZML-ADV hanya ada di layanan batal.
    await sql`update services set assigned_advertiser_id = null where id = 'ZML-C2-S1'`;
    await sql`update services set assigned_advertiser_id = 'ZML-ADV' where id = 'ZML-C2-S2'`;
    await laporan('mingguan', '2026-12-14', '2026-12-20', '[Terbit]');
    await laporan('mingguan', '2026-12-07', '2026-12-13', '[Dicabut]');
    await laporan('bulanan', '2026-11-01', '2026-11-30', '[Draf]');
    await sql`insert into master_deck (id, client_id, client_platform_id, mode, periode_mulai, periode_selesai, isi, created_by, updated_by, created_at, updated_at)
      values ('ZML-D1', 'ZML-C1', ${cpTim}, 'lite', '2026-11-01', '2026-11-30', '{"schema":"cdps.masterdeck.lite.v1"}'::jsonb,
              'ZML-AM', 'ZML-AM', ${t('2026-12-01')}, ${t('2026-12-05')})`;
  });
  afterAll(async () => {
    await bersihkan();
    await sql.end();
  });

  it('Lead Account hanya melihat klien anggota tim aktifnya', async () => {
    const rows = await milikSaya(LEAD);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      clientId: 'ZML-C1', clientPlatformId: cpTim, klienNama: 'Klien Tim', platform: 'Shopee',
      layanan: ['Jasa Uji'], amNama: 'AM Tim', salesNama: 'Sales Uji', advertiserNama: ['Adv Uji'],
      bolehBukaLaporan: true, monthlyReport: [],
    });
    expect(rows[0].weeklyReport).toMatchObject([{ periodeMulai: '2026-12-14', periodeSelesai: '2026-12-20', selesaiPada: '2026-12-22T03:00:00.000Z' }]);
    expect(rows[0].onboardingDeck).toEqual([
      { id: 'ZML-D1', periodeMulai: '2026-11-01', periodeSelesai: '2026-11-30', selesaiPada: '2026-12-05T03:00:00.000Z', lite: true },
    ]);
  });

  it('SPV Account dan OD melihat semua klien; OD tidak bisa membuka detail Laporan PDT', async () => {
    expect((await milikSaya(mk('ZML-SPV', 'Account', 'spv'))).map((r) => r.bolehBukaLaporan)).toEqual([true, true]);
    expect((await milikSaya(mk('ZML-OD', 'HR', 'staff', { od: true }))).map((r) => r.bolehBukaLaporan)).toEqual([false, false]);
  });

  it('staf Ads hanya melihat toko yang ditugaskan kepadanya; Lead dan SPV Ads melihat semua', async () => {
    const rows = await milikSaya(mk('ZML-ADV', 'Ads'));
    expect(rows.map((r) => [r.clientId, r.bolehBukaLaporan])).toEqual([['ZML-C1', true]]);
    expect(await milikSaya(mk('ZML-ADV2', 'Ads'))).toEqual([]);
    expect(await milikSaya(mk('ZML-X', 'Ads', 'lead'))).toHaveLength(2);
    expect(await milikSaya(mk('ZML-X', 'Ads', 'spv'))).toHaveLength(2);
  });

  it('divisi tanpa akses mendapat daftar kosong', async () => {
    expect(await daftarMonitoring(sql, mk('ZML-X', 'Finance'))).toEqual([]);
  });
});
