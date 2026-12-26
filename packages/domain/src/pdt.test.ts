/**
 * PDT (Pusat Data Toko) — predikat izin (G1-01) + pratinjau deteksi batch
 * (G1-09, `previewUploadBatch`).
 *
 * Bagian pertama murni, tanpa DB: ketiga predikat izin adalah fungsi
 * permission murni (sama seperti `showcase.canKelolaIzinPitch`, yang
 * lingkupnya disalin). Bagian `describeDb` (real Postgres, di-skip tanpa
 * `DATABASE_URL`) menguji `previewUploadBatch` — pemanggil NYATA pertama yang
 * menyambungkan `@cdps/core` `pdt` ke baris `client_platforms`/`clients`
 * sungguhan. Baris di-namespace `ZPDT-`.
 */
import net from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { pdt as pdtCore, permission, tz } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import { createCampaign, type CampaignInput } from './ads';
import * as pdtPrefill from './pdt-prefill';

/** `date` datang dari driver sebagai string ATAU Date tergantung konfigurasi — pola sama `dailyops.ts` `ymd()`. */
function ymd(v: string | Date): string {
  return typeof v === 'string' ? v.slice(0, 10) : tz.dateString(v);
}
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  bacaBenchmarkAktifTiktok,
  canKelolaBenchmark,
  canBacaLaporanPdt,
  canKirimLaporan,
  canTerbitkanLaporan,
  canUploadBatch,
  commitUploadBatch,
  konfirmasiIdentitasBatch,
  finalizePdtOrphanPurgeTick,
  finalizePdtPurgeTick,
  hitungSkorShopee,
  hitungSkorTiktok,
  klasifikasiUlangKuadranSkuShopee,
  klasifikasiUlangKuadranSkuTiktok,
  markRawStored,
  planPdtOrphanPurgeTick,
  planPdtPurgeTick,
  planPdtReparseTick,
  platformKeVokabPdt,
  bacaKirimanLaporanPdt,
  bacaLaporanPdt,
  kirimLaporanPdt,
  rekonsiliasiMetrikAdsPdt,
  listBenchmarkVersi,
  listRiwayatBatchPdt,
  MSG_KIRIMAN_NOT_FOUND,
  MSG_LAPORAN_FORBIDDEN,
  MSG_KIRIM_ULANG_TERBIT,
  msgKirimBatchBelumTerverifikasi,
  riwayatKirimanPdt,
  ConflictError,
  bacaInsightKiriman,
  simpanInsightKiriman,
  resetInsightKiriman,
  terbitkanKiriman,
  terbitkanUlangKiriman,
  cabutKiriman,
  insightUntukMode,
  laporanUntukRenderPdt,
  MSG_SUDAH_TERBIT,
  MSG_BELUM_TERBIT,
  MSG_TAK_ADA_REVISI,
  MSG_ALASAN_CABUT_WAJIB,
  MSG_INSIGHT_NOT_FOUND,
  tambahVersiBenchmark,
  previewUploadBatch,
  rakitInputSkorShopee,
  rakitInputSkorTiktok,
  rakitLaporanShopee,
  rakitLaporanTiktok,
  reparsePdtBatch,
  siapkanUploadBatch,
  deepLinkUploadPdt,
  batchHanyaFaktaHarian,
  parseJenisPeriode,
  rakitLaporanShopeeMingguan,
  rakitLaporanTiktokMingguan,
  MSG_JENIS_PERIODE,
  MSG_PERIODE_MINGGUAN,
  type PdtCommitOverride,
  type PdtPreviewBerkasInput,
} from './pdt';

const OWNER = 'ZPDT-AM';
const am = (id = OWNER) => ({ employeeId: id, role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const accountLead = () => ({ employeeId: 'ZPDT-SPV', role: permission.makeRole({ division: 'Account', level: 'spv' }) });
const director = () => ({ employeeId: 'ZPDT-DIR', role: permission.makeRole({ division: 'Account', level: 'staff', director: true }) });
const od = () => ({ employeeId: 'ZPDT-OD', role: permission.makeRole({ division: 'Account', level: 'staff', od: true }) });
const sales = () => ({ employeeId: 'ZPDT-SALES', role: permission.makeRole({ division: 'Sales', level: 'staff' }) });
/** Director yang kebetulan terpetakan ke divisi lain — haknya dari peran berlapis. */
const directorDiSales = () => ({ employeeId: 'ZPDT-DS', role: permission.makeRole({ division: 'Sales', level: 'staff', director: true }) });
const adsStaff = () => ({ employeeId: 'ZPDT-ADS', role: permission.makeRole({ division: 'Ads', level: 'staff' }) });
const adsLead = () => ({ employeeId: 'ZPDT-ADSL', role: permission.makeRole({ division: 'Ads', level: 'spv' }) });
const creative = () => ({ employeeId: 'ZPDT-CRE', role: permission.makeRole({ division: 'Creative', level: 'staff' }) });
/** Lingkup klien gerbang PDT. */
const lk = (ownerAm: string | null) => ({ ownerAm });

describe('canUploadBatch — AM pemilik klien, atau lead/Director Account', () => {
  it('AM pemilik klien boleh mengunggah batch kliennya', () => {
    expect(canUploadBatch(am(OWNER), lk(OWNER))).toBe(true);
  });

  it('AM lain TIDAK boleh mengunggah batch klien yang bukan miliknya', () => {
    expect(canUploadBatch(am('ZPDT-LAIN'), lk(OWNER))).toBe(false);
  });

  it('lead Account boleh, Director (di mana pun terpetakan) membawa lead', () => {
    expect(canUploadBatch(accountLead(), lk(OWNER))).toBe(true);
    expect(canUploadBatch(director(), lk(OWNER))).toBe(true);
    expect(canUploadBatch(directorDiSales(), lk(OWNER))).toBe(true);
  });

  it('OD murni (bukan Director) TIDAK boleh mengunggah batch klien orang lain', () => {
    expect(canUploadBatch(od(), lk(OWNER))).toBe(false);
  });

  it('divisi Sales TIDAK boleh mengunggah batch PDT', () => {
    expect(canUploadBatch(sales(), lk(OWNER))).toBe(false);
  });

  it('klien tanpa AM (ownerAm null) TIDAK bisa diunggah siapa pun kecuali lead/Director', () => {
    expect(canUploadBatch(am(OWNER), lk(null))).toBe(false);
    expect(canUploadBatch(accountLead(), lk(null))).toBe(true);
  });
});

describe('PDT-ADS-BANTU-AM + PDT-ADS-SEMUA-KLIEN — divisi Ads membantu AM untuk seluruh klien', () => {
  it('staff DAN lead Ads boleh unggah + kirim/sunting laporan klien mana pun (2026-10-19: tanpa syarat brief Ads)', () => {
    for (const a of [adsStaff(), adsLead()]) {
      expect(canUploadBatch(a, lk(OWNER))).toBe(true);
      expect(canKirimLaporan(a, lk(OWNER))).toBe(true);
      // Klien tanpa AM pun — sama dengan lead Account.
      expect(canUploadBatch(a, lk(null))).toBe(true);
    }
  });

  it('pelebaran Ads TIDAK membuka akses divisi lain (Creative, Sales, OD murni)', () => {
    for (const a of [creative(), sales(), od()]) {
      expect(canUploadBatch(a, lk(OWNER))).toBe(false);
      expect(canKirimLaporan(a, lk(OWNER))).toBe(false);
    }
  });

  it('Terbitkan/Cabut TETAP AM pemilik, lead Account, atau Director — Ads tidak', () => {
    expect(canTerbitkanLaporan(am(OWNER), OWNER)).toBe(true);
    expect(canTerbitkanLaporan(accountLead(), OWNER)).toBe(true);
    expect(canTerbitkanLaporan(director(), OWNER)).toBe(true);
    expect(canTerbitkanLaporan(adsStaff(), OWNER)).toBe(false);
    expect(canTerbitkanLaporan(adsLead(), OWNER)).toBe(false);
    expect(canTerbitkanLaporan(am('ZPDT-LAIN'), OWNER)).toBe(false);
    expect(canTerbitkanLaporan(od(), OWNER)).toBe(false);
  });
});

describe('canKelolaBenchmark — Director SAJA (bukan OD murni)', () => {
  it('Director boleh mengelola kalibrasi', () => {
    expect(canKelolaBenchmark(director())).toBe(true);
  });

  it('OD murni, lead Account, dan AM biasa TIDAK boleh', () => {
    expect(canKelolaBenchmark(od())).toBe(false);
    expect(canKelolaBenchmark(accountLead())).toBe(false);
    expect(canKelolaBenchmark(am())).toBe(false);
  });
});

describe('canKirimLaporan — lingkup sama seperti canUploadBatch', () => {
  it('AM pemilik klien boleh mengirim laporan kliennya', () => {
    expect(canKirimLaporan(am(OWNER), lk(OWNER))).toBe(true);
  });

  it('AM lain TIDAK boleh mengirim laporan klien yang bukan miliknya', () => {
    expect(canKirimLaporan(am('ZPDT-LAIN'), lk(OWNER))).toBe(false);
  });

  it('lead Account dan Director boleh', () => {
    expect(canKirimLaporan(accountLead(), lk(OWNER))).toBe(true);
    expect(canKirimLaporan(director(), lk(OWNER))).toBe(true);
  });
});

// PDT-SALES-BACA (permintaan Cena/Sales, disetujui pemilik 2026-11-19) — Sales
// PIC klien MEMBACA laporan PDT kliennya sendiri; tidak pernah unggah/kirim/terbit.
describe('canBacaLaporanPdt — PDT-SALES-BACA: Sales PIC read-only untuk kliennya sendiri', () => {
  const SALES_PIC = 'ZPDT-SALES';
  const lkSales = (ownerAm: string | null, salesPic: string | null) => ({ ownerAm, salesPic });

  it('Sales PIC klien boleh MEMBACA laporan kliennya', () => {
    expect(canBacaLaporanPdt(sales(), lkSales(OWNER, SALES_PIC))).toBe(true);
  });

  it('Sales yang BUKAN Sales PIC klien itu ditolak', () => {
    expect(canBacaLaporanPdt(sales(), lkSales(OWNER, 'ZPDT-SALES-LAIN'))).toBe(false);
    expect(canBacaLaporanPdt(sales(), lkSales(OWNER, null))).toBe(false);
    expect(canBacaLaporanPdt(sales(), lk(OWNER))).toBe(false); // lingkup tanpa salesPic = arm Sales tertutup
  });

  it('employee_id cocok tapi divisinya BUKAN Sales ⇒ arm Sales tidak berlaku', () => {
    const creativeYangSalesPic = { employeeId: SALES_PIC, role: permission.makeRole({ division: 'Creative', level: 'staff' }) };
    expect(canBacaLaporanPdt(creativeYangSalesPic, lkSales(OWNER, SALES_PIC))).toBe(false);
  });

  it('Sales PIC TETAP tidak boleh unggah, kirim/sunting, atau terbitkan', () => {
    const lingkup = lkSales(OWNER, SALES_PIC);
    expect(canUploadBatch(sales(), lingkup)).toBe(false);
    expect(canKirimLaporan(sales(), lingkup)).toBe(false);
    expect(canTerbitkanLaporan(sales(), OWNER)).toBe(false);
  });

  it('semua yang lolos canKirimLaporan tetap boleh membaca (AM pemilik, lead Account, Director, Ads)', () => {
    const lingkup = lkSales(OWNER, SALES_PIC);
    for (const a of [am(OWNER), accountLead(), director(), adsStaff()]) {
      expect(canBacaLaporanPdt(a, lingkup)).toBe(true);
    }
    expect(canBacaLaporanPdt(am('ZPDT-LAIN'), lingkup)).toBe(false);
    expect(canBacaLaporanPdt(creative(), lingkup)).toBe(false);
  });
});

// PDT-SALES-BACA-SPV (keputusan pemilik 2026-12-17, feedback Cucu & tim Sales) —
// SPV Sales dan Sales Admin membaca laporan SEMUA klien; staf Sales biasa tetap
// hanya klien PIC-nya. Semua tetap read-only.
describe('canBacaLaporanPdt — PDT-SALES-BACA-SPV: SPV Sales & Sales Admin membaca semua klien', () => {
  const spvSales = () => ({ employeeId: 'ZPDT-SPV-SALES', role: permission.makeRole({ division: 'Sales', level: 'spv' }) });
  const spvMultiDivisi = () => ({
    employeeId: 'ZPDT-SPV-MULTI',
    role: permission.makeRole({ division: 'KOL', level: 'spv', spvDivisiTambahan: ['Sales'] }),
  });
  const spvCreative = () => ({ employeeId: 'ZPDT-SPV-CRE', role: permission.makeRole({ division: 'Creative', level: 'spv' }) });
  const leadSales = () => ({ employeeId: 'ZPDT-LEAD-SALES', role: permission.makeRole({ division: 'Sales', level: 'lead' }) });
  const salesAdmin = () => ({ employeeId: 'ZPDT-SALES-ADMIN', role: permission.makeRole({ division: 'Sales', level: 'staff', salesAdmin: true }) });
  const lkLain = { ownerAm: OWNER, salesPic: 'ZPDT-SALES-LAIN' };

  it('SPV Sales (bukan PIC) boleh MEMBACA klien mana pun', () => {
    expect(canBacaLaporanPdt(spvSales(), lkLain)).toBe(true);
    expect(canBacaLaporanPdt(spvSales(), { ownerAm: null, salesPic: null })).toBe(true);
  });

  it('SPV multi-divisi yang membawa Sales boleh membaca; SPV divisi lain (Creative) tidak', () => {
    expect(canBacaLaporanPdt(spvMultiDivisi(), lkLain)).toBe(true);
    expect(canBacaLaporanPdt(spvCreative(), lkLain)).toBe(false);
  });

  it('Sales Admin (bukan PIC) boleh MEMBACA klien mana pun', () => {
    expect(canBacaLaporanPdt(salesAdmin(), lkLain)).toBe(true);
    expect(canBacaLaporanPdt(salesAdmin(), { ownerAm: null, salesPic: null })).toBe(true);
  });

  it('staf Sales biasa: klien PIC-nya sendiri ya, klien lain tidak; Lead Sales (cakupan tim) tidak otomatis', () => {
    expect(canBacaLaporanPdt(sales(), { ownerAm: OWNER, salesPic: 'ZPDT-SALES' })).toBe(true);
    expect(canBacaLaporanPdt(sales(), lkLain)).toBe(false);
    expect(canBacaLaporanPdt(leadSales(), lkLain)).toBe(false);
  });

  it('SPV Sales dan Sales Admin TETAP tidak boleh unggah, kirim/sunting, atau terbitkan', () => {
    for (const a of [spvSales(), spvMultiDivisi(), salesAdmin()]) {
      expect(canUploadBatch(a, lkLain)).toBe(false);
      expect(canKirimLaporan(a, lkLain)).toBe(false);
      expect(canTerbitkanLaporan(a, OWNER)).toBe(false);
    }
  });
});

// PDT-LEAD-TIM-BACA (2026-12-18, gejala Siti Rohmah / Sofie Ratna Artanti) —
// Lead Account (level `lead`, cakupan TIM) MEMBACA laporan klien yang AM
// pemiliknya anggota timnya; tidak pernah unggah/kirim/sunting/terbit/cabut.
describe('canBacaLaporanPdt — PDT-LEAD-TIM-BACA: Lead Account membaca klien anggota timnya', () => {
  const AM_TIM = 'ZPDT-AM-TIM';
  const leadAccount = (tim: string[] | 'belum-dimuat' = [AM_TIM]) => ({
    employeeId: 'ZPDT-LEAD-ACC',
    role: permission.makeRole({ division: 'Account', level: 'lead' }),
    teamMemberIds: tim === 'belum-dimuat' ? undefined : tim,
  });
  const leadCreative = () => ({
    employeeId: 'ZPDT-LEAD-CRE',
    role: permission.makeRole({ division: 'Creative', level: 'lead' }),
    teamMemberIds: [AM_TIM],
  });

  it('Lead Account boleh MEMBACA laporan klien yang AM-nya anggota timnya', () => {
    expect(canBacaLaporanPdt(leadAccount(), lk(AM_TIM))).toBe(true);
  });

  it('klien di luar timnya, klien tanpa AM, atau tim belum dimuat ⇒ ditolak (fail-closed)', () => {
    expect(canBacaLaporanPdt(leadAccount(), lk('ZPDT-AM-LUAR'))).toBe(false);
    expect(canBacaLaporanPdt(leadAccount(), lk(null))).toBe(false);
    expect(canBacaLaporanPdt(leadAccount('belum-dimuat'), lk(AM_TIM))).toBe(false);
    expect(canBacaLaporanPdt(leadAccount([]), lk(AM_TIM))).toBe(false);
  });

  it('Lead divisi non-Account tidak mendapat arm ini; staff Account dengan teamMemberIds pun tidak', () => {
    expect(canBacaLaporanPdt(leadCreative(), lk(AM_TIM))).toBe(false);
    const staffBertim = { employeeId: 'ZPDT-STAFF', role: permission.makeRole({ division: 'Account', level: 'staff' }), teamMemberIds: [AM_TIM] };
    expect(canBacaLaporanPdt(staffBertim, lk(AM_TIM))).toBe(false);
  });

  it('Lead Account TETAP tidak boleh unggah, kirim/sunting, atau terbitkan klien anggota timnya', () => {
    expect(canUploadBatch(leadAccount(), lk(AM_TIM))).toBe(false);
    expect(canKirimLaporan(leadAccount(), lk(AM_TIM))).toBe(false);
    expect(canTerbitkanLaporan(leadAccount(), AM_TIM)).toBe(false);
  });

  it('klien yang ia pegang SENDIRI sebagai AM tetap penuh (baca + tulis), seperti staff', () => {
    const lead = leadAccount();
    expect(canBacaLaporanPdt(lead, lk(lead.employeeId))).toBe(true);
    expect(canKirimLaporan(lead, lk(lead.employeeId))).toBe(true);
    expect(canTerbitkanLaporan(lead, lead.employeeId)).toBe(true);
  });
});

describe('platformKeVokabPdt (PDT-22 — vokab client_platforms.platform ≠ vokab pdt)', () => {
  it('Shopee → shopee, TikTok Shop → tiktok', () => {
    expect(platformKeVokabPdt('Shopee')).toBe('shopee');
    expect(platformKeVokabPdt('TikTok Shop')).toBe('tiktok');
  });

  it('Tokopedia/Lazada/Others → null (manual, PDT tidak berlaku)', () => {
    expect(platformKeVokabPdt('Tokopedia')).toBeNull();
    expect(platformKeVokabPdt('Lazada')).toBeNull();
    expect(platformKeVokabPdt('Others')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// previewUploadBatch (G1-09) — integrasi Postgres nyata (di-skip tanpa
// DATABASE_URL). Pola fixture sama dengan account.test.ts/client.test.ts:
// prefix 'ZPDT-'/'ZZ-PDT-', dibersihkan afterEach.
// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);

let sql: Sql;
if (URL) sql = createClient(URL);

let seq = 0;
const nextClientId = (): string => `CLI-ZPDT-${Date.now() % 100000}-${seq++}`;

async function insertClient(id: string, assignedAm: string | null): Promise<void> {
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${id}, 'PIC', ${id}, 'Bandung', 'link', 'Fashion', '10000000.00', '20000000.00', '0.00',
      'ZZ-BUDI', 'ZZ-BUDI', now(), ${assignedAm}, 'ZZ-TEST')`;
}

async function insertClientPlatform(
  clientId: string,
  platform: string,
  shopId: string | null = null,
  akunKontenToko: readonly string[] | null = null,
): Promise<number> {
  // sql.json(...) TANPA JSON.stringify/::jsonb manual — pola sama seperti `commitUploadBatch`
  // (`docs/DECISIONS.md` 2026-09-14, sub-langkah 2b-i "Temuan sampingan": `${JSON.stringify(obj)}::jsonb`
  // DOUBLE-ENCODE, tersimpan sebagai jsonb SCALAR STRING (`jsonb_typeof` = 'string'), bukan array —
  // ditemukan lewat tes `ekstrakBarisTtVideo`/`is_akun_toko` sesi ini yang PERTAMA KALI menembus
  // `validasiIdentitasTiktok` cabang `tolak` dengan `akunKontenToko` non-kosong (`.join()` melempar
  // pada string, bukan array; cabang `cocok`/`usulkan_ikat` "kebetulan lolos" sebelumnya karena
  // `.includes()` pada STRING adalah substring-match, bukan keanggotaan array sungguhan).
  const rows = await sql<{ id: number }[]>`
    insert into client_platforms (client_id, platform, active, shop_id, akun_konten_toko, created_by)
    values (${clientId}, ${platform}, true, ${shopId}, ${akunKontenToko ? sql.json(akunKontenToko as never) : null}, 'ZZ-TEST')
    returning id`;
  return rows[0].id;
}

afterAll(async () => {
  if (!sql) return;
  await sql`delete from employees where employee_id = ${OWNER_AM}`;
  await sql.end();
});

afterEach(async () => {
  if (!sql) return;
  // pdt_upload_batch/pdt_file (commitUploadBatch, FK ke clients/client_platforms) dulu —
  // urutan penghapusan mengikuti arah FK, sama seperti test lain di repo ini. audit_log
  // SENGAJA tidak dibersihkan — append-only (trigger menolak DELETE juga, bukan cuma UPDATE),
  // baris uji menumpuk seperti test suite lain yang menembus sm_transition/insertAudit.
  await sql`delete from pdt_file where batch_id in (select id from pdt_upload_batch where client_id like 'CLI-ZPDT-%')`;
  // pdt_fact_ads (G1-09 sub-langkah 2b-ii) — FK ke client_platforms TANPA ON DELETE CASCADE
  // (migrasi G1-01), jadi harus dibersihkan SEBELUM client_platforms atau FK menolak DELETE.
  await sql`delete from pdt_fact_ads where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_content (G1-09 sub-langkah 2b-ii, modul kedua tt_video) — sama alasan.
  await sql`delete from pdt_fact_content where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_sku_master (G1-09 sub-langkah 2b-ii, modul KETIGA) — sama alasan (FK ke client_platforms
  // TANPA ON DELETE CASCADE).
  await sql`delete from pdt_sku_master where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_creator_period (G1-09 sub-langkah 2b-ii, modul KEEMPAT tt_transaction_creator) — sama alasan.
  await sql`delete from pdt_fact_creator_period where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_sku_period (G1-09 sub-langkah 2b-ii, modul KEDELAPAN shopee_ams_produk, sesi 23) —
  // sama alasan (FK ke client_platforms, kolom baru migrasi 20261025010000, TANPA ON DELETE CASCADE).
  await sql`delete from pdt_fact_sku_period where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_shop_daily (sesi 34, riset G2-01, tt_shop_analytics) — sama alasan (FK ke
  // pdt_upload_batch TANPA ON DELETE CASCADE).
  await sql`delete from pdt_fact_shop_daily where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_laporan_publikasi/pdt_laporan_insight (M20 Gelombang C) — FK ke pdt_laporan_kiriman.id
  // TANPA ON DELETE CASCADE, jadi harus dibersihkan SEBELUM pdt_laporan_kiriman di bawah.
  // pdt_laporan_insight menolak DELETE (append-only, `trg_pdt_laporan_insight_frozen`) —
  // langkah sama `dailyactivity.test.ts` untuk `daily_activities`: nonaktifkan trigger
  // sementara, hapus, aktifkan lagi.
  await sql`delete from pdt_laporan_publikasi where kiriman_id in (
    select id from pdt_laporan_kiriman where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%'))`;
  await sql`alter table pdt_laporan_insight disable trigger trg_pdt_laporan_insight_frozen`;
  try {
    await sql`delete from pdt_laporan_insight where kiriman_id in (
      select id from pdt_laporan_kiriman where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%'))`;
  } finally {
    await sql`alter table pdt_laporan_insight enable trigger trg_pdt_laporan_insight_frozen`;
  }
  // pdt_laporan_kiriman (kirimLaporanPdt, Flow B langkah 4) — FK ke client_platforms TANPA
  // ON DELETE CASCADE, sama alasan baris-baris di atas.
  await sql`delete from pdt_laporan_kiriman where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_kesehatan_penalti (G2-01-SHOPEE-KESEHATAN-WRITER) — sama alasan (FK ke
  // client_platforms/pdt_upload_batch TANPA ON DELETE CASCADE).
  await sql`delete from pdt_fact_kesehatan_penalti where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_layanan_chat (G3-02a) — sama alasan (FK ke client_platforms/pdt_upload_batch
  // TANPA ON DELETE CASCADE).
  await sql`delete from pdt_fact_layanan_chat where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_promo (G4-03 aksi 4) — sama alasan (FK ke client_platforms/pdt_upload_batch
  // TANPA ON DELETE CASCADE).
  await sql`delete from pdt_fact_promo where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_fact_video_periode (2026-11-12) — sama alasan (FK ke client_platforms/pdt_upload_batch
  // TANPA ON DELETE CASCADE).
  await sql`delete from pdt_fact_video_periode where client_platform_id in (select id from client_platforms where created_by like 'ZZ-%')`;
  // pdt_usulan (G4-03, mesin verdict) — FK ke pdt_upload_batch TANPA ON DELETE CASCADE, jadi
  // harus dibersihkan SEBELUM pdt_upload_batch. Sebelum aksi 6 (SHP-KREATOR-AKTIF, yang menyala
  // tanpa syarat saat nol kreator aktif) baris ini tidak pernah lahir dari batch Shopee fixture
  // berkas ini (ROAS/ACoS fixture selalu sehat/tanpa pdt_fact_ads) — sekarang SELALU lahir untuk
  // setiap batch Shopee verified yang di sini nol pdt_fact_creator_period-nya.
  await sql`delete from pdt_usulan where batch_id in (select id from pdt_upload_batch where client_id like 'CLI-ZPDT-%')`;
  await sql`delete from pdt_upload_batch where client_id like 'CLI-ZPDT-%'`;
  await sql`delete from client_platforms where created_by like 'ZZ-%'`;
  await sql`delete from clients where created_by like 'ZZ-%'`;
  // pdt_benchmark (G2-02, tambahVersiBenchmark) — append-only/frozen
  // (`trg_pdt_benchmark_frozen` menolak UPDATE/DELETE). Baris seed migrasi
  // (`dibuat_oleh = 'SYSTEM'` — versi 1/2 TikTok `20261030010000`/
  // `20261104010000`, versi 3 Shopee `20261114010000`, G4-03) HARUS bertahan
  // setiap run; baris yang lahir dari `tambahVersiBenchmark` di berkas ini
  // SELALU ber-`dibuat_oleh = actor.employeeId` (never `'SYSTEM'`, lihat
  // `tambahVersiBenchmark`), jadi disaring lewat itu — BUKAN `versi > N`
  // (nomor absolut berubah tiap kali seed baru ditambah; menyaring pencipta
  // aman terhadap seed berikutnya). Trigger dimatikan sebagai superuser dan
  // dipulihkan di `finally` — pola sama `productexchange.test.ts`
  // (`px_eligibility_policy`) — supaya kegagalan cleanup tidak pernah
  // meninggalkan tabel bisa ditulis untuk tes berikutnya. Harus berjalan
  // SETELAH `pdt_laporan_kiriman` di atas (baris itu FK ke
  // `pdt_benchmark.versi`, jadi harus sudah kosong dulu).
  await sql`alter table pdt_benchmark disable trigger trg_pdt_benchmark_frozen`;
  try {
    await sql`delete from pdt_benchmark where dibuat_oleh <> 'SYSTEM'`;
  } finally {
    await sql`alter table pdt_benchmark enable trigger trg_pdt_benchmark_frozen`;
  }
});

const OWNER_AM = 'ZPDT-AM-DB';
const ownerActor = () => ({ employeeId: OWNER_AM, role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const otherAm = () => ({ employeeId: 'ZPDT-AM-LAIN', role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const leadActor = () => ({ employeeId: 'ZPDT-SPV-DB', role: permission.makeRole({ division: 'Account', level: 'spv' }) });

// commitUploadBatch menulis pdt_upload_batch.dibuat_oleh (FK employees) — OWNER_AM harus jadi
// baris employees sungguhan (pola sama auth.test.ts insertEmployee), beda dari clients/
// client_platforms.created_by yang tidak ber-FK ke employees.
beforeAll(async () => {
  if (!sql) return;
  await sql`
    insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${OWNER_AM}, 'AM Uji PDT', 'zpdt-am-db@mea.co.id', 'Account', 'Account Manager', true, 'SYSTEM')
    on conflict (employee_id) do nothing`;
});

const decodeGagalBerkas = (nama: string, pesan: string): PdtPreviewBerkasInput => ({
  nama, sha256: null, bytes: null, ditolakPagar: null, decodeGagal: pesan, aoa: null, sheets: null, modulTerdeteksi: null, ambiguous: false, matches: [],
});

const ditolakPagarBerkas = (nama: string, pesan: string): PdtPreviewBerkasInput => ({
  nama, sha256: null, bytes: null, ditolakPagar: { pesan }, decodeGagal: null, aoa: null, sheets: null, modulTerdeteksi: null, ambiguous: false, matches: [],
});

/** Berkas shopee_ads_cpc LENGKAP (seluruh kolomDipanen + preamble) — cukup untuk status 'ok' dan sinyal identitas/periode. */
function shopeeAdsCpcBerkas(nama: string, idToko: string, periode: string): PdtPreviewBerkasInput {
  const header = [
    'ID Toko', 'Periode', 'Kode Produk', 'Dilihat', 'Jumlah Klik', 'Konversi', 'Biaya',
    'nama iklan', 'omzet penjualan', 'Efektifitas Iklan', 'Persentase Biaya Iklan terhadap Penjualan dari Iklan (ACOS)',
  ];
  const aoa: unknown[][] = [
    [`ID Toko: ${idToko}`],
    ['Username: tokoku'],
    ['Nama Toko: Toko Saya'],
    [`Periode: ${periode}`],
    [],
    [],
    [],
    header,
    ['P1', '01/07/2026', 'PRD-1', '100', '10', '2', '5000', 'Iklan A', '200000', '4x', '2,5'],
  ];
  return { nama, sha256: 'sha-cpc', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'shopee_ads_cpc', ambiguous: false, matches: ['shopee_ads_cpc'] };
}

/**
 * Berkas `shopee_ads_live` LENGKAP (seluruh `kolomDipanen`) — modul PERTAMA
 * yang dipetakan ke `pdt_fact_ads` (G1-09 sub-langkah 2b-ii, `fakta.ts`
 * `@cdps/core`). Tidak membawa preamble toko (`MODUL_PREAMBLE_SHOPEE` hanya
 * ketiga modul iklan CPC/Search/Live BUKAN — lihat `pdt.ts`, tapi khusus
 * modul ini pratinjau/komentar `MODUL_PREAMBLE_SHOPEE` menyebut ketiganya;
 * fixture ini tetap menambahkan preamble sama seperti `shopeeAdsCpcBerkas`
 * supaya identitas/periode batch bisa diselesaikan tanpa berkas lain).
 */
function shopeeAdsLiveBerkas(nama: string, idToko: string, periode: string, baris: readonly [string, string, string, string, string, string][]): PdtPreviewBerkasInput {
  const header = ['Nama Iklan', 'ID Iklan', 'Penonton', 'Pesanan', 'Omzet', 'Biaya', 'Efektifitas Iklan'];
  const aoa: unknown[][] = [
    [`ID Toko: ${idToko}`],
    ['Username: tokoku'],
    ['Nama Toko: Toko Saya'],
    [`Periode: ${periode}`],
    [],
    [],
    header,
    ...baris.map(([namaIklan, idIklan, penonton, pesanan, omzet, biaya]) => [namaIklan, idIklan, penonton, pesanan, omzet, biaya, '10']),
  ];
  return { nama, sha256: 'sha-adslive', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'shopee_ads_live', ambiguous: false, matches: ['shopee_ads_live'] };
}

/**
 * `shopee_ads_cpc` LENGKAP untuk uji `pdt_fact_ads` (G1-09 sub-langkah 2b-ii,
 * modul KEENAM) — parametrized per baris iklan, pola sama `shopeeAdsLiveBerkas`.
 * `Kode Produk` diikutkan di header/baris (boleh `'-'`, sama seperti baris
 * "Shop GMV Max" sample Fim Motor asli) untuk membuktikan kolom itu TIDAK
 * dipakai sebagai `kampanye_id` (lihat `fakta.ts` docblock).
 */
function shopeeAdsCpcBerkasLengkap(
  nama: string,
  idToko: string,
  periode: string,
  baris: readonly [string, string, string, string, string, string, string][],
): PdtPreviewBerkasInput {
  const header = [
    'nama iklan', 'Kode Produk', 'Dilihat', 'Jumlah Klik', 'Konversi', 'omzet penjualan', 'Biaya', 'Efektifitas Iklan',
    'Persentase Biaya Iklan terhadap Penjualan dari Iklan (ACOS)',
  ];
  const aoa: unknown[][] = [
    [`ID Toko: ${idToko}`],
    ['Username: tokoku'],
    ['Nama Toko: Toko Saya'],
    [`Periode: ${periode}`],
    [],
    [],
    header,
    ...baris.map(([namaIklan, kodeProduk, dilihat, klik, konversi, omzet, biaya]) => [namaIklan, kodeProduk, dilihat, klik, konversi, omzet, biaya, '10%']),
  ];
  return { nama, sha256: 'sha-adscpc-lengkap', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'shopee_ads_cpc', ambiguous: false, matches: ['shopee_ads_cpc'] };
}

/**
 * `shopee_ads_search` LENGKAP untuk uji `pdt_fact_ads` (G1-09 sub-langkah
 * 2b-ii, modul KETUJUH, sesi 22) — parametrized per baris [namaIklan,
 * kataPencarian, dilihat, klik, konversi, omzet, biaya], pola sama
 * `shopeeAdsCpcBerkasLengkap`.
 */
function shopeeAdsSearchBerkasLengkap(
  nama: string,
  idToko: string,
  periode: string,
  baris: readonly [string, string, string, string, string, string, string][],
): PdtPreviewBerkasInput {
  const header = [
    'Nama Iklan', 'Kata Pencarian', 'Dilihat', 'Jumlah Klik', 'Konversi', 'Omzet Penjualan', 'Biaya', 'Efektifitas Iklan',
  ];
  const aoa: unknown[][] = [
    [`ID Toko: ${idToko}`],
    ['Username: tokoku'],
    ['Nama Toko: Toko Saya'],
    [`Periode: ${periode}`],
    [],
    [],
    header,
    ...baris.map(([namaIklan, kataPencarian, dilihat, klik, konversi, omzet, biaya]) => [namaIklan, kataPencarian, dilihat, klik, konversi, omzet, biaya, '5.24']),
  ];
  return { nama, sha256: 'sha-adssearch-lengkap', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'shopee_ads_search', ambiguous: false, matches: ['shopee_ads_search'] };
}

/** Berkas tt_video LENGKAP — cukup untuk status 'ok' dan sinyal identitas TikTok ('ID Kreator' terbanyak). */
function ttVideoBerkas(nama: string, idKreator: string): PdtPreviewBerkasInput {
  const header = ['ID Kreator', 'ID Video', 'Waktu', 'Produk', 'VV', 'Likes', 'Dibagikan', 'Klik Produk', 'Nama Kreator', 'Informasi Video', 'GPM (Rp)', 'GMV dari video (Rp)'];
  const aoa: unknown[][] = [
    [], [],
    header,
    [idKreator, 'V1', '01/07/2026', 'Produk A', '100', '10', '2', '5', 'Kreator A', 'info', '1000', '50000'],
    [idKreator, 'V2', '02/07/2026', 'Produk B', '200', '20', '4', '10', 'Kreator A', 'info', '2000', '80000'],
  ];
  return { nama, sha256: 'sha-video', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_video', ambiguous: false, matches: ['tt_video'] };
}

/**
 * Sama seperti `ttVideoBerkas`, + PREAMBLE `'Rentang Tanggal: ...'` (Rule 5,
 * `ekstrakPeriodePreambleTiktok` — DITUTUP via sample asli "Tiktok -
 * Avitaskin.zip", `docs/DECISIONS.md` G1-06-PERIODE-TIKTOK) — `tt_video`
 * sendiri tidak membawa periode (`ttVideoBerkas` polos cukup untuk tes
 * identitas/status berkas yang tidak menyentuh commit, yang MEWAJIBKAN
 * periode batch sah).
 */
function ttVideoBerkasDenganPeriode(nama: string, idKreator: string, rentang: string): PdtPreviewBerkasInput {
  const header = ['ID Kreator', 'ID Video', 'Waktu', 'Produk', 'VV', 'Likes', 'Dibagikan', 'Klik Produk', 'Nama Kreator', 'Informasi Video', 'GPM (Rp)', 'GMV dari video (Rp)'];
  const aoa: unknown[][] = [
    [`Rentang Tanggal: ${rentang}`], [],
    header,
    [idKreator, 'V1', '01/07/2026', 'Produk A', '100', '10', '2', '5', 'Kreator A', 'info', '1000', '50000'],
  ];
  return { nama, sha256: 'sha-video', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_video', ambiguous: false, matches: ['tt_video'] };
}

/**
 * `tt_video` LENGKAP untuk uji `pdt_fact_content` (G1-09 sub-langkah 2b-ii,
 * modul kedua) — parametrized per baris video, + PREAMBLE `'Rentang
 * Tanggal: ...'` (sama seperti `ttVideoBerkasDenganPeriode`, tt_video
 * sendiri tidak membawa periode) supaya `commitUploadBatch` (yang
 * MEWAJIBKAN periode sah) bisa dipanggil dengan HANYA berkas ini.
 */
function ttVideoBerkasLengkap(
  nama: string,
  rentang: string,
  baris: readonly [string, string, string, string, string, string, string][],
): PdtPreviewBerkasInput {
  const header = ['ID Kreator', 'ID Video', 'Waktu', 'Produk', 'VV', 'Likes', 'Dibagikan', 'Klik Produk', 'Nama Kreator', 'Informasi Video', 'GPM (Rp)', 'GMV dari video (Rp)'];
  const aoa: unknown[][] = [
    [`Rentang Tanggal: ${rentang}`], [],
    header,
    ...baris.map(([idKreator, idVideo, vv, likes, dibagikan, klikProduk, gmv]) => [idKreator, idVideo, '01/07/2026', 'Produk A', vv, likes, dibagikan, klikProduk, 'Kreator', 'info', '1000', gmv]),
  ];
  return { nama, sha256: 'sha-video', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_video', ambiguous: false, matches: ['tt_video'] };
}

// ---------------------------------------------------------------------------
// Fixture rekonsiliasi Shopee (G1-09 sub-langkah 2b-i) — sheet `shopee_shop_stats`
// SUDAH terisolasi per basis (`namaSheet`, G1-09-SHEET-BUKAN-PERTAMA): header
// (HEADER_SHOP_STATS_15, dites `validasiKolomWajib` Rule 9 DAN dibaca
// `parseShopeeShopStatsBasisTerisolasi`, G1-07) diikuti LANGSUNG oleh baris
// ringkasan periode — bentuk PERSIS sample asli terverifikasi (rekonsiliasi.test.ts
// FIM_MOTOR_SHOP_STATS_SIAP_DIKIRIM). Detection (`detectPdtModuleAntarSheet`)
// TIDAK disentuh di sini (fixture domain-level menyuntik `modulTerdeteksi`
// langsung), jadi hanya bentuk baris yang perlu benar, bukan `tandaTanganKolom`.
// ---------------------------------------------------------------------------
const HEADER_SHOP_STATS_15 = [
  'Total Penjualan (IDR)', 'Total Pesanan', 'Penjualan per Pesanan', 'Produk Diklik', 'Total Pengunjung',
  'Tingkat Konversi Pesanan', 'Pesanan Dibatalkan', 'Penjualan Dibatalkan', 'Pesanan Dikembalikan',
  'Penjualan Dikembalikan', 'Pembeli', 'Total Pembeli Baru', 'Total Pembeli Saat Ini',
  'Total Potensi Pembeli', 'Tingkat Pembelian Berulang',
];

function shopeeShopStatsBerkas(nama: string, gmvSiapKirim: number, pesananSiapKirim: number): PdtPreviewBerkasInput {
  const dataRow15 = [String(gmvSiapKirim), String(pesananSiapKirim), '0', '0', '500', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'];
  const aoa: unknown[][] = [HEADER_SHOP_STATS_15, dataRow15];
  return {
    nama, sha256: 'sha-shopstats', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_shop_stats', ambiguous: false, matches: ['shopee_shop_stats'],
  };
}

/** Bentuk sheet basis asli `shopee_shop_stats` (mis. 'Pesanan Siap Dikirim'): header + ringkasan periode penuh + baris kosong + header berulang + baris harian — sama pola `shopStatsBasisAoa` (`@cdps/core` `fakta.test.ts`). */
function shopStatsBasisAoaDomain(gmvTotal: number, pesananTotal: number, dailyRows: readonly (readonly string[])[]): (readonly unknown[])[] {
  const header = [
    'Tanggal', 'Total Penjualan (IDR)', 'Total Pesanan', 'Penjualan per Pesanan', 'Produk Diklik', 'Total Pengunjung',
    'Tingkat Konversi Pesanan', 'Pesanan Dibatalkan', 'Penjualan Dibatalkan', 'Pesanan Dikembalikan',
    'Penjualan Dikembalikan', 'Pembeli', 'Total Pembeli Baru', 'Total Pembeli Saat Ini',
    'Total Potensi Pembeli', 'Tingkat Pembelian Berulang',
  ];
  return [
    header,
    ['01-07-2026-31-07-2026', String(gmvTotal), String(pesananTotal), '0', '0', '0', '0%', '0', '0', '0', '0', '0', '0', '0', '0', '0%'],
    [],
    header,
    ...dailyRows,
  ];
}

/**
 * `shopee_shop_stats` DENGAN `sheets` TIGA BASIS (sesi 34 lanjutan,
 * G1-09-2BII-SHOPDAILY-SHOPEE) — beda dari `shopeeShopStatsBerkas` (di bawah,
 * hanya `aoa` satu basis untuk tes rekonsiliasi G1-07). `aoa` terkunci ke
 * 'Pesanan Siap Dikirim' (`namaSheet` modul, `modules.ts`), `sheets` membawa
 * ketiganya lewat `PdtModuleDef.sheetTambahan` — pola persis bentuk asli yang
 * `apps/api` `decodeSheetsRelevan` hasilkan dari workbook 12-sheet sungguhan.
 */
function shopeeShopStatsBerkasTigaBasis(
  nama: string,
  basisRows: { dibuat: readonly (readonly string[])[]; siapDikirim: readonly (readonly string[])[]; dibayar: readonly (readonly string[])[] },
): PdtPreviewBerkasInput {
  const aoaDibuat = shopStatsBasisAoaDomain(0, 0, basisRows.dibuat);
  const aoaSiapDikirim = shopStatsBasisAoaDomain(0, 0, basisRows.siapDikirim);
  const aoaDibayar = shopStatsBasisAoaDomain(0, 0, basisRows.dibayar);
  const sheets = new Map<string, readonly (readonly unknown[])[]>([
    ['Pesanan Dibuat', aoaDibuat],
    ['Pesanan Siap Dikirim', aoaSiapDikirim],
    ['Pesanan Dibayar', aoaDibayar],
  ]);
  return {
    nama, sha256: 'sha-shopstats-3basis', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa: aoaSiapDikirim, sheets, modulTerdeteksi: 'shopee_shop_stats', ambiguous: false, matches: ['shopee_shop_stats'],
  };
}

const HEADER_PARENT_SKU = [
  'Kode Produk', 'Kode Variasi', 'SKU Induk', 'Total Penjualan (Pesanan Dibuat) (IDR)',
  'Penjualan (Pesanan Siap Dikirim) (IDR)', 'Jumlah Produk Dilihat', 'Produk Diklik',
  'Tingkat Konversi (Pesanan yang Dibuat)', 'repeat order', 'Pengunjung Produk (Kunjungan)',
];

function shopeeParentSkuBerkas(nama: string, gmvSiapKirimTotal: number): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_PARENT_SKU,
    // 'Kode Variasi' = '-' ⇒ baris PARENT (G1-07-SHOPEE-DOBEL-HITUNG, docs/DECISIONS.md
    // 2026-09-18) — sumShopeeParentSkuGmv HANYA menjumlah baris ini, persis bentuk asli.
    ['P1', '-', 'SKU1', String(gmvSiapKirimTotal), String(gmvSiapKirimTotal), '100', '10', '5%', '10%', '50'],
  ];
  return {
    nama, sha256: 'sha-parentsku', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_parent_sku', ambiguous: false, matches: ['shopee_parent_sku'],
  };
}

describeDb('previewUploadBatch (G1-09) — gerbang izin + platform', () => {
  it('404 pada client_platform_id yang tidak ada', async () => {
    await expect(previewUploadBatch(sql, ownerActor(), 999999999, [])).rejects.toBeInstanceOf(NotFoundError);
  });

  it('403 untuk AM yang bukan pemilik klien (dan bukan lead/Director)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    await expect(previewUploadBatch(sql, otherAm(), cpId, [])).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lead Account boleh membaca pratinjau batch klien siapa pun', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const hasil = await previewUploadBatch(sql, leadActor(), cpId, []);
    expect(hasil.platform).toBe('shopee');
  });

  it('platform Tokopedia/Lazada/Others ⇒ ValidationError (PDT-22, manual saja)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Tokopedia');
    await expect(previewUploadBatch(sql, ownerActor(), cpId, [])).rejects.toBeInstanceOf(ValidationError);
  });

  it('moduleOptions hanya modul platform batch ini (bukan lintas platform)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, []);
    expect(hasil.moduleOptions.length).toBeGreaterThan(0);
    expect(hasil.moduleOptions.some((m) => m.kode === 'shopee_shop_stats')).toBe(false);
    expect(hasil.moduleOptions.some((m) => m.kode === 'tt_video')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// siapkanUploadBatch (G1-09-BODY-BESAR, docs/DECISIONS.md 2026-09-13) — gerbang
// izin + path staging SEBELUM upload. Gerbang identik previewUploadBatch;
// cakupan di sini murni memastikan fungsi BARU ini memakai gerbang yang sama
// (bukan menduplikasi logikanya dengan bug baru) + bentuk path staging.
// ---------------------------------------------------------------------------
describeDb('siapkanUploadBatch (G1-09-BODY-BESAR) — gerbang izin + path staging', () => {
  it('404 pada client_platform_id yang tidak ada', async () => {
    await expect(siapkanUploadBatch(sql, ownerActor(), 999999999)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('403 untuk AM yang bukan pemilik klien (dan bukan lead/Director)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    await expect(siapkanUploadBatch(sql, otherAm(), cpId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('platform Tokopedia/Lazada/Others ⇒ ValidationError (PDT-22, manual saja) — SEBELUM path staging dibuat', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Tokopedia');
    await expect(siapkanUploadBatch(sql, ownerActor(), cpId)).rejects.toBeInstanceOf(ValidationError);
  });

  it('AM pemilik ⇒ path staging di bawah _staging/{client_id}/{client_platform_id}/, bukan path final Rule 44', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const hasil = await siapkanUploadBatch(sql, ownerActor(), cpId);
    expect(hasil.clientPlatformId).toBe(cpId);
    expect(hasil.stagingPath).toMatch(new RegExp(`^_staging/${clientId}/${cpId}/[0-9a-f-]{36}\\.zip$`));
  });

  it('dua panggilan berturut-turut ⇒ path staging berbeda (nol tabrakan)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const a = await siapkanUploadBatch(sql, ownerActor(), cpId);
    const b = await siapkanUploadBatch(sql, ownerActor(), cpId);
    expect(a.stagingPath).not.toBe(b.stagingPath);
  });

  it('lead Account boleh menyiapkan upload batch klien siapa pun', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const hasil = await siapkanUploadBatch(sql, leadActor(), cpId);
    expect(hasil.stagingPath).toContain(`_staging/${clientId}/${cpId}/`);
  });
});

describeDb('previewUploadBatch (G1-09) — status per berkas', () => {
  async function fixture(platform = 'Shopee'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, platform);
  }

  it('ditolakPagar ⇒ status ditolak_pagar, pesan apa adanya', async () => {
    const cpId = await fixture();
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [ditolakPagarBerkas('a.zip', '[berkas terenkripsi]')]);
    expect(hasil.berkas).toEqual([
      expect.objectContaining({ nama: 'a.zip', status: 'ditolak_pagar', pesan: '[berkas terenkripsi]', modulKode: null }),
    ]);
  });

  it('decodeGagal ⇒ status gagal, pesan = pesan decode (Rule 10 — "berkas tidak diunggah" tidak pernah dipakai)', async () => {
    const cpId = await fixture();
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [decodeGagalBerkas('b.xlsx', 'berkas tidak berisi sheet apa pun')]);
    expect(hasil.berkas[0]).toMatchObject({ status: 'gagal', pesan: 'berkas tidak berisi sheet apa pun' });
    expect(hasil.berkas[0].pesan).not.toContain('tidak diunggah');
  });

  it('ambiguous (>1 modul cocok) ⇒ status perlu_pilih_modul, menyebut daftar modul', async () => {
    const cpId = await fixture();
    const input: PdtPreviewBerkasInput = {
      nama: 'c.xlsx', sha256: 's', bytes: 1, ditolakPagar: null, decodeGagal: null,
      aoa: [['x']], sheets: null, modulTerdeteksi: null, ambiguous: true, matches: ['shopee_diskon', 'shopee_flash_sale'],
    };
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [input]);
    expect(hasil.berkas[0].status).toBe('perlu_pilih_modul');
    expect(hasil.berkas[0].pesan).toContain('shopee_diskon');
    expect(hasil.berkas[0].pesan).toContain('shopee_flash_sale');
  });

  it('nol modul cocok (bukan ambiguous) ⇒ status perlu_pilih_modul juga, pesan berbeda', async () => {
    const cpId = await fixture();
    const input: PdtPreviewBerkasInput = {
      nama: 'd.xlsx', sha256: 's', bytes: 1, ditolakPagar: null, decodeGagal: null,
      aoa: [['x']], sheets: null, modulTerdeteksi: null, ambiguous: false, matches: [],
    };
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [input]);
    expect(hasil.berkas[0].status).toBe('perlu_pilih_modul');
    expect(hasil.berkas[0].pesan).toContain('tidak dikenali');
  });

  it('modul terdeteksi, kolom wajib LENGKAP ⇒ status ok, baris header DICARI bukan hint mentah', async () => {
    const cpId = await fixture();
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('e.xlsx', '111', '01/07/2026 - 31/07/2026')]);
    // `ID Toko`/`Periode` (preamble, sengaja masih ada di header fixture ini untuk
    // uji identitas/periode di describeDb lain) BUKAN lagi bagian kolomDipanen
    // sejak sesi 19 (docs/DECISIONS.md modul KEENAM) — keduanya ikut kolomBaru.
    expect(hasil.berkas[0]).toMatchObject({
      status: 'ok', modulKode: 'shopee_ads_cpc', barisHeader: 8, kolomDipanen: 9,
      kolomBaru: ['ID Toko', 'Periode'], pesan: null,
    });
  });

  it('G1-08-SEBAGIAN: kolom wajib LENGKAP tapi kolom opsional (ACOS) HILANG ⇒ status sebagian, pesan menyebut ACOS', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsCpcBerkas('e2.xlsx', '111', '01/07/2026 - 31/07/2026');
    // Buang kolom ACOS (satu-satunya kolomOpsional shopee_ads_cpc) dari header DAN baris data —
    // 8 kolom wajib sisanya tetap lengkap.
    (berkas.aoa as unknown[][])[7] = (berkas.aoa as unknown[][])[7].slice(0, -1);
    (berkas.aoa as unknown[][])[8] = (berkas.aoa as unknown[][])[8].slice(0, -1);
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [berkas]);
    expect(hasil.berkas[0]).toMatchObject({ status: 'sebagian', modulKode: 'shopee_ads_cpc', kolomDipanen: 8 });
    expect(hasil.berkas[0].pesan).toContain('opsional');
    expect(hasil.berkas[0].pesan).toContain('ACOS');
  });

  it('modul terdeteksi, kolom wajib HILANG ⇒ status gagal, pesan menyebut nama kolom (Rule 9)', async () => {
    const cpId = await fixture();
    const input: PdtPreviewBerkasInput = {
      nama: 'f.xlsx', sha256: 's', bytes: 1, ditolakPagar: null, decodeGagal: null,
      aoa: [['Kode Produk', 'Dilihat', 'Biaya']], // shopee_ads_cpc, tapi 6 dari 9 kolomDipanen hilang
      sheets: null, modulTerdeteksi: 'shopee_ads_cpc', ambiguous: false, matches: ['shopee_ads_cpc'],
    };
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [input]);
    expect(hasil.berkas[0].status).toBe('gagal');
    expect(hasil.berkas[0].pesan).toContain("'Konversi'");
  });

  it('kolom di luar whitelist/alias tercatat sebagai kolomBaru (Rule 8, NAMA saja)', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsCpcBerkas('g.xlsx', '111', '01/07/2026 - 31/07/2026');
    (berkas.aoa as unknown[][])[7] = [...(berkas.aoa as unknown[][])[7], 'Kolom Rahasia Baru'];
    (berkas.aoa as unknown[][])[8] = [...(berkas.aoa as unknown[][])[8], 'nilai-rahasia'];
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [berkas]);
    // `ID Toko`/`Periode` JUGA kolomBaru sekarang (preamble, bukan kolomDipanen sejak sesi 19).
    expect(hasil.berkas[0].kolomBaru).toEqual(['ID Toko', 'Periode', 'Kolom Rahasia Baru']);
  });
});

describeDb('previewUploadBatch (G1-09) — identitas (Rule 2-4) + periode (Rule 5)', () => {
  it('Shopee, shop_id belum terikat ⇒ usulkan_ikat dari preamble; periode dari preamble', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', null);
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')]);
    expect(hasil.identitas).toEqual({ status: 'usulkan_ikat', usulan: '938284780' });
    expect(hasil.periode).toEqual({ status: 'ok', mulai: '2026-07-01', selesai: '2026-07-31' });
  });

  it('G1-08-SEBAGIAN: berkas status sebagian TETAP dipakai untuk identitas/periode (beda dari gagal)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', null);
    const berkas = shopeeAdsCpcBerkas('a2.xlsx', '938284780', '01/07/2026 - 31/07/2026');
    (berkas.aoa as unknown[][])[7] = (berkas.aoa as unknown[][])[7].slice(0, -1); // buang kolom ACOS (opsional)
    (berkas.aoa as unknown[][])[8] = (berkas.aoa as unknown[][])[8].slice(0, -1);
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [berkas]);
    expect(hasil.berkas[0].status).toBe('sebagian');
    expect(hasil.identitas).toEqual({ status: 'usulkan_ikat', usulan: '938284780' });
    expect(hasil.periode).toEqual({ status: 'ok', mulai: '2026-07-01', selesai: '2026-07-31' });
  });

  it('Shopee, ID Toko berkas ≠ shop_id tersimpan ⇒ tolak, menyebut KEDUA nilai', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', 'SHOP-LAMA');
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')]);
    expect(hasil.identitas.status).toBe('tolak');
    expect((hasil.identitas as { pesan: string }).pesan).toContain('938284780');
    expect((hasil.identitas as { pesan: string }).pesan).toContain('SHOP-LAMA');
  });

  it('Shopee tanpa satu pun berkas Ads ber-preamble ⇒ tidak_dapat_divalidasi', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', 'SHOP-1');
    const header = ['Pesanan Dibuat', 'Total Pengunjung']; // shopee_shop_stats, tak ada preamble
    const berkas: PdtPreviewBerkasInput = {
      nama: 'stats.xlsx', sha256: 's', bytes: 1, ditolakPagar: null, decodeGagal: null,
      aoa: [header], sheets: null, modulTerdeteksi: 'shopee_shop_stats', ambiguous: false, matches: ['shopee_shop_stats'],
    };
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [berkas]);
    expect(hasil.identitas.status).toBe('tidak_dapat_divalidasi');
  });

  it('TikTok, akun_konten_toko belum terikat ⇒ cocok + peringatan (NON-blocking sejak 2026-12-11, bukan usulkan_ikat)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [ttVideoBerkas('v.xlsx', 'kreator-a')]);
    expect(hasil.identitas.status).toBe('cocok');
    expect((hasil.identitas as { peringatan?: string }).peringatan).toContain('kreator-a');
  });

  it('TikTok, ID Kreator terdaftar di akun_konten_toko ⇒ cocok', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, ['kreator-a', 'kreator-b']);
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [ttVideoBerkas('v.xlsx', 'kreator-a')]);
    expect(hasil.identitas).toEqual({ status: 'cocok' });
  });

  it('nol berkas ber-status ok ⇒ periode null (bukan objek "tolak")', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [decodeGagalBerkas('x.xlsx', 'rusak')]);
    expect(hasil.periode).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2a) — Flow A langkah 6 (batch/berkas)
// + langkah 9 (error path). Beda dari previewUploadBatch: baris
// pdt_upload_batch/pdt_file SUNGGUHAN ditulis di sini — setiap test yang
// menegaskan isi baris query langsung ke DB, bukan cuma nilai balik fungsi.
// ---------------------------------------------------------------------------
interface BatchRow {
  id: number;
  status: string;
  alasan_ditolak: string | null;
  reconcile_delta_pct: string | null; // numeric — datang sebagai string dari driver
  periode_mulai: string | Date;
  periode_selesai: string | Date;
  parser_versi: number;
  identitas_sumber: unknown;
  retensi_sampai: string | Date;
  retensi_alasan: string | null;
  raw_path: string | null;
  raw_sha256: string | null;
  raw_bytes: string | null;
  raw_entri: number | null;
  raw_entri_dilewati: number | null;
  menggantikan_batch_id: string | null; // bigint — string dari driver
}

async function loadBatch(id: number): Promise<BatchRow> {
  const rows = await sql<BatchRow[]>`select * from pdt_upload_batch where id = ${id}`;
  return rows[0];
}

interface FileRow {
  modul_kode: string | null;
  nama_entri: string;
  sha256: string;
  bytes: string; // bigint — datang sebagai string dari driver
  baris_header: number;
  deteksi_oleh: string;
  kolom_dipanen: number;
  kolom_baru: string[];
  parse_status: string;
  parse_error: string | null;
}

async function loadFiles(batchId: number): Promise<FileRow[]> {
  return sql<FileRow[]>`select * from pdt_file where batch_id = ${batchId} order by nama_entri`;
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2a) — gerbang izin + platform', () => {
  it('404 pada client_platform_id yang tidak ada', async () => {
    await expect(commitUploadBatch(sql, ownerActor(), 999999999, [], [])).rejects.toBeInstanceOf(NotFoundError);
  });

  it('403 untuk AM yang bukan pemilik klien (dan bukan lead/Director)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    await expect(commitUploadBatch(sql, otherAm(), cpId, [], [])).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('platform Tokopedia/Lazada/Others ⇒ ValidationError (PDT-22, manual saja)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Tokopedia');
    await expect(commitUploadBatch(sql, ownerActor(), cpId, [], [])).rejects.toBeInstanceOf(ValidationError);
  });

  it('override modul di luar platform toko ini ⇒ ValidationError', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const overrides: PdtCommitOverride[] = [{ nama: 'a.xlsx', modulKode: 'tt_video' }];
    await expect(commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '111', '01/07/2026 - 31/07/2026')], overrides))
      .rejects.toBeInstanceOf(ValidationError);
  });
});

describeDb('commitUploadBatch (G1-09 sub-langkah 2a) — batas periode (Rule 5): nol baris bila periode tidak sah', () => {
  it('nol berkas ber-status ok ⇒ ValidationError, NOL baris pdt_upload_batch ditulis', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    await expect(commitUploadBatch(sql, ownerActor(), cpId, [decodeGagalBerkas('x.xlsx', 'rusak')], []))
      .rejects.toBeInstanceOf(ValidationError);
    const rows = await sql`select id from pdt_upload_batch where client_id = ${clientId}`;
    expect(rows.length).toBe(0);
  });

  it('berkas dari bulan kalender berbeda ⇒ ValidationError, NOL baris pdt_upload_batch ditulis', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const juli = shopeeAdsCpcBerkas('juli.xlsx', '111', '01/07/2026 - 31/07/2026');
    const agustus = shopeeAdsCpcBerkas('agustus.xlsx', '111', '01/08/2026 - 31/08/2026');
    await expect(commitUploadBatch(sql, ownerActor(), cpId, [juli, agustus], [])).rejects.toBeInstanceOf(ValidationError);
    const rows = await sql`select id from pdt_upload_batch where client_id = ${clientId}`;
    expect(rows.length).toBe(0);
  });
});

describeDb('commitUploadBatch (G1-09 sub-langkah 2a) — status batch dari identitas (Rule 2-4)', () => {
  it("identitas 'tolak' (ID Toko ≠ shop_id tersimpan) ⇒ status ditolak, alasan_ditolak terisi, TETAP tersimpan (Flow A langkah 9)", async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', 'SHOP-LAMA');
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    expect(persiapan.status).toBe('ditolak');
    expect(persiapan.alasanDitolak).toContain('938284780');
    const row = await loadBatch(persiapan.batchId);
    expect(row.status).toBe('ditolak');
    expect(row.alasan_ditolak).toBe(persiapan.alasanDitolak);
    expect(row.retensi_alasan).toBe('ditolak');
  });

  it("identitas 'usulkan_ikat' (shop_id belum terikat) ⇒ status identitas_belum_terikat, identitas_sumber terisi, client_platforms.shop_id TIDAK berubah (AM belum konfirmasi)", async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', null);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    expect(persiapan.status).toBe('identitas_belum_terikat');
    const row = await loadBatch(persiapan.batchId);
    expect(row.status).toBe('identitas_belum_terikat');
    expect(row.identitas_sumber).toEqual({ shop_id: '938284780', username: 'tokoku', nama_toko: 'Toko Saya' });
    const cp = await sql`select shop_id from client_platforms where id = ${cpId}`;
    expect(cp[0].shop_id).toBeNull();
  });

  it("identitas 'cocok' TikTok ⇒ status parsing (batch tidak membawa tt_shop_analytics/tt_product_analytics untuk rekonsiliasi — lihat describeDb rekonsiliasi TikTok di bawah untuk jalur lengkapnya)", async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, ['kreator-a']);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [ttVideoBerkasDenganPeriode('v.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026')], []);
    expect(persiapan.status).toBe('parsing');
    expect(persiapan.reconcileDeltaPct).toBeNull();
    const row = await loadBatch(persiapan.batchId);
    expect(row.status).toBe('parsing');
    expect(row.retensi_alasan).toBe('default');
  });

  it("identitas 'tidak_dapat_divalidasi' (nol sinyal identitas di batch, TAPI periode tetap terbaca dari kolom lain) ⇒ status parsing juga (advisory, bukan pagar blokir)", async () => {
    // shopee_shop_stats/shopee_parent_sku dkk TIDAK PERNAH membawa periode sendiri (Rule 5 ayat
    // 2 — mewarisi dari berkas lain), jadi Shopee tanpa satu pun berkas Ads 'ok' TIDAK BISA
    // punya periode valid (lihat ekstrakPreambleShopee/MODUL_PREAMBLE_SHOPEE) — kombinasi
    // "tidak_dapat_divalidasi + periode valid" hanya mungkin di TikTok, yang membaca periode
    // dari PREAMBLE SETIAP berkas 'ok' (ekstrakPeriodePreambleTiktok, DITUTUP via sample asli
    // "Tiktok - Avitaskin.zip" — docs/DECISIONS.md G1-06-PERIODE-TIKTOK), independen dari
    // 'ID Kreator'. Bentuk preamble persis sample asli (Shop Analytics): baris 0 "Tanggal
    // analisis: ...", baris 1 "Ringkasan data", header di baris 2.
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const header = [
      'GMV', 'Pesanan', 'Pembeli', 'Pesanan SKU', 'Pengunjung', 'Persentase konversi', 'Pendapatan bruto',
      'Pengembalian dana', 'GMV dari LIVE kreator', 'GMV dari LIVE akun tertaut', 'GMV dari video afiliasi',
      'GMV dari video akun tertaut',
    ];
    const dataRow = ['1000000', '10', '8', '12', '500', '2', '1000000', '0', '200000', '100000', '50000', '50000'];
    const berkas: PdtPreviewBerkasInput = {
      nama: 'shop-analytics.xlsx', sha256: 's-sa', bytes: 20, ditolakPagar: null, decodeGagal: null,
      aoa: [['Tanggal analisis: 01/07/2026-31/07/2026'], ['Ringkasan data'], header, dataRow],
      sheets: null, modulTerdeteksi: 'tt_shop_analytics', ambiguous: false, matches: ['tt_shop_analytics'],
    };
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    expect(persiapan.identitas.status).toBe('tidak_dapat_divalidasi');
    expect(persiapan.status).toBe('parsing');
    expect(persiapan.periodeMulai).toBe('2026-07-01');
    expect(persiapan.periodeSelesai).toBe('2026-07-31');
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-i) — rekonsiliasi Shopee (Rule
// 13-16), basis Siap Dikirim, GMV saja (G1-07-PERSKU-PESANAN — nol kolom
// jumlah-pesanan per-SKU terverifikasi di shopee_parent_sku).
// ---------------------------------------------------------------------------
describeDb('commitUploadBatch (G1-09 sub-langkah 2b-i) — rekonsiliasi Shopee', () => {
  async function fixtureCocok(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', '938284780'); // shop_id SUDAH terikat ⇒ identitas 'cocok', gerbang reconciliation terbuka
  }

  it('GMV per-SKU Σ = GMV shop-level (basis Siap Dikirim) ⇒ verified, reconcile_delta_pct = 0', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
      shopeeParentSkuBerkas('parent-sku.xlsx', 1_000_000),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('verified');
    expect(persiapan.reconcileDeltaPct).toBe(0);
    const row = await loadBatch(persiapan.batchId);
    expect(row.status).toBe('verified');
    expect(Number(row.reconcile_delta_pct)).toBe(0);
    expect(row.retensi_alasan).toBe('default'); // 'verified' ikut baris DEFAULT Rule 45, bukan 'ditolak'
  });

  it('GMV per-SKU Σ menyimpang > 0,5% dari shop-level ⇒ ditolak, alasan menyebut selisih GMV', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
      shopeeParentSkuBerkas('parent-sku.xlsx', 500_000), // separuh — jauh > 0,5%
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('ditolak');
    expect(persiapan.alasanDitolak).toContain('selisih rekonsiliasi GMV');
    expect(persiapan.reconcileDeltaPct).toBeCloseTo(50, 0);
    const row = await loadBatch(persiapan.batchId);
    expect(row.status).toBe('ditolak');
    expect(row.retensi_alasan).toBe('ditolak'); // rekonsiliasi-ditolak ikut baris +30 hari yang SAMA seperti identitas-ditolak
  });

  it('hanya shopee_shop_stats TANPA shopee_parent_sku (pasangan tidak lengkap) ⇒ tetap parsing, reconcile_delta_pct null', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('parsing');
    expect(persiapan.reconcileDeltaPct).toBeNull();
  });

  it("identitas 'usulkan_ikat' (shop_id belum terikat) ⇒ rekonsiliasi TIDAK dicoba meski berkas lengkap (identitas gate lebih dulu)", async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', null); // shop_id belum terikat
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
      shopeeParentSkuBerkas('parent-sku.xlsx', 1_000_000),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('identitas_belum_terikat');
    expect(persiapan.reconcileDeltaPct).toBeNull();
  });

  it('batch verified KEDUA untuk (toko, periode) yang sama ⇒ G1-12 supersede otomatis (Rule 36), bukan ValidationError', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
      shopeeParentSkuBerkas('parent-sku.xlsx', 1_000_000),
    ];
    const pertama = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(pertama.status).toBe('verified');
    expect(pertama.menggantikanBatchId).toBeNull();

    const kedua = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(kedua.status).toBe('verified');
    expect(kedua.menggantikanBatchId).toBe(pertama.batchId);

    const lama = await loadBatch(pertama.batchId);
    expect(lama.status).toBe('digantikan');
    const baru = await loadBatch(kedua.batchId);
    expect(baru.status).toBe('verified');
    expect(Number(baru.menggantikan_batch_id)).toBe(Number(pertama.batchId));
  });

  it('batch KEDUA yang hasilnya BUKAN verified (mis. identitas belum terikat) TIDAK menyupersede batch verified lama', async () => {
    const cpId = await fixtureCocok();
    const berkasVerified = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
      shopeeParentSkuBerkas('parent-sku.xlsx', 1_000_000),
    ];
    const pertama = await commitUploadBatch(sql, ownerActor(), cpId, berkasVerified, []);
    expect(pertama.status).toBe('verified');

    // Berkas parsial (hanya ads.xlsx) untuk periode yang SAMA — tidak lolos rekonsiliasi,
    // berhenti di 'parsing'. Batch verified LAMA harus tetap berdiri, bukan ikut tergantikan.
    const kedua = await commitUploadBatch(
      sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('ads2.xlsx', '938284780', '01/07/2026 - 31/07/2026')], [],
    );
    expect(kedua.status).toBe('parsing');
    expect(kedua.menggantikanBatchId).toBeNull();

    const lama = await loadBatch(pertama.batchId);
    expect(lama.status).toBe('verified');
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch — rekonsiliasi TikTok (Rule 13-16). `G1-07-TIKTOK-
// REKONSILIASI` DITUTUP via sample asli "Tiktok - Avitaskin.zip" — BEDA dari
// Shopee, perbandingan pesanan TIDAK dilewati (Σ 'Pesanan SKU' per-SKU
// TERBUKTI sama dengan shop-level di sample asli juga, lihat docblock
// `parseTiktokShopAnalytics`, `@cdps/core` `pdt/rekonsiliasi.ts`).
// ---------------------------------------------------------------------------
// kolomDipanen PERSIS tt_shop_analytics (modules.ts) — Rule 9 memvalidasi SELURUH daftar,
// bukan sebagian, jadi fixture harus membawa keduabelasnya supaya parse_status='ok'.
// Sel pertama '' (kolom label baris, `'Total nilai'`/`'Perubahan persentase'`) — sama pola
// bentuk asli (Shop Analytics_Key metrics_*.xlsx) supaya indeks header==indeks nilai lurus.
const HEADER_TT_SHOP_ANALYTICS = [
  '', 'GMV', 'Pesanan', 'Pembeli', 'Pesanan SKU', 'Pengunjung', 'Persentase konversi', 'Pendapatan bruto',
  'Pengembalian dana', 'GMV dari LIVE kreator', 'GMV dari LIVE akun tertaut', 'GMV dari video afiliasi',
  'GMV dari video akun tertaut',
];

/** `tt_shop_analytics` — preamble persis bentuk asli (`'Tanggal analisis: ...'` + `'Ringkasan data'` sebelum header, `'Total nilai'` tepat sesudahnya). */
function ttShopAnalyticsBerkas(nama: string, gmv: number, pesananSku: number): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    ['Tanggal analisis: 01/07/2026-31/07/2026'],
    ['Ringkasan data'],
    HEADER_TT_SHOP_ANALYTICS,
    ['Total nilai', String(gmv), '10', '8', String(pesananSku), '500', '2', '1000000', '0', '200000', '100000', '50000', '50000'],
  ];
  return {
    nama, sha256: 'sha-tt-shopanalytics', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_shop_analytics', ambiguous: false, matches: ['tt_shop_analytics'],
  };
}

// kolomDipanen PERSIS tt_product_analytics (modules.ts).
const HEADER_TT_PRODUCT_ANALYTICS = [
  'ID Produk', 'GMV', 'GMV dari kreator', 'GMV dari video penjual', 'GMV dari LIVE penjual', 'Pesanan SKU',
  'AOV', 'CTR', 'CTOR', 'Impresi produk', 'Status daftar produk', 'Nama', 'Klik produk',
];

/** `tt_product_analytics` — tidak membawa preamble/periode sendiri (pola sama `shopeeParentSkuBerkas`). */
function ttProductAnalyticsBerkas(nama: string, gmvTotal: number, pesananSkuTotal: number): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_PRODUCT_ANALYTICS,
    ['P1', String(gmvTotal), '0', '0', '0', String(pesananSkuTotal), '0', '0%', '0%', '0', 'Active', 'Produk A', '0'],
  ];
  return {
    nama, sha256: 'sha-tt-productanalytics', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_product_analytics', ambiguous: false, matches: ['tt_product_analytics'],
  };
}

// ---------------------------------------------------------------------------
// 2026-12-11 — identitas TikTok non-blocking + pengaman salah-toko ketat
// (`docs/decisions/2026-12-11-pdt-identitas-tiktok-non-blocking.md`).
// ---------------------------------------------------------------------------
describeDb('2026-12-11 — TikTok: afiliasi terbanyak tidak menolak; salah-toko (ID produk / ZIP) tetap ditolak', () => {
  async function tokoTiktok(akun: string[] | null): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, akun);
  }
  function produk(idProduk: string): PdtPreviewBerkasInput {
    return ttProductAnalyticsBerkasBaris('product-analytics.xlsx', [[idProduk, '1000000', '0', '0', '0', '100', '0%', '0%', '0', '0']]);
  }
  /** Video: afiliasi 323 baris, akun toko 291 baris (kasus nyata `CLI-202608-0008` Medikam Hijamah). */
  function videoMedikam(): PdtPreviewBerkasInput {
    const baris = [
      ...Array.from({ length: 323 }, (_, i) => ['kangdahlan.rsa1', `VA${i}`, '100', '10', '2', '5', '0'] as [string, string, string, string, string, string, string]),
      ...Array.from({ length: 291 }, (_, i) => ['medikam.hijamah', `VT${i}`, '100', '10', '2', '5', '0'] as [string, string, string, string, string, string, string]),
    ];
    return ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', baris);
  }

  it('afiliasi berbaris LEBIH BANYAK dari akun toko ⇒ verified (bukan ditolak), afiliasi is_akun_toko=false', async () => {
    const cpId = await tokoTiktok(['medikam.hijamah']);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [
      videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100), produk(`PMED-${cpId}`),
    ], [], new Date(), { rawSha256: `zip-medikam-${cpId}` });
    expect(persiapan.status).toBe('verified');
    expect(persiapan.alasanDitolak).toBeNull();
    expect(persiapan.identitas.status).toBe('cocok');
    expect((persiapan.identitas as { peringatan?: string }).peringatan).toContain('kangdahlan.rsa1');
    const rows = await loadFactContent(cpId);
    expect(rows.filter((r) => r.creator_platform_id === 'kangdahlan.rsa1').every((r) => r.is_akun_toko === false)).toBe(true);
    expect(rows.filter((r) => r.creator_platform_id === 'medikam.hijamah').every((r) => r.is_akun_toko === true)).toBe(true);
    // Official vs afiliasi level toko dari kolom atribusi tt_shop_analytics tersimpan di identitas_sumber.
    const row = await loadBatch(persiapan.batchId);
    expect((row.identitas_sumber as { atribusi_resmi?: unknown }).atribusi_resmi).not.toBeNull();
  });

  it('ID produk tt_product_analytics milik client_platform TikTok aktif LAIN ⇒ ditolak, NOL fakta ditulis', async () => {
    const cpLain = await tokoTiktok(['toko-lain']);
    const idProduk = `PX-${cpLain}`;
    await sql`insert into pdt_sku_master (client_platform_id, platform_product_id) values (${cpLain}, ${idProduk})`;
    const cpId = await tokoTiktok(['medikam.hijamah']);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [
      videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100), produk(idProduk),
    ], []);
    expect(persiapan.status).toBe('ditolak');
    expect(persiapan.alasanDitolak).toContain(idProduk);
    expect(persiapan.alasanDitolak).toContain('salah toko');
    expect(await loadFactContent(cpId)).toHaveLength(0);
    expect(await loadFactShopDaily(cpId)).toHaveLength(0);
    // Retensi 120 hari juga untuk batch ditolak (bisa diproses ulang).
    const b = await loadBatch(persiapan.batchId);
    expect(b.retensi_alasan).toBe('ditolak');
  });

  it('preview juga menandai ID produk milik toko lain sebagai tolak (sebelum disimpan)', async () => {
    const cpLain = await tokoTiktok(['toko-lain']);
    const idProduk = `PY-${cpLain}`;
    await sql`insert into pdt_sku_master (client_platform_id, platform_product_id) values (${cpLain}, ${idProduk})`;
    const cpId = await tokoTiktok(['medikam.hijamah']);
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [videoMedikam(), produk(idProduk)]);
    expect(hasil.identitas.status).toBe('tolak');
  });

  it('paket ZIP (sha256) yang sama sudah diunggah untuk client_platform aktif LAIN ⇒ ditolak', async () => {
    const zip = `zip-dup-${Date.now()}`;
    const cpA = await tokoTiktok(['medikam.hijamah']);
    const a = await commitUploadBatch(sql, ownerActor(), cpA, [videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100), produk(`PA-${cpA}`)], []);
    expect(a.status).toBe('verified');
    await sql`update pdt_upload_batch set raw_sha256 = ${zip} where id = ${a.batchId}`;

    const cpB = await tokoTiktok(['medikam.hijamah']);
    const b = await commitUploadBatch(sql, ownerActor(), cpB, [videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100), produk(`PB-${cpB}`)], [], new Date(), { rawSha256: zip });
    expect(b.status).toBe('ditolak');
    expect(b.alasanDitolak).toContain(`batch #${a.batchId}`);
  });

  it('ZIP sama yang di toko lain BERSTATUS ditolak tidak memblokir unggahan ke toko yang benar', async () => {
    const zip = `zip-salah-${Date.now()}`;
    const cpSalah = await tokoTiktok(['x']);
    const s1 = await commitUploadBatch(sql, ownerActor(), cpSalah, [videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100), produk(`PS-${cpSalah}`)], []);
    await sql`update pdt_upload_batch set raw_sha256 = ${zip}, status = 'ditolak', alasan_ditolak = '[uji]' where id = ${s1.batchId}`;
    const cpBenar = await tokoTiktok(['medikam.hijamah']);
    const s2 = await commitUploadBatch(sql, ownerActor(), cpBenar, [videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100), produk(`PS2-${cpBenar}`)], [], new Date(), { rawSha256: zip });
    expect(s2.status).toBe('verified');
  });

  it('rekonsiliasi gagal ⇒ ditolak DAN nol fakta ditulis (tidak menimpa fakta periode yang sama)', async () => {
    const cpId = await tokoTiktok(['medikam.hijamah']);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [
      videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100), ttProductAnalyticsBerkasBaris('p.xlsx', [[`PR-${cpId}`, '10', '0', '0', '0', '1', '0%', '0%', '0', '0']]),
    ], []);
    expect(persiapan.status).toBe('ditolak');
    expect(await loadFactContent(cpId)).toHaveLength(0);
  });

  it('preview menampilkan berkas pasangan rekonsiliasi yang kurang', async () => {
    const cpId = await tokoTiktok(['medikam.hijamah']);
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [videoMedikam(), ttShopAnalyticsBerkas('shop.xlsx', 1_000_000, 100)]);
    expect(hasil.berkasKurang.map((k) => k.modulKode)).toEqual(['tt_product_analytics']);
    expect(hasil.berkasKurang[0].pesan).toContain('Parsing');
  });
});

describeDb('commitUploadBatch (G1-07-TIKTOK-REKONSILIASI DITUTUP) — rekonsiliasi TikTok', () => {
  async function fixtureCocok(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, ['kreator-a']); // akun_konten_toko SUDAH terikat ⇒ identitas 'cocok'
  }

  it('GMV DAN Pesanan SKU per-SKU Σ = shop-level ⇒ verified, reconcile_delta_pct = 0', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkas('shop-analytics.xlsx', 1_000_000, 100),
      ttProductAnalyticsBerkas('product-analytics.xlsx', 1_000_000, 100),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('verified');
    expect(persiapan.reconcileDeltaPct).toBe(0);
    const row = await loadBatch(persiapan.batchId);
    expect(row.status).toBe('verified');
    expect(Number(row.reconcile_delta_pct)).toBe(0);
  });

  it('GMV per-SKU Σ menyimpang > 0,5% dari shop-level ⇒ ditolak, alasan menyebut selisih GMV', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkas('shop-analytics.xlsx', 1_000_000, 100),
      ttProductAnalyticsBerkas('product-analytics.xlsx', 500_000, 100), // GMV separuh — jauh > 0,5%
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('ditolak');
    expect(persiapan.alasanDitolak).toContain('selisih rekonsiliasi GMV');
    expect(persiapan.reconcileDeltaPct).toBeCloseTo(50, 0);
  });

  it('HANYA Pesanan SKU menyimpang (GMV cocok) ⇒ ditolak, alasan menyebut selisih pesanan — BEDA dari Shopee (pesanan tidak dilewati)', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkas('shop-analytics.xlsx', 1_000_000, 100),
      ttProductAnalyticsBerkas('product-analytics.xlsx', 1_000_000, 50), // Pesanan SKU separuh — jauh > 0,5%
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('ditolak');
    expect(persiapan.alasanDitolak).toContain('selisih rekonsiliasi pesanan');
  });

  it('hanya tt_shop_analytics TANPA tt_product_analytics (pasangan tidak lengkap) ⇒ tetap parsing, reconcile_delta_pct null', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkas('shop-analytics.xlsx', 1_000_000, 100),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('parsing');
    expect(persiapan.reconcileDeltaPct).toBeNull();
  });

  it('akun_konten_toko belum terikat ⇒ TIDAK lagi berhenti di identitas_belum_terikat: rekonsiliasi jalan ⇒ verified (2026-12-11)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null); // akun_konten_toko belum terikat
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkas('shop-analytics.xlsx', 1_000_000, 100),
      ttProductAnalyticsBerkas('product-analytics.xlsx', 1_000_000, 100),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('verified');
    expect(persiapan.identitas.status).toBe('cocok');
  });

  it('batch verified KEDUA untuk (toko, periode) yang sama ⇒ G1-12 supersede otomatis (Rule 36), bukan ValidationError', async () => {
    const cpId = await fixtureCocok();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkas('shop-analytics.xlsx', 1_000_000, 100),
      ttProductAnalyticsBerkas('product-analytics.xlsx', 1_000_000, 100),
    ];
    const pertama = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(pertama.status).toBe('verified');

    const kedua = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(kedua.status).toBe('verified');
    expect(kedua.menggantikanBatchId).toBe(pertama.batchId);

    const lama = await loadBatch(pertama.batchId);
    expect(lama.status).toBe('digantikan');
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (sesi 34, riset G2-01) — tt_shop_analytics → pdt_fact_shop_daily.
// Celah ditemukan (bukan modul baru — G1-09 sudah "selesai" tanpa pernah menulis
// tabel ini): lihat docblock `ekstrakBarisShopDailyTiktok`, `@cdps/core` `pdt/fakta.ts`.
// ---------------------------------------------------------------------------
interface FactShopDailyRow {
  client_platform_id: number;
  tanggal: string | Date;
  basis: string;
  batch_id: number;
  parser_versi: number;
  gmv: string;
  pesanan: number;
  produk_terjual: number | null;
  pengunjung: number | null;
  produk_diklik: number | null;
  cr: string | null;
  pembeli: number | null;
  pembeli_baru: number | null;
  refund: string | null;
  pesanan_dibatalkan: number | null;
  pesanan_penyebut_batal: number | null;
}

async function loadFactShopDaily(clientPlatformId: number): Promise<FactShopDailyRow[]> {
  return sql<FactShopDailyRow[]>`select * from pdt_fact_shop_daily where client_platform_id = ${clientPlatformId} order by tanggal`;
}

/** `tt_shop_analytics` DENGAN blok "Data harian" (bentuk asli lengkap, beda dari `ttShopAnalyticsBerkas` yang hanya membawa "Ringkasan data" untuk tes rekonsiliasi). */
function ttShopAnalyticsBerkasDenganHarian(
  nama: string,
  gmv: number,
  pesananSku: number,
  baris: readonly [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string][],
): PdtPreviewBerkasInput {
  const HEADER_HARIAN = [
    'Tanggal', 'GMV', 'Pesanan', 'Pembeli', 'Produk terjual', 'Pengembalian dana', 'Pesanan SKU',
    'Pendapatan bruto', 'Tayangan halaman', 'Pengunjung', 'Persentase konversi', 'Impresi produk',
    'Impresi produk unik', 'Klik produk', 'Klik unik', 'AOV',
  ];
  const aoa: unknown[][] = [
    ['Tanggal analisis: 01/07/2026-31/07/2026'],
    ['Ringkasan data'],
    HEADER_TT_SHOP_ANALYTICS,
    ['Total nilai', String(gmv), '10', '8', String(pesananSku), '500', '2', '1000000', '0', '200000', '100000', '50000', '50000'],
    [],
    [],
    ['Data harian'],
    HEADER_HARIAN,
    ...baris,
  ];
  return {
    nama, sha256: 'sha-tt-shopanalytics-harian', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_shop_analytics', ambiguous: false, matches: ['tt_shop_analytics'],
  };
}

describeDb('commitUploadBatch (sesi 34) — tt_shop_analytics → pdt_fact_shop_daily', () => {
  async function fixture(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, ['kreator-a']); // akun_konten_toko terikat ⇒ identitas 'cocok'
  }

  it('satu baris per tanggal, basis="net", gmv/refund APA ADANYA (tidak di-net-kan)', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_600_000, 15, [
        ['01/07/2026', '1000000', '10', '9', '10', '-', '10', '1050000', '100', '80', '0.1256', '500', '400', '50', '40', '100000'],
        ['02/07/2026', '600000', '5', '5', '5', '50000', '5', '650000', '60', '50', '0.1', '300', '250', '30', '25', '120000'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactShopDaily(cpId);
    expect(rows).toHaveLength(2);
    expect(ymd(rows[0].tanggal)).toBe('2026-07-01');
    expect(rows[0]).toMatchObject({ basis: 'net', batch_id: persiapan.batchId, pesanan: 10, produk_terjual: 10, pengunjung: 80, produk_diklik: 50, pembeli: 9 });
    expect(Number(rows[0].gmv)).toBe(1000000);
    expect(Number.isNaN(Number(rows[0].cr))).toBe(false);
    expect(Number(rows[0].cr)).toBeCloseTo(0.1256, 3);
    expect(ymd(rows[1].tanggal)).toBe('2026-07-02');
    expect(Number(rows[1].gmv)).toBe(600000); // GMV MENTAH, bukan 600000 - 50000
    expect(Number(rows[1].refund)).toBe(50000);
  });

  it('"Pengembalian dana"="-" ⇒ refund NaN tersimpan (Postgres numeric mendukung NaN), bukan 0', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_000_000, 10, [
        ['01/07/2026', '1000000', '10', '9', '10', '-', '10', '1050000', '100', '80', '0.1256', '500', '400', '50', '40', '100000'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const [row] = await loadFactShopDaily(cpId);
    expect(Number.isNaN(Number(row.refund))).toBe(true);
  });

  it('commit ULANG (tanggal+basis sama) ⇒ ON CONFLICT DO UPDATE — baris diperbarui di tempat, bukan digandakan', async () => {
    const cpId = await fixture();
    const pertama = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_000_000, 10, [
        ['01/07/2026', '1000000', '10', '9', '10', '-', '10', '1050000', '100', '80', '0.1256', '500', '400', '50', '40', '100000'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactShopDaily(cpId)).toHaveLength(1);

    const kedua = [
      ttVideoBerkasDenganPeriode('video-2.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics-revisi.xlsx', 2_000_000, 20, [
        ['01/07/2026', '2000000', '20', '18', '20', '-', '20', '2100000', '200', '160', '0.25', '1000', '800', '100', '80', '100000'],
      ]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactShopDaily(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — ON CONFLICT DO UPDATE
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].gmv)).toBe(2000000);
    expect(rows[0].pesanan).toBe(20);
  });

  it("identitas 'usulkan_ikat' (akun_konten_toko belum terikat) ⇒ baris fakta TETAP ditulis (client_platform_id sudah diketahui — gate 'tolak' saja, pola sama modul lain)", async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null); // belum terikat
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_000_000, 10, [
        ['01/07/2026', '1000000', '10', '9', '10', '-', '10', '1050000', '100', '80', '0.1256', '500', '400', '50', '40', '100000'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    // 2026-12-11: TikTok tidak lagi berhenti di identitas_belum_terikat; pasangan rekonsiliasi
    // belum lengkap (tanpa Product Analytics) ⇒ 'parsing', fakta tetap ditulis.
    expect(persiapan.status).toBe('parsing');
    expect(persiapan.berkasKurang.map((k) => k.modulKode)).toEqual(['tt_product_analytics']);
    expect(await loadFactShopDaily(cpId)).toHaveLength(1);
  });

  it('berkas tanpa blok "Data harian" (mis. hanya Ringkasan) ⇒ nol baris fakta shop_daily, rekonsiliasi tetap jalan dari Ringkasan', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkas('shop-analytics.xlsx', 1_000_000, 100),
      ttProductAnalyticsBerkas('product-analytics.xlsx', 1_000_000, 100),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('verified'); // rekonsiliasi Rule 13-14 tidak bergantung pada blok harian
    expect(await loadFactShopDaily(cpId)).toHaveLength(0);
  });
});

describeDb('commitUploadBatch (sesi 34 lanjutan, G1-09-2BII-SHOPDAILY-SHOPEE) — shopee_shop_stats → pdt_fact_shop_daily, TIGA basis', () => {
  async function fixture(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', '938284780'); // shop_id sudah terikat ⇒ identitas 'cocok'
  }

  it('SATU berkas shopee_shop_stats ⇒ TIGA baris per tanggal (basis dibuat/siap_dikirim/dibayar), nol tercampur (Rule 16)', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkasTigaBasis('shop-stats.xlsx', {
        dibuat: [['01-07-2026', '56385206', '459', '0', '16583', '15095', '2,77%', '75', '9540132', '8', '1648328', '411', '363', '48', '1661', '9,73%']],
        siapDikirim: [['01-07-2026', '53089166', '438', '0', '16583', '15095', '2,64%', '56', '6458732', '8', '1648328', '393', '347', '46', '1679', '9,41%']],
        dibayar: [['01-07-2026', '50278794', '400', '0', '16583', '15095', '2,41%', '9', '1274092', '7', '1002102', '379', '350', '29', '1693', '4,49%']],
      }),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactShopDaily(cpId);
    expect(rows).toHaveLength(3);
    const byBasis = new Map(rows.map((r) => [r.basis, r]));
    expect(Number(byBasis.get('dibuat')?.gmv)).toBe(56385206);
    expect(byBasis.get('dibuat')?.pesanan).toBe(459);
    expect(Number(byBasis.get('siap_dikirim')?.gmv)).toBe(53089166);
    expect(byBasis.get('siap_dikirim')?.pesanan).toBe(438);
    expect(Number(byBasis.get('dibayar')?.gmv)).toBe(50278794);
    expect(byBasis.get('dibayar')?.pesanan).toBe(400);
    // Kolom SAMA yang dipetakan TikTok — pengunjung/produk_diklik/cr/pembeli/pembeli_baru/refund.
    expect(byBasis.get('siap_dikirim')?.pengunjung).toBe(15095);
    expect(byBasis.get('siap_dikirim')?.produk_diklik).toBe(16583);
    expect(Number(byBasis.get('siap_dikirim')?.cr)).toBeCloseTo(0.0264, 3); // numeric(6,3) — presisi kolom, sama pola tes TikTok
    expect(byBasis.get('siap_dikirim')?.pembeli).toBe(393);
    expect(byBasis.get('siap_dikirim')?.pembeli_baru).toBe(347);
    expect(Number(byBasis.get('siap_dikirim')?.refund)).toBe(1648328);
    expect(byBasis.get('dibuat')?.pesanan_dibatalkan).toBe(75); // G2-01-SHOPEE-CANCEL-REPEAT-RATE, konsumen basis 'dibuat'
  });

  it('commit ULANG (tanggal+basis sama) ⇒ ON CONFLICT DO UPDATE per basis — baris diperbarui, bukan digandakan', async () => {
    const cpId = await fixture();
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkasTigaBasis('shop-stats.xlsx', {
        dibuat: [['01-07-2026', '100', '1', '0', '1', '1', '10%', '0', '0', '0', '0', '1', '1', '0', '1', '0%']],
        siapDikirim: [['01-07-2026', '100', '1', '0', '1', '1', '10%', '0', '0', '0', '0', '1', '1', '0', '1', '0%']],
        dibayar: [['01-07-2026', '100', '1', '0', '1', '1', '10%', '0', '0', '0', '0', '1', '1', '0', '1', '0%']],
      }),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactShopDaily(cpId)).toHaveLength(3);

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeShopStatsBerkasTigaBasis('shop-stats-revisi.xlsx', {
        dibuat: [['01-07-2026', '200', '2', '0', '1', '1', '10%', '0', '0', '0', '0', '1', '1', '0', '1', '0%']],
        siapDikirim: [['01-07-2026', '200', '2', '0', '1', '1', '10%', '0', '0', '0', '0', '1', '1', '0', '1', '0%']],
        dibayar: [['01-07-2026', '200', '2', '0', '1', '1', '10%', '0', '0', '0', '0', '1', '1', '0', '1', '0%']],
      }),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactShopDaily(cpId);
    expect(rows).toHaveLength(3); // BUKAN 6 — ON CONFLICT DO UPDATE per basis
    for (const r of rows) {
      expect(Number(r.gmv)).toBe(200);
      expect(r.pesanan).toBe(2);
    }
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G2-01-SHOPEE-KESEHATAN-WRITER) — shopee_kesehatan →
// pdt_fact_kesehatan_penalti. Modul terdaftar+terdeteksi sejak awal (signature
// SANGAT sederhana, "seluruh sheet hanya 3 kolom" PRD §7.2), tapi belum
// pernah punya penulis fakta sama sekali sampai migrasi ini.
// ---------------------------------------------------------------------------
interface FactKesehatanPenaltiRow {
  client_platform_id: number;
  periode: string | Date;
  batch_id: number;
  parser_versi: number;
  poin: string;
  deskripsi: string;
  durasi: string;
}

async function loadFactKesehatanPenalti(clientPlatformId: number): Promise<FactKesehatanPenaltiRow[]> {
  return sql<FactKesehatanPenaltiRow[]>`select * from pdt_fact_kesehatan_penalti where client_platform_id = ${clientPlatformId} order by id`;
}

const HEADER_SHOPEE_KESEHATAN = ['Poin Penalti', 'Deskripsi', 'Durasi'];

function shopeeKesehatanBerkas(nama: string, baris: readonly [string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [HEADER_SHOPEE_KESEHATAN, ...baris.map(([poin, deskripsi, durasi]) => [poin, deskripsi, durasi])];
  return {
    nama, sha256: 'sha-kesehatan', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_kesehatan', ambiguous: false, matches: ['shopee_kesehatan'],
  };
}

describeDb('commitUploadBatch (G2-01-SHOPEE-KESEHATAN-WRITER) — shopee_kesehatan → pdt_fact_kesehatan_penalti', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per penalti, nol identitas natural', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), // identitas+periode
      shopeeKesehatanBerkas('kesehatan.xlsx', [
        ['2', 'Kualitas produk buruk', '30 hari'],
        ['1', 'Keterlambatan pengiriman', '7 hari'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactKesehatanPenalti(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      client_platform_id: cpId, batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI,
      deskripsi: 'Kualitas produk buruk', durasi: '30 hari',
    });
    expect(Number(rows[0].poin)).toBe(2);
    expect(Number(rows[1].poin)).toBe(1);
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit) — penalti yang hilang dari batch baru IKUT terhapus', async () => {
    const cpId = await fixture();
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeKesehatanBerkas('kesehatan.xlsx', [
        ['2', 'Pelanggaran A', '30 hari'],
        ['1', 'Pelanggaran B', '7 hari'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactKesehatanPenalti(cpId)).toHaveLength(2);

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeKesehatanBerkas('kesehatan-revisi.xlsx', [['3', 'Pelanggaran C', '60 hari']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactKesehatanPenalti(cpId);
    expect(rows).toHaveLength(1); // BUKAN 3 — replace-on-recommit
    expect(rows[0].deskripsi).toBe('Pelanggaran C');
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
  });

  it('toko bersih (sheet tanpa baris data) ⇒ nol baris ditulis, TIDAK error', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeKesehatanBerkas('kesehatan.xlsx', []),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(await loadFactKesehatanPenalti(cpId)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G3-02a) — shopee_chat → pdt_fact_layanan_chat. Modul
// terdaftar+terdeteksi sejak G1-09 sub-2b-ii, tapi belum pernah punya penulis
// fakta sama sekali sampai tiket ini (docs/backlog/PDT_BACKLOG.md G3-02).
// ---------------------------------------------------------------------------
interface FactLayananChatRow {
  client_platform_id: number;
  periode: string | Date;
  batch_id: number;
  parser_versi: number;
  pengunjung: number | null;
  chat_masuk: number | null;
  chat_dibalas: number | null;
  waktu_respon_detik: number | null;
  csat_persen: string | null;
  total_pesanan: number | null;
  penjualan: string | null;
  tingkat_konversi_chat_dibalas: string | null;
}

async function loadFactLayananChat(clientPlatformId: number): Promise<FactLayananChatRow[]> {
  return sql<FactLayananChatRow[]>`select * from pdt_fact_layanan_chat where client_platform_id = ${clientPlatformId} order by id`;
}

const HEADER_SHOPEE_CHAT = [
  'Periode Waktu', 'Pengunjung', 'Jumlah Chat', 'Chat Dibalas', 'Waktu Respon Rata-rata', 'CSAT %',
  'Total Pesanan', 'Penjualan (IDR)', 'Tingkat Konversi (Chat Dibalas)',
];

function shopeeChatBerkas(nama: string, baris: readonly (string | number)[][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [HEADER_SHOPEE_CHAT, ...baris];
  return {
    nama, sha256: 'sha-chat', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_chat', ambiguous: false, matches: ['shopee_chat'],
  };
}

describeDb('commitUploadBatch (G3-02a) — shopee_chat → pdt_fact_layanan_chat', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris ringkasan, nol identitas natural', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), // identitas+periode
      shopeeChatBerkas('chat.xlsx', [
        ['01/07/2026 - 31/07/2026', '1.234', '200', '180', '95', '4,8', '50', '15.000.000', '25,5'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactLayananChat(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      client_platform_id: cpId, batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI,
      pengunjung: 1234, chat_masuk: 200, chat_dibalas: 180, waktu_respon_detik: 95, total_pesanan: 50,
    });
    expect(Number(rows[0].csat_persen)).toBe(4.8);
    expect(Number(rows[0].penjualan)).toBe(15000000);
    expect(Number(rows[0].tingkat_konversi_chat_dibalas)).toBe(25.5);
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit)', async () => {
    const cpId = await fixture();
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeChatBerkas('chat.xlsx', [['01/07/2026 - 31/07/2026', '1000', '200', '180', '95', '4,8', '50', '15000000', '25,5']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactLayananChat(cpId)).toHaveLength(1);

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeChatBerkas('chat-revisi.xlsx', [['01/07/2026 - 31/07/2026', '2000', '300', '270', '80', '4,9', '60', '20000000', '30']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactLayananChat(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — replace-on-recommit
    expect(rows[0].chat_masuk).toBe(300);
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
  });

  it('sheet tanpa baris data ⇒ nol baris ditulis, TIDAK error', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeChatBerkas('chat.xlsx', []),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(await loadFactLayananChat(cpId)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G4-03 aksi 4) — shopee_diskon + shopee_flash_sale →
// pdt_fact_promo. Dua modul TERAKHIR yang terdaftar+terdeteksi sejak G1-02 tapi
// nol penulis fakta; pola sama shopee_kesehatan (G2-01) dan shopee_chat (G3-02a).
// ---------------------------------------------------------------------------
interface FactPromoRow {
  client_platform_id: number;
  periode: string | Date;
  batch_id: number;
  parser_versi: number;
  jenis: string;
  tipe_promosi: string | null;
  penjualan_dibuat: string | null;
  penjualan_siap_dikirim: string | null;
  pesanan_dibuat: number | null;
  pesanan_siap_dikirim: number | null;
  produk_dilihat: number | null;
  produk_diklik: number | null;
}

async function loadFactPromo(clientPlatformId: number): Promise<FactPromoRow[]> {
  return sql<FactPromoRow[]>`select * from pdt_fact_promo where client_platform_id = ${clientPlatformId} order by id`;
}

// Header PERSIS sheet "Kriteria Utama" `[promo]-Diskon` (6/6 klien identik).
const HEADER_SHOPEE_DISKON = [
  'Tanggal', 'Tipe Promosi', 'Penjualan (Pesanan Dibuat) (IDR)', 'Penjualan (Pesanan Siap Dikirim) (IDR)',
  'Pesanan (Pesanan Dibuat)', 'Pesanan (Pesanan Siap Dikirim)',
];

// Header PERSIS sheet "Kriteria Utama" `[promo]-Flashsale`. Perhatikan `(Rp)`
// TANPA spasi — diskon memakai ` (IDR)` DENGAN spasi. Bedanya nyata di berkas.
const HEADER_SHOPEE_FLASHSALE = [
  'Periode Waktu', 'Penjualan (Pesanan Dibuat)(Rp)', 'Penjualan (Pesanan Siap Dikirim)(Rp)',
  'Pesanan (Pesanan Dibuat)', 'Pesanan (Pesanan Siap Dikirim)', 'Pembeli (Pesanan Dibuat)',
  'Pembeli (Pesanan Siap Dikirim)', 'Persentase Klik', 'Jumlah Produk Dilihat', 'Produk Diklik',
];

function shopeeDiskonBerkas(nama: string, baris: readonly (string | number)[][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [HEADER_SHOPEE_DISKON, ...baris];
  return {
    nama, sha256: 'sha-diskon', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_diskon', ambiguous: false, matches: ['shopee_diskon'],
  };
}

function shopeeFlashSaleBerkas(nama: string, baris: readonly (string | number)[][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [HEADER_SHOPEE_FLASHSALE, ...baris];
  return {
    nama, sha256: 'sha-flash', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_flash_sale', ambiguous: false, matches: ['shopee_flash_sale'],
  };
}

describeDb('commitUploadBatch (G4-03 aksi 4) — shopee_diskon/shopee_flash_sale → pdt_fact_promo', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('SELURUH baris Tipe Promosi ditulis apa adanya, termasuk "Semua"', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeDiskonBerkas('diskon.xlsx', [
        ['01-07-2026 - 31-07-2026', 'Semua', '10.559.000', '10.294.000', '118', '114'],
        ['01-07-2026 - 31-07-2026', 'Diskon', '7.579.000', '7.314.000', '104', '100'],
        ['01-07-2026 - 31-07-2026', 'Paket Diskon', '2.980.000', '2.980.000', '14', '14'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactPromo(cpId);
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.tipe_promosi)).toEqual(['Semua', 'Diskon', 'Paket Diskon']);
    expect(rows.every((r) => r.jenis === 'diskon')).toBe(true);
    // CHECK DB: diskon tidak pernah punya kolom funnel tampilan.
    expect(rows.every((r) => r.produk_dilihat === null && r.produk_diklik === null)).toBe(true);
    expect(rows[0]).toMatchObject({ client_platform_id: cpId, batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, pesanan_dibuat: 118 });
    expect(Number(rows[0].penjualan_dibuat)).toBe(10559000);
  });

  it('baris "Semua" MEN-DEDUP, bukan menjumlah — Σ komponen boleh MELEBIHI totalnya', async () => {
    // Angka PERSIS dari klien nyata (Nubutik, Juli 2026), dan ini satu-satunya
    // dari 6 klien yang mengungkapnya: pada 5 klien lain Σ komponen KEBETULAN
    // sama persis dengan 'Semua', yang membuat "jumlahkan saja komponennya"
    // tampak benar. Sebabnya nyata — satu pesanan bisa membawa beberapa tipe
    // promosi sekaligus, jadi tercatat di dua baris komponen dan dihitung
    // SEKALI di 'Semua'.
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeDiskonBerkas('diskon.xlsx', [
        ['01-07-2026 - 31-07-2026', 'Semua', '354.987.431', '324.883.365', '2.019', '1.838'],
        ['01-07-2026 - 31-07-2026', 'Diskon', '318.741.842', '290.509.817', '1.926', '1.750'],
        ['01-07-2026 - 31-07-2026', 'Paket Diskon', '125.702.470', '117.139.744', '412', '384'],
        ['01-07-2026 - 31-07-2026', 'Kombo Hemat', '0', '0', '0', '0'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactPromo(cpId);

    const semua = rows.find((r) => r.tipe_promosi === 'Semua')!;
    const komponen = rows.filter((r) => r.tipe_promosi !== 'Semua');
    const sumKomponen = komponen.reduce((a, r) => a + Number(r.penjualan_dibuat), 0);

    expect(Number(semua.penjualan_dibuat)).toBe(354987431);
    expect(sumKomponen).toBe(444444312);
    // Inilah pernyataannya: menjumlahkan baris tabel ini adalah BUG. Kalau
    // suatu saat writer diubah jadi menyimpan hanya total-yang-dijumlah,
    // tes ini gagal — dan itu memang yang diinginkan.
    expect(sumKomponen).toBeGreaterThan(Number(semua.penjualan_dibuat));
    expect(komponen.reduce((a, r) => a + (r.pesanan_dibuat ?? 0), 0)).toBe(2338);
    expect(semua.pesanan_dibuat).toBe(2019);
  });

  it('flash sale: satu baris, kolom funnel terisi, tipe_promosi SELALU null', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeFlashSaleBerkas('flash.xlsx', [
        ['01-07-2026 - 31-07-2026', '8.889.057', '8.323.771', '56', '53', '55', '52', '3,27%', '6.357', '208'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactPromo(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      jenis: 'flash_sale', tipe_promosi: null, pesanan_dibuat: 56, produk_dilihat: 6357, produk_diklik: 208,
    });
    expect(Number(rows[0].penjualan_dibuat)).toBe(8889057);
  });

  it('ejaan kolom uang flash sale "(Rp)" BEDA dari diskon " (IDR)" — berkas salah ejaan DITOLAK whitelist, nol baris', async () => {
    // Kedua modul mirip sekali, dan godaan untuk menyatukan ekstraktornya nyata.
    // Ejaan kolom uangnya BEDA: flash sale `(Rp)` tanpa spasi, diskon ` (IDR)`
    // dengan spasi. Tes ini mengunci pertahanan BERLAPIS terhadap tertukarnya:
    //
    //  lapis 1 (yang bekerja di sini) — `validasiKolomWajib` menolak berkasnya,
    //    status `gagal`, dikeluarkan dari `terparse`, NOL baris fakta ditulis.
    //    Itu perilaku yang BENAR dan lebih baik daripada menulis baris ber-null:
    //    AM melihat berkasnya ditolak, bukan laporan yang diam-diam kosong.
    //  lapis 2 — ekstraktornya sendiri tidak membaca ejaan seberangnya; diuji
    //    terpisah sebagai unit di `@cdps/core` `pdt/fakta.test.ts`, tanpa perlu
    //    menembus gerbang whitelist dulu.
    const cpId = await fixture();
    const aoaSalahEjaan: unknown[][] = [
      // Ejaan DISKON dipakai di berkas yang dideteksi sebagai flash sale.
      ['Periode Waktu', 'Penjualan (Pesanan Dibuat) (IDR)', 'Penjualan (Pesanan Siap Dikirim) (IDR)',
        'Pesanan (Pesanan Dibuat)', 'Pesanan (Pesanan Siap Dikirim)', 'Jumlah Produk Dilihat', 'Produk Diklik'],
      ['01-07-2026 - 31-07-2026', '8.889.057', '8.323.771', '56', '53', '6.357', '208'],
    ];
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      {
        nama: 'flash-salah.xlsx', sha256: 'sha-x', bytes: 100, ditolakPagar: null, decodeGagal: null,
        aoa: aoaSalahEjaan, sheets: null, modulTerdeteksi: 'shopee_flash_sale',
        ambiguous: false, matches: ['shopee_flash_sale'],
      } as PdtPreviewBerkasInput,
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(await loadFactPromo(cpId)).toHaveLength(0);
  });

  it('diskon dan flash sale hidup berdampingan di satu batch, terpisah lewat `jenis`', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeDiskonBerkas('diskon.xlsx', [['01-07-2026 - 31-07-2026', 'Semua', '1.000.000', '900.000', '10', '9']]),
      shopeeFlashSaleBerkas('flash.xlsx', [['01-07-2026 - 31-07-2026', '500.000', '450.000', '5', '4', '5', '4', '1%', '100', '10']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactPromo(cpId);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.jenis).sort()).toEqual(['diskon', 'flash_sale']);
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti per jenis (replace-on-recommit)', async () => {
    const cpId = await fixture();
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeDiskonBerkas('diskon.xlsx', [
        ['01-07-2026 - 31-07-2026', 'Semua', '1.000.000', '900.000', '10', '9'],
        ['01-07-2026 - 31-07-2026', 'Diskon', '1.000.000', '900.000', '10', '9'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactPromo(cpId)).toHaveLength(2);

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeDiskonBerkas('diskon-revisi.xlsx', [['01-07-2026 - 31-07-2026', 'Semua', '2.000.000', '1.800.000', '20', '18']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactPromo(cpId);
    expect(rows).toHaveLength(1); // BUKAN 3 — replace-on-recommit menghapus KEDUA baris lama
    expect(Number(rows[0].penjualan_dibuat)).toBe(2000000);
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
  });

  it('sheet tanpa baris data ⇒ nol baris ditulis, TIDAK error (flash sale tidak dijalankan ≠ nol hasil)', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeFlashSaleBerkas('flash.xlsx', []),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(await loadFactPromo(cpId)).toHaveLength(0);
  });
});

describeDb('commitUploadBatch (G1-09 sub-langkah 2a) — retensi (Rule 45)', () => {
  it('status ditolak ⇒ retensi_sampai = +120 hari (disamakan 2026-12-11, dulu 30); status lain ⇒ +120 hari (dari `now` yang disuntik)', async () => {
    const now = new Date('2026-07-15T03:00:00Z');

    // Dua client TERPISAH — uq_client_platforms_active_platform mengizinkan hanya SATU
    // client_platform Shopee aktif per client, jadi dua batch tidak bisa berbagi satu client.
    const clientDitolak = nextClientId();
    await insertClient(clientDitolak, OWNER_AM);
    const cpDitolak = await insertClientPlatform(clientDitolak, 'Shopee', 'SHOP-LAMA');
    const ditolak = await commitUploadBatch(sql, ownerActor(), cpDitolak, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], [], now);
    // Shopee shop_id TIDAK cocok TETAP ditolak (pengaman shop_id tidak dilonggarkan, 2026-12-11).
    expect(ditolak.status).toBe('ditolak');
    expect(ditolak.alasanDitolak).toContain('SHOP-LAMA');
    expect(ymd((await loadBatch(ditolak.batchId)).retensi_sampai)).toBe('2026-11-12');

    const clientOk = nextClientId();
    await insertClient(clientOk, OWNER_AM);
    const cpOk = await insertClientPlatform(clientOk, 'Shopee', '938284780');
    const cocok = await commitUploadBatch(sql, ownerActor(), cpOk, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], [], now);
    expect(ymd((await loadBatch(cocok.batchId)).retensi_sampai)).toBe('2026-11-12');
  });
});

describeDb('commitUploadBatch (G1-09 sub-langkah 2a) — baris pdt_file per status berkas', () => {
  async function fixture(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', '938284780');
  }

  it("berkas 'ok' ⇒ satu baris pdt_file lengkap, deteksi_oleh='tanda_tangan'", async () => {
    const cpId = await fixture();
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    const files = await loadFiles(persiapan.batchId);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      // `ID Toko`/`Periode` (preamble) ikut kolom_baru sejak sesi 19 — lihat catatan
      // fixture `shopeeAdsCpcBerkas`/docs/DECISIONS.md modul KEENAM.
      modul_kode: 'shopee_ads_cpc', nama_entri: 'a.xlsx', sha256: 'sha-cpc', bytes: '100',
      baris_header: 8, deteksi_oleh: 'tanda_tangan', kolom_dipanen: 9, kolom_baru: ['ID Toko', 'Periode'], parse_status: 'ok', parse_error: null,
    });
  });

  it("ditolakPagar/gagalEkstrak (sha256/bytes null di sumber) ⇒ NOL baris pdt_file — sha256/bytes NOT NULL di skema dan genuinely tidak diketahui", async () => {
    const cpId = await fixture();
    const persiapan = await commitUploadBatch(
      sql, ownerActor(), cpId,
      [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026'), ditolakPagarBerkas('b.zip', '[zip bersarang]'), decodeGagalBerkas('c.xlsx', 'gagal ekstrak')],
      [],
    );
    const files = await loadFiles(persiapan.batchId);
    expect(files).toHaveLength(1); // hanya a.xlsx — b.zip/c.xlsx (gagalEkstrak) tidak punya sha256/bytes
    expect(files[0].nama_entri).toBe('a.xlsx');
    expect(persiapan.berkas).toHaveLength(3); // tetap TERLIHAT di respons untuk request yang sama
  });

  it("perlu_pilih_modul TANPA override ⇒ baris ditulis dengan modul_kode NULL, baris_header sentinel 0, parse_status gagal", async () => {
    const cpId = await fixture();
    const ambigu: PdtPreviewBerkasInput = {
      nama: 'ambigu.xlsx', sha256: 's-amb', bytes: 5, ditolakPagar: null, decodeGagal: null,
      aoa: [['x']], sheets: null, modulTerdeteksi: null, ambiguous: true, matches: ['shopee_diskon', 'shopee_flash_sale'],
    };
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026'), ambigu], []);
    const files = await loadFiles(persiapan.batchId);
    const baris = files.find((f) => f.nama_entri === 'ambigu.xlsx')!;
    expect(baris).toMatchObject({ modul_kode: null, baris_header: 0, deteksi_oleh: 'tanda_tangan', kolom_dipanen: 0, kolom_baru: [], parse_status: 'gagal' });
    expect(baris.parse_error).toContain('shopee_diskon');
  });

  it("perlu_pilih_modul DENGAN override AM ⇒ diparse ulang dengan modul yang ditimpa, deteksi_oleh='override_am'", async () => {
    const cpId = await fixture();
    const ambigu: PdtPreviewBerkasInput = {
      nama: 'ambigu.xlsx', sha256: 's-amb', bytes: 5, ditolakPagar: null, decodeGagal: null,
      aoa: [['x']], sheets: null, modulTerdeteksi: null, ambiguous: true, matches: ['shopee_diskon', 'shopee_flash_sale'],
    };
    const overrides: PdtCommitOverride[] = [{ nama: 'ambigu.xlsx', modulKode: 'shopee_diskon' }];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026'), ambigu], overrides);
    const files = await loadFiles(persiapan.batchId);
    const baris = files.find((f) => f.nama_entri === 'ambigu.xlsx')!;
    expect(baris.modul_kode).toBe('shopee_diskon');
    expect(baris.deteksi_oleh).toBe('override_am');
  });
});

describeDb('commitUploadBatch (G1-09 sub-langkah 2a) — audit log (aturan rumah #3)', () => {
  it('menulis satu baris audit_log per commit, actor tercatat', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', '938284780');
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    const rows = await sql`select action, actor_employee_id from audit_log where entity_type = 'pdt_upload_batch' and entity_id = ${String(persiapan.batchId)}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('pdt_batch_committed');
    expect(rows[0].actor_employee_id).toBe(OWNER_AM);
  });
});

describeDb('markRawStored (G1-09 sub-langkah 2a) — mengisi raw_* setelah unggah Storage berhasil', () => {
  it('mengisi raw_path/raw_sha256/raw_bytes/raw_entri/raw_entri_dilewati', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', '938284780');
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    expect((await loadBatch(persiapan.batchId)).raw_path).toBeNull();

    await markRawStored(sql, persiapan.batchId, persiapan.rawPath, { sha256: 'paket-sha', bytes: 12345, entri: 1, entriDilewati: 2 });
    const row = await loadBatch(persiapan.batchId);
    expect(row.raw_path).toBe(persiapan.rawPath);
    expect(row.raw_path).toBe(`${clientId}/${cpId}/2026-07-31/${persiapan.batchId}.zip`);
    expect(row.raw_sha256).toBe('paket-sha');
    expect(Number(row.raw_bytes)).toBe(12345);
    expect(row.raw_entri).toBe(1);
    expect(row.raw_entri_dilewati).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii) — baris fakta `shopee_ads_live`
// → `pdt_fact_ads` (modul PERTAMA dipetakan, lihat `fakta.ts` `@cdps/core`
// untuk kenapa modul ini, bukan `shopee_ads_cpc`/`shopee_ads_search`).
// ---------------------------------------------------------------------------
interface FactAdsRow {
  sumber: string;
  kampanye_id: string;
  platform_product_id: string | null;
  sku_id: number | null;
  content_id: number | null;
  periode: string | Date;
  batch_id: number;
  parser_versi: number;
  biaya: string;
  tayangan: number | null;
  klik: number | null;
  pesanan_sku: number | null;
  gmv: string | null;
  roas: string | null;
  hasil: number | null;
}

async function loadFactAds(clientPlatformId: number): Promise<FactAdsRow[]> {
  return sql<FactAdsRow[]>`select * from pdt_fact_ads where client_platform_id = ${clientPlatformId} order by kampanye_id`;
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii) — baris fakta shopee_ads_live → pdt_fact_ads', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per kampanye, periode = AWAL BULAN (Q-3), sku_id/content_id NULL (belum ada pdt_sku_master)', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsLiveBerkas('ads-live.xlsx', '938284780', '05/07/2026 - 31/07/2026', [
      ['Live Pagi', 'AD-1', '1000', '20', '2000000', '150000'],
      ['Live Sore', 'AD-2', '500', '5', '400000', '50000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      sumber: 'shopee_ads_live', kampanye_id: 'AD-1', sku_id: null, content_id: null,
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, tayangan: 1000, klik: null, pesanan_sku: 20,
    });
    expect(ymd(rows[0].periode)).toBe('2026-07-01'); // hari pertama BULAN (05/07 dibulatkan ke awal bulan), bukan tanggal preamble apa adanya
    expect(Number(rows[0].biaya)).toBe(150000);
    expect(Number(rows[0].gmv)).toBe(2000000);
    expect(Number(rows[0].roas)).toBe(10);
    expect(rows[1].kampanye_id).toBe('AD-2');
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit), bukan menumpuk duplikat', async () => {
    const cpId = await fixture();
    const pertama = shopeeAdsLiveBerkas('ads-live.xlsx', '938284780', '01/07/2026 - 31/07/2026', [
      ['Live Pagi', 'AD-1', '1000', '20', '2000000', '150000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [pertama], []);
    expect(await loadFactAds(cpId)).toHaveLength(1);

    const kedua = shopeeAdsLiveBerkas('ads-live-revisi.xlsx', '938284780', '01/07/2026 - 31/07/2026', [
      ['Live Pagi (revisi)', 'AD-1', '1500', '25', '2500000', '175000'],
    ]);
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, [kedua], []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — baris lama dihapus, bukan ditambah
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].biaya)).toBe(175000);
  });

  it("identitas 'tolak' (ID Toko berkas ≠ shop_id tersimpan) ⇒ NOL baris fakta ditulis — data toko yang salah tidak boleh mengotori toko ini", async () => {
    const cpId = await fixture('SHOP-LAIN');
    const berkas = shopeeAdsLiveBerkas('ads-live.xlsx', '938284780', '01/07/2026 - 31/07/2026', [
      ['Live Pagi', 'AD-1', '1000', '20', '2000000', '150000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    expect(persiapan.status).toBe('ditolak');
    expect(await loadFactAds(cpId)).toHaveLength(0);
  });

  it("identitas 'usulkan_ikat' (shop_id belum terikat) ⇒ baris fakta TETAP ditulis (bukan MISMATCH, hanya belum dikonfirmasi)", async () => {
    const cpId = await fixture(null);
    const berkas = shopeeAdsLiveBerkas('ads-live.xlsx', '938284780', '01/07/2026 - 31/07/2026', [
      ['Live Pagi', 'AD-1', '1000', '20', '2000000', '150000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    expect(persiapan.status).toBe('identitas_belum_terikat');
    expect(await loadFactAds(cpId)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KEENAM) — baris fakta
// shopee_ads_cpc → pdt_fact_ads (blocker grain G1-09-2BII-ADS-CPC, terbuka
// sejak sesi 13, akhirnya terjawab sesi ini lewat sample asli Fim Motor —
// lihat fakta.ts @cdps/core untuk detail).
// ---------------------------------------------------------------------------
describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KEENAM) — baris fakta shopee_ads_cpc → pdt_fact_ads', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per iklan, klik TERISI (beda dari shopee_ads_live yang tidak punya kolom klik), sku_id/content_id NULL, platform_product_id dari Kode Produk (sesi 23)', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan Produk A', 'PRD-1', '447740', '21428', '616', '105473414', '10628677'],
      ['Iklan Produk B', 'PRD-2', '1040984', '56287', '2185', '211897708', '23252704'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      sumber: 'shopee_ads_cpc', kampanye_id: 'Iklan Produk A', platform_product_id: 'PRD-1', sku_id: null, content_id: null,
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, tayangan: 447740, klik: 21428, pesanan_sku: 616,
    });
    expect(Number(rows[0].biaya)).toBe(10628677);
    expect(Number(rows[0].gmv)).toBe(105473414);
  });

  it('baris iklan TOKO Kode Produk="-" (mis. "Shop GMV Max", sample Fim Motor asli) tetap ditulis — kampanye_id dari nama iklan, sku_id DAN platform_product_id NULL', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Shop GMV Max', '-', '608677', '29556', '1377', '146650117', '10500000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sumber: 'shopee_ads_cpc', kampanye_id: 'Shop GMV Max', platform_product_id: null, sku_id: null });
  });

  it('dua iklan untuk Kode Produk yang SAMA ⇒ platform_product_id SAMA di kedua baris (GMV per produk = Σ kedua baris ini)', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan Manual', 'PRD-1', '1000', '100', '20', '2000000', '150000'],
      ['Iklan Otomatis', 'PRD-1', '500', '50', '5', '400000', '50000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactAds(cpId);
    expect(rows.map((r) => r.platform_product_id)).toEqual(['PRD-1', 'PRD-1']);
  });

  it('dua iklan untuk Kode Produk yang SAMA ⇒ dua baris terpisah (kampanye_id = nama iklan membedakan, bukan Kode Produk)', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan Manual', 'PRD-1', '1000', '100', '20', '2000000', '150000'],
      ['Iklan Otomatis', 'PRD-1', '500', '50', '5', '400000', '50000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactAds(cpId);
    expect(rows.map((r) => r.kampanye_id)).toEqual(['Iklan Manual', 'Iklan Otomatis']);
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit), sama pola shopee_ads_live', async () => {
    const cpId = await fixture();
    const pertama = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan A', 'PRD-1', '1000', '100', '20', '2000000', '150000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [pertama], []);
    expect(await loadFactAds(cpId)).toHaveLength(1);

    const kedua = shopeeAdsCpcBerkasLengkap('ads-cpc-revisi.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan A (revisi)', 'PRD-1', '1500', '150', '25', '2500000', '175000'],
    ]);
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, [kedua], []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].biaya)).toBe(175000);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KETUJUH, sesi 22) — baris
// fakta shopee_ads_search → pdt_fact_ads (blocker G1-09-2BII-ADS-SEARCH
// ditutup sesi ini — lihat fakta.ts @cdps/core untuk detail kampanye_id
// KOMPOSIT).
// ---------------------------------------------------------------------------
describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KETUJUH) — baris fakta shopee_ads_search → pdt_fact_ads', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per keyword, kampanye_id KOMPOSIT (nama iklan :: kata pencarian), sku_id/content_id NULL', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsSearchBerkasLengkap('ads-search.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan toko by MEA', 'Semua', '3', '20677', '330', '32480316', '6200000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      sumber: 'shopee_ads_search', kampanye_id: 'Iklan toko by MEA :: Semua', sku_id: null, content_id: null,
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, tayangan: 3, klik: 20677, pesanan_sku: 330,
    });
    expect(Number(rows[0].biaya)).toBe(6200000);
    expect(Number(rows[0].gmv)).toBe(32480316);
  });

  it('dua keyword untuk IKLAN yang SAMA ⇒ dua baris terpisah (kampanye_id komposit membedakan, bukan nama iklan saja)', async () => {
    const cpId = await fixture();
    const berkas = shopeeAdsSearchBerkasLengkap('ads-search.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan Search A', 'sepatu wanita', '1000', '100', '20', '2000000', '150000'],
      ['Iklan Search A', 'sepatu pria', '500', '50', '5', '400000', '50000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactAds(cpId);
    // loadFactAds ORDER BY kampanye_id (alfabetis) — bukan urutan baris di berkas ('pria' < 'wanita').
    expect(rows.map((r) => r.kampanye_id)).toEqual(['Iklan Search A :: sepatu pria', 'Iklan Search A :: sepatu wanita']);
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit), sama pola shopee_ads_cpc', async () => {
    const cpId = await fixture();
    const pertama = shopeeAdsSearchBerkasLengkap('ads-search.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan A', 'Semua', '1000', '100', '20', '2000000', '150000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [pertama], []);
    expect(await loadFactAds(cpId)).toHaveLength(1);

    const kedua = shopeeAdsSearchBerkasLengkap('ads-search-revisi.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan A (revisi)', 'Semua', '1500', '150', '25', '2500000', '175000'],
    ]);
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, [kedua], []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].biaya)).toBe(175000);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KEDUA) — baris fakta
// tt_video → pdt_fact_content (lihat fakta.ts @cdps/core untuk kenapa modul
// ini pakai ON CONFLICT DO UPDATE sungguhan, beda dari shopee_ads_live).
// ---------------------------------------------------------------------------
interface FactContentRow {
  platform_content_id: string;
  periode: string | Date;
  batch_id: number;
  parser_versi: number;
  jenis: string;
  creator_platform_id: string | null;
  creator_handle: string | null;
  is_akun_toko: boolean;
  waktu_posting: Date | null;
  judul: string | null;
  pesanan: number | null;
  sku_id: number | null;
  vv: number | null;
  likes: number | null;
  komentar: number | null;
  dibagikan: number | null;
  klik_produk: number | null;
  gmv: string | null;
  durasi_detik: number | null;
}

async function loadFactContent(clientPlatformId: number): Promise<FactContentRow[]> {
  return sql<FactContentRow[]>`select * from pdt_fact_content where client_platform_id = ${clientPlatformId} order by platform_content_id`;
}

// ---------------------------------------------------------------------------
// commitUploadBatch (2026-09-16) — baris fakta `tt_ads_product`/`tt_ads_live`
// → `pdt_fact_ads`. Dibangun KONSERVATIF tanpa sample asli (lihat docblock
// `ekstrakBarisTtAdsProduct`/`ekstrakBarisTtAdsLive`, `@cdps/core`
// `pdt/fakta.ts`) — `roas` DITURUNKAN gmv÷biaya, `sku_id`/`content_id`
// SELALU null. Tidak membawa preamble/periode sendiri (sama pola `tt_live`),
// dipasangkan dengan `ttVideoBerkasDenganPeriode` untuk identitas+periode.
// ---------------------------------------------------------------------------
// 'Impresi iklan produk'/'Jumlah klik iklan produk' ditambahkan 2026-09-16
// (`G1-09-2BII-TTADS-SAMPLE` DITUTUP) — SEKARANG bagian `kolomDipanen`
// (`@cdps/core` `pdt/modules.ts`), jadi WAJIB ada di fixture supaya
// `validasiKolomWajib` tidak menolak berkas ini (lihat komentar di sana).
const HEADER_TT_ADS_PRODUCT = ['ID Campaign', 'Nama kampanye', 'ID produk', 'ID video', 'Akun TikTok', 'Biaya', 'Pesanan SKU', 'Biaya per pesanan', 'Pendapatan kotor', 'Impresi iklan produk', 'Jumlah klik iklan produk'];

function ttAdsProductBerkas(nama: string, baris: readonly [string, string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_ADS_PRODUCT,
    ...baris.map(([kampanyeId, biaya, pesananSku, gmv]) => [kampanyeId, 'Kampanye A', 'PRD-1', 'VID-1', 'akun', biaya, pesananSku, '0', gmv, '0', '0']),
  ];
  return { nama, sha256: 'sha-tt-ads-product', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_product', ambiguous: false, matches: ['tt_ads_product'] };
}

// 'ROI' (nama SALAH, dugaan awal) DIGANTI 'Tayangan LIVE' 2026-09-16
// (`G1-09-2BII-TTADS-SAMPLE` DITUTUP) — lihat komentar `modules.ts`: kolom
// asli bernama `ROI (Toko saat ini)`, dan `ROI` tidak pernah diekstrak, jadi
// dikeluarkan dari `kolomDipanen`; `Tayangan LIVE` SEKARANG wajib (diekstrak).
const HEADER_TT_ADS_LIVE = ['Nama LIVE', 'ID Campaign', 'Nama kampanye', 'Biaya', 'Pesanan SKU', 'Pendapatan kotor', 'Tayangan LIVE'];

function ttAdsLiveBerkas(nama: string, baris: readonly [string, string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_ADS_LIVE,
    ...baris.map(([kampanyeId, biaya, pesananSku, gmv]) => ['LIVE A', kampanyeId, 'Kampanye Live A', biaya, pesananSku, gmv, '0']),
  ];
  return { nama, sha256: 'sha-tt-ads-live', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_live', ambiguous: false, matches: ['tt_ads_live'] };
}

describeDb('commitUploadBatch (2026-09-16) — baris fakta tt_ads_product → pdt_fact_ads', () => {
  it('satu baris per kampanye, sku_id/content_id NULL, roas DITURUNKAN gmv÷biaya', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductBerkas('ads-product.xlsx', [['CAM-1', '100000', '5', '400000']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      // tayangan/klik: 0 (BUKAN null) — fixture `ttAdsProductBerkas` SEKARANG
      // selalu membawa 'Impresi iklan produk'/'Jumlah klik iklan produk' (wajib
      // sejak `G1-09-2BII-TTADS-SAMPLE`), default '0' untuk baris di luar fokus.
      sumber: 'tt_ads_product', kampanye_id: 'CAM-1', platform_product_id: null, sku_id: null, content_id: null,
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, tayangan: 0, klik: 0, pesanan_sku: 5,
    });
    expect(Number(rows[0].biaya)).toBe(100000);
    expect(Number(rows[0].gmv)).toBe(400000);
    expect(Number(rows[0].roas)).toBe(4);
  });

  it('commit ULANG periode yang sama ⇒ replace-on-recommit, bukan menumpuk duplikat', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const pertama = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductBerkas('ads-product.xlsx', [['CAM-1', '100000', '5', '400000']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect((await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_product')).toHaveLength(1);

    const kedua = [
      ttVideoBerkasDenganPeriode('video-2.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductBerkas('ads-product-revisi.xlsx', [['CAM-1', '150000', '8', '600000']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_product');
    expect(rows).toHaveLength(1); // BUKAN 2
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].biaya)).toBe(150000);
  });

  // `G1-09-2BII-TTADS-SAMPLE` DITUTUP 2026-09-16 — `tayangan`/`klik` diisi dari
  // 'Impresi iklan produk'/'Jumlah klik iklan produk' (kolom nyata, diverifikasi
  // sample asli Avitaskin — lihat docblock `ekstrakBarisTtAdsProduct`, `@cdps/core`).
  it('tayangan/klik terisi dari Impresi iklan produk/Jumlah klik iklan produk', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const aoa: unknown[][] = [
      HEADER_TT_ADS_PRODUCT,
      ['CAM-1', 'Kampanye A', 'PRD-1', 'VID-1', 'akun', '100000', '5', '20000', '400000', '10000', '150'],
    ];
    const berkas: PdtPreviewBerkasInput[] = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      { nama: 'ads-product.xlsx', sha256: 'sha-tt-ads-product-2', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_product', ambiguous: false, matches: ['tt_ads_product'] },
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const [row] = await loadFactAds(cpId);
    expect(row.tayangan).toBe(10000);
    expect(row.klik).toBe(150);
  });
});

describeDb('commitUploadBatch (2026-09-16) — baris fakta tt_ads_live → pdt_fact_ads', () => {
  it('satu baris per kampanye, sku_id/content_id NULL, roas DITURUNKAN gmv÷biaya (kolom ROI mentah diabaikan)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsLiveBerkas('ads-live.xlsx', [['CAM-2', '1000000', '10', '3160000']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      // tayangan: 0 (BUKAN null) — fixture `ttAdsLiveBerkas` SEKARANG selalu
      // membawa 'Tayangan LIVE' (wajib sejak `G1-09-2BII-TTADS-SAMPLE`),
      // default '0'. `klik` TETAP null — modul ini tidak punya kolom klik.
      sumber: 'tt_ads_live', kampanye_id: 'CAM-2', sku_id: null, content_id: null,
      batch_id: persiapan.batchId, tayangan: 0, klik: null, pesanan_sku: 10,
    });
    expect(Number(rows[0].biaya)).toBe(1000000);
    expect(Number(rows[0].gmv)).toBe(3160000);
    expect(Number(rows[0].roas)).toBe(3.16); // BUKAN 99 (kolom ROI mentah fixture, sengaja diabaikan)
  });

  it('dua sumber TikTok ads (product+live) periode sama ⇒ dua baris terpisah, tidak saling menimpa', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductBerkas('ads-product.xlsx', [['CAM-1', '100000', '5', '400000']]),
      ttAdsLiveBerkas('ads-live.xlsx', [['CAM-2', '1000000', '10', '3160000']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactAds(cpId);
    expect(rows.map((r) => r.sumber).sort()).toEqual(['tt_ads_live', 'tt_ads_product']);
  });

  // `G1-09-2BII-TTADS-SAMPLE` DITUTUP 2026-09-16 — `tayangan` diisi dari
  // 'Tayangan LIVE' (`klik` TETAP null, modul ini tidak punya kolom klik).
  it('tayangan terisi dari Tayangan LIVE, klik tetap null', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const aoa: unknown[][] = [
      HEADER_TT_ADS_LIVE,
      ['LIVE A', 'CAM-2', 'Kampanye Live A', '1000000', '10', '3160000', '50000'],
    ];
    const berkas: PdtPreviewBerkasInput[] = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      { nama: 'ads-live.xlsx', sha256: 'sha-tt-ads-live-2', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_live', ambiguous: false, matches: ['tt_ads_live'] },
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const [row] = await loadFactAds(cpId);
    expect(row.tayangan).toBe(50000);
    expect(row.klik).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// TT-ADS-GMVMAX-KAMPANYE (2026-09-30) — ekspor GMV Max tampilan baru (satu baris
// per kampanye, sample asli Qadizza Skincare). Modul `tt_ads_product_kampanye`/
// `tt_ads_live_kampanye` menulis `pdt_fact_ads` dengan `sumber` LAMA supaya
// laporan/skor tidak berubah; `ID Campaign` ganda dalam satu batch (berkas asli
// + salinan yang diganti nama) TIDAK dihitung dua kali.
// ---------------------------------------------------------------------------
const HEADER_TT_ADS_PRODUCT_KAMPANYE = [
  'ID Campaign', 'Nama kampanye', 'Perlindungan ROI', 'shop_roi2_qcpx_spillover_shopping_value', 'Anggaran saat ini',
  'Biaya', 'Biaya Bersih', 'Pengembalian dana', 'Biaya iklan yang dikembalikan', 'Target performa', 'Anggaran harian',
  'Pesanan SKU', 'Biaya per pesanan', 'Pendapatan kotor', 'ROI', 'Peningkatan aktif', 'Mata uang',
];
const HEADER_TT_ADS_LIVE_KAMPANYE = [
  'ID Campaign', 'Nama kampanye', 'Anggaran saat ini', 'Biaya', 'shop_roi2_qcpx_spillover_shopping_value',
  'Perlindungan ROI', 'Target performa', 'Biaya Bersih', 'Pendapatan kotor', 'ROI', 'Pesanan SKU', 'Pengembalian dana',
  'Biaya iklan yang dikembalikan', 'Biaya per pesanan', 'Tayangan LIVE', 'Biaya ROI target', 'Hasil ROI target dasar',
  'Biaya boost penonton', 'Anggaran boost materi iklan', 'Biaya boost materi iklan', 'Peningkatan aktif', 'Mata uang',
];

function ttAdsProductKampanyeBerkas(nama: string, sha256: string): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_ADS_PRODUCT_KAMPANYE,
    ['1872486795598994', '6 Produk Best-Test', 'Tidak memenuhi syarat untuk perlindungan ROI', '0', '500000',
      '1344379', '1344379', '-', '-', 'Penghasilan bruto', '500000', '50', '26888', '7225985', '5.37', '', 'IDR'],
    ['1876289099685554', 'Mix 5 Products', 'Memenuhi syarat untuk perlindungan ROI', '0', '100000',
      '36650', '36650', '-', '-', 'Penghasilan bruto', '100000', '0', '0', '0', '0.00', '', 'IDR'],
  ];
  return { nama, sha256, bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_product_kampanye', ambiguous: false, matches: ['tt_ads_product_kampanye'] };
}

function ttAdsLiveKampanyeBerkas(nama: string, sha256: string): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_ADS_LIVE_KAMPANYE,
    ['1872486598855729', 'GMAX LIVE QADIZZA', '600000', '1893821', '0', 'Memenuhi syarat untuk perlindungan ROI',
      'Penghasilan bruto', '1893821', '15743867', '8.31', '91', '-', '-', '20811', '7249', '1893821', '8.31', '0', '0', '0',
      'Mega LIVE', 'IDR'],
  ];
  return { nama, sha256, bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_live_kampanye', ambiguous: false, matches: ['tt_ads_live_kampanye'] };
}

describeDb('commitUploadBatch (TT-ADS-GMVMAX-KAMPANYE) — ekspor GMV Max per kampanye → pdt_fact_ads', () => {
  it('product + live format baru ⇒ status ok, ditulis dengan sumber tt_ads_product/tt_ads_live', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductKampanyeBerkas('Product campaign data.xlsx', 'sha-kampanye-product'),
      ttAdsLiveKampanyeBerkas('Live campaign data.xlsx', 'sha-kampanye-live'),
    ];
    const preview = await previewUploadBatch(sql, ownerActor(), cpId, berkas);
    const statusPerModul = Object.fromEntries(preview.berkas.map((b) => [b.modulKode, b.status]));
    expect(statusPerModul).toMatchObject({ tt_ads_product_kampanye: 'ok', tt_ads_live_kampanye: 'ok' });

    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactAds(cpId);
    const product = rows.filter((r) => r.sumber === 'tt_ads_product');
    const live = rows.filter((r) => r.sumber === 'tt_ads_live');
    expect(product.map((r) => r.kampanye_id).sort()).toEqual(['1872486795598994', '1876289099685554']);
    const best = product.find((r) => r.kampanye_id === '1872486795598994')!;
    expect(Number(best.biaya)).toBe(1344379);
    expect(Number(best.gmv)).toBe(7225985);
    expect(best).toMatchObject({ pesanan_sku: 50, tayangan: null, klik: null, tipe_kampanye_sumber: null });
    expect(live).toHaveLength(1);
    expect(Number(live[0].biaya)).toBe(1893821);
    expect(Number(live[0].gmv)).toBe(15743867);
    expect(live[0]).toMatchObject({ kampanye_id: '1872486598855729', pesanan_sku: 91, tayangan: 7249, klik: null });
  });

  it('berkas yang sama terunggah dua kali dalam satu ZIP (nama asli + nama tim) ⇒ tiap kampanye ditulis SEKALI', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductKampanyeBerkas('Product campaign data.xlsx', 'sha-kampanye-product-a'),
      ttAdsProductKampanyeBerkas('[ads]-Product && Klien.xlsx', 'sha-kampanye-product-b'),
      ttAdsLiveKampanyeBerkas('Live campaign data.xlsx', 'sha-kampanye-live-a'),
      ttAdsLiveKampanyeBerkas('[ads]-Live && Klien.xlsx', 'sha-kampanye-live-b'),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactAds(cpId);
    expect(rows.filter((r) => r.sumber === 'tt_ads_product')).toHaveLength(2);
    expect(rows.filter((r) => r.sumber === 'tt_ads_live')).toHaveLength(1);
  });

  it('format lama per materi + ringkasan format baru untuk kampanye yang SAMA ⇒ ringkasan tidak menambah ulang (urutan berkas tidak berpengaruh)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      // ringkasan format baru SENGAJA di depan
      ttAdsProductKampanyeBerkas('Product campaign data.xlsx', 'sha-kampanye-product'),
      ttAdsProductBerkas('ads-product-lama.xlsx', [['1872486795598994', '1000', '1', '5000'], ['1872486795598994', '2000', '2', '6000']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_product');
    // 2 baris per materi (format lama) untuk kampanye ...994 + 1 baris ringkasan untuk ...554 saja
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.kampanye_id === '1872486795598994').map((r) => Number(r.biaya)).sort((a, b) => a - b)).toEqual([1000, 2000]);
    expect(rows.filter((r) => r.kampanye_id === '1876289099685554')).toHaveLength(1);
  });
});

// TT-ADS-KAMPANYE-PER-HARI (2026-11-10) — ekspor GMV Max yang diunduh dengan
// rincian "Per Hari" (satu baris per kampanye PER TANGGAL; Linda Hijab Okt 2026).
// Versi 9 men-dedup per BARIS ⇒ hanya hari pertama tiap kampanye tersimpan.
const HEADER_TT_ADS_PRODUCT_KAMPANYE_PER_HARI = ['Per Hari', ...HEADER_TT_ADS_PRODUCT_KAMPANYE];
const HEADER_TT_ADS_LIVE_KAMPANYE_PER_HARI = ['Per Hari', ...HEADER_TT_ADS_LIVE_KAMPANYE];

function ttAdsProductKampanyePerHariBerkas(nama: string, sha256: string): PdtPreviewBerkasInput {
  const baris = (tgl: string, id: string, biaya: string, pesanan: string, gmv: string): unknown[] =>
    [tgl, id, 'Kampanye', 'Memenuhi syarat untuk perlindungan ROI', '0', '1000000',
      biaya, biaya, '-', '-', 'Penghasilan bruto', '1000000', pesanan, '0', gmv, '0', '', 'IDR'];
  const aoa: unknown[][] = [
    HEADER_TT_ADS_PRODUCT_KAMPANYE_PER_HARI,
    baris('2026-07-01', 'K-PH-1', '1000000', '10', '20000000'),
    baris('2026-07-01', 'K-PH-2', '50000', '0', '0'),
    baris('2026-07-02', 'K-PH-1', '3000000', '30', '40000000'),
    baris('2026-07-03', 'K-PH-1', '0', '0', '0'),
  ];
  return { nama, sha256, bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_product_kampanye', ambiguous: false, matches: ['tt_ads_product_kampanye'] };
}

function ttAdsLiveKampanyePerHariBerkas(nama: string, sha256: string): PdtPreviewBerkasInput {
  const baris = (tgl: string, biaya: string, gmv: string, pesanan: string, tayangan: string): unknown[] =>
    [tgl, 'L-PH-1', 'GMAX LIVE', '600000', biaya, '0', 'Memenuhi syarat untuk perlindungan ROI',
      'Penghasilan bruto', biaya, gmv, '0', pesanan, '-', '-', '0', tayangan, '0', '0', '0', '0', '0', '', 'IDR'];
  const aoa: unknown[][] = [
    HEADER_TT_ADS_LIVE_KAMPANYE_PER_HARI,
    baris('2026-07-01', '2000000', '40000000', '50', '1000'),
    baris('2026-07-02', '2000000', '52000000', '70', '1500'),
  ];
  return { nama, sha256, bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_live_kampanye', ambiguous: false, matches: ['tt_ads_live_kampanye'] };
}

describeDb('commitUploadBatch (TT-ADS-KAMPANYE-PER-HARI) — rincian "Per Hari" dijumlah per kampanye', () => {
  it('baris per tanggal ⇒ satu baris per kampanye berisi TOTAL seluruh hari (bukan hari pertama saja)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductKampanyePerHariBerkas('[ads]-Product && Klien.xlsx', 'sha-per-hari-product'),
      ttAdsLiveKampanyePerHariBerkas('[ads]-Live && Klien.xlsx', 'sha-per-hari-live'),
    ];
    const preview = await previewUploadBatch(sql, ownerActor(), cpId, berkas);
    const statusPerModul = Object.fromEntries(preview.berkas.map((b) => [b.modulKode, b.status]));
    expect(statusPerModul).toMatchObject({ tt_ads_product_kampanye: 'ok', tt_ads_live_kampanye: 'ok' });

    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactAds(cpId);
    const product = rows.filter((r) => r.sumber === 'tt_ads_product');
    expect(product.map((r) => r.kampanye_id).sort()).toEqual(['K-PH-1', 'K-PH-2']);
    const k1 = product.find((r) => r.kampanye_id === 'K-PH-1')!;
    expect(Number(k1.biaya)).toBe(4000000);
    expect(Number(k1.gmv)).toBe(60000000);
    expect(k1.pesanan_sku).toBe(40);
    expect(Number(k1.roas)).toBe(15);

    const live = rows.filter((r) => r.sumber === 'tt_ads_live');
    expect(live).toHaveLength(1);
    expect(Number(live[0].biaya)).toBe(4000000);
    expect(Number(live[0].gmv)).toBe(92000000);
    expect(live[0]).toMatchObject({ kampanye_id: 'L-PH-1', pesanan_sku: 120, tayangan: 2500 });
  });

  it('berkas per hari yang sama terunggah dua kali ⇒ total tetap dihitung SEKALI', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttAdsProductKampanyePerHariBerkas('Product campaign data.xlsx', 'sha-per-hari-product-a'),
      ttAdsProductKampanyePerHariBerkas('[ads]-Product && Klien.xlsx', 'sha-per-hari-product-b'),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const product = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_product');
    expect(product).toHaveLength(2);
    expect(product.reduce((n, r) => n + Number(r.biaya), 0)).toBe(4050000);
  });
});

// F-03 (M20 R9, videoviews-only, 2026-09-23) — `tt_ads_manager_videoviews` →
// `pdt_fact_ads`, `tujuan = 'upper'` LITERAL. Header PERSIS sample asli
// pemilik (Ultrasleep, `Ultrasleep_Video_views_TTAM.xlsx`) — lihat docblock
// `ekstrakBarisTtamVideoViews`, `@cdps/core` `pdt/fakta.ts`.
const HEADER_TTAM_VIDEOVIEWS = [
  'Ad name', 'Primary status', 'Secondary status', 'Spend', 'CPM', 'Cost per result',
  '6-second focused views', 'Result rate', '6-second focused views (paid views)',
  'Focused view 6-second view rate (impression)', 'Impressions', 'Secondary source',
  'Primary source', 'Attribution source', 'Currency',
];

function ttamVideoViewsBerkas(nama: string, baris: readonly [string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TTAM_VIDEOVIEWS,
    ...baris.map(([adName, spend, impressions]) => [
      adName, 'Paused', '', spend, '1220', '14.972', '178', '0.0815', '174', '0.0815', impressions, 'x', 'y', '-', 'IDR',
    ]),
  ];
  return { nama, sha256: 'sha-ttam-videoviews', bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: 'tt_ads_manager_videoviews', ambiguous: false, matches: ['tt_ads_manager_videoviews'] };
}

describeDb('commitUploadBatch (F-03/M20 R9) — baris fakta tt_ads_manager_videoviews → pdt_fact_ads', () => {
  it('satu baris per Ad name, sku_id/content_id/gmv/pesanan_sku/roas NULL, tujuan=upper', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamVideoViewsBerkas('ttam-videoviews.xlsx', [['Ad name 1', '2665', '2184']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      sumber: 'tt_ads_manager_videoviews', kampanye_id: 'Ad name 1', sku_id: null, content_id: null,
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, tayangan: 2184, klik: null,
      pesanan_sku: null, gmv: null, roas: null, tipe_kampanye_sumber: null, tujuan: 'upper',
    });
    expect(Number(rows[0].biaya)).toBe(2665);
  });

  it('commit ULANG periode yang sama ⇒ replace-on-recommit, bukan menumpuk duplikat', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const pertama = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamVideoViewsBerkas('ttam-videoviews.xlsx', [['Ad name 1', '2665', '2184']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect((await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_manager_videoviews')).toHaveLength(1);

    const kedua = [
      ttVideoBerkasDenganPeriode('video-2.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamVideoViewsBerkas('ttam-videoviews-revisi.xlsx', [['Ad name 1', '5000', '9000']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_manager_videoviews');
    expect(rows).toHaveLength(1); // BUKAN 2
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].biaya)).toBe(5000);
  });

  // `bacaIklanTiktok` (bagian "iklan"/GMV Max, dibaca `rakitLaporanTiktok`)
  // TIDAK membaca sumber ini — `sumber in ('tt_ads_product', 'tt_ads_live')`
  // eksplisit (allow-list, bukan deny-list), pola sama tes sibling
  // "sumber shopee_ads_* TIDAK ikut terhitung" di bawah. Ini yang membuat F-02
  // guardrail (`tujuan='upper'`) berlaku otomatis untuk ROAS Attainment GMV
  // Max tanpa kode tambahan di sini.
  it('bacaIklanTiktok (bagian "iklan"/GMV Max) TIDAK membaca sumber ini — allow-list, bukan deny-list', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamVideoViewsBerkas('ttam-videoviews.xlsx', [['Ad name 1', '2665', '2184']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.iklan).toBeNull();
  });

  // F-03 lanjutan (M20 R9, 2026-09-23) — regresi end-to-end untuk DUA kuirk
  // TTAM ditemukan sesudah merge pertama (lihat docblock kuirk `fakta.ts`):
  // baris "Total of N results" TIDAK boleh jadi kampanye palsu, dan duplikat
  // Ad name TIDAK boleh melanggar `uq_pdt_fact_ads` (harus DIJUMLAHKAN
  // sebelum insert, bukan ditulis sebagai baris terpisah).
  it('baris "Total of N results" dilewati DAN duplikat Ad name dijumlahkan — commit tidak gagal, nol kampanye palsu', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamVideoViewsBerkas('ttam-videoviews.xlsx', [
        ['Ad name 1', '2665', '2184'],
        ['Ad name 1', '1000', '500'],
        ['Total of 2 results', '3665', '2684'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_manager_videoviews');
    expect(rows).toHaveLength(1); // BUKAN 2 (uq_pdt_fact_ads) apalagi 3 (baris Total ikut tertulis)
    expect(rows[0].kampanye_id).toBe('Ad name 1');
    expect(Number(rows[0].biaya)).toBe(2665 + 1000);
    expect(rows[0].tayangan).toBe(2184 + 500);
  });
});

// F-03 lanjutan (M20 R9, 2026-09-23) — regresi: migrasi `20261205010000`
// menambah `anyOf` varian Bahasa Indonesia ke `tandaTanganKolom`
// `tt_ads_manager_videoviews` TANPA baris `pdt_kolom_alias` yang
// memetakannya — berkas ID DETEKSI benar tapi GAGAL `validasiKolomWajib`
// (nol 'Ad name'/'Spend'/'Impressions' literal di berkas itu). Ditutup
// migrasi `20261206010000` (tiga baris alias). Tes ini membuktikan jalur
// PENUH (deteksi → wajib) lewat `previewUploadBatch`, bukan cuma ekstraksi
// murni (yang sudah dites `fakta.test.ts` — itu tidak menyentuh
// `validasiKolomWajib`/alias sama sekali).
describeDb('previewUploadBatch (F-03 lanjutan) — tt_ads_manager_videoviews varian Bahasa Indonesia lolos kolom wajib', () => {
  it('header Nama Iklan/Belanja/Impresi ⇒ status ok (bukan gagal), lewat alias pdt_kolom_alias', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const headerId = [
      'Nama Iklan', 'Status utama', 'Status sekunder', 'Belanja', 'Impresi', 'Jangkauan',
      'Tayangan video', 'CPM', 'Sumber sekunder', 'Sumber utama', 'Sumber atribusi', 'Mata Uang',
    ];
    const aoa: unknown[][] = [
      headerId,
      ['Nama Iklan2026-08-05 09:00:00', 'Aktif', '', '30000', '6000', '5500', '4000', '5000', 'Akun TikTok', 'Konten milik sendiri', '-', 'IDR'],
    ];
    const input: PdtPreviewBerkasInput = {
      nama: 'ttam-videoviews-id.xlsx', sha256: 'sha-ttam-videoviews-id', bytes: 100, ditolakPagar: null, decodeGagal: null,
      aoa, sheets: null, modulTerdeteksi: 'tt_ads_manager_videoviews', ambiguous: false, matches: ['tt_ads_manager_videoviews'],
    };
    const hasil = await previewUploadBatch(sql, ownerActor(), cpId, [input]);
    expect(hasil.berkas[0]).toMatchObject({ status: 'ok', modulKode: 'tt_ads_manager_videoviews', pesan: null });
  });
});

// F-03 lanjutan (M20 R9, 2026-09-23) — `tt_ads_manager_consideration`/
// `_follows`/`_showcase` → `pdt_fact_ads`. Header PERSIS sample asli pemilik
// (Gold Pigeon) — lihat docblock `ekstrakBarisTtamConsideration`/`_Follows`/
// `_Showcase`, `@cdps/core` `pdt/fakta.ts`.
const HEADER_TTAM_CONSIDERATION = [
  'Ad name', 'Primary status', 'Secondary status', 'Spend', 'Impressions', 'CPM',
  'New consideration size', 'Cost per consideration', 'New consideration rate',
  '6-second focused views', 'Focused view 6-second view rate (impression)',
  'Clicks (destination)', 'Paid likes', 'Paid shares', 'Paid comments', 'Paid follows',
  'Secondary source', 'Primary source', 'Attribution source', 'Currency',
];

// F-04 (M20-R9-F-04-TAHAP-FUNNEL) — `hasil` (5th tuple element, opsional,
// default '0') ditulis ke kolom sumber `hasil` modul itu bila header
// membawanya ('Paid follows' untuk `follows`, 'Adds to cart (Shop)' untuk
// `showcase`, TIDAK ADA untuk `consideration` — `idxHasil` tetap -1, `hasil`
// baris tetap 'x' TAPI tidak pernah dibaca karena `kolomHasil: null` di
// pemanggil). Sebelum F-04 kolom-kolom itu dibiarkan 'x' generik (aman,
// belum ada consumer) — sejak F-04 'x' tidak lagi valid (`parsePdtAngka('x')`
// ⇒ NaN ⇒ INSERT integer gagal), jadi harus diisi angka.
function ttamUpperFunnelBerkas(
  modulKode: 'tt_ads_manager_consideration' | 'tt_ads_manager_follows' | 'tt_ads_manager_showcase',
  header: readonly string[],
  nama: string,
  baris: readonly [string, string, string, string, string?][],
): PdtPreviewBerkasInput {
  const idxSpend = header.indexOf('Spend');
  const idxImpressions = header.indexOf('Impressions');
  const idxClicks = header.indexOf('Clicks (destination)');
  const idxHasil = header.indexOf('Paid follows') !== -1 ? header.indexOf('Paid follows') : header.indexOf('Adds to cart (Shop)');
  const aoa: unknown[][] = [
    [...header],
    ...baris.map(([adName, spend, impressions, clicks, hasil]) => {
      const row: string[] = header.map(() => 'x');
      row[0] = adName;
      row[idxSpend] = spend;
      row[idxImpressions] = impressions;
      row[idxClicks] = clicks;
      if (idxHasil !== -1) row[idxHasil] = hasil ?? '0';
      return row;
    }),
  ];
  return { nama, sha256: `sha-${modulKode}`, bytes: 100, ditolakPagar: null, decodeGagal: null, aoa, sheets: null, modulTerdeteksi: modulKode, ambiguous: false, matches: [modulKode] };
}

describeDb('commitUploadBatch (F-03 lanjutan/M20 R9) — tt_ads_manager_consideration/_follows/_showcase → pdt_fact_ads', () => {
  it('tt_ads_manager_consideration: satu baris per Ad name, klik dari Clicks (destination), tujuan=upper', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamUpperFunnelBerkas('tt_ads_manager_consideration', HEADER_TTAM_CONSIDERATION, 'ttam-consideration.xlsx', [['Ad name 1', '79389', '16962', '721']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_manager_consideration');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kampanye_id: 'Ad name 1', sku_id: null, content_id: null, tayangan: 16962, klik: 721,
      pesanan_sku: null, gmv: null, roas: null, tipe_kampanye_sumber: null, tujuan: 'upper',
      // F-04 (M20-R9-F-04-TAHAP-FUNNEL) — `hasil` PERMANEN null untuk consideration, nol consumer report.
      hasil: null,
    });
    expect(Number(rows[0].biaya)).toBe(79389);
  });

  it('tt_ads_manager_follows: baris "Total of N results" dilewati, duplikat Ad name dijumlahkan', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const headerFollows = ['Ad name', 'Primary status', 'Secondary status', 'Spend', 'Impressions', 'Clicks (destination)', 'CPC (destination)', 'Paid follows', 'Results', 'Secondary source', 'Primary source', 'Attribution source', 'Currency'];
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamUpperFunnelBerkas('tt_ads_manager_follows', headerFollows, 'ttam-follows.xlsx', [
        ['Ad name 1', '9360', '46', '0', '3'],
        ['Ad name 1', '22253', '113', '0', '2'],
        ['Total of 2 results', '31613', '159', '0', '5'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_manager_follows');
    expect(rows).toHaveLength(1);
    expect(rows[0].kampanye_id).toBe('Ad name 1');
    expect(Number(rows[0].biaya)).toBe(9360 + 22253);
    expect(rows[0].tayangan).toBe(46 + 113);
    // F-04 (M20-R9-F-04-TAHAP-FUNNEL) — `hasil` (Paid follows) dijumlahkan sama seperti biaya/tayangan.
    expect(rows[0].hasil).toBe(3 + 2);
  });

  it('tt_ads_manager_showcase: bacaIklanTiktok TIDAK membaca sumber ini (allow-list, bukan deny-list)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const headerShowcase = ['Ad name', 'Primary status', 'Secondary status', 'Spend', 'Impressions', 'Clicks (destination)', 'CPC (destination)', 'Product page views (Shop)', 'Adds to cart (Shop)', 'Add to cart value (Shop)', 'Checkouts initiated (Shop)', 'Checkout initiation value (Shop)', 'Secondary source', 'Primary source', 'Attribution source', 'Currency'];
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttamUpperFunnelBerkas('tt_ads_manager_showcase', headerShowcase, 'ttam-showcase.xlsx', [['Ad name 1', '491679', '121988', '9475', '224']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = (await loadFactAds(cpId)).filter((r) => r.sumber === 'tt_ads_manager_showcase');
    expect(rows).toHaveLength(1);
    // F-04 (M20-R9-F-04-TAHAP-FUNNEL) — `hasil` (Adds to cart (Shop)) ditulis, konsumen `sc_atc`/funnel `atc`.
    expect(rows[0]).toMatchObject({ tujuan: 'upper', gmv: null, roas: null, hasil: 224 });
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.iklan).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G2-01-KUADRAN-SKU langkah 1) — tt_product_analytics →
// pdt_fact_sku_period, sisi TikTok untuk tabel yang sebelumnya hanya diisi
// Shopee (`shopee_ams_produk`, modul KEDELAPAN). `basis = 'net'` TERVERIFIKASI
// lewat `G1-07-TIKTOK-REKONSILIASI` — lihat docblock penulis di `pdt.ts` untuk
// bukti kesetaraan dengan `tt_shop_analytics` (yang sudah memakai basis 'net').
// `ttProductAnalyticsBerkasBaris` BEDA dari `ttProductAnalyticsBerkas` di atas
// (satu baris 'Ringkasan data' untuk tes rekonsiliasi) — di sini multi-baris,
// kontrol penuh tiap kolom, untuk menguji penulis fakta per-SKU.
// ---------------------------------------------------------------------------
function ttProductAnalyticsBerkasBaris(
  nama: string,
  baris: readonly [
    idProduk: string, gmv: string, gmvKreator: string, gmvVideo: string, gmvLive: string,
    pesananSku: string, ctr: string, ctor: string, impresi: string, klik: string,
  ][],
): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_PRODUCT_ANALYTICS,
    ...baris.map(([idProduk, gmv, gmvKreator, gmvVideo, gmvLive, pesananSku, ctr, ctor, impresi, klik]) =>
      [idProduk, gmv, gmvKreator, gmvVideo, gmvLive, pesananSku, '0', ctr, ctor, impresi, 'Active', 'Produk', klik]),
  ];
  return {
    nama, sha256: 'sha-tt-productanalytics-baris', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_product_analytics', ambiguous: false, matches: ['tt_product_analytics'],
  };
}

describeDb('commitUploadBatch (G2-01-KUADRAN-SKU langkah 1) — baris fakta tt_product_analytics → pdt_fact_sku_period', () => {
  async function fixture(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, null);
  }

  it('satu baris per ID Produk, sku_id NULL, platform_product_id terisi, basis="net" — "Produk terjual" TIDAK ditulis (bukan kolomDipanen modul ini)', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttProductAnalyticsBerkasBaris('product-analytics.xlsx', [
        ['PRD-1', '1000000', '200000', '300000', '400000', '50', '0.05', '0.1', '10000', '500'],
        ['PRD-2', '500000', '0', '0', '0', '5', '0', '0', '0', '0'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      sku_id: null, client_platform_id: cpId, platform_product_id: 'PRD-1', basis: 'net',
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, pesanan_sku: 50, impresi: 10000, klik: 500,
      produk_terjual: null, pesanan: null,
    });
    expect(Number(rows[0].gmv)).toBe(1000000);
    expect(Number(rows[0].gmv_dari_kreator)).toBe(200000);
    expect(Number(rows[0].gmv_video_penjual)).toBe(300000);
    expect(Number(rows[0].gmv_live_penjual)).toBe(400000);
    expect(Number(rows[0].ctr)).toBe(0.05);
    expect(Number(rows[0].ctor)).toBe(0.1);
    expect(rows[1].platform_product_id).toBe('PRD-2');
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit) — produk yang hilang dari batch baru IKUT terhapus', async () => {
    const cpId = await fixture();
    const pertama = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttProductAnalyticsBerkasBaris('product-analytics.xlsx', [
        ['PRD-1', '1000000', '0', '0', '0', '5', '0', '0', '0', '0'],
        ['PRD-2', '500000', '0', '0', '0', '3', '0', '0', '0', '0'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactSkuPeriod(cpId)).toHaveLength(2);

    const kedua = [
      ttVideoBerkasDenganPeriode('video-2.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttProductAnalyticsBerkasBaris('product-analytics-revisi.xlsx', [
        ['PRD-1', '1500000', '0', '0', '0', '8', '0', '0', '0', '0'],
      ]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — PRD-2 hilang dari batch baru, ikut terhapus
    expect(rows[0].platform_product_id).toBe('PRD-1');
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].gmv)).toBe(1500000);
  });
});

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul kedua) — baris fakta tt_video → pdt_fact_content', () => {
  async function fixture(akunKontenToko: readonly string[] | null): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, akunKontenToko);
  }

  it('satu baris per ID Video, jenis=video, sku_id/waktu_posting NULL (belum ada pdt_sku_master/parser Waktu)', async () => {
    const cpId = await fixture(['KR-1']);
    const berkas = ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [
      ['KR-1', 'V1', '1000', '50', '5', '10', '2000000'],
      ['KR-1', 'V2', '500', '20', '2', '5', '400000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    expect(persiapan.status).toBe('parsing'); // identitas cocok, TikTok belum punya rekonsiliasi (G1-07-TIKTOK-REKONSILIASI)
    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      platform_content_id: 'V1', jenis: 'video', batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI,
      creator_platform_id: 'KR-1', creator_handle: 'Kreator', is_akun_toko: true,
      waktu_posting: null, sku_id: null, vv: 1000, likes: 50, komentar: null, dibagikan: 5, klik_produk: 10,
    });
    expect(Number(rows[0].gmv)).toBe(2000000);
    expect(rows[1].platform_content_id).toBe('V2');
  });

  it('is_akun_toko false bila ID Kreator video tidak ada di akun_konten_toko klien', async () => {
    const cpId = await fixture(['KR-LAIN-YANG-TERIKAT', 'KR-1']); // 'KR-1' harus ada supaya identitas TIDAK tolak — video di sini dari kreator BERBEDA
    const berkas = ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [
      ['KR-1', 'V1', '1000', '50', '5', '10', '2000000'],
      ['KR-AFILIASI', 'V2', '500', '20', '2', '5', '400000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    const rows = await loadFactContent(cpId);
    expect(rows.find((r) => r.platform_content_id === 'V1')!.is_akun_toko).toBe(true);
    expect(rows.find((r) => r.platform_content_id === 'V2')!.is_akun_toko).toBe(false);
  });

  it('commit ULANG (ID Video sama) ⇒ ON CONFLICT DO UPDATE — baris diperbarui di tempat, bukan digandakan', async () => {
    const cpId = await fixture(['KR-1']);
    const pertama = ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [
      ['KR-1', 'V1', '1000', '50', '5', '10', '2000000'],
    ]);
    await commitUploadBatch(sql, ownerActor(), cpId, [pertama], []);
    expect(await loadFactContent(cpId)).toHaveLength(1);

    const kedua = ttVideoBerkasLengkap('video-revisi.xlsx', '01/07/2026 - 31/07/2026', [
      ['KR-1', 'V1', '1500', '80', '9', '20', '2500000'],
    ]);
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, [kedua], []);
    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — ON CONFLICT DO UPDATE, bukan baris baru
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(rows[0].vv).toBe(1500);
    expect(Number(rows[0].gmv)).toBe(2500000);
  });

  it("ID Kreator tidak terdaftar di akun_konten_toko ⇒ TIDAK ditolak (2026-12-11), fakta tetap ditulis", async () => {
    const cpId = await fixture(['KR-LAIN']);
    const berkas = ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [
      ['KR-1', 'V1', '1000', '50', '5', '10', '2000000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkas], []);
    expect(persiapan.status).not.toBe('ditolak');
    expect((await loadFactContent(cpId)).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KETIGA) — `shopee_parent_sku`/
// `tt_orders` → `pdt_sku_master` (lihat fakta.ts @cdps/core untuk kenapa modul
// ini, bukan `shopee_live`/`shopee_video` seperti rekomendasi sesi lalu — dan
// kenapa `tt_orders` SENDIRIAN, bukan digabung `tt_transaction_product`).
// Beda dari dua modul di atas: tabel MASTER (Rule 19), UPSERT sungguhan.
// ---------------------------------------------------------------------------
interface SkuMasterRow {
  platform_product_id: string;
  platform_variation_id: string;
  seller_sku: string | null;
  nama_produk: string | null;
  nama_variasi: string | null;
  kategori_platform: string | null;
  harga_satuan_terakhir: string | null;
  status_listing: string;
  first_seen_at: Date;
  last_seen_at: Date;
}

async function loadSkuMaster(clientPlatformId: number): Promise<SkuMasterRow[]> {
  return sql<SkuMasterRow[]>`select * from pdt_sku_master where client_platform_id = ${clientPlatformId} order by platform_product_id, platform_variation_id`;
}

/** `shopee_parent_sku` TANPA preamble/periode sendiri (sama seperti bentuk asli — lihat `shopeeParentSkuBerkas` di atas), beberapa baris SKU sekaligus untuk uji upsert `pdt_sku_master`. */
function shopeeParentSkuBerkasMulti(nama: string, baris: readonly [string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_PARENT_SKU,
    ...baris.map(([kodeProduk, kodeVariasi, skuInduk]) => [kodeProduk, kodeVariasi, skuInduk, '0', '0', '0', '0', '0%', '0%', '0']),
  ];
  return {
    nama, sha256: 'sha-parentsku-multi', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_parent_sku', ambiguous: false, matches: ['shopee_parent_sku'],
  };
}

const HEADER_TT_ORDERS = [
  'Order ID', 'SKU ID', 'Seller SKU', 'Product Name', 'Variation', 'Quantity',
  'SKU Unit Original Price', 'SKU Subtotal After Discount', 'Order Status', 'Paid Time',
  'Product Category', 'Creator Handle', 'Created Time',
];

/**
 * `tt_orders` untuk tes `% batal` (B1-BATAL-TIKTOK) — satu tuple = satu BARIS
 * pesanan, jadi `orderId` boleh berulang (itu yang membuat dedup teruji).
 */
function ttOrdersBatalBerkas(
  nama: string,
  baris: readonly [orderId: string, status: string, dibuat: string][],
): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_ORDERS,
    ...baris.map(([orderId, status, dibuat]) => [
      orderId, 'SKU-1', 'SLR-1', 'Produk', 'Varian', '1', '0', '10000', status, '', 'Kat', '', dibuat,
    ]),
  ];
  return {
    nama, sha256: 'sha-ttorders-batal', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_orders', ambiguous: false, matches: ['tt_orders'],
  };
}

/** `tt_orders` (Semua Pesanan) — tidak membawa 'ID Kreator'/periode sendiri (Rule 5 ayat 2: mewarisi dari berkas lain di batch yang sama, sama pola `ttOrdersBerkas` dipasangkan dengan `ttVideoBerkasLengkap` di tes di bawah). */
function ttOrdersBerkas(nama: string, baris: readonly [string, string, string, string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_ORDERS,
    ...baris.map(([skuId, sellerSku, productName, variation, harga, kategori]) => [
      'ORD-1', skuId, sellerSku, productName, variation, '1', harga, harga, 'Completed', '01/07/2026', kategori, 'KR-1',
    ]),
  ];
  return {
    nama, sha256: 'sha-ttorders', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_orders', ambiguous: false, matches: ['tt_orders'],
  };
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KETIGA) — shopee_parent_sku → pdt_sku_master', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per (Kode Produk, Kode Variasi), status_listing aktif, nama_produk/kategori/harga NULL (tidak ada di whitelist modul ini)', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), // identitas+periode
      shopeeParentSkuBerkasMulti('parent-sku.xlsx', [
        ['P1', 'V1', 'SKU1'],
        ['P1', 'V2', 'SKU2'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadSkuMaster(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      platform_product_id: 'P1', platform_variation_id: 'V1', seller_sku: 'SKU1',
      nama_produk: null, nama_variasi: null, kategori_platform: null, harga_satuan_terakhir: null,
      status_listing: 'aktif',
    });
    expect(rows[1].platform_variation_id).toBe('V2');
  });

  it('commit ULANG (SKU sama) ⇒ UPSERT di tempat (last_seen_at maju), bukan baris baru', async () => {
    const cpId = await fixture();
    const t1 = new Date('2026-07-01T00:00:00Z');
    const t2 = new Date('2026-07-15T00:00:00Z');
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeParentSkuBerkasMulti('parent-sku.xlsx', [['P1', 'V1', 'SKU-LAMA']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, [], t1);
    const setelahPertama = await loadSkuMaster(cpId);
    expect(setelahPertama).toHaveLength(1);
    const firstSeenAsli = setelahPertama[0].first_seen_at;

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeParentSkuBerkasMulti('parent-sku-2.xlsx', [['P1', 'V1', 'SKU-BARU']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, kedua, [], t2);
    const rows = await loadSkuMaster(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — UPSERT, bukan baris baru
    expect(rows[0].seller_sku).toBe('SKU-BARU'); // nilai TERBARU menang
    expect(new Date(rows[0].first_seen_at).getTime()).toBe(new Date(firstSeenAsli).getTime()); // first_seen_at TIDAK berubah
    expect(new Date(rows[0].last_seen_at).getTime()).toBe(t2.getTime()); // last_seen_at maju
  });

  it("identitas 'tolak' (ID Toko berkas ≠ shop_id tersimpan) ⇒ NOL baris pdt_sku_master ditulis", async () => {
    const cpId = await fixture('SHOP-LAIN');
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeParentSkuBerkasMulti('parent-sku.xlsx', [['P1', 'V1', 'SKU1']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('ditolak');
    expect(await loadSkuMaster(cpId)).toHaveLength(0);
  });
});

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KETIGA) — tt_orders → pdt_sku_master', () => {
  async function fixture(akunKontenToko: readonly string[] | null): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, akunKontenToko);
  }

  it('satu baris per SKU ID, mengisi seller_sku/nama_produk/nama_variasi/kategori_platform/harga sekaligus dari SATU berkas (platform_variation_id selalu string kosong)', async () => {
    const cpId = await fixture(['KR-1']);
    const berkas = [
      ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]), // identitas+periode
      ttOrdersBerkas('orders.xlsx', [
        ['SKU-1', 'SLR-1', 'Kaos Polos', 'Merah / L', '50.000', 'Fashion Pria'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadSkuMaster(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      platform_product_id: 'SKU-1', platform_variation_id: '', seller_sku: 'SLR-1',
      nama_produk: 'Kaos Polos', nama_variasi: 'Merah / L', kategori_platform: 'Fashion Pria',
      status_listing: 'aktif',
    });
    expect(Number(rows[0].harga_satuan_terakhir)).toBe(50000);
  });

  it('dua baris pesanan, SKU sama ⇒ dedup jadi SATU baris master (bukan satu per baris pesanan)', async () => {
    const cpId = await fixture(['KR-1']);
    const berkas = [
      ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]),
      ttOrdersBerkas('orders.xlsx', [
        ['SKU-1', 'SLR-1', 'Kaos Polos', 'Merah / L', '50.000', 'Fashion Pria'],
        ['SKU-1', 'SLR-1', 'Kaos Polos', 'Merah / L', '50.000', 'Fashion Pria'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(await loadSkuMaster(cpId)).toHaveLength(1);
  });

  it("ID Kreator tidak terdaftar ⇒ TIDAK ditolak (2026-12-11), pdt_sku_master tetap ditulis", async () => {
    const cpId = await fixture(['KR-LAIN']);
    const berkas = [
      ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]),
      ttOrdersBerkas('orders.xlsx', [['SKU-1', 'SLR-1', 'Kaos Polos', 'Merah / L', '50.000', 'Fashion Pria']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).not.toBe('ditolak');
    expect((await loadSkuMaster(cpId)).length).toBeGreaterThan(0);
  });
});

describeDb('PDT-SIMPAN-BATCH-MASSAL — fakta ditulis lewat INSERT multi-baris (feedback trial Ads 2026-10-19 butir 3)', () => {
  async function fixture(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, ['KR-1']);
  }

  /** Klien terpisah yang menghitung statement `insert into <tabel>` yang benar-benar dikirim ke server. */
  function klienPenghitung(tabel: string): { sql: Sql; jumlah: () => number } {
    let n = 0;
    const pola = new RegExp(`insert into ${tabel}\\b`);
    const s = createClient(URL!, { overrides: { max: 1, debug: (_k: number, q: string) => { if (pola.test(q)) n += 1; } } });
    return { sql: s, jumlah: () => n };
  }

  it('1.200 baris tt_video ⇒ 3 statement INSERT (500/statement), bukan 1.200 — dan ID Video ganda: baris TERAKHIR menang', async () => {
    const cpId = await fixture();
    const baris: [string, string, string, string, string, string, string][] = [];
    for (let i = 1; i <= 1200; i += 1) {
      baris.push(['KR-1', `V${String(i).padStart(4, '0')}`, String(i), '1', '0', '0', '1000']);
    }
    // ID ganda di AKHIR berkas: rangkaian upsert per-baris lama membuat yang terakhir menang.
    baris.push(['KR-1', 'V0007', '777777', '9', '9', '9', '5000']);
    const berkas = ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', baris);

    const hitung = klienPenghitung('pdt_fact_content');
    try {
      await commitUploadBatch(hitung.sql, ownerActor(), cpId, [berkas], []);
    } finally {
      await hitung.sql.end();
    }
    expect(hitung.jumlah()).toBe(3);

    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(1200);
    const v7 = rows.find((r) => r.platform_content_id === 'V0007')!;
    expect(v7).toMatchObject({ vv: 777777, likes: 9, dibagikan: 9, klik_produk: 9 });
    expect(Number(v7.gmv)).toBe(5000);
    expect(rows.find((r) => r.platform_content_id === 'V1200')!.vv).toBe(1200);
  });

  it('pdt_sku_master, SATU berkas: SKU berulang dikerucutkan ekstraktor (baris terakhir, termasuk sel kosong) — perilaku lama dipertahankan', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]),
      ttOrdersBerkas('orders.xlsx', [
        ['SKU-1', 'SLR-1', 'Kaos Polos', 'Merah / L', '50.000', 'Fashion Pria'],
        ['SKU-1', '', 'Kaos Polos Baru', '', '60.000', ''],
        ['SKU-2', 'SLR-2', 'Topi', 'Hitam', '20.000', 'Aksesoris'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadSkuMaster(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      platform_product_id: 'SKU-1', seller_sku: null, nama_produk: 'Kaos Polos Baru',
      nama_variasi: null, kategori_platform: null, status_listing: 'aktif',
    });
    expect(Number(rows[0].harga_satuan_terakhir)).toBe(60000);
    expect(rows[1]).toMatchObject({ platform_product_id: 'SKU-2', seller_sku: 'SLR-2' });
  });

  it('pdt_sku_master, DUA berkas tt_orders dengan SKU sama: kolom opsional = nilai non-kosong TERAKHIR (lipatan coalesce upsert per-baris lama)', async () => {
    // Batch MINGGUAN (PDT-MINGGUAN): blok `pdt_fact_sku_period` dilewati, jadi dua berkas
    // tt_orders ber-SKU sama sah di sini — di batch bulanan keduanya bertabrakan di
    // `uq_pdt_fact_sku_period_produk` (perilaku lama, tidak disentuh). SKU master tetap ditulis.
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasLengkap('video.xlsx', '08/07/2026 - 14/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]),
      ttOrdersBerkas('orders-1.xlsx', [['SKU-1', 'SLR-1', 'Kaos Polos', 'Merah / L', '50.000', 'Fashion Pria']]),
      ttOrdersBerkas('orders-2.xlsx', [['SKU-1', '', 'Kaos Polos Baru', '', '60.000', '']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadSkuMaster(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      platform_product_id: 'SKU-1', seller_sku: 'SLR-1', nama_produk: 'Kaos Polos Baru',
      nama_variasi: 'Merah / L', kategori_platform: 'Fashion Pria', status_listing: 'aktif',
    });
    expect(Number(rows[0].harga_satuan_terakhir)).toBe(60000);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (PDT-TIKET-TT-ORDERS-FAKTA-DIBAYAR, `docs/backlog/PX_M3_BACKLOG.md`)
// — tt_orders → pdt_fact_sku_period, basis 'dibayar'. Sisi TikTok untuk tabel
// yang sebelumnya HANYA diisi Shopee (`shopee_ams_produk`) di basis ini —
// `tt_product_analytics` di atas menulis basis 'net' terpisah. Lihat docblock
// `ekstrakBarisFaktaSkuTtOrders` (`@cdps/core` `pdt/fakta.ts`) untuk kenapa
// hanya `Order Status` `Completed` yang dihitung.
// ---------------------------------------------------------------------------
function ttOrdersFaktaBerkas(
  nama: string,
  baris: readonly [skuId: string, quantity: string, subtotal: string, status: string, creatorHandle: string][],
): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_ORDERS,
    ...baris.map(([skuId, quantity, subtotal, status, creatorHandle], i) => [
      `ORD-${i + 1}`, skuId, 'SLR-1', 'Produk', 'Varian', quantity, '0', subtotal, status, '01/07/2026', 'Kat', creatorHandle,
    ]),
  ];
  return {
    nama, sha256: 'sha-ttorders-fakta', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_orders', ambiguous: false, matches: ['tt_orders'],
  };
}

// ---------------------------------------------------------------------------
// B1-BATAL-TIKTOK (`docs/DECISIONS.md` 2026-09-20, ketokan pemilik) — `tt_orders`
// → `pdt_fact_shop_daily`, PENULIS KEDUA. Satu-satunya tempat di seluruh pipeline
// di mana satu berkas menambal kolom pada baris yang ditulis berkas LAIN, jadi
// yang diuji di sini bukan cuma angkanya: juga bahwa ia tidak pernah menyentuh
// `pesanan` (milik `tt_shop_analytics`) dan tidak pernah melahirkan baris baru.
// ---------------------------------------------------------------------------
describeDb('commitUploadBatch (B1-BATAL-TIKTOK) — tt_orders → pdt_fact_shop_daily.pesanan_dibatalkan', () => {
  async function fixture(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, ['kreator-a']);
  }

  type BarisHarianTt = Parameters<typeof ttShopAnalyticsBerkasDenganHarian>[3][number];
  const HARIAN_01: BarisHarianTt = ['01/07/2026', '1000000', '10', '9', '10', '-', '10', '1050000', '100', '80', '0.1', '500', '400', '50', '40', '100000'];
  const HARIAN_02: BarisHarianTt = ['02/07/2026', '600000', '5', '5', '5', '-', '5', '650000', '60', '50', '0.1', '300', '250', '30', '25', '120000'];

  it('menulis pembilang DAN penyebutnya sendiri, per hari, tanpa menyentuh `pesanan`', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_600_000, 15, [HARIAN_01, HARIAN_02]),
      ttOrdersBatalBerkas('pesanan.csv', [
        ['O1', 'Selesai', '01/07/2026 08:00:00'],
        ['O2', 'Dibatalkan', '01/07/2026 09:00:00'],
        ['O3', 'Dibatalkan', '01/07/2026 10:00:00'],
        ['O4', 'Selesai', '02/07/2026 08:00:00'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactShopDaily(cpId);
    expect(rows).toHaveLength(2);

    // 01/07: 3 pesanan di `tt_orders`, 2 batal — SEKALIPUN `tt_shop_analytics`
    // melaporkan `Pesanan = 10` untuk hari yang sama. Dua populasi berbeda,
    // itulah kenapa penyebutnya kolom sendiri (lihat migrasi 20261125010000).
    expect(rows[0]).toMatchObject({ pesanan: 10, pesanan_dibatalkan: 2, pesanan_penyebut_batal: 3 });
    // 02/07: satu pesanan, nol batal — nol yang DIKETAHUI, bukan null.
    expect(rows[1]).toMatchObject({ pesanan: 5, pesanan_dibatalkan: 0, pesanan_penyebut_batal: 1 });
  });

  it('DEDUP `Order ID` — pesanan multi-SKU tetap satu pesanan', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_000_000, 10, [HARIAN_01]),
      ttOrdersBatalBerkas('pesanan.csv', [
        ['O1', 'Dibatalkan', '01/07/2026 08:00:00'],
        ['O1', 'Dibatalkan', '01/07/2026 08:00:00'],
        ['O1', 'Dibatalkan', '01/07/2026 08:00:00'],
        ['O2', 'Selesai', '01/07/2026 09:00:00'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const [row] = await loadFactShopDaily(cpId);
    // Tanpa dedup: 4 baris ⇒ 3/4 = 75%. Yang benar 1/2 = 50%.
    expect(row).toMatchObject({ pesanan_dibatalkan: 1, pesanan_penyebut_batal: 2 });
  });

  it('hari yang TIDAK punya baris `tt_shop_analytics` tidak melahirkan baris baru — `UPDATE`, bukan `INSERT`', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_000_000, 10, [HARIAN_01]),
      ttOrdersBatalBerkas('pesanan.csv', [
        ['O1', 'Dibatalkan', '01/07/2026 08:00:00'],
        // 09/07 tidak ada di blok "Data harian" — pembatalannya HILANG dengan
        // sengaja. Meng-`insert` baris untuknya berarti mengarang gmv=0/pesanan=0.
        ['O2', 'Dibatalkan', '09/07/2026 08:00:00'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactShopDaily(cpId);
    expect(rows).toHaveLength(1);
    expect(ymd(rows[0].tanggal)).toBe('2026-07-01');
    expect(rows[0]).toMatchObject({ pesanan_dibatalkan: 1, pesanan_penyebut_batal: 1 });
  });

  it('batch TANPA `tt_orders` ⇒ kedua kolom tetap NULL — absen bukan nol (G1-03)', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_000_000, 10, [HARIAN_01]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const [row] = await loadFactShopDaily(cpId);
    expect(row.pesanan_dibatalkan).toBeNull();
    expect(row.pesanan_penyebut_batal).toBeNull();
  });

  it('commit ULANG memperbarui kedua kolom di tempat — bukan menumpuk baris', async () => {
    const cpId = await fixture();
    const buat = (statusO2: string) => [
      ttVideoBerkasDenganPeriode('video.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026'),
      ttShopAnalyticsBerkasDenganHarian('shop-analytics.xlsx', 1_000_000, 10, [HARIAN_01]),
      ttOrdersBatalBerkas('pesanan.csv', [
        ['O1', 'Dibatalkan', '01/07/2026 08:00:00'],
        ['O2', statusO2, '01/07/2026 09:00:00'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, buat('Dibatalkan'), []);
    expect((await loadFactShopDaily(cpId))[0]).toMatchObject({ pesanan_dibatalkan: 2, pesanan_penyebut_batal: 2 });

    await commitUploadBatch(sql, ownerActor(), cpId, buat('Selesai'), []);
    const rows = await loadFactShopDaily(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pesanan_dibatalkan: 1, pesanan_penyebut_batal: 2 });
  });
});

describeDb('commitUploadBatch (PDT-TIKET-TT-ORDERS-FAKTA-DIBAYAR) — tt_orders → pdt_fact_sku_period', () => {
  async function fixture(akunKontenToko: readonly string[] | null = ['KR-1']): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, akunKontenToko);
  }

  it('menjumlah gmv lintas baris ber-SKU sama; produk_terjual = Σ Quantity dan pesanan_sku = cacah baris (B33-TIKTOK-UNIT), sku_id NULL, basis="dibayar"', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttOrdersFaktaBerkas('orders.xlsx', [
        ['SKU-1', '2', '95.000', 'Completed', ''],
        ['SKU-1', '1', '48.000', 'Completed', ''],
        ['SKU-2', '3', '40.000', 'Completed', ''],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      sku_id: null, client_platform_id: cpId, platform_product_id: 'SKU-1', basis: 'dibayar',
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI,
      // Dua baris pesanan, tiga unit — sebelum B33-TIKTOK-UNIT keduanya `3`.
      pesanan_sku: 2, produk_terjual: 3,
    });
    expect(Number(rows[0].gmv)).toBe(143000);
    expect(Number(rows[0].gmv_dari_kreator)).toBe(0);
    expect(rows[1].platform_product_id).toBe('SKU-2');
    expect(Number(rows[1].gmv)).toBe(40000);
    expect(rows[1]).toMatchObject({ pesanan_sku: 1, produk_terjual: 3 });
  });

  it('Order Status selain SELESAI dilewati SELURUHNYA — tidak menyumbang 0 ke agregat', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttOrdersFaktaBerkas('orders.xlsx', [
        ['SKU-1', '1', '10.000', 'Completed', ''],
        ['SKU-1', '5', '50.000', 'Cancelled', ''],
        ['SKU-1', '9', '90.000', 'Unpaid', ''],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].gmv)).toBe(10000);
    expect(rows[0]).toMatchObject({ pesanan_sku: 1, produk_terjual: 1 });
  });

  it('gmv_dari_kreator = Σ gmv HANYA baris ber-Creator Handle terisi', async () => {
    const cpId = await fixture();
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttOrdersFaktaBerkas('orders.xlsx', [
        ['SKU-1', '1', '30.000', 'Completed', 'KR-AFF'],
        ['SKU-1', '1', '20.000', 'Completed', ''],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(Number(rows[0].gmv)).toBe(50000);
    expect(Number(rows[0].gmv_dari_kreator)).toBe(30000);
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit) — SKU yang hilang dari batch baru IKUT terhapus', async () => {
    const cpId = await fixture();
    const pertama = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttOrdersFaktaBerkas('orders.xlsx', [
        ['SKU-1', '1', '10.000', 'Completed', ''],
        ['SKU-2', '1', '5.000', 'Completed', ''],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactSkuPeriod(cpId)).toHaveLength(2);

    const kedua = [
      ttVideoBerkasDenganPeriode('video-2.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttOrdersFaktaBerkas('orders-revisi.xlsx', [['SKU-1', '1', '15.000', 'Completed', '']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — SKU-2 hilang dari batch baru, ikut terhapus
    expect(rows[0].platform_product_id).toBe('SKU-1');
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].gmv)).toBe(15000);
  });

  it("ID Kreator tidak terdaftar ⇒ TIDAK ditolak (2026-12-11), fakta tt_orders tetap ditulis", async () => {
    const cpId = await fixture(['KR-LAIN']);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttOrdersFaktaBerkas('orders.xlsx', [['SKU-1', '1', '10.000', 'Completed', '']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).not.toBe('ditolak');
    expect((await loadFactSkuPeriod(cpId)).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KEEMPAT) — tt_transaction_creator
// → pdt_fact_creator_period (lihat fakta.ts @cdps/core untuk kenapa modul ini —
// grain barisnya SUDAH per-kreator, nol ambiguitas kelas shopee_ads_cpc).
// ---------------------------------------------------------------------------
interface FactCreatorPeriodRow {
  creator_handle: string;
  periode: string | Date;
  batch_id: number;
  parser_versi: number;
  gmv: string | null;
  gmv_live: string | null;
  gmv_video: string | null;
  pesanan_teratribusi: number | null;
  aov: string | null;
  ctor: string | null;
  jumlah_live: number | null;
  jumlah_video: number | null;
  sampel_terkirim: number | null;
}

async function loadFactCreatorPeriod(clientPlatformId: number): Promise<FactCreatorPeriodRow[]> {
  return sql<FactCreatorPeriodRow[]>`select * from pdt_fact_creator_period where client_platform_id = ${clientPlatformId} order by creator_handle`;
}

const HEADER_TT_TRANSACTION_CREATOR = ['Creator name', 'GMV dari kreator', 'AOV', 'CTOR', 'Pesanan teratribusi', 'Tayangan video', 'Video', 'Siaran LIVE', 'Perkiraan komisi'];

/** `tt_transaction_creator` — tidak membawa 'ID Kreator'/periode sendiri (Rule 5 ayat 2: mewarisi dari berkas lain di batch yang sama, sama pola `ttOrdersBerkas`). */
function ttTransactionCreatorBerkas(nama: string, baris: readonly [string, string, string, string, string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_TT_TRANSACTION_CREATOR,
    ...baris.map(([namaKreator, gmv, aov, ctor, pesanan, video, live]) => [namaKreator, gmv, aov, ctor, pesanan, '0', video, live, '0']),
  ];
  return {
    nama, sha256: 'sha-ttcreator', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_transaction_creator', ambiguous: false, matches: ['tt_transaction_creator'],
  };
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KEEMPAT) — tt_transaction_creator → pdt_fact_creator_period', () => {
  async function fixture(akunKontenToko: readonly string[] | null): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'TikTok Shop', null, akunKontenToko);
  }

  it('satu baris per Creator name, periode = AWAL BULAN (Q-3), gmv_live/gmv_video/sampel_terkirim NULL (modul ini tidak membawanya)', async () => {
    const cpId = await fixture(['KR-1']);
    const berkas = [
      ttVideoBerkasLengkap('video.xlsx', '05/07/2026 - 31/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]), // identitas+periode
      ttTransactionCreatorBerkas('creator.xlsx', [
        ['Kreator A', '2000000', '150000', '5%', '10', '3', '2'],
        ['Kreator B', '500000', '50000', '2%', '5', '1', '1'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactCreatorPeriod(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      creator_handle: 'Kreator A', batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI,
      pesanan_teratribusi: 10, jumlah_live: 2, jumlah_video: 3,
      gmv_live: null, gmv_video: null, sampel_terkirim: null,
    });
    expect(ymd(rows[0].periode)).toBe('2026-07-01'); // hari pertama BULAN, bukan 05/07 apa adanya
    expect(Number(rows[0].gmv)).toBe(2000000);
    expect(Number(rows[0].aov)).toBe(150000);
    expect(Number(rows[0].ctor)).toBeCloseTo(0.05, 5);
    expect(rows[1].creator_handle).toBe('Kreator B');
  });

  it('commit ULANG (Creator name sama) ⇒ ON CONFLICT DO UPDATE — baris diperbarui di tempat, bukan digandakan', async () => {
    const cpId = await fixture(['KR-1']);
    const pertama = [
      ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]),
      ttTransactionCreatorBerkas('creator.xlsx', [['Kreator A', '1000000', '0', '0', '5', '0', '1']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactCreatorPeriod(cpId)).toHaveLength(1);

    const kedua = [
      ttVideoBerkasLengkap('video-2.xlsx', '01/07/2026 - 31/07/2026', [['KR-1', 'V2', '100', '10', '1', '5', '200000']]),
      ttTransactionCreatorBerkas('creator-revisi.xlsx', [['Kreator A', '1500000', '0', '0', '8', '0', '2']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactCreatorPeriod(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — ON CONFLICT DO UPDATE
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].gmv)).toBe(1500000);
    expect(rows[0].pesanan_teratribusi).toBe(8);
  });

  it("ID Kreator tidak terdaftar di akun_konten_toko ⇒ TIDAK ditolak (2026-12-11), fakta tetap ditulis", async () => {
    const cpId = await fixture(['KR-LAIN']);
    const berkas = [
      ttVideoBerkasLengkap('video.xlsx', '01/07/2026 - 31/07/2026', [['KR-1', 'V1', '100', '10', '1', '5', '200000']]),
      ttTransactionCreatorBerkas('creator.xlsx', [['Kreator A', '1000000', '0', '0', '5', '0', '1']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).not.toBe('ditolak');
    expect((await loadFactCreatorPeriod(cpId)).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KELIMA) — shopee_ams_afiliasi
// → pdt_fact_creator_period (sisi Shopee, lihat fakta.ts @cdps/core untuk kenapa
// shopee_ams_produk saudaranya TIDAK dipetakan KE SINI — grain per PRODUK, bukan
// per-kreator — sampai `pdt_fact_sku_period` di bawah, modul KEDELAPAN sesi 23).
// ---------------------------------------------------------------------------
const HEADER_SHOPEE_AMS_AFILIASI = ['ID Affiliates', 'Username Affiliate', 'Omzet Penjualan(Rp)', 'Produk Terjual', 'Pesanan', 'Estimasi Komisi(Rp)', 'ROI'];

/** `shopee_ams_afiliasi` — tidak membawa preamble/periode sendiri (sama pola `shopeeParentSkuBerkasMulti`, dipasangkan dengan `shopeeAdsCpcBerkas` di tes di bawah). */
function shopeeAmsAfiliasiBerkas(nama: string, baris: readonly [string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_SHOPEE_AMS_AFILIASI,
    ...baris.map(([username, omzet, pesanan]) => ['AFF-X', username, omzet, '0', pesanan, '0', '0']),
  ];
  return {
    nama, sha256: 'sha-amsafiliasi', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_ams_afiliasi', ambiguous: false, matches: ['shopee_ams_afiliasi'],
  };
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KELIMA) — shopee_ams_afiliasi → pdt_fact_creator_period', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per Username, gmv/pesanan_teratribusi terisi, sisanya NULL (modul ini tidak membawanya)', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), // identitas+periode
      shopeeAmsAfiliasiBerkas('ams-afiliasi.xlsx', [
        ['kreator_a', '2000000', '10'],
        ['kreator_b', '500000', '5'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactCreatorPeriod(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      creator_handle: 'kreator_a', batch_id: persiapan.batchId,
      pesanan_teratribusi: 10, gmv_live: null, gmv_video: null, aov: null, ctor: null, jumlah_live: null, jumlah_video: null, sampel_terkirim: null,
    });
    expect(Number(rows[0].gmv)).toBe(2000000);
    expect(rows[1].creator_handle).toBe('kreator_b');
  });

  it('commit ULANG (Username sama) ⇒ ON CONFLICT DO UPDATE — baris diperbarui di tempat, bukan digandakan', async () => {
    const cpId = await fixture();
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeAmsAfiliasiBerkas('ams-afiliasi.xlsx', [['kreator_a', '1000000', '5']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactCreatorPeriod(cpId)).toHaveLength(1);

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeAmsAfiliasiBerkas('ams-afiliasi-revisi.xlsx', [['kreator_a', '1500000', '8']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactCreatorPeriod(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — ON CONFLICT DO UPDATE
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].gmv)).toBe(1500000);
    expect(rows[0].pesanan_teratribusi).toBe(8);
  });

  it("identitas 'tolak' (ID Toko berkas ≠ shop_id tersimpan) ⇒ NOL baris fakta ditulis", async () => {
    const cpId = await fixture('SHOP-LAIN');
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeAmsAfiliasiBerkas('ams-afiliasi.xlsx', [['kreator_a', '1000000', '5']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('ditolak');
    expect(await loadFactCreatorPeriod(cpId)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KEDELAPAN, sesi 23) —
// shopee_ams_produk → pdt_fact_sku_period. `G1-09-2BII-ADS-CPC-SKU` DITUTUP
// sesi ini membuka blocker `sku_id NOT NULL` yang menahan modul ini sejak
// lahir (HANDOFF_PDT_SESI21.md §1: "BLOCKED TOTAL") — lihat fakta.ts
// @cdps/core `ekstrakBarisShopeeAmsProduk` untuk kenapa `basis = 'dibayar'`
// literal (keputusan pemilik, bukan diturunkan dari kolom apa pun).
// ---------------------------------------------------------------------------
interface FactSkuPeriodRow {
  sku_id: number | null;
  client_platform_id: number;
  platform_product_id: string | null;
  /** Tampilan UI saja (Rule 20) — diisi `tt_product_analytics` dan, sejak B33-PARENT-SKU, `shopee_parent_sku`. */
  nama_produk: string | null;
  periode: string | Date;
  basis: string;
  batch_id: number;
  parser_versi: number;
  gmv: string | null;
  gmv_dari_kreator: string | null;
  gmv_video_penjual: string | null;
  gmv_live_penjual: string | null;
  produk_terjual: number | null;
  pesanan: number | null;
  pesanan_sku: number | null;
  impresi: number | null;
  klik: number | null;
  ctr: string | null;
  ctor: string | null;
}

async function loadFactSkuPeriod(clientPlatformId: number): Promise<FactSkuPeriodRow[]> {
  return sql<
    FactSkuPeriodRow[]
  >`select * from pdt_fact_sku_period where client_platform_id = ${clientPlatformId} order by platform_product_id`;
}

const HEADER_SHOPEE_AMS_PRODUK = ['Kode Item', 'Nama Item', 'Omzet Penjualan(Rp)', 'Produk Terjual', 'Pesanan', 'Estimasi Komisi(Rp)', 'ROI'];

/** `shopee_ams_produk` — tidak membawa preamble/periode sendiri (sama pola `shopeeAmsAfiliasiBerkas`, dipasangkan dengan `shopeeAdsCpcBerkas` di tes di bawah). */
function shopeeAmsProdukBerkas(nama: string, baris: readonly [string, string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_SHOPEE_AMS_PRODUK,
    ...baris.map(([kodeItem, namaItem, omzet, pesanan]) => [kodeItem, namaItem, omzet, '0', pesanan, '0', '0']),
  ];
  return {
    nama, sha256: 'sha-amsproduk', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_ams_produk', ambiguous: false, matches: ['shopee_ams_produk'],
  };
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KEDELAPAN) — shopee_ams_produk → pdt_fact_sku_period', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per Kode Item, sku_id NULL, platform_product_id terisi, basis="dibayar"', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), // identitas+periode
      shopeeAmsProdukBerkas('ams-produk.csv', [
        ['22571212550', 'Cover Body Vario 125', '54587884', '95'],
        ['PRD-2', 'Produk B', '1000000', '10'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      sku_id: null, client_platform_id: cpId, platform_product_id: '22571212550', basis: 'dibayar',
      batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI, produk_terjual: 0, pesanan: 95,
    });
    expect(Number(rows[0].gmv)).toBe(54587884);
    expect(rows[1].platform_product_id).toBe('PRD-2');
  });

  it('commit ULANG periode yang sama ⇒ baris LAMA diganti (replace-on-recommit) — produk yang hilang dari batch baru IKUT terhapus', async () => {
    const cpId = await fixture();
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeAmsProdukBerkas('ams-produk.csv', [
        ['PRD-1', 'Produk A', '1000000', '5'],
        ['PRD-2', 'Produk B', '500000', '3'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactSkuPeriod(cpId)).toHaveLength(2);

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeAmsProdukBerkas('ams-produk-revisi.csv', [['PRD-1', 'Produk A', '1500000', '8']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — PRD-2 hilang dari batch baru, ikut terhapus
    expect(rows[0].platform_product_id).toBe('PRD-1');
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(Number(rows[0].gmv)).toBe(1500000);
  });

  it("identitas 'tolak' (ID Toko berkas ≠ shop_id tersimpan) ⇒ NOL baris fakta ditulis (shopee_ams_produk)", async () => {
    const cpId = await fixture('SHOP-LAIN');
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeAmsProdukBerkas('ams-produk.csv', [['PRD-1', 'Produk A', '1000000', '5']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('ditolak');
    expect(await loadFactSkuPeriod(cpId)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (B33-PARENT-SKU, 2026-09-20) — shopee_parent_sku →
// pdt_fact_sku_period. Berkas yang SAMA yang sudah lama mengisi
// `pdt_sku_master` (modul KETIGA di atas) ternyata juga membawa performa per
// produk. Laporan pemilik: "B-3.3 unit terjual masih kosong, data ini ada di
// data parent sku detail."
// ---------------------------------------------------------------------------
/**
 * Header modul `shopee_parent_sku` LENGKAP: sembilan kolom WAJIB (tanpa
 * salah satunya berkas jadi `gagal` dan nol fakta lahir — itulah yang
 * membedakan helper ini dari `HEADER_PARENT_SKU` yang dipakai tes
 * `pdt_sku_master`) plus lima kolom B33-PARENT-SKU yang opsional.
 */
const HEADER_PARENT_SKU_FAKTA = [
  'Kode Produk', 'Kode Variasi', 'SKU Induk',
  'Total Penjualan (Pesanan Dibuat) (IDR)', 'Penjualan (Pesanan Siap Dikirim) (IDR)',
  'Jumlah Produk Dilihat', 'Produk Diklik',
  'Tingkat Konversi (Pesanan yang Dibuat)', 'Tingkat Pesanan Berulang (Pesanan Dibuat)',
  'Pengunjung Produk (Kunjungan)',
  // Lima kolom B33-PARENT-SKU.
  'Produk', 'Pesanan Dibuat', 'Pesanan Siap Dikirim',
  'Produk (Pesanan Dibuat)', 'Produk (Pesanan Siap Dikirim)',
];

/**
 * Satu baris = satu produk, dipetakan lewat NAMA kolom (bukan posisi) supaya
 * menambah kolom ke header tidak diam-diam menggeser angka tes.
 * `Kode Variasi` default `'-'` = baris PARENT, bentuk yang sama dengan
 * `parentskudetail.xlsx` asli.
 */
function parentSkuFaktaBerkas(
  nama: string,
  baris: readonly Readonly<Record<string, string>>[],
  header: readonly string[] = HEADER_PARENT_SKU_FAKTA,
): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    [...header],
    ...baris.map((b) => header.map((h) => b[h] ?? (h === 'Kode Variasi' ? '-' : '0'))),
  ];
  return {
    nama, sha256: `sha-parentsku-fakta-${nama}`, bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_parent_sku', ambiguous: false, matches: ['shopee_parent_sku'],
  };
}

const PRODUK_VARIO = {
  'Kode Produk': '22571212550',
  'Produk': 'Cover Body Vario',
  'Total Penjualan (Pesanan Dibuat) (IDR)': '189.344.344',
  'Penjualan (Pesanan Siap Dikirim) (IDR)': '175.749.606',
  'Jumlah Produk Dilihat': '1383429',
  'Produk Diklik': '76100',
  'Pesanan Dibuat': '1908',
  'Pesanan Siap Dikirim': '1798',
  'Produk (Pesanan Dibuat)': '2785',
  'Produk (Pesanan Siap Dikirim)': '2586',
};

describeDb('commitUploadBatch (B33-PARENT-SKU) — shopee_parent_sku → pdt_fact_sku_period', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu produk ⇒ DUA baris fakta (dibuat + siap_dikirim), nama & unit terjual ikut', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), // identitas+periode
      parentSkuFaktaBerkas('parentskudetail.xlsx', [PRODUK_VARIO]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(2);

    const dibuat = rows.find((r) => r.basis === 'dibuat')!;
    const siap = rows.find((r) => r.basis === 'siap_dikirim')!;

    // Nama produk mendarat — inilah yang membuat B-3.3 berhenti menampilkan ID.
    expect(dibuat.nama_produk).toBe('Cover Body Vario');
    expect(siap.nama_produk).toBe('Cover Body Vario');
    expect(dibuat).toMatchObject({
      sku_id: null, platform_product_id: '22571212550', batch_id: persiapan.batchId,
      produk_terjual: 2785, pesanan: 1908, impresi: 1383429, klik: 76100,
    });
    expect(siap).toMatchObject({ produk_terjual: 2586, pesanan: 1798 });
    // Titik = RIBUAN (Seller Center), bukan desimal.
    expect(Number(dibuat.gmv)).toBe(189344344);
    expect(Number(siap.gmv)).toBe(175749606);
  });

  it('parser versi 11: empat kolom funnel per produk tersimpan di KEDUA basis; ekspor lama tanpa kolom itu ⇒ NULL', async () => {
    const cpId = await fixture();
    const header = [...HEADER_PARENT_SKU_FAKTA, 'Produk Unik Dilihat', 'Produk Unik Diklik',
      'Pengunjung Produk (Menambahkan Produk ke Keranjang)', 'Dimasukkan ke Keranjang (Produk)'];
    // Angka baris parent ASLI Fim Motor Agu 2026: ORANG (4.910) ≠ UNIT (11.108), unik (197.314) ≠ tayangan.
    const produk = {
      ...PRODUK_VARIO, 'Jumlah Produk Dilihat': '768556', 'Produk Diklik': '46307',
      'Produk Unik Dilihat': '197314', 'Produk Unik Diklik': '23815',
      'Pengunjung Produk (Menambahkan Produk ke Keranjang)': '4910', 'Dimasukkan ke Keranjang (Produk)': '11108',
    };
    await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      parentSkuFaktaBerkas('parentskudetail.xlsx', [produk], header),
    ], []);
    const rows = await sql<{ basis: string; impresi: number; impresi_unik: number | null; klik_unik: number | null; pengunjung_atc: number | null; atc: number | null }[]>`
      select basis, impresi, impresi_unik, klik_unik, pengunjung_atc, atc from pdt_fact_sku_period where client_platform_id = ${cpId} order by basis`;
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toMatchObject({ impresi: 768556, impresi_unik: 197314, klik_unik: 23815, pengunjung_atc: 4910, atc: 11108 });

    // Ekspor lama (header tanpa empat kolom itu): baris tetap lahir, kolom barunya NULL — bukan 0.
    const cpLama = await fixture('938284781');
    await commitUploadBatch(sql, ownerActor(), cpLama, [
      shopeeAdsCpcBerkas('ads.xlsx', '938284781', '01/07/2026 - 31/07/2026'),
      parentSkuFaktaBerkas('parentskudetail.xlsx', [PRODUK_VARIO]),
    ], []);
    const lama = await sql<{ impresi_unik: number | null; klik_unik: number | null; pengunjung_atc: number | null; atc: number | null }[]>`
      select impresi_unik, klik_unik, pengunjung_atc, atc from pdt_fact_sku_period where client_platform_id = ${cpLama}`;
    expect(lama).toHaveLength(2);
    for (const r of lama) expect(r).toEqual({ impresi_unik: null, klik_unik: null, pengunjung_atc: null, atc: null });
  });

  it('baris VARIAN tidak melahirkan baris fakta kedua — kunci unik per produk selamat', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      parentSkuFaktaBerkas('parentskudetail.xlsx', [
        PRODUK_VARIO,
        // Varian milik produk yang SAMA — `Kode Variasi` terisi.
        {
          ...PRODUK_VARIO,
          'Kode Variasi': '195500017909',
          'Total Penjualan (Pesanan Dibuat) (IDR)': '1.355.292',
          'Produk (Pesanan Dibuat)': '50',
        },
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    // DUA (satu per basis), bukan empat — dan angkanya angka PARENT.
    expect(rows).toHaveLength(2);
    expect(Number(rows.find((r) => r.basis === 'dibuat')!.gmv)).toBe(189344344);
  });

  it('nol tabrakan dengan shopee_ams_produk — basis `dibayar` hidup berdampingan', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      parentSkuFaktaBerkas('parentskudetail.xlsx', [
        { 'Kode Produk': 'PRD-1', 'Produk': 'Produk A', 'Total Penjualan (Pesanan Dibuat) (IDR)': '1.000.000' },
      ]),
      shopeeAmsProdukBerkas('ams-produk.csv', [['PRD-1', 'Produk A', '250000', '2']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows.map((r) => r.basis).sort()).toEqual(['dibayar', 'dibuat', 'siap_dikirim']);
  });

  it('commit ULANG ⇒ baris lama diganti, produk yang hilang ikut terhapus', async () => {
    const cpId = await fixture();
    await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      parentSkuFaktaBerkas('p1.xlsx', [
        { 'Kode Produk': 'PRD-1', 'Produk': 'Produk A', 'Total Penjualan (Pesanan Dibuat) (IDR)': '1.000.000' },
        { 'Kode Produk': 'PRD-2', 'Produk': 'Produk B', 'Total Penjualan (Pesanan Dibuat) (IDR)': '500.000' },
      ]),
    ], []);
    expect(await loadFactSkuPeriod(cpId)).toHaveLength(4);

    await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      parentSkuFaktaBerkas('p2.xlsx', [
        { 'Kode Produk': 'PRD-1', 'Produk': 'Produk A', 'Total Penjualan (Pesanan Dibuat) (IDR)': '1.500.000' },
      ]),
    ], []);
    const rows = await loadFactSkuPeriod(cpId);
    expect(rows).toHaveLength(2); // PRD-2 hilang dari batch baru ⇒ ikut terhapus
    expect(rows.every((r) => r.platform_product_id === 'PRD-1')).toBe(true);
  });

  it("identitas 'tolak' ⇒ NOL baris fakta ditulis", async () => {
    const cpId = await fixture('SHOP-LAIN');
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      parentSkuFaktaBerkas('parentskudetail.xlsx', [
        { 'Kode Produk': 'PRD-1', 'Produk': 'Produk A', 'Total Penjualan (Pesanan Dibuat) (IDR)': '1.000.000' },
      ]),
    ], []);
    expect(persiapan.status).toBe('ditolak');
    expect(await loadFactSkuPeriod(cpId)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KESEMBILAN, sesi 24) —
// shopee_live → pdt_fact_content. `G1-09-2BII-SHOPEELIVE` DITUTUP sesi ini —
// lihat fakta.ts @cdps/core `ekstrakBarisShopeeLive` untuk kenapa identitas
// dari `Waktu Mulai` (digit mentah), bukan `Informasi Streaming`.
// ---------------------------------------------------------------------------
const HEADER_SHOPEE_LIVE = ['Informasi Streaming', 'Waktu Mulai', 'Pengunjung', 'Penjualan (Pesanan Siap Dikirim)(Rp)'];

/** `shopee_live` — tidak membawa preamble/periode sendiri (sama pola `shopeeAmsAfiliasiBerkas`, dipasangkan dengan `shopeeAdsCpcBerkas` di tes di bawah). */
function shopeeLiveBerkas(nama: string, baris: readonly [string, string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [HEADER_SHOPEE_LIVE, ...baris];
  return {
    nama, sha256: 'sha-live', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_live', ambiguous: false, matches: ['shopee_live'],
  };
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KESEMBILAN) — shopee_live → pdt_fact_content', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', shopId);
  }

  it('satu baris per sesi live, platform_content_id dari digit Waktu Mulai, jenis=live, is_akun_toko TRUE, sku_id/creator NULL', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), // identitas+periode
      shopeeLiveBerkas('live.xlsx', [
        ['jual berbagai body motor', '03-07-2026 15:21', '1.234', '5.000.000'],
        ['sesi sore', '03-07-2026 20:00', '500', '2.000.000'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      platform_content_id: '202607031521', jenis: 'live', batch_id: persiapan.batchId, parser_versi: pdtCore.PDT_PARSER_VERSI,
      creator_platform_id: null, creator_handle: null, is_akun_toko: true, sku_id: null, vv: 1234,
    });
    expect(rows[0].waktu_posting).not.toBeNull();
    expect(Number(rows[0].gmv)).toBe(5000000);
    expect(rows[1].platform_content_id).toBe('202607032000');
  });

  it('judul BERULANG (Informasi Streaming sama, Waktu Mulai beda) tetap dua baris terpisah', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeLiveBerkas('live.xlsx', [
        ['jual berbagai body motor', '03-07-2026 15:21', '100', '0'],
        ['jual berbagai body motor', '04-07-2026 11:11', '200', '0'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactContent(cpId);
    expect(rows.map((r) => r.platform_content_id)).toEqual(['202607031521', '202607041111']);
  });

  it('commit ULANG (Waktu Mulai sama) ⇒ ON CONFLICT DO UPDATE — baris diperbarui di tempat, bukan digandakan', async () => {
    const cpId = await fixture();
    const pertama = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeLiveBerkas('live.xlsx', [['Judul Lama', '03-07-2026 15:21', '100', '1.000.000']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect(await loadFactContent(cpId)).toHaveLength(1);

    const kedua = [
      shopeeAdsCpcBerkas('ads-2.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeLiveBerkas('live-revisi.xlsx', [['Judul Baru', '03-07-2026 15:21', '150', '1.500.000']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — ON CONFLICT DO UPDATE
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(rows[0].vv).toBe(150);
    expect(Number(rows[0].gmv)).toBe(1500000);
  });

  it('baris "Waktu Mulai" tidak valid dilewati — nol baris fakta untuk baris itu', async () => {
    const cpId = await fixture();
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeLiveBerkas('live.xlsx', [['Judul', 'bukan tanggal', '0', '0']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(await loadFactContent(cpId)).toHaveLength(0);
  });

  it("identitas 'tolak' (ID Toko berkas ≠ shop_id tersimpan) ⇒ NOL baris fakta ditulis (shopee_live)", async () => {
    const cpId = await fixture('SHOP-LAIN');
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeLiveBerkas('live.xlsx', [['Judul', '03-07-2026 15:21', '100', '0']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).toBe('ditolak');
    expect(await loadFactContent(cpId)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KESEPULUH) — tt_live →
// pdt_fact_content. `G1-09-2BII-TTLIVE` DITUTUP via sample asli "Tiktok -
// Avitaskin.zip" — lihat fakta.ts @cdps/core `ekstrakBarisTtLive` untuk bukti
// keunikan idKreator+Waktu Live (149 baris nyata, nol duplikat).
// ---------------------------------------------------------------------------
const HEADER_TT_LIVE = ['ID Kreator', 'Kreator', 'Waktu Live', 'Durasi', 'GMV dari LIVE (Rp)', 'Produk Terjual', 'Penonton', 'CTOR'];

/** `tt_live` — tidak membawa preamble/periode sendiri, dipasangkan dengan `ttVideoBerkasDenganPeriode` di tes di bawah (sama pola `shopeeLiveBerkas`+`shopeeAdsCpcBerkas`). */
function ttLiveBerkas(nama: string, baris: readonly [string, string, string, string, string, string, string, string][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [HEADER_TT_LIVE, ...baris];
  return {
    nama, sha256: 'sha-tt-live', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_live', ambiguous: false, matches: ['tt_live'],
  };
}

describeDb('commitUploadBatch (G1-09 sub-langkah 2b-ii, modul KESEPULUH) — tt_live → pdt_fact_content', () => {
  it('satu baris per sesi live, platform_content_id dari idKreator+digit Waktu Live, jenis=live, creator/is_akun_toko terisi', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, ['6916141288326202370']);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', '6916141288326202370', '01/07/2026 - 31/07/2026'), // identitas+periode
      ttLiveBerkas('live.xlsx', [
        ['6916141288326202370', 'bidanku.afita', '2026/07/31/ 19:06', '2h 53min', '556308', '2', '7048', '1.14%'],
        ['KR-LAIN', 'Afiliasi', '2026/07/31/ 17:29', '1h 35min', '0', '0', '2452', '0.00%'],
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(3); // 1 tt_video + 2 tt_live
    const live = rows.filter((r) => r.jenis === 'live');
    expect(live).toHaveLength(2);
    expect(live[0]).toMatchObject({
      platform_content_id: '6916141288326202370-202607311906', jenis: 'live', batch_id: persiapan.batchId,
      creator_platform_id: '6916141288326202370', creator_handle: 'bidanku.afita', is_akun_toko: true, sku_id: null,
      vv: 7048, durasi_detik: 2 * 3600 + 53 * 60,
    });
    // Parser versi 11: `Waktu Live` dianggap WIB (disetujui pemilik 2026-12-19) — 19.06 WIB = 12.06 UTC.
    expect(new Date(live[0].waktu_posting as Date).toISOString()).toBe('2026-07-31T12:06:00.000Z');
    // Ekspor tanpa `Klik Produk`/`Pesanan Dibayar` ⇒ NULL (tidak diketahui), bukan 0.
    expect(live[0]).toMatchObject({ klik_produk: null, pesanan: null, judul: null });
    // Judul video (`Informasi Video`) ikut tersimpan dari `tt_video` di batch yang sama.
    expect(rows.find((r) => r.jenis === 'video')).toMatchObject({ platform_content_id: 'V1', judul: 'info' });
    expect(Number(live[0].gmv)).toBe(556308);
    expect(live[1]).toMatchObject({ platform_content_id: 'KR-LAIN-202607311729', creator_platform_id: 'KR-LAIN', is_akun_toko: false });
  });

  it('parser versi 11: Klik Produk + Pesanan Dibayar (penyusun CTOR) tersimpan; unggah ulang memperbarui, bukan menggandakan', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, ['6916141288326202370']);
    // Urutan kolom ekspor asli Avitaskin Agu 2026; baris pertama baris asli (CTOR 3,85% = 4 ÷ 104).
    const header = ['ID Kreator', 'Kreator', 'Waktu Live', 'Durasi', 'GMV dari LIVE (Rp)', 'Produk Terjual', 'Pesanan Dibayar', 'CTOR', 'Penonton', 'Klik Produk'];
    const liveBerkas = (pesanan: string): PdtPreviewBerkasInput => ({
      nama: 'live.xlsx', sha256: `sha-tt-live-v11-${pesanan}`, bytes: 100, ditolakPagar: null, decodeGagal: null,
      aoa: [header, ['6916141288326202370', 'bidanku.afita', '2026/07/31/ 08:00', '3h 29min', '957246', '2', pesanan, '3.85%', '5612', '104']],
      sheets: null, modulTerdeteksi: 'tt_live', ambiguous: false, matches: ['tt_live'],
    });
    const video = ttVideoBerkasDenganPeriode('video.xlsx', '6916141288326202370', '01/07/2026 - 31/07/2026');
    await commitUploadBatch(sql, ownerActor(), cpId, [video, liveBerkas('4')], []);
    let [live] = (await loadFactContent(cpId)).filter((r) => r.jenis === 'live');
    expect(live).toMatchObject({ klik_produk: 104, pesanan: 4, durasi_detik: 3 * 3600 + 29 * 60 });
    expect(new Date(live.waktu_posting as Date).toISOString()).toBe('2026-07-31T01:00:00.000Z');
    await commitUploadBatch(sql, ownerActor(), cpId, [video, liveBerkas('5')], []);
    const sesudah = (await loadFactContent(cpId)).filter((r) => r.jenis === 'live');
    expect(sesudah).toHaveLength(1);
    [live] = sesudah;
    expect(live).toMatchObject({ klik_produk: 104, pesanan: 5 });
  });

  it('dua kreator BERBEDA live di menit yang SAMA tetap dua baris terpisah (idKreator bagian identitas)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttLiveBerkas('live.xlsx', [
        ['KR-1', 'Toko', '2026/07/31/ 19:06', '0h 5min', '0', '0', '0', '0%'],
        ['KR-2', 'Afiliasi', '2026/07/31/ 19:06', '0h 5min', '0', '0', '0', '0%'],
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = (await loadFactContent(cpId)).filter((r) => r.jenis === 'live');
    expect(rows.map((r) => r.platform_content_id)).toEqual(['KR-1-202607311906', 'KR-2-202607311906']);
  });

  it('commit ULANG (idKreator+Waktu Live sama) ⇒ ON CONFLICT DO UPDATE — baris diperbarui di tempat, bukan digandakan', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const pertama = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttLiveBerkas('live.xlsx', [['KR-1', 'Toko', '2026/07/31/ 19:06', '0h 5min', '100', '0', '10', '0%']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, pertama, []);
    expect((await loadFactContent(cpId)).filter((r) => r.jenis === 'live')).toHaveLength(1);

    const kedua = [
      ttVideoBerkasDenganPeriode('video-2.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttLiveBerkas('live-revisi.xlsx', [['KR-1', 'Toko', '2026/07/31/ 19:06', '1h 0min', '1.500.000', '0', '99', '0%']]),
    ];
    const persiapanKedua = await commitUploadBatch(sql, ownerActor(), cpId, kedua, []);
    const rows = (await loadFactContent(cpId)).filter((r) => r.jenis === 'live');
    expect(rows).toHaveLength(1); // BUKAN 2 — ON CONFLICT DO UPDATE
    expect(rows[0].batch_id).toBe(persiapanKedua.batchId);
    expect(rows[0].vv).toBe(99);
    expect(rows[0].durasi_detik).toBe(3600);
    expect(Number(rows[0].gmv)).toBe(1500000);
  });

  it('sesi live yang SAMA muncul lagi di periode BERBEDA ⇒ DUA baris terpisah (bukan menimpa periode sebelumnya, migrasi sesi 34)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const juli = [
      ttVideoBerkasDenganPeriode('video-juli.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttLiveBerkas('live-juli.xlsx', [['KR-1', 'Toko', '2026/07/31/ 19:06', '0h 5min', '100', '0', '10', '0%']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, juli, []);

    const agustus = [
      ttVideoBerkasDenganPeriode('video-agustus.xlsx', 'KR-1', '01/08/2026 - 31/08/2026'),
      ttLiveBerkas('live-agustus.xlsx', [['KR-1', 'Toko', '2026/07/31/ 19:06', '0h 5min', '9999', '0', '10', '0%']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, agustus, []);

    const rows = (await loadFactContent(cpId)).filter((r) => r.jenis === 'live');
    expect(rows).toHaveLength(2); // BUKAN 1 — periode berbeda, baris Juli TIDAK tertimpa Agustus
    const juliRow = rows.find((r) => ymd(r.periode) === '2026-07-01');
    const agustusRow = rows.find((r) => ymd(r.periode) === '2026-08-01');
    expect(Number(juliRow?.gmv)).toBe(100); // laporan Juli yang dihitung ULANG tetap benar
    expect(Number(agustusRow?.gmv)).toBe(9999);
  });

  it('baris "ID Kreator"/"Waktu Live" tidak valid dilewati — nol baris fakta untuk baris itu', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttLiveBerkas('live.xlsx', [['', 'Toko', 'bukan tanggal', '0h 5min', '0', '0', '0', '0%']]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect((await loadFactContent(cpId)).filter((r) => r.jenis === 'live')).toHaveLength(0);
  });

  it("ID Kreator tt_video tidak terdaftar ⇒ TIDAK ditolak (2026-12-11), tt_live ditulis is_akun_toko=false", async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, ['KR-LAIN-YANG-TERDAFTAR']);
    const berkas = [
      ttVideoBerkasDenganPeriode('video.xlsx', 'KR-1', '01/07/2026 - 31/07/2026'),
      ttLiveBerkas('live.xlsx', [['KR-1', 'Toko', '2026/07/31/ 19:06', '0h 5min', '100', '0', '10', '0%']]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect(persiapan.status).not.toBe('ditolak');
    const rows = await loadFactContent(cpId);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.is_akun_toko === false)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// M9-OA-4 (docs/DECISIONS.md 2026-09-17) — `tt_affiliate_video` →
// pdt_fact_content: sumber `Attributed GMV` KOL, ekspor sisi MCN/partner.
// Dua hal yang TIDAK dimiliki modul TikTok lain mana pun dan karena itu diuji
// end-to-end di sini (bukan cuma di ekstraktor `@cdps/core`):
//  1. periode datang dari KOLOM DATA `Date`, bukan preamble — berkas ini bisa
//     berdiri SENDIRIAN dalam satu batch tanpa ditolak Rule 5;
//  2. gerbang `Shop ID` vs `client_platforms.shop_id` (keputusan pemilik (b):
//     ekspor diambil per toko).
// ---------------------------------------------------------------------------
// Header PENUH sample asli — `validasiKolomWajib` (Rule 9) menuntut SELURUH
// `kolomDipanen` hadir, jadi fixture tidak boleh memakai subset.
const HEADER_TT_AFFILIATE = [
  'Date', 'Comparison date', 'Campaign ID', 'Campaign name', 'Campaign duration', 'Creator name',
  'Creator follower count', 'Product ID', 'Product name', 'Shop code', 'Shop ID', 'Shop name',
  'Video ID', 'Video name', 'Post time', 'Affiliate video-attributed GMV',
  'Creator video-attributed orders', 'Affiliate video orders',
  'Estimated affiliate partner commission ', 'Actual affiliate partner commission',
  'Duration', 'Video views', 'Video likes', 'Video product RPM', 'Creator-attributed items sold',
];

/** Baris `Summary` TikTok — SELALU disertakan di tes supaya jalur pembuangannya ikut teruji, bukan cuma diasumsikan. */
const BARIS_SUMMARY_AFF = [
  'Summary', '--', '-', '-', '-', '-', '--', '-', '-', '-', '-', '-', '-', '-', '-',
  'Rp0', '0', '0', 'Rp0', 'Rp0', '2min', '99999', '19', 'Rp0', '0',
];

/** Satu baris data affiliate; `ubah` memakai INDEKS kolom `HEADER_TT_AFFILIATE`. */
function barisAffiliate(ubah: Record<number, string>, periode = '2026-07-01-2026-07-31'): string[] {
  const b = [
    periode, '--', '7514571237240309505', 'TAP Campaign Internal', '2025-06-11-2026-10-31', 'wiyati496',
    '29002', '1729692880686844585', 'Kebaya Encim', 'IDLC3FWLCA', '749-TOKO', 'Anjalie Factory',
    'VID-1', 'judul video', '2025-09-19 22:29:32', 'Rp0', '0', '0', 'Rp0', 'Rp0', '43s', '20', '0', 'Rp0', '0',
  ];
  for (const [i, v] of Object.entries(ubah)) b[Number(i)] = v;
  return b;
}

function ttAffiliateVideoBerkas(nama: string, baris: readonly (readonly string[])[]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [HEADER_TT_AFFILIATE, BARIS_SUMMARY_AFF, ...baris.map((b) => [...b])];
  return {
    nama, sha256: 'sha-tt-aff', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'tt_affiliate_video', ambiguous: false, matches: ['tt_affiliate_video'],
  };
}

describeDb('commitUploadBatch (M9-OA-4) — tt_affiliate_video → pdt_fact_content', () => {
  it('berdiri SENDIRIAN dalam batch: periode dibaca dari kolom Date, Summary dibuang, satu baris per Video ID', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', '749-TOKO', null);
    const berkas = [
      ttAffiliateVideoBerkas('affiliate.xlsx', [
        barisAffiliate({ 15: 'Rp1.250.000', 22: '3' }),
        barisAffiliate({ 5: 'lelinofita99', 12: 'VID-2', 20: '41s', 21: '9' }),
      ]),
    ];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    // Rule 5 TIDAK menolak batch ini walau nol berkas membawa preamble — periodenya
    // datang dari kolom `Date`, dan itu terbukti dari baris batch yang tersimpan.
    const batch = await sql<{ periode_mulai: Date; periode_selesai: Date }[]>`
      select periode_mulai, periode_selesai from pdt_upload_batch where id = ${persiapan.batchId}`;
    expect(ymd(batch[0].periode_mulai)).toBe('2026-07-01');
    expect(ymd(batch[0].periode_selesai)).toBe('2026-07-31');

    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(2); // baris `Summary` TIDAK ikut
    expect(rows[0]).toMatchObject({
      platform_content_id: 'VID-1', jenis: 'video', batch_id: persiapan.batchId,
      creator_platform_id: null, creator_handle: 'wiyati496', is_akun_toko: false, sku_id: null,
      vv: 20, likes: 3, durasi_detik: 43,
    });
    expect(rows[0].waktu_posting).toBeNull(); // zona waktu dashboard TikTok belum terverifikasi
    expect(Number(rows[0].gmv)).toBe(1250000);
    expect(rows[1]).toMatchObject({ platform_content_id: 'VID-2', creator_handle: 'lelinofita99', vv: 9 });
  });

  it('baris ganda untuk satu Video ID ⇒ SATU baris fakta, nilainya TIDAK dijumlah (G-TTAFF-BARIS-GANDA)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttAffiliateVideoBerkas('affiliate.xlsx', [
        barisAffiliate({ 21: '20' }),
        barisAffiliate({ 4: '2025-06-11-2026-12-31', 6: '28912', 21: '15' }),
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0].vv).toBe(20); // BUKAN 35
  });

  it('gerbang Shop ID: baris milik toko LAIN dilewati, baris toko ini tetap ditulis (bukan batch digagalkan)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', '749-TOKO', null);
    const berkas = [
      ttAffiliateVideoBerkas('affiliate.xlsx', [
        barisAffiliate({ 12: 'VID-KITA' }),
        barisAffiliate({ 10: '999-TOKO-LAIN', 12: 'VID-LAIN' }),
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    const rows = await loadFactContent(cpId);
    expect(rows.map((r) => r.platform_content_id)).toEqual(['VID-KITA']);
  });

  it('shop_id klien BELUM terikat (null) ⇒ gerbang tidak menyaring apa pun (pola sama usulkan_ikat)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const berkas = [
      ttAffiliateVideoBerkas('affiliate.xlsx', [
        barisAffiliate({}),
        barisAffiliate({ 10: '999-TOKO-LAIN', 12: 'VID-2' }),
      ]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, berkas, []);
    expect((await loadFactContent(cpId)).map((r) => r.platform_content_id)).toEqual(['VID-1', 'VID-2']);
  });

  it('commit ULANG periode sama ⇒ ON CONFLICT DO UPDATE (diperbarui di tempat); periode BERBEDA ⇒ baris baru', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const juli = barisAffiliate({ 15: 'Rp100', 20: '10s', 21: '1' });
    await commitUploadBatch(sql, ownerActor(), cpId, [ttAffiliateVideoBerkas('juli.xlsx', [juli])], []);

    const juliRevisi = barisAffiliate({ 15: 'Rp999', 20: '20s', 21: '7', 22: '2' });
    const persiapanRevisi = await commitUploadBatch(sql, ownerActor(), cpId, [ttAffiliateVideoBerkas('juli-revisi.xlsx', [juliRevisi])], []);
    let rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2
    expect(rows[0]).toMatchObject({ batch_id: persiapanRevisi.batchId, vv: 7, likes: 2, durasi_detik: 20 });
    expect(Number(rows[0].gmv)).toBe(999);

    const agustus = barisAffiliate({ 15: 'Rp100', 20: '10s', 21: '1' }, '2026-08-01-2026-08-31');
    await commitUploadBatch(sql, ownerActor(), cpId, [ttAffiliateVideoBerkas('agustus.xlsx', [agustus])], []);
    rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(2); // periode berbeda ⇒ baris terpisah, Juli tidak tertimpa
    expect(rows.map((r) => ymd(r.periode)).sort()).toEqual(['2026-07-01', '2026-08-01']);
  });
});

// ---------------------------------------------------------------------------
// G1-09-SHEET-BUKAN-PERTAMA — override AM ke modul ber-`namaSheet` HARUS
// membaca sheet YANG DIMINTA modul itu (`input.sheets`), bukan `input.aoa`
// yang sudah kadung dipilih deteksi OTOMATIS (biasanya sheet pertama/salah).
// Cermin persis bug asli: workbook multi-sheet, deteksi otomatis gagal total
// (aoa = sheet pertama, sheet ringkasan tidak relevan) — AM memilih manual
// `shopee_live` dari dropdown `moduleOptions`, dan hasilnya HARUS berasal
// dari isi sheet "Daftar Streaming" yang sesungguhnya, bukan sheet ringkasan.
// ---------------------------------------------------------------------------
function shopeeLiveBerkasOverrideMultiSheet(
  nama: string,
  baris: readonly [string, string, string, string][],
): PdtPreviewBerkasInput {
  const aoaSheetRingkasan: unknown[][] = [['Ringkasan agregat — bukan Daftar Streaming, struktur beda total']];
  const aoaDaftarStreaming: unknown[][] = [HEADER_SHOPEE_LIVE, ...baris];
  return {
    nama, sha256: 'sha-live-multisheet', bytes: 100, ditolakPagar: null, decodeGagal: null,
    // Deteksi OTOMATIS gagal total (aoa = sheet ringkasan, matches kosong) —
    // sengaja meniru bug asli: pipeline lama SELALU membaca sheet pertama.
    aoa: aoaSheetRingkasan, modulTerdeteksi: null, ambiguous: false, matches: [],
    sheets: new Map([
      ['Tinjauan', aoaSheetRingkasan],
      ['Daftar Streaming', aoaDaftarStreaming],
    ]),
  };
}

describeDb('commitUploadBatch — override AM ke modul ber-namaSheet MEMBACA sheet yang benar (G1-09-SHEET-BUKAN-PERTAMA)', () => {
  it('override ke shopee_live pada berkas yang deteksi otomatisnya gagal ⇒ fakta ditulis dari sheet "Daftar Streaming", BUKAN dari aoa sheet pertama', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', '938284780');
    const berkas = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      shopeeLiveBerkasOverrideMultiSheet('live.xlsx', [['Live Juli', '03-07-2026 15:21', '1.234', '5.000.000']]),
    ];
    const overrides: PdtCommitOverride[] = [{ nama: 'live.xlsx', modulKode: 'shopee_live' }];
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, berkas, overrides);

    const rows = await loadFactContent(cpId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ platform_content_id: '202607031521', jenis: 'live', batch_id: persiapan.batchId, vv: 1234 });
    expect(Number(rows[0].gmv)).toBe(5000000);
  });
});

// ---------------------------------------------------------------------------
// G1-10 — job purge harian (`planPdtPurgeTick`/`finalizePdtPurgeTick`, Flow E
// Rule 45-49). DB nyata (di-skip tanpa DATABASE_URL) — menulis
// `pdt_upload_batch` LANGSUNG (bukan lewat `commitUploadBatch`): tick hanya
// peduli kolom retensi/legal_hold/raw_*, bukan pipeline parse. Bergantung
// pada `fileParallelism: false` (vitest.config.ts) + `afterEach` global di
// atas: tabel `pdt_upload_batch` kosong di awal SETIAP `it()` di sini (baris
// test sebelumnya, dalam file ini maupun file lain, sudah dibersihkan),
// jadi `totalObjekAktif` yang dibaca pagar 5% deterministik — murni dari
// baris yang di-insert test itu sendiri.
// ---------------------------------------------------------------------------
describeDb('planPdtPurgeTick / finalizePdtPurgeTick (G1-10 — Flow E, Rule 45-49)', () => {
  const PURGE_DIRECTOR = 'ZPDT-PURGE-DIR';
  let periodeSeq = 0;

  beforeAll(async () => {
    if (!sql) return;
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${PURGE_DIRECTOR}, 'Direktur Uji Purge PDT', 'zpdt-purge-dir@mea.co.id', 'Account', 'Direktur', true, 'SYSTEM')
      on conflict (employee_id) do nothing`;
    await sql`
      insert into employee_layered_roles (employee_id, role, enabled, created_by)
      values (${PURGE_DIRECTOR}, 'director', true, 'SYSTEM')
      on conflict (employee_id, role) do update set enabled = true`;
  });

  afterAll(async () => {
    if (!sql) return;
    // `notifications` SENGAJA tidak dibersihkan — append-only (trigger menolak DELETE
    // juga, bukan cuma UPDATE, sama pola `audit_log` di afterEach global atas berkas ini).
    await sql`delete from employee_layered_roles where employee_id = ${PURGE_DIRECTOR}`;
    await sql`delete from employees where employee_id = ${PURGE_DIRECTOR}`;
  });

  /** Klien + toko baru — prefix `CLI-ZPDT-`/`ZZ-TEST`, dibersihkan `afterEach` global di atas. */
  async function purgeFixture(): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    return { clientId, cpId };
  }

  /**
   * Insert `pdt_upload_batch` LANGSUNG, periode di-increment per panggilan
   * (`periodeSeq`) supaya banyak baris untuk `cpId` yang SAMA tidak pernah
   * bentrok `uq_pdt_upload_batch_verified` — status di sini sengaja `'parsing'`
   * (eligibilitas purge Flow E langkah 1 tidak melihat status sama sekali).
   */
  async function insertBatch(
    cpId: number,
    clientId: string,
    opts: { retensiSampai: string; legalHold?: boolean; rawDihapusPada?: Date | null; rawBytes?: number },
  ): Promise<number> {
    const bulan = 1 + (periodeSeq++ % 12);
    const periodeMulai = `2020-${String(bulan).padStart(2, '0')}-01`;
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status,
         parser_versi, retensi_sampai, retensi_alasan, raw_path, raw_bytes, legal_hold,
         raw_dihapus_pada, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', ${periodeMulai}::date, (${periodeMulai}::date + interval '1 month' - interval '1 day')::date,
         'parsing', 1, ${opts.retensiSampai}::date, 'default', ${`ZPDT-PURGE/${cpId}/${periodeSeq}.zip`},
         ${opts.rawBytes ?? 1000}, ${opts.legalHold ?? false}, ${opts.rawDihapusPada ?? null}, ${OWNER_AM})
      returning id`;
    return rows[0].id;
  }

  it('memilih batch retensi_sampai lewat + legal_hold=false + belum dihapus — melewati sisanya', async () => {
    const { clientId, cpId } = await purgeFixture();
    // 19 objek "aman" (retensi belum lewat) supaya totalObjekAktif cukup besar (20) — pada
    // total kecil, ambang 5% pembulatan-ke-bawah bisa jadi 0 dan memicu pagar (Rule 48) untuk
    // SATU kandidat pun; bukan itu yang diuji baris ini (pagarnya sendiri diuji terpisah).
    for (let i = 0; i < 19; i++) {
      await insertBatch(cpId, clientId, { retensiSampai: '2999-01-01' });
    }
    const lewat = await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01' });
    await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01', legalHold: true }); // legal hold
    await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01', rawDihapusPada: new Date() }); // sudah dihapus

    const rencana = await planPdtPurgeTick(sql, '2026-06-01');
    expect(rencana.pagarTerlampaui).toBe(false);
    expect(rencana.kandidat.map((k) => k.batchId)).toEqual([lewat]);
  });

  it('pagar 5%/hari (Rule 48): kandidat > ambang ⇒ dikosongkan + notifikasi Director, nol batch tersentuh', async () => {
    const { clientId, cpId } = await purgeFixture();
    // 20 objek aktif total, ambang = floor(20*5/100) = 1 — DUA kandidat melebihi ambang.
    for (let i = 0; i < 18; i++) {
      await insertBatch(cpId, clientId, { retensiSampai: '2999-01-01' });
    }
    const kandidat1 = await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01' });
    const kandidat2 = await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01' });

    const rencana = await planPdtPurgeTick(sql, '2026-06-01');
    expect(rencana.totalObjekAktif).toBe(20);
    expect(rencana.ambangObjek).toBe(1);
    expect(rencana.pagarTerlampaui).toBe(true);
    expect(rencana.kandidat).toEqual([]);

    const notif = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications
       where event_type = 'pdt.purge.guard_exceeded' and entity_id = '2026-06-01'`;
    expect(notif.map((n) => n.recipient_employee_id)).toContain(PURGE_DIRECTOR);

    // Route memanggil finalize dengan hasil KOSONG karena kandidat kosong — nol batch tersentuh.
    const rekap = await finalizePdtPurgeTick(sql, '2026-06-01', []);
    expect(rekap).toMatchObject({ dihapus: 0, gagal: 0, bytesDihapus: 0 });
    const masihAda = await sql<{ id: number }[]>`
      select id from pdt_upload_batch where id in (${kandidat1}, ${kandidat2}) and raw_dihapus_pada is null`;
    expect(masihAda).toHaveLength(2);
  });

  it('TIDAK memicu pagar tepat DI ambang (kandidat == ambang, bukan >)', async () => {
    const { clientId, cpId } = await purgeFixture();
    // 20 objek, ambang 1: SATU kandidat pas di ambang ⇒ tidak memicu pagar (Rule 48 "lebih dari 5%").
    for (let i = 0; i < 19; i++) {
      await insertBatch(cpId, clientId, { retensiSampai: '2999-01-01' });
    }
    const satuSatunya = await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01' });

    const rencana = await planPdtPurgeTick(sql, '2026-06-01');
    expect(rencana.pagarTerlampaui).toBe(false);
    expect(rencana.kandidat.map((k) => k.batchId)).toEqual([satuSatunya]);
  });

  it('finalizePdtPurgeTick: hanya batch berhasil yang raw_dihapus_pada terisi — gagal tetap NULL untuk dicoba lagi (Rule 46)', async () => {
    const { clientId, cpId } = await purgeFixture();
    const berhasil = await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01', rawBytes: 1000 });
    const gagal = await insertBatch(cpId, clientId, { retensiSampai: '2020-01-01', rawBytes: 2000 });

    const rekap = await finalizePdtPurgeTick(sql, '2026-06-02', [
      { batchId: berhasil, bytes: 1000, berhasil: true },
      { batchId: gagal, bytes: 2000, berhasil: false },
    ]);
    expect(rekap).toMatchObject({ dihapus: 1, gagal: 1, bytesDihapus: 1000 });

    const rows = await sql<{ id: number; raw_dihapus_pada: Date | null }[]>`
      select id, raw_dihapus_pada from pdt_upload_batch where id in (${berhasil}, ${gagal}) order by id`;
    expect(rows.find((r) => r.id === berhasil)?.raw_dihapus_pada).not.toBeNull();
    expect(rows.find((r) => r.id === gagal)?.raw_dihapus_pada).toBeNull();

    // Rule 47 — SATU entri audit_log per tick (bukan per objek), merekap jumlah + total byte.
    const audit = await sql<{ after_json: { jumlah_objek: number; total_bytes: number; batch_ids: number[] } }[]>`
      select after_json from audit_log
       where entity_type = 'pdt_purge_tick' and entity_id = '2026-06-02' and action = 'pdt_raw_purged'
       order by id desc limit 1`;
    expect(audit[0]?.after_json).toMatchObject({ jumlah_objek: 1, total_bytes: 1000, batch_ids: [berhasil] });
  });

  it('finalizePdtPurgeTick dengan hasil kosong menulis NOL entri audit_log', async () => {
    const before = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_type = 'pdt_purge_tick' and entity_id = '2026-06-03'`;
    const rekap = await finalizePdtPurgeTick(sql, '2026-06-03', []);
    expect(rekap).toMatchObject({ dihapus: 0, gagal: 0, bytesDihapus: 0 });
    const after = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_type = 'pdt_purge_tick' and entity_id = '2026-06-03'`;
    expect(after[0].n).toBe(before[0].n);
  });

  it('planPdtPurgeTick menolak format tanggal tidak valid', async () => {
    await expect(planPdtPurgeTick(sql, '01-06-2026')).rejects.toThrow('[tanggal tick tidak valid]');
  });
});

// ---------------------------------------------------------------------------
// G1-10-ORPHAN-PASS — pass kedua Flow E (Rule 49, objek yatim > 7 hari).
// `planPdtOrphanPurgeTick` menerima daftar objek storage sebagai PARAMETER
// (fungsi murni baca DB + bandingkan, nol panggilan Storage — listing
// sungguhan `listPdtRawObjekRekursif` ada di `apps/api`, diuji terpisah di
// sana lewat fetch disuntik).
// ---------------------------------------------------------------------------
describeDb('planPdtOrphanPurgeTick / finalizePdtOrphanPurgeTick (G1-10 pass kedua — Rule 49)', () => {
  async function orphanFixture(): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    return { clientId, cpId };
  }

  it('objek yang path-nya TIDAK dikenal pdt_upload_batch DAN umurnya > 7 hari ⇒ kandidat', async () => {
    const rencana = await planPdtOrphanPurgeTick(sql, '2026-06-10', [
      { path: '_staging/tak-dikenal/lama.zip', createdAt: '2026-06-01T00:00:00Z' }, // 9 hari
    ]);
    expect(rencana.kandidat).toEqual([{ path: '_staging/tak-dikenal/lama.zip' }]);
  });

  it('objek yang path-nya DIKENAL (ada baris pdt_upload_batch, walau sudah dihapus) TIDAK pernah kandidat', async () => {
    const { clientId, cpId } = await orphanFixture();
    const rawPath = `ZPDT-ORPHAN/${cpId}.zip`;
    await sql`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status,
         parser_versi, retensi_sampai, retensi_alasan, raw_path, raw_bytes, legal_hold,
         raw_dihapus_pada, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2020-01-01'::date, '2020-01-31'::date, 'parsing',
         1, '2020-01-01'::date, 'default', ${rawPath}, 1000, false, ${new Date('2020-01-01')}, ${OWNER_AM})`;

    const rencana = await planPdtOrphanPurgeTick(sql, '2026-06-10', [
      { path: rawPath, createdAt: '2026-06-01T00:00:00Z' },
    ]);
    expect(rencana.kandidat).toEqual([]);
  });

  it('umur < 7 hari ⇒ belum jadi kandidat', async () => {
    const rencana = await planPdtOrphanPurgeTick(sql, '2026-06-10', [
      { path: '_staging/tak-dikenal/baru.zip', createdAt: '2026-06-05T00:00:00Z' }, // 5 hari
    ]);
    expect(rencana.kandidat).toEqual([]);
  });

  it('umur == tepat 7 hari ⇒ belum jadi kandidat (Rule 49 "setelah 7 hari", bukan "pada")', async () => {
    const rencana = await planPdtOrphanPurgeTick(sql, '2026-06-10', [
      { path: '_staging/tak-dikenal/pas.zip', createdAt: '2026-06-03T00:00:00Z' }, // pas 7×24 jam
    ]);
    expect(rencana.kandidat).toEqual([]);
  });

  it('createdAt tidak diketahui (null) ⇒ TIDAK PERNAH kandidat (pagar konservatif)', async () => {
    const rencana = await planPdtOrphanPurgeTick(sql, '2026-06-10', [
      { path: '_staging/tak-dikenal/entah.zip', createdAt: null },
    ]);
    expect(rencana.kandidat).toEqual([]);
  });

  it('planPdtOrphanPurgeTick menolak format tanggal tidak valid', async () => {
    await expect(planPdtOrphanPurgeTick(sql, '01-06-2026', [])).rejects.toThrow('[tanggal tick tidak valid]');
  });

  it('finalizePdtOrphanPurgeTick: SATU entri audit_log merekap paths yang berhasil, path gagal tidak masuk', async () => {
    const rekap = await finalizePdtOrphanPurgeTick(sql, '2026-06-11', [
      { path: '_staging/a/berhasil.zip', berhasil: true },
      { path: '_staging/a/gagal.zip', berhasil: false },
    ]);
    expect(rekap).toMatchObject({ dihapus: 1, gagal: 1 });

    const audit = await sql<{ after_json: { jumlah_objek: number; paths: string[] } }[]>`
      select after_json from audit_log
       where entity_type = 'pdt_purge_tick' and entity_id = '2026-06-11' and action = 'pdt_raw_orphan_purged'
       order by id desc limit 1`;
    expect(audit[0]?.after_json).toMatchObject({ jumlah_objek: 1, paths: ['_staging/a/berhasil.zip'] });
  });

  it('finalizePdtOrphanPurgeTick dengan hasil kosong menulis NOL entri audit_log', async () => {
    const before = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_type = 'pdt_purge_tick' and entity_id = '2026-06-12'`;
    const rekap = await finalizePdtOrphanPurgeTick(sql, '2026-06-12', []);
    expect(rekap).toMatchObject({ dihapus: 0, gagal: 0 });
    const after = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where entity_type = 'pdt_purge_tick' and entity_id = '2026-06-12'`;
    expect(after[0].n).toBe(before[0].n);
  });
});

// ---------------------------------------------------------------------------
// G1-11 — job reparse dari paket ZIP (Flow D). `reparsePdtBatch` menulis
// ULANG baris fakta batch yang SUDAH ADA (bukan membuat batch baru) — diuji
// lewat commit pertama (fixture "lama") lalu reparse dengan fixture "baru"
// (mensimulasikan parser yang sudah diperbaiki menghasilkan angka berbeda
// dari berkas ASLI yang sama), memverifikasi baris fakta BERUBAH dan
// `parser_versi` batch naik kembali ke `PDT_PARSER_VERSI` (setelah sengaja
// diturunkan manual — mensimulasikan batch "ketinggalan versi").
//
// G1-11-REPARSE-RECOMPUTE-STATUS (keputusan pemilik, `docs/DECISIONS.md`
// 2026-09-16): reparse SEKARANG juga menjalankan ulang identitas (Rule 2-4)
// + rekonsiliasi (Rule 13-16/PDT-16) atas hasil parse baru, dan menulis ulang
// `status`/`alasan_ditolak`/`reconcile_delta_pct`/`identitas_sumber` bila
// hasilnya berbeda — blok kedua di bawah menguji recompute ini secara
// eksplisit (ditolak→verified, cocok→tolak, konflik `uq_pdt_upload_batch_verified`).
// ---------------------------------------------------------------------------
describeDb('reparsePdtBatch / planPdtReparseTick (G1-11 — Flow D)', () => {
  async function fixture(shopId: string | null = '938284780'): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', shopId);
    return { clientId, cpId };
  }

  it('reparse menulis ULANG baris fakta dengan angka BARU dan menaikkan parser_versi batch + baris fakta — status TIDAK berubah karena identitas/rekonsiliasi recompute menghasilkan hasil yang SAMA (nol pasangan shop_stats+parent_sku di fixture ini, tetap parsing)', async () => {
    const { cpId } = await fixture();
    const lama = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan A', 'PRD-1', '100', '10', '2', '2000000', '150000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [lama], []);
    expect(persiapan.status).toBe('parsing');

    // Simulasikan batch "ketinggalan versi" — parser_versi batch DAN baris fakta diturunkan
    // manual (di dunia nyata ini terjadi karena batch dikomit SEBELUM PDT_PARSER_VERSI naik).
    await sql`update pdt_upload_batch set parser_versi = 0 where id = ${persiapan.batchId}`;
    await sql`update pdt_fact_ads set parser_versi = 0 where batch_id = ${persiapan.batchId}`;

    const baru = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan A', 'PRD-1', '100', '10', '2', '2500000', '175000'], // angka "diperbaiki"
    ]);
    const hasil = await reparsePdtBatch(sql, persiapan.batchId, [baru]);
    expect(hasil).toMatchObject({ batchId: persiapan.batchId, direparse: true, alasanDilewati: null, status: 'parsing', statusBerubah: false });

    const rows = await loadFactAds(cpId);
    expect(rows).toHaveLength(1); // BUKAN 2 — replace-on-recommit, bukan duplikat
    expect(Number(rows[0].gmv)).toBe(2500000);
    expect(Number(rows[0].biaya)).toBe(175000);
    expect(rows[0].parser_versi).toBe(pdtCore.PDT_PARSER_VERSI);
    expect(rows[0].batch_id).toBe(persiapan.batchId); // batch id SAMA — bukan batch baru

    const batchRow = await sql<{ parser_versi: number; status: string }[]>`
      select parser_versi, status from pdt_upload_batch where id = ${persiapan.batchId}`;
    expect(batchRow[0].parser_versi).toBe(pdtCore.PDT_PARSER_VERSI);
    expect(batchRow[0].status).toBe(persiapan.status); // hasil recompute SAMA (pasangan shop_stats+parent_sku tetap tidak ada)

    const audit = await sql<{ before_json: { parser_versi: number; status: string }; after_json: { parser_versi: number; jumlah_berkas_terparse: number; status: string } }[]>`
      select before_json, after_json from audit_log
       where entity_type = 'pdt_upload_batch' and entity_id = ${String(persiapan.batchId)} and action = 'pdt_reparse'
       order by id desc limit 1`;
    expect(audit[0]?.before_json).toMatchObject({ parser_versi: 0, status: 'parsing' });
    expect(audit[0]?.after_json).toMatchObject({ parser_versi: pdtCore.PDT_PARSER_VERSI, jumlah_berkas_terparse: 1, status: 'parsing' });
  });

  it('AM override dari commit ASLI dipertahankan otomatis pada reparse (dibaca dari pdt_file, bukan parameter)', async () => {
    const { cpId } = await fixture();
    const berkasAmbigu: PdtPreviewBerkasInput = {
      nama: 'entri-ambigu.csv', sha256: 'sha-x', bytes: 100, ditolakPagar: null, decodeGagal: null,
      aoa: shopeeAdsCpcBerkasLengkap('x', '938284780', '01/07/2026 - 31/07/2026', [['Iklan A', 'PRD-1', '100', '10', '2', '2000000', '150000']]).aoa,
      sheets: null, modulTerdeteksi: null, ambiguous: true, matches: ['shopee_ads_cpc', 'shopee_ads_search'],
    };
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [berkasAmbigu], [{ nama: 'entri-ambigu.csv', modulKode: 'shopee_ads_cpc' }]);
    expect(await loadFactAds(cpId)).toHaveLength(1);

    await sql`update pdt_upload_batch set parser_versi = 0 where id = ${persiapan.batchId}`;

    // Reparse: berkas dikirim ULANG masih ambigu (modulTerdeteksi null) — TANPA override
    // eksplisit dari pemanggil. reparsePdtBatch membaca override 'entri-ambigu.csv' →
    // 'shopee_ads_cpc' dari pdt_file (deteksi_oleh='override_am') secara otomatis.
    const hasil = await reparsePdtBatch(sql, persiapan.batchId, [{ ...berkasAmbigu }]);
    expect(hasil.direparse).toBe(true);
    expect(await loadFactAds(cpId)).toHaveLength(1);
  });

  it('batch dengan paket sudah dipurge (raw_dihapus_pada terisi) TIDAK direparse — nol tulis, dilaporkan alasanDilewati', async () => {
    const { cpId } = await fixture();
    const lama = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
      ['Iklan A', 'PRD-1', '100', '10', '2', '2000000', '150000'],
    ]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [lama], []);
    const purgedAt = new Date('2026-01-01T00:00:00Z');
    // ck_pdt_upload_batch_raw_purge — raw_dihapus_pada terisi mensyaratkan raw_path pernah ada.
    await sql`
      update pdt_upload_batch
         set parser_versi = 0, raw_path = 'CLI-1/1/2026-07-31/z.zip', raw_dihapus_pada = ${purgedAt}
       where id = ${persiapan.batchId}`;

    const hasil = await reparsePdtBatch(sql, persiapan.batchId, [lama]);
    expect(hasil).toMatchObject({ batchId: persiapan.batchId, direparse: false, alasanDilewati: 'paket_terpurge' });
    expect(hasil.rawDihapusPada).toBe(purgedAt.toISOString());

    const rows = await loadFactAds(cpId);
    expect(Number(rows[0].gmv)).toBe(2000000); // TIDAK berubah — nol tulis terjadi
    const batchRow = await sql<{ parser_versi: number }[]>`select parser_versi from pdt_upload_batch where id = ${persiapan.batchId}`;
    expect(batchRow[0].parser_versi).toBe(0); // TIDAK dinaikkan
  });

  it('batch tidak ditemukan ⇒ NotFoundError', async () => {
    await expect(reparsePdtBatch(sql, 999999999, [])).rejects.toThrow(NotFoundError);
  });

  it('planPdtReparseTick: memilih parser_versi < PDT_PARSER_VERSI + raw_path ada, memisah kandidat vs perlu_upload_ulang', async () => {
    const { cpId } = await fixture();

    const kandidatBatch = (await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [['Iklan A', 'PRD-1', '100', '10', '2', '2000000', '150000']]),
    ], [])).batchId;
    await sql`update pdt_upload_batch set parser_versi = 0, raw_path = 'CLI-1/1/2026-07-31/x.zip' where id = ${kandidatBatch}`;

    const purgedBatch = (await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkasLengkap('ads-cpc2.csv', '938284780', '01/08/2026 - 31/08/2026', [['Iklan B', 'PRD-2', '1', '1', '1', '1', '1']]),
    ], [])).batchId;
    await sql`update pdt_upload_batch set parser_versi = 0, raw_path = 'CLI-1/1/2026-08-31/y.zip', raw_dihapus_pada = now() where id = ${purgedBatch}`;

    const takBerpaket = (await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkasLengkap('ads-cpc3.csv', '938284780', '01/09/2026 - 30/09/2026', [['Iklan C', 'PRD-3', '1', '1', '1', '1', '1']]),
    ], [])).batchId;
    await sql`update pdt_upload_batch set parser_versi = 0 where id = ${takBerpaket}`; // raw_path tetap NULL (belum markRawStored)

    const rencana = await planPdtReparseTick(sql);
    expect(rencana.kandidat.map((k) => k.batchId)).toContain(kandidatBatch);
    expect(rencana.kandidat.map((k) => k.batchId)).not.toContain(purgedBatch);
    expect(rencana.kandidat.map((k) => k.batchId)).not.toContain(takBerpaket);
    expect(rencana.perluUploadUlang.map((s) => s.batchId)).toContain(purgedBatch);
    expect(rencana.perluUploadUlang.map((s) => s.batchId)).not.toContain(kandidatBatch);
  });

  // PDT-REPARSE-ANGGARAN (`docs/decisions/2026-12-22-pdt-reparse-anggaran-waktu.md`) — tick
  // ber-anggaran waktu, jadi URUTAN menentukan batch mana yang selesai malam itu. Produksi
  // 2026-12-21: urut `id` naik membuat batch `ditolak`/`digantikan` yang selalu gagal dicoba
  // PALING DULU, dan 108 dari 129 batch tidak terjangkau sebelum function dibunuh di 300 detik.
  it('planPdtReparseTick: batch yang dipakai laporan lebih dulu (periode terbaru dulu); ditolak/digantikan paling belakang', async () => {
    const { cpId } = await fixture();
    const buat = async (nama: string, periode: string): Promise<number> => {
      const id = (await commitUploadBatch(sql, ownerActor(), cpId, [
        shopeeAdsCpcBerkasLengkap(nama, '938284780', periode, [['Iklan A', 'PRD-1', '100', '10', '2', '2000000', '150000']]),
      ], [])).batchId;
      await sql`update pdt_upload_batch set parser_versi = 0, raw_path = ${`CLI-1/1/${nama}.zip`} where id = ${id}`;
      return id;
    };
    const juli = await buat('a.csv', '01/07/2026 - 31/07/2026');
    const agustus = await buat('b.csv', '01/08/2026 - 31/08/2026');
    const september = await buat('c.csv', '01/09/2026 - 30/09/2026');
    const oktober = await buat('d.csv', '01/10/2026 - 31/10/2026');
    // Batch TERBARU ditolak dan batch Agustus digantikan: keduanya harus turun ke belakang.
    await sql`update pdt_upload_batch set status = 'ditolak', alasan_ditolak = 'uji urutan' where id = ${oktober}`;
    await sql`update pdt_upload_batch set status = 'digantikan' where id = ${agustus}`;

    const urutan = (await planPdtReparseTick(sql)).kandidat.map((k) => k.batchId).filter((id) => [juli, agustus, september, oktober].includes(id));
    expect(urutan).toEqual([september, juli, oktober, agustus]);
  });

  // B33-PARENT-SKU (`docs/DECISIONS.md` 2026-09-20) — PR #476 menambah writer
  // `shopee_parent_sku` → `pdt_fact_sku_period` TANPA menaikkan
  // `PDT_PARSER_VERSI`. Akibatnya predikat `parser_versi < PDT_PARSER_VERSI`
  // tetap KOSONG: batch produksi yang sudah ada (seluruhnya `parser_versi = 1`)
  // tidak akan pernah memanen writer itu, dan fiturnya diam-diam hanya berlaku
  // untuk unggahan BARU.
  //
  // Tes ini mengunci angka 1 secara HARFIAH dengan sengaja — ia mewakili batch
  // yang sudah berdiri di produksi hari ini, bukan "versi saat ini". Menaikkan
  // `PDT_PARSER_VERSI` lagi kelak tetap membuatnya hijau; MENURUNKANNYA kembali
  // ke 1 membuatnya merah, yang memang yang kita inginkan.
  it('batch berversi 1 (seluruh batch produksi hari ini) ADALAH kandidat reparse — penjaga B33-PARENT-SKU', async () => {
    const { cpId } = await fixture();
    const batchId = (await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [['Iklan A', 'PRD-1', '100', '10', '2', '2000000', '150000']]),
    ], [])).batchId;
    await sql`update pdt_upload_batch set parser_versi = 1, raw_path = 'CLI-1/1/2026-07-31/z.zip' where id = ${batchId}`;

    const rencana = await planPdtReparseTick(sql);
    expect(rencana.kandidat.map((k) => k.batchId)).toContain(batchId);
  });

  describe('G1-11-REPARSE-RECOMPUTE-STATUS — identitas+rekonsiliasi DI-RECOMPUTE (keputusan pemilik, docs/DECISIONS.md 2026-09-16)', () => {
    it('rekonsiliasi ditolak → verified sesudah reparse (bug parser diperbaiki) — status DI-RECOMPUTE, bukan dipertahankan apa adanya', async () => {
      const { cpId } = await fixture();
      const lama = [
        shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
        shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
        shopeeParentSkuBerkas('parent-sku.xlsx', 500_000), // separuh — jauh > 0,5%, DITOLAK
      ];
      const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, lama, []);
      expect(persiapan.status).toBe('ditolak');

      const baru = [
        shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
        shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
        shopeeParentSkuBerkas('parent-sku.xlsx', 1_000_000), // parser diperbaiki — sekarang cocok
      ];
      const hasil = await reparsePdtBatch(sql, persiapan.batchId, baru);
      expect(hasil).toMatchObject({ direparse: true, status: 'verified', statusBerubah: true });

      const row = await loadBatch(persiapan.batchId);
      expect(row.status).toBe('verified');
      expect(row.alasan_ditolak).toBeNull();
      expect(Number(row.reconcile_delta_pct)).toBe(0);
    });

    it('identitas cocok → tolak sesudah reparse (mis. ID Toko di preamble berbeda) — reparse TIDAK menulis baris fakta baru; baris fakta LAMA (ditulis saat masih cocok) TIDAK ikut dihapus (delete `tulisFaktaModulTerparse` berkunci store+periode+modul, BUKAN batch_id — sama batas yang sudah berlaku di `commitUploadBatch` untuk batch baru yang lahir tolak)', async () => {
      const { cpId } = await fixture(); // shop_id tersimpan '938284780'
      const lama = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '938284780', '01/07/2026 - 31/07/2026', [
        ['Iklan A', 'PRD-1', '100', '10', '2', '2000000', '150000'],
      ]);
      const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [lama], []);
      expect(persiapan.identitas.status).toBe('cocok');
      expect(await loadFactAds(cpId)).toHaveLength(1);

      const baru = shopeeAdsCpcBerkasLengkap('ads-cpc.csv', '999999999', '01/07/2026 - 31/07/2026', [
        ['Iklan A', 'PRD-1', '100', '10', '2', '2500000', '175000'],
      ]);
      const hasil = await reparsePdtBatch(sql, persiapan.batchId, [baru]);
      expect(hasil).toMatchObject({ direparse: true, status: 'ditolak', statusBerubah: true });

      const row = await loadBatch(persiapan.batchId);
      expect(row.status).toBe('ditolak');
      expect(row.alasan_ditolak).toContain('ID Toko');
      const rows = await loadFactAds(cpId);
      expect(rows).toHaveLength(1); // baris LAMA (angka 2000000) tetap ada — reparse tidak menimpa/menghapusnya
      expect(Number(rows[0].gmv)).toBe(2000000);
    });

    it('reparse yang menghasilkan verified tapi bentrok batch verified LAIN pada periode sama ⇒ ValidationError BI (uq_pdt_upload_batch_verified, Rule 36), bukan 500 mentah — batch TIDAK berubah (rollback)', async () => {
      const { cpId } = await fixture();
      const batchA = await commitUploadBatch(sql, ownerActor(), cpId, [
        shopeeAdsCpcBerkas('ads-a.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
        shopeeShopStatsBerkas('shop-stats-a.xlsx', 1_000_000, 100),
        shopeeParentSkuBerkas('parent-sku-a.xlsx', 1_000_000),
      ], []);
      expect(batchA.status).toBe('verified');

      // Batch B: periode SAMA, rekonsiliasi awalnya GAGAL — ditolak/verified boleh berdampingan
      // (Rule 36 hanya membatasi verified KEDUA).
      const batchB = await commitUploadBatch(sql, ownerActor(), cpId, [
        shopeeAdsCpcBerkas('ads-b.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
        shopeeShopStatsBerkas('shop-stats-b.xlsx', 1_000_000, 100),
        shopeeParentSkuBerkas('parent-sku-b.xlsx', 500_000),
      ], []);
      expect(batchB.status).toBe('ditolak');

      // Reparse batch B dengan angka yang sekarang cocok ⇒ mencoba jadi verified KEDUA untuk
      // periode yang sama — harus dibentur uq_pdt_upload_batch_verified.
      await expect(reparsePdtBatch(sql, batchB.batchId, [
        shopeeAdsCpcBerkas('ads-b.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
        shopeeShopStatsBerkas('shop-stats-b.xlsx', 1_000_000, 100),
        shopeeParentSkuBerkas('parent-sku-b.xlsx', 1_000_000),
      ])).rejects.toBeInstanceOf(ValidationError);

      const rowB = await loadBatch(batchB.batchId);
      expect(rowB.status).toBe('ditolak'); // transaksi digagalkan seluruhnya — batch B TIDAK berubah
    });
  });
});

// ---------------------------------------------------------------------------
// rakitInputSkorTiktok (sesi 34 — G2-01 lanjutan) — query murni-baca yang
// merakit `PdtSkorInputTiktok` dari fakta. Fixture di sini menulis LANGSUNG
// ke `pdt_fact_*` (bukan lewat commitUploadBatch) supaya bebas mengontrol
// tanggal/is_akun_toko/gmv per kasus — pola sama dengan file lain di repo
// yang menguji lapisan agregasi terpisah dari lapisan parser.
// ---------------------------------------------------------------------------
describeDb('rakitInputSkorTiktok (sesi 34) — agregasi pdt_fact_* → PdtSkorInputTiktok', () => {
  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', 'SHOP-ZPDT-1');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function insertAds(
    batchId: number, cpId: number, sumber: string, kampanyeId: string,
    biaya: number, gmv: number | null, pesananSku: number | null,
  ): Promise<void> {
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, pesanan_sku, tujuan)
      values (${cpId}, ${sumber}, ${kampanyeId}, '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${biaya}, ${gmv}, ${pesananSku}, 'lower')`;
  }

  async function insertContent(
    batchId: number, cpId: number, jenis: 'video' | 'live', contentId: string,
    isAkunToko: boolean, gmv: number | null, extra: { vv?: number | null; durasiDetik?: number | null } = {},
  ): Promise<void> {
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv, vv, durasi_detik)
      values (${cpId}, ${contentId}, '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${jenis}, ${isAkunToko}, ${gmv}, ${extra.vv ?? null}, ${extra.durasiDetik ?? null})`;
  }

  async function insertShopDaily(batchId: number, cpId: number, tanggal: string, gmv: number, pesanan: number, pengunjung: number | null): Promise<void> {
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, ${tanggal}::date, 'net', 'tiktok', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${gmv}, ${pesanan}, ${pengunjung})`;
  }

  async function insertCreatorPeriod(batchId: number, cpId: number, handle: string, gmv: number | null): Promise<void> {
    await sql`
      insert into pdt_fact_creator_period (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv)
      values (${cpId}, ${handle}, '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${gmv})`;
  }

  it('seluruh enam dimensi null bila nol baris fakta di periode ini (toko baru, belum ada batch)', async () => {
    const { cpId } = await fixture();
    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil).toEqual({ ads: null, live: null, video: null, kartu: null, affiliate: null, produk: null });
  });

  it('Ads: menjumlah tt_ads_product + tt_ads_live, burnSpend HANYA baris product ber-biaya>0&gmv<=0, biayaProduk = seluruh baris product', async () => {
    const { cpId, batchId } = await fixture();
    await insertAds(batchId, cpId, 'tt_ads_product', 'K1', 100_000, 500_000, 10); // untung
    await insertAds(batchId, cpId, 'tt_ads_product', 'K2', 50_000, 0, 0); // bakar — biaya tanpa hasil
    await insertAds(batchId, cpId, 'tt_ads_live', 'K3', 30_000, 90_000, 3);
    // sumber DI LUAR whitelist skor (mis. meta_ads bila pernah ada) harus DIABAIKAN — di sini pakai shopee_ads_cpc sebagai representasi "bukan TikTok".
    await insertAds(batchId, cpId, 'shopee_ads_cpc', 'K9', 999_999, 999_999, 999);

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.ads).toEqual({ biaya: 180_000, gmv: 590_000, pesanan: 13, burnSpend: 50_000, biayaProduk: 150_000 });
  });

  it('LIVE: HANYA baris is_akun_toko=true — LIVE afiliasi TIDAK ikut dimensi ini', async () => {
    const { cpId, batchId } = await fixture();
    await insertContent(batchId, cpId, 'live', 'L1', true, 400_000, { durasiDetik: 3600 * 2 });
    await insertContent(batchId, cpId, 'live', 'L2', true, 0, { durasiDetik: 3600 }); // sesi nol
    await insertContent(batchId, cpId, 'live', 'L3', false, 999_999_999, { durasiDetik: 3600 * 5 }); // afiliasi — HARUS diabaikan

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.live).toEqual({ gmv: 400_000, jamTotal: 3, sesi: 2, sesiNol: 1 });
  });

  it('Video: toko + afiliasi DIGABUNG (beda dari LIVE)', async () => {
    const { cpId, batchId } = await fixture();
    await insertContent(batchId, cpId, 'video', 'V1', true, 200_000, { vv: 10_000 });
    await insertContent(batchId, cpId, 'video', 'V2', false, 0, { vv: 5_000 }); // afiliasi, nol penjualan
    await insertContent(batchId, cpId, 'video', 'V3', false, 300_000, { vv: 20_000 }); // afiliasi, ada penjualan

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.video).toEqual({ total: 3, adaPenjualan: 2, gmv: 500_000, vv: 35_000 });
  });

  it('Kartu: gmvKartu = max(0, gmvTotalToko − Σ gmv SELURUH konten live+video, toko maupun afiliasi); cvr = Σpesanan/Σpengunjung', async () => {
    const { cpId, batchId } = await fixture();
    await insertShopDaily(batchId, cpId, '2026-07-05', 1_000_000, 40, 2_000);
    await insertShopDaily(batchId, cpId, '2026-07-20', 500_000, 20, 1_000);
    // di luar periode Juli — TIDAK boleh ikut terhitung
    await insertShopDaily(batchId, cpId, '2026-08-01', 999_999, 999, 999);
    await insertContent(batchId, cpId, 'live', 'L1', true, 300_000);
    await insertContent(batchId, cpId, 'video', 'V1', false, 200_000);

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    // gmvTotalToko = 1.500.000; kontenTotal = 500.000 ⇒ gmvKartu = 1.000.000
    expect(hasil.kartu).toEqual({ gmvKartu: 1_000_000, gmvTotal: 1_500_000, cvr: 60 / 3_000 });
  });

  it('Kartu: gmvKartu diklem ke 0 bila kontribusi konten MELEBIHI gmv toko (bukan negatif)', async () => {
    const { cpId, batchId } = await fixture();
    await insertShopDaily(batchId, cpId, '2026-07-05', 100_000, 5, 100);
    await insertContent(batchId, cpId, 'live', 'L1', true, 500_000);

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.kartu?.gmvKartu).toBe(0);
  });

  it('Affiliate: produktif = jumlah kreator ber-gmv>0; gmvKotorToko sumber SAMA dengan Kartu.gmvTotal', async () => {
    const { cpId, batchId } = await fixture();
    await insertShopDaily(batchId, cpId, '2026-07-05', 2_000_000, 50, 3_000);
    await insertCreatorPeriod(batchId, cpId, 'kreator1', 100_000);
    await insertCreatorPeriod(batchId, cpId, 'kreator2', 0);
    await insertCreatorPeriod(batchId, cpId, 'kreator3', null);

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.affiliate).toEqual({ produktif: 1, total: 3, gmv: 100_000, gmvKotorToko: 2_000_000 });
  });

  it('Portfolio Produk: null bila nol baris pdt_fact_sku_period berkuadran periode ini — meski dimensi lain terisi penuh', async () => {
    const { cpId, batchId } = await fixture();
    await insertAds(batchId, cpId, 'tt_ads_product', 'K1', 10_000, 20_000, 1);

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.produk).toBeNull();
  });

  it('Portfolio Produk (G2-01-KUADRAN-SKU langkah 2): GMV dikelompokkan per kuadran — bintang+hidden_gem dijumlah, bocor_traffic terpisah, aktif MENGECUALIKAN tidur/tidak_tayang', async () => {
    const { cpId, batchId } = await fixture();
    async function insertSkuPeriod(platformProductId: string, kuadran: string, gmv: number): Promise<void> {
      await sql`
        insert into pdt_fact_sku_period (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, kuadran)
        values (null, ${cpId}, ${platformProductId}, '2026-07-01'::date, 'net', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${gmv}, ${kuadran})`;
    }
    await insertSkuPeriod('PRD-1', 'bintang', 1_000_000);
    await insertSkuPeriod('PRD-2', 'hidden_gem', 500_000);
    await insertSkuPeriod('PRD-3', 'bocor_traffic', 300_000);
    await insertSkuPeriod('PRD-4', 'evaluasi', 100_000);
    await insertSkuPeriod('PRD-5', 'tidur', 999_999); // TIDAK ikut gmvAktifTotal
    await insertSkuPeriod('PRD-6', 'tidak_tayang', 999_999); // TIDAK ikut gmvAktifTotal

    const hasil = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.produk).toEqual({
      gmvBintangHiddenGem: 1_500_000, // 1.000.000 + 500.000
      gmvBocorTraffic: 300_000,
      gmvAktifTotal: 1_900_000, // bintang+hidden_gem+bocor_traffic+evaluasi, BUKAN tidur/tidak_tayang
    });
  });

  it('periode selain awal bulan (bukan YYYY-MM-01) ⇒ ValidationError', async () => {
    const { cpId } = await fixture();
    await expect(rakitInputSkorTiktok(sql, cpId, '2026-07-15')).rejects.toThrow(ValidationError);
  });
});

// ---------------------------------------------------------------------------
// bacaBenchmarkAktifTiktok + hitungSkorTiktok (sesi 34, G2-02 lanjutan) —
// `pdt_benchmark` diseed migrasi `20261030010000` (versi 1 TikTok, PORT
// REPORT_BENCH_V1 apa adanya) + `20261104010000` (versi 2, delapan kunci
// versi 1 + `quad_klik`/`quad_cvr`, G2-01-KUADRAN-SKU langkah 2 — versi 2
// SEKARANG "aktif TERTINGGI", dibaca `bacaBenchmarkAktifTiktok`) DAN
// append-only (trigger blokir UPDATE/DELETE) — tes di sini SENGAJA tidak
// menyisipkan/menghapus baris `pdt_benchmark` sendiri, mengandalkan seed
// migrasi persis seperti test suite `report.ts` mengandalkan seed
// `report_benchmark` (nol tes untuk "benchmark kosong", tidak bisa
// direproduksi tanpa menghapus seed yang di-frozen trigger).
// ---------------------------------------------------------------------------
describeDb('bacaBenchmarkAktifTiktok + hitungSkorTiktok (sesi 34) — benchmark aktif + jalur lengkap fakta→skor', () => {
  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', 'SHOP-ZPDT-2');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('bacaBenchmarkAktifTiktok: mengembalikan versi 2 TikTok (versi TERTINGGI) — `bench` (baca APA ADANYA, "nol validasi bentuk" per docblock berkas) TETAP membawa quad_klik/quad_cvr mentah (tidak dipakai computeSkorTiktok, harmless), `kuadran` slice terpisah untuk konsumen klasifikasi', async () => {
    const hasil = await bacaBenchmarkAktifTiktok(sql);
    expect(hasil).toEqual({
      versi: 2,
      bench: {
        roi_gmvmax: { good: 8, warn: 4 },
        cpa_ratio: { good: 0.1, warn: 0.2 },
        gmv_per_jam_live: { good: 300000, warn: 150000 },
        sesi_live: { good: 20, warn: 12 },
        gpm_video: { good: 30000, warn: 10000 },
        pct_video_sales: { good: 0.05, warn: 0.02 },
        cvr_toko: { good: 0.015, warn: 0.008 },
        pct_kreator_produktif: { good: 0.2, warn: 0.1 },
        quad_klik: { good: 150, warn: 25 },
        quad_cvr: { good: 0.015, warn: 0.005 },
      },
      kuadran: {
        quad_klik: { good: 150, warn: 25 },
        quad_cvr: { good: 0.015, warn: 0.005 },
      },
    });
  });

  it('hitungSkorTiktok: merakit fakta + benchmark aktif + computeSkorTiktok — total & benchmarkVersi cocok hitungan langsung dari input yang SAMA', async () => {
    const { cpId, batchId } = await fixture();
    // Satu dimensi saja (Ads) supaya nilai yang diharapkan mudah dihitung ulang secara independen.
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, pesanan_sku, tujuan)
      values (${cpId}, 'tt_ads_product', 'K1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 100000, 500000, 10, 'lower')`;

    const { hasil, benchmarkVersi } = await hitungSkorTiktok(sql, cpId, '2026-07-01');
    expect(benchmarkVersi).toBe(2);

    const inputLangsung = await rakitInputSkorTiktok(sql, cpId, '2026-07-01');
    const { bench } = await bacaBenchmarkAktifTiktok(sql);
    const harapan = pdtCore.computeSkorTiktok(inputLangsung, bench);
    expect(hasil).toEqual(harapan);
    // Hanya dimensi Ads yang punya data ⇒ Rule 12 mengecualikan lima dimensi lain, bukan skor netral.
    expect(hasil.dimensi.filter((d) => d.disertakan)).toHaveLength(1);
    expect(hasil.dimensi.find((d) => d.kode === 'gmvmax')?.disertakan).toBe(true);
  });

  it('hitungSkorTiktok: nol baris fakta sama sekali ⇒ total & label null (Rule 12/aturan rumah #7 — bukan KRITIS palsu)', async () => {
    const { cpId } = await fixture();
    const { hasil } = await hitungSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.total).toBeNull();
    expect(hasil.label).toBeNull();
  });

  it('hitungSkorTiktok: mengklasifikasi kuadran DULU (dari klik/ctor mentah, kuadran belum terisi) baru merakit Portfolio Produk — jalur LENGKAP end-to-end', async () => {
    const { cpId, batchId } = await fixture();
    await sql`
      insert into pdt_fact_sku_period (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, klik, ctor)
      values (null, ${cpId}, 'PRD-1', '2026-07-01'::date, 'net', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 1000000, 200, 0.02)`; // bintang (klik≥150, cvr≥0.015)

    const { hasil } = await hitungSkorTiktok(sql, cpId, '2026-07-01');
    // Klasifikasi ditulis (bisa dibaca ulang independen dari sisi query ini).
    const [row] = await sql<{ kuadran: string | null }[]>`select kuadran from pdt_fact_sku_period where client_platform_id = ${cpId}`;
    expect(row.kuadran).toBe('bintang');
    // Portfolio Produk sekarang TERISI (bukan null) — GMV PRD-1 masuk gmvBintangHiddenGem+gmvAktifTotal.
    expect(hasil.dimensi.find((d) => d.kode === 'produk')?.disertakan).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// listBenchmarkVersi + tambahVersiBenchmark (G2-02 — admin kalibrasi
// `pdt_benchmark`, Rule 25 "mengubah ambang tidak boleh lagi butuh
// migrasi+deploy"). `versi` counter GLOBAL (`uq_pdt_benchmark_versi`, lintas
// platform) — tes di sini membaca `bacaBenchmarkAktifTiktok().versi` sebagai
// baseline, bukan hardcode angka, supaya independen dari berapa versi yang
// sudah diseed/ditambah tes lain sebelumnya dalam run yang sama.
// ---------------------------------------------------------------------------
describeDb('listBenchmarkVersi + tambahVersiBenchmark (G2-02)', () => {
  async function fixture(): Promise<{ cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', 'SHOP-ZPDT-BM');
    return { cpId };
  }

  async function nilaiValidBerbasisAktif(): Promise<Record<string, { good: number; warn: number }>> {
    const { bench } = await bacaBenchmarkAktifTiktok(sql);
    return bench as unknown as Record<string, { good: number; warn: number }>;
  }

  it('listBenchmarkVersi/tambahVersiBenchmark: ForbiddenError untuk non-Director (OD/lead Account/AM)', async () => {
    const nilai = await nilaiValidBerbasisAktif();
    for (const actor of [od(), accountLead(), am()]) {
      await expect(listBenchmarkVersi(sql, actor, 'tiktok')).rejects.toThrow(ForbiddenError);
      await expect(tambahVersiBenchmark(sql, actor, { platform: 'tiktok', nilai, catatan: 'x' })).rejects.toThrow(ForbiddenError);
    }
  });

  it('tambahVersiBenchmark: ValidationError untuk platform selain tiktok (kalibrasi admin Shopee belum dibangun, G4-03)', async () => {
    const nilai = await nilaiValidBerbasisAktif();
    await expect(tambahVersiBenchmark(sql, director(), { platform: 'shopee', nilai, catatan: 'x' })).rejects.toThrow(ValidationError);
  });

  it('tambahVersiBenchmark: ValidationError untuk catatan kosong', async () => {
    const nilai = await nilaiValidBerbasisAktif();
    await expect(tambahVersiBenchmark(sql, director(), { platform: 'tiktok', nilai, catatan: '  ' })).rejects.toThrow(ValidationError);
  });

  it('tambahVersiBenchmark: ValidationError untuk nilai kurang/lebih kunci atau band bukan angka', async () => {
    const nilai = await nilaiValidBerbasisAktif();
    const { roi_gmvmax: _drop, ...kurang } = nilai;
    await expect(tambahVersiBenchmark(sql, director(), { platform: 'tiktok', nilai: kurang, catatan: 'x' })).rejects.toThrow(ValidationError);
    await expect(
      tambahVersiBenchmark(sql, director(), { platform: 'tiktok', nilai: { ...nilai, ekstra: { good: 1, warn: 0 } }, catatan: 'x' }),
    ).rejects.toThrow(ValidationError);
    await expect(
      tambahVersiBenchmark(sql, director(), {
        platform: 'tiktok',
        nilai: { ...nilai, roi_gmvmax: { good: 'delapan', warn: 4 } },
        catatan: 'x',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('tambahVersiBenchmark: mint versi GLOBAL berikutnya (bukan per-platform), append-only — versi lama tidak tersentuh', async () => {
    const sebelum = await bacaBenchmarkAktifTiktok(sql);
    // Counter GLOBAL lintas platform (`uq_pdt_benchmark_versi`, dokblok `tambahVersiBenchmark`) —
    // sejak G4-03 Shopee punya baris seed sendiri (`versi=3`) yang bisa lebih tinggi dari versi
    // TikTok aktif, jadi "versi berikutnya" dihitung dari MAX lintas tabel di sini, bukan
    // `sebelum.versi + 1` (itu cuma versi TikTok aktif, bukan max global).
    const [{ max_sebelum }] = await sql<{ max_sebelum: number }[]>`select coalesce(max(versi), 0) as max_sebelum from pdt_benchmark`;
    const nilai = await nilaiValidBerbasisAktif();
    const dibuat = await tambahVersiBenchmark(sql, director(), { platform: 'tiktok', nilai, catatan: 'kalibrasi ulang tes G2-02', aktif: true });
    expect(dibuat.versi).toBe(max_sebelum + 1);
    expect(dibuat.platform).toBe('tiktok');
    expect(dibuat.aktif).toBe(true);
    expect(dibuat.catatan).toBe('kalibrasi ulang tes G2-02');

    const semua = await listBenchmarkVersi(sql, director(), 'tiktok');
    expect(semua[0].versi).toBe(dibuat.versi);
    // Versi lama tetap ada apa adanya (append-only, nol UPDATE).
    expect(semua.some((v) => v.versi === sebelum.versi)).toBe(true);

    // `aktif` versi baru = true ⇒ ia menjadi versi aktif TERTINGGI, tanpa membalik versi lama.
    const setelah = await bacaBenchmarkAktifTiktok(sql);
    expect(setelah.versi).toBe(dibuat.versi);
  });

  it('tambahVersiBenchmark: versi lahir aktif=false TIDAK menjadi versi aktif (aktif tidak pernah dibalik)', async () => {
    const sebelum = await bacaBenchmarkAktifTiktok(sql);
    const nilai = await nilaiValidBerbasisAktif();
    const dibuat = await tambahVersiBenchmark(sql, director(), { platform: 'tiktok', nilai, catatan: 'draft rollback', aktif: false });
    expect(dibuat.aktif).toBe(false);

    const setelah = await bacaBenchmarkAktifTiktok(sql);
    expect(setelah.versi).toBe(sebelum.versi); // TIDAK berubah — versi draft tidak dibaca sebagai aktif.
  });

  it('DoD G2-02: versi baru menggeser skor laporan BELUM terkirim, TIDAK menggeser yang SUDAH terkirim (Rule 23/25)', async () => {
    const { cpId } = await fixture();
    const sebelum = await bacaBenchmarkAktifTiktok(sql);

    // Kirim laporan periode Juli SAAT benchmark masih versi `sebelum.versi`.
    // `ownerActor()` (AM pemilik toko ini via `insertClient(..., OWNER_AM)`), BUKAN `director()` —
    // `pdt_laporan_kiriman.dikirim_oleh` ber-FK `employees`, dan `OWNER_AM` (satu-satunya baris
    // employees sungguhan di berkas ini) sudah cukup untuk gerbang `canKirimLaporan`.
    const kirimanLama = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    expect(kirimanLama.benchmarkVersi).toBe(sebelum.versi);

    // Director menaikkan kalibrasi (versi baru, aktif). `pdt_benchmark.dibuat_oleh` TANPA FK
    // employees (beda dari `pdt_laporan_kiriman` di atas) — `director()` aman di sini.
    const nilai = await nilaiValidBerbasisAktif();
    const versiBaru = await tambahVersiBenchmark(sql, director(), {
      platform: 'tiktok',
      nilai,
      catatan: 'kalibrasi ulang DoD G2-02',
      aktif: true,
    });

    // Laporan periode BARU (BELUM dikirim) otomatis memakai versi baru.
    const laporanAgustus = await bacaLaporanPdt(sql, ownerActor(), cpId, '2026-08-01');
    expect(laporanAgustus.platform).toBe('tiktok');
    expect((laporanAgustus as { benchmarkVersi: number }).benchmarkVersi).toBe(versiBaru.versi);

    // Kiriman LAMA (sudah dibekukan sebelum kalibrasi berubah) tetap memakai versi lama.
    const riwayat = await riwayatKirimanPdt(sql, ownerActor(), cpId);
    const lama = riwayat.find((r) => r.id === kirimanLama.id);
    expect(lama?.benchmarkVersi).toBe(sebelum.versi);
  });
});

// ---------------------------------------------------------------------------
// klasifikasiUlangKuadranSkuTiktok (G2-01-KUADRAN-SKU langkah 2) — klasifikasi
// ULANG + tulis kolom `kuadran` untuk baris `pdt_fact_sku_period` (`sku_id is
// null`, `basis='net'`) satu client_platform_id+periode. Bench `quad_klik`/
// `quad_cvr` (`{good:150,warn:25}`/`{good:0.015,warn:0.005}`) sama nilai versi
// 2 seed (`20261104010000`) — tes di sini memakai literal konstan, BUKAN
// `bacaBenchmarkAktifTiktok`, supaya independen dari isi migrasi seed.
// ---------------------------------------------------------------------------
describeDb('klasifikasiUlangKuadranSkuTiktok (G2-01-KUADRAN-SKU langkah 2)', () => {
  const BENCH_KUADRAN = { quad_klik: { good: 150, warn: 25 }, quad_cvr: { good: 0.015, warn: 0.005 } };

  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', 'SHOP-ZPDT-3');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function insertSkuPeriod(
    cpId: number, batchId: number, platformProductId: string,
    klik: number | null, ctor: number | null, pesananSku: number | null,
  ): Promise<void> {
    await sql`
      insert into pdt_fact_sku_period
        (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, klik, ctor, pesanan_sku)
      values (null, ${cpId}, ${platformProductId}, '2026-07-01'::date, 'net', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, ${klik}, ${ctor}, ${pesananSku})`;
  }

  async function bacaKuadran(cpId: number): Promise<Record<string, string | null>> {
    const rows = await sql<{ platform_product_id: string; kuadran: string | null }[]>`
      select platform_product_id, kuadran from pdt_fact_sku_period
       where client_platform_id = ${cpId} order by platform_product_id`;
    return Object.fromEntries(rows.map((r) => [r.platform_product_id, r.kuadran]));
  }

  it('mengklasifikasi seluruh baris periode ini sekaligus dan menulis kuadran', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-BINTANG', 200, 0.02, null);
    await insertSkuPeriod(cpId, batchId, 'PRD-TIDUR', 5, 0.9, null);
    await insertSkuPeriod(cpId, batchId, 'PRD-TIDAK-TAYANG', 0, null, null);

    await klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', BENCH_KUADRAN);

    expect(await bacaKuadran(cpId)).toEqual({
      'PRD-BINTANG': 'bintang', 'PRD-TIDUR': 'tidur', 'PRD-TIDAK-TAYANG': 'tidak_tayang',
    });
  });

  it('ctor null ⇒ fallback pesananSku/klik (cermin ekstraktor lama)', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-1', 200, null, 20); // 20/200=0.1 ≥ 0.015 ⇒ cvr tinggi

    await klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', BENCH_KUADRAN);
    expect(await bacaKuadran(cpId)).toEqual({ 'PRD-1': 'bintang' });
  });

  it('idempotent — panggil ulang dengan bench sama menghasilkan kuadran yang sama', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-1', 200, 0.02, null);

    await klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', BENCH_KUADRAN);
    await klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', BENCH_KUADRAN);
    expect(await bacaKuadran(cpId)).toEqual({ 'PRD-1': 'bintang' });
  });

  it('hasil BERUBAH bila bench berubah (recomputable, bukan disimpan dari klasifikasi sebelumnya)', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-1', 200, 0.02, null); // bintang di bench normal

    await klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', BENCH_KUADRAN);
    expect(await bacaKuadran(cpId)).toEqual({ 'PRD-1': 'bintang' });

    // Bench baru jauh lebih ketat — klik 200 sekarang di bawah ambang "tinggi" (300).
    await klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', { quad_klik: { good: 300, warn: 25 }, quad_cvr: { good: 0.015, warn: 0.005 } });
    expect(await bacaKuadran(cpId)).toEqual({ 'PRD-1': 'hidden_gem' });
  });

  it('nol baris periode ini ⇒ no-op (bukan error)', async () => {
    const { cpId } = await fixture();
    await expect(klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', BENCH_KUADRAN)).resolves.toBeUndefined();
  });

  it('baris di LUAR periode/basis/sku_id target TIDAK tersentuh', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-JULI', 200, 0.02, null);
    // basis lain (dibayar, seharusnya tidak ada untuk TikTok tapi tes ini memastikan filter basis dihormati)
    await sql`
      insert into pdt_fact_sku_period (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv)
      values (null, ${cpId}, 'PRD-DIBAYAR', '2026-07-01'::date, 'dibayar', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0)`;
    await sql`
      insert into pdt_fact_sku_period (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, klik)
      values (null, ${cpId}, 'PRD-AGUSTUS', '2026-08-01'::date, 'net', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, 200)`;

    await klasifikasiUlangKuadranSkuTiktok(sql, cpId, '2026-07-01', BENCH_KUADRAN);
    const semua = await bacaKuadran(cpId);
    expect(semua['PRD-JULI']).toBe('bintang');
    expect(semua['PRD-DIBAYAR']).toBeNull();
    expect(semua['PRD-AGUSTUS']).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// klasifikasiUlangKuadranSkuShopee (KUADRAN-SHOPEE) — kembaran blok TikTok di
// atas, dengan tiga perbedaan yang seluruhnya berasal dari mesin lama: basis
// `siap_dikirim` (bukan `net`), nol parameter benchmark (ambangnya konstanta
// `PDT_KUADRAN_SHOPEE`), dan sumbu-X `pengunjung` (bukan `klik`/`ctor`).
// ---------------------------------------------------------------------------
describeDb('klasifikasiUlangKuadranSkuShopee (KUADRAN-SHOPEE)', () => {
  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', 'SHOP-ZPDT-KS');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function insertSkuPeriod(
    cpId: number, batchId: number, platformProductId: string,
    pengunjung: number | null, pesanan: number | null, basis = 'siap_dikirim', periode = '2026-07-01',
  ): Promise<void> {
    await sql`
      insert into pdt_fact_sku_period
        (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, pengunjung, pesanan)
      values (null, ${cpId}, ${platformProductId}, ${periode}::date, ${basis}, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, ${pengunjung}, ${pesanan})`;
  }

  async function bacaKuadran(cpId: number): Promise<Record<string, string | null>> {
    const rows = await sql<{ platform_product_id: string; kuadran: string | null }[]>`
      select platform_product_id, kuadran from pdt_fact_sku_period
       where client_platform_id = ${cpId} order by platform_product_id`;
    return Object.fromEntries(rows.map((r) => [r.platform_product_id, r.kuadran]));
  }

  it('mengklasifikasi seluruh baris periode ini sekaligus, termasuk ember no_data milik Shopee', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-BINTANG', 1000, 60);      // CR 6% ≥ 4%, trafik ≥ 500
    await insertSkuPeriod(cpId, batchId, 'PRD-BOCOR', 1000, 10);        // CR 1%, trafik tinggi
    await insertSkuPeriod(cpId, batchId, 'PRD-GEM', 120, 8);            // CR 6,7%, trafik rendah
    await insertSkuPeriod(cpId, batchId, 'PRD-TIDUR', 30, 5);           // pengunjung < 50
    await insertSkuPeriod(cpId, batchId, 'PRD-TIDAK-TAYANG', 0, null);
    await insertSkuPeriod(cpId, batchId, 'PRD-NO-DATA', 200, null);     // pengunjung ada, pesanan tak terpanen

    await klasifikasiUlangKuadranSkuShopee(sql, cpId, '2026-07-01');

    expect(await bacaKuadran(cpId)).toEqual({
      'PRD-BINTANG': 'bintang', 'PRD-BOCOR': 'bocor_traffic', 'PRD-GEM': 'hidden_gem',
      'PRD-TIDUR': 'tidur', 'PRD-TIDAK-TAYANG': 'tidak_tayang', 'PRD-NO-DATA': 'no_data',
    });
  });

  it('memakai `pengunjung`, BUKAN `impresi` — dua kolom trafik yang tidak boleh saling menggantikan', async () => {
    const { cpId, batchId } = await fixture();
    // 1.000 pengunjung / 60 pesanan = CR 6% ⇒ bintang. `impresi` diisi angka
    // 42× lebih besar (rasio nyata Fim Motor); kalau ia yang terbaca, CR jatuh
    // ke 0,14% dan barisnya jadi bocor_traffic.
    await sql`
      insert into pdt_fact_sku_period
        (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, pengunjung, impresi, pesanan)
      values (null, ${cpId}, 'PRD-1', '2026-07-01'::date, 'siap_dikirim', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, 1000, 42000, 60)`;

    await klasifikasiUlangKuadranSkuShopee(sql, cpId, '2026-07-01');
    expect(await bacaKuadran(cpId)).toEqual({ 'PRD-1': 'bintang' });
  });

  it('band medium dipromosikan ke high saat sumbu sebelahnya high (perilaku tiga-band Shopee)', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-MEDIUM-NAIK', 300, 18);  // trafik medium, CR 6% ⇒ bintang
    await insertSkuPeriod(cpId, batchId, 'PRD-MEDIUM-TURUN', 300, 9);  // trafik medium, CR 3% ⇒ evaluasi

    await klasifikasiUlangKuadranSkuShopee(sql, cpId, '2026-07-01');
    expect(await bacaKuadran(cpId)).toEqual({
      'PRD-MEDIUM-NAIK': 'bintang', 'PRD-MEDIUM-TURUN': 'evaluasi',
    });
  });

  it('idempotent — panggil ulang menghasilkan kuadran yang sama', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-1', 1000, 60);
    await klasifikasiUlangKuadranSkuShopee(sql, cpId, '2026-07-01');
    await klasifikasiUlangKuadranSkuShopee(sql, cpId, '2026-07-01');
    expect(await bacaKuadran(cpId)).toEqual({ 'PRD-1': 'bintang' });
  });

  it('nol baris periode ini ⇒ no-op (bukan error)', async () => {
    const { cpId } = await fixture();
    await expect(klasifikasiUlangKuadranSkuShopee(sql, cpId, '2026-07-01')).resolves.toBeUndefined();
  });

  it('baris di LUAR periode/basis target TIDAK tersentuh — basis `dibuat` lahir dari berkas yang sama', async () => {
    const { cpId, batchId } = await fixture();
    await insertSkuPeriod(cpId, batchId, 'PRD-JULI', 1000, 60);
    await insertSkuPeriod(cpId, batchId, 'PRD-DIBUAT', 1000, 60, 'dibuat');
    await insertSkuPeriod(cpId, batchId, 'PRD-AGUSTUS', 1000, 60, 'siap_dikirim', '2026-08-01');

    await klasifikasiUlangKuadranSkuShopee(sql, cpId, '2026-07-01');
    const semua = await bacaKuadran(cpId);
    expect(semua['PRD-JULI']).toBe('bintang');
    expect(semua['PRD-DIBUAT']).toBeNull();
    expect(semua['PRD-AGUSTUS']).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rakitInputSkorShopee + hitungSkorShopee (sesi 34 lanjutan, G2-01 Shopee) —
// padanan blok TikTok di atas. Pemetaan sumber pdt_fact_ads ↔ kategori mesin
// lama (dan pengecualian shopee_ads_live dari agregat CTR) diverifikasi dari
// `report/shopee/detect.ts`/`metrik.ts` — lihat docblock `rakitInputSkorShopee`
// (`pdt.ts`) dan `docs/DECISIONS.md` untuk rincian lengkap.
// ---------------------------------------------------------------------------
describeDb('rakitInputSkorShopee (sesi 34 lanjutan) — agregasi pdt_fact_* → PdtSkorInputShopee', () => {
  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function insertAdsShopee(
    batchId: number, cpId: number, sumber: string, kampanyeId: string,
    biaya: number, gmv: number | null, klik: number | null, tayangan: number | null,
  ): Promise<void> {
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tujuan)
      values (${cpId}, ${sumber}, ${kampanyeId}, '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${biaya}, ${gmv}, ${klik}, ${tayangan}, 'lower')`;
  }

  async function insertDibuat(
    batchId: number, cpId: number, tanggal: string, pesanan: number, pengunjung: number | null,
    pesananDibatalkan: number | null = null,
  ): Promise<void> {
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pesanan_dibatalkan)
      values (${cpId}, ${tanggal}::date, 'dibuat', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, ${pesanan}, ${pengunjung}, ${pesananDibatalkan})`;
  }

  async function insertLiveContent(batchId: number, cpId: number, contentId: string): Promise<void> {
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv)
      values (${cpId}, ${contentId}, '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', true, 0)`;
  }

  async function insertPdtFile(batchId: number, modulKode: string): Promise<void> {
    await sql`
      insert into pdt_file (batch_id, modul_kode, nama_entri, sha256, bytes, baris_header, deteksi_oleh, kolom_dipanen, parse_status, baris_terparse)
      values (${batchId}, ${modulKode}, 'test.xlsx', 'deadbeef', 100, 1, 'tanda_tangan', 1, 'ok', 1)`;
  }

  it('seluruh lima input null bila nol baris fakta di periode ini (toko baru, belum ada batch)', async () => {
    const { cpId } = await fixture();
    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil).toEqual({ ads: null, dibuat: null, produk: null, live: null, kesehatan: null });
  });

  it('Ads: spend/omzet menjumlah SELURUH TIGA sumber (cpc+search+live), CTR HANYA dari cpc+search (live dikecualikan)', async () => {
    const { cpId, batchId } = await fixture();
    await insertAdsShopee(batchId, cpId, 'shopee_ads_cpc', 'K1', 100_000, 500_000, 200, 10_000);
    await insertAdsShopee(batchId, cpId, 'shopee_ads_search', 'K2', 50_000, 200_000, 50, 2_000);
    await insertAdsShopee(batchId, cpId, 'shopee_ads_live', 'K3', 30_000, 90_000, null, 5_000);
    // sumber DI LUAR whitelist Shopee (TikTok) harus DIABAIKAN.
    await insertAdsShopee(batchId, cpId, 'tt_ads_product', 'K9', 999_999, 999_999, 999, 999);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.ads?.spend).toBe(180_000);
    expect(hasil.ads?.omzet).toBe(790_000);
    // ctr = (200+50) / (10_000+2_000) — tayangan/klik shopee_ads_live (5_000, null) TIDAK ikut
    expect(hasil.ads?.ctr).toBeCloseTo(250 / 12_000, 10);
  });

  it('Ads: omzet null bila SEMUA baris omzet(gmv) tidak diketahui (bukan omzet 0 sungguhan)', async () => {
    const { cpId, batchId } = await fixture();
    await insertAdsShopee(batchId, cpId, 'shopee_ads_cpc', 'K1', 100_000, null, 200, 10_000);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.ads?.spend).toBe(100_000);
    expect(hasil.ads?.omzet).toBeNull();
  });

  it('Ads: ctr null bila tayangan cpc+search nol/tidak ada (hanya ada baris live)', async () => {
    const { cpId, batchId } = await fixture();
    await insertAdsShopee(batchId, cpId, 'shopee_ads_live', 'K1', 30_000, 90_000, null, 5_000);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.ads?.ctr).toBeNull();
  });

  it('dibuat: cr = Σpesanan/Σpengunjung, 0 bila pengunjung nol (data ADA, bukan data hilang)', async () => {
    const { cpId, batchId } = await fixture();
    await insertDibuat(batchId, cpId, '2026-07-05', 40, 2_000);
    await insertDibuat(batchId, cpId, '2026-07-20', 20, 1_000);
    // di luar periode Juli — TIDAK boleh ikut terhitung
    await insertDibuat(batchId, cpId, '2026-08-01', 999, 999);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.dibuat).toEqual({ cr: 60 / 3_000, repeatRate: null, cancelRate: null });
  });

  it('dibuat: pengunjung nol ⇒ cr 0 (bukan null)', async () => {
    const { cpId, batchId } = await fixture();
    await insertDibuat(batchId, cpId, '2026-07-05', 0, 0);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.dibuat?.cr).toBe(0);
  });

  it('dibuat: cancelRate = Σpesanan_dibatalkan/Σpesanan (ratio-of-sums, G2-01-SHOPEE-CANCEL-REPEAT-RATE), repeatRate TETAP null (ditunda sengaja)', async () => {
    const { cpId, batchId } = await fixture();
    await insertDibuat(batchId, cpId, '2026-07-05', 40, 2_000, 4);
    await insertDibuat(batchId, cpId, '2026-07-20', 20, 1_000, 2);
    // di luar periode Juli — TIDAK boleh ikut terhitung
    await insertDibuat(batchId, cpId, '2026-08-01', 999, 999, 999);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.dibuat?.cancelRate).toBe(6 / 60);
    expect(hasil.dibuat?.repeatRate).toBeNull();
  });

  it('dibuat: cancelRate null bila NOL baris membawa kolom sumbernya (berkas lama sebelum kolom dipanen — bukan nol pembatalan sungguhan)', async () => {
    const { cpId, batchId } = await fixture();
    await insertDibuat(batchId, cpId, '2026-07-05', 40, 2_000); // pesananDibatalkan default null

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.dibuat?.cancelRate).toBeNull();
  });

  it('dibuat: basis SIAP DIKIRIM/DIBAYAR (pesanan_dibatalkan mungkin terisi juga) TIDAK ikut cancelRate — hanya basis dibuat', async () => {
    const { cpId, batchId } = await fixture();
    await insertDibuat(batchId, cpId, '2026-07-05', 40, 2_000, 4);
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pesanan_dibatalkan)
      values (${cpId}, '2026-07-05'::date, 'siap_dikirim', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, 999, 999)`;

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.dibuat?.cancelRate).toBe(4 / 40); // BUKAN tercampur dengan baris siap_dikirim
  });

  it('produk: SELALU null (kuadran belum punya penulis, Open G2-01-KUADRAN-SKU)', async () => {
    const { cpId, batchId } = await fixture();
    await insertAdsShopee(batchId, cpId, 'shopee_ads_cpc', 'K1', 10_000, 20_000, 5, 100);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.produk).toBeNull();
  });

  it('kesehatan: null bila modul shopee_kesehatan TIDAK PERNAH terdeteksi di batch manapun (meski dimensi lain terisi)', async () => {
    const { cpId, batchId } = await fixture();
    await insertAdsShopee(batchId, cpId, 'shopee_ads_cpc', 'K1', 10_000, 20_000, 5, 100);

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.kesehatan).toBeNull();
  });

  it('kesehatan (G2-01-SHOPEE-KESEHATAN-WRITER): diunggah, toko bersih (nol baris penalti) ⇒ poinTotal=0 (BUKAN null — beda dari "tidak pernah diunggah")', async () => {
    const { cpId, batchId } = await fixture();
    await insertPdtFile(batchId, 'shopee_kesehatan');

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.kesehatan).toEqual({ poinTotal: 0 });
  });

  it('kesehatan: diunggah dengan penalti ⇒ poinTotal = Σ poin seluruh baris periode ini', async () => {
    const { cpId, batchId } = await fixture();
    await insertPdtFile(batchId, 'shopee_kesehatan');
    await sql`
      insert into pdt_fact_kesehatan_penalti (client_platform_id, periode, batch_id, parser_versi, poin, deskripsi, durasi)
      values (${cpId}, '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 2, 'Pelanggaran A', '30 hari')`;
    await sql`
      insert into pdt_fact_kesehatan_penalti (client_platform_id, periode, batch_id, parser_versi, poin, deskripsi, durasi)
      values (${cpId}, '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 1, 'Pelanggaran B', '7 hari')`;
    // periode LAIN — TIDAK boleh ikut terhitung
    await sql`
      insert into pdt_fact_kesehatan_penalti (client_platform_id, periode, batch_id, parser_versi, poin, deskripsi, durasi)
      values (${cpId}, '2026-08-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 999, 'Periode lain', '999 hari')`;

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.kesehatan).toEqual({ poinTotal: 3 });
  });

  it('live: modul shopee_live TIDAK PERNAH terdeteksi di batch manapun ⇒ null (meski ada baris pdt_fact_content)', async () => {
    const { cpId, batchId } = await fixture();
    await insertLiveContent(batchId, cpId, 'L1');

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.live).toBeNull();
  });

  it('live: modul shopee_live terdeteksi di batch yang periodenya mencakup periode ini ⇒ diunggah=true + sesi dihitung', async () => {
    const { cpId, batchId } = await fixture();
    await insertPdtFile(batchId, 'shopee_live');
    await insertLiveContent(batchId, cpId, 'L1');
    await insertLiveContent(batchId, cpId, 'L2');

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.live).toEqual({ diunggah: true, sesi: 2 });
  });

  it('live: diunggah=true tapi nol baris pdt_fact_content ⇒ sesi=0 (bukan null — beda dari "tidak pernah diunggah")', async () => {
    const { cpId, batchId } = await fixture();
    await insertPdtFile(batchId, 'shopee_live');

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.live).toEqual({ diunggah: true, sesi: 0 });
  });

  it('live: batch berstatus ditolak TIDAK dihitung sebagai diunggah', async () => {
    const { cpId, batchId } = await fixture();
    await sql`update pdt_upload_batch set status = 'ditolak', alasan_ditolak = 'tes' where id = ${batchId}`;
    await insertPdtFile(batchId, 'shopee_live');

    const hasil = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.live).toBeNull();
  });

  it('periode selain awal bulan (bukan YYYY-MM-01) ⇒ ValidationError', async () => {
    const { cpId } = await fixture();
    await expect(rakitInputSkorShopee(sql, cpId, '2026-07-15')).rejects.toThrow(ValidationError);
  });
});

describeDb('hitungSkorShopee (sesi 34 lanjutan) — jalur lengkap fakta→skor, nol benchmark (asimetri asli mesin produksi)', () => {
  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('merakit fakta + computeSkorShopee — total cocok hitungan langsung dari input yang SAMA, nol benchmarkVersi dikembalikan', async () => {
    const { cpId, batchId } = await fixture();
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tujuan)
      values (${cpId}, 'shopee_ads_cpc', 'K1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 100000, 800000, 200, 10000, 'lower')`;

    const hasilWrapper = await hitungSkorShopee(sql, cpId, '2026-07-01');
    expect('benchmarkVersi' in hasilWrapper).toBe(false);
    const { hasil } = hasilWrapper;

    const inputLangsung = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    const harapan = pdtCore.computeSkorShopee(inputLangsung);
    expect(hasil).toEqual(harapan);
    // Hanya dimensi ROAS & Channel + Traffic Quality yang punya data ads (dibuat masih kosong).
    expect(hasil.dimensi.find((d) => d.kode === 'roas_channel')?.disertakan).toBe(true);
  });

  it('nol baris fakta sama sekali ⇒ total & label null (Rule 12/aturan rumah #7)', async () => {
    const { cpId } = await fixture();
    const { hasil } = await hitungSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.total).toBeNull();
    expect(hasil.label).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok + rakitLaporanShopee (sesi 34 lanjutan, payload laporan
// v1) — basis KPI ringkas per platform: TikTok = basis `'net'` GMV KOTOR +
// CVR pembeli (keputusan pemilik 2026-11-11, ikut dasbor TikTok — menggantikan
// PRD Rule 15 "GMV−refund"), Shopee = basis `'siap_dikirim'` (Rule 16,
// "Basis default untuk laporan klien Shopee"). Lihat docblock
// `packages/core/src/pdt/laporan.ts` untuk cakupan v1 (KPI ringkas + skor
// SAJA — sebelas bagian mesin lama lainnya di luar cakupan, keputusan
// pemilik).
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok (sesi 34 lanjutan) — KPI basis net, GMV kotor + CVR pembeli (keputusan pemilik 2026-11-11) + hitungSkorTiktok', () => {
  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', 'SHOP-ZPDT-3');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('KPI = Σgmv KOTOR (refund TIDAK dikurangi), cvr = Σpembeli/Σpengunjung — sama dengan dasbor TikTok; skor+benchmarkVersi dari hitungSkorTiktok', async () => {
    const { cpId, batchId } = await fixture();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, refund, pesanan, pembeli, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'net', 'tiktok', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 1_000_000, 50_000, 40, 30, 2_000)`;
    // basis lain (SIAP DIKIRIM tidak relevan TikTok) sengaja TIDAK disisipkan — hanya 'net' yang dibaca.

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.schema).toBe('cdps.pdt.laporan.tiktok.v1');
    expect(hasil.platform).toBe('tiktok');
    expect(hasil.clientPlatformId).toBe(cpId);
    expect(hasil.periodeAwalBulan).toBe('2026-07-01');
    // barangPerPengunjung/kedalaman null: fixture tidak mengisi produk_diklik, dan
    // kolom yang absen TIDAK boleh dibaca sebagai 0 (Rule 12).
    expect(hasil.kpi).toEqual({
      gmv: 1_000_000,
      pesanan: 40,
      pengunjung: 2_000,
      cvr: 0.015,
      barangPerPengunjung: null,
      kedalaman: null,
    });
    expect(hasil.benchmarkVersi).toBe(2); // versi 2 (G2-01-KUADRAN-SKU langkah 2, migrasi 20261104010000) sekarang aktif tertinggi

    const skorLangsung = await hitungSkorTiktok(sql, cpId, '2026-07-01');
    expect(hasil.skor).toEqual(skorLangsung.hasil);
    // "insight" (nol query baru — dirangkai dari bagian yang sudah dibangun di atas + benchTiktok yang SAMA dipakai hitungSkorTiktok).
    expect(hasil.insight.ringkasan).toContain('GMV Rp. 1.000.000,00 dari 40 pesanan');
    // Σ titik harian === kpi.gmv — tren harian ikut GMV kotor, dan CVR hariannya ikut pembeli.
    expect(hasil.harian?.titik).toEqual([{ tanggal: '2026-07-05', gmv: 1_000_000, pesanan: 40, pengunjung: 2_000, cvr: 0.015 }]);
    expect(hasil.insight.indikator.some((i) => i.nama === 'Target ROAS Iklan (GMV Max)')).toBe(true);
  });

  it('nol baris basis net ⇒ kpi seluruhnya null (BUKAN 0), insight tetap terisi (ringkasan generik, poin kosong)', async () => {
    const { cpId } = await fixture();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.kpi).toEqual({
      gmv: null,
      pesanan: null,
      pengunjung: null,
      cvr: null,
      barangPerPengunjung: null,
      kedalaman: null,
    });
    expect(hasil.insight.ringkasan).toBe('Belum ada data GMV untuk periode ini.');
    expect(hasil.insight.poin).toEqual([]);
  });

  it('periode selain awal bulan ⇒ ValidationError', async () => {
    const { cpId } = await fixture();
    await expect(rakitLaporanTiktok(sql, cpId, '2026-07-15')).rejects.toThrow(ValidationError);
  });
});

describeDb('rakitLaporanShopee (sesi 34 lanjutan) — KPI basis siap_dikirim (Rule 16) + hitungSkorShopee', () => {
  async function fixture(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('KPI = Σgmv basis siap_dikirim TANPA net-refund, cvr = Σpembeli/Σpengunjung (sama TikTok, keputusan pemilik 2026-11-11); skor dari hitungSkorShopee, nol benchmarkVersi', async () => {
    const { cpId, batchId } = await fixture();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, refund, pesanan, pembeli, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'siap_dikirim', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 800_000, 50_000, 20, 16, 1_000)`;
    // basis 'dibuat' (dipakai rakitInputSkorShopee, BUKAN KPI laporan) disisipkan angka BEDA
    // untuk membuktikan KPI laporan tidak ikut membaca basis ini.
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'dibuat', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 999_999, 999, 999)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.schema).toBe('cdps.pdt.laporan.shopee.v1');
    expect(hasil.platform).toBe('shopee');
    // GMV TIDAK dikurangi refund — 800_000 apa adanya. CVR = pembeli (16) ÷ pengunjung (1.000),
    // BUKAN pesanan (20 ⇒ 2,00%).
    expect(hasil.kpi).toEqual({
      gmv: 800_000,
      pesanan: 20,
      pengunjung: 1_000,
      cvr: 0.016,
      barangPerPengunjung: null,
      kedalaman: null,
    });
    expect('benchmarkVersi' in hasil).toBe(false);

    const skorLangsung = await hitungSkorShopee(sql, cpId, '2026-07-01');
    expect(hasil.skor).toEqual(skorLangsung.hasil);
    // "insight" Shopee: nol benchTiktok (asimetri asli) ⇒ nol indikator ber-bench, ringkasan tetap terisi.
    expect(hasil.insight.ringkasan).toContain('GMV Rp. 800.000,00 dari 20 pesanan');
    expect(hasil.insight.indikator.some((i) => i.nama === 'Target ROAS Iklan (GMV Max)')).toBe(false);
    // Tren harian Shopee ikut definisi yang sama.
    expect(hasil.harian?.titik).toEqual([{ tanggal: '2026-07-05', gmv: 800_000, pesanan: 20, pengunjung: 1_000, cvr: 0.016 }]);
  });

  it('rakitan PERTAMA sudah membaca kuadran yang baru ditulis hitungSkorShopee (bukan kuadran lama/null)', async () => {
    const { cpId, batchId } = await fixture();
    // Kuadran belum pernah ditulis (null). Sebelum perbaikan, `bacaProdukShopee`
    // berjalan di Promise.all yang sama dengan `hitungSkorShopee` (penulis
    // kuadran), sehingga rakitan pertama bisa membaca null — cermin TikTok yang
    // sudah membaca produk SESUDAH Promise.all.
    await sql`
      insert into pdt_fact_sku_period
        (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, pengunjung, pesanan)
      values
        (null, ${cpId}, 'PRD-BINTANG', '2026-07-01'::date, 'siap_dikirim', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 500000, 1000, 60),
        (null, ${cpId}, 'PRD-BOCOR', '2026-07-01'::date, 'siap_dikirim', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 100000, 1000, 10)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.produk?.distribusi?.bintang.jumlah).toBe(1);
    expect(hasil.produk?.distribusi?.bocor_traffic.jumlah).toBe(1);
    expect(hasil.produk?.topAksi.map((x) => [x.platformProductId, x.kuadran])).toEqual([
      ['PRD-BINTANG', 'bintang'], ['PRD-BOCOR', 'bocor_traffic'],
    ]);
  });

  it('nol baris basis siap_dikirim ⇒ kpi seluruhnya null (BUKAN 0), insight tetap terisi', async () => {
    const { cpId } = await fixture();
    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.kpi).toEqual({
      gmv: null,
      pesanan: null,
      pengunjung: null,
      cvr: null,
      barangPerPengunjung: null,
      kedalaman: null,
    });
    expect(hasil.insight.ringkasan).toBe('Belum ada data GMV untuk periode ini.');
  });

  it('periode selain awal bulan ⇒ ValidationError', async () => {
    const { cpId } = await fixture();
    await expect(rakitLaporanShopee(sql, cpId, '2026-07-15')).rejects.toThrow(ValidationError);
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok/Shopee — bagian "kanal" (G2-01 lanjutan, keputusan
// pemilik via `AskUserQuestion` 2026-09-16). TikTok penuh (Live/Video/Kartu
// dari pdt_fact_content + pdt_fact_shop_daily basis 'net'); Shopee SELALU
// `lengkap: false` (shopee_ads + affiliate saja, empat sumber legacy lain
// nol penulis fakta).
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok/Shopee — bagian "kanal" (2026-09-16)', () => {
  async function fixtureTiktok(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function fixtureShopee(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('TikTok: live+video dari pdt_fact_content (toko+afiliasi digabung), kartu = sisa dari gmv gross basis net', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'net', 'tiktok', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 10_000_000, 100, 5_000)`;
    // live: satu baris toko (is_akun_toko=true) + satu baris afiliasi (is_akun_toko=false) — kanal menjumlah KEDUANYA.
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv)
      values (${cpId}, 'live-toko-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', true, 3_000_000),
             (${cpId}, 'live-aff-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', false, 1_000_000),
             (${cpId}, 'video-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'video', true, 3_500_000)`;

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.kanal).toEqual({
      gmvTotal: 10_000_000,
      items: [
        { kode: 'live', label: 'LIVE', gmv: 4_000_000, persen: 0.4 },
        { kode: 'video', label: 'Video', gmv: 3_500_000, persen: 0.35 },
        { kode: 'kartu', label: 'Kartu Produk / Shop Tab', gmv: 2_500_000, persen: 0.25 },
      ],
      lengkap: true,
    });
  });

  it('TikTok: nol baris pdt_fact_content ⇒ live/video/kartu semua null (tidak diketahui, BUKAN nol), gmvTotal tetap terisi', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'net', 'tiktok', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 10_000_000, 100, 5_000)`;

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.kanal.gmvTotal).toBe(10_000_000);
    expect(hasil.kanal.items.every((i) => i.gmv === null && i.persen === null)).toBe(true);
    expect(hasil.kanal.lengkap).toBe(true);
  });

  it('TikTok: nol baris basis net ⇒ kanal seluruhnya kosong (sama pola kpi null)', async () => {
    const { cpId } = await fixtureTiktok();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.kanal).toEqual({ gmvTotal: null, items: [], lengkap: true });
  });

  it('Shopee: shopee_ads (pdt_fact_ads) + affiliate (pdt_fact_creator_period), gmvTotal dari basis DIBUAT (bukan siap_dikirim), SELALU lengkap:false', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'dibuat', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 8_000_000, 80, 4_000)`;
    // basis 'siap_dikirim' (dipakai KPI laporan, BUKAN kanal) angka BEDA — membuktikan kanal tidak ikut membaca basis ini.
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'siap_dikirim', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 999_999, 999, 999)`;
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${cpId}, 'shopee_ads_cpc', 'kmp-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 100_000, 1_000_000, 'lower'),
             (${cpId}, 'shopee_ads_search', 'kmp-2', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 50_000, 600_000, 'lower')`;
    await sql`
      insert into pdt_fact_creator_period (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv)
      values (${cpId}, 'kreator-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 800_000)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.kanal).toEqual({
      gmvTotal: 8_000_000,
      items: [
        { kode: 'shopee_ads', label: 'Shopee Ads', gmv: 1_600_000, persen: 0.2 },
        { kode: 'affiliate', label: 'Affiliate', gmv: 800_000, persen: 0.1 },
        // 2026-11-12 — nol baris meta_ads / pdt_fact_video_periode ⇒ tidak diketahui, bukan 0.
        { kode: 'meta_cpas', label: 'Meta CPAS', gmv: null, persen: null },
        { kode: 'shopee_video', label: 'Shopee Video', gmv: null, persen: null },
      ],
      lengkap: false,
    });
  });

  it('Shopee: nol baris pdt_fact_ads/pdt_fact_creator_period ⇒ kedua item null, lengkap TETAP false', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'dibuat', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 8_000_000, 80, 4_000)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.kanal.gmvTotal).toBe(8_000_000);
    expect(hasil.kanal.items.every((i) => i.gmv === null && i.persen === null)).toBe(true);
    expect(hasil.kanal.lengkap).toBe(false);
  });

  it('Shopee: nol baris basis dibuat ⇒ kanal seluruhnya kosong, lengkap TETAP false', async () => {
    const { cpId } = await fixtureShopee();
    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.kanal).toEqual({ gmvTotal: null, items: [], lengkap: false });
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok/Shopee — bagian "live" (G2-01 lanjutan, keputusan
// pemilik via `AskUserQuestion` 2026-09-16). SATU query dipakai kedua
// platform (`pdt.bacaLive` di domain) — nol asimetri platform, TAPI
// `jam` SELALU null untuk Shopee (kolom `durasi_detik` kosong permanen di
// penulis `shopee_live`, beda dari `tt_live` yang mengisinya).
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok/Shopee — bagian "live" (2026-09-16)', () => {
  async function fixtureTiktok(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function fixtureShopee(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('TikTok: durasi_detik terisi (tt_live) ⇒ sesi/gmv/vv/jam semua terhitung', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv, vv, durasi_detik)
      values (${cpId}, 'live-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', true, 2_000_000, 5_000, 14_400),
             (${cpId}, 'live-2', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', true, 2_000_000, 5_000, 14_400)`;

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.live).toEqual({ sesi: 2, gmv: 4_000_000, vv: 10_000, jam: 8, gmvPerSesi: 2_000_000, gmvPerJam: 500_000 });
  });

  it('Shopee: durasi_detik kosong permanen (shopee_live) ⇒ jam/gmvPerJam null, sesi/gmv/vv/gmvPerSesi TETAP terhitung', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv, vv)
      values (${cpId}, 'live-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', true, 2_000_000, 5_000),
             (${cpId}, 'live-2', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', true, 2_000_000, 5_000)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.live).toEqual({ sesi: 2, gmv: 4_000_000, vv: 10_000, jam: null, gmvPerSesi: 2_000_000, gmvPerJam: null });
  });

  it('nol baris pdt_fact_content jenis live ⇒ live null (BUKAN sesi:0)', async () => {
    const { cpId } = await fixtureTiktok();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.live).toBeNull();
  });

  it('baris jenis video TIDAK ikut terhitung ke live', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv, vv)
      values (${cpId}, 'video-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'video', true, 9_999_999, 9_999)`;
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.live).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok/Shopee — bagian "video" (G2-01 lanjutan, keputusan
// pemilik via `AskUserQuestion` 2026-09-16, KEEMPAT: TikTok-only). SATU
// query dipakai kedua platform (`pdt.bacaVideo` di domain) — platform-
// agnostic, TAPI Shopee di dunia nyata SELALU `null` karena `shopee_video`
// nol penulis fakta ke `pdt_fact_content` (bukan filter platform eksplisit
// di query). Tes Shopee di bawah insert baris MENTAH langsung (bypass
// `commitUploadBatch`, tidak ada jalur nyata yang menulisnya hari ini) —
// membuktikan query TIDAK diam-diam menyaring platform, murni nol baris
// di produksi yang membuat Shopee selalu kosong.
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok/Shopee — bagian "video" (2026-09-16)', () => {
  async function fixtureTiktok(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function fixtureShopee(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('TikTok: vv/likes/dibagikan/klik_produk/gmv terisi (tt_video, toko+afiliasi) ⇒ semua terhitung, gmvPerVideo+vvPerVideo terhitung', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv, vv, likes, dibagikan, klik_produk)
      values (${cpId}, 'video-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'video', true, 3_000_000, 50_000, 2_000, 100, 400),
             (${cpId}, 'video-2', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'video', false, 2_000_000, 50_000, 2_000, 100, 400)`;

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.video).toEqual({
      total: 2, gmv: 5_000_000, vv: 100_000, likes: 4_000, dibagikan: 200, klikProduk: 800,
      gmvPerVideo: 2_500_000, vvPerVideo: 50_000,
    });
  });

  it('nol baris pdt_fact_content jenis video ⇒ video null (BUKAN total:0) — cermin realita Shopee hari ini (shopee_video nol penulis)', async () => {
    const { cpId } = await fixtureTiktok();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.video).toBeNull();
  });

  it('Shopee: baris mentah (bypass writer, membuktikan query platform-agnostic) ⇒ tetap terhitung persis sama seperti TikTok', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv, vv)
      values (${cpId}, 'video-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'video', true, 1_000_000, 20_000)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.video).toEqual({
      total: 1, gmv: 1_000_000, vv: 20_000, likes: null, dibagikan: null, klikProduk: null,
      gmvPerVideo: 1_000_000, vvPerVideo: 20_000,
    });
  });

  it('baris jenis live TIDAK ikut terhitung ke video', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi, jenis, is_akun_toko, gmv, vv)
      values (${cpId}, 'live-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 'live', true, 9_999_999, 9_999)`;
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.video).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok/Shopee — bagian "iklan" (G2-01 lanjutan, keputusan
// pemilik via `AskUserQuestion` 2026-09-16, KELIMA — dibangun setelah PR
// #413 menutup gap `tt_ads_product`/`tt_ads_live`). KEDUA platform dibangun
// sekaligus, TAPI TIDAK simetris: TikTok SELALU `lengkap: true` (dua sumber
// asli, keduanya sudah punya penulis fakta), Shopee SELALU `lengkap: false`
// (`ads_banner` legacy tidak pernah punya modul PDT).
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok/Shopee — bagian "iklan" (2026-09-16)', () => {
  async function fixtureTiktok(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function fixtureShopee(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('TikTok: tt_ads_product+tt_ads_live keduanya terisi ⇒ dua item, total dijumlah, roas diturunkan, lengkap:true', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${cpId}, 'tt_ads_product', 'CAM-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 100_000, 400_000, 'lower'),
             (${cpId}, 'tt_ads_live', 'CAM-2', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 200_000, 1_000_000, 'lower')`;

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.iklan).toEqual({
      biaya: 300_000,
      gmv: 1_400_000,
      roas: 4.67,
      items: [
        { kode: 'tt_ads_product', label: 'Iklan Produk', biaya: 100_000, gmv: 400_000, roas: 4 },
        { kode: 'tt_ads_live', label: 'Iklan Live', biaya: 200_000, gmv: 1_000_000, roas: 5 },
      ],
      lengkap: true,
    });
  });

  it('TikTok: nol baris pdt_fact_ads sumber tt_ads_* ⇒ iklan null (BUKAN objek kosong)', async () => {
    const { cpId } = await fixtureTiktok();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.iklan).toBeNull();
  });

  it('TikTok: sumber shopee_ads_* di client_platform_id yang sama TIDAK ikut terhitung', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${cpId}, 'shopee_ads_cpc', 'CAM-X', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 999_999, 999_999, 'lower')`;
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.iklan).toBeNull();
  });

  it('Shopee: cpc+search+live terisi ⇒ empat kategori dasbor Shopee, total dijumlah, SELALU lengkap:false', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${cpId}, 'shopee_ads_cpc', 'kmp-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 100_000, 300_000, 'lower'),
             (${cpId}, 'shopee_ads_search', 'kmp-2', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 50_000, 100_000, 'lower'),
             (${cpId}, 'shopee_ads_live', 'kmp-3', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 200_000, 1_000_000, 'lower')`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.iklan?.lengkap).toBe(false);
    expect(hasil.iklan?.biaya).toBe(350_000);
    expect(hasil.iklan?.gmv).toBe(1_400_000);
    expect(hasil.iklan?.items.map((i) => [i.kode, i.label, i.biaya])).toEqual([
      ['shopee_shop_gmv_max', 'Shop GMV Max', null],
      ['shopee_iklan_produk', 'Iklan Produk', 100_000],
      ['shopee_iklan_toko', 'Iklan Toko', 50_000],
      ['shopee_iklan_live', 'Iklan Live', 200_000],
    ]);
  });

  it('Shopee (bug Ibnu 2026-11-16): berkas Keseluruhan + per-jenis ⇒ Shop GMV Max/Iklan Produk terpisah, TANPA dobel hitung di iklan, kampanye, dan skor', async () => {
    const { cpId, batchId } = await fixtureShopee();
    const v = pdtCore.PDT_PARSER_VERSI;
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, klik, tayangan, tipe_kampanye_sumber, tujuan)
      values (${cpId}, 'shopee_ads_cpc', 'Shop GMV Max', '2026-07-01'::date, ${batchId}, ${v}, 20_000, 140_000, 200, 6_000, 'Iklan Produk Otomatis', 'lower'),
             (${cpId}, 'shopee_ads_cpc', 'Grup 1', '2026-07-01'::date, ${batchId}, ${v}, 100_000, 800_000, 1_000, 30_000, 'GMV Max ROAS', 'lower'),
             (${cpId}, 'shopee_ads_cpc', 'Iklan Toko Merek', '2026-07-01'::date, ${batchId}, ${v}, 2_000, 18_000, 40, 1_500, 'Bidding Manual', 'lower'),
             (${cpId}, 'shopee_ads_cpc', 'Live Toko', '2026-07-01'::date, ${batchId}, ${v}, 1_500, 4_500, null, null, 'Live GMV Max ROAS', 'lower'),
             (${cpId}, 'shopee_ads_search', 'Iklan Toko Merek :: Semua', '2026-07-01'::date, ${batchId}, ${v}, 2_000, 18_000, 40, 1_500, 'Bidding Manual', 'lower'),
             (${cpId}, 'shopee_ads_live', '462861820', '2026-07-01'::date, ${batchId}, ${v}, 1_500, 4_500, null, 600, 'Tingkatkan Jumlah Penonton', 'lower')`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    // Duplikat "Iklan Toko Merek" & "Live Toko" di berkas Keseluruhan tidak ikut dijumlah.
    expect(hasil.iklan?.biaya).toBe(20_000 + 100_000 + 2_000 + 1_500);
    expect(hasil.iklan?.gmv).toBe(140_000 + 800_000 + 18_000 + 4_500);
    expect(hasil.iklan?.items.map((i) => [i.label, i.biaya, i.gmv, i.roas])).toEqual([
      ['Shop GMV Max', 20_000, 140_000, 7],
      ['Iklan Produk', 100_000, 800_000, 8],
      ['Iklan Toko', 2_000, 18_000, 9],
      ['Iklan Live', 1_500, 4_500, 3],
    ]);
    expect(hasil.kampanye?.totalKampanye).toBe(4);
    expect(hasil.kampanye?.top.map((k) => [k.kampanyeId, k.label])).toEqual([
      ['Grup 1', 'Iklan Produk'],
      ['Shop GMV Max', 'Shop GMV Max'],
      ['Iklan Toko Merek :: Semua', 'Iklan Toko'],
      ['462861820', 'Iklan Live'],
    ]);
    const skorInput = await rakitInputSkorShopee(sql, cpId, '2026-07-01');
    expect(skorInput.ads?.spend).toBe(123_500);
    expect(skorInput.ads?.omzet).toBe(962_500);
    expect(skorInput.ads?.ctr).toBeCloseTo((200 + 1_000 + 40) / (6_000 + 30_000 + 1_500), 10);
  });

  it('Shopee: nol baris pdt_fact_ads sumber shopee_ads_* ⇒ iklan null', async () => {
    const { cpId } = await fixtureShopee();
    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.iklan).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok/Shopee — bagian "afiliasi" ringkasan (G2-01 lanjutan,
// keputusan pemilik via `AskUserQuestion` 2026-09-16, KEENAM). SATU query
// platform-agnostic (pola sama "live"/"video") — `jumlahLive`/`jumlahVideo`
// otomatis `null` untuk Shopee karena `shopee_ams_afiliasi` tidak pernah
// menulis kolom itu, BUKAN filter platform eksplisit.
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok/Shopee — bagian "afiliasi" (2026-09-16)', () => {
  async function fixtureTiktok(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function fixtureShopee(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('TikTok: dua kreator (satu produktif, satu nol gmv) ⇒ agregat penuh termasuk jumlahLive/jumlahVideo, aov diturunkan', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_creator_period
        (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv, pesanan_teratribusi, aov, ctor, jumlah_live, jumlah_video)
      values
        (${cpId}, 'creator-a', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 1_000_000, 25, 999_999, 0.5, 5, 8),
        (${cpId}, 'creator-b', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, 0, 0, 0, 1, 2)`;

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.afiliasi).toEqual({
      totalKreator: 2, produktif: 1, gmv: 1_000_000, pesanan: 25, aov: 40_000, jumlahLive: 6, jumlahVideo: 10,
      komisi: null, roiKomisi: null, kontribusi: null, // 2026-11-12: TikTok tidak menulis komisi; nol baris toko ⇒ kontribusi null
    });
  });

  it('TikTok: nol baris pdt_fact_creator_period ⇒ afiliasi null (BUKAN objek kosong)', async () => {
    const { cpId } = await fixtureTiktok();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.afiliasi).toBeNull();
  });

  it('Shopee: satu kreator produktif, jumlahLive/jumlahVideo null (shopee_ams_afiliasi tidak pernah menulisnya)', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_creator_period
        (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv, pesanan_teratribusi)
      values (${cpId}, 'creator-shp', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 150_000, 3)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.afiliasi).toEqual({
      totalKreator: 1, produktif: 1, gmv: 150_000, pesanan: 3, aov: 50_000, jumlahLive: null, jumlahVideo: null,
      komisi: null, roiKomisi: null, kontribusi: null, // 2026-11-12: baris tanpa komisi ⇒ null (tidak diketahui)
    });
  });

  it('Shopee: nol baris pdt_fact_creator_period ⇒ afiliasi null', async () => {
    const { cpId } = await fixtureShopee();
    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.afiliasi).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok/Shopee — bagian "tahap" (G2-01 lanjutan, keputusan
// pemilik via `AskUserQuestion` 2026-09-16, KETUJUH, dua ronde). TikTok-ONLY
// — Shopee SELALU `tahap: null` (mesin lama Shopee tidak punya konsep
// buyer-journey sama sekali, bukan gap data).
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok/Shopee — bagian "tahap" (2026-09-16)', () => {
  async function fixtureTiktok(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('TikTok: kpi+klik+cpa+aff_posting+tahap_fokus semuanya terisi ⇒ funnel+blok penuh sesuai yang buildable', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`update client_platforms set tahap_fokus = 'conversion' where id = ${cpId}`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, produk_diklik)
      values (${cpId}, '2026-07-05'::date, 'net', 'tiktok', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 10_000_000, 100, 5_000, 2_500)`;
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, pesanan_sku, gmv, tujuan)
      values (${cpId}, 'tt_ads_product', 'CAM-1', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 300_000, 15, 1_500_000, 'lower')`;
    await sql`
      insert into pdt_fact_creator_period (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv, pesanan_teratribusi, jumlah_live, jumlah_video)
      values (${cpId}, 'creator-a', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 500_000, 10, 2, 0),
             (${cpId}, 'creator-b', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 0, 0, 0, 0)`;

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.tahap?.fokus).toBe('conversion');
    expect(hasil.tahap?.blok.find((b) => b.kode === 'conversion')?.fokus).toBe(true);
    const klik = hasil.tahap?.funnel.find((f) => f.kode === 'klik');
    expect(klik?.nilai).toBe(2_500);
    const conv = hasil.tahap?.blok.find((b) => b.kode === 'conversion')?.metrik ?? [];
    expect(conv.find((m) => m.kode === 'roi')?.nilai).toBe(5);
    expect(conv.find((m) => m.kode === 'cpa')?.nilai).toBe(20_000);
    expect(conv.find((m) => m.kode === 'aff_produktif')?.nilai).toBe(1);
    const cons = hasil.tahap?.blok.find((b) => b.kode === 'consideration')?.metrik ?? [];
    expect(cons.find((m) => m.kode === 'aff_total')?.nilai).toBe(2);
    expect(cons.find((m) => m.kode === 'aff_posting')?.nilai).toBe(1);
  });

  it('TikTok: tahap_fokus belum diset (null) ⇒ fokus null, seluruh blok fokus:false', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'net', 'tiktok', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 1_000_000, 10, 500)`;
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.tahap?.fokus).toBeNull();
    expect(hasil.tahap?.blok.every((b) => !b.fokus)).toBe(true);
  });

  it('TikTok: nol baris pdt_fact_shop_daily basis net ⇒ tahap null (whole object, BUKAN objek ber-field null)', async () => {
    const { cpId } = await fixtureTiktok();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.tahap).toBeNull();
  });

  it('Shopee: SELALU tahap null, meski kpi/iklan/afiliasi terisi penuh (mesin lama tidak punya konsep buyer-journey)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const [{ id: batchId }] = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, produk_diklik)
      values (${cpId}, '2026-07-05'::date, 'siap_dikirim', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 8_000_000, 80, 4_000, 2_000)`;
    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.tahap).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanTiktok/Shopee — bagian "produk" (G2-01-KUADRAN-SKU lanjutan,
// keputusan pemilik via AskUserQuestion "G2-01-KUADRAN-SKU (produk)").
// `produk` HARUS dibaca SETELAH `hitungSkorTiktok` (di dalam `rakitLaporan-
// Tiktok`) menulis kolom `kuadran` — tes di sini memverifikasi hasil AKHIR
// (kuadran SUDAH terklasifikasi benchmark versi aktif seed `20261104010000`,
// `quad_klik: {good:150}`/`quad_cvr: {good:0.015}`), bukan memanggil
// `bacaProdukTiktok` langsung (fungsi privat, sengaja tidak diekspor — sama
// pola `bacaTahapTiktok`).
// ---------------------------------------------------------------------------
describeDb('rakitLaporanTiktok/Shopee — bagian "produk" (G2-01-KUADRAN-SKU lanjutan)', () => {
  async function fixtureTiktok(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  async function insertSkuPeriod(
    cpId: number, batchId: number, platformProductId: string, namaProduk: string | null,
    gmv: number, klik: number | null, ctor: number | null, pesananSku: number | null,
  ): Promise<void> {
    await sql`
      insert into pdt_fact_sku_period
        (sku_id, client_platform_id, platform_product_id, nama_produk, periode, basis, batch_id, parser_versi, gmv, klik, ctor, pesanan_sku)
      values (null, ${cpId}, ${platformProductId}, ${namaProduk}, '2026-07-01'::date, 'net', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${gmv}, ${klik}, ${ctor}, ${pesananSku})`;
  }

  it('TikTok: distribusi+topAksi terisi dari pdt_fact_sku_period, kuadran diklasifikasi ulang benchmark aktif seed', async () => {
    const { cpId, batchId } = await fixtureTiktok();
    // Bench aktif versi 2 seed (20261104010000): quad_klik.good=150, quad_cvr.good=0.015.
    await insertSkuPeriod(cpId, batchId, 'PRD-BINTANG', 'Kaos Bintang', 500_000, 200, 0.02, null); // klik tinggi + cvr tinggi
    await insertSkuPeriod(cpId, batchId, 'PRD-BOCOR', 'Kaos Bocor', 300_000, 200, 0.001, null); // klik tinggi + cvr rendah
    await insertSkuPeriod(cpId, batchId, 'PRD-TIDUR', 'Kaos Tidur', 10_000, 5, 0.9, null); // klik < KLIK_MIN_UJI

    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.produk?.distribusi?.bintang).toEqual({ jumlah: 1, gmv: 500_000 });
    expect(hasil.produk?.distribusi?.bocor_traffic).toEqual({ jumlah: 1, gmv: 300_000 });
    expect(hasil.produk?.distribusi?.tidur).toEqual({ jumlah: 1, gmv: 10_000 });
    expect(hasil.produk?.topAksi.map((x) => x.namaProduk)).toEqual(['Kaos Bintang', 'Kaos Bocor']); // tidur dikeluarkan, diurutkan GMV desc
    expect(hasil.produk?.topAksi[0]).toMatchObject({ platformProductId: 'PRD-BINTANG', gmv: 500_000, klik: 200, kuadran: 'bintang' });
  });

  it('TikTok: nol baris pdt_fact_sku_period basis net ⇒ produk null (whole object)', async () => {
    const { cpId } = await fixtureTiktok();
    const hasil = await rakitLaporanTiktok(sql, cpId, '2026-07-01');
    expect(hasil.produk).toBeNull();
  });

  it('Shopee: SELALU produk null (methodology kuadran beda total, belum ada modul sumber data)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const [{ id: batchId }] = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'siap_dikirim', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 8_000_000, 80, 4_000)`;
    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.produk).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Proxy TCP pengurai protokol di depan Postgres nyata (PDT-LAPORAN-HANG).
// Menghitung (1) koneksi yang dibuka client dan (2) `pipelineAutocommit`:
// berapa kali `ReadyForQuery` berstatus 'I' (di luar transaksi) tiba sementara
// client SUDAH mengirim query lain di koneksi yang sama. Di pooler mode
// transaksi itulah detik backend dikembalikan ke pool di bawah query yang
// menumpang — balasannya hilang dan request menggantung. Balasan server ditunda
// `latensiMs` (meniru RTT pooler; Postgres lokal menjawab dalam mikrodetik
// sehingga tanpa jeda jendela pipelining hampir tidak pernah terbuka).
// ---------------------------------------------------------------------------
function pengurai(onPesan: (tipe: string, isi: Buffer) => void, adaStartup: boolean): (chunk: Buffer) => void {
  let sisa = Buffer.alloc(0);
  let startup = adaStartup;
  return (chunk) => {
    sisa = Buffer.concat([sisa, chunk]);
    for (;;) {
      if (startup) {
        if (sisa.length < 4) return;
        const len = sisa.readInt32BE(0);
        if (sisa.length < len) return;
        sisa = sisa.subarray(len);
        startup = false;
        continue;
      }
      if (sisa.length < 5) return;
      const len = sisa.readInt32BE(1);
      if (sisa.length < 1 + len) return;
      onPesan(String.fromCharCode(sisa[0]), sisa.subarray(5, 1 + len));
      sisa = sisa.subarray(1 + len);
    }
  };
}

async function denganProxyPengurai<T>(
  fn: (proxied: Sql) => Promise<T>,
  latensiMs = 0,
  maxKoneksi = 5,
): Promise<{ hasil: T; koneksi: number; pipelineAutocommit: number }> {
  const target = new globalThis.URL(URL as string);
  let koneksi = 0;
  let pipelineAutocommit = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((client) => {
    koneksi++;
    let terkirim = 0; // query (Parse/Query sederhana) yang belum dijawab ReadyForQuery
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    sockets.add(client).add(upstream);
    const dariClient = pengurai((tipe) => {
      if (tipe === 'P' || tipe === 'Q') terkirim++;
    }, true);
    const dariServer = pengurai((tipe, isi) => {
      if (tipe !== 'Z') return;
      terkirim = Math.max(0, terkirim - 1);
      if (String.fromCharCode(isi[0]) === 'I' && terkirim > 0) pipelineAutocommit++;
    }, false);
    client.on('data', (chunk: Buffer) => {
      dariClient(chunk);
      upstream.write(chunk);
    });
    // Jeda konstan per potongan ⇒ urutan tetap terjaga (setTimeout FIFO).
    upstream.on('data', (chunk: Buffer) => {
      const kirim = () => {
        dariServer(chunk);
        client.write(chunk);
      };
      if (latensiMs > 0) setTimeout(kirim, latensiMs);
      else kirim();
    });
    client.on('close', () => upstream.destroy());
    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const lewatProxy = new globalThis.URL(URL as string);
  lewatProxy.hostname = '127.0.0.1';
  lewatProxy.port = String((server.address() as net.AddressInfo).port);
  const proxied = createClient(lewatProxy.toString(), { overrides: { max: maxKoneksi } });
  try {
    return { hasil: await fn(proxied), koneksi, pipelineAutocommit };
  } finally {
    await proxied.end({ timeout: 1 });
    for (const so of sockets) so.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

// ---------------------------------------------------------------------------
// bacaLaporanPdt (sesi 34 lanjutan, Flow B langkah 1) — gerbang izin
// `canKirimLaporan` + pemilihan platform dari `client_platforms.platform`
// (bukan parameter caller), pola sama `previewUploadBatch`/`commitUploadBatch`.
// ---------------------------------------------------------------------------
describeDb('bacaLaporanPdt (sesi 34 lanjutan) — gerbang izin + pemilihan platform', () => {
  async function fixture(platform: 'TikTok Shop' | 'Shopee', ownerAm: string | null = OWNER): Promise<{ cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, ownerAm);
    const cpId = await insertClientPlatform(clientId, platform);
    return { cpId };
  }

  it('client_platform_id tidak ada ⇒ NotFoundError', async () => {
    await expect(bacaLaporanPdt(sql, am(), 999_999_999, '2026-07-01')).rejects.toThrow(NotFoundError);
  });

  it('AM bukan pemilik ⇒ ForbiddenError', async () => {
    const { cpId } = await fixture('Shopee');
    await expect(bacaLaporanPdt(sql, am('ZPDT-LAIN'), cpId, '2026-07-01')).rejects.toThrow(ForbiddenError);
  });

  it('AM pemilik, lead Account, atau Director ⇒ diizinkan (delegasi ke rakitLaporanTiktok/Shopee)', async () => {
    const { cpId: cpTiktok } = await fixture('TikTok Shop');
    await expect(bacaLaporanPdt(sql, am(), cpTiktok, '2026-07-01')).resolves.toHaveProperty('platform', 'tiktok');
    await expect(bacaLaporanPdt(sql, accountLead(), cpTiktok, '2026-07-01')).resolves.toHaveProperty('platform', 'tiktok');
    await expect(bacaLaporanPdt(sql, director(), cpTiktok, '2026-07-01')).resolves.toHaveProperty('platform', 'tiktok');
  });

  it('platform TikTok Shop ⇒ merakit via rakitLaporanTiktok (benchmarkVersi terisi)', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const hasil = await bacaLaporanPdt(sql, am(), cpId, '2026-07-01');
    expect(hasil.schema).toBe('cdps.pdt.laporan.tiktok.v1');
    expect((hasil as { benchmarkVersi: number }).benchmarkVersi).toBe(2); // versi 2 aktif tertinggi (G2-01-KUADRAN-SKU langkah 2)
  });

  it('platform Shopee ⇒ merakit via rakitLaporanShopee (nol field benchmarkVersi)', async () => {
    const { cpId } = await fixture('Shopee');
    const hasil = await bacaLaporanPdt(sql, am(), cpId, '2026-07-01');
    expect(hasil.schema).toBe('cdps.pdt.laporan.shopee.v1');
    expect('benchmarkVersi' in hasil).toBe(false);
  });

  // PDT-LAPORAN-HANG (docs/DECISIONS.md 2026-10-19) — perakitan wajib berjalan
  // di SATU transaksi. Lewat pool biasa, query TANPA parameter (mis.
  // `bacaBenchmarkAktifTiktok`) membuat koneksinya tetap "busy" di postgres.js,
  // query berikutnya menumpang di belakangnya, dan di pooler mode transaksi
  // backend dilepas saat query pertama selesai — balasan yang menumpang hilang.
  describe('PDT-LAPORAN-HANG — perakitan di SATU transaksi', () => {
    it('kontrol: detektor menangkap pipelining autocommit (query tanpa parameter lalu query berparameter, max: 1)', async () => {
      const { pipelineAutocommit } = await denganProxyPengurai(
        async (p) => {
          await p`select 1`; // koneksi hangat — query pertama koneksi baru berjalan sebagai `initial`, tidak ter-pipeline
          return Promise.all([p`select pg_sleep(0.05)`, p`select ${1}::int as satu`]);
        },
        3,
        1,
      );
      expect(pipelineAutocommit).toBeGreaterThanOrEqual(1);
    });

    it.each(['TikTok Shop', 'Shopee'] as const)('%s: bacaLaporanPdt hanya 1 koneksi dan NOL pipelining autocommit', async (platform) => {
      const { cpId } = await fixture(platform);
      const { hasil, koneksi, pipelineAutocommit } = await denganProxyPengurai(
        (p) => bacaLaporanPdt(p, am(), cpId, '2026-07-01'),
        3,
      );
      expect(hasil.platform).toBe(platform === 'Shopee' ? 'shopee' : 'tiktok');
      expect(koneksi).toBe(1);
      expect(pipelineAutocommit).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
// kirimLaporanPdt (Flow B langkah 4, "Kirim ke klien") — membekukan hasil
// bacaLaporanPdt ke pdt_laporan_kiriman (Rule 22). Gerbang izin didelegasikan
// SELURUHNYA ke bacaLaporanPdt (nol duplikasi) — pola pengujian di sini hanya
// membuktikan delegasi itu bekerja (satu kasus Forbidden, satu NotFound),
// bukan mengulang seluruh matriks peran yang sudah dibuktikan di atas.
//
// `dikirim_oleh` ber-FK ke `employees` (beda dari `clients.assigned_am_id`/
// `client_platforms.created_by` yang tidak) — actor pengirim WAJIB `ownerActor()`
// (baris employees sungguhan, `beforeAll` di atas), bukan `am()`/OWNER murni.
// ---------------------------------------------------------------------------
describeDb('kirimLaporanPdt (Flow B langkah 4) — bekukan snapshot ke pdt_laporan_kiriman', () => {
  async function fixture(platform: 'TikTok Shop' | 'Shopee'): Promise<{ cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    return { cpId };
  }

  it('client_platform_id tidak ada ⇒ NotFoundError, nol baris ditulis', async () => {
    await expect(kirimLaporanPdt(sql, ownerActor(), 999_999_999, '2026-07-01')).rejects.toThrow(NotFoundError);
  });

  it('AM bukan pemilik ⇒ ForbiddenError, nol baris ditulis', async () => {
    const { cpId } = await fixture('Shopee');
    await expect(kirimLaporanPdt(sql, otherAm(), cpId, '2026-07-01')).rejects.toThrow(ForbiddenError);
    const rows = await sql`select id from pdt_laporan_kiriman where client_platform_id = ${cpId}`;
    expect(rows).toHaveLength(0);
  });

  it('TikTok: benchmark_versi terisi (Rule 23), parser_versi = PDT_PARSER_VERSI, payload = hasil bacaLaporanPdt persis, kiriman pertama menggantikan_kiriman_id null', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const now = new Date('2026-08-01T09:00:00.000Z');
    const dilihat = await bacaLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', now);

    const hasil = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', now);
    expect(hasil.clientPlatformId).toBe(cpId);
    expect(hasil.periodeMulai).toBe('2026-07-01');
    expect(hasil.periodeSelesai).toBe('2026-07-31');
    expect(hasil.parserVersi).toBe(pdtCore.PDT_PARSER_VERSI);
    expect(hasil.benchmarkVersi).toBe(2); // versi 2 aktif tertinggi (G2-01-KUADRAN-SKU langkah 2)
    expect(hasil.dikirimOleh).toBe(OWNER_AM);
    expect(hasil.menggantikanKirimanId).toBeNull();
    expect(hasil.laporan).toEqual(dilihat);

    const [row] = await sql<{ payload: unknown; benchmark_versi: number | null }[]>`
      select payload, benchmark_versi from pdt_laporan_kiriman where id = ${hasil.id}`;
    expect(row.benchmark_versi).toBe(2);
    expect(row.payload).toEqual(JSON.parse(JSON.stringify(dilihat)));
  });

  it('Shopee: benchmark_versi NULL (migrasi 20261031010000 — nol pdt_benchmark dibaca Shopee)', async () => {
    const { cpId } = await fixture('Shopee');
    const hasil = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    expect(hasil.benchmarkVersi).toBeNull();

    const [row] = await sql<{ benchmark_versi: number | null }[]>`
      select benchmark_versi from pdt_laporan_kiriman where id = ${hasil.id}`;
    expect(row.benchmark_versi).toBeNull();
  });

  it('kirim ulang periode yang sama (Flow B langkah 5) ⇒ baris baru menunjuk kiriman sebelumnya, TIDAK menimpa', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const pertama = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    const kedua = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');

    expect(pertama.menggantikanKirimanId).toBeNull();
    expect(kedua.menggantikanKirimanId).toBe(pertama.id);
    expect(kedua.id).not.toBe(pertama.id);

    const rows = await sql`select id from pdt_laporan_kiriman where client_platform_id = ${cpId}`;
    expect(rows).toHaveLength(2); // append-only — kiriman pertama TIDAK dihapus/ditimpa.
  });

  it('kiriman untuk toko/periode BERBEDA tidak saling menggantikan', async () => {
    const { cpId: cpA } = await fixture('TikTok Shop');
    const { cpId: cpB } = await fixture('TikTok Shop');
    const a = await kirimLaporanPdt(sql, ownerActor(), cpA, '2026-07-01');
    const bBedaToko = await kirimLaporanPdt(sql, ownerActor(), cpB, '2026-07-01');
    const bBedaPeriode = await kirimLaporanPdt(sql, ownerActor(), cpA, '2026-08-01');

    expect(bBedaToko.menggantikanKirimanId).toBeNull();
    expect(bBedaPeriode.menggantikanKirimanId).toBeNull();
    expect(a.id).not.toBe(bBedaToko.id);
  });

  // -------------------------------------------------------------------------
  // G1-10-RETENSI-RECOMPUTE — Rule 45 baris ketiga ("menopang laporan yang
  // sudah dikirim" ⇒ retensi +12 bulan sejak kirim, tidak pernah diperpendek).
  // Batch yang overlap rentang periode KIRIMAN (bukan `status`-nya) yang
  // dijadikan kandidat — lihat komentar `kirimLaporanPdt`.
  // -------------------------------------------------------------------------
  describe('perpanjangan retensi batch (G1-10-RETENSI-RECOMPUTE)', () => {
    async function insertBatch(
      cpId: number,
      clientId: string,
      opts: {
        periodeMulai: string;
        periodeSelesai: string;
        status?: 'verified' | 'ditolak' | 'parsing';
        retensiSampai: string;
        retensiAlasan?: string;
        legalHold?: boolean;
      },
    ): Promise<number> {
      const rows = await sql<{ id: number }[]>`
        insert into pdt_upload_batch
          (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status,
           alasan_ditolak, parser_versi, retensi_sampai, retensi_alasan, legal_hold, dibuat_oleh)
        values
          (${clientId}, ${cpId}, 'tiktok', ${opts.periodeMulai}::date, ${opts.periodeSelesai}::date,
           ${opts.status ?? 'verified'}, ${opts.status === 'ditolak' ? '[rekonsiliasi gagal, uji G1-10-RETENSI-RECOMPUTE]' : null},
           ${pdtCore.PDT_PARSER_VERSI}, ${opts.retensiSampai}::date,
           ${opts.retensiAlasan ?? 'default'}, ${opts.legalHold ?? false}, ${OWNER_AM})
        returning id`;
      return rows[0].id;
    }

    async function bacaRetensi(batchId: number): Promise<{ retensi_sampai: string; retensi_alasan: string | null }> {
      const [row] = await sql<{ retensi_sampai: string; retensi_alasan: string | null }[]>`
        select retensi_sampai::text, retensi_alasan from pdt_upload_batch where id = ${batchId}`;
      return row;
    }

    it('batch overlap periode laporan ⇒ retensi diperpanjang +12 bulan sejak kirim, alasan berubah', async () => {
      const clientId = nextClientId();
      await insertClient(clientId, OWNER_AM);
      const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
      const batchId = await insertBatch(cpId, clientId, {
        periodeMulai: '2026-07-01', periodeSelesai: '2026-07-31', retensiSampai: '2026-08-01',
      });

      await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date('2026-08-05T00:00:00.000Z'));

      const setelah = await bacaRetensi(batchId);
      expect(setelah.retensi_sampai).toBe('2027-08-05');
      expect(setelah.retensi_alasan).toBe('laporan_terkirim');
    });

    it('GREATEST — retensi yang sudah lebih panjang TIDAK diperpendek', async () => {
      const clientId = nextClientId();
      await insertClient(clientId, OWNER_AM);
      const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
      const batchId = await insertBatch(cpId, clientId, {
        periodeMulai: '2026-07-01', periodeSelesai: '2026-07-31', retensiSampai: '2030-01-01', retensiAlasan: 'katalog_px',
      });

      await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date('2026-08-05T00:00:00.000Z'));

      const setelah = await bacaRetensi(batchId);
      expect(setelah.retensi_sampai).toBe('2030-01-01'); // TIDAK diperpendek ke 2027-08-05
    });

    it('legal_hold ⇒ TIDAK disentuh sama sekali', async () => {
      const clientId = nextClientId();
      await insertClient(clientId, OWNER_AM);
      const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
      const batchId = await insertBatch(cpId, clientId, {
        periodeMulai: '2026-07-01', periodeSelesai: '2026-07-31', retensiSampai: '2026-08-01', legalHold: true,
      });

      await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date('2026-08-05T00:00:00.000Z'));

      const setelah = await bacaRetensi(batchId);
      expect(setelah.retensi_sampai).toBe('2026-08-01');
      expect(setelah.retensi_alasan).toBe('default');
    });

    it('batch periode TIDAK overlap laporan ⇒ TIDAK disentuh; batch toko LAIN ⇒ TIDAK disentuh', async () => {
      const clientId = nextClientId();
      await insertClient(clientId, OWNER_AM);
      const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
      const batchJuni = await insertBatch(cpId, clientId, {
        periodeMulai: '2026-06-01', periodeSelesai: '2026-06-30', retensiSampai: '2026-08-01',
      });
      const { cpId: cpLain } = await fixture('TikTok Shop');
      const batchTokoLain = await insertBatch(cpLain, clientId, {
        periodeMulai: '2026-07-01', periodeSelesai: '2026-07-31', retensiSampai: '2026-08-01',
      });

      await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date('2026-08-05T00:00:00.000Z'));

      expect((await bacaRetensi(batchJuni)).retensi_sampai).toBe('2026-08-01');
      expect((await bacaRetensi(batchTokoLain)).retensi_sampai).toBe('2026-08-01');
    });

    it('batch berstatus ditolak yang overlap TETAP diperpanjang (fakta bisa sudah tertulis sebelum ditolak rekonsiliasi — tidak bisa membuktikan sebaliknya)', async () => {
      const clientId = nextClientId();
      await insertClient(clientId, OWNER_AM);
      const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
      const batchId = await insertBatch(cpId, clientId, {
        periodeMulai: '2026-07-01', periodeSelesai: '2026-07-31', retensiSampai: '2026-08-01',
        status: 'ditolak', retensiAlasan: 'ditolak',
      });
      // PDT-KIRIM-BATCH-VERIFIED: kirim hanya boleh bila batch TERBARU periode ini verified —
      // jadi unggahan yang ditolak itu diikuti unggahan ulang yang lolos. Batch ditolak yang
      // lebih lama tetap overlap dan tetap harus diperpanjang (itu yang diuji di sini).
      await insertBatch(cpId, clientId, {
        periodeMulai: '2026-07-01', periodeSelesai: '2026-07-31', retensiSampai: '2026-08-01',
      });

      await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date('2026-08-05T00:00:00.000Z'));

      const setelah = await bacaRetensi(batchId);
      expect(setelah.retensi_sampai).toBe('2027-08-05');
      expect(setelah.retensi_alasan).toBe('laporan_terkirim');
    });
  });

  it('baris tertulis immutable — UPDATE mentah ditolak trigger (Rule 22, aturan rumah #3)', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const hasil = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    await expect(sql`update pdt_laporan_kiriman set benchmark_versi = null where id = ${hasil.id}`)
      .rejects.toThrow(/immutable/);
  });

  it('mencatat audit_log (aturan rumah #3 — riwayat pengiriman tidak boleh senyap)', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const hasil = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    const rows = await sql<{ action: string; actor_employee_id: string }[]>`
      select action, actor_employee_id from audit_log
       where entity_type = 'pdt_laporan_kiriman' and entity_id = ${String(hasil.id)}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('pdt_laporan_dikirim');
    expect(rows[0].actor_employee_id).toBe(OWNER_AM);
  });

  it('periode selain awal bulan ⇒ ValidationError (delegasi ke rakitLaporanTiktok/Shopee)', async () => {
    const { cpId } = await fixture('TikTok Shop');
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-15')).rejects.toThrow(ValidationError);
  });

  // -------------------------------------------------------------------------
  // insightDraft (G2-01-INSIGHT-EDIT) — AM menyunting narasi di layar
  // pratinjau sebelum Kirim. `pdt.normalizePdtInsightDraft` (@cdps/core)
  // memvalidasi; gagal ⇒ ValidationError SEBELUM baris apa pun ditulis.
  // -------------------------------------------------------------------------
  const DRAFT_VALID: pdtCore.PdtInsightDraft = {
    ringkasan: 'Ringkasan versi AM.',
    poin: ['Poin AM pertama.', 'Poin AM kedua.'],
    rekomendasi_tinggi: [{ judul: 'Judul AM', target: 'Target AM', dampak: 'Dampak AM', timeline: '1 minggu' }],
    rekomendasi_sedang: [],
    outlook: 'Outlook versi AM.',
    indikator: [{ nama: 'Indikator AM', target: 'Target indikator AM' }],
  };

  it('insightDraft valid ⇒ menggantikan insight mesin pada hasil DAN payload yang dibekukan', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const hasil = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date(), DRAFT_VALID);
    expect(hasil.laporan.insight).toEqual({
      ringkasan: 'Ringkasan versi AM.',
      poin: ['Poin AM pertama.', 'Poin AM kedua.'],
      rekomendasiTinggi: [{ judul: 'Judul AM', target: 'Target AM', dampak: 'Dampak AM', timeline: '1 minggu' }],
      rekomendasiSedang: [],
      outlook: 'Outlook versi AM.',
      indikator: [{ nama: 'Indikator AM', target: 'Target indikator AM' }],
    });

    const [row] = await sql<{ payload: { insight: { ringkasan: string } } }[]>`
      select payload from pdt_laporan_kiriman where id = ${hasil.id}`;
    expect(row.payload.insight.ringkasan).toBe('Ringkasan versi AM.');
  });

  it('insightDraft tidak diisi (undefined) ⇒ insight mesin apa adanya, perilaku sama sebelum parameter ini ada', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const dilihat = await bacaLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    const hasil = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    expect(hasil.laporan.insight).toEqual(dilihat.insight);
  });

  it('insightDraft ringkasan kosong ⇒ ValidationError pesan BI, nol baris pdt_laporan_kiriman ditulis', async () => {
    const { cpId } = await fixture('TikTok Shop');
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date(), { ...DRAFT_VALID, ringkasan: '  ' }))
      .rejects.toThrow('[ringkasan eksekutif wajib diisi]');
    const rows = await sql`select id from pdt_laporan_kiriman where client_platform_id = ${cpId}`;
    expect(rows).toHaveLength(0);
  });

  it('insightDraft rekomendasi terisi sebagian ⇒ ValidationError, nol baris ditulis', async () => {
    const { cpId } = await fixture('TikTok Shop');
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date(), {
      ...DRAFT_VALID,
      rekomendasi_tinggi: [{ judul: 'Judul saja', target: '', dampak: '', timeline: '' }],
    })).rejects.toThrow('[setiap rekomendasi wajib punya judul, target, dampak, dan timeline]');
    const rows = await sql`select id from pdt_laporan_kiriman where client_platform_id = ${cpId}`;
    expect(rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// riwayatKirimanPdt (Flow B langkah 5) — daftar pdt_laporan_kiriman satu
// toko, terbaru dulu. Gerbang izin sama persis `canKirimLaporan`
// (loadClientPlatformUntukPdt langsung, BUKAN delegasi lewat bacaLaporanPdt/
// kirimLaporanPdt) — pola pengujian sama seperti describe di atas: satu
// Forbidden, satu NotFound, sisanya membuktikan bentuk+urutan daftar.
// ---------------------------------------------------------------------------
describeDb('riwayatKirimanPdt (Flow B langkah 5) — daftar kiriman satu toko, terbaru dulu', () => {
  async function fixture(platform: 'TikTok Shop' | 'Shopee'): Promise<{ cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    return { cpId };
  }

  it('client_platform_id tidak ada ⇒ NotFoundError', async () => {
    await expect(riwayatKirimanPdt(sql, ownerActor(), 999_999_999)).rejects.toThrow(NotFoundError);
  });

  it('AM bukan pemilik ⇒ ForbiddenError', async () => {
    const { cpId } = await fixture('Shopee');
    await expect(riwayatKirimanPdt(sql, otherAm(), cpId)).rejects.toThrow(ForbiddenError);
  });

  it('toko yang belum pernah dikirimi laporan ⇒ daftar kosong (BUKAN error)', async () => {
    const { cpId } = await fixture('TikTok Shop');
    await expect(riwayatKirimanPdt(sql, ownerActor(), cpId)).resolves.toEqual([]);
  });

  it('satu kiriman ⇒ satu baris, bentuk sama PdtLaporanKirimanHasil MINUS payload/laporan', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');

    const riwayat = await riwayatKirimanPdt(sql, ownerActor(), cpId);
    expect(riwayat).toHaveLength(1);
    const [r] = riwayat;
    expect(r).toEqual({
      id: dikirim.id,
      clientPlatformId: cpId,
      jenisPeriode: 'bulanan',
      periodeMulai: '2026-07-01',
      periodeSelesai: '2026-07-31',
      parserVersi: dikirim.parserVersi,
      benchmarkVersi: 2, // versi 2 aktif tertinggi (G2-01-KUADRAN-SKU langkah 2)
      dikirimPada: dikirim.dikirimPada,
      dikirimOleh: OWNER_AM,
      menggantikanKirimanId: null,
    });
    expect('laporan' in r).toBe(false);
  });

  it('kirim ulang periode yang sama ⇒ terbaru dulu, menggantikan_kiriman_id menunjuk yang lama', async () => {
    const { cpId } = await fixture('Shopee');
    const pertama = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    const kedua = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');

    const riwayat = await riwayatKirimanPdt(sql, ownerActor(), cpId);
    expect(riwayat).toHaveLength(2);
    expect(riwayat[0].id).toBe(kedua.id);
    expect(riwayat[0].menggantikanKirimanId).toBe(pertama.id);
    expect(riwayat[0].benchmarkVersi).toBeNull(); // Shopee — migrasi 20261031010000.
    expect(riwayat[1].id).toBe(pertama.id);
    expect(riwayat[1].menggantikanKirimanId).toBeNull();
  });

  it('kiriman toko LAIN tidak ikut tercampur (isolasi per client_platform_id)', async () => {
    const { cpId: cpA } = await fixture('TikTok Shop');
    const { cpId: cpB } = await fixture('TikTok Shop');
    await kirimLaporanPdt(sql, ownerActor(), cpA, '2026-07-01');
    await kirimLaporanPdt(sql, ownerActor(), cpB, '2026-07-01');
    await kirimLaporanPdt(sql, ownerActor(), cpB, '2026-08-01');

    const riwayatA = await riwayatKirimanPdt(sql, ownerActor(), cpA);
    const riwayatB = await riwayatKirimanPdt(sql, ownerActor(), cpB);
    expect(riwayatA).toHaveLength(1);
    expect(riwayatB).toHaveLength(2);
    expect(riwayatA.every((r) => r.clientPlatformId === cpA)).toBe(true);
    expect(riwayatB.every((r) => r.clientPlatformId === cpB)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// bacaKirimanLaporanPdt (M20 B-03) — snapshot BEKU satu kiriman by id, dasar
// rute render HTML. Beda dari riwayatKirimanPdt: mengikutkan `laporan`
// (payload penuh), dan permission-nya canKirimLaporan DITAMBAH OD read-only.
// ---------------------------------------------------------------------------
describeDb('bacaKirimanLaporanPdt (M20 B-03) — snapshot beku satu kiriman, dasar render', () => {
  async function fixture(platform: 'TikTok Shop' | 'Shopee'): Promise<{ cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    return { cpId };
  }

  it('kiriman_id tidak ada ⇒ NotFoundError, pesan MSG_KIRIMAN_NOT_FOUND', async () => {
    await expect(bacaKirimanLaporanPdt(sql, ownerActor(), 999_999_999)).rejects.toThrow(MSG_KIRIMAN_NOT_FOUND);
  });

  it('AM bukan pemilik dan bukan OD ⇒ ForbiddenError, pesan MSG_LAPORAN_FORBIDDEN', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    await expect(bacaKirimanLaporanPdt(sql, otherAm(), dikirim.id)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
  });

  it('OD (read-only) boleh membaca — PRD M20 §5 "Baca render internal … + OD"', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    const hasil = await bacaKirimanLaporanPdt(sql, od(), dikirim.id);
    expect(hasil.id).toBe(dikirim.id);
    expect(hasil.clientPlatformId).toBe(cpId);
  });

  it('AM pemilik, Lead, dan Director boleh membaca', async () => {
    const { cpId } = await fixture('Shopee');
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    await expect(bacaKirimanLaporanPdt(sql, ownerActor(), dikirim.id)).resolves.toBeTruthy();
    await expect(bacaKirimanLaporanPdt(sql, accountLead(), dikirim.id)).resolves.toBeTruthy();
    await expect(bacaKirimanLaporanPdt(sql, director(), dikirim.id)).resolves.toBeTruthy();
  });

  it('laporan yang dikembalikan = payload yang dibekukan persis (TikTok)', async () => {
    const { cpId } = await fixture('TikTok Shop');
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    const hasil = await bacaKirimanLaporanPdt(sql, ownerActor(), dikirim.id);
    expect(hasil.laporan).toEqual(dikirim.laporan);
  });

  it('laporan yang dikembalikan = payload yang dibekukan persis (Shopee)', async () => {
    const { cpId } = await fixture('Shopee');
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    const hasil = await bacaKirimanLaporanPdt(sql, ownerActor(), dikirim.id);
    expect(hasil.laporan).toEqual(dikirim.laporan);
  });
});

// ---------------------------------------------------------------------------
// M20 Gelombang C (C-02/C-05) — revisi insight + publikasi. `DRAFT` bidang
// minimal yang lolos `normalizePdtInsightDraft` (poin/rekomendasi/indikator
// non-kosong wajib lengkap — lihat `insight-edit.ts`).
// ---------------------------------------------------------------------------
describeDb('M20 Gelombang C — insight + publikasi laporan PDT', () => {
  // `ditulis_oleh`/`diterbitkan_oleh` ber-FK ke employees — accountLead()/director() (di
  // luar OWNER_AM) belum pernah jadi baris employees sungguhan di file ini karena tak satu
  // pun verba SEBELUM Gelombang C menulis kolom ber-FK actor selain pemilik/OD (read-only).
  beforeAll(async () => {
    if (!sql) return;
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values
        (${accountLead().employeeId}, 'Lead Uji Gelombang C', 'zpdt-spv-c@mea.co.id', 'Account', 'Account Lead', true, 'SYSTEM'),
        (${director().employeeId}, 'Director Uji Gelombang C', 'zpdt-dir-c@mea.co.id', 'Account', 'Director', true, 'SYSTEM')
      on conflict (employee_id) do nothing`;
  });

  // WAJIB dihapus lagi (pola sama `PURGE_DIRECTOR` di atas): `notify_emit` resolver
  // `leadsOfDivision` membaca employees ⋈ role_mappings (jabatan 'Account Lead',
  // status_aktif) — baris Lead uji yang tertinggal di DB bersama menjadi PENERIMA KEDUA
  // untuk setiap event ke lead Account di berkas tes lain yang berjalan sesudah berkas ini
  // (fileParallelism: false, DB satu). Itulah yang memerahkan CI `db-and-migrations` sejak
  // PR #497: bridge/livestream/recap.job/strategi "expected 1 got 2", padahal keempatnya
  // hijau dalam isolasi. Baris anak ber-FK (pdt_laporan_insight.ditulis_oleh,
  // pdt_laporan_publikasi.diterbitkan_oleh) sudah dibersihkan afterEach global di atas;
  // notifications/audit_log tidak ber-FK ke employees.
  afterAll(async () => {
    if (!sql) return;
    await sql`delete from employees where employee_id in (${accountLead().employeeId}, ${director().employeeId})`;
  });

  async function fixture(platform: 'TikTok Shop' | 'Shopee' = 'TikTok Shop'): Promise<{ cpId: number; kirimanId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    return { cpId, kirimanId: dikirim.id };
  }

  const DRAFT = {
    ringkasan: 'Ringkasan suntingan AM',
    poin: ['Poin manual pertama'],
    rekomendasi_tinggi: [{ judul: 'J', target: 'T', dampak: 'D', timeline: 'TL' }],
    rekomendasi_sedang: [],
    outlook: 'Outlook suntingan AM',
    indikator: [{ nama: 'N', target: 'T' }],
    tahap_narasi: 'Fokus Agustus adalah menstabilkan ROAS',
  };

  describe('bacaInsightKiriman — lazy-seed revisi 0 + publikasi [Draf]', () => {
    it('kiriman lama (belum pernah disentuh Gelombang C) di-lazy-seed dari payload.insight', async () => {
      const { kirimanId } = await fixture();
      const state = await bacaInsightKiriman(sql, ownerActor(), kirimanId);
      expect(state.terbaru.revisi).toBe(0);
      expect(state.terbaru.sumber).toBe('mesin');
      expect(state.publikasi.status).toBe('[Draf]');
      expect(state.publikasi.insightRevisi).toBe(0);
    });

    it('AM lain ⇒ ForbiddenError; OD boleh baca (read-only)', async () => {
      const { kirimanId } = await fixture();
      await expect(bacaInsightKiriman(sql, otherAm(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
      await expect(bacaInsightKiriman(sql, od(), kirimanId)).resolves.toBeTruthy();
    });

    it('kirimanId tidak ada ⇒ NotFoundError', async () => {
      await expect(bacaInsightKiriman(sql, ownerActor(), 999_999_999)).rejects.toThrow(MSG_KIRIMAN_NOT_FOUND);
    });
  });

  describe('simpanInsightKiriman — revisi baru append-only (R3)', () => {
    it('menulis revisi 1 sumber am, revisi 0 (mesin) tetap ada', async () => {
      const { kirimanId } = await fixture();
      const r1 = await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT);
      expect(r1.revisi).toBe(1);
      expect(r1.sumber).toBe('am');
      expect(r1.tahapNarasi).toBe(DRAFT.tahap_narasi);

      const state = await bacaInsightKiriman(sql, ownerActor(), kirimanId);
      expect(state.terbaru.revisi).toBe(1);
      // publikasi TIDAK bergerak — R4: menyimpan aman, hanya Terbitkan yang memindahkan paku.
      expect(state.publikasi.insightRevisi).toBe(0);
    });

    it('draf tidak valid ⇒ ValidationError (pesan sama persis normalizePdtInsightDraft)', async () => {
      const { kirimanId } = await fixture();
      await expect(simpanInsightKiriman(sql, ownerActor(), kirimanId, { ...DRAFT, ringkasan: '' }))
        .rejects.toThrow('[ringkasan eksekutif wajib diisi]');
    });

    it('AM lain ⇒ ForbiddenError; lead/Director Account boleh menyunting', async () => {
      const { kirimanId } = await fixture();
      await expect(simpanInsightKiriman(sql, otherAm(), kirimanId, DRAFT)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
      const lead = await simpanInsightKiriman(sql, accountLead(), kirimanId, DRAFT); // revisi 1 (0 = mesin)
      expect(lead.revisi).toBe(1);
      const dir = await simpanInsightKiriman(sql, director(), kirimanId, DRAFT); // revisi 2
      expect(dir.revisi).toBe(2);
    });
  });

  it('immutability — UPDATE/DELETE pdt_laporan_insight ditolak trigger', async () => {
    const { kirimanId } = await fixture();
    const r1 = await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT);
    await expect(sql`update pdt_laporan_insight set ringkasan = 'diubah' where kiriman_id = ${kirimanId} and revisi = ${r1.revisi}`)
      .rejects.toThrow(/append-only/);
    await expect(sql`delete from pdt_laporan_insight where kiriman_id = ${kirimanId} and revisi = ${r1.revisi}`)
      .rejects.toThrow(/append-only/);
  });

  describe('resetInsightKiriman — tombol "Reset ke narasi mesin"', () => {
    it('menulis revisi baru = salinan revisi 0, sumber tetap am', async () => {
      const { kirimanId } = await fixture();
      await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT); // revisi 1, menyimpang dari mesin
      const reset = await resetInsightKiriman(sql, ownerActor(), kirimanId);
      expect(reset.revisi).toBe(2);
      expect(reset.sumber).toBe('am');
      expect(reset.ringkasan).not.toBe(DRAFT.ringkasan); // = ringkasan mesin (revisi 0), bukan suntingan AM
    });
  });

  describe('Flow publikasi — Draf → Terbit ⇄ Dicabut (R4/R5)', () => {
    it('terbitkanKiriman dari [Draf]: paku ke revisi terbaru, status [Terbit]', async () => {
      const { kirimanId } = await fixture();
      await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT);
      const pub = await terbitkanKiriman(sql, ownerActor(), kirimanId);
      expect(pub.status).toBe('[Terbit]');
      expect(pub.insightRevisi).toBe(1);
      expect(pub.diterbitkanOleh).toBe(OWNER_AM);
    });

    it('terbitkanKiriman dipanggil lagi saat sudah [Terbit] ⇒ ConflictError MSG_SUDAH_TERBIT', async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId);
      await expect(terbitkanKiriman(sql, ownerActor(), kirimanId)).rejects.toThrow(MSG_SUDAH_TERBIT);
    });

    it('cabutKiriman tanpa alasan ⇒ ValidationError MSG_ALASAN_CABUT_WAJIB', async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId);
      await expect(cabutKiriman(sql, ownerActor(), kirimanId, '')).rejects.toThrow(MSG_ALASAN_CABUT_WAJIB);
    });

    it('cabutKiriman saat belum [Terbit] ⇒ ConflictError MSG_BELUM_TERBIT', async () => {
      const { kirimanId } = await fixture();
      await expect(cabutKiriman(sql, ownerActor(), kirimanId, 'salah kirim')).rejects.toThrow(MSG_BELUM_TERBIT);
    });

    it('cabutKiriman: [Terbit] → [Dicabut], alasan tersimpan', async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId);
      const pub = await cabutKiriman(sql, ownerActor(), kirimanId, 'berkas tertukar');
      expect(pub.status).toBe('[Dicabut]');
      expect(pub.alasanCabut).toBe('berkas tertukar');
    });

    it('terbitkanUlangKiriman saat [Draf] (belum pernah terbit) ⇒ ConflictError MSG_BELUM_TERBIT', async () => {
      const { kirimanId } = await fixture();
      await expect(terbitkanUlangKiriman(sql, ownerActor(), kirimanId)).rejects.toThrow(MSG_BELUM_TERBIT);
    });

    it('terbitkanUlangKiriman saat masih [Terbit] ⇒ ConflictError MSG_SUDAH_TERBIT (cabut dulu)', async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId);
      await expect(terbitkanUlangKiriman(sql, ownerActor(), kirimanId)).rejects.toThrow(MSG_SUDAH_TERBIT);
    });

    it('terbitkanUlangKiriman: [Dicabut] → [Terbit], paku pindah ke revisi terbaru', async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId); // paku revisi 0
      await cabutKiriman(sql, ownerActor(), kirimanId, 'perbaikan angka');
      await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT); // revisi 1 baru

      const pub = await terbitkanUlangKiriman(sql, ownerActor(), kirimanId);
      expect(pub.status).toBe('[Terbit]');
      expect(pub.insightRevisi).toBe(1);
      expect(pub.alasanCabut).toBeNull();
    });

    it('terbitkanUlangKiriman tanpa revisi baru sejak paku terakhir ⇒ ConflictError MSG_TAK_ADA_REVISI', async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId); // paku revisi 0
      await cabutKiriman(sql, ownerActor(), kirimanId, 'sementara');
      // nol simpanInsightKiriman sejak itu — revisi terbaru MASIH 0, sama dengan paku.
      await expect(terbitkanUlangKiriman(sql, ownerActor(), kirimanId)).rejects.toThrow(MSG_TAK_ADA_REVISI);
    });
  });

  describe('insightUntukMode / laporanUntukRenderPdt — R4 paku vs terbaru', () => {
    it("mode 'internal' selalu revisi TERBARU, walau belum diterbitkan", async () => {
      const { kirimanId } = await fixture();
      await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT);
      const insight = await insightUntukMode(sql, kirimanId, 'internal');
      expect(insight.revisi).toBe(1);
      expect(insight.ringkasan).toBe(DRAFT.ringkasan);
    });

    it("mode 'klien' membaca revisi TERPAKU, bukan yang terbaru", async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId); // paku 0 (mesin)
      await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT); // revisi 1, TIDAK dipublikasikan

      const klien = await insightUntukMode(sql, kirimanId, 'klien');
      expect(klien.revisi).toBe(0);
      expect(klien.sumber).toBe('mesin');

      const internal = await insightUntukMode(sql, kirimanId, 'internal');
      expect(internal.revisi).toBe(1);
    });

    it('laporanUntukRenderPdt meng-overlay laporan.insight dengan revisi yang tepat per mode', async () => {
      const { kirimanId } = await fixture();
      await terbitkanKiriman(sql, ownerActor(), kirimanId);
      await simpanInsightKiriman(sql, ownerActor(), kirimanId, DRAFT);

      const internal = await laporanUntukRenderPdt(sql, ownerActor(), kirimanId, 'internal');
      expect(internal.laporan.insight.ringkasan).toBe(DRAFT.ringkasan);

      const klien = await laporanUntukRenderPdt(sql, ownerActor(), kirimanId, 'klien');
      expect(klien.laporan.insight.ringkasan).not.toBe(DRAFT.ringkasan);
    });
  });
});

// ---------------------------------------------------------------------------
// M20 Gelombang E (R6/R7, E-01/E-02) — `recomputeTotalSalesPdt`. Fixture
// menulis LANGSUNG ke `pdt_fact_shop_daily` (pola sama `rakitInputSkorTiktok`
// di atas) lewat satu batch `verified` stub per toko+periode, supaya
// `kirimLaporanPdt` membekukan `kpi.gmv` NYATA (bukan `null`) tanpa perlu
// pipeline unggah/parse penuh.
// ---------------------------------------------------------------------------
describeDb('M20 Gelombang E — recomputeTotalSalesPdt (R6/R7)', () => {
  async function seedShopDaily(
    cpId: number, clientId: string, platform: 'TikTok Shop' | 'Shopee', periodeAwalBulan: string, gmv: number,
  ): Promise<void> {
    const batchRows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, ${platform === 'TikTok Shop' ? 'tiktok' : 'shopee'}, ${periodeAwalBulan}::date,
         (${periodeAwalBulan}::date + interval '1 month' - interval '1 day')::date, 'verified',
         ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    const basis = platform === 'TikTok Shop' ? 'net' : 'siap_dikirim';
    const kanal = platform === 'TikTok Shop' ? 'tiktok' : 'shopee';
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, ${periodeAwalBulan}::date, ${basis}, ${kanal}, ${batchRows[0].id}, ${pdtCore.PDT_PARSER_VERSI}, ${gmv}, 10, 100)`;
  }

  /** Satu toko, satu klien baru, kiriman periode itu SUDAH punya `kpi.gmv` nyata siap dikirim. */
  async function fixtureDenganGmv(
    platform: 'TikTok Shop' | 'Shopee', periodeAwalBulan: string, gmv: number,
  ): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    await seedShopDaily(cpId, clientId, platform, periodeAwalBulan, gmv);
    return { clientId, cpId };
  }

  async function kirimDanTerbitkan(cpId: number, periodeAwalBulan: string): Promise<number> {
    const d = await kirimLaporanPdt(sql, ownerActor(), cpId, periodeAwalBulan);
    await terbitkanKiriman(sql, ownerActor(), d.id);
    return d.id;
  }

  async function totalSalesOf(clientId: string): Promise<number> {
    const [r] = await sql<{ total_sales: string }[]>`select total_sales from clients where id = ${clientId}`;
    return Number(r.total_sales);
  }

  it('terbitkanKiriman menulis clients.total_sales = gmv kiriman itu (satu toko aktif)', async () => {
    const { clientId, cpId } = await fixtureDenganGmv('TikTok Shop', '2026-07-01', 50_000_000);
    expect(await totalSalesOf(clientId)).toBe(0); // sebelum terbit
    await kirimDanTerbitkan(cpId, '2026-07-01');
    expect(await totalSalesOf(clientId)).toBeCloseTo(50_000_000, 0);
  });

  it('dua toko aktif satu klien ⇒ total_sales = jumlah kiriman TERBIT masing-masing (Σ per platform)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpTiktok = await insertClientPlatform(clientId, 'TikTok Shop');
    const cpShopee = await insertClientPlatform(clientId, 'Shopee');
    await seedShopDaily(cpTiktok, clientId, 'TikTok Shop', '2026-07-01', 30_000_000);
    await seedShopDaily(cpShopee, clientId, 'Shopee', '2026-07-01', 20_000_000);
    await kirimDanTerbitkan(cpTiktok, '2026-07-01');
    await kirimDanTerbitkan(cpShopee, '2026-07-01');
    expect(await totalSalesOf(clientId)).toBeCloseTo(50_000_000, 0);
  });

  it('toko yang di-nonaktifkan tidak ikut disumasi pada recompute berikutnya', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpInaktif = await insertClientPlatform(clientId, 'TikTok Shop');
    await seedShopDaily(cpInaktif, clientId, 'TikTok Shop', '2026-07-01', 99_000_000);
    await kirimDanTerbitkan(cpInaktif, '2026-07-01');
    expect(await totalSalesOf(clientId)).toBeCloseTo(99_000_000, 0);

    await sql`update client_platforms set active = false where id = ${cpInaktif}`;
    const cpAktif = await insertClientPlatform(clientId, 'Shopee');
    await seedShopDaily(cpAktif, clientId, 'Shopee', '2026-07-01', 10_000_000);
    await kirimDanTerbitkan(cpAktif, '2026-07-01'); // memicu recompute ULANG

    expect(await totalSalesOf(clientId)).toBeCloseTo(10_000_000, 0); // toko nonaktif tidak ikut lagi
  });

  it('R6/E-02: cabutKiriman satu-satunya kiriman terbit toko ⇒ kontribusi toko itu jatuh ke 0, DALAM transaksi yang sama', async () => {
    const { clientId, cpId } = await fixtureDenganGmv('TikTok Shop', '2026-07-01', 40_000_000);
    const id = await kirimDanTerbitkan(cpId, '2026-07-01');
    expect(await totalSalesOf(clientId)).toBeCloseTo(40_000_000, 0);

    await cabutKiriman(sql, ownerActor(), id, 'salah data');
    expect(await totalSalesOf(clientId)).toBe(0);
  });

  it('R6: cabut kandidat TERBARU ⇒ total_sales jatuh ke periode [Terbit] SEBELUMNYA toko yang sama (beda dari daftar portal R11.3, yang TIDAK PERNAH jatuh balik)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    await seedShopDaily(cpId, clientId, 'TikTok Shop', '2026-06-01', 20_000_000);
    await seedShopDaily(cpId, clientId, 'TikTok Shop', '2026-07-01', 50_000_000);
    await kirimDanTerbitkan(cpId, '2026-06-01');
    const idJuli = await kirimDanTerbitkan(cpId, '2026-07-01');
    expect(await totalSalesOf(clientId)).toBeCloseTo(50_000_000, 0); // Juli (terbaru) menang

    await cabutKiriman(sql, ownerActor(), idJuli, 'revisi salah');
    // Uang HARUS mencerminkan kebenaran terbit terbaik yang tersedia — beda
    // dari daftar laporan klien (R11.3), yang sengaja tidak pernah jatuh balik.
    expect(await totalSalesOf(clientId)).toBeCloseTo(20_000_000, 0);
  });

  it('terbitkanUlangKiriman memulihkan kontribusi toko setelah cabut', async () => {
    const { clientId, cpId } = await fixtureDenganGmv('TikTok Shop', '2026-07-01', 25_000_000);
    const id = await kirimDanTerbitkan(cpId, '2026-07-01');
    await cabutKiriman(sql, ownerActor(), id, 'sementara ditarik');
    expect(await totalSalesOf(clientId)).toBe(0);

    // terbitkanUlangKiriman menolak MSG_TAK_ADA_REVISI kalau nol revisi BARU
    // sejak paku terakhir (R4/R5) — perlu satu revisi insight baru dulu.
    await simpanInsightKiriman(sql, ownerActor(), id, {
      ringkasan: 'Revisi setelah cabut', poin: ['x'], rekomendasi_tinggi: [],
      rekomendasi_sedang: [], outlook: 'o', indikator: [],
    });
    await terbitkanUlangKiriman(sql, ownerActor(), id);
    expect(await totalSalesOf(clientId)).toBeCloseTo(25_000_000, 0);
  });

  it('menulis baris audit total_sales_recomputed dengan source pdt (E-01)', async () => {
    const { clientId, cpId } = await fixtureDenganGmv('TikTok Shop', '2026-07-01', 15_000_000);
    await kirimDanTerbitkan(cpId, '2026-07-01');

    const rows = await sql<{ before_json: { total_sales: string }; after_json: { total_sales: string; source: string } }[]>`
      select before_json, after_json from audit_log
       where entity_type = 'client' and entity_id = ${clientId} and action = 'total_sales_recomputed'
       order by id desc limit 1`;
    expect(rows).toHaveLength(1);
    expect(rows[0].before_json.total_sales).toBe('0.00');
    expect(rows[0].after_json.source).toBe('pdt');
    expect(Number(rows[0].after_json.total_sales)).toBeCloseTo(15_000_000, 0);
  });
});

describeDb('M20 Gelombang E — recomputeAdsMetricEntriesPdt (E-03)', () => {
  let adsSeq = 0;
  const adsUid = (p: string): string => `${p}-ZPDT-ADS-${Date.now() % 100000}-${adsSeq++}`;
  const actorAdsPdt = { employeeId: OWNER_AM, role: permission.makeRole({ division: 'Ads', level: 'staff' }) };

  /** Toko + kampanye Ads `[Active]` overlap [start,end] milik toko itu (service→brief→campaign, pola sama report.shopee.domain.test.ts). */
  async function seedCampaign(clientId: string, adsPlatform: string, start: string, end: string): Promise<string> {
    const svc = adsUid('SVC');
    await sql`
      insert into services (id, client_id, master_service_id, master_version_no, name,
        standard_price, commission_rule, status, requires_strategy_plan, created_by)
      values (${svc}, ${clientId}, 'MSV-X', 1, 'Svc', '10000000.00', 'rule', '[In Execution]', false, ${OWNER_AM})`;
    const brief = adsUid('BRF');
    await sql`
      insert into briefs (id, service_id, title, status, assigned_division, deliverable_type,
        quantity_target, priority, recurring, created_by)
      values (${brief}, ${svc}, 'Brief Ads', '[In Progress]', 'Ads', 'Campaign', 1, 'High', false, ${OWNER_AM})`;
    const input: CampaignInput = {
      platform: adsPlatform, objective: 'Sales', budget: '8000000', startDate: start, endDate: end,
      targetKpi: 'ROAS ≥ 4x', tipeIklan: 'GMV Max Product',
    };
    // Tanggal mulai sudah lewat ⇒ langsung [Active] (ADS-MULAI-OTOMATIS); tanggal
    // depan tinggal di [Setting].
    const c = await createCampaign(sql, actorAdsPdt, brief, input);
    return c.id;
  }

  /**
   * Toko baru + satu baris `pdt_fact_ads` (biaya/gmv) untuk (cpId, periodeAwalBulan).
   * `batchId` dikembalikan supaya sumber KEDUA (uji Σ-gabung) memakai batch
   * yang SAMA — `uq_pdt_upload_batch_verified` hanya mengizinkan SATU batch
   * `verified` per (client_platform_id, periode_mulai, periode_selesai).
   */
  async function fixtureDenganFactAds(
    platform: 'TikTok Shop' | 'Shopee', periodeAwalBulan: string, sumber: string, biaya: number, gmv: number,
    tujuan: 'upper' | 'lower' = 'lower',
  ): Promise<{ clientId: string; cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    const [batch] = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${cpId}, ${platform === 'TikTok Shop' ? 'tiktok' : 'shopee'}, ${periodeAwalBulan}::date,
        (${periodeAwalBulan}::date + interval '1 month' - interval '1 day')::date, 'verified',
        ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${cpId}, ${sumber}, 'K1', ${periodeAwalBulan}::date, ${batch.id}, ${pdtCore.PDT_PARSER_VERSI}, ${biaya}, ${gmv}, ${tujuan})`;
    return { clientId, cpId, batchId: batch.id };
  }

  async function kirimDanTerbitkanAds(cpId: number, periodeAwalBulan: string): Promise<number> {
    const d = await kirimLaporanPdt(sql, ownerActor(), cpId, periodeAwalBulan);
    await terbitkanKiriman(sql, ownerActor(), d.id);
    return Number(d.id); // bigint-as-string quirk (postgres.js) — sama pola client-portal.test.ts
  }

  async function pdtMetricEntriesFor(
    cpId: number, periodeAwalBulan: string,
  ): Promise<{ campaign_id: string; spend: string; gmv: string; entry_method: string; source: string | null }[]> {
    return sql<{ campaign_id: string; spend: string; gmv: string; entry_method: string; source: string | null }[]>`
      select campaign_id, spend, gmv, entry_method, source from metric_entries
       where pdt_client_platform_id = ${cpId} and pdt_periode = ${periodeAwalBulan}::date
       order by id`;
  }

  afterEach(async () => {
    if (!sql) return;
    // Anak sebelum induk (client_platforms/clients dibersihkan afterEach global
    // di luar blok ini) — services→briefs→ad_campaigns→metric_entries semuanya
    // ditandai OWNER_AM di sini, bukan pola 'ZZ-%' yang dipakai fixture PDT lain.
    await sql`delete from metric_entry_assets where metric_entry_id in (select id from metric_entries where entered_by in (${OWNER_AM}, 'SYSTEM'))`;
    await sql`delete from metric_entries where entered_by in (${OWNER_AM}, 'SYSTEM')`;
    await sql`delete from ad_campaigns where created_by = ${OWNER_AM}`;
    await sql`delete from briefs where created_by = ${OWNER_AM}`;
    await sql`delete from services where created_by = ${OWNER_AM}`;
  });

  it('satu kampanye Shopee Ads aktif overlap → MTR- dapat total penuh, entry_method=File Export, source=pdt', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    const campaign = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    await kirimDanTerbitkanAds(cpId, '2026-08-01');

    const rows = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(rows).toHaveLength(1);
    expect(rows[0].campaign_id).toBe(campaign);
    expect(Number(rows[0].spend)).toBeCloseTo(5_000_000, 2);
    expect(Number(rows[0].gmv)).toBeCloseTo(40_000_000, 2);
    expect(rows[0].entry_method).toBe('File Export');
    expect(rows[0].source).toBe('pdt');
  });

  it('Σ semua sumber ads PDT toko+bulan digabung sebelum di-split (bukan per kampanye_id)', async () => {
    const { clientId, cpId, batchId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 3_000_000, 20_000_000);
    // Sumber KEDUA periode yang sama, batch YANG SAMA (uq_pdt_upload_batch_verified
    // hanya izinkan satu batch verified per toko+periode) — Σ harus 3jt+2jt=5jt
    // spend, 20jt+20jt=40jt gmv.
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${cpId}, 'shopee_ads_live', 'K2', '2026-08-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 2_000_000, 20_000_000, 'lower')`;
    const campaign = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    await kirimDanTerbitkanAds(cpId, '2026-08-01');

    const [row] = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(Number(row.spend)).toBeCloseTo(5_000_000, 2);
    expect(Number(row.gmv)).toBeCloseTo(40_000_000, 2);
  });

  it('F-02 guardrail: baris tujuan=upper (TikTok Ads Manager) DIKELUARKAN dari Σ ROAS Attainment', async () => {
    const { clientId, cpId, batchId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 3_000_000, 20_000_000, 'lower');
    // Baris upper-funnel di toko+periode YANG SAMA — mensimulasikan Gelombang F
    // (TikTok Ads Manager) menulis ke pdt_fact_ads sebelum modulnya sendiri ada;
    // Σ HARUS tetap 3jt/20jt (hanya baris 'lower'), bukan 8jt/70jt (kedua baris).
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${cpId}, 'tt_ads_manager_consideration', 'AWARENESS-1', '2026-08-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 5_000_000, 50_000_000, 'upper')`;
    const campaign = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    await kirimDanTerbitkanAds(cpId, '2026-08-01');

    const [row] = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(row.campaign_id).toBe(campaign);
    expect(Number(row.spend)).toBeCloseTo(3_000_000, 2);
    expect(Number(row.gmv)).toBeCloseTo(20_000_000, 2);
  });

  it('F-02 guardrail: HANYA baris tujuan=upper di toko+periode → nol entri (gerbang spend/gmv > 0 tidak terpicu oleh upper)', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'tt_ads_manager_consideration', 5_000_000, 50_000_000, 'upper');
    await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    await kirimDanTerbitkanAds(cpId, '2026-08-01');

    const rows = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(rows).toHaveLength(0);
  });

  it('DUA kampanye overlap → split EVENLY, Σ merekonstruksi total penuh', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    const a = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    const b = await seedCampaign(clientId, 'Shopee Ads', '2026-08-15', '2026-09-15'); // overlap parsial tetap dihitung
    await kirimDanTerbitkanAds(cpId, '2026-08-01');

    const [ea] = await pdtMetricEntriesFor(cpId, '2026-08-01').then((r) => r.filter((x) => x.campaign_id === a));
    const [eb] = await pdtMetricEntriesFor(cpId, '2026-08-01').then((r) => r.filter((x) => x.campaign_id === b));
    expect(Number(ea.spend)).toBeCloseTo(2_500_000, 2);
    expect(Number(eb.spend)).toBeCloseTo(2_500_000, 2);
    expect(Number(ea.gmv) + Number(eb.gmv)).toBeCloseTo(40_000_000, 2);
  });

  it('nol kampanye Ads overlap → nol entri, kiriman tetap terbit normal', async () => {
    const { cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    const id = await kirimDanTerbitkanAds(cpId, '2026-08-01');
    expect(id).toBeGreaterThan(0);
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(0);
  });

  it('nol data pdt_fact_ads untuk periode itu → nol entri meski ada kampanye aktif', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    await kirimDanTerbitkanAds(cpId, '2026-08-01');
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(0);
  });

  /** Riwayat jeda sintetis bertanggal terkendali (`audit_log` append-only). */
  async function transisi(campaign: string, action: string, ymd: string): Promise<void> {
    await sql`
      insert into audit_log (entity_type, entity_id, actor_employee_id, action, created_at, created_by)
      values ('ad_campaign', ${campaign}, ${OWNER_AM}, ${`transition:${action}`}, ${`${ymd}T05:00:00Z`}, ${OWNER_AM})`;
  }

  it('ADS-ROAS-BULAN-TAYANG: kampanye yang dijeda SEPANJANG bulan bukan kandidat; yang dijeda SESUDAH bulannya tetap', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    const penuh = await seedCampaign(clientId, 'Shopee Ads', '2026-07-01', '2026-08-31');
    await transisi(penuh, '[Active]->[Paused]', '2026-07-20');
    const sesudah = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    await transisi(sesudah, '[Active]->[Paused]', '2026-09-10');
    await sql`update ad_campaigns set status = '[Paused]' where id in ${sql([penuh, sesudah])}`;
    await kirimDanTerbitkanAds(cpId, '2026-08-01');
    expect((await pdtMetricEntriesFor(cpId, '2026-08-01')).map((r) => r.campaign_id)).toEqual([sesudah]);
  });

  it('ADS-ROAS-BULAN-TAYANG: kampanye [Ended] tetap mendapat ROAS bulan tayangnya, bukan bulan sesudahnya', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    const tayang = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    const lebihAwal = await seedCampaign(clientId, 'Shopee Ads', '2026-07-01', '2026-07-31');
    const takPernah = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    await sql`update ad_campaigns set status = '[Ended]', iklan_selesai = '2026-08-31' where id = ${tayang}`;
    await sql`update ad_campaigns set status = '[Ended]', iklan_selesai = '2026-07-31' where id = ${lebihAwal}`;
    // Diakhiri dari [Setting] tanpa pernah tayang.
    await sql`update ad_campaigns set status = '[Ended]', iklan_mulai = null where id = ${takPernah}`;
    await kirimDanTerbitkanAds(cpId, '2026-08-01');
    const rows = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(rows.map((r) => r.campaign_id)).toEqual([tayang]);
    expect(Number(rows[0].spend)).toBeCloseTo(5_000_000, 2);
  });

  it('rekonsiliasiMetrikAdsPdt: kampanye yang baru tercatat jalan sesudah laporan terbit menyusul dapat ROAS, sekali saja', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    await kirimDanTerbitkanAds(cpId, '2026-08-01');
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(0);
    const satu = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    const dua = await seedCampaign(clientId, 'Shopee Ads', '2026-08-15', '2026-09-30');

    const punyaKita = (r: Awaited<ReturnType<typeof rekonsiliasiMetrikAdsPdt>>) =>
      r.ditulisUlang.filter((x) => x.clientPlatformId === Number(cpId));
    expect(punyaKita(await rekonsiliasiMetrikAdsPdt(sql))).toEqual([{ clientPlatformId: Number(cpId), periode: '2026-08-01' }]);
    const rows = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(rows.map((r) => r.campaign_id).sort()).toEqual([satu, dua].sort());
    expect(rows.reduce((t, r) => t + Number(r.spend), 0)).toBeCloseTo(5_000_000, 2);

    const lagi = await rekonsiliasiMetrikAdsPdt(sql);
    expect(punyaKita(lagi)).toEqual([]);
    expect(lagi.gagal).toEqual([]);
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(2);
  });

  it('platform TikTok Shop memetakan ke ad_campaigns.platform "TikTok Shop Ads"', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('TikTok Shop', '2026-08-01', 'tt_ads_product', 1_000_000, 8_000_000);
    const campaign = await seedCampaign(clientId, 'TikTok Shop Ads', '2026-08-01', '2026-08-31');
    await kirimDanTerbitkanAds(cpId, '2026-08-01');
    const [row] = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(row.campaign_id).toBe(campaign);
    expect(Number(row.spend)).toBeCloseTo(1_000_000, 2);
  });

  it('R6/E-02: cabutKiriman menghapus entri PDT periode itu, DALAM transaksi yang sama', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    const id = await kirimDanTerbitkanAds(cpId, '2026-08-01');
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(1);

    await cabutKiriman(sql, ownerActor(), id, 'salah data ads');
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(0);
  });

  it('terbitkanUlangKiriman menulis ULANG (bukan menumpuk) angka pdt_fact_ads terkini — bukan duplikat generasi lama', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    const campaign = await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    const id = await kirimDanTerbitkanAds(cpId, '2026-08-01');
    expect(Number((await pdtMetricEntriesFor(cpId, '2026-08-01'))[0].spend)).toBeCloseTo(5_000_000, 2);

    await cabutKiriman(sql, ownerActor(), id, 'revisi angka ads');
    // AM mengoreksi angka pdt_fact_ads periode ini (mis. re-upload) — biaya turun ke 2jt.
    await sql`update pdt_fact_ads set biaya = 2_000_000 where client_platform_id = ${cpId} and periode = '2026-08-01'::date`;
    await simpanInsightKiriman(sql, ownerActor(), id, {
      ringkasan: 'Revisi setelah cabut', poin: ['x'], rekomendasi_tinggi: [],
      rekomendasi_sedang: [], outlook: 'o', indikator: [],
    });
    await terbitkanUlangKiriman(sql, ownerActor(), id);

    const rows = await pdtMetricEntriesFor(cpId, '2026-08-01');
    expect(rows).toHaveLength(1); // ditulis ULANG, bukan ditumpuk jadi 2
    expect(rows[0].campaign_id).toBe(campaign);
    expect(Number(rows[0].spend)).toBeCloseTo(2_000_000, 2);
  });

  it('menghapus baris metric_entry_assets yang tertaut sebelum menghapus metric_entries (FK tanpa CASCADE)', async () => {
    const { clientId, cpId } = await fixtureDenganFactAds('Shopee', '2026-08-01', 'shopee_ads_cpc', 5_000_000, 40_000_000);
    await seedCampaign(clientId, 'Shopee Ads', '2026-08-01', '2026-08-31');
    const id = await kirimDanTerbitkanAds(cpId, '2026-08-01');
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(1);

    // Cabut + Terbitkan-Ulang dua kali berturut-turut tidak boleh gagal FK
    // (baris metric_entry_assets, kalau ada, harus ikut terhapus sebelum baris
    // metric_entries induknya) — kampanye ini tidak punya Aset tertaut sama
    // sekali (nol Creative Asset di-seed), jadi ini menguji jalur kosongnya
    // tidak melempar error, bukan jalur ber-aset (yang butuh fixture M7 penuh).
    await cabutKiriman(sql, ownerActor(), id, 'coba lagi');
    await simpanInsightKiriman(sql, ownerActor(), id, {
      ringkasan: 'r', poin: ['x'], rekomendasi_tinggi: [], rekomendasi_sedang: [], outlook: 'o', indikator: [],
    });
    await expect(terbitkanUlangKiriman(sql, ownerActor(), id)).resolves.toBeDefined();
    expect(await pdtMetricEntriesFor(cpId, '2026-08-01')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// listRiwayatBatchPdt (G1-09 sub-langkah 3, bullet 4) — riwayat SELURUH batch
// satu toko (termasuk `ditolak`, Rule 10 diagnosis-tanpa-upload-ulang),
// terbaru dulu, dengan `paketStatus` turunan (tersedia/kedaluwarsa/legal_hold).
// Gerbang izin sama persis `canUploadBatch` (`loadClientPlatformUntukPdt`
// langsung, BUKAN delegasi lewat commit/preview) — pola pengujian sama dengan
// describe `riwayatKirimanPdt` di atas: satu Forbidden, satu NotFound, sisanya
// membuktikan bentuk+urutan+turunan `paketStatus`.
// ---------------------------------------------------------------------------
describeDb('listRiwayatBatchPdt (G1-09 sub-langkah 3) — riwayat batch + status paket, terbaru dulu', () => {
  async function fixture(platform: 'TikTok Shop' | 'Shopee' = 'TikTok Shop'): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    return { clientId, cpId };
  }

  let riwayatPeriodeSeq = 0;
  async function insertBatchRow(
    clientId: string,
    cpId: number,
    opts: {
      platform?: 'tiktok' | 'shopee';
      status?: string;
      alasanDitolak?: string | null;
      reconcileDeltaPct?: number | null;
      legalHold?: boolean;
      rawDihapusPada?: Date | null;
      retensiSampai?: string;
    } = {},
  ): Promise<number> {
    const bulan = 1 + (riwayatPeriodeSeq++ % 12);
    const periodeMulai = `2021-${String(bulan).padStart(2, '0')}-01`;
    const status = opts.status ?? 'verified';
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status,
         alasan_ditolak, reconcile_delta_pct, parser_versi, retensi_sampai, retensi_alasan,
         raw_path, raw_bytes, legal_hold, raw_dihapus_pada, dibuat_oleh)
      values
        (${clientId}, ${cpId}, ${opts.platform ?? 'tiktok'}, ${periodeMulai}::date,
         (${periodeMulai}::date + interval '1 month' - interval '1 day')::date, ${status},
         ${status === 'ditolak' ? (opts.alasanDitolak ?? '[ditolak uji]') : null},
         ${opts.reconcileDeltaPct ?? null}, 1, ${opts.retensiSampai ?? '2999-01-01'}::date, 'default',
         ${`ZPDT-RIWAYAT/${cpId}/${riwayatPeriodeSeq}.zip`}, 1000, ${opts.legalHold ?? false},
         ${opts.rawDihapusPada ?? null}, ${OWNER_AM})
      returning id`;
    return Number(rows[0].id); // bigint — driver mengembalikan string (lihat komentar `listRiwayatBatchPdt`).
  }

  it('client_platform_id tidak ada ⇒ NotFoundError', async () => {
    await expect(listRiwayatBatchPdt(sql, ownerActor(), 999_999_999)).rejects.toThrow(NotFoundError);
  });

  it('AM bukan pemilik ⇒ ForbiddenError', async () => {
    const { cpId } = await fixture();
    await expect(listRiwayatBatchPdt(sql, otherAm(), cpId)).rejects.toThrow(ForbiddenError);
  });

  it('lead Account boleh membaca (lingkup sama canUploadBatch, bukan hanya pemilik)', async () => {
    const { clientId, cpId } = await fixture();
    await insertBatchRow(clientId, cpId);
    await expect(listRiwayatBatchPdt(sql, leadActor(), cpId)).resolves.toHaveLength(1);
  });

  it('toko yang belum pernah diunggahi batch ⇒ daftar kosong (BUKAN error)', async () => {
    const { cpId } = await fixture();
    await expect(listRiwayatBatchPdt(sql, ownerActor(), cpId)).resolves.toEqual([]);
  });

  it('batch verified biasa ⇒ paketStatus tersedia, retensiSampai terisi', async () => {
    const { clientId, cpId } = await fixture();
    const id = await insertBatchRow(clientId, cpId, { retensiSampai: '2030-06-15', reconcileDeltaPct: 0.42 });
    const riwayat = await listRiwayatBatchPdt(sql, ownerActor(), cpId);
    expect(riwayat).toEqual([{
      id,
      clientPlatformId: Number(cpId), // `insertClientPlatform` mengembalikan bigint sebagai string (lihat komentar `listRiwayatBatchPdt`).
      platform: 'tiktok',
      status: 'verified',
      alasanDitolak: null,
      reconcileDeltaPct: 0.42,
      periodeMulai: riwayat[0].periodeMulai,
      periodeSelesai: riwayat[0].periodeSelesai,
      dibuatPada: riwayat[0].dibuatPada,
      dibuatOleh: OWNER_AM,
      paketStatus: 'tersedia',
      retensiSampai: '2030-06-15',
      menggantikanBatchId: null,
      koreksiIdentitas: null,
      faktaHarianMulai: null,
      faktaHarianSelesai: null,
      perbaikan: [],
    }]);
  });

  it('batch ditolak ⇒ status+alasanDitolak tampil, TETAP masuk daftar (Rule 10: diagnosis tanpa upload ulang)', async () => {
    const { clientId, cpId } = await fixture();
    await insertBatchRow(clientId, cpId, { status: 'ditolak', alasanDitolak: '[selisih rekonsiliasi GMV 3.10% melebihi ambang 0.5%]' });
    const [r] = await listRiwayatBatchPdt(sql, ownerActor(), cpId);
    expect(r.status).toBe('ditolak');
    expect(r.alasanDitolak).toBe('[selisih rekonsiliasi GMV 3.10% melebihi ambang 0.5%]');
    expect(r.paketStatus).toBe('tersedia'); // paket ZIP-nya sendiri belum dipurge — beda dari status batch
  });

  it('legal_hold=true ⇒ paketStatus legal_hold, mengalahkan raw_dihapus_pada (tidak pernah dipurge)', async () => {
    const { clientId, cpId } = await fixture();
    await insertBatchRow(clientId, cpId, { legalHold: true, retensiSampai: '2020-01-01' });
    const [r] = await listRiwayatBatchPdt(sql, ownerActor(), cpId);
    expect(r.paketStatus).toBe('legal_hold');
    expect(r.retensiSampai).toBe('2020-01-01');
  });

  it('raw_dihapus_pada terisi ⇒ paketStatus kedaluwarsa, retensiSampai null (paket sudah tidak ada untuk ditampilkan)', async () => {
    const { clientId, cpId } = await fixture();
    await insertBatchRow(clientId, cpId, { rawDihapusPada: new Date('2024-01-01T00:00:00Z') });
    const [r] = await listRiwayatBatchPdt(sql, ownerActor(), cpId);
    expect(r.paketStatus).toBe('kedaluwarsa');
    expect(r.retensiSampai).toBeNull();
  });

  it('banyak batch ⇒ terbaru dulu (id desc), isolasi per client_platform_id', async () => {
    const { clientId: clientA, cpId: cpA } = await fixture('TikTok Shop');
    const { clientId: clientB, cpId: cpB } = await fixture('Shopee');
    const a1 = await insertBatchRow(clientA, cpA);
    const a2 = await insertBatchRow(clientA, cpA);
    await insertBatchRow(clientB, cpB, { platform: 'shopee' });

    const riwayatA = await listRiwayatBatchPdt(sql, ownerActor(), cpA);
    expect(riwayatA.map((r) => r.id)).toEqual([a2, a1]);
    expect(riwayatA.every((r) => r.clientPlatformId === Number(cpA))).toBe(true);

    const riwayatB = await listRiwayatBatchPdt(sql, ownerActor(), cpB);
    expect(riwayatB).toHaveLength(1);
    expect(riwayatB[0].platform).toBe('shopee');
  });
});

// ---------------------------------------------------------------------------
// konfirmasiIdentitasBatch (G1-09-KONFIRMASI-IDENTITAS, Rule 2 Shopee/Rule 4
// TikTok) — AM mengonfirmasi SEKALI usulan identitas yang `commitUploadBatch`
// sudah menulis ke `identitas_sumber` untuk batch `identitas_belum_terikat`.
// Fixture batch dibangun lewat `commitUploadBatch` SUNGGUHAN (bukan insert SQL
// langsung) — pola sama describe "status batch dari identitas (Rule 2-4)" di
// atas — supaya `identitas_sumber` persis bentuk yang sungguhan ditulis.
// ---------------------------------------------------------------------------
describeDb('konfirmasiIdentitasBatch (G1-09-KONFIRMASI-IDENTITAS) — Rule 2/4, satu kali', () => {
  it('batch_id tidak ada ⇒ NotFoundError', async () => {
    await expect(konfirmasiIdentitasBatch(sql, ownerActor(), 999_999_999)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('AM bukan pemilik ⇒ ForbiddenError, shop_id TIDAK berubah', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', null);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    expect(persiapan.status).toBe('identitas_belum_terikat');

    await expect(konfirmasiIdentitasBatch(sql, otherAm(), persiapan.batchId)).rejects.toBeInstanceOf(ForbiddenError);
    const cp = await sql`select shop_id from client_platforms where id = ${cpId}`;
    expect(cp[0].shop_id).toBeNull();
  });

  it('batch bukan identitas_belum_terikat (mis. sudah ditolak) ⇒ ValidationError', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', 'SHOP-LAMA');
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    expect(persiapan.status).toBe('ditolak');

    await expect(konfirmasiIdentitasBatch(sql, ownerActor(), persiapan.batchId))
      .rejects.toThrow('[batch ini tidak sedang menunggu konfirmasi identitas]');
  });

  it('Shopee: mengikat client_platforms.shop_id dari identitas_sumber, mencatat audit, TIDAK mengubah status pdt_upload_batch (tugas reparse pemanggil)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', null);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    expect(persiapan.status).toBe('identitas_belum_terikat');
    // markRawStored — dipanggil route SEGERA setelah commitUploadBatch (unggah ke path final);
    // dipanggil manual di sini karena tes ini memanggil commitUploadBatch domain langsung,
    // bukan lewat route (yang juga meng-upload byte ke Storage) — supaya rawPath TERISI,
    // sama seperti kondisi nyata konfirmasiIdentitasBatch selalu menemuinya.
    const rawPath = `${clientId}/${cpId}/2026-07-31/${persiapan.batchId}.zip`;
    await markRawStored(sql, persiapan.batchId, rawPath, { sha256: 'x', bytes: 100, entri: 1, entriDilewati: 0 });

    const hasil = await konfirmasiIdentitasBatch(sql, ownerActor(), persiapan.batchId);
    expect(hasil).toEqual({
      batchId: persiapan.batchId,
      clientPlatformId: Number(cpId), // client_platforms.id bigint — driver mengembalikan string, domain mengonversi (lihat komentar `listRiwayatBatchPdt`).
      platform: 'shopee',
      nilaiDiikat: '938284780',
      rawPath,
      rawDihapusPada: null,
    });

    const cp = await sql`select shop_id from client_platforms where id = ${cpId}`;
    expect(cp[0].shop_id).toBe('938284780');

    const batchRow = await loadBatch(persiapan.batchId);
    expect(batchRow.status).toBe('identitas_belum_terikat'); // reparse belum dijalankan domain — itu tugas route

    const audit = await sql<{ n: string }[]>`
      select count(*) as n from audit_log
       where entity_type = 'client_platforms' and entity_id = ${String(cpId)}
         and action = 'pdt_identitas_dikonfirmasi'`;
    expect(Number(audit[0].n)).toBe(1);
  });

  it('Shopee: konfirmasi kedua untuk shop_id yang sama ⇒ ValidationError, tidak menimpa', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', null);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    await konfirmasiIdentitasBatch(sql, ownerActor(), persiapan.batchId);

    await expect(konfirmasiIdentitasBatch(sql, ownerActor(), persiapan.batchId))
      .rejects.toThrow('[shop_id toko ini sudah terikat sebelumnya — konfirmasi ini tidak berlaku lagi]');
    const cp = await sql`select shop_id from client_platforms where id = ${cpId}`;
    expect(cp[0].shop_id).toBe('938284780');
  });

  it('TikTok: mengikat APPEND ke client_platforms.akun_konten_toko (array), mencatat audit', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [ttVideoBerkasDenganPeriode('v.xlsx', 'kreator-a', '01/07/2026 - 31/07/2026')], []);
    // Sejak 2026-12-11 commit TikTok tidak lagi menghasilkan `identitas_belum_terikat` (non-blocking).
    // Batch LAMA di produksi masih bisa berada di status itu — disimulasikan langsung.
    expect(persiapan.status).toBe('parsing');
    await sql`update pdt_upload_batch set status = 'identitas_belum_terikat' where id = ${persiapan.batchId}`;

    const hasil = await konfirmasiIdentitasBatch(sql, ownerActor(), persiapan.batchId);
    expect(hasil.nilaiDiikat).toBe('kreator-a');
    expect(hasil.platform).toBe('tiktok');

    const cp = await sql<{ akun_konten_toko: string[] }[]>`select akun_konten_toko from client_platforms where id = ${cpId}`;
    expect(cp[0].akun_konten_toko).toEqual(['kreator-a']);

    const audit = await sql<{ n: string }[]>`
      select count(*) as n from audit_log
       where entity_type = 'client_platforms' and entity_id = ${String(cpId)}
         and action = 'pdt_identitas_dikonfirmasi'`;
    expect(Number(audit[0].n)).toBe(1);
  });

});

// ---------------------------------------------------------------------------
// P8/RC-6 — identitas TikTok lintas berkas (F1) + koreksi akun_konten_toko dari
// batch yang ditolak karena identitas (F2). Keputusan Yohan 2026-10-20,
// `docs/decisions/2026-10-20-pdt-identitas-tiktok-koreksi.md`. Fixture meniru
// kasus Medikam (batch #38): seluruh baris ekspor ber-ID Kreator
// 7494549916237546503 sementara yang terikat 7329668450138162177.
// ---------------------------------------------------------------------------
const ID_TERIKAT_LAMA = '7329668450138162177';
const ID_BERKAS = '7494549916237546503';

/** `tt_video` ber-preamble periode Juli 2026 dengan `n` baris, semua ber-ID Kreator `idKreator`. */
function ttVideoBanyak(nama: string, idKreator: string, n: number): PdtPreviewBerkasInput {
  return ttVideoBerkasLengkap(
    nama,
    '01/07/2026 - 31/07/2026',
    Array.from({ length: n }, (_, i) => [idKreator, `V${i}`, '100', '10', '2', '5', '50000'] as [string, string, string, string, string, string, string]),
  );
}

function ttLiveBanyak(nama: string, idKreator: string, n: number): PdtPreviewBerkasInput {
  return ttLiveBerkas(
    nama,
    Array.from({ length: n }, (_, i) => [idKreator, 'Toko', `2026/07/${String((i % 28) + 1).padStart(2, '0')}/ ${String(i % 24).padStart(2, '0')}:06`, '0h 5min', '100', '0', '10', '0%'] as [string, string, string, string, string, string, string, string]),
  );
}

describeDb('P8/RC-6 F1 — ID Kreator terbanyak LINTAS berkas TikTok (bukan berkas pertama)', () => {
  it('batch campuran: tt_live 5 baris A lebih dulu, tt_video 200 baris B, + tt_affiliate_video kreator lain ⇒ usulan B', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, null);
    const aff = ttAffiliateVideoBerkas('[aff]-video.xlsx', Array.from({ length: 300 }, (_, i) => barisAffiliate({ 5: `kreator-aff-${i % 3}`, 12: `VA-${i}` })));
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [ttLiveBanyak('live.xlsx', 'A', 5), ttVideoBanyak('video.xlsx', 'B', 200), aff], []);
    expect(persiapan.identitas.status).toBe('cocok'); // non-blocking sejak 2026-12-11
    expect((persiapan.identitas as { peringatan?: string }).peringatan).toContain('B');
    const row = await loadBatch(persiapan.batchId);
    expect(row.identitas_sumber).toMatchObject({ id_kreator: 'B', jumlah_baris: 200, jumlah_berkas: 1 });
  });

  it('Medikam: tt_video 242 + tt_live 49 baris ber-ID baru vs akun terikat lama ⇒ TIDAK ditolak lagi (2026-12-11), peringatan + usulan tersimpan', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, [ID_TERIKAT_LAMA]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [ttVideoBanyak('[bisnis]-Video.xlsx', ID_BERKAS, 242), ttLiveBanyak('[bisnis]-Live.xlsx', ID_BERKAS, 49)], []);
    expect(persiapan.status).toBe('parsing'); // tanpa pasangan rekonsiliasi; BUKAN ditolak
    const row = await loadBatch(persiapan.batchId);
    expect(row.alasan_ditolak).toBeNull();
    expect(row.identitas_sumber).toMatchObject({ id_kreator: ID_BERKAS, jumlah_baris: 291, jumlah_berkas: 2 });
    expect(String((row.identitas_sumber as { peringatan?: string }).peringatan)).toContain(ID_TERIKAT_LAMA);
    expect((await loadFactContent(cpId)).every((r) => r.is_akun_toko === false)).toBe(true);
  });

  it('berkas tt_affiliate_video saja tidak memberi sinyal identitas (kreator lain)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, [ID_TERIKAT_LAMA]);
    const aff = ttAffiliateVideoBerkas('[aff]-video.xlsx', [barisAffiliate({ 12: 'VA-1' })]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [aff], []);
    expect(persiapan.identitas.status).toBe('tidak_dapat_divalidasi');
  });
});

describeDb('P8/RC-6 F2 — koreksi akun_konten_toko dari batch ditolak-identitas (Lead Account/Director)', () => {
  const leadAcc = leadActor;

  async function batchMedikam(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop', null, [ID_TERIKAT_LAMA]);
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [ttVideoBanyak('[bisnis]-Video.xlsx', ID_BERKAS, 242), ttLiveBanyak('[bisnis]-Live.xlsx', ID_BERKAS, 49)], []);
    // Sejak 2026-12-11 batch seperti ini TIDAK lagi ditolak. 15 batch LAMA di produksi masih
    // `ditolak` dengan pesan ini — disimulasikan supaya jalur koreksi untuk mereka tetap teruji.
    await sql`
      update pdt_upload_batch
         set status = 'ditolak',
             alasan_ditolak = ${`[ID Kreator di berkas (${ID_BERKAS}) tidak terdaftar di akun_konten_toko klien (${ID_TERIKAT_LAMA})]`}
       where id = ${persiapan.batchId}`;
    return { cpId, batchId: Number(persiapan.batchId) }; // bigint datang sebagai string dari driver
  }

  async function akunKonten(cpId: number): Promise<string[]> {
    const rows = await sql<{ akun_konten_toko: string[] }[]>`select akun_konten_toko from client_platforms where id = ${cpId}`;
    return rows[0].akun_konten_toko;
  }

  it('lead_acc mode ganti ⇒ akun_konten_toko = [ID berkas], audit akun_konten_toko_koreksi, reparse ⇒ batch tidak lagi ditolak', async () => {
    const { cpId, batchId } = await batchMedikam();
    const hasil = await konfirmasiIdentitasBatch(sql, leadAcc(), batchId, { mode: 'ganti', alasan: 'akun lama salah ikat' });
    expect(hasil).toMatchObject({ batchId, clientPlatformId: Number(cpId), platform: 'tiktok', nilaiDiikat: ID_BERKAS });
    expect(await akunKonten(cpId)).toEqual([ID_BERKAS]);

    const audit = await sql<{ before_json: unknown; after_json: unknown; actor_employee_id: string }[]>`
      select before_json, after_json, actor_employee_id from audit_log
       where entity_type = 'client_platform' and entity_id = ${String(cpId)} and action = 'akun_konten_toko_koreksi'`;
    expect(audit).toHaveLength(1);
    expect(audit[0].before_json).toEqual({ akun_konten_toko: [ID_TERIKAT_LAMA] });
    expect(audit[0].after_json).toEqual({ akun_konten_toko: [ID_BERKAS], mode: 'ganti', batch_id: batchId, alasan: 'akun lama salah ikat' });
    expect(audit[0].actor_employee_id).toBe('ZPDT-SPV-DB');

    // Jalur proses ulang yang SAMA dengan sesudah konfirmasi identitas_belum_terikat (route memanggil reparsePdtBatch).
    const reparse = await reparsePdtBatch(sql, batchId, [ttVideoBanyak('[bisnis]-Video.xlsx', ID_BERKAS, 242), ttLiveBanyak('[bisnis]-Live.xlsx', ID_BERKAS, 49)]);
    expect(reparse.status).toBe('parsing'); // identitas cocok; tanpa pasangan rekonsiliasi berhenti di parsing
    const row = await loadBatch(batchId);
    expect(row.status).toBe('parsing');
    expect(row.alasan_ditolak).toBeNull();
    expect((await listRiwayatBatchPdt(sql, ownerActor(), cpId))[0].koreksiIdentitas).toBeNull();
  });

  it('director mode tambah ⇒ kedua nilai, tanpa duplikat bila diulang', async () => {
    const { cpId, batchId } = await batchMedikam();
    await konfirmasiIdentitasBatch(sql, director(), batchId, { mode: 'tambah', alasan: 'akun kedua sah' });
    expect(await akunKonten(cpId)).toEqual([ID_TERIKAT_LAMA, ID_BERKAS]);
    await konfirmasiIdentitasBatch(sql, director(), batchId, { mode: 'tambah', alasan: 'klik ulang' });
    expect(await akunKonten(cpId)).toEqual([ID_TERIKAT_LAMA, ID_BERKAS]);
  });

  it('am_owner dan ads_staff ⇒ ForbiddenError, akun_konten_toko tidak berubah', async () => {
    const { cpId, batchId } = await batchMedikam();
    await expect(konfirmasiIdentitasBatch(sql, ownerActor(), batchId, { mode: 'ganti', alasan: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(konfirmasiIdentitasBatch(sql, adsStaff(), batchId, { mode: 'ganti', alasan: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await akunKonten(cpId)).toEqual([ID_TERIKAT_LAMA]);
  });

  it('alasan kosong ⇒ ValidationError; mode tidak dikenal ⇒ ValidationError', async () => {
    const { cpId, batchId } = await batchMedikam();
    await expect(konfirmasiIdentitasBatch(sql, leadAcc(), batchId, { mode: 'ganti', alasan: '   ' }))
      .rejects.toThrow('[alasan koreksi akun konten toko wajib diisi]');
    await expect(konfirmasiIdentitasBatch(sql, leadAcc(), batchId, { mode: 'hapus' as never, alasan: 'x' }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(await akunKonten(cpId)).toEqual([ID_TERIKAT_LAMA]);
  });

  it('batch ditolak BUKAN karena identitas TikTok (Shopee ID Toko) ⇒ ValidationError', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', 'SHOP-LAMA');
    const persiapan = await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('a.xlsx', '938284780', '01/07/2026 - 31/07/2026')], []);
    expect(persiapan.status).toBe('ditolak');
    await expect(konfirmasiIdentitasBatch(sql, leadAcc(), persiapan.batchId, { mode: 'ganti', alasan: 'x' }))
      .rejects.toThrow('[batch ini tidak ditolak karena ID Kreator TikTok — koreksi akun konten toko tidak berlaku]');
  });
});

// ---------------------------------------------------------------------------
// rakitLaporanShopee — bagian "layanan": G4-03 aksi 1 (cancel rate) + aksi 7
// (GMV pesanan selesai), read-only PERMANEN (docs/DECISIONS.md 2026-09-18
// G4-03-DIVISI-STORE-OPS opsi c — TIDAK PERNAH menulis pdt_usulan).
// cancelRate diteruskan dari rakitInputSkorShopee (via hitungSkorShopee),
// BUKAN query kedua — satu sumber kebenaran dengan dimensi skor Conversion &
// Retention. gmvPesananSelesai dari pdt_fact_shop_daily basis 'dibayar',
// basis yang TIDAK dipakai kpi/kanal/dimensi skor mana pun (Rule 16 KPI
// laporan Shopee = 'siap_dikirim', skor Conversion & Retention = 'dibuat').
// ---------------------------------------------------------------------------
describeDb('rakitLaporanShopee — bagian "layanan" store-ops (G4-03 aksi 1/7)', () => {
  async function fixtureShopee(): Promise<{ cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const rows = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'shopee', '2026-07-01'::date, '2026-07-31'::date, 'verified', ${pdtCore.PDT_PARSER_VERSI}, '2027-07-31'::date, ${OWNER_AM})
      returning id`;
    return { cpId, batchId: rows[0].id };
  }

  it('cancelRate = Σ pesanan_dibatalkan / Σ pesanan basis dibuat; gmvPesananSelesai = Σ gmv basis dibayar — dua basis independen', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pesanan_dibatalkan)
      values (${cpId}, '2026-07-05'::date, 'dibuat', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 9_000_000, 100, 5_000, 5)`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'dibayar', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 7_000_000, 90, 5_000)`;
    // basis 'siap_dikirim' (KPI ringkas laporan, Rule 16) angka BEDA lagi — membuktikan gmvPesananSelesai bukan alias kpi.gmv.
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'siap_dikirim', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 6_500_000, 85, 5_000)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.layanan?.cancelRate).toBe(0.05);
    expect(hasil.layanan?.gmvPesananSelesai).toBe(7_000_000);
    expect(hasil.kpi.gmv).toBe(6_500_000);
  });

  it('basis dibuat tanpa kolom pesanan_dibatalkan terisi (berkas lama) ⇒ cancelRate null, BUKAN 0 (Rule 12)', async () => {
    const { cpId, batchId } = await fixtureShopee();
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'dibuat', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 9_000_000, 100, 5_000)`;
    // basis 'dibayar' terisi HANYA supaya whole-object 'layanan' tidak ikut collapse
    // ke null (bangunLaporanLayanan) — yang diuji baris ini murni cancelRate.
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung)
      values (${cpId}, '2026-07-05'::date, 'dibayar', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 5_000_000, 60, 5_000)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.layanan?.cancelRate).toBeNull();
    expect(hasil.layanan?.gmvPesananSelesai).toBe(5_000_000);
  });

  it('nol baris basis dibayar ⇒ gmvPesananSelesai null', async () => {
    const { cpId, batchId } = await fixtureShopee();
    // basis 'dibuat' terisi HANYA supaya whole-object 'layanan' tidak ikut collapse
    // ke null — yang diuji baris ini murni gmvPesananSelesai.
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pesanan_dibatalkan)
      values (${cpId}, '2026-07-05'::date, 'dibuat', 'shopee', ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 9_000_000, 100, 5_000, 3)`;

    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.layanan?.cancelRate).toBe(0.03);
    expect(hasil.layanan?.gmvPesananSelesai).toBeNull();
  });

  it('nol baris pdt_fact_shop_daily sama sekali, DAN nol chat/penalti ⇒ layanan seluruhnya null', async () => {
    const { cpId } = await fixtureShopee();
    const hasil = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(hasil.layanan).toBeNull();
  });
});

describeDb('PDT-ADS-BANTU-AM — divisi Ads membantu AM (unggah + sunting, bukan terbitkan)', () => {
  // Baris employees sungguhan: `pdt_laporan_kiriman.dikirim_oleh` dan
  // `pdt_laporan_insight.ditulis_oleh` ber-FK ke employees. Jabatan staff (bukan
  // lead) supaya tidak pernah menjadi penerima `leadsOfDivision` di berkas lain.
  const ADS_ID = 'ZPDT-ADS-DB';
  const adsActor = () => ({ employeeId: ADS_ID, role: permission.makeRole({ division: 'Ads', level: 'staff' }) });
  const creativeActor = () => ({ employeeId: 'ZPDT-CRE-DB', role: permission.makeRole({ division: 'Creative', level: 'staff' }) });

  beforeAll(async () => {
    if (!sql) return;
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${ADS_ID}, 'Ads Uji PDT', 'zpdt-ads-db@mea.co.id', 'Ads', 'Ads Specialist', true, 'SYSTEM')
      on conflict (employee_id) do nothing`;
  });

  // Berjalan SEBELUM afterEach global berkas ini (urutan stack vitest): brief/
  // services ber-FK ke clients, jadi harus hilang sebelum clients dihapus.
  afterEach(async () => {
    if (!sql) return;
    await sql`delete from briefs where id like 'BRF-ZPDT-ADS-%'`;
    await sql`delete from services where id like 'SVC-ZPDT-ADS-%'`;
  });

  afterAll(async () => {
    if (!sql) return;
    await sql`delete from employees where employee_id = ${ADS_ID}`;
  });

  let n = 0;
  /** Klien milik OWNER_AM + toko TikTok; `divisiBrief` null = klien tanpa brief sama sekali. */
  async function fixture(divisiBrief: 'Ads' | 'Creative' | null): Promise<{ cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    if (divisiBrief) {
      n += 1;
      const svc = `SVC-ZPDT-ADS-${Date.now() % 100000}-${n}`;
      await sql`
        insert into services (id, client_id, master_service_id, master_version_no, name,
                              standard_price, commission_rule, status, created_by)
        values (${svc}, ${clientId}, 'MS-ZPDT', 1, 'Jasa Iklan', 0, 'none', '[In Execution]', 'ZZ-TEST')`;
      await sql`
        insert into briefs (id, service_id, title, status, assigned_division, created_by)
        values (${'BRF-ZPDT-ADS-' + svc.slice(13)}, ${svc}, 'brief', '[Draft]', ${divisiBrief}, 'ZZ-TEST')`;
    }
    return { cpId };
  }

  const DRAFT = {
    ringkasan: 'Ringkasan dari tim Ads',
    poin: ['ROAS GMV Max naik setelah anggaran harian dinaikkan'],
    rekomendasi_tinggi: [{ judul: 'Skala kampanye Product', target: 'ROAS 8', dampak: 'GMV +15%', timeline: '2 minggu' }],
    rekomendasi_sedang: [],
    outlook: 'Outlook dari tim Ads',
    indikator: [{ nama: 'ROAS', target: '8' }],
  };

  it('klien ber-brief Ads: Ads boleh siapkan unggah, baca laporan, dan Kirim ke Klien', async () => {
    const { cpId } = await fixture('Ads');
    await expect(siapkanUploadBatch(sql, adsActor(), cpId)).resolves.toMatchObject({ clientPlatformId: cpId });
    await expect(listRiwayatBatchPdt(sql, adsActor(), cpId)).resolves.toEqual([]);
    await expect(bacaLaporanPdt(sql, adsActor(), cpId, '2026-07-01')).resolves.toBeTruthy();
    const kiriman = await kirimLaporanPdt(sql, adsActor(), cpId, '2026-07-01');
    expect(Number(kiriman.id)).toBeGreaterThan(0);
  });

  it('klien ber-brief Ads: Ads boleh menyunting narasi, tapi Terbitkan/Cabut ditolak dan bolehTerbitkan=false', async () => {
    const { cpId } = await fixture('Ads');
    const { id: kirimanId } = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');

    const stAds = await bacaInsightKiriman(sql, adsActor(), kirimanId);
    expect(stAds.bolehTerbitkan).toBe(false);
    expect((await bacaInsightKiriman(sql, ownerActor(), kirimanId)).bolehTerbitkan).toBe(true);

    const r1 = await simpanInsightKiriman(sql, adsActor(), kirimanId, DRAFT);
    expect(r1.revisi).toBe(1);
    expect(r1.ditulisOleh).toBe(ADS_ID);
    await expect(resetInsightKiriman(sql, adsActor(), kirimanId)).resolves.toMatchObject({ revisi: 2 });

    await expect(terbitkanKiriman(sql, adsActor(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    // AM pemilik yang menerbitkan; Ads tetap tidak bisa mencabut maupun menerbitkan ulang.
    await terbitkanKiriman(sql, ownerActor(), kirimanId);
    await expect(cabutKiriman(sql, adsActor(), kirimanId, 'uji')).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    await cabutKiriman(sql, ownerActor(), kirimanId, 'uji');
    await expect(terbitkanUlangKiriman(sql, adsActor(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
  });

  it('Kirim Ulang periode yang SEDANG terbit (= mencabut dari portal) ditolak untuk Ads; AM tetap boleh', async () => {
    const { cpId } = await fixture('Ads');
    const { id: kirimanId } = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    // Masih [Draf]: Ads boleh mengirim ulang (belum ada yang tayang di portal).
    await kirimLaporanPdt(sql, adsActor(), cpId, '2026-07-01');
    const riwayat = await riwayatKirimanPdt(sql, ownerActor(), cpId);
    const terbaru = riwayat[0].id;
    expect(terbaru).not.toBe(kirimanId);

    await terbitkanKiriman(sql, ownerActor(), terbaru);
    await expect(kirimLaporanPdt(sql, adsActor(), cpId, '2026-07-01')).rejects.toThrow(MSG_KIRIM_ULANG_TERBIT);
    // Periode lain tidak terpengaruh.
    await expect(kirimLaporanPdt(sql, adsActor(), cpId, '2026-08-01')).resolves.toBeTruthy();
    // AM pemilik tetap boleh kirim ulang periode yang terbit (perilaku lama).
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).resolves.toBeTruthy();
  });

  it('PDT-ADS-SEMUA-KLIEN: klien TANPA brief Ads (nol brief, atau brief divisi lain) pun boleh dibantu Ads', async () => {
    // Keputusan pemilik 2026-10-19 — kasus nyata: Linda Hijab tercatat dua kali,
    // brief Ads di satu record dan toko Shopee aktif di record lain.
    for (const divisi of [null, 'Creative'] as const) {
      const { cpId } = await fixture(divisi);
      await expect(siapkanUploadBatch(sql, adsActor(), cpId)).resolves.toMatchObject({ clientPlatformId: cpId });
      await expect(bacaLaporanPdt(sql, adsActor(), cpId, '2026-07-01')).resolves.toBeTruthy();
      const { id: kirimanId } = await kirimLaporanPdt(sql, adsActor(), cpId, '2026-07-01');
      await expect(simpanInsightKiriman(sql, adsActor(), kirimanId, DRAFT)).resolves.toMatchObject({ revisi: 1 });
      // Terbitkan tetap di AM/Lead Account.
      await expect(terbitkanKiriman(sql, adsActor(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    }
  });

  it('pelebaran Ads TIDAK membuka akses divisi lain (Creative), ber-brief Ads atau tidak', async () => {
    for (const divisi of ['Ads', null] as const) {
      const { cpId } = await fixture(divisi);
      await expect(siapkanUploadBatch(sql, creativeActor(), cpId)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(kirimLaporanPdt(sql, creativeActor(), cpId, '2026-07-01')).rejects.toBeInstanceOf(ForbiddenError);
    }
  });
});

// ---------------------------------------------------------------------------
// PDT-UPLOAD-PERBAIKAN (katalog v35) — salah unggah ⇒ pengunggah + AM pemilik +
// Lead Account diberi tahu apa yang harus diperbaiki.
// ---------------------------------------------------------------------------
describeDb('PDT-UPLOAD-PERBAIKAN — notifikasi pdt.upload.perlu_perbaikan', () => {
  const ADS_UP = 'ZPDT-ADS-UP';
  const adsUp = () => ({ employeeId: ADS_UP, role: permission.makeRole({ division: 'Ads', level: 'staff' }) });
  const JULI = '01/07/2026 - 31/07/2026';
  const lengkap = (gmvSku = 1_000_000) => [
    shopeeAdsCpcBerkas('ads.xlsx', '938284780', JULI),
    shopeeShopStatsBerkas('shop-stats.xlsx', 1_000_000, 100),
    shopeeParentSkuBerkas('parent-sku.xlsx', gmvSku),
  ];

  beforeAll(async () => {
    if (!sql) return;
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${ADS_UP}, 'Ads Uji Upload', 'zpdt-ads-up@mea.co.id', 'Ads', 'Ads Specialist', true, 'SYSTEM')
      on conflict (employee_id) do nothing`;
  });
  afterAll(async () => {
    if (!sql) return;
    await sql`delete from employees where employee_id = ${ADS_UP}`;
  });

  async function toko(shopId: string | null = '938284780'): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return { clientId, cpId: await insertClientPlatform(clientId, 'Shopee', shopId) };
  }
  // `clientId` ikut disaring: `pdt_upload_batch.id` tidak pernah dipakai ulang, tapi notifikasi append-only.
  const notif = (batchId: number) => sql<{ penerima: string; aktor: string; link: string; terbaca: boolean }[]>`
    select recipient_employee_id as penerima, actor_employee_id as aktor, deep_link as link, read_at is not null as terbaca
      from notifications
     where event_type = 'pdt.upload.perlu_perbaikan' and entity_type = 'pdt_upload_batch' and entity_id = ${String(batchId)}
     order by recipient_employee_id`;

  it('berkas wajib kurang ⇒ Ads (pengunggah) DAN AM pemilik diberi tahu, tautannya menunjuk batch itu', async () => {
    const { clientId, cpId } = await toko();
    const b = await commitUploadBatch(sql, adsUp(), cpId, lengkap().slice(0, 2), []);
    expect(b.status).toBe('parsing');
    expect(b.perbaikan.map((p) => [p.kode, p.modulKode])).toEqual([['berkas_wajib_kurang', 'shopee_parent_sku']]);

    const rows = await notif(b.batchId);
    expect(rows.map((r) => r.penerima)).toEqual([ADS_UP, OWNER_AM].sort());
    const url = new globalThis.URL(rows[0].link, 'http://x');
    expect(url.pathname).toBe('/account/pdt/upload');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client: clientId, platform: String(cpId), batch: String(b.batchId), periode: '2026-07-01_2026-07-31', jumlah: '1',
    });
    expect(url.searchParams.get('hal')).toContain('Parent SKU Detail');
  });

  it('Lead Account dari AM pemilik ikut diberi tahu dan bisa membuka riwayatnya; Lead nonaktif/divisi lain tidak', async () => {
    const [LA, LA_LEPAS, LC] = ['ZPDT-LA-NOTIF', 'ZPDT-LA-LEPAS', 'ZPDT-LC-NOTIF'];
    const lead = (id: string, division = 'Account') => ({ employeeId: id, role: permission.makeRole({ division, level: 'lead' }) });
    await sql`
      insert into role_mappings (divisi, jabatan, division, level, created_by)
      values ('ZPDT-DIV', 'ZPDT Lead Account', 'Account', 'lead', 'SYSTEM'), ('ZPDT-DIV', 'ZPDT Lead Creative', 'Creative', 'lead', 'SYSTEM')`;
    try {
      await sql`
        insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
        values (${LA}, 'LA', 'zpdt-la-notif@mea.co.id', 'ZPDT-DIV', 'ZPDT Lead Account', true, 'SYSTEM'),
               (${LA_LEPAS}, 'LA Lepas', 'zpdt-la-lepas@mea.co.id', 'ZPDT-DIV', 'ZPDT Lead Account', true, 'SYSTEM'),
               (${LC}, 'LC', 'zpdt-lc-notif@mea.co.id', 'ZPDT-DIV', 'ZPDT Lead Creative', true, 'SYSTEM')`;
      await sql`
        insert into lead_team_members (lead_employee_id, member_employee_id, aktif, created_by)
        values (${LA}, ${OWNER_AM}, true, 'SYSTEM'), (${LA_LEPAS}, ${OWNER_AM}, false, 'SYSTEM'), (${LC}, ${OWNER_AM}, true, 'SYSTEM')`;

      const { cpId } = await toko();
      const b = await commitUploadBatch(sql, adsUp(), cpId, lengkap().slice(0, 2), []);
      expect((await notif(b.batchId)).map((r) => r.penerima)).toEqual([ADS_UP, OWNER_AM, LA].sort());

      const [r] = await listRiwayatBatchPdt(sql, lead(LA), cpId);
      expect(r.perbaikan).toEqual(b.perbaikan);
      await expect(listRiwayatBatchPdt(sql, lead(LA_LEPAS), cpId)).rejects.toThrow(ForbiddenError);
      await expect(listRiwayatBatchPdt(sql, lead(LC, 'Creative'), cpId)).rejects.toThrow(ForbiddenError);
    } finally {
      await sql`delete from lead_team_members where lead_employee_id in (${LA}, ${LA_LEPAS}, ${LC})`;
      await sql`delete from employees where employee_id in (${LA}, ${LA_LEPAS}, ${LC})`;
      await sql`delete from role_mappings where divisi = 'ZPDT-DIV'`;
    }
  });

  it('AM mengunggah sendiri ⇒ satu notifikasi, bukan dua', async () => {
    const { cpId } = await toko();
    const b = await commitUploadBatch(sql, ownerActor(), cpId, lengkap(500_000), []);
    expect(b.status).toBe('ditolak');
    expect(b.perbaikan[0].kode).toBe('selisih_angka');
    expect((await notif(b.batchId)).map((r) => r.penerima)).toEqual([OWNER_AM]);
  });

  it('salah toko ⇒ ditolak dengan instruksi memeriksa toko', async () => {
    const { cpId } = await toko('111111');
    const b = await commitUploadBatch(sql, adsUp(), cpId, lengkap(), []);
    expect(b.status).toBe('ditolak');
    expect(b.perbaikan[0]).toMatchObject({ kode: 'salah_toko', menghalangi: true });
  });

  it('modul ditimpa salah ⇒ menyebut modul yang seharusnya', async () => {
    const { cpId } = await toko();
    const b = await commitUploadBatch(sql, adsUp(), cpId, lengkap(), [{ nama: 'parent-sku.xlsx', modulKode: 'shopee_voucher' }]);
    expect(b.status).toBe('parsing');
    const salah = b.perbaikan.find((p) => p.kode === 'modul_salah');
    expect(salah).toMatchObject({ berkas: 'parent-sku.xlsx' });
    expect(salah?.perbaikan).toContain('Shopee — Parent SKU Detail');
  });

  it('batch terverifikasi tanpa masalah ⇒ nol notifikasi, dan notifikasi periode itu yang belum dibaca ditutup', async () => {
    const { cpId } = await toko();
    const gagal = await commitUploadBatch(sql, adsUp(), cpId, lengkap().slice(0, 2), []);
    expect((await notif(gagal.batchId)).every((r) => !r.terbaca)).toBe(true);

    const lagi = await commitUploadBatch(sql, adsUp(), cpId, lengkap(500_000), []);
    expect((await notif(gagal.batchId)).every((r) => r.terbaca)).toBe(true); // digantikan notifikasi yang lebih baru
    expect((await notif(lagi.batchId)).every((r) => !r.terbaca)).toBe(true);

    const beres = await commitUploadBatch(sql, adsUp(), cpId, lengkap(), []);
    expect(beres.status).toBe('verified');
    expect(beres.perbaikan).toEqual([]);
    expect(await notif(beres.batchId)).toEqual([]);
    expect((await notif(lagi.batchId)).every((r) => r.terbaca)).toBe(true);
  });

  it('periode lain di toko yang sama tidak ikut ditutup', async () => {
    const { cpId } = await toko();
    const juli = await commitUploadBatch(sql, adsUp(), cpId, [shopeeAdsCpcBerkas('ads.xlsx', '938284780', JULI)], []);
    await commitUploadBatch(sql, adsUp(), cpId, [shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/08/2026 - 31/08/2026')], []);
    expect((await notif(juli.batchId)).every((r) => !r.terbaca)).toBe(true);
  });

  it('reparse: hanya dikabarkan bila statusnya berubah, ke pengunggah aslinya', async () => {
    const { cpId } = await toko();
    const b = await commitUploadBatch(sql, adsUp(), cpId, lengkap(), []);
    await reparsePdtBatch(sql, b.batchId, lengkap());
    expect(await notif(b.batchId)).toEqual([]);

    const hasil = await reparsePdtBatch(sql, b.batchId, lengkap(500_000));
    expect(hasil).toMatchObject({ status: 'ditolak', statusBerubah: true });
    const rows = await notif(b.batchId);
    expect(rows.map((r) => [r.penerima, r.aktor])).toEqual([ADS_UP, OWNER_AM].sort().map((p) => [p, 'SISTEM']));

    await reparsePdtBatch(sql, b.batchId, lengkap()); // kembali verified ⇒ ditutup
    expect((await notif(b.batchId)).every((r) => r.terbaca)).toBe(true);
    expect((await listRiwayatBatchPdt(sql, adsUp(), cpId))[0].perbaikan).toEqual([]); // hasil reparse, bukan pdt_file lama
  });

  it('gagal mengirim notifikasi (katalog belum bermigrasi) TIDAK menggagalkan unggahan', async () => {
    const { cpId } = await toko();
    await sql`alter table notifications add constraint zz_tolak check (event_type <> 'pdt.upload.perlu_perbaikan') not valid`;
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const b = await commitUploadBatch(sql, adsUp(), cpId, lengkap().slice(0, 2), []);
      expect(b.status).toBe('parsing');
      expect(await notif(b.batchId)).toEqual([]);
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
      await sql`alter table notifications drop constraint zz_tolak`;
    }
  });

  it('pratinjau memberi daftar yang sama sebelum disimpan; riwayat menurunkannya untuk batch lama', async () => {
    const { cpId } = await toko();
    const pratinjau = await previewUploadBatch(sql, adsUp(), cpId, lengkap().slice(0, 2));
    expect(pratinjau.perbaikan.map((p) => p.kode)).toEqual(['berkas_wajib_kurang']);

    const b = await commitUploadBatch(sql, adsUp(), cpId, lengkap().slice(0, 2), []);
    const [baru] = await listRiwayatBatchPdt(sql, adsUp(), cpId);
    expect(baru.perbaikan).toEqual(b.perbaikan);

    // Batch dari sebelum fitur ini: log-nya tidak memuat `perbaikan` ⇒ jatuh ke `pdt_file`.
    const [lama] = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, parser_versi, retensi_sampai, retensi_alasan, dibuat_oleh)
      select client_id, client_platform_id, platform, periode_mulai, periode_selesai, 'parsing', parser_versi, retensi_sampai, retensi_alasan, dibuat_oleh
        from pdt_upload_batch where id = ${b.batchId} returning id`;
    await sql`
      insert into pdt_file (batch_id, modul_kode, nama_entri, sha256, bytes, baris_header, deteksi_oleh, kolom_dipanen, kolom_baru, parse_status, parse_error)
      values (${lama.id}, null, 'x.xlsx', 's', 1, 0, 'tanda_tangan', 0, '{}', 'gagal', '[berkas ''x.xlsx'' tidak dikenali sebagai modul manapun, pilih modul secara manual]')`;
    const riwayat = await listRiwayatBatchPdt(sql, adsUp(), cpId);
    expect(riwayat.find((r) => r.id === Number(lama.id))?.perbaikan.map((p) => p.kode))
      .toEqual(['berkas_wajib_kurang', 'berkas_wajib_kurang', 'berkas_tidak_dikenali']);
  });
});

describe('deepLinkUploadPdt — muat di notifications.deep_link varchar(255)', () => {
  const dasar = { clientId: 'CLI-202612-0001', clientPlatformId: 12, batchId: 175, periodeMulai: '2026-12-14', periodeSelesai: '2026-12-20', jumlah: 3 };
  it('membuang keterangan tampilan lebih dulu, tidak pernah klien/toko/batch', () => {
    expect(deepLinkUploadPdt({ ...dasar, namaKlien: 'Toko A', hal: 'Berkas wajib belum ada' })).toContain('hal=Berkas');
    const panjang = deepLinkUploadPdt({ ...dasar, namaKlien: 'é'.repeat(60), hal: 'x'.repeat(100) });
    expect(panjang.length).toBeLessThanOrEqual(255);
    expect(panjang).toContain('client=CLI-202612-0001&platform=12&batch=175');
  });
});

// ---------------------------------------------------------------------------
// P7 (katalog v22) — "Kirim" melahirkan kiriman `[Draf]`; AM pemilik dan Lead
// Account (satu-satunya yang boleh Terbitkan) wajib diberi tahu lewat
// `pdt.laporan.siap_terbit`. Aktor tidak pernah menerima notifikasinya sendiri,
// dan penerima yang terpilih dua kali (AM yang juga lead Account) hanya sekali.
// ---------------------------------------------------------------------------
describeDb('P7 — kirimLaporanPdt memberi tahu AM pemilik + Lead Account (pdt.laporan.siap_terbit)', () => {
  const ADS_P7 = 'ZPDT-ADS-P7';
  const LEAD_P7 = 'ZPDT-SPV-P7';
  const adsP7 = () => ({ employeeId: ADS_P7, role: permission.makeRole({ division: 'Ads', level: 'staff' }) });
  const leadP7 = () => ({ employeeId: LEAD_P7, role: permission.makeRole({ division: 'Account', level: 'spv' }) });

  beforeAll(async () => {
    if (!sql) return;
    // Jabatan 'Account Lead' ⇒ role_mappings level 'lead' ⇒ penerima resolver lead Account.
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values
        (${ADS_P7}, 'Ads Uji P7', 'zpdt-ads-p7@mea.co.id', 'Ads', 'Ads Specialist', true, 'SYSTEM'),
        (${LEAD_P7}, 'Lead Uji P7', 'zpdt-spv-p7@mea.co.id', 'Account', 'Account Lead', true, 'SYSTEM')
      on conflict (employee_id) do nothing`;
  });

  // WAJIB dihapus lagi — lead uji yang tertinggal menjadi penerima kedua setiap
  // event lead Account di berkas tes lain (lihat afterAll Gelombang C di atas).
  afterAll(async () => {
    if (!sql) return;
    await sql`delete from employees where employee_id in (${ADS_P7}, ${LEAD_P7})`;
  });

  async function fixture(ownerAm: string): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, ownerAm);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    return { clientId, cpId };
  }

  async function penerima(kirimanId: number): Promise<{ recipient: string; actor: string; deep_link: string }[]> {
    return sql<{ recipient: string; actor: string; deep_link: string }[]>`
      select recipient_employee_id as recipient, actor_employee_id as actor, deep_link
        from notifications
       where event_type = 'pdt.laporan.siap_terbit'
         and entity_type = 'pdt_laporan_kiriman'
         and entity_id = ${String(kirimanId)}`;
  }

  it('Ads mengirim ⇒ AM pemilik DAN Lead Account diberi tahu; Ads tidak', async () => {
    const { clientId, cpId } = await fixture(OWNER_AM);
    const { id } = await kirimLaporanPdt(sql, adsP7(), cpId, '2026-07-01');

    const rows = await penerima(id);
    const ids = rows.map((r) => r.recipient);
    expect(ids).toContain(OWNER_AM);
    expect(ids).toContain(LEAD_P7);
    expect(ids).not.toContain(ADS_P7);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of rows) {
      expect(r.actor).toBe(ADS_P7);
      // Deeplink membuka toko+periode kiriman ini di halaman Laporan PDT, dengan nama klien.
      const url = new globalThis.URL(r.deep_link, 'http://x');
      expect(url.pathname).toBe('/account/pdt/laporan');
      expect(url.searchParams.get('klien')).toBe(clientId);
      expect(url.searchParams.get('platform')).toBe(String(cpId));
      expect(url.searchParams.get('jenis')).toBe('bulanan');
      expect(url.searchParams.get('periode')).toBe('2026-07-01');
      expect(url.searchParams.get('nama')).toBe(clientId); // insertClient: toko = id
    }
  });

  it('AM pemilik mengirim ⇒ AM tidak menerima notifikasi untuk dirinya sendiri; Lead Account tetap', async () => {
    const { cpId } = await fixture(OWNER_AM);
    const { id } = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');

    const ids = (await penerima(id)).map((r) => r.recipient);
    expect(ids).not.toContain(OWNER_AM);
    expect(ids).toContain(LEAD_P7);
  });

  it('Lead Account mengirim ⇒ lead itu sendiri tidak diberi tahu; AM pemilik tetap', async () => {
    const { cpId } = await fixture(OWNER_AM);
    const { id } = await kirimLaporanPdt(sql, leadP7(), cpId, '2026-07-01');

    const ids = (await penerima(id)).map((r) => r.recipient);
    expect(ids).not.toContain(LEAD_P7);
    expect(ids).toContain(OWNER_AM);
  });

  it('AM pemilik yang JUGA Lead Account ⇒ satu notifikasi, bukan dua', async () => {
    const { cpId } = await fixture(LEAD_P7);
    const { id } = await kirimLaporanPdt(sql, adsP7(), cpId, '2026-07-01');

    const ids = (await penerima(id)).map((r) => r.recipient);
    expect(ids.filter((e) => e === LEAD_P7)).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('kirim ulang ⇒ satu notifikasi baru per kiriman (entity = kiriman baru)', async () => {
    const { cpId } = await fixture(OWNER_AM);
    const pertama = await kirimLaporanPdt(sql, adsP7(), cpId, '2026-07-01');
    const kedua = await kirimLaporanPdt(sql, adsP7(), cpId, '2026-07-01');

    const r1 = (await penerima(pertama.id)).filter((r) => r.recipient === OWNER_AM);
    const r2 = (await penerima(kedua.id)).filter((r) => r.recipient === OWNER_AM);
    expect(r1).toHaveLength(1);
    expect(r2).toHaveLength(1);
  });
});

describeDb('PDT-KIRIM-BATCH-VERIFIED — Kirim ke Klien ditolak bila batch terbaru periode itu belum Terverifikasi', () => {
  async function fixture(): Promise<{ clientId: string; cpId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'TikTok Shop');
    return { clientId, cpId };
  }

  async function batch(
    clientId: string, cpId: number, status: string,
    periode: { mulai: string; selesai: string } = { mulai: '2026-07-01', selesai: '2026-07-31' },
  ): Promise<number> {
    const [b] = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, alasan_ditolak,
         parser_versi, retensi_sampai, retensi_alasan, dibuat_oleh)
      values
        (${clientId}, ${cpId}, 'tiktok', ${periode.mulai}::date, ${periode.selesai}::date, ${status},
         ${status === 'ditolak' ? '[selisih rekonsiliasi GMV 3.2% melebihi ambang 0.5%]' : null},
         1, '2027-12-31'::date, 'default', ${OWNER_AM})
      returning id`;
    return Number(b.id);
  }

  // 2026-12-22 — kasus Cottonella: batch mingguan lintas bulan yang gagal diparse mengunci bulan sebelumnya.
  const MINGGU_LINTAS = { mulai: '2026-07-27', selesai: '2026-08-02' };

  it('batch MINGGUAN tanpa fakta harian tidak mengunci laporan bulanan yang batch bulanannya Terverifikasi', async () => {
    const { clientId, cpId } = await fixture();
    await batch(clientId, cpId, 'verified');
    await batch(clientId, cpId, 'parsing', MINGGU_LINTAS);
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).resolves.toBeTruthy();
    // Laporan minggu itu sendiri tetap tertahan.
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-27', new Date(), undefined, 'mingguan'))
      .rejects.toThrow(msgKirimBatchBelumTerverifikasi('parsing'));
  });

  it('batch mingguan yang fakta hariannya MEMANG masuk bulan itu tetap mengunci; bulan sebelahnya tidak', async () => {
    const { clientId, cpId } = await fixture();
    await batch(clientId, cpId, 'verified');
    await batch(clientId, cpId, 'verified', { mulai: '2026-08-01', selesai: '2026-08-31' });
    const id = await batch(clientId, cpId, 'parsing', MINGGU_LINTAS);
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan)
      values (${cpId}, '2026-07-30'::date, 'net', 'tiktok', ${id}, 1, 1000, 1)`;
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).rejects.toBeInstanceOf(ValidationError);
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-08-01')).resolves.toBeTruthy();
    const [r] = (await listRiwayatBatchPdt(sql, ownerActor(), cpId)).filter((b) => b.id === id);
    expect([r.faktaHarianMulai, r.faktaHarianSelesai]).toEqual(['2026-07-30', '2026-07-30']);
  });

  it('batch bulanan yang ditolak TETAP mengunci walau ada batch mingguan gagal sesudahnya; hanya batch mingguan gagal ⇒ tetap terkunci', async () => {
    const a = await fixture();
    await batch(a.clientId, a.cpId, 'ditolak');
    await batch(a.clientId, a.cpId, 'parsing', MINGGU_LINTAS);
    await expect(kirimLaporanPdt(sql, ownerActor(), a.cpId, '2026-07-01')).rejects.toThrow(msgKirimBatchBelumTerverifikasi('ditolak'));
    const b = await fixture();
    await batch(b.clientId, b.cpId, 'parsing', MINGGU_LINTAS);
    await expect(kirimLaporanPdt(sql, ownerActor(), b.cpId, '2026-07-01')).rejects.toBeInstanceOf(ValidationError);
  });

  it('batch terbaru Ditolak ⇒ ValidationError dengan label status, nol kiriman tertulis', async () => {
    const { clientId, cpId } = await fixture();
    await batch(clientId, cpId, 'ditolak');
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).rejects.toThrow(msgKirimBatchBelumTerverifikasi('ditolak'));
    expect(msgKirimBatchBelumTerverifikasi('ditolak')).toContain('"Ditolak"');
    expect(await riwayatKirimanPdt(sql, ownerActor(), cpId)).toEqual([]);
  });

  it('batch terbaru masih Diproses / Menunggu Konfirmasi Identitas ⇒ ditolak juga', async () => {
    for (const status of ['parsing', 'identitas_belum_terikat']) {
      const { clientId, cpId } = await fixture();
      await batch(clientId, cpId, status);
      await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it('verified LAMA tidak menolong bila unggahan SESUDAHNYA ditolak (angkanya sudah tertimpa)', async () => {
    const { clientId, cpId } = await fixture();
    await batch(clientId, cpId, 'verified');
    await batch(clientId, cpId, 'ditolak');
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).rejects.toThrow(msgKirimBatchBelumTerverifikasi('ditolak'));
  });

  it('batch terbaru Terverifikasi ⇒ boleh dikirim (termasuk sesudah batch ditolak diperbaiki)', async () => {
    const { clientId, cpId } = await fixture();
    await batch(clientId, cpId, 'ditolak');
    await batch(clientId, cpId, 'verified');
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).resolves.toBeTruthy();
  });

  it('batch periode LAIN yang ditolak tidak memblokir bulan ini; nol batch tetap boleh (perilaku lama)', async () => {
    const { clientId, cpId } = await fixture();
    await batch(clientId, cpId, 'ditolak', { mulai: '2026-08-01', selesai: '2026-08-31' });
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01')).resolves.toBeTruthy();
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-08-01')).rejects.toBeInstanceOf(ValidationError);
  });
});


// ===========================================================================
// PDT-MINGGUAN (pemilik 2026-10-01) — laporan mingguan RINGKAS dari fakta
// harian; kiriman ber-`jenis_periode`; batch mingguan tidak menimpa slot
// agregat bulanan; Total Sales tetap dari laporan bulanan saja.
// ===========================================================================
describe('PDT-MINGGUAN — batchHanyaFaktaHarian / parseJenisPeriode (murni)', () => {
  it('hanya batch pendek (≤10 hari) yang TIDAK mulai tanggal 1 yang dianggap mingguan', () => {
    expect(batchHanyaFaktaHarian('2026-07-06', '2026-07-12')).toBe(true);
    expect(batchHanyaFaktaHarian('2026-07-13', '2026-07-22')).toBe(true); // 10 hari
    expect(batchHanyaFaktaHarian('2026-07-13', '2026-07-23')).toBe(false); // 11 hari
    expect(batchHanyaFaktaHarian('2026-07-01', '2026-07-07')).toBe(false); // bulan-berjalan
    expect(batchHanyaFaktaHarian('2026-07-01', '2026-07-31')).toBe(false);
    expect(batchHanyaFaktaHarian('2026-07-05', '2026-07-31')).toBe(false); // perilaku lama dipertahankan
    expect(batchHanyaFaktaHarian('2026-07-29', '2026-08-26')).toBe(false); // "28 hari terakhir" (ada di data live)
  });

  it('jenis kosong ⇒ bulanan; nilai asing ⇒ ValidationError BI', () => {
    expect(parseJenisPeriode(undefined)).toBe('bulanan');
    expect(parseJenisPeriode('')).toBe('bulanan');
    expect(parseJenisPeriode('mingguan')).toBe('mingguan');
    expect(() => parseJenisPeriode('harian')).toThrow(MSG_JENIS_PERIODE);
  });
});

describeDb('PDT-MINGGUAN — laporan mingguan ringkas, kiriman, portal & batch', () => {
  async function fixture(platform: 'TikTok Shop' | 'Shopee' = 'TikTok Shop'): Promise<{ clientId: string; cpId: number; batchId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    const [b] = await sql<{ id: number }[]>`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status,
         parser_versi, retensi_sampai, retensi_alasan, dibuat_oleh)
      values
        (${clientId}, ${cpId}, ${platform === 'Shopee' ? 'shopee' : 'tiktok'}, '2026-07-01'::date, '2026-07-31'::date, 'verified',
         1, '2027-12-31'::date, 'default', ${OWNER_AM})
      returning id`;
    return { clientId, cpId, batchId: Number(b.id) };
  }

  async function harian(
    cpId: number, batchId: number, tanggal: string, basis: string, kanal: string, gmv: number, pesanan: number,
    extra: { pengunjung?: number; batal?: number } = {},
  ): Promise<void> {
    await sql`
      insert into pdt_fact_shop_daily
        (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, pesanan_dibatalkan)
      values (${cpId}, ${tanggal}::date, ${basis}, ${kanal}, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, ${gmv}, ${pesanan},
              ${extra.pengunjung ?? null}, ${extra.batal ?? null})`;
  }

  it('TikTok: KPI & tren hanya Senin–Minggu; Tokopedia vs minggu lalu; bagian agregat null; skor tidak dihitung', async () => {
    const { cpId, batchId } = await fixture();
    await harian(cpId, batchId, '2026-07-05', 'net', 'tiktok', 999_000, 99, { pengunjung: 9_000 }); // Minggu SEBELUM
    await harian(cpId, batchId, '2026-07-06', 'net', 'tiktok', 100_000, 10, { pengunjung: 1_000 });
    await harian(cpId, batchId, '2026-07-12', 'net', 'tiktok', 300_000, 30, { pengunjung: 1_000 });
    await harian(cpId, batchId, '2026-07-13', 'net', 'tiktok', 777_000, 77, { pengunjung: 7_000 }); // Senin SESUDAH
    await harian(cpId, batchId, '2026-07-01', 'net', 'tokopedia', 50_000, 5, { pengunjung: 100 }); // minggu lalu
    await harian(cpId, batchId, '2026-07-08', 'net', 'tokopedia', 100_000, 10, { pengunjung: 200 });
    // agregat bulanan ADA, tapi tidak boleh muncul di laporan mingguan
    await sql`
      insert into pdt_fact_creator_period (client_platform_id, creator_handle, periode, batch_id, parser_versi, gmv)
      values (${cpId}, 'kreator_a', '2026-07-01'::date, ${batchId}, ${pdtCore.PDT_PARSER_VERSI}, 123)`;

    const l = await rakitLaporanTiktokMingguan(sql, cpId, '2026-07-06');
    expect(l.jenisPeriode).toBe('mingguan');
    expect(l.periodeAwalBulan).toBe('2026-07-06');
    expect(l.periodeSelesai).toBe('2026-07-12');
    expect(l.kpi.gmv).toBe(400_000);
    expect(l.kpi.pesanan).toBe(40);
    expect(l.harian?.titik.map((t) => t.tanggal)).toEqual(['2026-07-06', '2026-07-12']);
    expect(l.tokopedia?.gmv).toBe(100_000);
    expect(l.tokopedia?.perubahan.gmv).toBe(1); // +100% (pecahan)
    for (const k of ['iklan', 'live', 'video', 'produk', 'afiliasi', 'kreator', 'sesiLive', 'kampanye', 'tahap'] as const) {
      expect(l[k], k).toBeNull();
    }
    expect(l.kanal.items).toEqual([]);
    expect(l.skor.total).toBeNull();
    expect(l.insight.ringkasan).not.toContain('belum bisa dihitung');
    expect(l.insight.outlook).toContain('minggu depan');
    expect(pdtCore.renderLaporanHtml(l, 'klien')).toContain('Weekly Report');
  });

  it('Shopee: cancel rate & skor pesanan-dibuat dari minggu itu saja; promo/chat/kesehatan null', async () => {
    const { cpId, batchId } = await fixture('Shopee');
    await harian(cpId, batchId, '2026-07-07', 'siap_dikirim', 'shopee', 200_000, 20);
    await harian(cpId, batchId, '2026-07-07', 'dibuat', 'shopee', 220_000, 40, { pengunjung: 1_000, batal: 4 });
    await harian(cpId, batchId, '2026-07-20', 'dibuat', 'shopee', 1, 100, { pengunjung: 100, batal: 90 }); // minggu lain

    const l = await rakitLaporanShopeeMingguan(sql, cpId, '2026-07-06');
    expect(l.jenisPeriode).toBe('mingguan');
    expect(l.kpi.gmv).toBe(200_000);
    expect(l.layanan?.cancelRate).toBe(0.1);
    expect(l.layanan?.chat ?? null).toBeNull();
    expect(l.promo).toBeNull();
    expect(l.skor.total).not.toBeNull();
  });

  it('periode mingguan wajib hari Senin', async () => {
    const { cpId } = await fixture();
    await expect(rakitLaporanTiktokMingguan(sql, cpId, '2026-07-07')).rejects.toThrow(MSG_PERIODE_MINGGUAN);
    await expect(bacaLaporanPdt(sql, ownerActor(), cpId, '2026-07-01', new Date(), 'mingguan')).rejects.toThrow(MSG_PERIODE_MINGGUAN);
  });

  it('kirim mingguan: periode Senin–Minggu, jenis tersimpan, TIDAK menggantikan kiriman bulanan bertanggal mulai sama', async () => {
    const { cpId } = await fixture();
    const bulanan = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-06-01');
    const mingguan = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-06-01', new Date(), undefined, 'mingguan');
    expect(mingguan.jenisPeriode).toBe('mingguan');
    expect(mingguan.periodeMulai).toBe('2026-06-01');
    expect(mingguan.periodeSelesai).toBe('2026-06-07');
    expect(mingguan.menggantikanKirimanId).toBeNull();
    const ulang = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-06-01', new Date(), undefined, 'mingguan');
    expect(String(ulang.menggantikanKirimanId)).toBe(String(mingguan.id));
    const riwayat = await riwayatKirimanPdt(sql, ownerActor(), cpId);
    expect(riwayat.map((r) => r.jenisPeriode).sort()).toEqual(['bulanan', 'mingguan', 'mingguan']);
    expect(bulanan.jenisPeriode).toBe('bulanan');
  });

  it('gerbang batch memakai rentang MINGGU: batch ditolak minggu lain tidak memblokir, yang beririsan memblokir', async () => {
    const { clientId, cpId } = await fixture(); // batch Juli penuh verified (dibuat lebih dulu)
    await sql`
      insert into pdt_upload_batch
        (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status, alasan_ditolak,
         parser_versi, retensi_sampai, retensi_alasan, dibuat_oleh)
      values (${clientId}, ${cpId}, 'tiktok', '2026-07-20'::date, '2026-07-26'::date, 'ditolak', '[x]',
              1, '2027-12-31'::date, 'default', ${OWNER_AM})`;
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-06', new Date(), undefined, 'mingguan')).resolves.toBeTruthy();
    await expect(kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-20', new Date(), undefined, 'mingguan'))
      .rejects.toThrow(msgKirimBatchBelumTerverifikasi('ditolak'));
  });

  it('menerbitkan laporan mingguan TIDAK menyentuh total_sales (tetap dari laporan bulanan)', async () => {
    const { clientId, cpId, batchId } = await fixture();
    await harian(cpId, batchId, '2026-07-06', 'net', 'tiktok', 400_000, 40);
    const m = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-06', new Date(), undefined, 'mingguan');
    await terbitkanKiriman(sql, ownerActor(), Number(m.id));
    const [c1] = await sql<{ total_sales: string }[]>`select total_sales from clients where id = ${clientId}`;
    expect(Number(c1.total_sales)).toBe(0);
    const b = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    await terbitkanKiriman(sql, ownerActor(), Number(b.id));
    const [c2] = await sql<{ total_sales: string }[]>`select total_sales from clients where id = ${clientId}`;
    expect(Number(c2.total_sales)).toBe(400_000);
  });

  it('batch mingguan di tengah bulan TIDAK menimpa slot agregat bulanan (iklan tetap angka bulanan)', async () => {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee', '938284780');
    await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsLiveBerkas('bulan.xlsx', '938284780', '01/07/2026 - 31/07/2026', [
      ['Live Pagi', 'AD-1', '1000', '20', '2000000', '150000'],
    ])], []);
    await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsLiveBerkas('minggu.xlsx', '938284780', '06/07/2026 - 12/07/2026', [
      ['Live Pagi', 'AD-1', '10', '1', '5000', '1000'],
    ])], []);
    const rows = await sql<{ biaya: string }[]>`select biaya from pdt_fact_ads where client_platform_id = ${cpId}`;
    expect(rows.map((r) => Number(r.biaya))).toEqual([150000]);
  });
});

// ---------------------------------------------------------------------------
// 2026-11-12 — Video Shopee + Meta CPAS + Affiliate Performance
// (docs/decisions/2026-11-12-pdt-video-shopee-meta-cpas-afiliasi.md)
// ---------------------------------------------------------------------------
// Header ASLI Meta Ads Manager (Fim Motor, `header-nyata.fixture.ts`).
const HEADER_META_ASLI = [
  'Minggu', 'Nama kampanye', 'Nama iklan', 'Jumlah yang dibelanjakan (IDR)',
  'Nilai Konversi Pembelian Khusus untuk Item Bersama', 'ROAS pembelian khusus untuk item bersama',
  'Pembelian dengan item bersama', 'Frekuensi', 'Impresi', 'Klik tautan',
  'CTR Unik (rasio klik tayang tautan)', 'Tampilan konten dengan item bersama',
  'CPM (Biaya Per 1.000 Tayangan)', 'CPC (biaya per klik tautan)',
  'Penambahan ke Keranjang Belanja dengan Item Bersama',
  'Nilai Konversi Penambahan ke Keranjang Belanja Khusus untuk Item Bersama', 'Awal pelaporan', 'Akhir pelaporan',
];

function metaAdsBerkas(nama: string, baris: readonly [string, string, number, number, number, number][]): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    HEADER_META_ASLI,
    ...baris.map(([minggu, kampanye, biaya, gmv, impresi, klik]) =>
      [minggu, kampanye, 'Iklan', biaya, gmv, 0, 0, 1, impresi, klik, 0, 0, 0, 0, 0, 0, '2026-07-01', '2026-07-31']),
  ];
  return {
    nama, sha256: 'sha-meta', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'meta_ads', ambiguous: false, matches: ['meta_ads'],
  };
}

function videoShopeeBerkas(nama: string): PdtPreviewBerkasInput {
  const aoa: unknown[][] = [
    ['Periode Data', 'Penjualan(Pesanan Dibuat)', 'Penjualan(Pesanan Siap Dikirim)', 'Pesanan(Pesanan Dibuat)',
      'Pesanan(Pesanan Siap Dikirim)', 'Produk Terjual(Pesanan Dibuat)', 'Penonton', 'Ditonton', 'Penonton Efektif',
      'Persentase Klik', 'Pembeli(Pesanan Dibuat)', 'Tambah ke Keranjang', 'Klik Produk', 'Suka', 'Share',
      'Komentar', 'Pengikut Baru dari Video', 'Tingkat Video Selesai Ditonton'],
    ['01-31 Jul 2026', 'Rp2.000.000', 'Rp1.900.000', '20', '19', '22', '4000', '9000', '3000', '2,50%', '18', '80', '225', '300', '40', '20', '15', '35,00%'],
    [],
    ['Kunjungan - Sumber Penonton - Rekomendasi'],
    ['Ditonton', 'Penonton', 'Penonton Efektif'],
    ['6000', '2500', '2000'],
  ];
  return {
    nama, sha256: 'sha-video', bytes: 100, ditolakPagar: null, decodeGagal: null,
    aoa, sheets: null, modulTerdeteksi: 'shopee_video_ringkasan', ambiguous: false, matches: ['shopee_video_ringkasan'],
  };
}

describeDb('commitUploadBatch + rakitLaporanShopee (2026-11-12) — Meta CPAS, Video Shopee, komisi afiliasi', () => {
  async function fixture(): Promise<number> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    return insertClientPlatform(clientId, 'Shopee', '938284780');
  }

  it('meta_ads → pdt_fact_ads sumber meta_ads, satu baris per kampanye (mingguan digabung, ringkasan dibuang)', async () => {
    const cpId = await fixture();
    await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      metaAdsBerkas('meta.xlsx', [
        ['', '', 999_999, 999_999, 1, 1], // baris ringkasan akun
        ['2026-07-01 - 2026-07-07', 'CPAS A', 100_000, 400_000, 10_000, 100],
        ['2026-07-08 - 2026-07-14', 'CPAS A', 150_000, 350_000, 15_000, 150],
        ['2026-07-01 - 2026-07-07', 'CPAS B', 50_000, 50_000, 5_000, 50],
      ]),
    ], []);
    const rows = await sql<{ kampanye_id: string; biaya: string; gmv: string; tayangan: number; klik: number; tujuan: string; roas: string }[]>`
      select kampanye_id, biaya, gmv, tayangan, klik, tujuan, roas from pdt_fact_ads
       where client_platform_id = ${cpId} and sumber = 'meta_ads' order by kampanye_id`;
    expect(rows.map((r) => [r.kampanye_id, Number(r.biaya), Number(r.gmv), r.tayangan, r.klik])).toEqual([
      ['CPAS A', 250_000, 750_000, 25_000, 250],
      ['CPAS B', 50_000, 50_000, 5_000, 50],
    ]);
    expect(Number(rows[0].roas)).toBe(3);
    expect(rows.every((r) => r.tujuan === 'lower')).toBe(true);
  });

  it('Meta TIDAK mengubah angka iklan Shopee yang sudah ada: kampanye/bacaFaktaAds mengecualikannya, bagian metaCpas & kanal memuatnya', async () => {
    const cpId = await fixture();
    const batch = await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      metaAdsBerkas('meta.xlsx', [['2026-07-01 - 2026-07-07', 'CPAS A', 200_000, 800_000, 20_000, 200]]),
    ], []);
    // Pembaca prefill hanya membaca fakta batch `verified` (2026-12-11); batch uji ini berhenti di
    // 'parsing' (tanpa pasangan rekonsiliasi), jadi ditandai verified untuk menguji pemilahan Meta.
    await sql`update pdt_upload_batch set status = 'verified' where id = ${batch.batchId}`;
    const laporan = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(laporan.kampanye?.top.some((k) => k.sumber === 'meta_ads') ?? false).toBe(false);
    expect(laporan.iklan?.items.some((i) => i.kode === 'meta_ads') ?? false).toBe(false);
    expect(laporan.metaCpas).toMatchObject({ biaya: 200_000, gmv: 800_000, roas: 4, ctr: 0.01, totalKampanye: 1 });
    const prefill = await pdtPrefill.bacaFaktaAds(sql, cpId, '2026-07-01');
    expect(prefill.some((r) => r.sumber === 'meta_ads')).toBe(false);
    const eksplisit = await pdtPrefill.bacaFaktaAds(sql, cpId, '2026-07-01', ['meta_ads']);
    expect(eksplisit).toHaveLength(1);
  });

  it('shopee_video_ringkasan → pdt_fact_video_periode (SATU baris) + bagian videoShopee + kanal Shopee Video', async () => {
    const cpId = await fixture();
    await commitUploadBatch(sql, ownerActor(), cpId, [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      videoShopeeBerkas('video-overview-v3.csv'),
    ], []);
    const rows = await sql<{ gmv_dibuat: string; ditonton: string; ctr: string; sumber_penonton: unknown[] }[]>`
      select gmv_dibuat, ditonton, ctr, sumber_penonton from pdt_fact_video_periode where client_platform_id = ${cpId}`;
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].gmv_dibuat)).toBe(2_000_000);
    expect(Number(rows[0].ditonton)).toBe(9_000);
    expect(Number(rows[0].ctr)).toBeCloseTo(0.025, 6);
    expect(rows[0].sumber_penonton).toEqual([{ label: 'Rekomendasi', ditonton: 6000, penonton: 2500, penonton_efektif: 2000 }]);

    const laporan = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(laporan.videoShopee).toMatchObject({ aktif: true, gmvDibuat: 2_000_000, pesananDibuat: 20, crPenonton: 0.005 });
    expect(laporan.videoShopee?.sumberPenonton).toEqual([{ label: 'Rekomendasi', ditonton: 6000, penonton: 2500, penontonEfektif: 2000 }]);
    expect(laporan.video).toBeNull(); // bagian per-video TikTok tetap kosong untuk Shopee
  });

  it('commit ULANG periode yang sama mengganti (bukan menumpuk) baris Video & Meta', async () => {
    const cpId = await fixture();
    const paket = [
      shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'),
      videoShopeeBerkas('video.csv'),
      metaAdsBerkas('meta.xlsx', [['2026-07-01 - 2026-07-07', 'CPAS A', 100_000, 100_000, 1_000, 10]]),
    ];
    await commitUploadBatch(sql, ownerActor(), cpId, paket, []);
    await commitUploadBatch(sql, ownerActor(), cpId, paket, []);
    const [{ n: nVideo }] = await sql<{ n: number }[]>`select count(*)::int as n from pdt_fact_video_periode where client_platform_id = ${cpId}`;
    const [{ n: nMeta }] = await sql<{ n: number }[]>`select count(*)::int as n from pdt_fact_ads where client_platform_id = ${cpId} and sumber = 'meta_ads'`;
    expect(nVideo).toBe(1);
    expect(nMeta).toBe(1);
  });

  it('shopee_ams_afiliasi menyimpan Estimasi Komisi; laporan menurunkan Total Komisi + ROI komisi + kontribusi', async () => {
    const cpId = await fixture();
    const ams: PdtPreviewBerkasInput = {
      ...shopeeAmsAfiliasiBerkas('ams.xlsx', []),
      aoa: [
        HEADER_SHOPEE_AMS_AFILIASI,
        ['AFF-1', 'kreator_a', '2000000', '0', '10', '200000', '10'],
        ['AFF-2', 'kreator_b', '1000000', '0', '5', '50000', '20'],
      ],
    };
    await commitUploadBatch(sql, ownerActor(), cpId, [shopeeAdsCpcBerkas('ads.xlsx', '938284780', '01/07/2026 - 31/07/2026'), ams], []);
    const rows = await sql<{ creator_handle: string; komisi: string }[]>`
      select creator_handle, komisi from pdt_fact_creator_period where client_platform_id = ${cpId} order by creator_handle`;
    expect(rows.map((r) => [r.creator_handle, Number(r.komisi)])).toEqual([['kreator_a', 200_000], ['kreator_b', 50_000]]);

    const laporan = await rakitLaporanShopee(sql, cpId, '2026-07-01');
    expect(laporan.afiliasi).toMatchObject({ gmv: 3_000_000, komisi: 250_000, roiKomisi: 12 });
    expect(laporan.kreator?.top[0]).toMatchObject({ handle: 'kreator_a', komisi: 200_000, roiKomisi: 10 });
  });
});

// ---------------------------------------------------------------------------
// PDT-SALES-BACA (permintaan Cena/Sales, disetujui pemilik 2026-11-19) — Sales
// PIC klien membaca Laporan PDT kliennya sendiri, READ-ONLY. Fixture
// `insertClient` menulis `sales_pic_id = 'ZZ-BUDI'`, jadi aktor Sales ber-id
// itu adalah Sales PIC; Sales lain (ZZ-SALES-LAIN) bukan.
// ---------------------------------------------------------------------------
describeDb('PDT-SALES-BACA — Sales PIC membaca laporan kliennya sendiri, read-only', () => {
  const salesPic = () => ({ employeeId: 'ZZ-BUDI', role: permission.makeRole({ division: 'Sales', level: 'staff' }) });
  const salesLain = () => ({ employeeId: 'ZZ-SALES-LAIN', role: permission.makeRole({ division: 'Sales', level: 'staff' }) });

  async function fixture(platform: 'TikTok Shop' | 'Shopee' = 'TikTok Shop'): Promise<{ cpId: number; kirimanId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, platform);
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    return { cpId, kirimanId: dikirim.id };
  }

  it('Sales PIC membaca laporan langsung, riwayat kiriman, snapshot, render, dan narasi kliennya', async () => {
    const { cpId, kirimanId } = await fixture();
    await expect(bacaLaporanPdt(sql, salesPic(), cpId, '2026-07-01')).resolves.toHaveProperty('platform', 'tiktok');
    const riwayat = await riwayatKirimanPdt(sql, salesPic(), cpId);
    expect(riwayat.map((r) => r.id)).toEqual([kirimanId]);
    await expect(bacaKirimanLaporanPdt(sql, salesPic(), kirimanId)).resolves.toHaveProperty('id', kirimanId);
    await expect(laporanUntukRenderPdt(sql, salesPic(), kirimanId, 'klien')).resolves.toHaveProperty('id', kirimanId);
    const state = await bacaInsightKiriman(sql, salesPic(), kirimanId);
    expect(state.bolehTerbitkan).toBe(false);
  });

  it('Sales yang BUKAN Sales PIC klien itu ditolak di setiap jalur baca (ganti URL tidak membuka data klien lain)', async () => {
    const { cpId, kirimanId } = await fixture('Shopee');
    await expect(bacaLaporanPdt(sql, salesLain(), cpId, '2026-07-01')).rejects.toThrow(ForbiddenError);
    await expect(riwayatKirimanPdt(sql, salesLain(), cpId)).rejects.toThrow(ForbiddenError);
    await expect(bacaKirimanLaporanPdt(sql, salesLain(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    await expect(laporanUntukRenderPdt(sql, salesLain(), kirimanId, 'internal')).rejects.toThrow(ForbiddenError);
    await expect(bacaInsightKiriman(sql, salesLain(), kirimanId)).rejects.toThrow(ForbiddenError);
  });

  it('Sales PIC TIDAK boleh kirim, menyunting narasi, menerbitkan, mencabut, atau membaca riwayat unggahan', async () => {
    const { cpId, kirimanId } = await fixture();
    await expect(kirimLaporanPdt(sql, salesPic(), cpId, '2026-07-01')).rejects.toThrow(ForbiddenError);
    await expect(simpanInsightKiriman(sql, salesPic(), kirimanId, {
      ringkasan: 'x', poin: ['p'], rekomendasi_tinggi: [], rekomendasi_sedang: [], outlook: 'o', indikator: [],
    })).rejects.toThrow(ForbiddenError);
    await expect(resetInsightKiriman(sql, salesPic(), kirimanId)).rejects.toThrow(ForbiddenError);
    await expect(terbitkanKiriman(sql, salesPic(), kirimanId)).rejects.toThrow(ForbiddenError);
    await expect(cabutKiriman(sql, salesPic(), kirimanId, 'alasan')).rejects.toThrow(ForbiddenError);
    await expect(listRiwayatBatchPdt(sql, salesPic(), cpId)).rejects.toThrow(ForbiddenError);
  });
});

// PDT-SALES-BACA-SPV (2026-12-17) — SPV Sales & Sales Admin membaca laporan
// klien yang BUKAN PIC-nya di semua jalur baca, tetap read-only. Fixture
// insertClient menulis sales_pic_id = 'ZZ-BUDI'.
describeDb('PDT-SALES-BACA-SPV — SPV Sales & Sales Admin membaca semua klien, read-only', () => {
  const spvSales = () => ({ employeeId: 'ZZ-SPV-SALES', role: permission.makeRole({ division: 'Sales', level: 'spv' }) });
  const salesAdmin = () => ({ employeeId: 'ZZ-SALES-ADMIN', role: permission.makeRole({ division: 'Sales', level: 'staff', salesAdmin: true }) });
  const salesLain = () => ({ employeeId: 'ZZ-SALES-LAIN', role: permission.makeRole({ division: 'Sales', level: 'staff' }) });

  async function fixture(): Promise<{ cpId: number; kirimanId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, OWNER_AM);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const dikirim = await kirimLaporanPdt(sql, ownerActor(), cpId, '2026-07-01');
    return { cpId, kirimanId: dikirim.id };
  }

  it('membaca laporan langsung, riwayat, snapshot, render, dan narasi klien yang bukan PIC-nya', async () => {
    const { cpId, kirimanId } = await fixture();
    for (const a of [spvSales(), salesAdmin()]) {
      await expect(bacaLaporanPdt(sql, a, cpId, '2026-07-01')).resolves.toHaveProperty('platform', 'shopee');
      const riwayat = await riwayatKirimanPdt(sql, a, cpId);
      expect(riwayat.map((r) => r.id)).toEqual([kirimanId]);
      await expect(bacaKirimanLaporanPdt(sql, a, kirimanId)).resolves.toHaveProperty('id', kirimanId);
      await expect(laporanUntukRenderPdt(sql, a, kirimanId, 'internal')).resolves.toHaveProperty('id', kirimanId);
      const state = await bacaInsightKiriman(sql, a, kirimanId);
      expect(state.bolehTerbitkan).toBe(false);
    }
  });

  it('staf Sales biasa yang bukan PIC tetap ditolak', async () => {
    const { cpId, kirimanId } = await fixture();
    await expect(bacaLaporanPdt(sql, salesLain(), cpId, '2026-07-01')).rejects.toThrow(ForbiddenError);
    await expect(bacaKirimanLaporanPdt(sql, salesLain(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
  });

  it('SPV Sales dan Sales Admin TIDAK boleh kirim, menyunting narasi, menerbitkan, mencabut, atau membaca riwayat unggahan', async () => {
    const { cpId, kirimanId } = await fixture();
    for (const a of [spvSales(), salesAdmin()]) {
      await expect(kirimLaporanPdt(sql, a, cpId, '2026-07-01')).rejects.toThrow(ForbiddenError);
      await expect(simpanInsightKiriman(sql, a, kirimanId, {
        ringkasan: 'x', poin: ['p'], rekomendasi_tinggi: [], rekomendasi_sedang: [], outlook: 'o', indikator: [],
      })).rejects.toThrow(ForbiddenError);
      await expect(resetInsightKiriman(sql, a, kirimanId)).rejects.toThrow(ForbiddenError);
      await expect(terbitkanKiriman(sql, a, kirimanId)).rejects.toThrow(ForbiddenError);
      await expect(cabutKiriman(sql, a, kirimanId, 'alasan')).rejects.toThrow(ForbiddenError);
      await expect(listRiwayatBatchPdt(sql, a, cpId)).rejects.toThrow(ForbiddenError);
    }
  });
});

// ---------------------------------------------------------------------------
// PDT-LEAD-TIM-BACA (2026-12-18) — Lead Account membaca laporan PDT klien yang
// AM pemiliknya (`assigned_am_id`) anggota timnya (`lead_team_members`),
// READ-ONLY. Tim dimuat dari TABEL oleh domain (`withLeadTeam`), bukan dari
// aktor pemanggil — aktor di sini sengaja TANPA `teamMemberIds`.
// ---------------------------------------------------------------------------
describeDb('PDT-LEAD-TIM-BACA — Lead Account membaca laporan klien anggota timnya, read-only', () => {
  const LEAD = 'ZPDT-LEADTIM-DB';
  const AM_LUAR = 'ZPDT-AM-LUAR-DB';
  const leadAccount = () => ({ employeeId: LEAD, role: permission.makeRole({ division: 'Account', level: 'lead' }) });
  const leadCreative = () => ({ employeeId: LEAD, role: permission.makeRole({ division: 'Creative', level: 'lead' }) });

  beforeAll(async () => {
    if (!sql) return;
    await sql`
      insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${LEAD}, 'Lead Account Uji PDT', 'zpdt-leadtim-db@mea.co.id', 'Account', 'Lead Account', true, 'SYSTEM'),
             (${AM_LUAR}, 'AM Luar Tim Uji PDT', 'zpdt-am-luar-db@mea.co.id', 'Account', 'Account Manager', true, 'SYSTEM')
      on conflict (employee_id) do nothing`;
    await sql`
      insert into lead_team_members (lead_employee_id, member_employee_id, aktif, created_by)
      values (${LEAD}, ${OWNER_AM}, true, 'SYSTEM')
      on conflict (lead_employee_id, member_employee_id) do update set aktif = true`;
  });

  afterAll(async () => {
    if (!sql) return;
    await sql`delete from lead_team_members where lead_employee_id = ${LEAD}`;
    await sql`delete from employees where employee_id in (${LEAD}, ${AM_LUAR})`;
  });

  async function fixture(am: string = OWNER_AM): Promise<{ cpId: number; kirimanId: number }> {
    const clientId = nextClientId();
    await insertClient(clientId, am);
    const cpId = await insertClientPlatform(clientId, 'Shopee');
    const pengirim = { employeeId: am, role: permission.makeRole({ division: 'Account', level: 'staff' }) };
    const dikirim = await kirimLaporanPdt(sql, pengirim, cpId, '2026-07-01');
    return { cpId, kirimanId: dikirim.id };
  }

  it('membaca laporan langsung, riwayat kiriman, snapshot, render, dan narasi klien milik AM anggota timnya', async () => {
    const { cpId, kirimanId } = await fixture();
    await expect(bacaLaporanPdt(sql, leadAccount(), cpId, '2026-07-01')).resolves.toHaveProperty('platform', 'shopee');
    const riwayat = await riwayatKirimanPdt(sql, leadAccount(), cpId);
    expect(riwayat.map((r) => r.id)).toEqual([kirimanId]);
    await expect(bacaKirimanLaporanPdt(sql, leadAccount(), kirimanId)).resolves.toHaveProperty('id', kirimanId);
    await expect(laporanUntukRenderPdt(sql, leadAccount(), kirimanId, 'internal')).resolves.toHaveProperty('id', kirimanId);
    const state = await bacaInsightKiriman(sql, leadAccount(), kirimanId);
    expect(state.bolehTerbitkan).toBe(false);
  });

  it('klien di luar timnya ditolak di setiap jalur baca', async () => {
    const { cpId, kirimanId } = await fixture(AM_LUAR);
    await expect(bacaLaporanPdt(sql, leadAccount(), cpId, '2026-07-01')).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    await expect(riwayatKirimanPdt(sql, leadAccount(), cpId)).rejects.toThrow(ForbiddenError);
    await expect(bacaKirimanLaporanPdt(sql, leadAccount(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    await expect(laporanUntukRenderPdt(sql, leadAccount(), kirimanId, 'internal')).rejects.toThrow(ForbiddenError);
    await expect(bacaInsightKiriman(sql, leadAccount(), kirimanId)).rejects.toThrow(ForbiddenError);
  });

  it('anggota tim NONAKTIF tidak lagi membuka laporan kliennya', async () => {
    const { cpId } = await fixture();
    await sql`update lead_team_members set aktif = false where lead_employee_id = ${LEAD} and member_employee_id = ${OWNER_AM}`;
    try {
      await expect(bacaLaporanPdt(sql, leadAccount(), cpId, '2026-07-01')).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    } finally {
      await sql`update lead_team_members set aktif = true where lead_employee_id = ${LEAD} and member_employee_id = ${OWNER_AM}`;
    }
  });

  it('Lead divisi non-Account dengan tim yang sama tetap ditolak', async () => {
    const { cpId, kirimanId } = await fixture();
    await expect(bacaLaporanPdt(sql, leadCreative(), cpId, '2026-07-01')).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
    await expect(bacaKirimanLaporanPdt(sql, leadCreative(), kirimanId)).rejects.toThrow(MSG_LAPORAN_FORBIDDEN);
  });

  it('Lead Account TIDAK boleh unggah, kirim, menyunting narasi, menerbitkan (ulang), atau mencabut klien anggota timnya', async () => {
    const { cpId, kirimanId } = await fixture();
    await expect(previewUploadBatch(sql, leadAccount(), cpId, [])).rejects.toThrow(ForbiddenError);
    await expect(kirimLaporanPdt(sql, leadAccount(), cpId, '2026-07-01')).rejects.toThrow(ForbiddenError);
    await expect(simpanInsightKiriman(sql, leadAccount(), kirimanId, {
      ringkasan: 'x', poin: ['p'], rekomendasi_tinggi: [], rekomendasi_sedang: [], outlook: 'o', indikator: [],
    })).rejects.toThrow(ForbiddenError);
    await expect(resetInsightKiriman(sql, leadAccount(), kirimanId)).rejects.toThrow(ForbiddenError);
    await expect(terbitkanKiriman(sql, leadAccount(), kirimanId)).rejects.toThrow(ForbiddenError);
    await expect(terbitkanUlangKiriman(sql, leadAccount(), kirimanId)).rejects.toThrow(ForbiddenError);
    await expect(cabutKiriman(sql, leadAccount(), kirimanId, 'alasan')).rejects.toThrow(ForbiddenError);
  });
});
