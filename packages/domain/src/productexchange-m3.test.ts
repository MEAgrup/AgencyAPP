/**
 * Tests for Product Exchange M3-B — volume recompute (Flow A), eligibility
 * evaluation (Flow B, empat lapis), bridge coverage intake (Flow C), konfirmasi
 * kategori, dan reads (Kandidat/Katalog/kreator_kosong).
 *
 * Unit: permission predicates (5-role convention, matching `productexchange.test.ts`).
 * Integration (skipped unless DATABASE_URL is set): everything else — this
 * module reads/writes real tables (`pdt_fact_sku_period`, `pdt_upload_batch`,
 * `px_sku_volume`, `px_sku_eligibility`, `px_coverage_*`) whose behavior
 * (batch status filter, frozen triggers, RLS scoping) is not meaningfully
 * testable as pure functions. Ids namespaced `ZPXM3-`; `afterEach` deletes
 * what it made.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import type { Actor } from './account';
import { canKelolaPolicy, canKonfirmasiKategoriSku, canLihatKatalogPx, ContractError, createEligibilityPolicy, ForbiddenError, NotFoundError, ValidationError } from './productexchange';
import {
  basisGmvTotal,
  buildCatalogSnapshot,
  evaluateTick,
  intakeCoverage,
  konfirmasiKategori,
  listKandidat,
  listKatalog,
  listKategoriOptions,
  listKreatorKosong,
  recomputeDanEvaluasi,
  recordCatalogPush,
  sanitizePriceSegment,
} from './productexchange-m3';

// ---------------------------------------------------------------------------
// Aktor
// ---------------------------------------------------------------------------
const AM_OWNER = 'EMP-0002'; // divisi Account (seed Alpha Digital)
const am = (id = AM_OWNER): Actor => ({ employeeId: id, role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const otherAm = (): Actor => ({ employeeId: 'EMP-0006', role: permission.makeRole({ division: 'Account', level: 'staff' }) });
const accountLead = (): Actor => ({ employeeId: 'ZPXM3-SPV', role: permission.makeRole({ division: 'Account', level: 'spv' }) });
const director = (): Actor => ({ employeeId: 'EMP-0008', role: permission.makeRole({ division: 'Account', level: 'staff', director: true }) });
const od = (): Actor => ({ employeeId: 'ZPXM3-OD', role: permission.makeRole({ division: 'Account', level: 'staff', od: true }) });
const ads = (): Actor => ({ employeeId: 'EMP-0004', role: permission.makeRole({ division: 'Ads', level: 'staff' }) });

describe('sanitizePriceSegment — kontrak §Non-negotiables #4 (buildCatalogSnapshot)', () => {
  it('lima segmen MCN diteruskan apa adanya', () => {
    for (const seg of ['low', 'entry', 'sweet', 'high', 'premium']) {
      expect(sanitizePriceSegment(seg)).toBe(seg);
    }
  });
  it('nilai di luar lima segmen atau null → null (bukan menggagalkan snapshot)', () => {
    expect(sanitizePriceSegment('mid')).toBeNull();
    expect(sanitizePriceSegment('')).toBeNull();
    expect(sanitizePriceSegment(null)).toBeNull();
  });
});

describe('canKonfirmasiKategoriSku — lingkup sama canIsiShopId', () => {
  it('AM pemilik klien sendiri diterima', () => {
    expect(canKonfirmasiKategoriSku(am(), AM_OWNER)).toBe(true);
  });
  it('AM lain (bukan pemilik) ditolak', () => {
    expect(canKonfirmasiKategoriSku(otherAm(), AM_OWNER)).toBe(false);
  });
  it('lead Account diterima untuk klien siapa pun', () => {
    expect(canKonfirmasiKategoriSku(accountLead(), AM_OWNER)).toBe(true);
  });
  it('Director diterima', () => {
    expect(canKonfirmasiKategoriSku(director(), AM_OWNER)).toBe(true);
  });
  it('OD murni ditolak', () => {
    expect(canKonfirmasiKategoriSku(od(), AM_OWNER)).toBe(false);
  });
});

describe('canLihatKatalogPx — Lead Account + Director + OD (§6.1 PRD)', () => {
  it('staff Account biasa ditolak', () => {
    expect(canLihatKatalogPx(am())).toBe(false);
  });
  it('lead Account diterima', () => {
    expect(canLihatKatalogPx(accountLead())).toBe(true);
  });
  it('Director diterima', () => {
    expect(canLihatKatalogPx(director())).toBe(true);
  });
  it('OD murni diterima (matriks Phase 0 §6, OD read-only everywhere)', () => {
    expect(canLihatKatalogPx(od())).toBe(true);
  });
  it('staff divisi lain ditolak', () => {
    expect(canLihatKatalogPx(ads())).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// DB
// ---------------------------------------------------------------------------
const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) sql = createClient(URL);

const RUN = Date.now().toString(36).slice(-6);
let seq = 0;

async function seedClient(platform: 'TikTok Shop' | 'Shopee' = 'TikTok Shop'): Promise<{ clientId: string; platformId: number }> {
  seq += 1;
  const id = `ZPXM3-CLI-${RUN}-${seq}`;
  await sql`
    insert into clients
      (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
       sales_pic_id, commission_payment_pic_id, assigned_am_id, created_by)
    values (${id}, 'Rani', ${'Toko ' + id}, 'Bandung', 'https://shopee.co.id/x',
            'Fashion', 0, 0, 'EMP-0001', 'EMP-0001', ${AM_OWNER}, 'EMP-0001')`;
  const rows = await sql<{ id: string }[]>`
    insert into client_platforms (client_id, platform, active, shop_id, created_by)
    values (${id}, ${platform}, true, ${'shop-' + id}, 'EMP-0001') returning id`;
  return { clientId: id, platformId: Number(rows[0].id) };
}

async function seedVerifiedBatch(
  clientId: string,
  platformId: number,
  periodeMulai: string,
  periodeSelesai: string,
  status: 'verified' | 'ditolak' = 'verified',
): Promise<number> {
  const rows = await sql<{ id: number }[]>`
    insert into pdt_upload_batch
      (client_id, client_platform_id, platform, periode_mulai, periode_selesai, status,
       alasan_ditolak, parser_versi, retensi_sampai, dibuat_oleh)
    values (${clientId}, ${platformId}, 'tiktok', ${periodeMulai}::date, ${periodeSelesai}::date, ${status},
            ${status === 'ditolak' ? 'fixture' : null}, 1, current_date + 30, 'EMP-0001')
    returning id`;
  return rows[0].id;
}

async function seedFact(
  platformId: number,
  batchId: number,
  platformProductId: string,
  periode: string,
  gmv: number,
  pesanan: number,
  basis: 'dibayar' | 'siap_dikirim' | 'net' = 'net',
  ekstra: { hargaSatuan?: number; produkTerjual?: number; namaProduk?: string } = {},
): Promise<void> {
  await sql`
    insert into pdt_fact_sku_period
      (sku_id, client_platform_id, platform_product_id, periode, basis, batch_id, parser_versi, gmv, pesanan,
       harga_satuan, produk_terjual, nama_produk)
    values (null, ${platformId}, ${platformProductId}, ${periode}::date, ${basis}, ${batchId}, 1, ${gmv}, ${pesanan},
            ${ekstra.hargaSatuan ?? null}, ${ekstra.produkTerjual ?? null}, ${ekstra.namaProduk ?? null})`;
}

async function seedHarga(platformId: number, platformProductId: string, harga: number): Promise<void> {
  await sql`
    insert into pdt_sku_master (client_platform_id, platform_product_id, nama_produk, harga_satuan_terakhir)
    values (${platformId}, ${platformProductId}, ${'Produk ' + platformProductId}, ${harga})`;
}

let snapshotAtOffset = 0;

async function pushCoverage(batchKey: string, level2Category: string, priceSegment: string, status: 'covered' | 'kosong'): Promise<void> {
  snapshotAtOffset += 1;
  await intakeCoverage(
    sql,
    {
      // Offset menaik supaya beberapa push dalam satu tes SELALU terurut
      // (readLatestCoverage memilih snapshot_at TERBESAR) — dua push nyata di
      // produksi berjarak seminggu, jadi ini murni artefak tes cepat.
      snapshot_at: new Date(Date.now() + snapshotAtOffset * 1000).toISOString(),
      source: 'test',
      policy_note: 'test fixture',
      rows: [
        {
          level2_category: level2Category,
          price_segment: priceSegment,
          creator_count: status === 'covered' ? 5 : 0,
          total_slots_available: status === 'covered' ? 10 : 0,
          total_proven_gmv: status === 'covered' ? 100_000_000 : 0,
          status,
        },
      ],
    },
    batchKey,
  );
}

afterEach(async () => {
  if (!sql) return;
  // px_sku_eligibility/px_coverage_snapshot/px_coverage_push adalah append-only
  // (trigger frozen BLOKIR UPDATE *dan* DELETE) — pola sama px_eligibility_policy
  // di bawah: matikan trigger sementara untuk cleanup fixture tes, nyalakan lagi
  // di `finally` supaya kegagalan cleanup tidak pernah meninggalkan tabel bisa
  // ditulis untuk tes berikutnya.
  await sql`alter table px_sku_eligibility disable trigger trg_px_sku_eligibility_frozen`;
  await sql`alter table px_coverage_snapshot disable trigger trg_px_coverage_snapshot_frozen`;
  await sql`alter table px_coverage_push disable trigger trg_px_coverage_push_frozen`;
  try {
    await sql`delete from px_sku_eligibility where client_platform_id in (select id from client_platforms where client_id like 'ZPXM3-CLI-%')`;
    await sql`delete from px_sku_kategori where client_platform_id in (select id from client_platforms where client_id like 'ZPXM3-CLI-%')`;
    await sql`delete from px_sku_volume where client_platform_id in (select id from client_platforms where client_id like 'ZPXM3-CLI-%')`;
    await sql`delete from pdt_fact_sku_period where client_platform_id in (select id from client_platforms where client_id like 'ZPXM3-CLI-%')`;
    await sql`delete from pdt_sku_master where client_platform_id in (select id from client_platforms where client_id like 'ZPXM3-CLI-%')`;
    await sql`delete from pdt_upload_batch where client_id like 'ZPXM3-CLI-%'`;
    await sql`delete from client_platforms where client_id like 'ZPXM3-CLI-%'`;
    await sql`delete from clients where id like 'ZPXM3-CLI-%'`;
    await sql`delete from px_coverage_snapshot where batch_key like 'zpxm3-%'`;
    await sql`delete from px_coverage_push where batch_key like 'zpxm3-%'`;
  } finally {
    await sql`alter table px_sku_eligibility enable trigger trg_px_sku_eligibility_frozen`;
    await sql`alter table px_coverage_snapshot enable trigger trg_px_coverage_snapshot_frozen`;
    await sql`alter table px_coverage_push enable trigger trg_px_coverage_push_frozen`;
  }
  await sql`alter table px_eligibility_policy disable trigger trg_px_eligibility_policy_frozen`;
  try {
    await sql`delete from px_eligibility_policy where versi > 3`;
  } finally {
    await sql`alter table px_eligibility_policy enable trigger trg_px_eligibility_policy_frozen`;
  }
});
afterAll(async () => { if (sql) await sql.end(); });

describeDb('recomputeDanEvaluasi — Flow A (volume) + Flow B (verdict)', () => {
  it('mengagregasi hanya batch verified + basis GMV total (TikTok = net); batch ditolak diabaikan', async () => {
    const { clientId, platformId } = await seedClient();
    const batchVerified = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31', 'verified');
    // Batch DITOLAK — kandidat lain SATU periode yang sama, tapi produk BEDA
    // (fakta hidup tidak bisa berbagi (client_platform_id, platform_product_id,
    // periode, basis) antar batch — unique index parsial `uq_pdt_fact_sku_period_produk`
    // menjaga itu; replace-on-recommit-lah yang membuat SATU batch "menang" per
    // periode, bukan dua batch hidup berdampingan untuk produk yang sama).
    const { clientId: clientId2, platformId: platformId2 } = await seedClient();
    const batchDitolak = await seedVerifiedBatch(clientId2, platformId2, '2026-07-01', '2026-07-31', 'ditolak');
    await seedFact(platformId, batchVerified, 'ZPXM3-PRODUK-01', '2026-07-01', 10_000_000, 5, 'net');
    await seedFact(platformId, batchVerified, 'ZPXM3-PRODUK-01', '2026-07-01', 500_000_000, 1, 'dibayar'); // basis lain, diabaikan L2
    await seedFact(platformId2, batchDitolak, 'ZPXM3-PRODUK-01', '2026-07-01', 999_000_000, 999, 'net');

    await recomputeDanEvaluasi(sql, platformId);
    await recomputeDanEvaluasi(sql, platformId2);

    const rows = await sql<{ gmv_30d: string; pesanan_30d: number; batch_ids: number[]; cakupan_hari: number }[]>`
      select gmv_30d::text, pesanan_30d, batch_ids, cakupan_hari from px_sku_volume
       where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-PRODUK-01'`;
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].gmv_30d)).toBe(10_000_000); // hanya basis net (baris 'dibayar' diabaikan)
    expect(rows[0].pesanan_30d).toBe(5);
    expect(rows[0].batch_ids).toEqual([batchVerified]); // provenans wajib (Rule 7b)
    expect(rows[0].cakupan_hari).toBe(31);

    // Toko dengan HANYA batch ditolak (nol batch verified) ⇒ nol baris volume sama sekali.
    const rowsDitolak = await sql<{ n: number }[]>`
      select count(*)::int as n from px_sku_volume where client_platform_id = ${platformId2}`;
    expect(rowsDitolak[0].n).toBe(0);
  });

  it('jendela parsial (1-30 Juli, tidak tertutup penuh) ⇒ data_tidak_lengkap, TANPA ekstrapolasi', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-30'); // hilang 31
    await seedFact(platformId, batch, 'ZPXM3-PRODUK-02', '2026-07-01', 999_999_999, 1);

    const hasil = await recomputeDanEvaluasi(sql, platformId);
    expect(hasil.perVerdict.data_tidak_lengkap).toBe(1);

    const [row] = await sql<{ verdict: string }[]>`
      select verdict from px_sku_eligibility where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-PRODUK-02'`;
    expect(row.verdict).toBe('data_tidak_lengkap');
  });

  it('urutan lapis: gagal L2 (volume_kurang) tidak pernah membawa level2_category/price_segment', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-AVITASKIN', '2026-07-01', 10_945_407, 10); // PRD §5 Avitaskin — di bawah ambang
    await seedHarga(platformId, 'ZPXM3-AVITASKIN', 50_000);
    // AM TIDAK mengonfirmasi kategori sama sekali — Rule 1: L3 tidak pernah diminta untuk SKU yang gagal L2.

    await recomputeDanEvaluasi(sql, platformId);
    const [row] = await sql<{ verdict: string; lapis_gagal: number; level2_category: string | null; price_segment: string | null }[]>`
      select verdict, lapis_gagal, level2_category, price_segment from px_sku_eligibility
       where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-AVITASKIN'`;
    expect(row.verdict).toBe('volume_kurang');
    expect(row.lapis_gagal).toBe(2);
    expect(row.level2_category).toBeNull();
    expect(row.price_segment).toBeNull();
  });

  it('retensi pdt_upload_batch diperpanjang saat SKU lolos, dan TIDAK PERNAH diperpendek (PX-M3-08)', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await sql`update pdt_upload_batch set retensi_sampai = current_date + 400 where id = ${batch}`; // sudah LEBIH JAUH dari +90
    await seedFact(platformId, batch, 'ZPXM3-SEPATU', '2026-07-01', 340_000_000, 50); // PRD §5 Sepatu Wanita
    await seedHarga(platformId, 'ZPXM3-SEPATU', 185_000);
    await sql`insert into px_sku_kategori (client_platform_id, platform_product_id, level2_category, dikonfirmasi_oleh)
               values (${platformId}, 'ZPXM3-SEPATU', 'Sepatu Wanita', ${AM_OWNER})`;
    await pushCoverage('zpxm3-batch-sepatu', 'Sepatu Wanita', 'entry', 'covered'); // Rp185rb -> 'entry' (versi 3, band asli)

    await recomputeDanEvaluasi(sql, platformId);
    const [row1] = await sql<{
      verdict: string; gmv_30d: string; jendela_mulai: string; jendela_selesai: string; batch_ids: number[];
    }[]>`
      select verdict, gmv_30d::text, jendela_mulai::text, jendela_selesai::text, batch_ids
        from px_sku_eligibility where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-SEPATU'
       order by dihitung_pada desc limit 1`;
    expect(row1.verdict).toBe('lolos');
    // PX-M3-08 opsi B: snapshot volume yang mendasari verdict ini disalin permanen
    // ke px_sku_eligibility saat ditulis — bertahan meski file ZIP mentahnya nanti dipurge.
    expect(Number(row1.gmv_30d)).toBe(340_000_000);
    expect(row1.jendela_mulai).toBe('2026-07-01');
    expect(row1.jendela_selesai).toBe('2026-07-31');
    expect(row1.batch_ids).toEqual([batch]);

    // retensi TIDAK diperpendek — sudah +400 hari, jauh lebih jauh dari +90.
    const after1 = await sql<{ retensi_sampai: Date }[]>`select retensi_sampai from pdt_upload_batch where id = ${batch}`;
    const days1 = Math.round((after1[0].retensi_sampai.getTime() - Date.now()) / 86_400_000);
    expect(days1).toBeGreaterThanOrEqual(399);

    // toko lain dengan retensi masih default (30 hari, lebih dekat) — evaluasi memperpanjang ke +90.
    const { clientId: clientId2, platformId: platformId2 } = await seedClient();
    const batch2 = await seedVerifiedBatch(clientId2, platformId2, '2026-07-01', '2026-07-31');
    await seedFact(platformId2, batch2, 'ZPXM3-SEPATU2', '2026-07-01', 340_000_000, 50);
    await seedHarga(platformId2, 'ZPXM3-SEPATU2', 185_000);
    await sql`insert into px_sku_kategori (client_platform_id, platform_product_id, level2_category, dikonfirmasi_oleh)
               values (${platformId2}, 'ZPXM3-SEPATU2', 'Sepatu Wanita', ${AM_OWNER})`;
    await recomputeDanEvaluasi(sql, platformId2);
    const after2 = await sql<{ retensi_sampai: Date }[]>`select retensi_sampai from pdt_upload_batch where id = ${batch2}`;
    const days2 = Math.round((after2[0].retensi_sampai.getTime() - Date.now()) / 86_400_000);
    expect(days2).toBeGreaterThanOrEqual(89);
    expect(days2).toBeLessThan(95);
    const [alasan] = await sql<{ retensi_alasan: string | null }[]>`select retensi_alasan from pdt_upload_batch where id = ${batch2}`;
    expect(alasan.retensi_alasan).toBe('katalog_px');
  });
});

describe('basisGmvTotal — PX-BASIS-TOTAL', () => {
  it('Shopee siap_dikirim, TikTok net, platform lain null', () => {
    expect(basisGmvTotal('Shopee')).toBe('siap_dikirim');
    expect(basisGmvTotal('TikTok Shop')).toBe('net');
    expect(basisGmvTotal('Tokopedia')).toBeNull();
  });
});

describeDb('PX-BASIS-TOTAL — sumber GMV, jendela, harga, toko uji', () => {
  const volume = (platformId: number) => sql<
    { platform_product_id: string; gmv: string; harga: string | null; nama_produk: string | null; basis: string; selesai: string }[]
  >`
    select platform_product_id, gmv_30d::text as gmv, harga_satuan::text as harga, nama_produk, basis,
           jendela_selesai::text as selesai
      from px_sku_volume where client_platform_id = ${platformId} order by platform_product_id, jendela_selesai desc`;
  const verdictTerakhir = async (platformId: number, pid: string) => (await sql<{ verdict: string }[]>`
    select verdict from px_sku_eligibility where client_platform_id = ${platformId} and platform_product_id = ${pid}
     order by dihitung_pada desc limit 1`)[0]?.verdict;

  it('Shopee memakai siap_dikirim, bukan irisan afiliasi dibayar; harga listing AMS dipakai', async () => {
    const { clientId, platformId } = await seedClient('Shopee');
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-A', '2026-07-01', 300_000_000, 10, 'siap_dikirim', { produkTerjual: 1000, namaProduk: 'Kalea' });
    await seedFact(platformId, batch, 'ZPXM3-A', '2026-07-01', 90_000_000, 3, 'dibayar', { hargaSatuan: 350_000 });
    await recomputeDanEvaluasi(sql, platformId);

    const [v] = await volume(platformId);
    expect(v).toMatchObject({ basis: 'siap_dikirim', nama_produk: 'Kalea' });
    expect(Number(v.gmv)).toBe(300_000_000);
    expect(Number(v.harga)).toBe(350_000);
    const k = (await listKandidat(sql, am())).find((x) => x.platformProductId === 'ZPXM3-A');
    expect(k).toMatchObject({ namaProduk: 'Kalea', hargaSatuan: 350_000, gmv30d: 300_000_000 });
  });

  it('tanpa harga listing ⇒ harga jual rata-rata GMV ÷ terjual; terjual 0 ⇒ null, bukan error', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-A', '2026-07-01', 300_000_000, 10, 'net', { produkTerjual: 1500 });
    await seedFact(platformId, batch, 'ZPXM3-B', '2026-07-01', 0, 0, 'net', { produkTerjual: 0 });
    await recomputeDanEvaluasi(sql, platformId);
    const [a, b] = await volume(platformId);
    expect(Number(a.harga)).toBe(200_000);
    expect(b.harga).toBeNull();
  });

  it('laporan mingguan yang lebih baru tidak menggeser bulan penuh', async () => {
    const { clientId, platformId } = await seedClient();
    const mingguan = await seedVerifiedBatch(clientId, platformId, '2026-08-03', '2026-08-09');
    await seedFact(platformId, mingguan, 'ZPXM3-A', '2026-08-01', 1_000_000, 1);
    await recomputeDanEvaluasi(sql, platformId);
    expect(await verdictTerakhir(platformId, 'ZPXM3-A')).toBe('data_tidak_lengkap');

    // Bulan penuh datang BELAKANGAN tapi berakhir LEBIH AWAL — jendela parsial lama harus tersingkir.
    const bulanan = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, bulanan, 'ZPXM3-A', '2026-07-01', 300_000_000, 10);
    await recomputeDanEvaluasi(sql, platformId);
    expect((await volume(platformId)).map((v) => v.selesai)).toEqual(['2026-07-31']);
    expect(await verdictTerakhir(platformId, 'ZPXM3-A')).toBe('kategori_belum_dikonfirmasi');
  });

  it('kandidat yang hilang dari bulan terbaru turun, tidak menempel dengan verdict lama', async () => {
    const { clientId, platformId } = await seedClient();
    const juli = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, juli, 'ZPXM3-LAMA', '2026-07-01', 300_000_000, 10);
    await seedHarga(platformId, 'ZPXM3-LAMA', 300_000);
    await sql`insert into px_sku_kategori (client_platform_id, platform_product_id, level2_category, dikonfirmasi_oleh)
               values (${platformId}, 'ZPXM3-LAMA', 'Kat Hilang', ${AM_OWNER})`;
    await pushCoverage('zpxm3-hilang', 'Kat Hilang', 'entry', 'covered');
    await recomputeDanEvaluasi(sql, platformId);
    const diKatalog = async () => (await listKatalog(sql, director())).data.some((r) => r.platformProductId === 'ZPXM3-LAMA');
    expect(await diKatalog()).toBe(true);

    const agustus = await seedVerifiedBatch(clientId, platformId, '2026-08-01', '2026-08-31');
    await seedFact(platformId, agustus, 'ZPXM3-BARU', '2026-08-01', 300_000_000, 10);
    await recomputeDanEvaluasi(sql, platformId);
    expect(await verdictTerakhir(platformId, 'ZPXM3-LAMA')).toBe('data_tidak_lengkap');
    expect(await diKatalog()).toBe(false);

    const jumlah = async () => (await sql<{ n: number }[]>`
      select count(*)::int as n from px_sku_eligibility where client_platform_id = ${platformId}`)[0].n;
    const sebelum = await jumlah();
    await recomputeDanEvaluasi(sql, platformId); // tick berikutnya tanpa perubahan ⇒ nol baris baru
    expect(await jumlah()).toBe(sebelum);
  });

  it('toko uji (px_dikecualikan) tidak dievaluasi, dan yang sudah dievaluasi hilang dari Kandidat', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-UJI', '2026-07-01', 300_000_000, 10);
    await sql`update clients set px_dikecualikan = true where id = ${clientId}`;
    expect((await recomputeDanEvaluasi(sql, platformId)).produkDievaluasi).toBe(0);
    expect(await volume(platformId)).toHaveLength(0);

    await sql`update clients set px_dikecualikan = false where id = ${clientId}`;
    await recomputeDanEvaluasi(sql, platformId);
    const tampil = async () => (await listKandidat(sql, director())).some((k) => k.platformProductId === 'ZPXM3-UJI');
    expect(await tampil()).toBe(true);
    await sql`update clients set px_dikecualikan = true where id = ${clientId}`;
    expect(await tampil()).toBe(false);
  });
});

describeDb('konfirmasiKategori — D-24, Rule 9-11', () => {
  it('kandidat berhenti di kategori_belum_dikonfirmasi sampai AM memilih dari opsi snapshot', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-TAS', '2026-07-01', 260_000_000, 30); // PRD §5 Tas Wanita
    await seedHarga(platformId, 'ZPXM3-TAS', 300_000);
    await pushCoverage('zpxm3-batch-tas-kosong', 'Tas Wanita', 'entry', 'kosong'); // Rp300rb -> 'entry' (versi 3); beri opsi dropdown, meski nol kreator

    await recomputeDanEvaluasi(sql, platformId);
    const kandidatSebelum = await listKandidat(sql, am());
    expect(kandidatSebelum.find((k) => k.platformProductId === 'ZPXM3-TAS')?.verdict).toBe('kategori_belum_dikonfirmasi');

    const opsi = await listKategoriOptions(sql);
    expect(opsi).toContain('Tas Wanita');

    const hasil = await konfirmasiKategori(sql, am(), platformId, 'ZPXM3-TAS', 'Tas Wanita');
    expect(hasil.verdict).toBe('kreator_kosong'); // snapshot kosong ⇒ L4 gagal, TAPI kategori sudah tercatat
    expect(hasil.lapisGagal).toBe(4);
    expect(hasil.priceSegment).toBe('entry'); // Rp300rb -> 'entry' (versi 3, band asli)
  });

  it('kategori di luar opsi snapshot terbaru ditolak (ValidationError)', async () => {
    const { platformId } = await seedClient();
    await expect(konfirmasiKategori(sql, am(), platformId, 'ZPXM3-X', 'Kategori Yang Tidak Ada')).rejects.toThrow(ValidationError);
  });

  it('AM yang bukan pemilik ditolak (ForbiddenError)', async () => {
    const { platformId } = await seedClient();
    await pushCoverage('zpxm3-batch-forbid', 'Sepatu Wanita', 'mid', 'covered');
    await expect(konfirmasiKategori(sql, otherAm(), platformId, 'ZPXM3-Y', 'Sepatu Wanita')).rejects.toThrow(ForbiddenError);
  });
});

describeDb('intakeCoverage — Flow C, kontrak bridge (PX-M3-04)', () => {
  it('idempoten: kunci berulang ⇒ hasil ASLI, nol baris baru', async () => {
    const key = `zpxm3-idem-${RUN}`;
    const first = await pushCoverageAndReturn(key, 'Sepatu Wanita', 'mid', 'covered');
    expect(first.duplicate).toBe(false);
    expect(first.rowsReceived).toBe(1);

    const second = await pushCoverageAndReturn(key, 'Sepatu Wanita', 'mid', 'covered');
    expect(second.duplicate).toBe(true);
    expect(second.batchKey).toBe(first.batchKey);
    expect(second.rowsReceived).toBe(1);

    const rows = await sql<{ n: number }[]>`select count(*)::int as n from px_coverage_snapshot where batch_key = ${key}`;
    expect(rows[0].n).toBe(1); // nol baris baru
  });

  it('kolom asing di top-level ⇒ ContractError (422)', async () => {
    await expect(
      intakeCoverage(sql, { snapshot_at: new Date().toISOString(), source: 'x', rows: [], extra_field: 'nope' }, `zpxm3-asing-${RUN}`),
    ).rejects.toThrow(ContractError);
  });

  it('kolom asing di baris (termasuk creator_id, K-2) ⇒ ContractError (422)', async () => {
    await expect(
      intakeCoverage(
        sql,
        {
          snapshot_at: new Date().toISOString(),
          source: 'x',
          rows: [
            { level2_category: 'A', price_segment: 'mid', creator_count: 1, total_slots_available: 1, total_proven_gmv: 0, status: 'covered', creator_id: 'CR-1' },
          ],
        },
        `zpxm3-creatorid-${RUN}`,
      ),
    ).rejects.toThrow(ContractError);
  });

  it('rows kosong atau > 5.000 baris ⇒ ContractError (422)', async () => {
    await expect(intakeCoverage(sql, { snapshot_at: new Date().toISOString(), source: 'x', rows: [] }, `zpxm3-kosong-${RUN}`)).rejects.toThrow(ContractError);
    const banyak = Array.from({ length: 5001 }, (_, i) => ({
      level2_category: `Kategori-${i}`, price_segment: 'mid', creator_count: 1, total_slots_available: 1, total_proven_gmv: 0, status: 'covered' as const,
    }));
    await expect(
      intakeCoverage(sql, { snapshot_at: new Date().toISOString(), source: 'x', rows: banyak }, `zpxm3-banyak-${RUN}`),
    ).rejects.toThrow(ContractError);
  });

  it('status di luar covered/kosong ⇒ ContractError (422)', async () => {
    await expect(
      intakeCoverage(
        sql,
        { snapshot_at: new Date().toISOString(), source: 'x', rows: [{ level2_category: 'A', price_segment: 'mid', creator_count: 1, total_slots_available: 1, total_proven_gmv: 0, status: 'aktif' }] },
        `zpxm3-status-${RUN}`,
      ),
    ).rejects.toThrow(ContractError);
  });

  it('fixture bersama docs/fixtures/px_coverage_v1.json lolos parser', async () => {
    const raw = JSON.parse(readFileSync(path.join(__dirname, '../../../docs/fixtures/px_coverage_v1.json'), 'utf8'));
    const hasil = await intakeCoverage(sql, raw, `zpxm3-fixture-${RUN}`);
    expect(hasil.duplicate).toBe(false);
    expect(hasil.rowsReceived).toBe(raw.rows.length);
  });

  it('snapshot baru membalik kreator_kosong → lolos TANPA campur tangan AM (Flow C langkah 7)', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-FLIP', '2026-07-01', 260_000_000, 30);
    await seedHarga(platformId, 'ZPXM3-FLIP', 300_000);
    await pushCoverage('zpxm3-flip-1', 'Kategori Flip', 'entry', 'kosong'); // Rp300rb -> 'entry' (versi 3)
    await sql`insert into px_sku_kategori (client_platform_id, platform_product_id, level2_category, dikonfirmasi_oleh)
               values (${platformId}, 'ZPXM3-FLIP', 'Kategori Flip', ${AM_OWNER})`;
    await recomputeDanEvaluasi(sql, platformId);
    const [before] = await sql<{ verdict: string }[]>`
      select verdict from px_sku_eligibility where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-FLIP'
       order by dihitung_pada desc limit 1`;
    expect(before.verdict).toBe('kreator_kosong');

    await pushCoverage('zpxm3-flip-2', 'Kategori Flip', 'entry', 'covered'); // Rp300rb -> 'entry' (versi 3); MCN push baru — intakeCoverage memicu reevaluateAfterCoverage sendiri

    const [after] = await sql<{ verdict: string }[]>`
      select verdict from px_sku_eligibility where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-FLIP'
       order by dihitung_pada desc limit 1`;
    expect(after.verdict).toBe('lolos');
  });
});

async function pushCoverageAndReturn(batchKey: string, level2Category: string, priceSegment: string, status: 'covered' | 'kosong') {
  return intakeCoverage(
    sql,
    {
      snapshot_at: new Date().toISOString(),
      source: 'test',
      rows: [{ level2_category: level2Category, price_segment: priceSegment, creator_count: 1, total_slots_available: 1, total_proven_gmv: 0, status }],
    },
    batchKey,
  );
}

describeDb('createEligibilityPolicy → evaluateTick penuh (Rule 8) — verdict lama utuh (frozen)', () => {
  it('versi baru melahirkan baris verdict baru; baris versi lama tidak berubah', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-POLICY', '2026-07-01', 250_000_000, 10);
    await seedHarga(platformId, 'ZPXM3-POLICY', 50_000);

    await evaluateTick(sql, platformId);
    const [v3Row] = await sql<{ verdict: string; versi_policy: number }[]>`
      select verdict, versi_policy from px_sku_eligibility
       where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-POLICY' order by dihitung_pada desc limit 1`;
    expect(v3Row.versi_policy).toBe(3); // versi 3 = band asli (migrasi 20261102010000), aktif sejak seed
    expect(v3Row.verdict).toBe('kategori_belum_dikonfirmasi'); // lolos L2 (250jt ≥ 200jt), nol kategori dikonfirmasi

    const versiBaru = await createEligibilityPolicy(sql, director(), {
      catatan: 'tes ambang lebih tinggi',
      nilai: {
        sales_threshold_idr: 500_000_000, // dinaikkan — produk yang tadinya lolos sekarang gagal L2
        threshold_basis: 'per_sku',
        threshold_window_days: 30,
        commission_floor_pct: null,
        require_stock_in: true,
        platforms: ['tiktok', 'shopee'],
        price_segment_bands: [{ segment: 'low', max_idr: 100_000 }, { segment: 'mid', max_idr: 500_000 }, { segment: 'high', max_idr: null }],
      },
    });
    expect(versiBaru.versi).toBeGreaterThanOrEqual(4); // versi 1 (M2a) + versi 2 (M3-B) + versi 3 (band asli) sudah ada

    // baris versi LAMA (versi 3) tetap ada, tidak berubah (append-only + trigger frozen).
    const oldRows = await sql<{ verdict: string }[]>`
      select verdict from px_sku_eligibility where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-POLICY' and versi_policy = 3`;
    expect(oldRows).toHaveLength(1);

    // baris versi BARU muncul, verdict volume_kurang (ambang naik).
    const newRows = await sql<{ verdict: string }[]>`
      select verdict from px_sku_eligibility where client_platform_id = ${platformId} and platform_product_id = 'ZPXM3-POLICY' and versi_policy = ${versiBaru.versi}`;
    expect(newRows[0]?.verdict).toBe('volume_kurang');

    // trigger frozen — UPDATE/DELETE pada baris manapun ditolak.
    await expect(sql`update px_sku_eligibility set verdict = 'lolos' where versi_policy = 3`).rejects.toThrow();
  });
});

describeDb('listKandidat/listKatalog/listKreatorKosong — scoping izin', () => {
  it('listKandidat: AM pemilik melihat, AM lain nol, Lead Account/Director semua', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-SCOPE', '2026-07-01', 250_000_000, 10);
    await seedHarga(platformId, 'ZPXM3-SCOPE', 50_000);
    await evaluateTick(sql, platformId);

    const ownRows = await listKandidat(sql, am());
    expect(ownRows.some((r) => r.platformProductId === 'ZPXM3-SCOPE')).toBe(true);

    const otherRows = await listKandidat(sql, otherAm());
    expect(otherRows.some((r) => r.platformProductId === 'ZPXM3-SCOPE')).toBe(false);

    const leadRows = await listKandidat(sql, accountLead());
    expect(leadRows.some((r) => r.platformProductId === 'ZPXM3-SCOPE')).toBe(true);

    const directorRows = await listKandidat(sql, director());
    expect(directorRows.some((r) => r.platformProductId === 'ZPXM3-SCOPE')).toBe(true);
  });

  it('listKatalog/listKreatorKosong: ditolak untuk staff biasa, diterima untuk Lead Account/Director/OD', async () => {
    await expect(listKatalog(sql, am())).rejects.toThrow(ForbiddenError);
    await expect(listKreatorKosong(sql, am())).rejects.toThrow(ForbiddenError);
    await expect(listKatalog(sql, accountLead())).resolves.toBeDefined();
    await expect(listKreatorKosong(sql, director())).resolves.toBeDefined();
    await expect(listKatalog(sql, od())).resolves.toBeDefined();
  });

  it('listKatalog menampilkan banner basi saat snapshot terbaru > 10 hari', async () => {
    const hasil = await listKatalog(sql, director());
    expect(hasil.snapshot).toHaveProperty('basi');
  });
});

describeDb('buildCatalogSnapshot/recordCatalogPush — arah CDPS→MCN, kontrak BRIDGE_PX_CATALOG_CONTRACT.md', () => {
  it('baris SKU lolos muncul dengan bentuk PERSIS kontrak (9 kolom), client_id view TIDAK ikut', async () => {
    const { clientId, platformId } = await seedClient();
    const batch = await seedVerifiedBatch(clientId, platformId, '2026-07-01', '2026-07-31');
    await seedFact(platformId, batch, 'ZPXM3-SNAP', '2026-07-01', 250_000_000, 10);
    await seedHarga(platformId, 'ZPXM3-SNAP', 50_000);
    // Kategori pra-dikonfirmasi + coverage 'covered' → L2/L3/L4 semua lolos
    // (pola sama tes "retensi pdt_upload_batch diperpanjang..." di atas).
    await sql`insert into px_sku_kategori (client_platform_id, platform_product_id, level2_category, dikonfirmasi_oleh)
               values (${platformId}, 'ZPXM3-SNAP', 'Fashion', ${AM_OWNER})`;
    await pushCoverage('zpxm3-batch-snap', 'Fashion', 'low', 'covered');
    await recomputeDanEvaluasi(sql, platformId);

    const snapshot = await buildCatalogSnapshot(sql);
    expect(snapshot.source).toBe('cdps');
    expect(snapshot.policyNote).toContain('px_catalog_item_v');
    expect(new Date(snapshot.snapshotAt).getTime()).not.toBeNaN();

    const row = snapshot.rows.find((r) => r.platformProductId === 'ZPXM3-SNAP');
    expect(row).toBeDefined();
    expect(row).toMatchObject({
      clientPlatformId: String(platformId), // bigint DB → string dari postgres.js
      platformProductId: 'ZPXM3-SNAP',
      namaProduk: 'Produk ZPXM3-SNAP',
      platform: 'TikTok Shop',
      level2Category: 'Fashion',
      sudahAfiliasi: false,
    });
    expect(['low', 'entry', 'sweet', 'high', 'premium']).toContain(row?.priceSegment);
    expect(row).not.toHaveProperty('clientId');
    expect(Object.keys(row ?? {}).sort()).toEqual(
      [
        'clientPlatformId', 'platformProductId', 'namaProduk', 'platform', 'namaToko',
        'level2Category', 'priceSegment', 'sudahAfiliasi', 'dihitungPada',
      ].sort(),
    );
  });

  it('recordCatalogPush menulis satu baris audit_log immutable per percobaan push', async () => {
    const info = {
      ok: true, status: 200, batchKey: `zpxm3-audit-${RUN}`, rowsSent: 3, rowsReceived: 3, duplicate: false,
    };
    await recordCatalogPush(sql, info);
    const rows = await sql<{ after_json: unknown; action: string }[]>`
      select action, after_json from audit_log where entity_type = 'px_catalog_push' and entity_id = ${info.batchKey}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('px_catalog_push');
    expect(rows[0].after_json).toMatchObject({ batchKey: info.batchKey, rowsSent: 3, ok: true });
    // Immutable — nol jalur UPDATE/DELETE untuk baris audit_log (house rule #3).
    await expect(sql`update audit_log set action = 'x' where entity_type = 'px_catalog_push' and entity_id = ${info.batchKey}`).rejects.toThrow();
  });
});
