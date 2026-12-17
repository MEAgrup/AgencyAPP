/**
 * M22 Brand Deck — tes domain + DB (PRD §6.8): predikat izin, RLS per peran,
 * imutabilitas, alur publikasi + notifikasi, pemuat dengan tanggal potong
 * seragam, dan tes kecocokan dengan Laporan PDT (§6.8.6).
 *
 * Tes DB dilewati tanpa `DATABASE_URL`. Semua baris uji ber-prefix `ZBD`.
 */
import { branddeck as bdCore, permission } from '@cdps/core';
import { createClient, withClaims, type Sql } from '@cdps/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteRisetAwalFixtures, seedRisetAwalSelesai } from './__fixtures__/riset-awal';
import { denganIsianLengkap, fixtureKlienWellness } from '../../core/src/branddeck/klien-wellness.fixture';
import {
  ajukan, akhirSiklus, bacaDeck, bacaKiriman, buatDeck, bukaKembali, cabut, canBacaDeck, canLihatKepatuhan, canTerbitkanDeck, daftarKepatuhan,
  canTulisDeck, daftarDeck, kembalikan, MSG_FORBIDDEN, pratinjauDeck, rakitKiriman, renderKiriman, runTenggatTick, suntingNarasi,
  tanggalEfektif, terbitkan, tulisIsian,
} from './branddeck';
import { bacaLaporanPdt, rakitLaporanShopee } from './pdt';
import { bacaFaktaAds, bacaFaktaCreatorPeriode, bacaFaktaShopDaily } from './pdt-prefill';
import { createStrategi } from './strategi';
import * as clientPortal from './client-portal';

type Actor = permission.Actor;
const mk = (employeeId: string, division: string, level: 'staff' | 'lead' | 'spv', extra: { od?: boolean; director?: boolean } = {}): Actor => ({
  employeeId, role: permission.makeRole({ division, level, ...extra }),
});

const AM = mk('ZBD-AM', 'Account', 'staff');
const AM2 = mk('ZBD-AM2', 'Account', 'staff');
const LEAD = mk('ZBD-LEAD', 'Account', 'spv');
const LEAD_ADS = mk('ZBD-LEADADS', 'Ads', 'spv');
const OD = mk('ZBD-OD', 'HR', 'staff', { od: true });
const DIR = mk('ZBD-DIR', 'Management', 'lead', { director: true });
const SALES = mk('ZBD-SALES', 'Sales', 'staff');
const SALES2 = mk('ZBD-SALES2', 'Sales', 'staff');

// ---------------------------------------------------------------------------
// Predikat (tanpa DB)
// ---------------------------------------------------------------------------

describe('predikat izin (§2.10.3)', () => {
  const l = { ownerAm: 'ZBD-AM', salesPic: 'ZBD-SALES' };
  const kasus: [string, Actor, boolean, boolean, boolean][] = [
    // nama, aktor, tulis, terbitkan, baca
    ['AM pemilik', AM, true, false, true],
    ['AM lain', AM2, false, false, false],
    ['Lead Account', LEAD, true, true, true],
    ['Lead divisi lain', LEAD_ADS, false, false, false],
    ['OD', OD, false, false, true],
    ['Director', DIR, true, true, true],
    ['Sales PIC', SALES, false, false, true],
    ['Sales bukan PIC', SALES2, false, false, false],
  ];
  for (const [nama, a, tulis, terbit, baca] of kasus) {
    it(nama, () => {
      expect(canTulisDeck(a, l)).toBe(tulis);
      expect(canTerbitkanDeck(a)).toBe(terbit);
      expect(canBacaDeck(a, l)).toBe(baca);
    });
  }

  it('siklus 90 hari = mulai + 3 bulan − 1 hari; tanggal efektif = tanggal paling awal di bulan berjalan', () => {
    expect(akhirSiklus('2026-12-01')).toBe('2027-02-28');
    expect(tanggalEfektif('2026-11-25', ['2026-11-24', '2026-10-31'], '2026-11')).toBe('2026-11-24');
    expect(tanggalEfektif('2026-11-24', ['2026-11-25', null], '2026-11')).toBe('2026-11-24');
  });
});

// ---------------------------------------------------------------------------
// DB
// ---------------------------------------------------------------------------

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const CLIENT = 'ZBD-CLI-0001';
const SERVICE = 'ZBD-SVC-0001';
let contractId = '';
let strategiId = '';
let cpShopee = 0;

async function bersihkan(): Promise<void> {
  // Tabel brand_deck* append-only/beku: TRUNCATE melewati trigger baris (preseden
  // strategi.test.ts untuk strategi_version). Konfig TIDAK disentuh.
  await sql`truncate brand_deck_publikasi, brand_deck_narasi, brand_deck_isian, brand_deck_kiriman, brand_deck`;
  await sql`delete from pdt_fact_ads where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_fact_creator_period where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_fact_shop_daily where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_fact_sku_period where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_upload_batch where client_id = ${CLIENT}`;
  await sql`delete from pdt_sku_master where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from client_platforms where client_id = ${CLIENT}`;
  await sql`truncate strategi_version`;
  await sql`truncate strategi_share_access_log, strategi_share_token`;
  await sql`delete from strategi where client_id = ${CLIENT}`;
  await sql`delete from services where id = ${SERVICE}`;
  await sql`delete from contracts where client_id = ${CLIENT}`;
  await deleteRisetAwalFixtures(sql);
  await sql`delete from clients where id = ${CLIENT}`;
}

async function batch(periodeMulai: string, periodeSelesai: string): Promise<number> {
  const [r] = await sql<{ id: number }[]>`
    insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
      status, parser_versi, retensi_sampai, dibuat_oleh)
    values (${CLIENT}, ${cpShopee}, 'shopee', ${periodeMulai}::date, ${periodeSelesai}::date, 'verified', 1, '2099-01-01', 'ZBD-AM')
    returning id::int as id`;
  return r.id;
}

