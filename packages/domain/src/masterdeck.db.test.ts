/**
 * M23 Master Deck AM — tes domain + DB (PRD M23 §4–§5): predikat izin per
 * peran, isi awal = angka Laporan PDT, sunting ber-kunci optimistik, riwayat
 * append-only yang bisa dihitung ulang, segarkan data, dan RLS per peran.
 *
 * Tes DB dilewati tanpa `DATABASE_URL`. Semua baris uji ber-prefix `ZMD`.
 */
import { masterdeck as md, permission } from '@cdps/core';
import { createClient, withClaims, type Sql } from '@cdps/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  awalPeriodeTren, bacaDeck, bacaGambar, buatDeck, canBacaMasterDeck, canTulisMasterDeck, daftarDeck, GalatLlm, hitungUlangDariRiwayat,
  isiDenganLlm, mimeGambar, MSG_FORBIDDEN, renderDeck, saranDariLayanan, saranDeck, segarkanData, suntingDeck, unggahGambar, validasiPeriode,
  type GambarStore, type PemanggilLlm,
} from './masterdeck';
import { bacaLaporanPdt } from './pdt';

type Actor = permission.Actor;
const mk = (employeeId: string, division: string, level: 'staff' | 'lead' | 'spv', extra: { od?: boolean; director?: boolean } = {}): Actor => ({
  employeeId, role: permission.makeRole({ division, level, ...extra }),
});

const AM = mk('ZMD-AM', 'Account', 'staff');
const AM2 = mk('ZMD-AM2', 'Account', 'staff');
const SPV = mk('ZMD-SPV', 'Account', 'spv');
const ADS = mk('ZMD-ADS', 'Ads', 'staff');
const CREATIVE = mk('ZMD-CRE', 'Creative', 'spv');
const OD = mk('ZMD-OD', 'HR', 'staff', { od: true });
const DIR = mk('ZMD-DIR', 'Management', 'lead', { director: true });
const SALES = mk('ZMD-SALES', 'Sales', 'staff');
const SALES2 = mk('ZMD-SALES2', 'Sales', 'staff');
const SPV_SALES = mk('ZMD-SPVSALES', 'Sales', 'spv');
// Lead Account (cakupan TIM, PDT-LEAD-TIM-BACA 2026-12-18): timnya dimuat domain dari lead_team_members.
const LEAD = mk('ZMD-LEAD', 'Account', 'lead');

// ---------------------------------------------------------------------------
// Tanpa DB
// ---------------------------------------------------------------------------

describe('predikat izin (PRD §5) — menumpang predikat Laporan PDT', () => {
  const l = { ownerAm: 'ZMD-AM', salesPic: 'ZMD-SALES' };
  const kasus: [string, Actor, boolean, boolean][] = [
    // nama, aktor, tulis, baca
    ['AM pemilik', AM, true, true],
    ['AM lain', AM2, false, false],
    ['SPV Account', SPV, true, true],
    ['Divisi Ads (membantu AM)', ADS, true, true],
    ['SPV divisi lain', CREATIVE, false, false],
    ['OD (read-only)', OD, false, true],
    ['Director', DIR, true, true],
    ['Sales PIC klien (read-only)', SALES, false, true],
    ['Sales bukan PIC', SALES2, false, false],
    ['SPV Sales (read-only, semua klien)', SPV_SALES, false, true],
    ['Lead Account, AM pemilik anggota timnya (read-only)', { ...LEAD, teamMemberIds: ['ZMD-AM'] }, false, true],
    ['Lead Account, AM pemilik di luar timnya', { ...LEAD, teamMemberIds: ['ZMD-AM2'] }, false, false],
    ['Lead Account, tim belum dimuat (fail-closed)', LEAD, false, false],
    ['Lead divisi lain dengan tim yang sama', { ...mk('ZMD-LEAD', 'Creative', 'lead'), teamMemberIds: ['ZMD-AM'] }, false, false],
  ];
  for (const [nama, a, tulis, baca] of kasus) {
    it(nama, () => {
      expect(canTulisMasterDeck(a, l)).toBe(tulis);
      expect(canBacaMasterDeck(a, l)).toBe(baca);
    });
  }
});

describe('validasi periode', () => {
  it('monthly & onboarding: tanggal 1; selesai = akhir bulan', () => {
    expect(validasiPeriode('monthly', '2026-11-01')).toEqual({ mode: 'monthly', mulai: '2026-11-01', selesai: '2026-11-30' });
    expect(validasiPeriode('onboarding', '2027-02-01').selesai).toBe('2027-02-28');
    expect(() => validasiPeriode('monthly', '2026-11-02')).toThrow(md.MSG_MD.periodeBulanan);
    expect(() => validasiPeriode('monthly', '2026-13-01')).toThrow(md.MSG_MD.periodeBulanan);
  });
  it('weekly: hari Senin; selesai = Minggu', () => {
    expect(validasiPeriode('weekly', '2026-11-16')).toEqual({ mode: 'weekly', mulai: '2026-11-16', selesai: '2026-11-22' });
    expect(() => validasiPeriode('weekly', '2026-11-17')).toThrow(md.MSG_MD.periodeMingguan);
  });
  it('kosong → pesan baku; mode tak dikenal → pesan mode', () => {
    expect(() => validasiPeriode(undefined, '2026-11-01')).toThrow(md.MSG_MD.tidakLengkap);
    expect(() => validasiPeriode('monthly', '')).toThrow(md.MSG_MD.tidakLengkap);
    expect(() => validasiPeriode('quarterly', '2026-11-01')).toThrow(md.MSG_MD.modeTidakSah);
  });
  it('tren: empat periode, lama → baru, diakhiri periode deck', () => {
    expect(awalPeriodeTren('monthly', '2026-11-01')).toEqual(['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']);
    expect(awalPeriodeTren('weekly', '2026-11-16')).toEqual(['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16']);
  });
});

describe('saran bentuk deck dari paket (PRD §2A.2)', () => {
  const kasus: [string, [string, string[]][], boolean][] = [
    ['satu paket Basic', [['Jasa Iklan Traffic Marketplace Basic', ['2B-BASIC']]], true],
    ['Basic + layanan tanpa tingkat', [['GMV Max Basic', ['2F-BASIC']], ['Shopee Mall', ['2D-SHOPEE-MALL']]], true],
    ['Basic + Premium', [['GMV Max Basic', ['2F-BASIC']], ['Shopee Booster Premium', ['2I-PREMIUM']]], false],
    ['Pro yang tingkatnya hanya di nama', [['GMV Max Basic', ['2F-BASIC']], ['Meta Ads Pro / TikTok Ads Pro / Google Ads Pro', ['2J-GOOGLE', '2J-META']]], false],
    ['Basic+ bukan Basic', [['Jasa Live Streaming Basic+', ['2L-BASICPLUS']]], false],
    ['nama di luar peta', [['Paket Titipan Basic', []]], true],
    ['nama di luar peta, Basic+', [['Paket Titipan Basic+', []]], false],
    ['tanpa tingkatan sama sekali', [['Store Management', ['2R-STORE']]], false],
    ['tanpa layanan', [], false],
  ];
  for (const [nama, l, lite] of kasus) {
    it(nama, () => {
      const s = saranDariLayanan(l.map(([n, kodePaket]) => ({ nama: n, kodePaket })));
      expect(s.lite).toBe(lite);
      expect(s.alasan).not.toBe('');
    });
  }
});

describe('mimeGambar — dari isi berkas, bukan nama', () => {
  const isi = (awal: number[]): Uint8Array => new Uint8Array([...awal, ...new Array<number>(40).fill(0)]);
  it('PNG, JPEG, WebP dikenali; SVG, GIF, HTML, dan berkas kosong ditolak', () => {
    expect(mimeGambar(isi([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(mimeGambar(isi([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(mimeGambar(isi([...Buffer.from('RIFF'), 1, 2, 3, 4, ...Buffer.from('WEBP')]))).toBe('image/webp');
    for (const t of ['<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'GIF89a', '<!doctype html><script>']) expect(mimeGambar(isi([...Buffer.from(t)]))).toBeNull();
    expect(mimeGambar(new Uint8Array())).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// DB
// ---------------------------------------------------------------------------

const URL = process.env.DATABASE_URL;
const dDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const CLIENT = 'ZMD-CLI-0001';
let cpShopee = 0;
let cpTokopedia = 0;

async function bersihkan(): Promise<void> {
  // master_deck_revisi append-only: TRUNCATE melewati trigger baris.
  await sql`truncate master_deck_gambar, master_deck_revisi, master_deck`;
  await sql`delete from services where client_id = ${CLIENT}`;
  await sql`delete from contracts where client_id = ${CLIENT}`;
  await sql`delete from lead_team_members where lead_employee_id like 'ZMD-%'`;
  await sql`delete from pdt_fact_ads where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_fact_shop_daily where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_fact_content where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_fact_sku_period where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_fact_creator_period where client_platform_id in (select id from client_platforms where client_id = ${CLIENT})`;
  await sql`delete from pdt_upload_batch where client_id = ${CLIENT}`;
  await sql`delete from client_platforms where client_id = ${CLIENT}`;
  await sql`delete from clients where id = ${CLIENT}`;
}

async function batch(periodeMulai: string, periodeSelesai: string): Promise<number> {
  const [r] = await sql<{ id: number }[]>`
    insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
      status, parser_versi, retensi_sampai, dibuat_oleh)
    values (${CLIENT}, ${cpShopee}, 'shopee', ${periodeMulai}::date, ${periodeSelesai}::date, 'verified', 1, '2099-01-01', 'ZMD-AM')
    returning id::int as id`;
  return r.id;
}

async function tokoHarian(batchId: number, bulan: string, dari: number, sampai: number, gmv: number): Promise<void> {
  for (let d = dari; d <= sampai; d += 1) {
    const tgl = `${bulan}-${String(d).padStart(2, '0')}`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pembeli, pembeli_baru)
      values (${cpShopee}, ${tgl}::date, 'siap_dikirim', 'shopee', ${batchId}, 1, ${gmv}, 10, 1000, 8, 4)`;
  }
}

beforeAll(async () => {
  if (!sql) return;
  for (const [id, d] of [['ZMD-AM', 'Account'], ['ZMD-AM2', 'Account'], ['ZMD-SPV', 'Account'], ['ZMD-ADS', 'Ads'], ['ZMD-CRE', 'Creative'],
    ['ZMD-OD', 'HR'], ['ZMD-DIR', 'Management'], ['ZMD-SALES', 'Sales'], ['ZMD-SALES2', 'Sales'], ['ZMD-SPVSALES', 'Sales'],
    ['ZMD-LEAD', 'Account']] as const) {
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${id}, ${`Nama ${id}`}, ${`${id}@mea.id`}, ${d}, ${`ZMD-${d}`}, true, 'ZMD-SEED') on conflict (employee_id) do nothing`;
  }
  await bersihkan();
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, total_sales,
      sales_pic_id, commission_payment_pic_id, assigned_am_id, released_to_account_at, created_by)
    values (${CLIENT}, 'Rani', 'Toko ZMD', 'Bandung', 'https://shopee.co.id/zmd', 'Kesehatan', 0, 0, 0,
            'ZMD-SALES', 'ZMD-SALES', 'ZMD-AM', now(), 'ZMD-AM')`;
  const [cp] = await sql<{ id: number }[]>`
    insert into client_platforms (client_id, platform, active, created_by) values (${CLIENT}, 'Shopee', true, 'ZMD-AM') returning id::int as id`;
  cpShopee = cp.id;
  const [cpT] = await sql<{ id: number }[]>`
    insert into client_platforms (client_id, platform, active, created_by) values (${CLIENT}, 'Tokopedia', true, 'ZMD-AM') returning id::int as id`;
  cpTokopedia = cpT.id;

  const bOkt = await batch('2026-10-01', '2026-10-31');
  await tokoHarian(bOkt, '2026-10', 1, 31, 1_000_000);
  await sql`
    insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tujuan)
    values (${cpShopee}, 'shopee_ads_cpc', 'KAMP-A', '2026-10-01', ${bOkt}, 1, '4000000.00', '30000000.00', 4000, 100000, 'lower')`;
  const bNov = await batch('2026-11-01', '2026-11-30');
  await tokoHarian(bNov, '2026-11', 1, 20, 1_200_000);
  // "Pesanan Dibuat" tingkat toko (basis dibuat) — langkah Checkout slide 07: 20 hari × 12 = 240.
  for (let d = 1; d <= 20; d += 1) {
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pembeli, pembeli_baru)
      values (${cpShopee}, ${`2026-11-${String(d).padStart(2, '0')}`}::date, 'dibuat', 'shopee', ${bNov}, 1, 1300000, 12, 1000, 9, 4)`;
  }
  // Video November: 6 berpenjualan (toko + afiliasi) + 1 tanpa penjualan; Oktober tidak boleh ikut.
  const video: [string, string | null, boolean, number, number, string, number][] = [
    ['V1', 'kreator.a', false, 900_000, 4000, '2026-11-01', bNov], ['V2', 'tokozmd', true, 2_500_000, 300, '2026-11-01', bNov],
    ['V3', 'kreator.b', false, 1_700_000, 9000, '2026-11-01', bNov], ['V4', 'tokozmd', true, 400_000, 100, '2026-11-01', bNov],
    ['V5', null, false, 650_000, 800, '2026-11-01', bNov], ['V6', 'kreator.c', false, 120_000, 50, '2026-11-01', bNov],
    ['V7', 'tokozmd', true, 0, 500, '2026-11-01', bNov], ['V8', 'kreator.lama', false, 9_000_000, 70000, '2026-10-01', bOkt],
  ];
  // Judul lahir di parser PDT versi 11: V2 dan V7 sudah membawanya, sisanya batch lama (NULL).
  const judul: Record<string, string> = { V2: 'Review jujur paket hemat ZMD', V7: 'Tips simpan produk biar awet' };
  for (const [vid, handle, toko, gmv, vv, periode, b] of video) {
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, batch_id, parser_versi, jenis, creator_handle, is_akun_toko, vv, gmv, periode, judul)
      values (${cpShopee}, ${vid}, ${b}, 1, 'video', ${handle}, ${toko}, ${vv}, ${gmv}, ${periode}::date, ${judul[vid] ?? null})`;
  }
  // Sesi LIVE November (jam WIB): blok 18–21 = 2 sesi, 4 jam, Rp800 rb → Rp200 rb/jam; blok 09–12
  // = 2 sesi, 2 jam, Rp100 rb → Rp50 rb/jam; satu sesi dini hari tanggal 1 (UTC masih 31 Okt)
  // membuktikan saringannya `periode`, bukan tanggal UTC. CTOR = (8+4+1+1) ÷ (200+100+50+50) = 3,5%.
  const live: [string, string, number, number, number | null, number | null][] = [
    ['L1', '2026-11-03T18:10:00+07:00', 7200, 500_000, 200, 8], ['L2', '2026-11-05T20:30:00+07:00', 7200, 300_000, 100, 4],
    ['L3', '2026-11-04T09:00:00+07:00', 3600, 60_000, 50, 1], ['L4', '2026-11-06T11:59:00+07:00', 3600, 40_000, 50, 1],
    ['L5', '2026-11-01T00:30:00+07:00', 3600, 0, null, null],
  ];
  for (const [lid, waktu, durasi, gmv, klik, pesanan] of live) {
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, batch_id, parser_versi, jenis, is_akun_toko, vv, gmv, periode,
        waktu_posting, durasi_detik, klik_produk, pesanan)
      values (${cpShopee}, ${lid}, ${bNov}, 1, 'live', true, 100, ${gmv}, '2026-11-01', ${waktu}::timestamptz, ${durasi}, ${klik}, ${pesanan})`;
  }
  // Funnel per produk Shopee (parser PDT versi 11), ditulis pada DUA basis seperti penulis aslinya —
  // deck harus membaca SATU basis: Σ impresi unik 50.000, klik unik 4.000, pengunjung keranjang 1.500.
  for (const basis of ['dibuat', 'siap_dikirim']) {
    for (const [pid, impresi, klik, atc] of [['P1', 30_000, 2_500, 1_000], ['P2', 20_000, 1_500, 500]] as const) {
      await sql`
        insert into pdt_fact_sku_period (client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv,
          impresi, klik, pengunjung, impresi_unik, klik_unik, pengunjung_atc, atc)
        values (${cpShopee}, ${pid}, '2026-11-01', ${basis}, ${bNov}, 1, 1000000,
          ${impresi * 4}, ${klik * 2}, ${klik}, ${impresi}, ${klik}, ${atc}, ${atc * 2})`;
    }
  }
  // Afiliasi: Oktober 2 kreator; November 3 kreator, dua di antaranya baru.
  for (const [handle, periode, b] of [['kreator.a', '2026-10-01', bOkt], ['kreator.lama', '2026-10-01', bOkt],
    ['kreator.a', '2026-11-01', bNov], ['kreator.b', '2026-11-01', bNov], ['kreator.c', '2026-11-01', bNov]] as const) {
    await sql`
      insert into pdt_fact_creator_period (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv)
      values (${cpShopee}, ${handle}, ${periode}::date, ${b}, 1, 100000)`;
  }
  // Pengembalian dana: Oktober Rp31 × 10.000 = Rp310 rb, November 20 hari × Rp20.000 = Rp400 rb.
  await sql`update pdt_fact_shop_daily set refund = 10000 where client_platform_id = ${cpShopee} and basis = 'siap_dikirim' and tanggal < '2026-11-01'`;
  await sql`update pdt_fact_shop_daily set refund = 20000 where client_platform_id = ${cpShopee} and basis = 'siap_dikirim' and tanggal >= '2026-11-01'`;
  await sql`
    insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tujuan)
    values (${cpShopee}, 'shopee_ads_cpc', 'KAMP-A', '2026-11-01', ${bNov}, 1, '3600000.00', '24000000.00', 3600, 90000, 'lower')`;
});

afterAll(async () => {
  if (!sql) return;
  await bersihkan();
  await sql`delete from employees where employee_id like 'ZMD-%'`;
  await sql.end();
});

const isi = async (id: string): Promise<md.MasterDeckDok> => {
  const [r] = await sql<{ isi: md.MasterDeckDok }[]>`select isi from master_deck where id = ${id}`;
  return r.isi;
};
const nilai = (dok: md.MasterDeckDok, path: string): string | undefined => md.daun(dok.isi, path)?.nilai;

dDb('buat deck', () => {
  let id = '';

  it('validasi lebih dulu — tidak ada ID yang terbakar untuk masukan yang salah', async () => {
    const [{ n: sebelum }] = await sql<{ n: number }[]>`select count(*)::int as n from master_deck`;
    await expect(buatDeck(sql, AM, { mode: 'monthly', periodeMulai: '2026-11-01' })).rejects.toThrow(md.MSG_MD.tidakLengkap);
    await expect(buatDeck(sql, AM, { clientPlatformId: cpShopee, mode: 'monthly', periodeMulai: '2026-11-15' })).rejects.toThrow(md.MSG_MD.periodeBulanan);
    await expect(buatDeck(sql, AM, { clientPlatformId: cpShopee, mode: 'weekly', periodeMulai: '2026-11-18' })).rejects.toThrow(md.MSG_MD.periodeMingguan);
    await expect(buatDeck(sql, AM, { clientPlatformId: cpTokopedia, mode: 'monthly', periodeMulai: '2026-11-01' })).rejects.toThrow(md.MSG_MD.platformTidakDidukung);
    await expect(buatDeck(sql, AM, { clientPlatformId: 999_999_999, mode: 'monthly', periodeMulai: '2026-11-01' })).rejects.toThrow(md.MSG_MD.tidakDitemukan);
    const [{ n: sesudah }] = await sql<{ n: number }[]>`select count(*)::int as n from master_deck`;
    expect(sesudah).toBe(sebelum);
  });

  it('izin: AM lain, Sales PIC, OD, SPV divisi lain tidak bisa membuat', async () => {
    for (const a of [AM2, SALES, OD, CREATIVE, SPV_SALES]) {
      await expect(buatDeck(sql, a, { clientPlatformId: cpShopee, mode: 'monthly', periodeMulai: '2026-11-01' })).rejects.toThrow(MSG_FORBIDDEN);
    }
  });

  it('MDK-YYYYMM-NNNN; angka deck = payload Laporan PDT periode yang sama', async () => {
    const d = await buatDeck(sql, AM, { clientPlatformId: cpShopee, mode: 'monthly', periodeMulai: '2026-11-01' });
    id = d.id;
    expect(d.id).toMatch(/^MDK-\d{6}-\d{4}$/);
    expect(d).toMatchObject({ clientId: CLIENT, clientPlatformId: cpShopee, klienNama: 'Toko ZMD', platform: 'Shopee', mode: 'monthly',
      periodeMulai: '2026-11-01', periodeSelesai: '2026-11-30', revisi: 0, createdBy: 'ZMD-AM', bolehSunting: true });
    expect(d.slide).toHaveLength(22);
    // Monthly: slide 3 & 4 di luar mode.
    expect(d.slide.filter((s) => !s.tampil).map((s) => s.kunci)).toEqual(['s03', 's04']);

    const lap = await bacaLaporanPdt(sql, AM, cpShopee, '2026-11-01');
    const lalu = await bacaLaporanPdt(sql, AM, cpShopee, '2026-10-01');
    const dok = await isi(id);
    expect(lap.kpi.gmv).toBe(24_000_000);
    expect(nilai(dok, 's01.klien')).toBe('Toko ZMD');
    expect(nilai(dok, 's01.platform')).toBe('Shopee');
    expect(nilai(dok, 's01.am')).toBe('Nama ZMD-AM');
    expect(nilai(dok, 's02.kpi.0.nilai')).toBe(md.rpRingkas(lap.kpi.gmv!));
    expect(nilai(dok, 's02.kpi.0.ket')).toBe(`${md.deltaTeks(lap.kpi.gmv, lalu.kpi.gmv)} vs bulan lalu`);
    expect(nilai(dok, 's02.kpi.1.nilai')).toBe(md.bilangan(lap.kpi.pesanan!));
    expect(nilai(dok, 's02.kpi.2.nilai')).toBe(md.persenTeks(lap.kpi.cvr!, 2));
    expect(dok.isi.s02.kpi[4]).toMatchObject({ label: 'ROAS iklan', nilai: md.kaliTeks(lap.iklan!.roas!, 2) });
    // Tren: Agustus & September kosong dibuang; Oktober → November.
    expect(dok.isi.s06.gmv.map((g) => g.label)).toEqual(['Okt', 'Nov']);
    expect(dok.isi.s06.gmv.map((g) => g.nilai)).toEqual(['31,0', '24,0']);
    // Checkout = Σ Pesanan Dibuat tingkat toko; 200 pesanan siap dikirim dari 240 dibuat.
    expect(md.daun(dok.isi, 's07.funnel.3.nilai')).toMatchObject({ nilai: '240', status: 'd' });
    expect(nilai(dok, 's07.funnel.3.lolos')).toBe('↓ 83,3% jadi pesanan');
    // Konten winning = 5 video November terlaris, toko + afiliasi; video tanpa penjualan & bulan lain tidak ikut.
    expect(md.daun(dok.isi, 's16.menang.0.nilai')).toMatchObject({
      nilai: '@tokozmd Rp2,5 jt · @kreator.b Rp1,7 jt · @kreator.a Rp900 rb · Video kreator Rp650 rb · @tokozmd Rp400 rb', status: 'd',
    });
    // Median tayangan video TOKO (300, 100, 500) = 300.
    expect(nilai(dok, 'l4.kanal.0.m.1.nilai')).toBe('300');
    // Parser PDT versi 11 — funnel Shopee lengkap: Σ per produk dari SATU basis (bukan dua kali lipat).
    expect(dok.isi.s07.funnel.map((f) => f.nilai)).toEqual(['50,0 rb', '20,0 rb', '1,5 rb', '240', '200']);
    expect(dok.isi.s07.funnel.slice(0, 3).map((f) => f.lolos)).toEqual(['↓ 8,0% klik produk', '↓ 7,5% masuk keranjang', '↓ 16,0% checkout']);
    // Judul video (parser PDT versi 11): video terlaris dan video toko yang perlu dievaluasi.
    expect(nilai(dok, 'l4.kanal.0.c.0.t')).toBe('"Review jujur paket he…" @tokozmd Rp2,5 jt');
    expect(md.daun(dok.isi, 'l4.kanal.0.c.1.t')).toMatchObject({ nilai: '"Tips simpan produk bi…" · 500 tayangan · Rp0', status: 'u' });
    // LIVE: slot 18–21 WIB (Rp800 rb ÷ 4 jam) mengalahkan 09–12; CTOR = 14 pesanan ÷ 400 klik.
    expect(md.daun(dok.isi, 's16.menang.1.nilai')).toMatchObject({ nilai: '18.00–21.00 (Rp200 rb/jam · 2 sesi)', status: 'u' });
    expect(nilai(dok, 'l4.kanal.1.c.0.t')).toBe('18.00–21.00');
    expect(md.daun(dok.isi, 'l4.kanal.1.m.3.nilai')).toMatchObject({ nilai: '3,50%', status: 'd' });
    // Sesi tanggal 1 pukul 00.30 WIB (UTC: 31 Okt) tetap terhitung sesi November di Laporan PDT.
    expect(lap.sesiLive?.totalSesi).toBe(5);
    // Afiliator baru: kreator.b & kreator.c belum pernah muncul sebelum November.
    expect(md.daun(dok.isi, 'l4.kanal.2.m.3.nilai')).toMatchObject({ nilai: '2', status: 'u' });
    // Pengembalian dana November Rp400 rb vs Oktober Rp310 rb → naik → Perhatian.
    expect(md.daun(dok.isi, 's05.indikator.3.kini')).toMatchObject({ nilai: `Rp400 rb (${md.deltaTeks(400_000, 310_000)})`, status: 'd' });
    expect(nilai(dok, 's05.indikator.3.status')).toBe('Perhatian');
    // Tanpa Strategi: bidang Strategi tidak dikarang.
    expect(md.daun(dok.isi, 's05.indikator.0.kini')).toMatchObject({ nilai: md.TEKS_PERLU_DATA, status: 'p' });
    expect(d.total.p).toBeGreaterThan(0);
    expect(d.total.d).toBeGreaterThan(10);
  });

  it('satu deck per (toko, mode, periode)', async () => {
    await expect(buatDeck(sql, SPV, { clientPlatformId: cpShopee, mode: 'monthly', periodeMulai: '2026-11-01' })).rejects.toThrow(md.MSG_MD.sudahAda);
    // Mode lain di periode yang sama sah.
    const o = await buatDeck(sql, SPV, { clientPlatformId: cpShopee, mode: 'onboarding', periodeMulai: '2026-11-01' });
    expect(o.mode).toBe('onboarding');
    expect(o.slide.filter((s) => !s.tampil).map((s) => s.kunci)).toEqual(['l4']);
  });

  it('weekly (divisi Ads boleh): KPI minggu itu; iklan tidak tersedia per minggu → [perlu data]', async () => {
    const w = await buatDeck(sql, ADS, { clientPlatformId: cpShopee, mode: 'weekly', periodeMulai: '2026-11-09' });
    const dok = await isi(w.id);
    expect(w.periodeSelesai).toBe('2026-11-15');
    expect(nilai(dok, 's02.kpi.0.nilai')).toBe('Rp8,4 jt');
    expect(nilai(dok, 's02.kpi.0.ket')).toBe('+0% vs minggu lalu');
    expect(dok.isi.s02.kpi[4]).toMatchObject({ nilai: md.TEKS_PERLU_DATA, _s: { nilai: 'p' } });
    expect(w.slide.filter((s) => s.tampil).map((s) => s.kunci)).toEqual(['s01', 's02', 's06', 's07', 's13', 's14', 's16', 's17', 'l4']);
  });

  it('baca & daftar mengikuti izin', async () => {
    for (const a of [AM, SPV, ADS, OD, DIR, SALES, SPV_SALES]) expect((await bacaDeck(sql, a, id)).id).toBe(id);
    for (const a of [AM2, SALES2, CREATIVE]) await expect(bacaDeck(sql, a, id)).rejects.toThrow(MSG_FORBIDDEN);
    await expect(bacaDeck(sql, AM, 'MDK-209901-0001')).rejects.toThrow(md.MSG_MD.tidakDitemukan);
    expect((await bacaDeck(sql, SALES, id)).bolehSunting).toBe(false);
    expect((await daftarDeck(sql, AM, { clientId: CLIENT })).map((d) => d.mode).sort()).toEqual(['monthly', 'onboarding', 'weekly']);
    expect(await daftarDeck(sql, AM2, { clientId: CLIENT })).toEqual([]);
    expect((await daftarDeck(sql, SALES, { clientPlatformId: cpShopee })).every((d) => !d.bolehSunting)).toBe(true);
  });

  it('Lead Account: baca deck klien anggota timnya saja, tidak bisa menyunting', async () => {
    // Belum punya tim → tidak melihat apa pun.
    await expect(bacaDeck(sql, LEAD, id)).rejects.toThrow(MSG_FORBIDDEN);
    expect(await daftarDeck(sql, LEAD, { clientId: CLIENT })).toEqual([]);
    await sql`insert into lead_team_members (lead_employee_id, member_employee_id, aktif, created_by) values ('ZMD-LEAD', 'ZMD-AM', true, 'ZMD-SEED')`;
    const d = await bacaDeck(sql, LEAD, id);
    expect(d.id).toBe(id);
    expect(d.bolehSunting).toBe(false);
    expect((await daftarDeck(sql, LEAD, { clientId: CLIENT })).length).toBe(3);
    expect((await renderDeck(sql, LEAD, id)).html).toContain('<section class="slide');
    await expect(renderDeck(sql, LEAD, id, { sunting: true })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(suntingDeck(sql, LEAD, id, { revisi: 0, ops: [{ op: 'set', path: 's02.target', nilai: 'x' }] })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(segarkanData(sql, LEAD, id, { revisi: 0 })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(buatDeck(sql, LEAD, { clientPlatformId: cpShopee, mode: 'monthly', periodeMulai: '2026-10-01' })).rejects.toThrow(MSG_FORBIDDEN);
  });
});

dDb('sunting, riwayat, segarkan', () => {
  let id = '';
  beforeAll(async () => {
    id = (await daftarDeck(sql, AM, { clientId: CLIENT })).find((d) => d.mode === 'monthly')!.id;
  });

  it('semua teks bisa disunting: daun, label, baris — satu simpan = satu revisi', async () => {
    const h = await suntingDeck(sql, AM, id, { revisi: 0, ops: [
      { op: 'set', path: 's02.kpi.0.ket', nilai: 'Turun karena stok kosong 5 hari' },
      { op: 'set', path: 's10.s.0.t', nilai: 'Owner aktif di LIVE' },
      { op: 'label', kunci: 's02.hTantangan', nilai: 'Kendala utama' },
      { op: 'tambah', path: 's16.kpi' },
    ] });
    expect(h.deck.revisi).toBe(1);
    expect(h.muatUlang).toBe(false);
    expect(Object.keys(h.slideHtml).sort()).toEqual(['s02', 's10', 's16']);
    expect(h.slideHtml.s02).toContain('Turun karena stok kosong 5 hari');
    expect(h.slideHtml.s02).toContain('Kendala utama');
    expect(h.slideHtml.s02).toContain('contenteditable');
    const dok = await isi(id);
    expect(md.daun(dok.isi, 's02.kpi.0.ket')).toMatchObject({ nilai: 'Turun karena stok kosong 5 hari', status: 'i' });
    expect(dok.isi.s16.kpi).toHaveLength(8);
    expect(h.deck.updatedBy).toBe('ZMD-AM');
  });

  it('revisi basi → 409 bentrok; operasi tak sah → 400; keduanya tidak mengubah apa pun', async () => {
    const sebelum = await isi(id);
    await expect(suntingDeck(sql, SPV, id, { revisi: 0, ops: [{ op: 'set', path: 's02.target', nilai: 'x' }] })).rejects.toThrow(md.MSG_MD.bentrok);
    await expect(suntingDeck(sql, AM, id, { revisi: 1, ops: [
      { op: 'set', path: 's02.target', nilai: 'tertulis?' },
      { op: 'set', path: 's02.kpi.99.nilai', nilai: 'x' },
    ] })).rejects.toThrow(md.MSG_MD.pathTidakAda);
    await expect(suntingDeck(sql, AM, id, { revisi: 1, ops: [] })).rejects.toThrow(md.MSG_MD.tidakLengkap);
    await expect(suntingDeck(sql, AM, id, { revisi: 1, ops: [{ op: 'set', path: 's02.target', nilai: 'a'.repeat(601) }] })).rejects.toThrow(md.MSG_MD.teksTerlaluPanjang);
    await expect(suntingDeck(sql, AM, id, { ops: [{ op: 'set', path: 's02.target', nilai: 'x' }] })).rejects.toThrow(md.MSG_MD.tidakLengkap);
    expect(await isi(id)).toEqual(sebelum);
    expect((await bacaDeck(sql, AM, id)).revisi).toBe(1);
  });

  it('pembaca tidak bisa menyunting', async () => {
    for (const a of [SALES, OD, SPV_SALES, AM2, CREATIVE]) {
      await expect(suntingDeck(sql, a, id, { revisi: 1, ops: [{ op: 'set', path: 's02.target', nilai: 'x' }] })).rejects.toThrow(MSG_FORBIDDEN);
    }
  });

  it('operasi seluruh deck (sembunyikan slide, konfirmasi semua) meminta muat ulang', async () => {
    const h = await suntingDeck(sql, SPV, id, { revisi: 1, ops: [{ op: 'sembunyi', slide: 's09', nilai: true }] });
    expect(h).toMatchObject({ muatUlang: true, slideHtml: {} });
    expect(h.deck.slide.find((s) => s.kunci === 's09')).toMatchObject({ tampil: false, dalamMode: true });
    expect(h.deck.updatedBy).toBe('ZMD-SPV');
  });

  it('riwayat append-only; isi tersimpan = hitung ulang dari riwayat; audit_log tercatat', async () => {
    const rev = await sql<{ revisi: number; jenis: string; ditulis_oleh: string }[]>`
      select revisi, jenis, ditulis_oleh from master_deck_revisi where deck_id = ${id} order by revisi`;
    expect(rev).toEqual([
      { revisi: 0, jenis: 'buat', ditulis_oleh: 'ZMD-AM' },
      { revisi: 1, jenis: 'sunting', ditulis_oleh: 'ZMD-AM' },
      { revisi: 2, jenis: 'sunting', ditulis_oleh: 'ZMD-SPV' },
    ]);
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(await isi(id));
    await expect(sql`update master_deck_revisi set ops = '[]'::jsonb where deck_id = ${id}`).rejects.toThrow();
    await expect(sql`delete from master_deck_revisi where deck_id = ${id}`).rejects.toThrow();
    const audit = await sql<{ action: string; actor_employee_id: string }[]>`
      select action, actor_employee_id from audit_log where entity_type = 'master_deck' and entity_id = ${id} order by id`;
    expect(audit.map((a) => `${a.action}:${a.actor_employee_id}`)).toEqual([
      'master_deck.dibuat:ZMD-AM', 'master_deck.disunting:ZMD-AM', 'master_deck.disunting:ZMD-SPV',
    ]);
  });

  it('CHECK skema: bentuk revisi dan dokumen dijaga DB', async () => {
    await expect(sql`insert into master_deck_revisi (deck_id, revisi, jenis, ops, ditulis_oleh) values (${id}, 99, 'sunting', '[]'::jsonb, 'ZMD-AM')`).rejects.toThrow();
    await expect(sql`insert into master_deck_revisi (deck_id, revisi, jenis, ditulis_oleh) values (${id}, 98, 'segarkan', 'ZMD-AM')`).rejects.toThrow();
    await expect(sql`update master_deck set isi = '{"schema":"lain"}'::jsonb where id = ${id}`).rejects.toThrow();
    await expect(sql`update master_deck set mode = 'quarterly' where id = ${id}`).rejects.toThrow();
  });

  it('segarkan data: angka mengikuti PDT terbaru, isian AM bertahan', async () => {
    const b = await batch('2026-11-21', '2026-11-30');
    await tokoHarian(b, '2026-11', 21, 30, 1_200_000);
    await expect(segarkanData(sql, SALES, id, { revisi: 2 })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(segarkanData(sql, AM, id, { revisi: 1 })).rejects.toThrow(md.MSG_MD.bentrok);
    const h = await segarkanData(sql, AM, id, { revisi: 2 });
    expect(h).toMatchObject({ muatUlang: true });
    expect(h.deck.revisi).toBe(3);
    const dok = await isi(id);
    // Larik KPI sudah disentuh AM → dipertahankan utuh; bagian lain ikut data baru (Rp36 jt).
    expect(nilai(dok, 's02.kpi.0.ket')).toBe('Turun karena stok kosong 5 hari');
    expect(nilai(dok, 's10.s.0.t')).toBe('Owner aktif di LIVE');
    expect(dok.isi.s06.gmv.map((g) => g.nilai)).toEqual(['31,0', '36,0']);
    expect(nilai(dok, 's05.total')).toBe('Rp36,0 jt');
    expect(dok.label['s02.hTantangan']).toBe('Kendala utama');
    expect(dok.sembunyi).toEqual(['s09']);
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(dok);
    // Sunting sesudah segarkan tetap bisa dihitung ulang.
    await suntingDeck(sql, AM, id, { revisi: 3, ops: [{ op: 'konfirmasi', slide: 's12' }] });
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(await isi(id));
  });

  // ---- M23 §4.4 — isian narasi oleh model bahasa (pemanggil palsu; tidak ada panggilan jaringan) ----
  const PAKAI = { model: 'model-uji', tokenMasuk: 1200, tokenKeluar: 340, tokenCacheBaca: 0, tokenCacheTulis: 900 };
  const jawab = (isian: unknown): PemanggilLlm => async () => ({ teks: JSON.stringify({ isian }), pemakaian: PAKAI });
  const tanpaKb = (panggil: PemanggilLlm) => ({ panggil, kb: () => [] });

  it('isi AI: klien tidak bisa mengirim operasi usul sendiri (asal-usul tidak bisa dipalsukan)', async () => {
    const r = (await bacaDeck(sql, AM, id)).revisi;
    await expect(suntingDeck(sql, AM, id, { revisi: r, ops: [{ op: 'usul', path: 's02.peluang.0.t', nilai: 'x', dasar: 'y' }] }))
      .rejects.toThrow(md.MSG_MD.opTidakSah);
    expect((await bacaDeck(sql, AM, id)).revisi).toBe(r);
  });

  it('isi AI: izin & revisi diperiksa SEBELUM model dipanggil', async () => {
    const r = (await bacaDeck(sql, AM, id)).revisi;
    let dipanggil = 0;
    const hitung: PemanggilLlm = async () => { dipanggil += 1; return { teks: '{"isian":[]}', pemakaian: PAKAI }; };
    for (const a of [SALES, OD, SPV_SALES, AM2, CREATIVE]) {
      await expect(isiDenganLlm(sql, a, id, { revisi: r }, tanpaKb(hitung))).rejects.toThrow(MSG_FORBIDDEN);
    }
    await expect(isiDenganLlm(sql, AM, id, { revisi: r - 1 }, tanpaKb(hitung))).rejects.toThrow(md.MSG_MD.bentrok);
    await expect(isiDenganLlm(sql, AM, id, {}, tanpaKb(hitung))).rejects.toThrow(md.MSG_MD.tidakLengkap);
    expect(dipanggil).toBe(0);
  });

  it('isi AI: prompt memuat data toko; yang lolos saringan ditulis sebagai usulan AI — satu revisi, audit memuat model & token', async () => {
    const r = (await bacaDeck(sql, AM, id)).revisi;
    const sebelum = await isi(id);
    const gmv = nilai(sebelum, 's02.kpi.0.nilai') as string;
    let masuk: { system: string; user: string } | null = null;
    const panggil: PemanggilLlm = async (m) => {
      masuk = m;
      return { teks: JSON.stringify({ isian: [
        { path: 's02.peluang.0.t', teks: `GMV ${gmv} bisa didorong lewat LIVE`, dasar: 'GMV periode ini' },
        { path: 's11.major.0.t', teks: 'Bangun jadwal LIVE harian', dasar: 'Jam LIVE masih rendah' },
        { path: 's02.peluang.1.t', teks: 'Konversi naik ke 99% bulan depan', dasar: 'karangan' },
        { path: 's03.profil.0.nilai', teks: 'Karangan profil klien', dasar: 'karangan' },
        { path: 's05.total', teks: 'Rp999 jt', dasar: 'karangan' },
        { path: 's10.s.0.t', teks: 'Menimpa isian AM', dasar: 'karangan' },
      ] }), pemakaian: PAKAI };
    };
    const h = await isiDenganLlm(sql, AM, id, { revisi: r }, tanpaKb(panggil));
    expect(masuk!.user).toContain('Toko ZMD');
    expect(masuk!.user).toContain('"path":"s02.peluang.0.t"');
    expect(masuk!.user).not.toContain('"path":"s10.s.0.t"'); // sudah diisi AM → tidak ditawarkan
    expect(masuk!.system).not.toContain('Toko ZMD');
    expect(h.deck.revisi).toBe(r + 1);
    expect(h.muatUlang).toBe(false);
    expect(h.ai).toMatchObject({ diisi: 2, ditolak: { angka_tanpa_sumber: 1, bukan_bidang: 3 }, pemakaian: PAKAI });
    expect(h.ai.usulan.map((u) => u.path)).toEqual(['s02.peluang.0.t', 's11.major.0.t']);
    expect(Object.keys(h.slideHtml).sort()).toEqual(['s02', 's11']);
    expect(h.slideHtml.s02).toContain('data-s="a"');
    const dok = await isi(id);
    expect(md.daun(dok.isi, 's02.peluang.0.t')).toMatchObject({ nilai: `GMV ${gmv} bisa didorong lewat LIVE`, status: 'a' });
    expect(md.daun(dok.isi, 's11.major.0.t')?.status).toBe('a');
    // Yang ditolak tidak berubah sedikit pun.
    for (const p of ['s02.peluang.1.t', 's03.profil.0.nilai', 's05.total', 's10.s.0.t']) expect(md.daun(dok.isi, p)).toEqual(md.daun(sebelum.isi, p));
    expect(h.deck.total.a).toBe(2);
    const [rev] = await sql<{ jenis: string; ops: md.OpDeck[] }[]>`select jenis, ops from master_deck_revisi where deck_id = ${id} and revisi = ${r + 1}`;
    expect(rev.jenis).toBe('sunting');
    expect(rev.ops.map((o) => o.op)).toEqual(['usul', 'usul']);
    expect(rev.ops[0]).toMatchObject({ dasar: 'GMV periode ini' });
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(dok);
    const [audit] = await sql<{ action: string; actor_employee_id: string; after_json: Record<string, unknown> }[]>`
      select action, actor_employee_id, after_json from audit_log where entity_type = 'master_deck' and entity_id = ${id} order by id desc limit 1`;
    expect(audit).toMatchObject({ action: 'master_deck.diisi_ai', actor_employee_id: 'ZMD-AM' });
    expect(audit.after_json).toMatchObject({ revisi: r + 1, model: 'model-uji', token_masuk: 1200, token_keluar: 340, token_cache_tulis: 900, diisi: 2, jumlah_kb: 0 });
    // Tampilan cetak membawa pita usulan AI sampai AM meninjau.
    expect((await renderDeck(sql, AM, id)).html).toContain('usulan AI belum ditinjau');
  });

  it('isi AI: deck disunting orang lain selama model bekerja → 409, usulan dibuang', async () => {
    const r = (await bacaDeck(sql, AM, id)).revisi;
    const panggil: PemanggilLlm = async () => {
      await suntingDeck(sql, SPV, id, { revisi: r, ops: [{ op: 'set', path: 's17.aksi.0.pic', nilai: 'Brand' }] });
      return { teks: JSON.stringify({ isian: [{ path: 's02.peluang.2.t', teks: 'Usulan yang terlambat', dasar: 'd' }] }), pemakaian: PAKAI };
    };
    await expect(isiDenganLlm(sql, AM, id, { revisi: r }, tanpaKb(panggil))).rejects.toThrow(md.MSG_MD.bentrok);
    const dok = await isi(id);
    expect(md.daun(dok.isi, 's02.peluang.2.t')?.status).toBe('c');
    expect((await bacaDeck(sql, AM, id)).revisi).toBe(r + 1);
  });

  it('isi AI: keluaran rusak → galat BI tanpa revisi; nol usulan lolos → tanpa revisi tapi token tetap diaudit', async () => {
    const r = (await bacaDeck(sql, AM, id)).revisi;
    const rusak: PemanggilLlm = async () => ({ teks: 'maaf, saya tidak bisa', pemakaian: PAKAI });
    await expect(isiDenganLlm(sql, AM, id, { revisi: r }, tanpaKb(rusak))).rejects.toThrow(md.MSG_MD.aiGagal);
    const gagal: PemanggilLlm = async () => { throw new GalatLlm(md.MSG_MD.aiGagal, 'refusal'); };
    await expect(isiDenganLlm(sql, AM, id, { revisi: r }, tanpaKb(gagal))).rejects.toThrow(GalatLlm);
    const h = await isiDenganLlm(sql, AM, id, { revisi: r }, tanpaKb(jawab([{ path: 's05.total', teks: 'Rp1 M', dasar: 'karangan' }])));
    expect(h.deck.revisi).toBe(r);
    expect(h.ai).toMatchObject({ diisi: 0, ditolak: { bukan_bidang: 1 } });
    expect(h.slideHtml).toEqual({});
    const [audit] = await sql<{ action: string; after_json: Record<string, unknown> }[]>`
      select action, after_json from audit_log where entity_type = 'master_deck' and entity_id = ${id} order by id desc limit 1`;
    expect(audit.action).toBe('master_deck.diisi_ai');
    expect(audit.after_json).toMatchObject({ revisi: r, diisi: 0, token_masuk: 1200 });
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(await isi(id));
  });

  it('isi AI: KB dimuat untuk platform toko, masuk prompt, dan angkanya sah dikutip; audit mencatat jumlah potongan', async () => {
    const r = (await bacaDeck(sql, AM, id)).revisi;
    const diminta: md.PlatformDeck[] = [];
    const kb = (p: md.PlatformDeck): md.PotonganKb[] => {
      diminta.push(p);
      return [{ judul: `KB ${p} — Iklan`, isi: '- Segarkan 30% materi iklan tiap dua minggu. (sumber: uji-001)' }];
    };
    let system = '';
    const panggil: PemanggilLlm = async (m) => {
      system = m.system;
      return { teks: JSON.stringify({ isian: [
        { path: 's11.fill.0.t', teks: 'Segarkan 30% materi iklan', dasar: 'KB uji-001' },
        { path: 's11.fill.1.t', teks: 'Naikkan konversi jadi 45%', dasar: 'karangan' },
      ] }), pemakaian: PAKAI };
    };
    const h = await isiDenganLlm(sql, AM, id, { revisi: r }, { panggil, kb });
    // Dimuat SEKALI, untuk platform toko deck ini — prompt dan pagar angka melihat potongan yang sama.
    // Toko deck uji ini toko Shopee (`cpShopee`): pemuat menerima platform TOKO, bukan nilai tetap.
    expect(diminta).toEqual(['shopee']);
    expect(system).toContain('KB shopee — Iklan');
    expect(system).toContain('Segarkan 30% materi iklan tiap dua minggu');
    expect(system).toContain(md.CARA_PAKAI_KB);
    expect(system).not.toContain('Belum ada basis pengetahuan');
    expect(h.ai).toMatchObject({ diisi: 1, ditolak: { angka_tanpa_sumber: 1 } });
    const dok = await isi(id);
    expect(md.daun(dok.isi, 's11.fill.0.t')).toMatchObject({ nilai: 'Segarkan 30% materi iklan', status: 'a' });
    expect(md.daun(dok.isi, 's11.fill.1.t')?.status).toBe('c');
    const [audit] = await sql<{ after_json: Record<string, unknown> }[]>`
      select after_json from audit_log where entity_type = 'master_deck' and entity_id = ${id} order by id desc limit 1`;
    expect(audit.after_json).toMatchObject({ revisi: r + 1, diisi: 1, jumlah_kb: 1 });
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(dok);
  });

  it('isi AI: AM menandai benar → usulan AI menjadi isian AM dan bertahan saat data disegarkan', async () => {
    const r = (await bacaDeck(sql, AM, id)).revisi;
    const h = await suntingDeck(sql, AM, id, { revisi: r, ops: [{ op: 'konfirmasi', slide: 's11' }] });
    const dok = await isi(id);
    expect(md.daun(dok.isi, 's11.major.0.t')).toMatchObject({ nilai: 'Bangun jadwal LIVE harian', status: 'i' });
    const s = await segarkanData(sql, AM, id, { revisi: h.deck.revisi });
    const baru = await isi(id);
    expect(md.daun(baru.isi, 's11.major.0.t')).toMatchObject({ nilai: 'Bangun jadwal LIVE harian', status: 'i' });
    // Usulan AI yang BELUM ditinjau juga tidak ditimpa — tetap berstatus a.
    expect(md.daun(baru.isi, 's02.peluang.0.t')?.status).toBe('a');
    expect(s.deck.total.a).toBe(1);
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(baru);
  });

  it('isi AI: deck tanpa data toko ditolak sebelum model dipanggil', async () => {
    const kosong = await buatDeck(sql, AM, { clientPlatformId: cpShopee, mode: 'weekly', periodeMulai: '2026-08-03' });
    let dipanggil = 0;
    const hitung: PemanggilLlm = async () => { dipanggil += 1; return { teks: '{"isian":[]}', pemakaian: PAKAI }; };
    await expect(isiDenganLlm(sql, AM, kosong.id, { revisi: 0 }, tanpaKb(hitung))).rejects.toThrow(md.MSG_MD.aiTanpaData);
    expect(dipanggil).toBe(0);
  });

  it('render: baca untuk pembaca, sunting hanya untuk penulis', async () => {
    const baca = await renderDeck(sql, SALES, id);
    expect(baca.html).not.toContain('contenteditable');
    expect(baca.html).toContain('Toko ZMD');
    expect(baca.namaBerkas).toBe('MasterDeck-Monthly-Toko-ZMD-20261101.pdf');
    // s03, s04 (di luar mode) dan s09 (disembunyikan) tidak ikut cetak.
    expect((baca.html.match(/<section class="slide/g) ?? []).length).toBe(19);
    await expect(renderDeck(sql, SALES, id, { sunting: true })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(renderDeck(sql, AM2, id)).rejects.toThrow(MSG_FORBIDDEN);
    const sunting = await renderDeck(sql, ADS, id, { sunting: true });
    expect(sunting.html).toContain('contenteditable');
    expect((sunting.html.match(/<section class="slide/g) ?? []).length).toBe(22);
  });
});

dDb('RLS (§5) — cermin canBacaLaporanPdt; tulis tertutup', () => {
  const claims = (o: { employeeId?: string; division?: string; level?: string; od?: boolean; director?: boolean }): string =>
    JSON.stringify({ app_metadata: { employee_id: o.employeeId ?? '', division: o.division ?? '', level: o.level ?? '', od: o.od ?? false, director: o.director ?? false } });
  const terlihat = (c: string): Promise<[number, number]> => withClaims(sql, c, async (tx) => {
    const [a] = await tx<{ n: number }[]>`select count(*)::int as n from master_deck where client_id = ${CLIENT}`;
    const [b] = await tx<{ n: number }[]>`
      select count(*)::int as n from master_deck_revisi where deck_id in (select id from master_deck where client_id = ${CLIENT})`;
    return [a.n, b.n];
  });

  it('per peran', async () => {
    const [{ n: deck }] = await sql<{ n: number }[]>`select count(*)::int as n from master_deck where client_id = ${CLIENT}`;
    const [{ n: rev }] = await sql<{ n: number }[]>`select count(*)::int as n from master_deck_revisi`;
    expect(deck).toBe(4); // monthly, onboarding, weekly, + weekly tanpa data (tes isi AI)
    const semua: [number, number] = [deck, rev];
    expect(await terlihat(claims({ employeeId: 'ZMD-AM', division: 'Account', level: 'staff' }))).toEqual(semua);
    expect(await terlihat(claims({ employeeId: 'ZMD-SPV', division: 'Account', level: 'spv' }))).toEqual(semua);
    expect(await terlihat(claims({ employeeId: 'ZMD-OD', division: 'HR', level: 'staff', od: true }))).toEqual(semua);
    expect(await terlihat(claims({ employeeId: 'ZMD-DIR', division: 'Management', level: 'lead', director: true }))).toEqual(semua);
    expect(await terlihat(claims({ employeeId: 'ZMD-SALES', division: 'Sales', level: 'staff' }))).toEqual(semua);
    expect(await terlihat(claims({ employeeId: 'ZMD-SPVSALES', division: 'Sales', level: 'spv' }))).toEqual(semua);
    expect(await terlihat(claims({ employeeId: 'ZMD-AM2', division: 'Account', level: 'staff' }))).toEqual([0, 0]);
    expect(await terlihat(claims({ employeeId: 'ZMD-SALES2', division: 'Sales', level: 'staff' }))).toEqual([0, 0]);
    expect(await terlihat(claims({ employeeId: 'ZMD-CRE', division: 'Creative', level: 'spv' }))).toEqual([0, 0]);
    // Lead (tim) Account bukan SPV: tidak se-divisi (keputusan 2026-12-15).
    expect(await terlihat(claims({ employeeId: 'ZMD-AM2', division: 'Account', level: 'lead' }))).toEqual([0, 0]);
    // Lead Account membaca deck klien anggota timnya (policy *_lead_tim, cermin PDT-LEAD-TIM-BACA).
    expect(await terlihat(claims({ employeeId: 'ZMD-LEAD', division: 'Account', level: 'lead' }))).toEqual(semua);
    expect(await terlihat(claims({ employeeId: 'ZMD-LEAD', division: 'Creative', level: 'lead' }))).toEqual([0, 0]);
    expect(await terlihat(claims({ employeeId: 'ZMD-LEAD', division: 'Account', level: 'staff' }))).toEqual([0, 0]);
    expect(await terlihat(claims({}))).toEqual([0, 0]);
  });

  it('authenticated tidak bisa menulis — hanya domain (service role)', async () => {
    const c = claims({ employeeId: 'ZMD-AM', division: 'Account', level: 'staff' });
    await expect(withClaims(sql, c, (tx) => tx`update master_deck set revisi = 99 where client_id = ${CLIENT}`)).rejects.toThrow();
    await expect(withClaims(sql, c, (tx) => tx`delete from master_deck where client_id = ${CLIENT}`)).rejects.toThrow();
    await expect(withClaims(sql, c, (tx) => tx`
      insert into master_deck_revisi (deck_id, revisi, jenis, ops, ditulis_oleh)
      select id, 50, 'sunting', '[{"op":"sembunyi","slide":"s02","nilai":true}]'::jsonb, 'ZMD-AM' from master_deck where client_id = ${CLIENT} limit 1`)).rejects.toThrow();
  });
});

dDb('Master Deck Lite (PRD §2A)', () => {
  let id = '';
  const png = (n: number): Uint8Array => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array<number>(40).fill(n)]);
  /** Penyimpanan palsu di memori. */
  const gudang = new Map<string, Uint8Array>();
  let simpanDipanggil = 0;
  const store: GambarStore = {
    async simpan(path, bytes) { simpanDipanggil += 1; gudang.set(path, bytes); },
    async baca(path) { const b = gudang.get(path); if (!b) throw new Error('tidak ada'); return b; },
  };
  const isiLite = async (): Promise<md.MasterDeckLiteDok> => {
    const [r] = await sql<{ isi: md.MasterDeckLiteDok }[]>`select isi from master_deck where id = ${id}`;
    return r.isi;
  };
  const v = async (path: string): Promise<{ nilai: string; status: string | undefined } | null> => {
    const d = md.daun((await isiLite()).isi, path);
    return d && { nilai: d.nilai, status: d.status };
  };

  beforeAll(async () => {
    const layanan = async (sid: string, nama: string, status: string): Promise<void> => {
      await sql`insert into services (id, client_id, master_service_id, master_version_no, name, standard_price, commission_rule, status, created_by)
        values (${sid}, ${CLIENT}, 'MSV-X', 1, ${nama}, '1000000.00', 'rule', ${status}, 'ZMD-AM')`;
    };
    // Spasi ganda: nama dicocokkan sesudah dirapikan. Layanan yang dibatalkan tidak dihitung.
    await layanan('SVC-ZMD-1', 'Jasa Iklan  Traffic Marketplace Basic', 'In Progress');
    await layanan('SVC-ZMD-2', 'Shopee Booster Premium', '[Cancelled — Service Voided]');
    await sql`insert into contracts (id, client_id, durasi_bulan, tanggal_mulai, tanggal_akhir, created_by)
      values ('CTR-ZMD-1', ${CLIENT}, 3, '2026-12-01', '2027-03-01', 'ZMD-AM')`;
    // Pembatalan: Shopee tersimpan di basis dibuat (20 hari × 12 pesanan, 3 batal per hari).
    await sql`update pdt_fact_shop_daily set pesanan_dibatalkan = 3 where client_platform_id = ${cpShopee} and basis = 'dibuat' and tanggal between '2026-11-01' and '2026-11-20'`;
    // Produk (basis siap_dikirim): P1 dominan; P2 naik.
    for (const [pid, nama, periode, gmv, unit, pesanan, pengunjung] of [
      ['P1', 'Paket Hemat ZMD', '2026-10-01', 9_000_000, 90, 80, 2000], ['P2', 'Botol ZMD', '2026-10-01', 2_000_000, 20, 18, 900],
      ['P1', 'Paket Hemat ZMD', '2026-11-01', 12_000_000, 100, 95, 2500], ['P2', 'Botol ZMD', '2026-11-01', 3_000_000, 30, 28, 700]] as const) {
      const [b] = await sql<{ id: number }[]>`select id::int as id from pdt_upload_batch where client_id = ${CLIENT} and periode_mulai = ${periode}::date limit 1`;
      await sql`
        insert into pdt_fact_sku_period (client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, nama_produk, gmv, produk_terjual, pesanan, pengunjung)
        values (${cpShopee}, ${`LITE-${pid}`}, ${periode}::date, 'siap_dikirim', ${b.id}, 1, ${nama}, ${gmv}, ${unit}, ${pesanan}, ${pengunjung})`;
    }
  });

  it('saran: Basic aktif → Lite; layanan batal diabaikan; izin = izin baca', async () => {
    const s = await saranDeck(sql, AM, cpShopee);
    expect(s).toMatchObject({ lite: true, layanan: ['Jasa Iklan  Traffic Marketplace Basic'] });
    expect((await saranDeck(sql, SALES, cpShopee)).lite).toBe(true);
    for (const a of [AM2, SALES2, CREATIVE]) await expect(saranDeck(sql, a, cpShopee)).rejects.toThrow(MSG_FORBIDDEN);
  });

  it('buat: 24 slide; angka = Laporan PDT + fakta yang tersimpan', async () => {
    for (const a of [AM2, SALES, OD]) await expect(buatDeck(sql, a, { clientPlatformId: cpShopee, mode: 'lite', periodeMulai: '2026-11-01' })).rejects.toThrow(MSG_FORBIDDEN);
    await expect(buatDeck(sql, AM, { clientPlatformId: cpShopee, mode: 'lite', periodeMulai: '2026-11-02' })).rejects.toThrow(md.MSG_MD.periodeBulanan);
    const d = await buatDeck(sql, AM, { clientPlatformId: cpShopee, mode: 'lite', periodeMulai: '2026-11-01' });
    id = d.id;
    expect(d).toMatchObject({ mode: 'lite', revisi: 0, periodeMulai: '2026-11-01', periodeSelesai: '2026-11-30' });
    expect(d.slide).toHaveLength(24);
    expect(d.slide.every((s) => s.tampil)).toBe(true);
    const lap = await bacaLaporanPdt(sql, AM, cpShopee, '2026-11-01');
    // Agustus & September tanpa data dibuang: Oktober → November.
    expect((await isiLite()).isi.t06.omzet).toHaveLength(2);
    expect(await v('t06.omzet.1.kotor')).toEqual({ nilai: md.jutaPolos(lap.kpi.gmv!), status: 'd' });
    expect(await v('t06.omzet.1.bersih')).toEqual({ nilai: md.jutaPolos(lap.kpi.gmv! - 400_000), status: 'd' });
    // 60 batal ÷ 240 pesanan dibuat, bukan ÷ pesanan siap dikirim.
    expect(await v('t06.bulan.1.batal')).toEqual({ nilai: '60', status: 'd' });
    expect(await v('t06.bulan.1.rasio')).toEqual({ nilai: '25,0%', status: 'd' });
    expect(await v('t06.bulan.0.batal')).toEqual({ nilai: md.TEKS_PERLU_DATA, status: 'p' });
    expect(await v('t07.bulan.1.klik')).toEqual({ nilai: '3,6 rb', status: 'd' });
    expect(await v('t07.bulan.1.bpk')).toEqual({ nilai: 'Rp1.000', status: 'd' });
    expect(await v('t10.produk.0.nama')).toEqual({ nilai: 'Paket Hemat ZMD', status: 'd' });
    expect(await v('t10.produk.0.u1')).toEqual({ nilai: md.TEKS_PERLU_DATA, status: 'p' });
    expect(await v('t10.produk.0.u3')).toEqual({ nilai: '100', status: 'd' });
    expect((await v('t01.paket'))?.nilai).toBe('Jasa Iklan Traffic Marketplace Basic');
    // Belum ada Strategi: lama kontrak dari kontrak klien.
    expect((await v('t04.spk.4.tentu'))?.nilai).toMatch(/^3 bulan;/);
    await expect(buatDeck(sql, AM, { clientPlatformId: cpShopee, mode: 'lite', periodeMulai: '2026-11-01' })).rejects.toThrow(md.MSG_MD.sudahAda);
  });

  it('unggah: izin, revisi, slot, jenis, dan ukuran diperiksa SEBELUM berkas disimpan', async () => {
    const u = (a: Actor, revisi: unknown, slot: unknown, bytes: Uint8Array | null) => unggahGambar(sql, a, id, { revisi, slot, bytes }, store);
    for (const a of [SALES, OD, AM2, CREATIVE, SPV_SALES]) await expect(u(a, 0, 't05.gambar.0', png(1))).rejects.toThrow(MSG_FORBIDDEN);
    await expect(u(AM, 5, 't05.gambar.0', png(1))).rejects.toThrow(md.MSG_MD.bentrok);
    await expect(u(AM, 0, 't03.kartu.0', png(1))).rejects.toThrow(md.MSG_MD.slotTidakAda);
    await expect(u(AM, 0, 't05.gambar.0', new Uint8Array(Buffer.from('<svg onload="x">'.repeat(5))))).rejects.toThrow(md.MSG_MD.gambarTidakSah);
    await expect(u(AM, 0, 't05.gambar.0', new Uint8Array(md.BATAS_GAMBAR_BYTE + 1))).rejects.toThrow(md.MSG_MD.gambarTerlaluBesar);
    await expect(u(AM, 0, 't05.gambar.0', null)).rejects.toThrow(md.MSG_MD.tidakLengkap);
    expect(simpanDipanggil).toBe(0);
  });

  it('unggah → satu revisi, slide dirender ulang dengan alamat rute; ganti gambar menyimpan yang lama', async () => {
    const h = await unggahGambar(sql, AM, id, { revisi: 0, slot: 't05.gambar.0', bytes: png(1) }, store);
    expect(h.deck.revisi).toBe(1);
    const g1 = (await v('t05.gambar.0.gid'))!;
    expect(g1.status).toBe('i');
    expect(h.slideHtml.t05).toContain(`/api/v1/account/master-deck/${id}/gambar/${g1.nilai}`);
    await unggahGambar(sql, SPV, id, { revisi: 1, slot: 't05.gambar.0', bytes: png(2) }, store);
    const g2 = (await v('t05.gambar.0.gid'))!.nilai;
    expect(g2).not.toBe(g1.nilai);
    expect(await sql`select slot, mime, diunggah_oleh from master_deck_gambar where deck_id = ${id} order by id`).toEqual([
      { slot: 't05.gambar.0', mime: 'image/png', diunggah_oleh: 'ZMD-AM' }, { slot: 't05.gambar.0', mime: 'image/png', diunggah_oleh: 'ZMD-SPV' }]);
    await expect(sql`update master_deck_gambar set slot = 'x' where deck_id = ${id}`).rejects.toThrow();
    await expect(sql`delete from master_deck_gambar where deck_id = ${id}`).rejects.toThrow();
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(await isiLite());
  });

  it('baca gambar: izin baca deck; id milik deck lain atau ngawur → tidak ditemukan', async () => {
    const gid = (await v('t05.gambar.0.gid'))!.nilai;
    for (const a of [AM, SPV, ADS, OD, DIR, SALES, SPV_SALES, LEAD]) expect((await bacaGambar(sql, a, id, gid, store)).bytes).toEqual(png(2));
    for (const a of [AM2, SALES2, CREATIVE]) await expect(bacaGambar(sql, a, id, gid, store)).rejects.toThrow(MSG_FORBIDDEN);
    const lain = (await daftarDeck(sql, AM, { clientId: CLIENT })).find((d) => d.mode === 'monthly')!.id;
    await expect(bacaGambar(sql, AM, lain, gid, store)).rejects.toThrow(md.MSG_MD.gambarTidakAda);
    for (const g of ['0', '-1', 'abc', "1' or 1=1", '99999999999999999999']) await expect(bacaGambar(sql, AM, id, g, store)).rejects.toThrow(md.MSG_MD.gambarTidakAda);
  });

  it('sunting: klien tidak bisa menempelkan id gambar sendiri, tetapi boleh mengosongkan slot', async () => {
    await expect(suntingDeck(sql, AM, id, { revisi: 2, ops: [{ op: 'gambar', path: 't05.gambar.1', gid: '1' }] })).rejects.toThrow(md.MSG_MD.opTidakSah);
    await suntingDeck(sql, AM, id, { revisi: 2, ops: [{ op: 'gambar', path: 't05.gambar.0', gid: null }] });
    expect(await v('t05.gambar.0.gid')).toEqual({ nilai: '', status: 'p' });
  });

  it('catatan internal: disunting penulis, dicetak terpisah, tidak pernah di dokumen klien', async () => {
    await suntingDeck(sql, AM, id, { revisi: 3, ops: [{ op: 'set', path: 't06.catatan.panduan.0.t', nilai: 'RAHASIA-TIM jangan sebut ke klien' }] });
    for (const a of [AM, SALES]) expect((await renderDeck(sql, a, id)).html).not.toContain('RAHASIA-TIM');
    const c = await renderDeck(sql, AM, id, { catatan: true });
    expect(c.html).toContain('RAHASIA-TIM');
    expect(c.namaBerkas).toMatch(/^INTERNAL-/);
    await expect(renderDeck(sql, AM2, id, { catatan: true })).rejects.toThrow(MSG_FORBIDDEN);
    const lain = (await daftarDeck(sql, AM, { clientId: CLIENT })).find((d) => d.mode === 'monthly')!.id;
    await expect(renderDeck(sql, AM, lain, { catatan: true })).rejects.toThrow(md.MSG_MD.catatanHanyaLite);
  });

  it('segarkan & AI: segarkan menjaga isian; isi AI ditolak tanpa memanggil model', async () => {
    const h = await segarkanData(sql, AM, id, { revisi: 4 });
    expect(h.deck.revisi).toBe(5);
    expect((await v('t06.catatan.panduan.0.t'))?.nilai).toBe('RAHASIA-TIM jangan sebut ke klien');
    let dipanggil = 0;
    const panggil: PemanggilLlm = async () => { dipanggil += 1; throw new Error('tidak boleh'); };
    await expect(isiDenganLlm(sql, AM, id, { revisi: 5 }, { panggil, kb: () => [] })).rejects.toThrow(md.MSG_MD.aiTidakUntukLite);
    expect(dipanggil).toBe(0);
    expect(await hitungUlangDariRiwayat(sql, id)).toEqual(await isiLite());
  });

  it('DB: mode dan skema harus sepasang; RLS gambar mengikuti deck', async () => {
    await expect(sql`update master_deck set mode = 'monthly' where id = ${id}`).rejects.toThrow();
    const lihat = (employeeId: string, division: string, level: string): Promise<number> => withClaims(
      sql, JSON.stringify({ app_metadata: { employee_id: employeeId, division, level, od: false, director: false } }),
      async (tx) => (await tx<{ n: number }[]>`select count(*)::int as n from master_deck_gambar`)[0].n,
    );
    for (const [e, d, l] of [['ZMD-AM', 'Account', 'staff'], ['ZMD-SPV', 'Account', 'spv'], ['ZMD-SALES', 'Sales', 'staff'], ['ZMD-SPVSALES', 'Sales', 'spv'], ['ZMD-LEAD', 'Account', 'lead']] as const) expect(await lihat(e, d, l)).toBe(2);
    for (const [e, d, l] of [['ZMD-AM2', 'Account', 'staff'], ['ZMD-SALES2', 'Sales', 'staff'], ['ZMD-CRE', 'Creative', 'spv'], ['ZMD-LEAD', 'Creative', 'lead']] as const) expect(await lihat(e, d, l)).toBe(0);
  });
});