async function tokoHarian(batchId: number, dari: string, sampai: number, gmv: number): Promise<void> {
  const bulan = dari.slice(0, 7);
  for (let d = Number(dari.slice(8)); d <= sampai; d++) {
    const tgl = `${bulan}-${String(d).padStart(2, '0')}`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pembeli, pembeli_baru)
      values (${cpShopee}, ${tgl}::date, 'siap_dikirim', 'shopee', ${batchId}, 1, ${gmv}, 10, 1000, 8, 4)`;
  }
}

beforeAll(async () => {
  if (!sql) return;
  const emp = async (id: string, division: string, level: string): Promise<void> => {
    const jab = `ZBD-${division}-${level}`;
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${id}, ${id + '@mea.id'}, ${division}, ${jab}, true, 'ZBD-SEED') on conflict (employee_id) do nothing`;
    // Resolver `leadsOfDivision` (branddeck.diajukan) memetakan karyawan → peran lewat role_mappings.
    await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
      values (${division}, ${jab}, ${division}, ${level}, 'ZBD-SEED') on conflict (divisi, jabatan) do nothing`;
  };
  for (const [id, d, l] of [['ZBD-AM', 'Account', 'staff'], ['ZBD-AM2', 'Account', 'staff'], ['ZBD-LEAD', 'Account', 'lead'],
    ['ZBD-LEADADS', 'Ads', 'lead'], ['ZBD-OD', 'HR', 'staff'], ['ZBD-DIR', 'Management', 'lead'],
    ['ZBD-SALES', 'Sales', 'staff'], ['ZBD-SALES2', 'Sales', 'staff']] as const) await emp(id, d, l);
  await bersihkan();

  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, total_sales,
      sales_pic_id, commission_payment_pic_id, assigned_am_id, released_to_account_at, created_by)
    values (${CLIENT}, 'Rani', 'Toko ZBD', 'Bandung', 'https://shopee.co.id/zbd', 'Kesehatan', 0, 0, 0,
            'ZBD-SALES', 'ZBD-SALES', 'ZBD-AM', now(), 'ZBD-AM')`;
  await seedRisetAwalSelesai(sql, CLIENT);
  const [msv] = await sql<{ service_id: string; version_no: number }[]>`
    select service_id, version_no from master_service_versions where name = 'Ads Management' order by version_no desc limit 1`;
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name, standard_price,
      commission_rule, status, requires_strategy_plan, plan_tier, created_by)
    values (${SERVICE}, ${CLIENT}, ${msv.service_id}, ${msv.version_no}, 'Full Store Management', '40000000.00',
            '10%', '[Awaiting Onboarding]', true, 'plan_wajib', 'ZBD-AM')`;
  const st = await createStrategi(sql, AM, SERVICE, {
    durasiKontrakBulan: 6, tanggalMulaiKontrak: '2026-12-01', tanggalAkhirKontrak: '2027-05-31', tanggalMulaiSiklus: '2026-12-01',
  });
  strategiId = st.id;
  contractId = st.contractId;

  const [cp] = await sql<{ id: number }[]>`
    insert into client_platforms (client_id, platform, active, created_by)
    values (${CLIENT}, 'Shopee', true, 'ZBD-AM') returning id::int as id`;
  cpShopee = cp.id;

  // Oktober (bulan penuh): toko 31 hari, iklan, creator.
  const bOkt = await batch('2026-10-01', '2026-10-31');
  await tokoHarian(bOkt, '2026-10-01', 31, 1_000_000);
  await sql`
    insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tujuan)
    values (${cpShopee}, 'shopee_ads_cpc', 'KAMP-A', '2026-10-01', ${bOkt}, 1, '4000000.00', '30000000.00', 4000, 100000, 'lower'),
           (${cpShopee}, 'shopee_ads_search', 'Toko ZBD :: kata', '2026-10-01', ${bOkt}, 1, '1000000.00', '5000000.00', 1000, 20000, 'lower')`;
  await sql`
    insert into pdt_fact_creator_period (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv)
    values (${cpShopee}, '@a', '2026-10-01', ${bOkt}, 1, '2500000.00'),
           (${cpShopee}, '@b', '2026-10-01', ${bOkt}, 1, '800000.00'),
           (${cpShopee}, '@c', '2026-10-01', ${bOkt}, 1, '0.00')`;
  // November berjalan: toko s.d. 25, iklan s.d. 24 → toko dipotong ke 24.
  const bNovToko = await batch('2026-11-01', '2026-11-25');
  await tokoHarian(bNovToko, '2026-11-01', 25, 1_200_000);
  const bNovIklan = await batch('2026-11-01', '2026-11-24');
  await sql`
    insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tujuan)
    values (${cpShopee}, 'shopee_ads_cpc', 'KAMP-A', '2026-11-01', ${bNovIklan}, 1, '3600000.00', '24000000.00', 3600, 90000, 'lower')`;
});

afterAll(async () => {
  if (!sql) return;
  await bersihkan();
  await sql`delete from employees where employee_id like 'ZBD-%'`;
  await sql`delete from role_mappings where created_by = 'ZBD-SEED'`;
  await sql.end();
});

dDb('konfig (§5)', () => {
  it('seed v1 = KONFIG_V1 mesin', async () => {
    const [r] = await sql<{ nilai: unknown }[]>`select nilai from brand_deck_konfig where versi = 1`;
    expect(bdCore.parseKonfig(r.nilai)).toEqual(bdCore.KONFIG_V1);
  });
});

dDb('kecocokan PDT (§6.8.6) dan tanggal potong seragam', () => {
  let deckId = '';
  beforeAll(async () => {
    deckId = (await buatDeck(sql, AM, contractId)).deck.id;
  });

  it('buatDeck: BDK-YYYYMM-NNNN, siklus dari tanggal mulai Strategi; deck kedua = siklus berikutnya', async () => {
    const d = await bacaDeck(sql, AM, deckId);
    expect(d.deck.id).toMatch(/^BDK-\d{6}-\d{4}$/);
    expect([d.deck.periodeMulai, d.deck.periodeAkhir]).toEqual(['2026-12-01', '2027-02-28']);
    await expect(buatDeck(sql, AM2, contractId)).rejects.toThrow(MSG_FORBIDDEN);
  });

  it('angka deck bulan penuh = payload bacaLaporanPdt; pembaca prefill memberi Σ yang sama', async () => {
    const lap = await bacaLaporanPdt(sql, AM, cpShopee, '2026-10-01');
    const { payload } = await pratinjauDeck(sql, AM, deckId, 'penuh');
    const b1 = payload.slides.find((s) => s.kode === 'B1' && s.channel === 'shopee')!.data as Record<string, Record<string, Record<string, bdCore.Nilai>>>;
    const b2 = payload.slides.find((s) => s.kode === 'B2' && s.channel === 'shopee')!.data as Record<string, Record<string, Record<string, bdCore.Nilai>>>;
    expect(b1.tabel['2026-10'].gmv.nilai).toBe(lap.kpi.gmv);
    expect(b1.tabel['2026-10'].cvrToko.nilai).toBe(lap.kpi.cvr);
    expect(b2.iklan['2026-10'].biaya.nilai).toBe(lap.iklan!.biaya);
    expect(b1.affiliate['2026-10'].creatorBeromzet.nilai).toBe(lap.afiliasi!.produktif);

    const toko = await bacaFaktaShopDaily(sql, cpShopee, '2026-10-01', 'siap_dikirim');
    expect(toko!.gmv).toBe(lap.kpi.gmv);
    const kreator = await bacaFaktaCreatorPeriode(sql, cpShopee, '2026-10-01');
    expect(kreator.reduce((a, k) => a + (k.gmv ?? 0), 0)).toBe(lap.afiliasi!.gmv);
    expect(kreator.filter((k) => (k.gmv ?? 0) > 0)).toHaveLength(lap.afiliasi!.produktif);
    const ads = await bacaFaktaAds(sql, cpShopee, '2026-10-01', ['shopee_ads_cpc', 'shopee_ads_search', 'shopee_ads_live']);
    expect(ads.reduce((a, r) => a + r.biaya, 0)).toBe(lap.iklan!.biaya);
  });

  it('bulan berjalan: toko s.d. 25 dipotong ke 24 (tanggal iklan), rata-rata harian dari 24 hari', async () => {
    const { payload } = await pratinjauDeck(sql, AM, deckId, 'penuh');
    expect(payload.meta.tanggalPotong.shopee).toEqual({ toko: '2026-11-24', iklan: '2026-11-24', affiliate: '2026-10-31' });
    const b1 = payload.slides.find((s) => s.kode === 'B1' && s.channel === 'shopee')!.data as Record<string, Record<string, Record<string, bdCore.Nilai>>>;
    expect(b1.tabel['2026-11'].gmv.nilai).toBe(24 * 1_200_000);
    expect(payload.meta.strukturVarian.filter((v) => v.startsWith('toko_belum_dipotong'))).toEqual([]);
    expect(payload.qc.filter((q) => q.id === 'QC-2' && q.hasil === 'gagal')).toEqual([]);
  });

  it('fakta dari batch DITOLAK tidak pernah terbaca Brand Deck (muatChannelPdt/kpiTerpotong/iklan, 2026-12-11)', async () => {
    const [r] = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, alasan_ditolak, parser_versi, retensi_sampai, dibuat_oleh)
      values (${CLIENT}, ${cpShopee}, 'shopee', '2026-11-01', '2026-11-30', 'ditolak', '[uji ditolak]', 1, '2099-01-01', 'ZBD-AM')
      returning id::int as id`;
    // Tanggal 26..30 HANYA ada di batch ditolak; tanggal 1..24 DITIMPA batch ditolak (upsert per tanggal
    // memindah batch_id) — keduanya harus hilang dari deck, bukan terbaca dengan gmv 99 juta.
    for (let d = 1; d <= 30; d++) {
      const tgl = `2026-11-${String(d).padStart(2, '0')}`;
      if (d <= 25) {
        await sql`update pdt_fact_shop_daily set batch_id = ${r.id}, gmv = 99000000
          where client_platform_id = ${cpShopee} and tanggal = ${tgl}::date and basis = 'siap_dikirim' and tanggal > '2026-11-20'`;
      } else {
        await sql`insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pembeli, pembeli_baru)
          values (${cpShopee}, ${tgl}::date, 'siap_dikirim', 'shopee', ${r.id}, 1, 99000000, 10, 1000, 8, 4)`;
      }
    }
    await sql`insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tujuan)
      values (${cpShopee}, 'shopee_ads_cpc', 'KAMP-DITOLAK', '2026-11-01', ${r.id}, 1, '99000000.00', '1.00', 1, 1, 'lower')`;
    try {
      const { payload } = await pratinjauDeck(sql, AM, deckId, 'penuh');
      // max(tanggal) toko dari batch verified = 20 (21..25 dipindah ke batch ditolak) — 26..30 tidak terbaca.
      expect(payload.meta.tanggalPotong.shopee?.toko).toBe('2026-11-20');
      const b1 = payload.slides.find((x) => x.kode === 'B1' && x.channel === 'shopee')!.data as Record<string, Record<string, Record<string, bdCore.Nilai>>>;
      expect(b1.tabel['2026-11'].gmv.nilai).toBe(20 * 1_200_000);
      // Pembaca prefill juga hanya batch verified.
      const toko = await bacaFaktaShopDaily(sql, cpShopee, '2026-11-01', 'siap_dikirim');
      expect(toko!.gmv).toBe(20 * 1_200_000);
      const ads = await bacaFaktaAds(sql, cpShopee, '2026-11-01', ['shopee_ads_cpc']);
      expect(ads.some((a) => a.kampanyeId === 'KAMP-DITOLAK')).toBe(false);
    } finally {
      await sql`delete from pdt_fact_ads where batch_id = ${r.id}`;
      await sql`delete from pdt_fact_shop_daily where batch_id = ${r.id} and tanggal > '2026-11-25'`;
      const bNovToko = await sql<{ id: number }[]>`select id::int as id from pdt_upload_batch
        where client_id = ${CLIENT} and periode_mulai = '2026-11-01' and periode_selesai = '2026-11-25'`;
      await sql`update pdt_fact_shop_daily set batch_id = ${bNovToko[0].id}, gmv = 1200000 where batch_id = ${r.id}`;
      await sql`delete from pdt_upload_batch where id = ${r.id}`;
    }
  });

  it('K13: perakit tanpa menulis kuadran = payload yang sama dengan perilaku bawaan bila kuadran sudah tersimpan', async () => {
    await sql`insert into pdt_sku_master (client_platform_id, platform_product_id) values (${cpShopee}, 'P-1'), (${cpShopee}, 'P-2')`;
    const [bOkt] = await sql<{ id: number }[]>`select id::int as id from pdt_upload_batch where client_id = ${CLIENT} and periode_mulai = '2026-10-01'`;
    await sql`
      insert into pdt_fact_sku_period (client_platform_id, sku_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, pesanan, pengunjung)
      select ${cpShopee}, null, m.platform_product_id, '2026-10-01', 'siap_dikirim', ${bOkt.id}, 1, v.gmv, v.pesanan, v.pengunjung
        from pdt_sku_master m
        join (values ('P-1', 9000000::numeric, 90, 1500), ('P-2', 1000000::numeric, 5, 4000)) v(ppid, gmv, pesanan, pengunjung)
          on v.ppid = m.platform_product_id
       where m.client_platform_id = ${cpShopee}`;
    const now = new Date('2026-11-26T03:00:00Z');
    // Rakitan bawaan pertama MENULIS kuadran. Catatan: di perakit Shopee,
    // `bacaProdukShopee` berjalan paralel dengan penulisan kuadran, jadi rakitan
    // pertama bisa membaca kuadran lama (bug di luar cakupan M22, dilaporkan).
    // Perbandingan K13 memakai rakitan bawaan SESUDAH kuadran tersimpan.
    await rakitLaporanShopee(sql, cpShopee, '2026-10-01', now);
    const bawaan = await rakitLaporanShopee(sql, cpShopee, '2026-10-01', now);
    const kuadran = await sql<{ kuadran: string | null }[]>`
      select kuadran from pdt_fact_sku_period where client_platform_id = ${cpShopee} order by platform_product_id`;
    expect(kuadran.every((k) => k.kuadran !== null)).toBe(true);
    const tanpaTulis = await rakitLaporanShopee(sql, cpShopee, '2026-10-01', now, { tulisKuadran: false });
    expect(tanpaTulis).toEqual(bawaan);
  });

  it('pratinjau tidak menyimpan apa pun', async () => {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from brand_deck_kiriman where deck_id = ${deckId}`;
    expect(n).toBe(0);
  });
});

dDb('kiriman, narasi, publikasi, izin, RLS, imutabilitas', () => {
  let deckId = '';
  let kid = 0;
  let kidLolos = 0;

  beforeAll(async () => {
    const deckRows = await sql<{ id: string }[]>`select id from brand_deck where contract_id = ${contractId} order by periode_mulai limit 1`;
    deckId = deckRows[0]?.id ?? (await buatDeck(sql, AM, contractId)).deck.id;
    kid = (await rakitKiriman(sql, AM, deckId, 'penuh')).kiriman.id;

    // Kiriman kedua dengan payload yang lolos QC (fixture mesin §7, data lengkap,
    // Strategi Aktif) — dipakai menguji alur publikasi tanpa bergantung pada
    // kelengkapan data PDT uji di atas.
    const f = denganIsianLengkap(fixtureKlienWellness());
    f.deckId = deckId;
    f.strategi.status = 'Aktif';
    f.strategi.target = f.strategi.target.filter((t) => t.metrik !== 'pengunjung');
    for (const b of f.pdt.tiktok!.bulan) {
      if (b.gmvTokopedia === null) continue;
      b.pengunjungTokopedia = Math.round(b.gmvTokopedia / 150);
      b.pesananTokopedia = Math.round(b.gmvTokopedia / 90_000);
    }
    for (const b of f.pdt.shopee!.bulan) {
      b.pembeli = b.pembeli ?? Math.round((b.pesanan ?? 0) * 0.9);
      b.pembeliBaru = b.pembeliBaru ?? Math.round((b.pembeli ?? 0) * 0.5);
      b.cvr = b.cvr ?? (b.pengunjung ? Math.round((b.pembeli / b.pengunjung) * 100_000) / 100_000 : null);
      b.creatorGmv = b.creatorGmv ?? Array.from({ length: 300 }, () => 200_000);
    }
    const { payload, narasi } = bdCore.rakitBrandDeck(f);
    expect(bdCore.jumlahGagal(payload.qc)).toBe(0);
    const [k] = await sql<{ id: number }[]>`
      insert into brand_deck_kiriman (deck_id, jenis, strategi_id, strategi_versi_no, payload, payload_schema, mesin_versi,
        konfig_versi, tanggal_potong, qc, qc_gagal, dirakit_oleh)
      values (${deckId}, 'penuh', ${strategiId}, 1, ${sql.json(payload as never)}, ${payload.schema}, ${payload.meta.mesinVersi},
        1, ${sql.json(payload.meta.tanggalPotong as never)}, ${sql.json(payload.qc as never)}, 0, 'ZBD-AM')
      returning id::int as id`;
    kidLolos = k.id;
    await sql`insert into brand_deck_narasi (kiriman_id, revisi, sumber, slot, ditulis_oleh) values (${kidLolos}, 0, 'mesin', ${sql.json(narasi)}, 'ZBD-AM')`;
    await sql`insert into brand_deck_publikasi (kiriman_id, status, created_by) values (${kidLolos}, '[Draf]', 'ZBD-AM')`;
  });

  it('rakitKiriman: payload beku, narasi revisi 0 mesin, publikasi [Draf], qc_gagal tersimpan', async () => {
    const d = await bacaKiriman(sql, AM, kid);
    expect(d.kiriman.publikasi.status).toBe('[Draf]');
    expect(d.narasiTerbaru.revisi).toBe(0);
    expect(d.narasiTerbaru.sumber).toBe('mesin');
    expect(d.payload.schema).toBe('cdps.branddeck.v1');
    expect(d.kiriman.qcGagal).toBe(bdCore.jumlahGagal(d.payload.qc));
    expect(d.kiriman.strategiId).toBe(strategiId);
  });

  it('ajukan ditolak bila QC gagal (Strategi Draft → QC-14)', async () => {
    await expect(ajukan(sql, AM, kid)).rejects.toThrow(bdCore.MSG_QC_GAGAL);
  });

  it('tulis/baca per peran: AM lain, Lead Ads, Sales non-PIC ditolak; Sales PIC dan OD hanya baca', async () => {
    await expect(bacaKiriman(sql, AM2, kid)).rejects.toThrow(MSG_FORBIDDEN);
    await expect(bacaKiriman(sql, LEAD_ADS, kid)).rejects.toThrow(MSG_FORBIDDEN);
    await expect(bacaKiriman(sql, SALES2, kid)).rejects.toThrow(MSG_FORBIDDEN);
    expect((await bacaKiriman(sql, SALES, kid)).bolehTulis).toBe(false);
    expect((await bacaKiriman(sql, OD, kid)).bolehTulis).toBe(false);
    await expect(suntingNarasi(sql, SALES, kid, { 'T.arah': 'x' })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(suntingNarasi(sql, OD, kid, { 'T.arah': 'x' })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(tulisIsian(sql, AM2, deckId, { kunci: 'pesan_utama', nilai: 'x' })).rejects.toThrow(MSG_FORBIDDEN);
    expect((await daftarDeck(sql, SALES, CLIENT)).length).toBeGreaterThan(0);
  });

  it('renderKiriman: izin = canBacaDeck, mode wajib klien|internal, Draf memakai narasi terbaru', async () => {
    await expect(renderKiriman(sql, AM2, kid, 'klien')).rejects.toThrow(MSG_FORBIDDEN);
    await expect(renderKiriman(sql, SALES2, kid, 'internal')).rejects.toThrow(MSG_FORBIDDEN);
    await expect(renderKiriman(sql, AM, kid, 'semua')).rejects.toThrow(bdCore.MSG_INCOMPLETE);
    await expect(renderKiriman(sql, AM, 999_999_999, 'klien')).rejects.toThrow(bdCore.MSG_KIRIMAN_NOT_FOUND);
    const r = await renderKiriman(sql, OD, kid, 'klien');
    expect(r.pratinjau).toBe(true);
    expect(r.html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(bdCore.cariIstilahInternal(r.html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' '))).toEqual([]);
  });

  it('isian: kunci dikenal, append-only, terbaru yang dipakai', async () => {
    await expect(tulisIsian(sql, AM, deckId, { kunci: 'bukan', nilai: 'x' })).rejects.toThrow(bdCore.MSG_ISIAN_KUNCI);
    await tulisIsian(sql, AM, deckId, { kunci: 'pesan_utama', nilai: 'Tidur nyenyak tanpa obat' });
    await tulisIsian(sql, AM, deckId, { kunci: 'pesan_utama', nilai: 'Tidur nyenyak, alami' });
    const d = await bacaDeck(sql, AM, deckId);
    expect(d.isian.filter((i) => i.kunci === 'pesan_utama').map((i) => i.nilai)).toEqual(['Tidur nyenyak, alami']);
  });

  it('isian terstruktur: teks bebas ditolak, channel dijaga, nilai disimpan dalam bentuk kanonik', async () => {
    await expect(tulisIsian(sql, AM, deckId, { kunci: 'persona', nilai: 'Ibu-ibu suka arisan' }))
      .rejects.toThrow(/^\[isian Kelompok pembeli \(persona\) tidak sah: /);
    await expect(tulisIsian(sql, AM, deckId, { kunci: 'posisi_gmv_kategori', channel: null, nilai: { tanggal: '2026-12-16', sumber: 'x', peringkat: [{ toko: 'A', posisi: 1 }] } }))
      .rejects.toThrow(bdCore.MSG_ISIAN_CHANNEL_WAJIB);
    await expect(tulisIsian(sql, AM, deckId, { kunci: 'persona', channel: 'shopee', nilai: [{ kelompok: 'A', usia: '20', kota: 'B', pemicu: 'C' }] }))
      .rejects.toThrow(bdCore.MSG_ISIAN_TANPA_CHANNEL);
    const p = await tulisIsian(sql, AM, deckId, { kunci: 'persona', nilai: [{ kelompok: ' Muslimah muda ', usia: '20–28', kota: 'Makassar', pemicu: 'Pesta' }, { kelompok: '', usia: '', kota: '', pemicu: '' }] });
    expect(p.nilai).toEqual([{ kelompok: 'Muslimah muda', usia: '20–28', kota: 'Makassar', pemicu: 'Pesta' }]);
    const d = await bacaDeck(sql, AM, deckId);
    expect(d.isian.find((i) => i.kunci === 'persona')?.nilai).toEqual(p.nilai);
  });

  it('tanggal kewajiban: hanya kunci kewajiban Strategi aktif yang diterima; daftar kewajiban tanpa ID mentah di label', async () => {
    const d = await bacaDeck(sql, AM, deckId);
    for (const k of d.kewajibanTanggal) {
      expect(k.kunci).toMatch(/^(a14|e12):/);
      expect(k.label).not.toMatch(/_/);
    }
    await expect(tulisIsian(sql, AM, deckId, { kunci: 'tanggal_kewajiban', nilai: [{ kunci: 'a14:tidak_ada_di_strategi', tanggal: '2026-12-20' }] }))
      .rejects.toThrow(/\[isian Tanggal kewajiban klien tidak sah: /);
    if (d.kewajibanTanggal.length > 0) {
      const k = d.kewajibanTanggal[0];
      const r = await tulisIsian(sql, AM, deckId, { kunci: 'tanggal_kewajiban', nilai: [{ kunci: k.kunci, tanggal: '2026-12-20' }] });
      expect(r.nilai).toEqual([{ kunci: k.kunci, tanggal: '2026-12-20' }]);
    }
  });

  it('pilihan produk formulir lini produk dari PDT bulan terakhir', async () => {
    const d = await bacaDeck(sql, AM, deckId);
    const ids = d.skuPilihan.filter((s) => s.channel === 'shopee').map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['P-1', 'P-2']));
    expect(d.skuPilihan.find((s) => s.id === 'P-1')?.punyaIdPlatform).toBe(true);
  });

  it('A4 harga per satuan "Toko Anda": pesanan per SKU dari PDT terbawa ke perakit', async () => {
    const { payload } = await pratinjauDeck(sql, AM, deckId, 'penuh');
    const a3 = payload.slides.find((s) => s.kode === 'A3')?.data as { sku?: Record<string, bdCore.Nilai>[] } | undefined;
    // Baris "Toko Anda" ada di data kompetitor: A4 (satu slide) atau A4b (brand baru, dua slide).
    const tokoSendiri = payload.slides
      .filter((s) => s.kode === 'A4' || s.kode === 'A4b')
      .map((s) => (s.data as { tokoSendiri?: Record<string, bdCore.Nilai> }).tokoSendiri)
      .find((t) => t !== undefined);
    expect(tokoSendiri).toBeDefined();
    const p1 = a3?.sku?.find((r) => bdCore.isNilai(r.nama) && r.nama.nilai === 'P-1');
    if (p1 && p1.peran.nilai === 'Pahlawan') {
      // P-1: GMV 9.000.000 ÷ 90 pesanan (fixture di atas)
      expect(tokoSendiri?.hargaPahlawan?.nilai).toBe(100_000);
    }
  });

  it('suntingNarasi: slot tak dikenal ditolak; revisi baru sumber am', async () => {
    await expect(suntingNarasi(sql, AM, kidLolos, { 'X.tidak_ada': 'a' })).rejects.toThrow(bdCore.MSG_NARASI_SLOT);
    const r = await suntingNarasi(sql, AM, kidLolos, { 'T.arah': 'Fokus Shopee dulu.' });
    expect([r.revisi, r.sumber, r.slot['T.arah']]).toEqual([1, 'am', 'Fokus Shopee dulu.']);
  });

  it('alur publikasi: ajukan → kembalikan (alasan wajib) → ajukan → terbitkan → cabut → buka kembali, dengan notifikasi', async () => {
    const a = await ajukan(sql, AM, kidLolos);
    expect(a.kiriman.publikasi.status).toBe('[Diajukan]');
    expect(a.kiriman.publikasi.narasiRevisi).toBe(1);
    await expect(suntingNarasi(sql, AM, kidLolos, { 'T.arah': 'y' })).rejects.toThrow(bdCore.MSG_NARASI_BUKAN_DRAF);
    await expect(terbitkan(sql, AM, kidLolos)).rejects.toThrow(MSG_FORBIDDEN); // AM tidak menyetujui deck sendiri
    await expect(kembalikan(sql, LEAD, kidLolos, ' ')).rejects.toThrow(bdCore.MSG_ALASAN_WAJIB);
    expect((await kembalikan(sql, LEAD, kidLolos, 'Tesis terlalu panjang')).kiriman.publikasi.status).toBe('[Draf]');
    await ajukan(sql, AM, kidLolos);
    const pra = await renderKiriman(sql, AM, kidLolos, 'klien');
    expect(pra.pratinjau).toBe(true);
    expect(pra.html).toContain(bdCore.PITA_PRATINJAU);
    expect(pra.namaBerkas).toMatch(/-PRATINJAU\.html$/);
    const t = await terbitkan(sql, LEAD, kidLolos);
    expect(t.kiriman.publikasi.status).toBe('[Terbit]');
    // Terbit: render klien tanpa pita, narasi = revisi terpaku (suntingan AM revisi 1).
    const terbit = await renderKiriman(sql, SALES, kidLolos, 'klien');
    expect(terbit.pratinjau).toBe(false);
    expect(terbit.html).not.toContain(bdCore.PITA_PRATINJAU);
    expect(terbit.html).toContain('Fokus Shopee dulu.');
    expect(terbit.namaBerkas).toMatch(/^BrandDeck-Wellness-A-\d{8}\.html$/);
    const internal = await renderKiriman(sql, LEAD, kidLolos, 'internal');
    expect(internal.html).toContain(bdCore.PITA_INTERNAL);
    expect(internal.pratinjau).toBe(false);
    expect(t.kiriman.publikasi.diterbitkanOleh).toBe('ZBD-LEAD');
    await expect(cabut(sql, AM, kidLolos, '')).rejects.toThrow(bdCore.MSG_ALASAN_WAJIB);
    expect((await cabut(sql, AM, kidLolos, 'Angka iklan dikoreksi')).kiriman.publikasi.status).toBe('[Dicabut]');
    expect((await bukaKembali(sql, AM, kidLolos)).kiriman.publikasi.status).toBe('[Draf]');

    const ev = await sql<{ event_type: string }[]>`
      select event_type from notifications where entity_id = ${String(kidLolos)} and event_type like 'branddeck.%' order by id`;
    expect(new Set(ev.map((e) => e.event_type))).toEqual(new Set(['branddeck.diajukan', 'branddeck.dikembalikan', 'branddeck.terbit']));
    const audit = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_type = 'brand_deck_publikasi' and entity_id = ${String(kidLolos)}`;
    expect(audit[0].n).toBeGreaterThanOrEqual(6);
  });

  it('transisi tidak sah diblok sm_transition ([Draf] → [Terbit])', async () => {
    await expect(terbitkan(sql, LEAD, kidLolos)).rejects.toThrow();
  });

  it('portal klien (Fase 5): hanya deck penuh [Terbit] klien sendiri, mode klien, dan pembukaan tercatat untuk AM', async () => {
    const kontak = { employeeId: 'ZBD-KONTAK', clientContactId: 'ZBD-KONTAK', clientId: CLIENT, role: permission.makeRole({}) };
    const lain = { employeeId: 'ZBD-KONTAK2', clientContactId: 'ZBD-KONTAK2', clientId: 'ZBD-CLI-LAIN', role: permission.makeRole({}) };
    // [Draf] belum tampil.
    expect((await clientPortal.listBrandDecks(sql, kontak)).map((r) => r.kirimanId)).not.toContain(kidLolos);
    await expect(clientPortal.brandDeckHtml(sql, kontak, kidLolos)).rejects.toThrow(clientPortal.MSG_BRAND_DECK_NOT_FOUND);

    await ajukan(sql, AM, kidLolos);
    await terbitkan(sql, LEAD, kidLolos);
    const daftar = await clientPortal.listBrandDecks(sql, kontak);
    expect(daftar.map((r) => r.kirimanId)).toEqual([kidLolos]); // kid pertama (Draf, QC gagal) tidak tampil
    expect(daftar[0].diterbitkanPada).not.toBeNull();
    const html = await clientPortal.brandDeckHtml(sql, kontak, kidLolos);
    expect(html).not.toContain(bdCore.PITA_PRATINJAU);
    expect(html).not.toContain(bdCore.PITA_INTERNAL);
    expect(html).toContain('Fokus Shopee dulu.'); // revisi narasi terpaku
    // Tes kebocoran jalur portal (M22-PORTAL butir 5): sama dengan §6.8.2 core.
    const markup = html.replace(/<style[\s\S]*?<\/style>/g, '');
    const teks = markup.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(bdCore.cariIstilahInternal(teks)).toEqual([]);
    expect(markup).not.toContain('class="lencana');
    expect(markup).not.toContain('panel-internal');
    expect(html).not.toMatch(/pdt_kiriman|pdt_fakta|strategi:|isian:|konfig:|rumus:/);
    expect(html).not.toContain(deckId);
    // Klien lain: tidak terlihat, tidak bisa dibuka dengan menebak id.
    expect(await clientPortal.listBrandDecks(sql, lain)).toEqual([]);
    await expect(clientPortal.brandDeckHtml(sql, lain, kidLolos)).rejects.toThrow(clientPortal.MSG_BRAND_DECK_NOT_FOUND);
    // Aktor internal ditolak lapisan portal.
    await expect(clientPortal.listBrandDecks(sql, AM)).rejects.toThrow();

    // Catatan dibuka: null sebelum dibuka, lalu agregat log akses.
    expect((await bacaKiriman(sql, AM, kidLolos)).dibukaKlien).toBeNull();
    const scope = clientPortal.contactScope(kontak);
    await clientPortal.logAccess(sql, scope, clientPortal.AKSI_BUKA_BRAND_DECK, String(kidLolos));
    await clientPortal.logAccess(sql, scope, clientPortal.AKSI_BUKA_BRAND_DECK, String(kidLolos));
    const dibuka = (await bacaKiriman(sql, SALES, kidLolos)).dibukaKlien;
    expect(dibuka).not.toBeNull();
    expect(dibuka!.jumlah).toBe(2);
    expect(dibuka!.jumlahKontak).toBe(1);
    expect(dibuka!.pertama <= dibuka!.terakhir).toBe(true);

    // Dicabut: hilang dari portal.
    await cabut(sql, AM, kidLolos, 'uji portal');
    expect((await clientPortal.listBrandDecks(sql, kontak)).map((r) => r.kirimanId)).not.toContain(kidLolos);
    await bukaKembali(sql, AM, kidLolos);
  });

  it('kepatuhan Brand Analysis (Fase 5): kewajiban per siklus, tenggat 14 hari, status, izin per peran', async () => {
    // Strategi kontrak ini Draft di fixture → nol kewajiban.
    const sebelum = await daftarKepatuhan(sql, LEAD, new Date('2027-01-10T05:00:00Z'));
    expect(sebelum.filter((r) => r.clientId === CLIENT)).toEqual([]);

    // Strategi pernah Aktif (transisi tercatat di audit_log) → wajib.
    await sql`
      insert into audit_log (entity_type, entity_id, actor_employee_id, action, before_json, after_json, created_by)
      values ('strategi', ${strategiId}, 'ZBD-LEAD', 'transition:Diajukan->Aktif', '{"status":"Diajukan"}'::jsonb,
              '{"status":"Aktif"}'::jsonb, 'ZBD-LEAD')`;
    const hariIni = (await sql<{ t: string }[]>`select (now() at time zone 'Asia/Jakarta')::date::text as t`)[0].t;

    // 10 Jan 2027: siklus 1 (mulai 1 Des 2026) sudah berjalan; siklus 2 belum.
    const jan = (await daftarKepatuhan(sql, LEAD, new Date('2027-01-10T05:00:00Z'))).filter((r) => r.clientId === CLIENT);
    expect(jan.map((r) => r.siklusKe)).toEqual([1]);
    const s1 = jan[0];
    expect(s1.siklusMulai).toBe('2026-12-01');
    expect(s1.siklusAkhir).toBe('2027-02-28');
    expect(s1.amId).toBe('ZBD-AM');
    const titik = hariIni > '2026-12-01' ? hariIni : '2026-12-01';
    const d = new Date(`${titik}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 14);
    expect(s1.tenggat).toBe(d.toISOString().slice(0, 10)); // 14 hari setelah yang lebih akhir: siklus mulai / Strategi Aktif
    expect(s1.terbitPertama).not.toBeNull(); // kidLolos pernah [Terbit] (uji portal) → transisi Terbit pertama
    expect(s1.status).toBe('tepat_waktu');

    // 1 Apr 2027: siklus 2 (mulai 1 Mar 2027) lewat tenggat tanpa deck terbit.
    const apr = (await daftarKepatuhan(sql, LEAD, new Date('2027-04-01T05:00:00Z'))).filter((r) => r.clientId === CLIENT);
    expect(apr.map((r) => [r.siklusKe, r.status])).toEqual([[2, 'lewat_tenggat'], [1, 'tepat_waktu']]);

    // Izin: AM pemilik melihat; AM lain tidak; Lead/OD/Director semua; Sales & divisi lain ditolak.
    expect((await daftarKepatuhan(sql, AM, new Date('2027-04-01T05:00:00Z'))).filter((r) => r.clientId === CLIENT)).toHaveLength(2);
    expect((await daftarKepatuhan(sql, AM2, new Date('2027-04-01T05:00:00Z'))).filter((r) => r.clientId === CLIENT)).toHaveLength(0);
    expect((await daftarKepatuhan(sql, OD, new Date('2027-04-01T05:00:00Z'))).filter((r) => r.clientId === CLIENT)).toHaveLength(2);
    expect((await daftarKepatuhan(sql, DIR, new Date('2027-04-01T05:00:00Z'))).filter((r) => r.clientId === CLIENT)).toHaveLength(2);
    expect(canLihatKepatuhan(SALES)).toBe(false);
    expect(canLihatKepatuhan(LEAD_ADS)).toBe(false);
    await expect(daftarKepatuhan(sql, SALES)).rejects.toThrow(MSG_FORBIDDEN);
    await expect(daftarKepatuhan(sql, LEAD_ADS)).rejects.toThrow(MSG_FORBIDDEN);

    // Fungsi daftar tidak bisa dipanggil langsung oleh authenticated (hanya koneksi server).
    const klaim = JSON.stringify({ app_metadata: { employee_id: 'ZBD-AM', division: 'Account', level: 'staff', od: false, director: false } });
    await expect(withClaims(sql, klaim, (tx) => tx`select * from private.brand_deck_kewajiban_semua(current_date)`)).rejects.toThrow();

    // Komponen skor AM: kewajiban bertenggat di periode DAN sudah lewat; tepat waktu / total.
    const [skor] = await sql<{ total: string; ontime: string }[]>`
      select total, ontime from private.am_brand_deck_discipline('ZBD-AM', ${s1.tenggat}::date, ${s1.tenggat}::date)`;
    const sudahLewat = s1.tenggat < hariIni;
    expect(Number(skor.total)).toBe(sudahLewat ? 1 : 0);
    expect(Number(skor.ontime)).toBe(sudahLewat ? 1 : 0);
    const [lain] = await sql<{ total: string }[]>`
      select total from private.am_brand_deck_discipline('ZBD-AM2', '2026-01-01'::date, '2027-12-31'::date)`;
    expect(Number(lain.total)).toBe(0);
  });

  it('notifikasi tenggat (Fase 6): H-3 ke AM, lewat tenggat ke AM + Lead Account, sekali per kewajiban', async () => {
    // Bergantung pada uji kepatuhan di atas: Strategi sudah Aktif; siklus 1 tepat waktu,
    // siklus 2 (mulai 1 Mar 2027, tenggat 15 Mar 2027) belum punya deck.
    const entitas = (siklus: number): string => `${contractId}:${siklus}`;
    const penerima = async (ev: string, siklus: number): Promise<string[]> =>
      (await sql<{ r: string }[]>`
        select recipient_employee_id as r from notifications
         where entity_type = 'brand_deck_kewajiban' and entity_id = ${entitas(siklus)} and event_type = ${ev}
         order by 1`).map((x) => x.r);

    // 11 Mar 2027 (H-4): belum ada pengingat untuk siklus 2.
    await runTenggatTick(sql, new Date('2027-03-11T01:00:00Z'));
    expect(await penerima('branddeck.tenggat_mendekat', 2)).toEqual([]);

    // 12 Mar 2027 (H-3): pengingat ke AM pemilik saja.
    const h3 = await runTenggatTick(sql, new Date('2027-03-12T01:00:00Z'));
    expect(h3.tenggatMendekat).toBeGreaterThanOrEqual(1);
    expect(await penerima('branddeck.tenggat_mendekat', 2)).toEqual(['ZBD-AM']);
    // Hari berikutnya masih dalam jendela, tapi sudah dikirim → tidak dikirim ulang.
    await runTenggatTick(sql, new Date('2027-03-13T01:00:00Z'));
    expect(await penerima('branddeck.tenggat_mendekat', 2)).toEqual(['ZBD-AM']);

    // 16 Mar 2027 (tenggat 15 Mar lewat): AM + Lead Account; Lead Ads tidak.
    await runTenggatTick(sql, new Date('2027-03-16T01:00:00Z'));
    const lewat = await penerima('branddeck.lewat_tenggat', 2);
    expect(lewat).toContain('ZBD-AM');
    expect(lewat).toContain('ZBD-LEAD');
    expect(lewat).not.toContain('ZBD-LEADADS');
    expect(lewat).not.toContain('ZBD-AM2');

    // Idempoten: lintasan kedua di hari lain tidak menambah apa pun.
    const n = lewat.length;
    const ulang = await runTenggatTick(sql, new Date('2027-03-20T01:00:00Z'));
    expect(ulang).toEqual({ tenggatMendekat: 0, lewatTenggat: 0 });
    expect(await penerima('branddeck.lewat_tenggat', 2)).toHaveLength(n);

    // Siklus 1 terbit tepat waktu → tidak pernah diberi tahu.
    expect(await penerima('branddeck.tenggat_mendekat', 1)).toEqual([]);
    expect(await penerima('branddeck.lewat_tenggat', 1)).toEqual([]);

    // Deep link ke layar Kepatuhan; aktornya SISTEM.
    const [baris] = await sql<{ deep_link: string; actor_employee_id: string }[]>`
      select deep_link, actor_employee_id from notifications
       where entity_type = 'brand_deck_kewajiban' and entity_id = ${entitas(2)} limit 1`;
    expect(baris).toEqual({ deep_link: '/account/brand-deck/kepatuhan', actor_employee_id: 'SISTEM' });

    // Job tidak bisa dipanggil authenticated.
    const klaim = JSON.stringify({ app_metadata: { employee_id: 'ZBD-AM', division: 'Account', level: 'staff', od: false, director: false } });
    await expect(withClaims(sql, klaim, (tx) => tx`select brand_deck_tenggat_tick()`)).rejects.toThrow();
  });

  it('imutabilitas: UPDATE/DELETE kiriman, narasi, isian, konfig ditolak', async () => {
    await expect(sql`update brand_deck_kiriman set qc_gagal = 99 where id = ${kid}`).rejects.toThrow();
    await expect(sql`delete from brand_deck_kiriman where id = ${kid}`).rejects.toThrow();
    await expect(sql`update brand_deck_narasi set slot = '{}'::jsonb where kiriman_id = ${kid}`).rejects.toThrow();
    await expect(sql`delete from brand_deck_narasi where kiriman_id = ${kid}`).rejects.toThrow();
    await expect(sql`update brand_deck_isian set nilai = '"x"'::jsonb where deck_id = ${deckId}`).rejects.toThrow();
    await expect(sql`delete from brand_deck_isian where deck_id = ${deckId}`).rejects.toThrow();
    await expect(sql`update brand_deck_konfig set catatan = 'x' where versi = 1`).rejects.toThrow();
    await expect(sql`delete from brand_deck_konfig where versi = 1`).rejects.toThrow();
  });

  it('CHECK: status [Dicabut] tanpa alasan dan paku narasi kosong saat [Diajukan] ditolak skema', async () => {
    await expect(sql`update brand_deck_publikasi set status = '[Diajukan]', narasi_revisi = null where kiriman_id = ${kid}`).rejects.toThrow();
    await expect(sql`update brand_deck_publikasi set status = '[Dicabut]', alasan_cabut = null where kiriman_id = ${kid}`).rejects.toThrow();
  });

  // RLS — satu kasus per peran, klaim kosong = tolak (§6.4).
  const claims = (o: { employeeId?: string; division?: string; level?: string; od?: boolean; director?: boolean }): string =>
    JSON.stringify({ app_metadata: { employee_id: o.employeeId ?? '', division: o.division ?? '', level: o.level ?? '', od: o.od ?? false, director: o.director ?? false } });
  const terlihat = async (c: string): Promise<number[]> => withClaims(sql, c, async (tx) => {
    const n = async (q: Promise<{ n: number }[]>): Promise<number> => (await q)[0].n;
    return [
      await n(tx`select count(*)::int as n from brand_deck where client_id = ${CLIENT}`),
      await n(tx`select count(*)::int as n from brand_deck_kiriman where deck_id = ${deckId}`),
      await n(tx`select count(*)::int as n from brand_deck_narasi where kiriman_id = ${kid}`),
      await n(tx`select count(*)::int as n from brand_deck_publikasi where kiriman_id = ${kid}`),
      await n(tx`select count(*)::int as n from brand_deck_isian where deck_id = ${deckId}`),
    ];
  });
  const rls: [string, string, boolean][] = [
    ['AM pemilik', claims({ employeeId: 'ZBD-AM', division: 'Account', level: 'staff' }), true],
    ['AM lain', claims({ employeeId: 'ZBD-AM2', division: 'Account', level: 'staff' }), false],
    ['Lead Account', claims({ employeeId: 'ZBD-LEAD', division: 'Account', level: 'spv' }), true],
    ['Lead divisi lain', claims({ employeeId: 'ZBD-LEADADS', division: 'Ads', level: 'spv' }), false],
    ['OD', claims({ employeeId: 'ZBD-OD', division: 'HR', level: 'staff', od: true }), true],
    ['Director', claims({ employeeId: 'ZBD-DIR', division: 'Management', level: 'spv', director: true }), true],
    ['Sales PIC', claims({ employeeId: 'ZBD-SALES', division: 'Sales', level: 'staff' }), true],
    ['Sales bukan PIC', claims({ employeeId: 'ZBD-SALES2', division: 'Sales', level: 'staff' }), false],
    ['klaim kosong', claims({}), false],
  ];
  for (const [nama, c, boleh] of rls) {
    it(`RLS ${nama}`, async () => {
      const n = await terlihat(c);
      if (boleh) expect(n.every((x) => x > 0)).toBe(true);
      else expect(n).toEqual([0, 0, 0, 0, 0]);
    });
  }

  it('RLS konfig: terbaca semua authenticated; anon tidak punya hak SELECT', async () => {
    const n = await withClaims(sql, claims({ employeeId: 'ZBD-SALES2', division: 'Sales', level: 'staff' }),
      async (tx) => (await tx<{ n: number }[]>`select count(*)::int as n from brand_deck_konfig`)[0].n);
    expect(n).toBeGreaterThan(0);
    const [{ ok }] = await sql<{ ok: boolean }[]>`select has_table_privilege('anon', 'brand_deck_konfig', 'SELECT') as ok`;
    expect(ok).toBe(false);
  });
});

dDb('amandemen O57 — kontrak payung (2026-12-11)', () => {
  it('deck yang diminta lewat kontrak ANAK mendarat di kontrak payung — satu Brand Deck per siklus per klien', async () => {
    const [{ id: anak }] = await sql<{ id: string }[]>`select ident_next('CTR', now()) as id`;
    await sql`
      insert into contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, jenis, created_by)
      values (${anak}, ${CLIENT}, 3, '2026-12-15', '2027-03-14', 'cross_sell', 'ZBD-AM')`;
    const [{ payung_contract_id: payung }] = await sql<{ payung_contract_id: string | null }[]>`
      select payung_contract_id from contracts where id = ${anak}`;
    expect(payung).toBe(contractId);
    const d = await buatDeck(sql, AM, anak);
    expect(d.deck.contractId).toBe(contractId);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from brand_deck where contract_id = ${anak}`;
    expect(n).toBe(0);
  });
});
