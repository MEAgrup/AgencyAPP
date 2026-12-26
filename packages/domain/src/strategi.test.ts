/**
 * Module 6A — Strategi tests (backlog A-03 / A-04).
 *
 * The assertions are organised around the PRD's rules rather than around the
 * functions, because the rules are what a reader will want to check:
 *
 *   Rule 1  a Strategi exists only for a plan-gated Service
 *   Rule 2  exactly one `Aktif` per Service
 *   Rule 4  `Belum Aktif` skips the baseline but not the launch plan
 *   Rule 5  blank is invalid, `0` is valid
 *   Rule 5a a window below three months needs a written reason
 *   Rule 7  stretch >= floor, enforced at the DB level
 *   Rule 8  every monthly stretch figure carries an assumption
 *   Rule 9  the out-of-scope record cannot be empty
 *   Rule 12 approval is two-outcome and lead-only; a return keeps the version
 *   Rule 13 a revision is a new row; version n stays Aktif until n+1 is approved
 *   Rule 17 the cycle start date freezes once Plan period 1 closes
 *
 * Everything DB-backed is skipped without DATABASE_URL, matching the house
 * pattern. `audit_log` and `strategi_version` are append-only, so fixtures use
 * ids unique per RUN — a fixed id would make "exactly these events" assertions
 * depend on run history (the trap HANDOFF_M6ABC_SESI1 §5 warns about).
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { deleteRisetAwalFixtures, seedRisetAwalSelesai } from './__fixtures__/riset-awal';
import { ident, interview as iv, pdt as pdtCore, permission, visibility } from '@cdps/core';
import * as interview from './interview';
import { createClient, type Sql } from '@cdps/db';
import {
  ALLOWED_DIVISIONS,
  ConflictError,
  ForbiddenError,
  MSG_STRATEGY_REQUIRED,
  ValidationError,
  createBrief,
  guardBriefCreation,
  setStrategyRequirement,
  type BriefInput,
} from './account';
import { decideGate, DECISION_TANPA_PLAN } from './plangate';
import {
  MSG_RISET_AWAL_BELUM_SELESAI,
  risetAwalSelesai,
  MSG_AKSES_BLOCKER_DATE,
  MSG_AKSES_BLOCKER_STATUS,
  MSG_AKSES_DUPLICATE,
  MSG_AKSES_MATRIX_REQUIRED,
  MSG_ASSUMPTION_NOT_FOUND,
  MSG_ASSUMPTION_STATUS_INVALID,
  MSG_ASSUMPTION_STATUS_TERKUNCI,
  MSG_ASSUMPTION_TARGET_UNKNOWN,
  MSG_TARGET_PENDUKUNG_MISSING,
  MSG_BASELINE_GROUP_INCOMPLETE,
  MSG_CHANNEL_NOT_FOUND,
  MSG_CYCLE_LOCKED,
  MSG_DEFINISI_BERHASIL_REQUIRED,
  MSG_GROWTH_THESIS_REQUIRED,
  MSG_DIAGNOSA_ALASAN_REQUIRED,
  MSG_DIAGNOSA_MISSING,
  MSG_INCOMPLETE,
  MSG_KOMPETITOR_REQUIRED,
  MSG_LEADING_INDICATOR_MAX,
  MSG_LEADING_INDICATOR_REQUIRED,
  MSG_NOT_PLAN_GATED,
  MSG_PRASYARAT_KLIEN_REQUIRED,
  MSG_QUICK_WIN_MIN,
  MSG_REVIEW_NOTES_REQUIRED,
  MSG_REVISION_INCOMPLETE,
  MSG_RISIKO_STRUKTURAL_REQUIRED,
  MSG_RISK_MIN,
  MSG_SANGGAHAN_INCOMPLETE,
  MSG_SKENARIO_MUNDUR_REQUIRED,
  MSG_STRATEGI_EXISTS,
  MSG_TIDAK_ADA_BELUM_DIJAWAB,
  MSG_TOP_SKU_REQUIRED,
  MSG_URUTAN_EKSEKUSI_REQUIRED,
  FLOOR_DARI_KONTRAK,
  FLOOR_DISETUJUI_HEAD,
  FLOOR_INPUT_AM,
  MSG_FLOOR_KONTRAK_TIDAK_SESUAI,
  STRATEGI_AKTIF,
  STRATEGI_DIAJUKAN,
  STRATEGI_DIARSIPKAN,
  STRATEGI_DRAFT,
  STRATEGI_DRAFT_REVISI,
  STRATEGI_KEDALUWARSA,
  approveStrategi,
  canApproveStrategi,
  canReadStrategi,
  canWriteStrategi,
  checkCompleteness,
  createStrategi,
  expireStrategi,
  PILLAR_KINDS,
  getBaselinePrefill,
  petakanTipeKampanye,
  getStrategi,
  getStrategiPrefill,
  listStrategiForService,
  listStrategiQueue,
  openRevision,
  returnStrategi,
  saveAkses,
  saveAssumptions,
  saveBaseline,
  saveChannels,
  saveDiagnosa,
  saveKonteks,
  saveKpi,
  saveNarasi,
  savePillars,
  saveResources,
  saveRisks,
  saveKetergantungan,
  CHANNEL_PRIORITAS,
  DISPATCH_DIVISIONS,
  LAPORAN_METRICS,
  TRIGGER_REVISI_CODES,
  MSG_PRIORITAS_INVALID,
  MSG_KETERGANTUNGAN_INCOMPLETE,
  MSG_FASE_RENTANG,
  MSG_TRIGGER_AMBANG_REQUIRED,
  MSG_TRIGGER_AMBANG_TERLARANG,
  MSG_TRIGGER_AMBANG_INVALID,
  MSG_TRIGGER_REVISI_INVALID,
  MSG_TRIGGER_DUPLICATE,
  MSG_TRIGGER_LAINNYA_CATATAN,
  MSG_TRIGGER_NOT_DECLARED,
  MSG_DISPATCH_INVALID,
  MSG_DISPATCH_DUPLICATE,
  MSG_DISPATCH_URUTAN_DUPLICATE,
  MSG_METRIK_LAPORAN_INVALID,
  MSG_FIELD_ID_UNKNOWN,
  MSG_VISIBILITAS_HARD_INTERNAL,
  MSG_VISIBILITAS_INVALID,
  MSG_VISIBILITAS_TERKUNCI,
  setFieldVisibility,
  shareableFieldIds,
  createShareToken,
  revokeShareToken,
  getShareLinkStatus,
  resolveShareLink,
  MSG_SHARE_NO_ACTIVE_VERSION,
  strategiDiff,
  clientVisibleDiff,
  saveKalender,
  saveTriggerRevisi,
  saveHandoff,
  komposisiKontribusi,
  saveTargets,
  raiseSanggahan,
  setAssumptionStatus,
  LEADING_INDICATORS,
  LEADING_INDICATOR_MAX,
  TARGET_METRICS,
  submitStrategi,
  syncAiOptimizerSkuRevision,
  targetKey,
  trenBaseline,
  computeHargaRataRata,
  listKatalogPilar,
  updateHeader,
  BOTTLENECK_KINDS,
  KOMPETITOR_AKTIVITAS,
  KOMPETITOR_MAX,
  kompetitorToJson,
  kompetitorsOf,
  validateChannel,
  type ChannelInput,
  type StrategiKompetitor,
} from './strategi';

const am = (id = 'ZZ-AM') => ({
  employeeId: id,
  role: permission.makeRole({ division: 'Account', level: 'staff' }),
});
const otherAm = () => am('ZZ-AM2');
const spv = () => ({
  employeeId: 'ZZ-SPV',
  role: permission.makeRole({ division: 'Account', level: 'spv' }),
});
const creativeLead = () => ({
  employeeId: 'ZZ-CRV',
  role: permission.makeRole({ division: 'Creative', level: 'spv' }),
});
const director = () => ({
  employeeId: 'ZZ-DIR',
  role: permission.makeRole({ division: 'Account', level: 'staff', director: true }),
});
const od = () => ({
  employeeId: 'ZZ-OD',
  role: permission.makeRole({ division: 'Account', level: 'staff', od: true }),
});

describe('permission predicates (§7)', () => {
  it('lets only the owning AM and a Director author', () => {
    expect(canWriteStrategi(am(), 'ZZ-AM')).toBe(true);
    expect(canWriteStrategi(otherAm(), 'ZZ-AM')).toBe(false);
    expect(canWriteStrategi(spv(), 'ZZ-AM')).toBe(false);
    expect(canWriteStrategi(director(), 'ZZ-AM')).toBe(true);
    // An unassigned Service has no owner — nobody inherits it by default.
    expect(canWriteStrategi(am(), null)).toBe(false);
  });

  it('keeps approval with the Account lead, never the author', () => {
    expect(canApproveStrategi(spv())).toBe(true);
    expect(canApproveStrategi(am())).toBe(false);
    expect(canApproveStrategi(creativeLead())).toBe(false);
    // Rule 12 is "SPV / Head of Account"; a Director carries lead authority
    // everywhere in CDPS, same as `account.canApproveStrategy`.
    expect(canApproveStrategi(director())).toBe(true);
  });

  it('opens reading to the SPV and the read-all roles without opening writing', () => {
    expect(canReadStrategi(spv(), 'ZZ-AM')).toBe(true);
    expect(canReadStrategi(od(), 'ZZ-AM')).toBe(true);
    expect(canReadStrategi(otherAm(), 'ZZ-AM')).toBe(false);
    expect(canWriteStrategi(od(), 'ZZ-AM')).toBe(false);
  });
});

describe('targetKey', () => {
  it('is the shape D-9 mappings are stored in', () => {
    expect(targetKey('gmv', 'Shopee', 3)).toBe('gmv:Shopee:3');
  });
});

describe('computeHargaRataRata — B-3.3 harga rata-rata realisasi', () => {
  it('membagi GMV dengan unit terjual dan membulatkan ke 2 desimal', () => {
    expect(computeHargaRataRata('52000000.00', 610)).toBe('85245.90');
    expect(computeHargaRataRata('8000000', 80)).toBe('100000.00');
  });

  it('penyebut nol/absen ⇒ null, bukan error dan bukan 0 (house rule #7)', () => {
    expect(computeHargaRataRata('8000000', 0)).toBeNull();
    expect(computeHargaRataRata('8000000', null)).toBeNull();
    expect(computeHargaRataRata('8000000', undefined)).toBeNull();
    // Unit negatif tidak bermakna — diperlakukan sama seperti nol.
    expect(computeHargaRataRata('8000000', -5)).toBeNull();
  });

  it('GMV kosong/absen/bukan angka ⇒ null', () => {
    expect(computeHargaRataRata('', 80)).toBeNull();
    expect(computeHargaRataRata('   ', 80)).toBeNull();
    expect(computeHargaRataRata(null, 80)).toBeNull();
    expect(computeHargaRataRata('abc', 80)).toBeNull();
  });

  it('GMV nol adalah fakta yang sah (SKU nol omzet), bukan data hilang', () => {
    expect(computeHargaRataRata('0', 80)).toBe('0.00');
  });
});

describe('trenBaseline — B-1.5, derived and never stored', () => {
  const bulan = (monthIndex: number, gmv: string) => ({
    monthIndex,
    gmv,
    jumlahPesanan: 100,
    persenBatal: 0,
    adSpend: '0',
    roas: 0,
    acos: 0,
    aov: null,
  });

  it('calls the §6 Alpha Digital baseline flat', () => {
    // 172jt → 165jt → 180jt, the numbers M6A §6 itself describes as "flat".
    const t = trenBaseline([bulan(1, '172000000'), bulan(2, '165000000'), bulan(3, '180000000')]);
    expect(t.tren).toBe('stabil');
    expect(t.trenPersen).toBeCloseTo(4.65, 1);
  });

  it('reads the window oldest → newest, not in row order', () => {
    // Same months, shuffled. `month_index` decides direction, not arrival order.
    const t = trenBaseline([bulan(3, '200000000'), bulan(1, '100000000')]);
    expect(t.tren).toBe('naik');
    expect(t.trenPersen).toBeCloseTo(100, 5);
  });

  it('calls a real drop a drop', () => {
    expect(trenBaseline([bulan(1, '200000000'), bulan(2, '100000000')]).tren).toBe('turun');
  });

  it('answers `—` for the magnitude when the window opens at zero', () => {
    // House rule #7: division by zero is not an error. The direction is knowable,
    // the percentage is not.
    const t = trenBaseline([bulan(1, '0'), bulan(2, '5000000')]);
    expect(t.tren).toBe('naik');
    expect(t.trenPersen).toBeNull();
  });

  it('has no answer at all from a single month', () => {
    expect(trenBaseline([bulan(1, '100')])).toEqual({ tren: null, trenPersen: null });
  });
});

// ---------------------------------------------------------------------------
// Integration
// ---------------------------------------------------------------------------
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
  // `strategi_version` is append-only, and a cascading DELETE still fires the
  // row trigger — so a Strategi with history cannot be deleted at all, which is
  // correct for production and awkward here. TRUNCATE bypasses row triggers
  // (the `client_health_snapshots` precedent in health.test.ts); the table is
  // M6A-only, so nothing else depends on its contents.
  await sql`truncate strategi_version`;
  // A-11 share tokens + access log are append-only too (forbid_mutation), and the
  // access log cascades from `strategi`/token — so a plain DELETE below would fire
  // the row trigger. TRUNCATE both first, bypassing it, before the strategi delete.
  await sql`truncate strategi_share_access_log, strategi_share_token`;
  await sql`delete from strategi where created_by like 'ZZ-%'`;
  // Interviews (+ their answers/kualifikasi, and — via interview_riset_awal — the
  // riset_awal_analisa/sumber_berkas rows, all ON DELETE CASCADE) seeded by the
  // RAB-09/RAB-11 prefill tests. Remove before their client/service/contract go.
  await sql`delete from interview where created_by like 'ZZ-%'`;
  // client_platforms (seeded by the RAB-11 baseline test) do NOT cascade from
  // clients and are referenced by riset_awal_analisa — so they go AFTER the
  // interview delete (which removed those analisa rows) and BEFORE clients.
  await sql`delete from client_platforms where created_by like 'ZZ-%'`;
  // service_plan_gate (seeded by the Rule 1a tests, which call `decideGate`
  // directly) has an FK on `services` — go before it, same as plangate.test.ts.
  await sql`delete from service_plan_gate where created_by like 'ZZ-%'`;
  // Briefs, from the A-3 seam tests: they call the REAL `account.createBrief`,
  // and `fk_briefs_service` is NO ACTION — so a leftover Brief makes the
  // `services` delete below fail for every later test in the file, not just its
  // own. `brief_stage_sla` is minted by the M16 pipeline on Brief birth and has
  // its own FK, so it goes first.
  await sql`delete from brief_stage_sla where brief_id in
              (select id from briefs where created_by like 'ZZ-%')`;
  await sql`delete from briefs where created_by like 'ZZ-%'`;
  await sql`delete from services where created_by like 'ZZ-%'`;
  await sql`delete from contracts where created_by like 'ZZ-%'`;
  await deleteRisetAwalFixtures(sql);
  await sql`delete from clients where created_by like 'ZZ-%'`;
  // The ZZ-AM employee the RAB-09 prefill test seeds (interview FK) — after the
  // interviews that reference it are gone.
  await sql`delete from employees where employee_id like 'ZZ-%'`;
});

const RUN = Date.now().toString(36).slice(-6);
let seq = 0;

/** Seeds a released client + one plan-gated Service owned by ZZ-AM. */
async function seedService(tier = 'plan_wajib'): Promise<string> {
  seq += 1;
  const clientId = `ZZ-CLI-${RUN}-${seq}`;
  const serviceId = `ZZ-SVC-${RUN}-${seq}`;
  await sql`
    insert into clients
      (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv, total_sales,
       sales_pic_id, commission_payment_pic_id, assigned_am_id, released_to_account_at, created_by)
    values (${clientId}, 'Rani', 'Alpha Digital', 'Bandung', 'https://shopee.co.id/alpha',
            'Home Living', 0, 0, 0, 'ZZ-SALES', 'ZZ-SALES', 'ZZ-AM', now(), 'ZZ-AM')`;
  await seedRisetAwalSelesai(sql, clientId);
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

const HEADER = {
  durasiKontrakBulan: 6,
  tanggalMulaiKontrak: '2026-08-12',
  tanggalAkhirKontrak: '2027-02-11',
  tanggalMulaiSiklus: '2026-08-12',
};

/**
 * Section B for Shopee, straight out of the M6A §6 Alpha Digital excerpt.
 *
 * Using the PRD's own numbers is not decoration: they are what makes the
 * derived-field assertions checkable against something other than this file
 * (`tren` must come out `stabil`, because §6 calls this baseline "flat").
 */
const SHOPEE: ChannelInput = {
  channel: 'Shopee',
  statusChannel: 'Eksisting',
  // E-2 (A-09b) — `W` per channel, so it belongs to the shared fixture rather
  // than only to its own test. §6: Shopee is the engine, TikTok the support.
  prioritas: 'engine_utama',
  prioritasAlasan: 'Shopee menyumbang mayoritas GMV baseline dan punya histori iklan yang bisa dioptimasi lebih dulu.',
  namaToko: 'Alpha Digital',
  urlToko: 'https://shopee.co.id/alpha',
  umurTokoBulan: 30,
  badge: 'Star Seller',
  sumberData: 'Shopee export',
  tanggalAmbilData: '2026-08-02',
  lampiran: 'shopee-export.csv',
  periodeBaselineBulan: 3,
  periodeMulai: '2026-05-01',
  periodeAkhir: '2026-07-31',
  // B-2 — visitors 96.000, CR 2,1%, mix organik 41 / iklan 44 / affiliate 9 /
  // live 0 / video 0 / luar 6 = 100.
  pengunjungPerBulan: 96000,
  conversionRatePersen: 2.1,
  trafikOrganikPersen: 41,
  trafikIklanPersen: 44,
  trafikAffiliatePersen: 9,
  trafikLivePersen: 0,
  trafikVideoPersen: 0,
  trafikLuarPersen: 6,
  entryPointUtama: 'search',
  // B-3 — 214 listed, 178 active, 7 SKU carry 80% of GMV, 96 slow-moving,
  // 54% of listings adequate.
  skuListed: 214,
  skuAktif: 178,
  skuPareto80: 7,
  skuSlowMoving: 96,
  listingLayakPersen: 54,
  topSku: [
    { nama: 'RAK-A', gmv: '52000000.00', unitTerjual: 610, hargaJual: '85000.00', marginPersen: 38 },
  ],
  // B-4 — rating 4,8 / 3.104 reviews, chat 88% / 34 min, 4,2% late.
  ratingToko: 4.8,
  jumlahUlasan: 3104,
  chatResponseRatePersen: 88,
  chatResponseMenit: 34,
  pesananTerlambatPersen: 4.2,
  poinPenalti: 0,
  // B-5 — three of the running campaigns burn spend with no orders (§6 quick win).
  tipeKampanye: ['gmv_max', 'manual_keyword'],
  jumlahKampanyeAktif: 9,
  kampanyeBoncos: [{ nama: 'GMV Max - rak lipat', spend: '6000000.00' }],
  // B-6 — 22 active creators, Rp 15jt affiliate GMV, commission 6% → target 12%.
  affiliateAktif30Hari: 22,
  gmvAffiliate: '15000000.00',
  gmvAffiliatePersen: 8.7,
  komisiOpenPersen: 6,
  komisiTargetPersen: 12,
  programSampel: 'tidak_ada',
  // B-7 — zero live hours. `0`, not blank: that is the Rule 5 distinction, and
  // it is what makes `gmv_per_jam_live` render `—` instead of erroring.
  jumlahVideoPerBulan: 4,
  totalViews: 82000,
  gmvVideo: '3000000.00',
  jamLivePerBulan: 0,
  gmvLive: '0.00',
  hostLive: 'belum_ada',
  studioLive: 'tidak_ada',
  // B-8
  voucherAktif: [{ tipe: 'diskon toko', nilai: '10%', syarat: 'min. Rp 100.000' }],
  programPlatform: ['gratis_ongkir_xtra'],
  bebanPromoPersen: 7,
  // B-9 — three stores at Rp 69.000–75.000 with 3× the video volume.
  kompetitor: [
    {
      nama: 'Rak Murah ID',
      url: 'https://shopee.co.id/rakmurah',
      hargaSebanding: '69000.00',
      estimasiPenjualanBulan: '210000000.00',
    },
  ],
  kompetitorLebihBaik: ['harga', 'konten'],
  celahKompetitor: 'tidak ada yang menggarap bundling rak + organizer',
};

/** Section A, from the same §6 excerpt. */
const KONTEKS = {
  namaBrand: 'Alpha Digital',
  kategoriUtama: 'Home Living',
  subKategori: ['rak', 'organizer'],
  modelBisnis: 'brand_owner' as const,
  marginKotorPersen: 38,
  posisiHarga: 'mid' as const,
  usp: ['bahan tebal', 'garansi 1 tahun', 'desain modular'],
  kapasitasStok: 'ready_stock' as const,
  leadTimeRestockHari: 21,
  plafonUnitPerBulan: 8000,
  titikKirimKota: 'Bandung',
  // A-9 is recorded verbatim — the client's words are the thing being kept.
  ekspektasiKlien: 'pokoknya omzet naik 2x dan gak rugi di iklan.',
  riwayatAgensi: 'agensi sebelumnya hanya menjalankan iklan; listing tidak pernah dibereskan',
  pantanganKlien: ['harga hero SKU tidak boleh di bawah Rp 79.000'],
  decisionMaker: [
    { nama: 'Owner', jabatan: 'Pemilik', berhakApprove: true, jalurEskalasi: 'langsung ke owner' },
  ],
  slaKlienJam: 36,
  asetDariKlien: ['foto_produk', 'katalog', 'budget_iklan'],
};

/**
 * A-15/A-16, from the same excerpt: Shopee granted, TikTok Affiliate ditolak.
 *
 * Status `ditolak` (not `pending`) here per the 2026-08-24 owner decision: only
 * a rejected access may carry `memblokir` — `sudah`/`pending`/`tidak_butuh`
 * never stall the AM's next step (PRD §6 annotated to match).
 */
const AKSES = [
  { channel: 'Shopee' as const, akses: 'seller_center' as const, status: 'sudah' as const },
  { channel: 'Shopee' as const, akses: 'ads_manager' as const, status: 'sudah' as const },
  {
    channel: 'Shopee' as const,
    akses: 'affiliate_center' as const,
    status: 'ditolak' as const,
    memblokir: true,
    targetTanggalBeres: '2026-08-11',
    catatan: 'ditolak pemilik toko, diajukan ulang',
  },
  { channel: 'Umum' as const, akses: 'gudang_stok' as const, status: 'sudah' as const },
];

/**
 * A-07 Section C fixture — based on the §6 Alpha Digital / Shopee worked example.
 *
 * Shopee diagnosa: bottleneck = konversi, evidence = B-2.2 (conversion rate) and
 * B-3.6 (basket size), matching the PRD's "CvR 1.3% vs benchmark 2.8%" narrative.
 * Three quick wins, one structural risk, one client prerequisite satisfy the
 * minimum-count gates (C-5 min 3, C-6 min 1, C-7 min 1).
 */
const DIAGNOSA_PAYLOAD = {
  diagnosa: [
    {
      channel: 'Shopee',
      bottleneck: 'konversi' as const,
      alasan: 'CvR jauh di bawah benchmark platform (B-2.2) dan AOV turun sejak bundling hilang (B-3.6)',
      akarMasalah: 'CvR 1,3% vs benchmark platform 2,8%; nilai AOV turun karena bundling hilang',
      gapKompetitor: 'Kompetitor A CvR 2,6% dengan bundling 3-pcs di flash sale',
    },
  ],
  quickWins: [
    {
      aksi: 'Aktifkan bundling 3-pcs di Shopee Flash Sale minggu 1',
      channel: 'Shopee',
      picDivisi: 'Account',
      dampakDiharapkan: 'AOV +15%, CvR +0,3pp dalam 7 hari',
    },
    {
      aksi: 'Pasang voucher toko 10% untuk repeat buyer hari 1–7',
      channel: 'Shopee',
      picDivisi: 'Account',
      dampakDiharapkan: 'Repeat rate +5% dari segmen lapsed 30 hari',
    },
    {
      aksi: 'Update main banner dengan harga coret yang terlihat jelas',
      channel: 'Shopee',
      picDivisi: 'Creative',
      dampakDiharapkan: 'CTR organic +10% dalam 14 hari',
    },
  ],
  risikoStruktural: [
    {
      risiko: 'Kapasitas produksi terbatas: restock rata-rata 21 hari, demand spike tidak bisa dipenuhi instan',
    },
  ],
  prasyaratKlien: [
    {
      item: 'Klien harus memberikan akses Shopee Ads Manager sebelum eksekusi iklan M1',
      picKlien: 'Owner',
      deadline: '2026-08-15',
    },
  ],
};

/** Builds a Strategi that passes every submit rule, then returns its id. */
async function seedSubmittable(): Promise<{ serviceId: string; strategiId: string }> {
  const serviceId = await seedService();
  const s = await createStrategi(sql, am(), serviceId, HEADER);
  await saveKonteks(sql, am(), s.id, KONTEKS);
  const withChannel = await saveChannels(sql, am(), s.id, [SHOPEE]);
  const channelId = withChannel.channels[0].id;
  await saveAkses(sql, am(), s.id, AKSES);
  await saveDiagnosa(sql, am(), s.id, DIAGNOSA_PAYLOAD);

  // §6: GMV M-3 172jt → M-2 165jt → M-1 180jt, which the PRD calls "flat".
  // `month_index` runs oldest → newest, so M-3 is index 1.
  await saveBaseline(
    sql,
    am(),
    s.id,
    channelId,
    ['172000000.00', '165000000.00', '180000000.00'].map((gmv, i) => ({
      monthIndex: i + 1,
      gmv,
      jumlahPesanan: 2050,
      persenBatal: 4.2,
      adSpend: '41000000.00',
      roas: 4.1,
      acos: 24,
    })),
  );

  // D-2 (the GMV row) plus ONE D-4 supporting metric, which is what X-15 gates:
  // minimum one per channel, not the full matrix. It belongs to THIS fixture for
  // the same reason D-5/D-6 and E-1/E-13/H-3 do — without it nothing in this
  // file can reach `Diajukan` any more.
  await saveTargets(sql, am(), s.id, [
    {
      channel: 'Shopee',
      monthIndex: 1,
      metric: 'gmv',
      nilaiFloor: '400000000.00',
      nilaiStretch: '460000000.00',
    },
    { channel: 'Shopee', monthIndex: 1, metric: 'cr', nilaiFloor: null, nilaiStretch: '2.80' },
  ]);

  await saveAssumptions(
    sql,
    am(),
    s.id,
    ['A1', 'A2', 'A3'].map((kode, i) => ({
      kode,
      asumsi: `budget cair tanggal 1 (${kode})`,
      pemilik: 'Klien',
      caraVerifikasi: 'mutasi rekening',
      targetTerkait: i === 0 ? [targetKey('gmv', 'Shopee', 1)] : [],
    })),
  );

  // Section D header (A-08). D-5 and D-6 are `W`, so a Strategi without them is
  // no longer submittable — that is what makes them part of THIS fixture rather
  // than only of their own tests.
  await saveKpi(sql, am(), s.id, {
    definisiBerhasil30: 'listing 7 SKU Pareto selesai ditulis ulang',
    definisiBerhasil60: 'CR Shopee naik dari 2,1% ke 2,8%',
    definisiBerhasil90: 'GMV gabungan menyentuh Rp 460jt',
    leadingIndicator: ['cr', 'jumlah_video'],
  });

  // Section E/H narasi (A-09a). E-1/E-13/H-3 are `W`, so a Strategi without them
  // is no longer submittable — that is why they belong to THIS fixture.
  await saveNarasi(sql, am(), s.id, {
    growthThesis:
      'Toko ini tumbuh dengan mengonversi trafik yang sudah ada lebih dulu, karena ad spend sudah wajar sementara CR dan kualitas listing tertinggal.',
    urutanEksekusiAlasan: 'Listing dibereskan sebelum budget dinaikkan — kalau tidak, kita mengulangi kesalahan agensi sebelumnya.',
    skenarioMundur: 'Kalau CR tidak naik di fase 1, budget digeser ke TikTok dan Shopee turun ke maintenance.',
  });

  await savePillars(sql, am(), s.id, [
    { jenis: 'tidak_dikerjakan', aksi: 'tanpa reshoot foto di M1' },
    { jenis: 'harga', sku: 'RAK-A', floorPrice: '79000.00', hargaPromo: '85000.00' },
  ]);

  await saveRisks(
    sql,
    am(),
    s.id,
    ['restock 21 hari', 'approval klien 36 jam', 'kategori jenuh'].map((risiko) => ({
      risiko,
      dampak: 'sedang' as const,
      kemungkinan: 'tinggi' as const,
      mitigasi: 'buffer stok',
      pic: 'ZZ-AM',
    })),
  );

  // Section E-12 / G / H-2 / I (A-09b). Every one of these is `W`, so they are
  // part of the shared fixture for the same reason D-5/D-6 and E-1/E-13/H-3 are:
  // without them nothing in this file can reach `Diajukan` any more.
  await saveKetergantungan(sql, am(), s.id, [
    {
      item: 'Budget iklan Rp 41jt cair',
      kapan: 'tiap tanggal 1',
      konsekuensi: 'Fase scale mundur satu minggu dan target GMV bulan berjalan ditinjau',
    },
  ]);

  await saveKalender(sql, am(), s.id, {
    fase: [
      {
        nama: 'Fase 1 — Perbaikan listing',
        tanggalMulai: '2026-08-12',
        tanggalAkhir: '2026-09-11',
        tujuan: 'Menaikkan CR tanpa menambah budget',
        kriteriaLulus: 'CR Shopee >= 2,4% dan 7 SKU Pareto selesai ditulis ulang',
      },
      {
        nama: 'Fase 2 — Scale iklan',
        tanggalMulai: '2026-09-12',
        tanggalAkhir: '2026-10-11',
        tujuan: 'Menambah volume di listing yang sudah mengonversi',
        kriteriaLulus: 'ROAS >= 4,0 pada budget naik 25%',
      },
    ],
    tanggalBesar: [
      { tanggal: '2026-09-09', nama: '9.9', peran: 'Puncak penjualan — stok dan voucher disiapkan H-14' },
    ],
    reviewKlienFrekuensi: 'bulanan',
    reviewKlienFormat: 'Deck performa + rekomendasi bulan berikutnya',
    reviewKlienPic: 'ZZ-AM',
    reviewInternalFrekuensi: 'mingguan',
  });

  await saveTriggerRevisi(sql, am(), s.id, [
    { kode: 'pencapaian_di_bawah_target', ambang: 80 },
    { kode: 'stok_kosong', ambang: 14 },
  ]);

  await saveHandoff(sql, am(), s.id, {
    dispatch: [
      { divisi: 'Creative', urutan: 1, catatan: 'Foto lama saja di M1 — tidak ada reshoot' },
      { divisi: 'Ads', urutan: 2 },
    ],
    metrikLaporanKlien: ['gmv', 'cr', 'roas_min'],
  });

  return { serviceId, strategiId: s.id };
}

describeDb('createStrategi — Rule 1', () => {
  it('mints a house-shaped STRG- id in Draft and opens the version ledger', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    expect(ident.parse(s.id)?.prefix).toBe('STRG');
    expect(s.status).toBe(STRATEGI_DRAFT);
    expect(s.versiNo).toBe(1);
    expect(s.strategiIndukId).toBeNull();

    const detail = await getStrategi(sql, am(), s.id);
    expect(detail.riwayat.map((e) => e.peristiwa)).toEqual(['dibuat']);
  });

  it('refuses a Service that is not plan-gated', async () => {
    const serviceId = await seedService('tanpa_plan');
    await expect(createStrategi(sql, am(), serviceId, HEADER)).rejects.toThrow(MSG_NOT_PLAN_GATED);
  });

  // Rule 1a (QA revisi 2026-08-27, pemilik): the `ditentukan_am` middle tier
  // with no G-B answer yet (M6C's `perluPenentuan`) is UNANSWERED, not
  // conclusively no-Plan — creating a Strategi directly is itself the "Butuh
  // Plan" answer, recorded as an M6-OA-1 override so `effectiveGate` reads
  // `requiresPlan: true` from here on.
  it('an undecided ditentukan_am Service is not rejected — creating one IS the decision (Rule 1a)', async () => {
    const serviceId = await seedService('ditentukan_am');
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    expect(s.status).toBe(STRATEGI_DRAFT);

    const svcRow = await sql<{ requires_strategy_plan_override: boolean | null }[]>`
      select requires_strategy_plan_override from services where id = ${serviceId}`;
    expect(svcRow[0].requires_strategy_plan_override).toBe(true);

    const audit = await sql<{ n: number }[]>`
      select count(*)::int as n from audit_log
       where entity_type = 'service' and entity_id = ${serviceId}
         and action = 'strategy_requirement_override'`;
    expect(audit[0].n).toBe(1);

    // A second Strategi still refuses for the ordinary reason (Rule 2) — the
    // override recorded above does not loosen anything else.
    await expect(createStrategi(sql, am(), serviceId, HEADER)).rejects.toThrow(MSG_STRATEGI_EXISTS);
  });

  it('still refuses a ditentukan_am Service that already answered Tanpa Plan', async () => {
    const serviceId = await seedService('ditentukan_am');
    await decideGate(sql, am(), serviceId, {
      divisiTerlibat: ['Account'],
      deliverable: 'Kelola listing bulanan',
      berulang: false,
      kuotaPerPeriode: null,
      durasiBulan: null,
      nilaiPerBulan: null,
      targetJenis: null,
      sequenceDependency: false,
      laporanPeriodik: false,
      keputusanAm: DECISION_TANPA_PLAN,
      tanggalTinjauUlang: '2026-09-15',
      ringkasanPenugasan: {
        deliverable: 'Kelola listing bulanan',
        deadline: '2026-09-05',
        divisiPic: 'Account',
        hasilDiharapkan: 'Listing rapi, tidak ada komplain klien',
      },
    });
    // The middle tier already has an answer — perluPenentuan is false, so
    // Rule 1a does not apply and this stays conclusively no-Plan.
    await expect(createStrategi(sql, am(), serviceId, HEADER)).rejects.toThrow(MSG_NOT_PLAN_GATED);
  });

  it('refuses an AM who does not own the client', async () => {
    const serviceId = await seedService();
    await expect(createStrategi(sql, otherAm(), serviceId, HEADER)).rejects.toThrow(ForbiddenError);
  });

  it('refuses a second in-flight Strategi for the same Service', async () => {
    const serviceId = await seedService();
    await createStrategi(sql, am(), serviceId, HEADER);
    await expect(createStrategi(sql, am(), serviceId, HEADER)).rejects.toThrow(MSG_STRATEGI_EXISTS);
  });

  it('refuses a contract window that ends before it starts', async () => {
    const serviceId = await seedService();
    await expect(
      createStrategi(sql, am(), serviceId, { ...HEADER, tanggalAkhirKontrak: '2026-08-01' }),
    ).rejects.toThrow(ValidationError);
  });
});

describeDb('Section B — Rules 4, 5 and 5a', () => {
  it('accepts a Belum Aktif channel with a launch date and no baseline (Rule 4)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveChannels(sql, am(), s.id, [
      {
        channel: 'Tokopedia',
        statusChannel: 'Belum Aktif',
        namaToko: 'Alpha Digital',
        urlToko: 'https://tokopedia.com/alpha',
        targetTanggalLive: '2026-10-01',
        prasyaratPembukaan: ['dokumen NIB', 'katalog'],
      },
    ]);
    expect(saved.channels[0].periodeBaselineBulan).toBeNull();
    expect(saved.channels[0].prasyaratPembukaan).toEqual(['dokumen NIB', 'katalog']);
  });

  // Partial save (owner QA 2026-08-22): a Draft channel SAVES half-filled; the
  // Rule 4/5/5a requiredness that used to throw here is now counted at submit.
  it('saves a Belum Aktif channel with no launch date, reports B-0.5 at submit (Rule 4)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveChannels(sql, am(), s.id, [
      {
        channel: 'Tokopedia',
        statusChannel: 'Belum Aktif',
        namaToko: 'Alpha',
        urlToko: 'https://tokopedia.com/alpha',
      },
    ]);
    expect(saved.channels[0].targetTanggalLive).toBeNull();
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('B-0.5/Tokopedia');
  });

  it('saves an Eksisting channel with no source data, reports B-0.6 at submit (Rule 5)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // `sumberData` is NOT autofilled, so a blank one still leaves the baseline
    // window incomplete and B-0.6 fires. (`lampiran` blank no longer does this on
    // its own — it autofills from the client Link Toko; see the next test.)
    const saved = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, sumberData: null }]);
    expect(saved.channels[0].sumberData).toBeNull();
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('B-0.6/Shopee');
  });

  it('B-0.6 lampiran autofills from the client Link Toko when left blank (owner QA 2026-08-24)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // The seed client's `link_toko` is https://shopee.co.id/alpha; a blank lampiran
    // falls back to it (per-channel `client_platforms.store_link` would win first).
    const saved = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, lampiran: null }]);
    expect(saved.channels[0].lampiran).toBe('https://shopee.co.id/alpha');
    // A lampiran the AM typed is never overwritten by the default.
    const typed = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, lampiran: 'ss-export.png' }]);
    expect(typed.channels[0].lampiran).toBe('ss-export.png');
  });

  it('saves a bare channel (only type + status) and reports B-0.3 identity at submit', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveChannels(sql, am(), s.id, [
      { channel: 'Shopee', statusChannel: 'Eksisting', namaToko: '', urlToko: '' },
    ]);
    expect(saved.channels).toHaveLength(1);
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('B-0.3/Shopee');
  });

  it('saves a window under three months without a reason, reports B-0.8 at submit (Rule 5a)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, periodeBaselineBulan: 1 }]);
    expect(saved.channels[0].periodeBaselineBulan).toBe(1);
    let codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('B-0.8/Shopee');
    // With the reason supplied, B-0.8 clears (B-1 still wants the month rows).
    await saveChannels(sql, am(), s.id, [
      { ...SHOPEE, periodeBaselineBulan: 1, alasanPeriodePendek: 'toko baru' },
    ]);
    codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).not.toContain('B-0.8/Shopee');
  });

  it('B-3.6 Listing layak % is derived from SKU aktif ÷ SKU terdaftar, not the wire (owner QA 2026-08-24)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // SHOPEE: skuAktif 178, skuListed 214 → round(178/214×100)=83. Whatever the
    // wire carries in listingLayakPersen (54 in the fixture) is ignored.
    const saved = await saveChannels(sql, am(), s.id, [SHOPEE]);
    expect(saved.channels[0].listingLayakPersen).toBe(83);
    // It is not a submit gate of its own — a channel with SKU counts but no other
    // listing signal is not flagged B-3.6; B-3 only asks for the SKU counts.
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes.some((k) => k.startsWith('B-3.6'))).toBe(false);
  });

  it('B-3.6 renders null (not an error) when SKU terdaftar is absent or zero (house rule #7)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const noListed = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, skuListed: null }]);
    expect(noListed.channels[0].listingLayakPersen).toBeNull();
    const zeroListed = await saveChannels(sql, am(), s.id, [
      { ...SHOPEE, skuListed: 0, skuAktif: 0, skuPareto80: 0 },
    ]);
    expect(zeroListed.channels[0].listingLayakPersen).toBeNull();
  });

  // Ketokan pemilik 2026-09-20 (DECISIONS B33-HARGA-JUAL opsi (a)): harga jual
  // B-3.3 = harga RATA-RATA REALISASI, GMV ÷ unit terjual. Karena ia terhitung,
  // ia tidak boleh lagi diketik — house rule #4, pola yang SAMA dengan B-3.6 di
  // atas. Tes ini mengunci "bukan dari wire", bukan sekadar "angkanya benar".
  it('B-3.3 harga jual TURUNAN dari GMV ÷ unit terjual, bukan dari wire', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // Fixture: gmv 52.000.000, unit 610 ⇒ 85.245,90. Wire membawa 85.000,00 —
    // sengaja DEKAT tapi BEDA, supaya tes gagal kalau nilai wire yang lolos.
    const saved = await saveChannels(sql, am(), s.id, [SHOPEE]);
    expect(saved.channels[0].topSku[0].hargaJual).toBe('85245.90');
    expect(saved.channels[0].topSku[0].hargaJual).not.toBe('85000.00');
    // Dua masukannya tersimpan apa adanya — hanya turunannya yang dihitung ulang.
    expect(saved.channels[0].topSku[0].gmv).toBe('52000000.00');
    expect(saved.channels[0].topSku[0].unitTerjual).toBe(610);
  });

  it('B-3.3 harga jual: unit terjual nol tidak meledak dan tidak mengarang harga (house rule #7)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const nol = { ...SHOPEE.topSku![0], unitTerjual: 0, hargaJual: '999999.00' };
    const saved = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, topSku: [nol] }]);
    // Kolomnya non-null, jadi tersimpan '0'; yang membacanya menampilkan `—`.
    // Yang penting: angka wire 999.999 TIDAK lolos jadi "harga" yang dikira fakta.
    expect(saved.channels[0].topSku[0].hargaJual).toBe('0');
  });

  it('a mistyped Section B figure fails with a message that NAMES the field (owner QA 2026-08-24)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // A competitor price typed with a comma thousand separator reaches Number()
    // as NaN. The old generic `[data tidak lengkap]` aborted the whole Section B
    // save with no clue which cell; now the message names it so the AM fixes that
    // one instead of losing the rest of the form.
    await expect(
      saveChannels(sql, am(), s.id, [
        {
          ...SHOPEE,
          kompetitor: [
            { nama: 'Toko B', url: 'x', hargaSebanding: '75,000', estimasiPenjualanBulan: '1000' },
          ],
        },
      ]),
    ).rejects.toThrow(/Harga produk sebanding kompetitor "Toko B"/);
    // A rating on the wrong scale names the field and its 0–5 range.
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, ratingToko: 48 }]),
    ).rejects.toThrow(/Rating toko \(B-4\.1\) harus bernilai antara 0 dan 5/);
  });

  it('the DB now accepts a half-filled Draft channel row (partial save)', async () => {
    // The at-rest completeness CHECKs were dropped in b0_partial_save; a short
    // window with no reason is a Draft-legal row, gated only at submit.
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await sql`insert into strategi_channel
            (strategi_id, channel, status_channel, nama_toko, url_toko, sumber_data,
             tanggal_ambil_data, lampiran, periode_baseline_bulan, periode_mulai,
             periode_akhir, created_by)
          values (${s.id}, 'Shopee', 'Eksisting', 'A', 'u', 'export', '2026-08-02', 'f.csv',
                  1, '2026-07-01', '2026-07-31', 'ZZ-AM')`;
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('B-0.8/Shopee');
  });

  it('stores 0 and rejects blank in the baseline (Rule 5)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const withChannel = await saveChannels(sql, am(), s.id, [SHOPEE]);
    const channelId = withChannel.channels[0].id;

    const zeroed = await saveBaseline(sql, am(), s.id, channelId, [
      {
        monthIndex: 1,
        gmv: '0',
        jumlahPesanan: 0,
        persenBatal: 0,
        adSpend: '0',
        roas: 0,
        acos: 0,
      },
    ]);
    expect(zeroed.channels[0].baseline[0].gmv).toBe('0.00');
    // B-1.3 AOV is auto and divides by zero here — null, rendered `—`, never an
    // error (house rule #7).
    expect(zeroed.channels[0].baseline[0].aov).toBeNull();

    await expect(
      saveBaseline(sql, am(), s.id, channelId, [
        {
          monthIndex: 2,
          gmv: null,
          jumlahPesanan: 10,
          persenBatal: 0,
          adSpend: '0',
          roas: 0,
          acos: 0,
        },
      ]),
    ).rejects.toThrow(ValidationError);
  });

  it('computes AOV from GMV and orders without anyone typing it', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const withChannel = await saveChannels(sql, am(), s.id, [SHOPEE]);
    const saved = await saveBaseline(sql, am(), s.id, withChannel.channels[0].id, [
      {
        monthIndex: 1,
        gmv: '180000000.00',
        jumlahPesanan: 2000,
        persenBatal: 4,
        adSpend: '41000000.00',
        roas: 4.1,
        acos: 24,
      },
    ]);
    expect(saved.channels[0].baseline[0].aov).toBe('90000.00');
  });

  it('refuses a baseline row for a channel of another Strategi', async () => {
    const a = await seedSubmittable();
    const otherService = await seedService();
    const other = await createStrategi(sql, am(), otherService, HEADER);
    const foreign = (await getStrategi(sql, am(), a.strategiId)).channels[0].id;
    await expect(
      saveBaseline(sql, am(), other.id, foreign, [
        {
          monthIndex: 1,
          gmv: '0',
          jumlahPesanan: 0,
          persenBatal: 0,
          adSpend: '0',
          roas: 0,
          acos: 0,
        },
      ]),
    ).rejects.toThrow();
  });
});

describeDb('Section D — Rules 7 and 8', () => {
  it('refuses a stretch below the contract floor (Rule 7)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      saveTargets(sql, am(), s.id, [
        {
          channel: 'Shopee',
          monthIndex: 1,
          metric: 'gmv',
          nilaiFloor: '400000000.00',
          nilaiStretch: '350000000.00',
        },
      ]),
    ).rejects.toThrow(ValidationError);
  });

  it('lets the DB refuse it too — the CHECK is the wall (Rule 7)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      sql`insert into strategi_target
            (strategi_id, channel, month_index, metric, nilai_floor, nilai_stretch,
             sumber_floor, created_by)
          values (${s.id}, 'Shopee', 1, 'gmv', 400000000, 350000000, 'input_am', 'ZZ-AM')`,
    ).rejects.toThrow();
  });

  it('records the floor provenance so a self-set floor is distinguishable (O57)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveTargets(sql, am(), s.id, [
      {
        channel: 'Shopee',
        monthIndex: 1,
        metric: 'gmv',
        nilaiFloor: '400000000.00',
        nilaiStretch: '460000000.00',
      },
    ]);
    expect(saved.targets[0].sumberFloor).toBe('input_am');
  });

  it('locks the floor from the Contract when target_gmv_bulanan is set (O76)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await sql`update contracts set target_gmv_bulanan = 400000000.00 where id = ${s.contractId}`;
    const saved = await saveTargets(sql, am(), s.id, [
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: '250000000.00', nilaiStretch: '300000000.00' },
      { channel: 'TikTok Shop', monthIndex: 1, metric: 'gmv', nilaiFloor: '150000000.00', nilaiStretch: '180000000.00' },
    ]);
    const gmvRows = saved.targets.filter((t) => t.metric === 'gmv');
    expect(gmvRows).toHaveLength(2);
    for (const row of gmvRows) {
      expect(row.sumberFloor).toBe(FLOOR_DARI_KONTRAK);
    }
  });

  it('refuses a per-channel split that does not sum to the Contract floor (O76)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await sql`update contracts set target_gmv_bulanan = 400000000.00 where id = ${s.contractId}`;
    await expect(
      saveTargets(sql, am(), s.id, [
        { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: '250000000.00', nilaiStretch: '300000000.00' },
        // 250jt + 100jt = 350jt ≠ the Contract's locked 400jt.
        { channel: 'TikTok Shop', monthIndex: 1, metric: 'gmv', nilaiFloor: '100000000.00', nilaiStretch: '180000000.00' },
      ]),
    ).rejects.toThrow(MSG_FLOOR_KONTRAK_TIDAK_SESUAI);
  });

  it('leaves the AM input_am path untouched when the Contract has no GMV floor (O76)', async () => {
    // No `update contracts` here — HEADER's contract is born with
    // target_gmv_bulanan NULL, same as every Strategi before O76.
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveTargets(sql, am(), s.id, [
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: '999999999.00', nilaiStretch: '999999999.00' },
    ]);
    expect(saved.targets[0].sumberFloor).toBe(FLOOR_INPUT_AM);
  });

  it('never promotes a dari_kontrak row through approveStrategi (O76)', async () => {
    const { strategiId } = await seedSubmittable();
    const s = await getStrategi(sql, am(), strategiId);
    await sql`update contracts set target_gmv_bulanan = 400000000.00 where id = ${s.contractId}`;
    await saveTargets(sql, am(), strategiId, [
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: '400000000.00', nilaiStretch: '460000000.00' },
      // D-4's own supporting-metric row, unaffected by the sum check.
      { channel: 'Shopee', monthIndex: 1, metric: 'pengunjung', nilaiStretch: '90000' },
    ]);
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const approved = await getStrategi(sql, am(), strategiId);
    const gmvRow = approved.targets.find((t) => t.metric === 'gmv');
    // Still dari_kontrak, not flipped to disetujui_head — Sales already locked
    // it, so there was nothing for Head approval to promote.
    expect(gmvRow?.sumberFloor).toBe(FLOOR_DARI_KONTRAK);
  });

  it('refuses an assumption pointing at a target that does not exist (D-9)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      saveAssumptions(sql, am(), s.id, [
        {
          kode: 'A1',
          asumsi: 'x',
          pemilik: 'Klien',
          caraVerifikasi: 'y',
          targetTerkait: [targetKey('gmv', 'Shopee', 9)],
        },
      ]),
    ).rejects.toThrow(MSG_ASSUMPTION_TARGET_UNKNOWN);
  });
});

/**
 * D-4 gate — owner decision X-15 (2026-08-09).
 *
 * §4 marks D-4 `W`, and until this decision nothing checked it: a Strategi could
 * be submitted AND approved with no supporting-metric target at all, which left
 * "GMV missed by 30%" with nothing to be tested against.
 *
 * The gate is deliberately MINIMAL ONE PER CHANNEL, not the full matrix. These
 * tests pin both halves of that: it fires when a channel has none, and it stays
 * silent on a single row — because a gate that quietly grew into "every metric,
 * every month" would be the vanity-metric shape §9 guards against, and nothing
 * else would notice.
 */
describeDb('Section D-4 gate (X-15)', () => {
  it('reports a channel with no supporting metric, and names the channel', async () => {
    const { strategiId } = await seedSubmittable();
    // Rewrite the matrix with the GMV row only — the same call the form makes
    // when the AM has filled D-2 and skipped D-4 entirely.
    await saveTargets(sql, am(), strategiId, [
      {
        channel: 'Shopee',
        monthIndex: 1,
        metric: 'gmv',
        nilaiFloor: '400000000.00',
        nilaiStretch: '460000000.00',
      },
    ]);
    const kurang = await checkCompleteness(sql, strategiId);
    expect(kurang).toContainEqual({
      kode: 'D-4/Shopee',
      pesan: MSG_TARGET_PENDUKUNG_MISSING,
    });
    await expect(submitStrategi(sql, am(), strategiId)).rejects.toThrow(ValidationError);
  });

  it('is satisfied by ONE row — not by one per month, and not by one per metric', async () => {
    // The whole point of the owner's decision. If this ever needs a second row to
    // pass, the gate has grown past what was approved.
    const { strategiId } = await seedSubmittable();
    expect(await checkCompleteness(sql, strategiId)).toEqual([]);
    const pendukung = (await getStrategi(sql, am(), strategiId)).targets.filter(
      (t) => t.metric !== 'gmv',
    );
    expect(pendukung).toHaveLength(1);
  });

  it('does not accept a GMV row as its own supporting metric', async () => {
    // D-2 and D-4 are different questions over the same table. Counting the GMV
    // row would make the gate unfailable and therefore pointless.
    const { strategiId } = await seedSubmittable();
    await saveTargets(sql, am(), strategiId, [
      {
        channel: 'Shopee',
        monthIndex: 1,
        metric: 'gmv',
        nilaiFloor: '400000000.00',
        nilaiStretch: '460000000.00',
      },
      {
        channel: 'Shopee',
        monthIndex: 2,
        metric: 'gmv',
        nilaiFloor: '400000000.00',
        nilaiStretch: '470000000.00',
      },
    ]);
    expect(await checkCompleteness(sql, strategiId)).toContainEqual({
      kode: 'D-4/Shopee',
      pesan: MSG_TARGET_PENDUKUNG_MISSING,
    });
  });
});

describeDb('Section E — Rules 11 and 18', () => {
  it('refuses a vendor on a non-live pillar (Rule 18)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      savePillars(sql, am(), s.id, [{ jenis: 'konten', vendorId: 'VND-202608-0001' }]),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses a floor price with no SKU to attach it to (E-4)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      savePillars(sql, am(), s.id, [{ jenis: 'harga', floorPrice: '79000.00' }]),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses a promo price below the strategy’s own floor (Rule 11)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      savePillars(sql, am(), s.id, [
        { jenis: 'harga', sku: 'RAK-A', floorPrice: '79000.00', hargaPromo: '69000.00' },
      ]),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses a vendor on a non-live_vendor resource row (Rule 18, Section F)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      saveResources(sql, am(), s.id, [{ jenis: 'divisi', divisi: 'Creative', vendorId: 'VND-1' }]),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses an ad budget with no funding source (F-1)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      saveResources(sql, am(), s.id, [{ jenis: 'budget_iklan', nilai: '45000000.00' }]),
    ).rejects.toThrow(ValidationError);
  });

  it('derives jumlah_satuan_kategori from satuan on every resource row (Rule 27/28, G4-02) — null stays null', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const detail = await saveResources(sql, am(), s.id, [
      { jenis: 'budget_iklan', nilai: '45000000.00', sumberDana: 'klien', jumlah: 45000000, satuan: 'Rp' },
      { jenis: 'konten', jumlah: 10, satuan: 'video' },
      { jenis: 'divisi', divisi: 'Live Stream', jumlah: 36, satuan: 'jam live' },
      { jenis: 'tools' },
    ]);

    const budget = detail.resources.find((r) => r.jenis === 'budget_iklan');
    expect(budget?.jumlahSatuanKategori).toBe('rupiah');
    const konten = detail.resources.find((r) => r.jenis === 'konten');
    // The historical bug this ticket closes: a count of videos must never format as Rupiah.
    expect(konten?.jumlahSatuanKategori).toBe('hitungan');
    const divisi = detail.resources.find((r) => r.jenis === 'divisi');
    expect(divisi?.jumlahSatuanKategori).toBe('jam');
    const tools = detail.resources.find((r) => r.jenis === 'tools');
    expect(tools?.satuan).toBeNull();
    expect(tools?.jumlahSatuanKategori).toBeNull();

    // Persisted, not just returned in-memory.
    const reloaded = await getStrategi(sql, am(), s.id);
    expect(reloaded.resources.find((r) => r.jenis === 'budget_iklan')?.jumlahSatuanKategori).toBe('rupiah');
  });
});

describeDb('Section A — A-05 (Konteks Klien & Bisnis)', () => {
  it('stores all sixteen answers and reads them back', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveKonteks(sql, am(), s.id, KONTEKS);

    expect(saved.namaBrand).toBe('Alpha Digital');
    expect(saved.modelBisnis).toBe('brand_owner');
    expect(saved.marginKotorPersen).toBe(38);
    expect(saved.posisiHarga).toBe('mid');
    expect(saved.usp).toHaveLength(3);
    expect(saved.kapasitasStok).toBe('ready_stock');
    expect(saved.leadTimeRestockHari).toBe(21);
    expect(saved.plafonUnitPerBulan).toBe(8000);
    expect(saved.titikKirimKota).toBe('Bandung');
    // A-9 verbatim: not trimmed into a summary anywhere along the way.
    expect(saved.ekspektasiKlien).toBe('pokoknya omzet naik 2x dan gak rugi di iklan.');
    expect(saved.pantanganKlien).toEqual(['harga hero SKU tidak boleh di bawah Rp 79.000']);
    expect(saved.decisionMaker).toEqual([
      { nama: 'Owner', jabatan: 'Pemilik', berhakApprove: true, jalurEskalasi: 'langsung ke owner' },
    ]);
    expect(saved.slaKlienJam).toBe(36);
    expect(saved.asetDariKlien).toEqual(['foto_produk', 'katalog', 'budget_iklan']);
  });

  it('accepts a partial save — the form autosaves before it is finished (§7)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveKonteks(sql, am(), s.id, { namaBrand: 'Alpha Digital' });
    expect(saved.namaBrand).toBe('Alpha Digital');
    // Everything else stays empty rather than being rejected or defaulted.
    expect(saved.modelBisnis).toBeNull();
    expect(saved.usp).toEqual([]);
  });

  it('refuses an enum outside its list and a percentage above 100', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      saveKonteks(sql, am(), s.id, { modelBisnis: 'agensi' as never }),
    ).rejects.toThrow(ValidationError);
    await expect(saveKonteks(sql, am(), s.id, { marginKotorPersen: 140 })).rejects.toThrow(
      ValidationError,
    );
    await expect(saveKonteks(sql, am(), s.id, { leadTimeRestockHari: -1 })).rejects.toThrow(
      ValidationError,
    );
  });

  it('refuses an asset outside the closed A-14 taxonomy', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      saveKonteks(sql, am(), s.id, { asetDariKlien: ['foto_produk', 'gudang'] }),
    ).rejects.toThrow(ValidationError);
  });

  it('drops a blank decision-maker row but refuses a half-typed one', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // The form always shows one empty row for the next entry; autosave must not
    // choke on it.
    const saved = await saveKonteks(sql, am(), s.id, {
      decisionMaker: [
        { nama: 'Owner', jabatan: 'Pemilik', berhakApprove: true, jalurEskalasi: '' },
        { nama: '', jabatan: '', berhakApprove: false, jalurEskalasi: '' },
      ],
    });
    expect(saved.decisionMaker).toHaveLength(1);
    await expect(
      saveKonteks(sql, am(), s.id, {
        decisionMaker: [{ nama: 'Owner', jabatan: '', berhakApprove: false, jalurEskalasi: '' }],
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('is writable only by the owning AM, and only while a draft', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(saveKonteks(sql, otherAm(), strategiId, KONTEKS)).rejects.toThrow(ForbiddenError);
    await submitStrategi(sql, am(), strategiId);
    await expect(saveKonteks(sql, am(), strategiId, KONTEKS)).rejects.toThrow(ConflictError);
  });

  it('survives a revision — Section A lives on the row that gets copied', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'hero SKU habis',
      asumsiGugur: ['A1'],
    });
    const detail = await getStrategi(sql, am(), v2.id);
    expect(detail.namaBrand).toBe('Alpha Digital');
    expect(detail.decisionMaker).toHaveLength(1);
    // A-15 travels too: access already granted is not re-requested, and an
    // unresolved blocker must not vanish because a new version was opened.
    expect(detail.akses.filter((a) => a.memblokir)).toHaveLength(1);
  });
});

/**
 * O57 item (b) — Rule 7 read as "floor read-only AFTER Head approval".
 *
 * The pre-O57 column was a quality signal (`kontrak` vs `input_am`) invented
 * because no Contract existed to pull a floor from. The owner decision keeps the
 * floor an AM input and puts a Head approval behind it, so what has to hold is:
 * the AM cannot declare their own number approved, and once a Head has, nothing
 * short of a new version moves it.
 */
describeDb('Rule 7 — the floor approval path (O57 item (b))', () => {
  const floors = (strategiId: string) =>
    sql<{ sumber_floor: string | null; nilai_floor: string | null; floor_disetujui_oleh: string | null }[]>`
      select sumber_floor, nilai_floor, floor_disetujui_oleh
        from strategi_target where strategi_id = ${strategiId} and metric = 'gmv'`;

  it('starts at input_am — the AM who types the number cannot mark it approved', async () => {
    const { strategiId } = await seedSubmittable();
    const rows = await floors(strategiId);
    expect(rows).toHaveLength(1);
    expect(rows[0].sumber_floor).toBe(FLOOR_INPUT_AM);
    expect(rows[0].floor_disetujui_oleh).toBeNull();

    // `sumber_floor` is not on TargetInput at all (house rule #4). Passing it
    // through the wire converter is a no-op rather than a back door.
    await saveTargets(sql, am(), strategiId, [
      {
        channel: 'Shopee',
        monthIndex: 1,
        metric: 'gmv',
        nilaiFloor: '400000000.00',
        nilaiStretch: '460000000.00',
        ...({ sumberFloor: FLOOR_DISETUJUI_HEAD } as object),
      },
    ]);
    expect((await floors(strategiId))[0].sumber_floor).toBe(FLOOR_INPUT_AM);
  });

  it('flips to disetujui_head — stamped with the approver, who is not the author', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const rows = await floors(strategiId);
    expect(rows[0].sumber_floor).toBe(FLOOR_DISETUJUI_HEAD);
    expect(rows[0].floor_disetujui_oleh).toBe('ZZ-SPV');
    expect(rows[0].floor_disetujui_oleh).not.toBe('ZZ-AM');
  });

  /**
   * The wall, not the promise. Asserted through raw SQL on the service-role
   * connection precisely because a TS-only guard would let exactly this call
   * through — and a floor that can be lowered without a trace is D-7 Sanggahan
   * Target with no enforcer.
   */
  it('freezes the number in the DATABASE once approved', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    await expect(
      sql`update strategi_target set nilai_floor = '1.00'
           where strategi_id = ${strategiId} and metric = 'gmv'`,
    ).rejects.toThrow(/target floor tidak dapat diubah setelah disetujui Head Account/);
    // …and the approval cannot be quietly withdrawn to unlock it either.
    await expect(
      sql`update strategi_target set sumber_floor = ${FLOOR_INPUT_AM}
           where strategi_id = ${strategiId} and metric = 'gmv'`,
    ).rejects.toThrow(/target floor tidak dapat diubah setelah disetujui Head Account/);
    expect((await floors(strategiId))[0].nilai_floor).toBe('400000000.00');
  });

  /**
   * The trap this pass was written to avoid: `copyChildren` copies every target
   * column, so a revision would inherit `disetujui_head` and open ALREADY
   * approved — frozen against the very edit the revision exists to make, and
   * carrying a Head sign-off nobody gave for that version.
   */
  it('does NOT let a revision inherit the previous version’s approval', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'floor perlu ditinjau ulang',
      asumsiGugur: ['A1'],
    });
    const rows = await floors(v2.id);
    expect(rows[0].sumber_floor).toBe(FLOOR_INPUT_AM);
    expect(rows[0].floor_disetujui_oleh).toBeNull();
    // Version 1 keeps its approval — the revision is a new row, not an edit.
    expect((await floors(strategiId))[0].sumber_floor).toBe(FLOOR_DISETUJUI_HEAD);
  });
});

describeDb('A-15 / A-16 — the access matrix and its blockers', () => {
  it('stores the matrix and flags the blocker on the row it blocks', async () => {
    const { strategiId } = await seedSubmittable();
    const detail = await getStrategi(sql, am(), strategiId);
    expect(detail.akses).toHaveLength(4);
    const blocker = detail.akses.find((a) => a.memblokir);
    expect(blocker?.akses).toBe('affiliate_center');
    expect(blocker?.status).toBe('ditolak');
    expect(blocker?.targetTanggalBeres).toBe('2026-08-11');
  });

  it('refuses a blocker with no target date (A-16)', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveAkses(sql, am(), strategiId, [
        { channel: 'Shopee', akses: 'ads_manager', status: 'ditolak', memblokir: true },
      ]),
    ).rejects.toThrow(MSG_AKSES_BLOCKER_DATE);
  });

  it('refuses a blocker on an access that is already granted', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveAkses(sql, am(), strategiId, [
        {
          channel: 'Shopee',
          akses: 'ads_manager',
          status: 'sudah',
          memblokir: true,
          targetTanggalBeres: '2026-09-01',
        },
      ]),
    ).rejects.toThrow(MSG_AKSES_BLOCKER_STATUS);
  });

  it('refuses a blocker on pending or tidak_butuh — only ditolak may stall the next step', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveAkses(sql, am(), strategiId, [
        {
          channel: 'Shopee',
          akses: 'ads_manager',
          status: 'pending',
          memblokir: true,
          targetTanggalBeres: '2026-09-01',
        },
      ]),
    ).rejects.toThrow(MSG_AKSES_BLOCKER_STATUS);
    await expect(
      saveAkses(sql, am(), strategiId, [
        {
          channel: 'Shopee',
          akses: 'ads_manager',
          status: 'tidak_butuh',
          memblokir: true,
          targetTanggalBeres: '2026-09-01',
        },
      ]),
    ).rejects.toThrow(MSG_AKSES_BLOCKER_STATUS);
  });

  it('accepts "tidak_butuh" as an ordinary A-15 status', async () => {
    const { strategiId } = await seedSubmittable();
    const ok = await saveAkses(sql, am(), strategiId, [
      { channel: 'Umum', akses: 'gudang_stok', status: 'tidak_butuh' },
    ]);
    expect(ok.akses[0].status).toBe('tidak_butuh');
  });

  it('refuses a channel this Strategi does not contract, but accepts Umum', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveAkses(sql, am(), strategiId, [
        { channel: 'Lazada', akses: 'seller_center', status: 'pending' },
      ]),
    ).rejects.toThrow(MSG_CHANNEL_NOT_FOUND);
    const ok = await saveAkses(sql, am(), strategiId, [
      { channel: 'Umum', akses: 'gudang_stok', status: 'sudah' },
    ]);
    expect(ok.akses).toHaveLength(1);
  });

  it('refuses the same (channel, akses) twice — a matrix has one cell each', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveAkses(sql, am(), strategiId, [
        { channel: 'Shopee', akses: 'seller_center', status: 'sudah' },
        { channel: 'Shopee', akses: 'seller_center', status: 'pending' },
      ]),
    ).rejects.toThrow(MSG_AKSES_DUPLICATE);
  });
});

describeDb('Section B — A-06 (groups B-2 … B-9)', () => {
  it('reads back the §6 Alpha Digital baseline, with the derived figures derived', async () => {
    const { strategiId } = await seedSubmittable();
    const c = (await getStrategi(sql, am(), strategiId)).channels[0];

    expect(c.pengunjungPerBulan).toBe(96000);
    expect(c.conversionRatePersen).toBe(2.1);
    expect(c.skuListed).toBe(214);
    expect(c.skuAktif).toBe(178);
    expect(c.skuPareto80).toBe(7);
    expect(c.ratingToko).toBe(4.8);
    expect(c.jumlahUlasan).toBe(3104);
    expect(c.komisiTargetPersen).toBe(12);
    expect(c.tipeKampanye).toEqual(['gmv_max', 'manual_keyword']);
    expect(c.topSku[0].nama).toBe('RAK-A');
    expect(c.kompetitor[0].hargaSebanding).toBe('69000.00');
    expect(c.kompetitorLebihBaik).toEqual(['harga', 'konten']);

    // B-1.3 AOV = GMV/orders, computed in the DB (house rule #4).
    expect(Number(c.baseline[2].aov)).toBeCloseTo(180000000 / 2050, 2);
    // B-7.2 third figure: zero live hours, so division by zero renders `—`
    // rather than erroring or pretending the answer is 0 (house rule #7).
    expect(c.jamLivePerBulan).toBe(0);
    expect(c.gmvPerJamLive).toBeNull();
  });

  it('derives the B-1.5 trend, and calls the §6 baseline flat', async () => {
    const { strategiId } = await seedSubmittable();
    const c = (await getStrategi(sql, am(), strategiId)).channels[0];
    // 172jt → 180jt is +4,65%: inside the band, so `stabil` — which is exactly
    // the word §6 uses for these numbers.
    expect(c.tren).toBe('stabil');
    expect(c.trenPersen).toBeCloseTo(4.65, 1);
  });

  it('menerima komposisi trafik tumpang-tindih / parsial (B-2.3 revisi 2026-08-22)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // Parsial (lima dari enam) — dulu ditolak, kini diterima.
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, trafikLuarPersen: null }]),
    ).resolves.not.toThrow();
    // Tumpang-tindih (jumlah jauh di atas 100, Iklan overlay >100%) — diterima.
    await expect(
      saveChannels(sql, am(), s.id, [
        {
          ...SHOPEE,
          trafikOrganikPersen: 31.11,
          trafikIklanPersen: 128.97,
          trafikAffiliatePersen: 46.73,
          trafikLivePersen: 4.14,
          trafikVideoPersen: 34,
          trafikLuarPersen: 15.13,
        },
      ]),
    ).resolves.not.toThrow();
    // Share negatif tetap ditolak (tak bermakna).
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, trafikOrganikPersen: -5 }]),
    ).rejects.toThrow();
  });

  it('refuses out-of-range and self-contradicting figures', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // B-4.1 is a 0–5 scale, not a percentage.
    await expect(saveChannels(sql, am(), s.id, [{ ...SHOPEE, ratingToko: 48 }])).rejects.toThrow(
      ValidationError,
    );
    // More SKUs selling than listed is a typo, and Section C would cite it.
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, skuAktif: 400 }]),
    ).rejects.toThrow(ValidationError);
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, skuPareto80: 200 }]),
    ).rejects.toThrow(ValidationError);
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, tipeKampanye: ['tiktok_magic'] }]),
    ).rejects.toThrow(ValidationError);
  });

  it('B-6.2: accepts %GMV affiliate over 100 (GMV-share overlaps, over-attribution)', async () => {
    // affGmv (Transaction Creator export) and totGMV (shop export) attribute the
    // same affiliate order twice, so the ratio legitimately exceeds 100% for an
    // affiliate-heavy seller — same overlap the B-2.3 traffic buckets carry
    // (DECISIONS 2026-08-23). A Draft must save it, not throw the whole Section B.
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, gmvAffiliatePersen: 128.9 }]);
    expect(saved.channels[0].gmvAffiliatePersen).toBe(128.9);
    // Non-overlap percentages stay bounded 0–100 (a >100 there is a real typo).
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, conversionRatePersen: 128.9 }]),
    ).rejects.toThrow(ValidationError);
  });

  it('caps the counts the PRD writes in brackets, and allows a shorter list', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const sku = SHOPEE.topSku![0];
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, topSku: [sku, sku, sku, sku, sku, sku] }]),
    ).rejects.toThrow(ValidationError);
    const k = SHOPEE.kompetitor![0];
    // M22-K6 (2026-11-26): batas B-9.1 naik 3 → 5. Enam ditolak, lima diterima.
    await expect(
      saveChannels(sql, am(), s.id, [{ ...SHOPEE, kompetitor: [k, k, k, k, k, k] }]),
    ).rejects.toThrow(/maksimal 5 kompetitor \(B-9\.1\)/);
    const lima = await saveChannels(sql, am(), s.id, [{ ...SHOPEE, kompetitor: [k, k, k, k, k] }]);
    expect(lima.channels[0].kompetitor).toHaveLength(5);
    // One row is fine: a store with four active SKUs cannot honestly name five.
    const ok = await saveChannels(sql, am(), s.id, [SHOPEE]);
    expect(ok.channels[0].topSku).toHaveLength(1);
  });

  it('M22-K6 — kunci kompetitor opsional tersimpan dan terbaca kembali utuh (jsonb)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const lengkap = {
      ...SHOPEE.kompetitor![0],
      isiKemasan: '10',
      satuan: 'lembar',
      rating: '4.85',
      aktivitas: ['live', 'voucher'] as StrategiKompetitor['aktivitas'],
      tanggalPengamatan: '2026-11-20',
    };
    const saved = await saveChannels(sql, am(), s.id, [
      { ...SHOPEE, kompetitor: [lengkap, SHOPEE.kompetitor![0]] },
    ]);
    expect(saved.channels[0].kompetitor[0]).toMatchObject({
      isiKemasan: '10',
      satuan: 'lembar',
      rating: '4.85',
      aktivitas: ['live', 'voucher'],
      tanggalPengamatan: '2026-11-20',
    });
    // Baris tanpa kunci baru terbaca null/[] — bukan undefined.
    expect(saved.channels[0].kompetitor[1]).toMatchObject({
      isiKemasan: null,
      satuan: null,
      rating: null,
      aktivitas: [],
      tanggalPengamatan: null,
    });
  });

  it('keeps `0` a valid answer where blank is not (Rule 5)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const saved = await saveChannels(sql, am(), s.id, [
      { ...SHOPEE, poinPenalti: 0, affiliateAktif30Hari: 0, bebanPromoPersen: 0 },
    ]);
    expect(saved.channels[0].poinPenalti).toBe(0);
    expect(saved.channels[0].affiliateAktif30Hari).toBe(0);
    expect(saved.channels[0].bebanPromoPersen).toBe(0);
  });

  it('survives a revision — Section B is copied with its channel', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'lini baru masuk',
      asumsiGugur: ['A1'],
    });
    const c = (await getStrategi(sql, am(), v2.id)).channels[0];
    expect(c.pengunjungPerBulan).toBe(96000);
    expect(c.topSku[0].nama).toBe('RAK-A');
    expect(c.tren).toBe('stabil');
  });
});

describeDb('checkCompleteness — every unmet rule, not the first one', () => {
  it('lists what is missing on an empty draft', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, { ...HEADER, tanggalMulaiSiklus: null });
    // RA-5 fills G-0 from the contract start, so a blank header no longer
    // produces a null cycle start. The G-0 rule still has to hold for rows that
    // predate the default (and for a service-role write), so the null is made
    // here rather than deleting the assertion it guards.
    await sql`update strategi set tanggal_mulai_siklus = null where id = ${s.id}`;
    const missing = await checkCompleteness(sql, s.id);
    const codes = missing.map((m) => m.kode);
    expect(codes).toContain('G-0'); // Rule 17
    expect(codes).toContain('B-0'); // Rule 3
    // E-11 (out-of-scope) retired as a gate — owner QA 2026-08-20 (Fase 2). It no
    // longer appears here even on a wholly empty draft.
    expect(codes).not.toContain('E-11');
    // D-8 (min 3) and Rule 8 (target coverage) retired as gates — owner QA
    // 2026-08-26 (DECISIONS.md). Neither appears here even on a wholly empty draft.
    expect(codes).not.toContain('D-8');
    expect(codes).not.toContain('Rule 8');
    expect(codes).toContain('H-1'); // three risks
    // A-05: the Section A answers still gated name which one is missing. A-1, A-5,
    // A-8, A-10, A-12 are NO LONGER gated — they moved to the Interview (owner QA
    // 2026-08-20 §3.A), so they must not appear here.
    expect(codes).toContain('A-9');
    expect(codes).toContain('A-13');
    for (const moved of ['A-1', 'A-5', 'A-8', 'A-10', 'A-12']) {
      expect(codes).not.toContain(moved);
    }
    // A-07 Section C: zero channels → no C-1 per channel, but C-5/C-6/C-7 fire.
    expect(codes).toContain('C-5'); // no quick wins yet
    expect(codes).toContain('C-6'); // no structural risks yet
    expect(codes).toContain('C-7'); // no client prerequisites yet
    // A first-error gate would have reported one of these and hidden the rest.
    expect(missing.length).toBeGreaterThanOrEqual(5);
  });

  it('lists every unfilled Section B group per channel, not just the first', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    // A B-0 block with a window and a source, but none of B-2…B-9 answered.
    await saveChannels(sql, am(), s.id, [
      {
        channel: 'Shopee',
        statusChannel: 'Eksisting',
        namaToko: 'Alpha Digital',
        urlToko: 'https://shopee.co.id/alpha',
        sumberData: 'Shopee export',
        tanggalAmbilData: '2026-08-02',
        lampiran: 'shopee-export.csv',
        periodeBaselineBulan: 3,
        periodeMulai: '2026-05-01',
        periodeAkhir: '2026-07-31',
      },
    ]);
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    for (const g of ['B-2', 'B-3', 'B-4', 'B-5', 'B-6', 'B-7', 'B-8', 'B-9']) {
      expect(codes).toContain(`${g}/Shopee`);
    }
    expect(codes).toContain('B-3.3/Shopee'); // no hero SKU for E-3 to promote
    expect(codes).toContain('B-9.1/Shopee'); // nothing for C-4 to compare against
    // A-15: the channel has no access checklist at all.
    expect(codes).toContain('A-15/Shopee');
  });

  it('does not require Section B of a Belum Aktif channel (Rule 4)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [
      {
        channel: 'Tokopedia',
        statusChannel: 'Belum Aktif',
        namaToko: 'Alpha Digital',
        urlToko: 'https://tokopedia.com/alpha',
        targetTanggalLive: '2026-10-01',
      },
    ]);
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).not.toContain('B-2/Tokopedia');
    expect(codes).not.toContain('B-7/Tokopedia');
    // The launch plan and the access checklist are still required, though.
    expect(codes).toContain('A-15/Tokopedia');
  });

  // -------------------------------------------------------------------------
  // O58 — "tidak ada" vs "belum dijawab" (owner decision 2026-08-07, option a).
  //
  // The five fields below are `W` lists whose honest answer may be empty. Before
  // O58 an empty list passed the gate silently, and a submitted Strategi could
  // not be told apart from one where the AM never reached the question. These
  // tests exercise BOTH branches, because a gate that only ever sees the filled
  // branch is indistinguishable from no gate at all — the whole suite stayed
  // green when this gate was added precisely because the fixture fills all five.
  // -------------------------------------------------------------------------
  it('blocks A-11/A-14 left empty with no "tidak ada" — the pre-O58 silent pass', async () => {
    const { strategiId } = await seedSubmittable();
    await saveKonteks(sql, am(), strategiId, {
      ...KONTEKS,
      pantanganKlien: [],
      asetDariKlien: [],
    });
    const missing = await checkCompleteness(sql, strategiId);
    const byCode = Object.fromEntries(missing.map((m) => [m.kode, m.pesan]));
    expect(byCode['A-11']).toBe(MSG_TIDAK_ADA_BELUM_DIJAWAB);
    expect(byCode['A-14']).toBe(MSG_TIDAK_ADA_BELUM_DIJAWAB);
  });

  it('accepts A-11/A-14 empty ONCE "tidak ada" is ticked — "none" is now an answer', async () => {
    const { strategiId } = await seedSubmittable();
    await saveKonteks(sql, am(), strategiId, {
      ...KONTEKS,
      pantanganKlien: [],
      pantanganKlienTidakAda: true,
      asetDariKlien: [],
      asetDariKlienTidakAda: true,
    });
    const codes = (await checkCompleteness(sql, strategiId)).map((m) => m.kode);
    expect(codes).not.toContain('A-11');
    expect(codes).not.toContain('A-14');
  });

  it('blocks B-5.3/B-8.1/B-8.2 left empty with no "tidak ada"', async () => {
    const { strategiId } = await seedSubmittable();
    await saveChannels(sql, am(), strategiId, [{
      ...SHOPEE,
      tipeKampanye: [],
      jumlahKampanyeAktif: 0,
      voucherAktif: [],
      programPlatform: [],
    }]);
    const missing = await checkCompleteness(sql, strategiId);
    const byCode = Object.fromEntries(missing.map((m) => [m.kode, m.pesan]));
    expect(byCode['B-5.3/Shopee']).toBe(MSG_TIDAK_ADA_BELUM_DIJAWAB);
    expect(byCode['B-8.1/Shopee']).toBe(MSG_TIDAK_ADA_BELUM_DIJAWAB);
    expect(byCode['B-8.2/Shopee']).toBe(MSG_TIDAK_ADA_BELUM_DIJAWAB);
    // The companion NUMBER is a separate proof path and stays satisfied by a
    // valid 0 — O58 added the list gate, it did not replace the number gate.
    expect(missing.map((m) => m.kode)).not.toContain('B-5/Shopee');
  });

  it('accepts B-5.3/B-8.1/B-8.2 empty ONCE "tidak ada" is ticked', async () => {
    const { strategiId } = await seedSubmittable();
    await saveChannels(sql, am(), strategiId, [{
      ...SHOPEE,
      tipeKampanye: [],
      tipeKampanyeTidakAda: true,
      jumlahKampanyeAktif: 0,
      voucherAktif: [],
      voucherAktifTidakAda: true,
      programPlatform: [],
      programPlatformTidakAda: true,
    }]);
    const codes = (await checkCompleteness(sql, strategiId)).map((m) => m.kode);
    for (const k of ['B-5.3/Shopee', 'B-8.1/Shopee', 'B-8.2/Shopee']) {
      expect(codes).not.toContain(k);
    }
  });

  it('rejects "tidak ada" ticked ALONGSIDE a filled list — that is a contradiction, not an answer', async () => {
    const { strategiId } = await seedSubmittable();
    // Which side the AM meant is exactly what cannot be inferred, so this is
    // refused rather than silently resolved by clearing one of them.
    await expect(
      saveKonteks(sql, am(), strategiId, {
        ...KONTEKS,
        pantanganKlien: ['tidak boleh diskon di bawah 20%'],
        pantanganKlienTidakAda: true,
      }),
    ).rejects.toThrow(MSG_INCOMPLETE);
    await expect(
      saveKonteks(sql, am(), strategiId, {
        ...KONTEKS,
        asetDariKlien: ['foto_produk'],
        asetDariKlienTidakAda: true,
      }),
    ).rejects.toThrow(MSG_INCOMPLETE);
  });

  it('refuses the same contradiction at the DB, not only in TS', async () => {
    // Belt and braces: the TS guard gives the AM a BI message, but the CHECK is
    // what makes the state unstorable by any path — including a future writer
    // that forgets the guard.
    const { strategiId } = await seedSubmittable();
    await expect(
      sql`update strategi set pantangan_klien_tidak_ada = true where id = ${strategiId}`,
    ).rejects.toThrow(/ck_strategi_pantangan_tidak_ada/);
  });

  it('flags a hero-SKU list and a competitor list left empty', async () => {
    const { strategiId } = await seedSubmittable();
    await saveChannels(sql, am(), strategiId, [{ ...SHOPEE, topSku: [], kompetitor: [] }]);
    const pesan = (await checkCompleteness(sql, strategiId)).map((m) => m.pesan);
    expect(pesan).toContain(MSG_TOP_SKU_REQUIRED);
    expect(pesan).toContain(MSG_KOMPETITOR_REQUIRED);
  });

  it('flags a channel whose access checklist was never filled (A-15)', async () => {
    const { strategiId } = await seedSubmittable();
    await saveAkses(sql, am(), strategiId, [
      // Only the non-channel row survives: Shopee itself is now unasked.
      { channel: 'Umum', akses: 'gudang_stok', status: 'sudah' },
    ]);
    const missing = await checkCompleteness(sql, strategiId);
    expect(missing.find((m) => m.kode === 'A-15/Shopee')?.pesan).toBe(MSG_AKSES_MATRIX_REQUIRED);
  });

  it('does not treat a zero as a blank when checking a group (Rule 5)', async () => {
    const { strategiId } = await seedSubmittable();
    // Every figure in B-7 is zero except the ones §6 gives — a store that never
    // went live has ANSWERED, and the gate must not call that missing.
    await saveChannels(sql, am(), strategiId, [
      { ...SHOPEE, jumlahVideoPerBulan: 0, totalViews: 0, gmvVideo: '0.00' },
    ]);
    const codes = (await checkCompleteness(sql, strategiId)).map((m) => m.kode);
    expect(codes).not.toContain('B-7/Shopee');
  });

  it('does NOT gate a GMV target no assumption points at — Rule 8 retired (owner QA 2026-08-26)', async () => {
    // Previously this asserted Rule 8 fired MSG_TARGET_WITHOUT_ASSUMPTION. The
    // owner retired it as a submit requirement (DECISIONS.md, STRG-202608-0001):
    // a real assumption often cannot be written before the store is worked, so
    // an uncovered target — or even zero assumptions at all — must now clear
    // the gate.
    const { strategiId } = await seedSubmittable();
    await saveAssumptions(
      sql,
      am(),
      strategiId,
      ['A1', 'A2', 'A3'].map((kode) => ({
        kode,
        asumsi: 'x',
        pemilik: 'Klien',
        caraVerifikasi: 'y',
        targetTerkait: [],
      })),
    );
    const missing = await checkCompleteness(sql, strategiId);
    expect(missing.map((m) => m.kode)).not.toContain('Rule 8');
  });

  it('does NOT gate a Strategi with zero D-8 assumptions at all (owner QA 2026-08-26)', async () => {
    const { strategiId } = await seedSubmittable();
    await saveAssumptions(sql, am(), strategiId, []);
    const missing = await checkCompleteness(sql, strategiId);
    expect(missing.map((m) => m.kode)).not.toContain('D-8');
    expect(missing.map((m) => m.kode)).not.toContain('Rule 8');
    expect(missing).toEqual([]);
    // The gate itself — not just checkCompleteness's report of it — must let a
    // Strategi with zero assumptions all the way to Aktif.
    await submitStrategi(sql, am(), strategiId);
    const approved = await approveStrategi(sql, spv(), strategiId);
    expect(approved.status).toBe(STRATEGI_AKTIF);
  });

  it('does NOT gate an empty out-of-scope record — E-11 retired (owner QA 2026-08-20)', async () => {
    // Previously this asserted Rule 9 fired MSG_OUT_OF_SCOPE_REQUIRED. The owner
    // retired E-11 as a submit requirement in Fase 2 (DECISIONS.md); a Strategi
    // with only non-`tidak_dikerjakan` pillars must now clear the gate.
    const { strategiId } = await seedSubmittable();
    await savePillars(sql, am(), strategiId, [{ jenis: 'konten', aksi: '40 video' }]);
    const missing = await checkCompleteness(sql, strategiId);
    expect(missing.map((m) => m.kode)).not.toContain('E-11');
  });

  it('flags a baseline shorter than the declared window (Rule 5)', async () => {
    const { strategiId } = await seedSubmittable();
    const channelId = (await getStrategi(sql, am(), strategiId)).channels[0].id;
    await saveBaseline(sql, am(), strategiId, channelId, [
      {
        monthIndex: 1,
        gmv: '1',
        jumlahPesanan: 1,
        persenBatal: 0,
        adSpend: '0',
        roas: 0,
        acos: 0,
      },
    ]);
    const missing = await checkCompleteness(sql, strategiId);
    expect(missing.map((m) => m.kode)).toContain('B-1/Shopee');
  });

  it('returns nothing for a complete draft', async () => {
    const { strategiId } = await seedSubmittable();
    expect(await checkCompleteness(sql, strategiId)).toEqual([]);
  });
});

describeDb('lifecycle — machine #15', () => {
  it('blocks submit while anything is missing, and moves once it is not', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(submitStrategi(sql, am(), s.id)).rejects.toThrow(ValidationError);
    expect((await getStrategi(sql, am(), s.id)).status).toBe(STRATEGI_DRAFT);

    const { strategiId } = await seedSubmittable();
    const submitted = await submitStrategi(sql, am(), strategiId);
    expect(submitted.status).toBe(STRATEGI_DIAJUKAN);
    expect(submitted.diajukanPada).not.toBeNull();
  });

  it('refuses approval from the AM and accepts it from the SPV (Rule 12)', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await expect(approveStrategi(sql, am(), strategiId)).rejects.toThrow(ForbiddenError);

    const approved = await approveStrategi(sql, spv(), strategiId);
    expect(approved.status).toBe(STRATEGI_AKTIF);
    expect(approved.disetujuiOleh).toBe('ZZ-SPV');
  });

  it('requires a written note to return, and keeps version 1 in Draft (Rule 12)', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await expect(returnStrategi(sql, spv(), strategiId, '   ')).rejects.toThrow(
      MSG_REVIEW_NOTES_REQUIRED,
    );

    const returned = await returnStrategi(sql, spv(), strategiId, 'baseline TikTok belum ada');
    expect(returned.status).toBe(STRATEGI_DRAFT);
    expect(returned.versiNo).toBe(1);
    expect(returned.catatanReviewer).toBe('baseline TikTok belum ada');
  });

  it('records every event in the append-only version ledger', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await returnStrategi(sql, spv(), strategiId, 'kurang bukti');
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    const detail = await getStrategi(sql, am(), strategiId);
    expect(detail.riwayat.map((e) => e.peristiwa)).toEqual([
      'dibuat',
      'diajukan',
      'dikembalikan',
      'diajukan',
      'disetujui',
    ]);
    // Two submissions of the SAME version — the reason the ledger is per event
    // and not per version (Rule 12 "keeps its version number").
    expect(detail.riwayat.every((e) => e.versiNo === 1)).toBe(true);
  });

  it('refuses to mutate a version-ledger row (house rule #3)', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      sql`update strategi_version set catatan = 'diubah' where strategi_id = ${strategiId}`,
    ).rejects.toThrow();
    await expect(
      sql`delete from strategi_version where strategi_id = ${strategiId} and peristiwa = 'dibuat'`,
    ).rejects.toThrow();
  });

  it('refuses content edits once the record leaves Draft', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await expect(saveRisks(sql, am(), strategiId, [])).rejects.toThrow(ConflictError);
  });

  it('expires an active Strategi (Rule 14)', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const expired = await expireStrategi(sql, am(), strategiId);
    expect(expired.status).toBe(STRATEGI_KEDALUWARSA);
  });
});

describeDb('Rule 13 — a revision is a new row, and n stays Aktif', () => {
  it('refuses a revision without trigger, reason and broken assumptions', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    await expect(
      openRevision(sql, am(), strategiId, {
        triggerRevisi: [],
        alasanRevisi: 'pokoknya berubah',
        asumsiGugur: ['A1'],
      }),
    ).rejects.toThrow(MSG_REVISION_INCOMPLETE);
  });

  it('still refuses an empty broken-assumption list when this Strategi has assumptions recorded', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    // seedSubmittable leaves three D-8 rows (A1/A2/A3), so Rule 13(c) still
    // binds: the waiver below is for zero rows, not "AM did not pick one".
    await expect(
      openRevision(sql, am(), strategiId, {
        triggerRevisi: ['stok_kosong'],
        alasanRevisi: 'restock meleset',
        asumsiGugur: [],
      }),
    ).rejects.toThrow(MSG_REVISION_INCOMPLETE);
  });

  it('LT-13: { otomatis: true } waives the broken-assumption requirement even when D-8 has rows', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    // seedSubmittable leaves three D-8 rows (A1/A2/A3) — the same fixture
    // that `still refuses an empty broken-assumption list…` above proves
    // still binds Rule 13(c) for a HUMAN revision. `otomatis: true` is the
    // only thing that differs here.
    const v2 = await openRevision(
      sql,
      am(),
      strategiId,
      { triggerRevisi: ['stok_kosong'], alasanRevisi: 'sinkron otomatis AI Optimizer', asumsiGugur: [] },
      { otomatis: true },
    );
    expect(v2.versiNo).toBe(2);
    expect(v2.status).toBe(STRATEGI_DRAFT_REVISI);
    // Rule 13(a)(b) — trigger + reason — are NOT waived by `otomatis`.
    await expect(
      openRevision(
        sql,
        am(),
        strategiId,
        { triggerRevisi: [], alasanRevisi: 'sinkron otomatis AI Optimizer', asumsiGugur: [] },
        { otomatis: true },
      ),
    ).rejects.toThrow(MSG_REVISION_INCOMPLETE);
    // Provenance stays honest: a distinct peristiwa, not a disguised
    // `revisi_dibuka`, and `asumsi_gugur` genuinely empty (not fabricated).
    const [version] = await sql<{ peristiwa: string; asumsi_gugur: string[] }[]>`
      select peristiwa, asumsi_gugur from strategi_version where strategi_id = ${v2.id}`;
    expect(version.peristiwa).toBe('revisi_dibuka_otomatis');
    expect(version.asumsi_gugur).toEqual([]);
  });

  it('waives the broken-assumption requirement when D-8 was never filled (owner QA 2026-08-26)', async () => {
    const { strategiId } = await seedSubmittable();
    await saveAssumptions(sql, am(), strategiId, []);
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'restock meleset, D-8 belum pernah diisi',
      asumsiGugur: [],
    });
    expect(v2.versiNo).toBe(2);
    expect(v2.status).toBe(STRATEGI_DRAFT_REVISI);
  });

  it('refuses to revise anything that is not Aktif', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      openRevision(sql, am(), strategiId, {
        triggerRevisi: ['stok_kosong'],
        alasanRevisi: 'x',
        asumsiGugur: ['A1'],
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('opens version 2, copies the content, and leaves version 1 Aktif', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'klien memotong budget 40%',
      asumsiGugur: ['A1'],
    });
    expect(v2.versiNo).toBe(2);
    expect(v2.status).toBe(STRATEGI_DRAFT_REVISI);
    expect(v2.strategiIndukId).toBe(strategiId);
    expect(v2.versiSebelumnyaId).toBe(strategiId);

    // The whole point of Rule 13: the contract is never left without an
    // authoritative strategy while the revision is being written.
    const versions = await listStrategiForService(sql, am(), serviceId);
    expect(versions.map((v) => [v.versiNo, v.status])).toEqual([
      [2, STRATEGI_DRAFT_REVISI],
      [1, STRATEGI_AKTIF],
    ]);

    const copied = await getStrategi(sql, am(), v2.id);
    expect(copied.channels).toHaveLength(1);
    expect(copied.channels[0].baseline).toHaveLength(3);
    // BOTH target rows: the D-2 GMV figure and the one D-4 supporting metric.
    // Asserted by metric rather than by count, because the count is what went
    // stale when X-15 added D-4 to the fixture — and because the thing that
    // matters is that a revision does not open with a D-4 gap on day one, which
    // a copy that carried only `gmv` would produce.
    expect(copied.targets.map((t) => t.metric).sort()).toEqual(['cr', 'gmv']);
    expect(copied.assumptions.map((a) => a.kode)).toEqual(['A1', 'A2', 'A3']);
    expect(copied.risks).toHaveLength(3);
    // Section C is copied too: the AM revises strategy, not the situation.
    expect(copied.diagnosa).toHaveLength(1);
    expect(copied.diagnosa[0].channel).toBe('Shopee');
    expect(copied.diagnosa[0].bottleneck).toBe('konversi');
    expect(copied.quickWins).toHaveLength(3);
    expect(copied.risikoStruktural).toHaveLength(1);
    expect(copied.prasyaratKlien).toHaveLength(1);
    expect(copied.riwayat[0].peristiwa).toBe('revisi_dibuka');
    expect(copied.riwayat[0].triggerRevisi).toEqual(['pencapaian_di_bawah_target']);
    expect(copied.riwayat[0].asumsiGugur).toEqual(['A1']);
  });

  it('returns a revision to Draft Revisi, not to Draft (Rule 12)', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'restock meleset',
      asumsiGugur: ['A2'],
    });
    await submitStrategi(sql, am(), v2.id);
    const returned = await returnStrategi(sql, spv(), v2.id, 'angka belum diperbarui');
    expect(returned.status).toBe(STRATEGI_DRAFT_REVISI);
    expect(returned.versiNo).toBe(2);
  });

  it('archives version 1 only when version 2 is approved (Rules 2 and 13)', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'produk baru masuk',
      asumsiGugur: ['A3'],
    });
    await submitStrategi(sql, am(), v2.id);
    await approveStrategi(sql, spv(), v2.id);

    const versions = await listStrategiForService(sql, am(), serviceId);
    expect(versions.map((v) => [v.versiNo, v.status])).toEqual([
      [2, STRATEGI_AKTIF],
      [1, STRATEGI_DIARSIPKAN],
    ]);
    // Rule 2, at the storage level: the partial unique index cannot hold two.
    // O57 — now per CONTRACT, which is the whole point: two Services in one
    // agreement share the single `Aktif` slot instead of getting one each.
    const active = await sql<{ n: number }[]>`
      select count(*)::int as n from strategi s
        join services sv on sv.contract_id = s.contract_id
       where sv.id = ${serviceId} and s.status = 'Aktif'`;
    expect(active[0].n).toBe(1);
  });

  it('refuses a second parallel revision', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const rev = {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'PIC baru',
      asumsiGugur: ['A1'],
    };
    await openRevision(sql, am(), strategiId, rev);
    await expect(openRevision(sql, am(), strategiId, rev)).rejects.toThrow(MSG_STRATEGI_EXISTS);
  });
});

describeDb('D-3 (X-11) — komposisi kontribusi channel adalah TURUNAN, bukan input', () => {
  it('derives the mix from the D-2 GMV targets', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveTargets(sql, am(), s.id, [
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: '600000000.00', nilaiStretch: '600000000.00' },
      { channel: 'Shopee', monthIndex: 2, metric: 'gmv', nilaiFloor: '600000000.00', nilaiStretch: '600000000.00' },
      { channel: 'TikTok', monthIndex: 1, metric: 'gmv', nilaiFloor: '400000000.00', nilaiStretch: '400000000.00' },
    ]);
    const detail = await getStrategi(sql, am(), s.id);
    expect(detail.komposisiKontribusi).toEqual([
      { channel: 'Shopee', targetGmv: '1200000000.00', persen: 75 },
      { channel: 'TikTok', targetGmv: '400000000.00', persen: 25 },
    ]);
  });

  it('ignores non-GMV metrics — D-3 is a GMV mix, not a metric mix', () => {
    const mix = komposisiKontribusi([
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: null, nilaiStretch: '100.00', sumberFloor: null },
      { channel: 'TikTok', monthIndex: 1, metric: 'roas_min', nilaiFloor: null, nilaiStretch: '4.00', sumberFloor: null },
    ]);
    expect(mix.map((m) => m.channel)).toEqual(['Shopee']);
    expect(mix[0].persen).toBe(100);
  });

  it('renders `—` instead of dividing by zero when every target is 0 (house rule #7)', () => {
    const mix = komposisiKontribusi([
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: null, nilaiStretch: '0.00', sumberFloor: null },
      { channel: 'TikTok', monthIndex: 1, metric: 'gmv', nilaiFloor: null, nilaiStretch: '0.00', sumberFloor: null },
    ]);
    expect(mix.map((m) => m.persen)).toEqual([null, null]);
  });

  it('leaves a channel with no GMV target OUT — "belum diisi" is not "nol persen"', () => {
    const mix = komposisiKontribusi([
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: null, nilaiStretch: '100.00', sumberFloor: null },
    ]);
    expect(mix).toHaveLength(1);
  });

  it('sums to 100 within rounding on a matrix that does not divide evenly', () => {
    const mix = komposisiKontribusi(
      ['A', 'B', 'C'].map((channel) => ({
        channel,
        monthIndex: 1,
        metric: 'gmv' as const,
        nilaiFloor: null,
        nilaiStretch: '100.00',
        sumberFloor: null,
      })),
    );
    // 33,33 × 3 = 99,99. That is CORRECT for a derived display; forcing the last
    // row to absorb 0,01 would make one channel's percentage disagree with its
    // own rupiah figure.
    expect(mix.map((m) => m.persen)).toEqual([33.33, 33.33, 33.33]);
    const total = mix.reduce((n, m) => n + (m.persen ?? 0), 0);
    expect(Math.abs(total - 100)).toBeLessThanOrEqual(0.5);
  });

  it('adds in integer cents, so a long matrix does not drift', () => {
    // 12 months × 0,10 = 1,20 exactly. In float, 0.1 summed 12 times is not 1.2.
    const mix = komposisiKontribusi(
      Array.from({ length: 12 }, (_, i) => ({
        channel: 'Shopee',
        monthIndex: i + 1,
        metric: 'gmv' as const,
        nilaiFloor: null,
        nilaiStretch: '0.10',
        sumberFloor: null,
      })),
    );
    expect(mix[0].targetGmv).toBe('1.20');
  });
});

describeDb('RA-5 (X-05) — G-0 defaults to the contract start date', () => {
  it('fills the cycle start from the contract when the AM leaves it blank', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, { ...HEADER, tanggalMulaiSiklus: null });
    expect(s.tanggalMulaiSiklus).toBe(HEADER.tanggalMulaiKontrak);
  });

  it('keeps the AM override — the default is a default, not a rule', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, {
      ...HEADER,
      tanggalMulaiSiklus: '2026-09-01',
    });
    expect(s.tanggalMulaiSiklus).toBe('2026-09-01');
  });

  it('re-applies the default on updateHeader, so a cleared field is not a null', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, {
      ...HEADER,
      tanggalMulaiSiklus: '2026-09-01',
    });
    const back = await updateHeader(sql, am(), s.id, { ...HEADER, tanggalMulaiSiklus: null });
    expect(back.tanggalMulaiSiklus).toBe(HEADER.tanggalMulaiKontrak);
  });
});

describeDb('Rule 17 — the cycle start freezes once Plan period 1 closes', () => {
  it('lets the AM move it while the cycle is unlocked', async () => {
    const { strategiId } = await seedSubmittable();
    const moved = await updateHeader(sql, am(), strategiId, {
      ...HEADER,
      tanggalMulaiSiklus: '2026-08-15',
    });
    expect(moved.tanggalMulaiSiklus).toBe('2026-08-15');
  });

  it('refuses to move it after the lock, in the domain and in the DB', async () => {
    const { strategiId } = await seedSubmittable();
    // M6B sets this when period 1 closes; until then this is how the lock is
    // reachable in a test.
    await sql`update strategi set siklus_terkunci = true where id = ${strategiId}`;

    await expect(
      updateHeader(sql, am(), strategiId, { ...HEADER, tanggalMulaiSiklus: '2026-09-01' }),
    ).rejects.toThrow(MSG_CYCLE_LOCKED);

    await expect(
      sql`update strategi set tanggal_mulai_siklus = '2026-09-01' where id = ${strategiId}`,
    ).rejects.toThrow();
    await expect(
      sql`update strategi set siklus_terkunci = false where id = ${strategiId}`,
    ).rejects.toThrow();
  });
});

describeDb('reads', () => {
  it('refuses a foreign AM and allows the SPV', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(getStrategi(sql, otherAm(), strategiId)).rejects.toThrow(ForbiddenError);
    expect((await getStrategi(sql, spv(), strategiId)).id).toBe(strategiId);
    expect((await getStrategi(sql, od(), strategiId)).id).toBe(strategiId);
  });
});

/**
 * listStrategiQueue — the STRG- counterpart of `account.listStrategies`
 * (owner QA 2026-08-26): `/account` listed submitted `STR-` versions for
 * SPV/Head of Account to approve, but nothing listed `STRG-` ones, so a
 * submitted M6A Strategi had no page an SPV could find and open it from.
 * Same visibility contract as `listStrategies` — same assertions, applied to
 * the newer table.
 */
describeDb('listStrategiQueue', () => {
  it('gives the SPV/OD every client, an AM only their own, and refuses anyone else', async () => {
    const { strategiId } = await seedSubmittable();

    const spvView = await listStrategiQueue(sql, spv());
    expect(spvView.some((s) => s.id === strategiId)).toBe(true);
    const odView = await listStrategiQueue(sql, od());
    expect(odView.some((s) => s.id === strategiId)).toBe(true);

    const ownerView = await listStrategiQueue(sql, am());
    expect(ownerView.some((s) => s.id === strategiId)).toBe(true);
    const foreignView = await listStrategiQueue(sql, otherAm());
    expect(foreignView.some((s) => s.id === strategiId)).toBe(false);

    await expect(listStrategiQueue(sql, creativeLead())).rejects.toThrow(ForbiddenError);
  });

  it('carries the client and contract-window facts the /account queue renders', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);

    const row = (await listStrategiQueue(sql, spv())).find((s) => s.id === strategiId);
    expect(row).toBeDefined();
    expect(row?.status).toBe('Diajukan');
    expect(row?.clientToko).toBe('Alpha Digital');
    // `date` columns round-trip through postgres.js as `Date`, not `string`
    // (same as `Strategi.tanggalMulaiKontrak` elsewhere in this file) — compare
    // by calendar day rather than assume a runtime type the wire layer doesn't
    // actually guarantee.
    expect(new Date(row!.tanggalMulaiKontrak).toISOString().slice(0, 10)).toBe(HEADER.tanggalMulaiKontrak);
    expect(new Date(row!.tanggalAkhirKontrak).toISOString().slice(0, 10)).toBe(HEADER.tanggalAkhirKontrak);
    expect(row?.growthThesis).toEqual(expect.any(String));
    expect(row?.diajukanPada).not.toBeNull();
  });

  /**
   * S-01 — `?status=` server-side filter feeding `/persetujuan`'s "Persetujuan
   * Strategi" section (`?status=Diajukan`). Scoping itself (SPV/OD/Director vs
   * AM-own-only vs forbidden) is unchanged by the filter — asserted above —
   * so these only cover the filter's own behaviour: it narrows, an absent
   * filter still means "every status" (unchanged default), and an unrecognised
   * value is not a 400/throw — same `finance.schemeChangeRequests` `?status=`
   * convention (equality folded into SQL, no validation against the real set).
   */
  it('?status= narrows to that STRG- status, empty/omitted means every status', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);

    const diajukan = await listStrategiQueue(sql, spv(), { status: 'Diajukan' });
    expect(diajukan.some((s) => s.id === strategiId)).toBe(true);

    // Not in `Aktif` yet — a different status must exclude it.
    const aktif = await listStrategiQueue(sql, spv(), { status: 'Aktif' });
    expect(aktif.some((s) => s.id === strategiId)).toBe(false);

    // Omitted and explicitly empty both mean "every status" (the default
    // unfiltered read every other caller of `listStrategiQueue` relies on).
    const omitted = await listStrategiQueue(sql, spv());
    expect(omitted.some((s) => s.id === strategiId)).toBe(true);
    const blank = await listStrategiQueue(sql, spv(), { status: '  ' });
    expect(blank.some((s) => s.id === strategiId)).toBe(true);
  });

  it('an unrecognised ?status= matches nothing rather than throwing', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);

    const bogus = await listStrategiQueue(sql, spv(), { status: 'Tidak-Ada-Status-Ini' });
    expect(bogus.some((s) => s.id === strategiId)).toBe(false);
  });

  it('the status filter still respects AM-own-only scope', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);

    const ownerFiltered = await listStrategiQueue(sql, am(), { status: 'Diajukan' });
    expect(ownerFiltered.some((s) => s.id === strategiId)).toBe(true);
    const foreignFiltered = await listStrategiQueue(sql, otherAm(), { status: 'Diajukan' });
    expect(foreignFiltered.some((s) => s.id === strategiId)).toBe(false);
  });

  /**
   * S-03 — `/persetujuan`'s "Persetujuan Strategi" card shows the AM who
   * submitted it. `owner_am`/`owner_am_nama` are the contract's owning AM
   * (`clients.assigned_am_id`), the same "who is this about" shape
   * `client.pendingHoldRequests`/`pendingClosureRequests` already carry.
   */
  it('carries the owning AM (id + display name) for the /persetujuan card', async () => {
    const { strategiId } = await seedSubmittable();
    const row = (await listStrategiQueue(sql, spv())).find((s) => s.id === strategiId);
    expect(row?.ownerAm).toBe('ZZ-AM');
    expect(row?.ownerAmNama).toEqual(expect.any(String));
    expect(row?.ownerAmNama).not.toBe('');
  });
});

// ---------------------------------------------------------------------------
// Section C — A-07 (Diagnosa & Akar Masalah)
// ---------------------------------------------------------------------------

describeDb('Section C — A-07 (Diagnosa & Akar Masalah)', () => {
  it('saves all four sub-sections atomically and returns the full detail', async () => {
    const { strategiId } = await seedSubmittable();
    // The fixture was already applied by seedSubmittable; re-read and verify shape.
    const detail = await getStrategi(sql, am(), strategiId);

    expect(detail.diagnosa).toHaveLength(1);
    const d = detail.diagnosa[0];
    expect(d.channel).toBe('Shopee');
    expect(d.bottleneck).toBe('konversi');
    expect(d.alasan).toContain('B-2.2');
    expect(d.akarMasalah).toContain('CvR');
    expect(d.gapKompetitor).toContain('Kompetitor');

    expect(detail.quickWins).toHaveLength(3);
    expect(detail.quickWins[0].channel).toBe('Shopee');
    expect(detail.quickWins[0].picDivisi).toBe('Account');

    expect(detail.risikoStruktural).toHaveLength(1);
    expect(detail.risikoStruktural[0].risiko).toContain('restock');

    expect(detail.prasyaratKlien).toHaveLength(1);
    expect(detail.prasyaratKlien[0].picKlien).toBe('Owner');
    expect(detail.prasyaratKlien[0].deadline).toBe('2026-08-15');
  });

  it('Rule 6 — rejects an empty alasan', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await expect(
      saveDiagnosa(sql, am(), s.id, {
        ...DIAGNOSA_PAYLOAD,
        diagnosa: [{ ...DIAGNOSA_PAYLOAD.diagnosa[0], alasan: '' }],
      }),
    ).rejects.toThrow(MSG_DIAGNOSA_ALASAN_REQUIRED);
  });

  it('Rule 6 — rejects a whitespace-only alasan', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await expect(
      saveDiagnosa(sql, am(), s.id, {
        ...DIAGNOSA_PAYLOAD,
        diagnosa: [{ ...DIAGNOSA_PAYLOAD.diagnosa[0], alasan: '   ' }],
      }),
    ).rejects.toThrow(MSG_DIAGNOSA_ALASAN_REQUIRED);
  });

  it('Rule 6 — accepts free-text alasan without any field-ID reference', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await expect(
      saveDiagnosa(sql, am(), s.id, {
        ...DIAGNOSA_PAYLOAD,
        diagnosa: [
          { ...DIAGNOSA_PAYLOAD.diagnosa[0], alasan: 'CvR turun tajam sejak promo kompetitor mulai' },
        ],
      }),
    ).resolves.not.toThrow();
  });

  it('rejects a diagnosa for a channel not registered in this Strategi', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await expect(
      saveDiagnosa(sql, am(), s.id, {
        ...DIAGNOSA_PAYLOAD,
        diagnosa: [{ ...DIAGNOSA_PAYLOAD.diagnosa[0], channel: 'Lazada' }],
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects duplicate diagnosa for the same channel', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await expect(
      saveDiagnosa(sql, am(), s.id, {
        ...DIAGNOSA_PAYLOAD,
        diagnosa: [
          DIAGNOSA_PAYLOAD.diagnosa[0],
          { ...DIAGNOSA_PAYLOAD.diagnosa[0], bottleneck: 'trafik' as const },
        ],
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('replaces all four sub-sections atomically (idempotent second save)', async () => {
    const { strategiId } = await seedSubmittable();
    // Second save with different data: old rows must be gone.
    const updated = await saveDiagnosa(sql, am(), strategiId, {
      diagnosa: [
        {
          channel: 'Shopee',
          bottleneck: 'trafik' as const,
          alasan: 'Organic traffic turun tajam sejak algoritma platform berubah',
          akarMasalah: 'organic traffic turun 30% pasca-algo update',
          gapKompetitor: 'Kompetitor dominasi top search dengan video',
        },
      ],
      quickWins: [
        {
          aksi: 'Live streaming 3x seminggu',
          channel: 'Shopee',
          picDivisi: 'Account',
          dampakDiharapkan: 'Trafik live +20%',
        },
        {
          aksi: 'Upload 10 video produk per minggu',
          channel: 'Shopee',
          picDivisi: 'Creative',
          dampakDiharapkan: 'Impresi video +40% dalam 14 hari',
        },
        {
          aksi: 'Optimalkan kata kunci listing top-5 SKU',
          channel: 'Shopee',
          picDivisi: 'Account',
          dampakDiharapkan: 'Organic rank naik 5 posisi',
        },
      ],
      risikoStruktural: [{ risiko: 'Algoritma Shopee berubah sewaktu-waktu tanpa notice' }],
      prasyaratKlien: [{ item: 'Budget live streaming Rp5jt/minggu dikonfirmasi', picKlien: 'Finance' }],
    });
    expect(updated.diagnosa).toHaveLength(1);
    expect(updated.diagnosa[0].bottleneck).toBe('trafik');
    expect(updated.quickWins).toHaveLength(3);
    expect(updated.quickWins[0].aksi).toContain('Live');
  });

  it('blocks writes once the record leaves Draft', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await expect(saveDiagnosa(sql, am(), strategiId, DIAGNOSA_PAYLOAD)).rejects.toThrow(
      ConflictError,
    );
  });

  it('checkCompleteness — flags C-1 for every channel with no diagnosa', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('C-1/Shopee');
  });

  it('checkCompleteness — flags C-3 when akar_masalah is blank', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await saveDiagnosa(sql, am(), s.id, {
      ...DIAGNOSA_PAYLOAD,
      diagnosa: [{ ...DIAGNOSA_PAYLOAD.diagnosa[0], akarMasalah: '' }],
    });
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('C-3/Shopee');
    expect(codes).not.toContain('C-1/Shopee');
  });

  it('checkCompleteness — flags C-4 when gap_kompetitor is blank', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await saveDiagnosa(sql, am(), s.id, {
      ...DIAGNOSA_PAYLOAD,
      diagnosa: [{ ...DIAGNOSA_PAYLOAD.diagnosa[0], gapKompetitor: null }],
    });
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('C-4/Shopee');
    expect(codes).not.toContain('C-1/Shopee');
  });

  it('checkCompleteness — flags C-5 when no quick wins are recorded', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await saveDiagnosa(sql, am(), s.id, {
      ...DIAGNOSA_PAYLOAD,
      quickWins: [],
    });
    const pesan = (await checkCompleteness(sql, s.id)).map((m) => m.pesan);
    expect(pesan).toContain(MSG_QUICK_WIN_MIN);
  });

  it('checkCompleteness — one quick win satisfies C-5', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await saveDiagnosa(sql, am(), s.id, {
      ...DIAGNOSA_PAYLOAD,
      quickWins: DIAGNOSA_PAYLOAD.quickWins.slice(0, 1),
    });
    const pesan = (await checkCompleteness(sql, s.id)).map((m) => m.pesan);
    expect(pesan).not.toContain(MSG_QUICK_WIN_MIN);
  });

  it('checkCompleteness — flags H-1 when no risks are recorded', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const pesan = (await checkCompleteness(sql, s.id)).map((m) => m.pesan);
    expect(pesan).toContain(MSG_RISK_MIN);
  });

  it('checkCompleteness — one risk satisfies H-1', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveRisks(sql, am(), s.id, [
      { risiko: 'stok kosong', dampak: 'sedang', kemungkinan: 'sedang', mitigasi: 'buffer stok', pic: 'ZZ-AM' },
    ]);
    const pesan = (await checkCompleteness(sql, s.id)).map((m) => m.pesan);
    expect(pesan).not.toContain(MSG_RISK_MIN);
  });

  // E-PILAR-OPSIONAL (2026-09-21) — kedua tes ini dulu mengunci gerbang
  // `PILLAR_MIN`. Gerbangnya dicabut atas ketokan pemilik, jadi keduanya dibalik:
  // yang dikunci sekarang adalah TIDAK adanya temuan E-3..E-10, supaya
  // menghidupkannya kembali diam-diam langsung memerahkan suite.
  it('checkCompleteness — zero Section E pillars does NOT block submit', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const temuan = await checkCompleteness(sql, s.id);
    expect(temuan.map((m) => m.kode)).not.toContain('E-3..E-10');
    expect(temuan.map((m) => m.pesan).join(' ')).not.toContain('pilar Strategi Section E');
  });

  it('checkCompleteness — pillars stay writable and still raise no E-3..E-10 finding', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await savePillars(sql, am(), s.id, [{ jenis: 'tidak_dikerjakan', aksi: 'tanpa reshoot foto di M1' }]);
    const temuan = await checkCompleteness(sql, s.id);
    expect(temuan.map((m) => m.kode)).not.toContain('E-3..E-10');
  });

  it('checkCompleteness — flags C-6 when risiko struktural is empty', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await saveDiagnosa(sql, am(), s.id, { ...DIAGNOSA_PAYLOAD, risikoStruktural: [] });
    const pesan = (await checkCompleteness(sql, s.id)).map((m) => m.pesan);
    expect(pesan).toContain(MSG_RISIKO_STRUKTURAL_REQUIRED);
  });

  it('checkCompleteness — flags C-7 when prasyarat klien is empty', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveChannels(sql, am(), s.id, [SHOPEE]);
    await saveDiagnosa(sql, am(), s.id, { ...DIAGNOSA_PAYLOAD, prasyaratKlien: [] });
    const pesan = (await checkCompleteness(sql, s.id)).map((m) => m.pesan);
    expect(pesan).toContain(MSG_PRASYARAT_KLIEN_REQUIRED);
  });

  it('checkCompleteness — Section C is complete with the seedSubmittable fixture', async () => {
    const { strategiId } = await seedSubmittable();
    const codes = (await checkCompleteness(sql, strategiId)).map((m) => m.kode);
    expect(codes).not.toContain('C-1/Shopee');
    expect(codes).not.toContain('C-3/Shopee');
    expect(codes).not.toContain('C-4/Shopee');
    expect(codes).not.toContain('C-5');
    expect(codes).not.toContain('C-6');
    expect(codes).not.toContain('C-7');
  });
});

// ---------------------------------------------------------------------------
// Section D — D-5, D-6, D-7 and the D-8 status flip (A-08)
// ---------------------------------------------------------------------------
// D-1/D-2/D-4 (`strategi_target`) and D-8/D-9 (`strategi_assumption`) landed with
// A-03 and are covered by the Rule 7 / Rule 8 blocks above. D-3 has no storage at
// all (X-11) and is covered by the `komposisiKontribusi` unit block. What is new
// here is the three header fields plus the flip that fires a notification.
describeDb('Section D — D-5 & D-6 (A-08)', () => {
  it('stores the three horizons and the weekly indicators', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const after = await saveKpi(sql, am(), s.id, {
      definisiBerhasil30: 'listing 7 SKU Pareto selesai',
      definisiBerhasil60: 'CR naik ke 2,8%',
      definisiBerhasil90: 'GMV Rp 460jt',
      leadingIndicator: ['cr', 'jumlah_video', 'roas_min'],
    });
    expect(after.definisiBerhasil30).toBe('listing 7 SKU Pareto selesai');
    expect(after.definisiBerhasil60).toBe('CR naik ke 2,8%');
    expect(after.definisiBerhasil90).toBe('GMV Rp 460jt');
    expect(after.leadingIndicator).toEqual(['cr', 'jumlah_video', 'roas_min']);
  });

  it('normalises blank to null, so "empty" and "unanswered" are one state', async () => {
    // If `''` were stored, the submit gate would have to test for both forever —
    // and the D-5 message would stop being reachable for a whitespace answer.
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const after = await saveKpi(sql, am(), s.id, {
      definisiBerhasil30: '   ',
      definisiBerhasil60: '',
      definisiBerhasil90: 'GMV Rp 460jt',
    });
    expect(after.definisiBerhasil30).toBeNull();
    expect(after.definisiBerhasil60).toBeNull();
    expect((await checkCompleteness(sql, s.id)).map((m) => m.pesan)).toContain(
      MSG_DEFINISI_BERHASIL_REQUIRED,
    );
  });

  it('accepts a partial save — autosave (§7) needs a half-filled Section D storable', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const after = await saveKpi(sql, am(), s.id, { definisiBerhasil30: 'listing selesai' });
    expect(after.definisiBerhasil30).toBe('listing selesai');
    expect(after.definisiBerhasil90).toBeNull();
    expect(after.leadingIndicator).toEqual([]);
  });

  it('refuses more than the D-6 cap, and refuses an unknown indicator', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      saveKpi(sql, am(), s.id, {
        leadingIndicator: ['gmv', 'cr', 'aov', 'roas_min', 'jam_live', 'jumlah_video'],
      }),
    ).rejects.toThrow(MSG_LEADING_INDICATOR_MAX);
    await expect(
      // Outside the D-4 vocabulary the D-6 set is drawn from (X-13).
      saveKpi(sql, am(), s.id, { leadingIndicator: ['jumlah_reels' as never] }),
    ).rejects.toThrow(MSG_INCOMPLETE);
    // A duplicate would burn one of the five slots without watching anything new.
    await expect(
      saveKpi(sql, am(), s.id, { leadingIndicator: ['cr', 'cr'] }),
    ).rejects.toThrow(MSG_INCOMPLETE);
  });

  it('has the cap enforced by the DB too, not only by the domain', async () => {
    // The domain message is for humans; this is what stops a second write path
    // (a future admin script, a fixture) from parking six indicators in the row.
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const enam = JSON.stringify(['gmv', 'cr', 'aov', 'roas_min', 'jam_live', 'jumlah_video']);
    await expect(
      sql`update strategi set leading_indicator = ${enam}::jsonb where id = ${s.id}`,
    ).rejects.toThrow(/ck_strategi_leading_indicator/);
    // Same constraint, other half: membership of the closed set.
    await expect(
      sql`update strategi set leading_indicator = '["jumlah_reels"]'::jsonb where id = ${s.id}`,
    ).rejects.toThrow(/ck_strategi_leading_indicator/);
  });

  it('checkCompleteness flags D-5 and D-6 while they are empty, and clears them once filled', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const kosong = await checkCompleteness(sql, s.id);
    expect(kosong.map((m) => m.kode)).toContain('D-5');
    expect(kosong.map((m) => m.kode)).toContain('D-6');
    expect(kosong.map((m) => m.pesan)).toContain(MSG_LEADING_INDICATOR_REQUIRED);

    await saveKpi(sql, am(), s.id, {
      definisiBerhasil30: 'a',
      definisiBerhasil60: 'b',
      definisiBerhasil90: 'c',
      leadingIndicator: ['cr'],
    });
    const terisi = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(terisi).not.toContain('D-5');
    expect(terisi).not.toContain('D-6');
  });

  it('is complete in the seedSubmittable fixture', async () => {
    const { strategiId } = await seedSubmittable();
    const codes = (await checkCompleteness(sql, strategiId)).map((m) => m.kode);
    expect(codes).not.toContain('D-5');
    expect(codes).not.toContain('D-6');
  });

  it('refuses a non-owner, and refuses a write once the record leaves Draft', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveKpi(sql, otherAm(), strategiId, { leadingIndicator: ['cr'] }),
    ).rejects.toThrow(ForbiddenError);
    await submitStrategi(sql, am(), strategiId);
    await expect(
      saveKpi(sql, am(), strategiId, { leadingIndicator: ['cr'] }),
    ).rejects.toThrow(ConflictError);
  });

  it('carries D-5/D-6 into a revision, but not D-7', async () => {
    // The regression this locks in: `openRevision` INSERT…SELECTs the header, and
    // a column not listed there arrives blank in version n+1. Because D-5/D-6 are
    // submit requirements, that would have turned every revision into a form the
    // AM has to refill — and version 1's tests would all still have passed.
    const { strategiId } = await seedSubmittable();
    await raiseSanggahan(sql, am(), strategiId, {
      alasan: 'floor terlalu tinggi',
      angkaPembanding: '180000000.00',
      targetRealistis: '320000000.00',
    });
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'budget klien tidak cair',
      asumsiGugur: ['A1'],
    });
    expect(v2.definisiBerhasil30).toBe('listing 7 SKU Pareto selesai ditulis ulang');
    expect(v2.definisiBerhasil90).toBe('GMV gabungan menyentuh Rp 460jt');
    expect(v2.leadingIndicator).toEqual(['cr', 'jumlah_video']);

    // D-7 is an ACT, not content: version 2 was never challenged by anyone.
    expect(v2.sanggahanAlasan).toBeNull();
    expect(v2.sanggahanDiajukanOleh).toBeNull();
    // …and version 1 still holds its own, unchanged and readable.
    expect((await getStrategi(sql, am(), strategiId)).sanggahanAlasan).toBe('floor terlalu tinggi');
  });

  it('keeps the D-6 vocabulary identical to the D-4 metric list (X-13)', () => {
    // Two closed sets that can drift apart is the O48/O51 defect class. This is
    // the cheap guard: they are the same array, and this asserts nobody forked it.
    expect([...LEADING_INDICATORS]).toEqual([...TARGET_METRICS]);
    expect(LEADING_INDICATOR_MAX).toBe(5);
  });
});

describeDb('Section D — D-7 Sanggahan Target (Rule 19, A-08)', () => {
  it('records the challenge and notifies Head of Sales + Account leads', async () => {
    const { strategiId } = await seedSubmittable();
    const after = await raiseSanggahan(sql, am(), strategiId, {
      alasan: 'floor Rp 400jt tidak realistis dengan restock 21 hari',
      angkaPembanding: '180000000.00',
      targetRealistis: '320000000.00',
    });
    expect(after.sanggahanAlasan).toContain('tidak realistis');
    // Money stays a STRING end to end (integer minor units, frozen invariant) —
    // the same representation as `targets[].nilaiFloor`, not a second one.
    expect(after.sanggahanAngkaPembanding).toBe('180000000.00');
    expect(after.sanggahanTargetRealistis).toBe('320000000.00');
    expect(after.sanggahanDiajukanOleh).toBe('ZZ-AM');
    expect(after.sanggahanDiajukanPada).not.toBeNull();

    // EMP-0006 is Sales/Sales Head in the Alpha Digital seed → the Head of Sales
    // arm of Rule 19. It can only arrive as an explicit recipient: `notify_emit`
    // resolves leads for ONE division, and that slot is spent on Account.
    const kena = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications
       where entity_id = ${strategiId} and event_type = 'm6a.strategi.sanggahan_target'`;
    expect(kena.map((r) => r.recipient_employee_id)).toContain('EMP-0006');
  });

  it('does NOT touch the floor — that is the whole of Rule 19', async () => {
    const { strategiId } = await seedSubmittable();
    const sebelum = await getStrategi(sql, am(), strategiId);
    const floorSebelum = sebelum.targets.find((t) => t.metric === 'gmv')?.nilaiFloor;

    await raiseSanggahan(sql, am(), strategiId, {
      alasan: 'terlalu tinggi',
      angkaPembanding: '180000000.00',
      // A "realistic" target far BELOW the floor. If a challenge could lower the
      // floor, this is the call that would do it.
      targetRealistis: '150000000.00',
    });

    const sesudah = await getStrategi(sql, am(), strategiId);
    expect(sesudah.targets.find((t) => t.metric === 'gmv')?.nilaiFloor).toBe(floorSebelum);
    // And the stretch is still above the untouched floor, so submit is unaffected.
    expect((await checkCompleteness(sql, strategiId)).map((m) => m.kode)).not.toContain('D-2/Shopee');
  });

  it('refuses a half-filled challenge (all three parts or none)', async () => {
    const { strategiId } = await seedSubmittable();
    for (const payload of [
      { alasan: 'terlalu tinggi', angkaPembanding: '', targetRealistis: '150000000.00' },
      { alasan: '', angkaPembanding: '180000000.00', targetRealistis: '150000000.00' },
      { alasan: 'terlalu tinggi', angkaPembanding: '180000000.00', targetRealistis: '' },
      { alasan: 'terlalu tinggi', angkaPembanding: 'bukan angka', targetRealistis: '1' },
      { alasan: 'terlalu tinggi', angkaPembanding: '-1', targetRealistis: '1' },
    ]) {
      await expect(raiseSanggahan(sql, am(), strategiId, payload)).rejects.toThrow(
        MSG_SANGGAHAN_INCOMPLETE,
      );
    }
    // Nothing was stored by any of the five attempts.
    expect((await getStrategi(sql, am(), strategiId)).sanggahanAlasan).toBeNull();
  });

  it('notifies once — a correction while drafting is not a second event', async () => {
    const { strategiId } = await seedSubmittable();
    const payload = {
      alasan: 'floor terlalu tinggi',
      angkaPembanding: '180000000.00',
      targetRealistis: '320000000.00',
    };
    await raiseSanggahan(sql, am(), strategiId, payload);
    await raiseSanggahan(sql, am(), strategiId, { ...payload, alasan: 'floor terlalu tinggi (revisi)' });

    const n = await sql<{ n: number }[]>`
      select count(*)::int as n from notifications
       where entity_id = ${strategiId} and event_type = 'm6a.strategi.sanggahan_target'`;
    expect(n[0].n).toBe(1);
    // The correction is not lost, though — it is in the audit log.
    const aksi = await sql<{ action: string }[]>`
      select action from audit_log where entity_id = ${strategiId}
        and action in ('raise_sanggahan', 'edit_sanggahan') order by id asc`;
    expect(aksi.map((a) => a.action)).toEqual(['raise_sanggahan', 'edit_sanggahan']);
  });

  it('is optional — an unchallenged Strategi still submits', async () => {
    const { strategiId } = await seedSubmittable();
    const codes = (await checkCompleteness(sql, strategiId)).map((m) => m.kode);
    expect(codes).not.toContain('D-7');
    expect(codes).toEqual([]);
  });

  it('refuses a non-owner', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      raiseSanggahan(sql, otherAm(), strategiId, {
        alasan: 'terlalu tinggi',
        angkaPembanding: '1',
        targetRealistis: '1',
      }),
    ).rejects.toThrow(ForbiddenError);
  });
});

describeDb('Section D — D-8 status flip fires strategi_revisi_disarankan (A-08)', () => {
  it('fires the event on the way into Gugur, to the AM and the Account leads', async () => {
    const { strategiId } = await seedSubmittable();
    const after = await setAssumptionStatus(sql, am(), strategiId, 'A1', 'Gugur');
    expect(after.assumptions.find((a) => a.kode === 'A1')?.status).toBe('Gugur');

    const kena = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications
       where entity_id = ${strategiId} and event_type = 'strategi_revisi_disarankan'`;
    // The AM arrives explicitly (they are not a lead, so `division` can never
    // resolve them). `notifyActor` is false, so an AM flipping their own
    // assumption is not pinged about their own click — here the actor IS the AM,
    // which is exactly the case that would produce a useless self-notification.
    expect(kena.map((r) => r.recipient_employee_id)).not.toContain('ZZ-AM');
  });

  it('notifies the AM when it is the reviewer who flips it', async () => {
    // The realistic path: the SPV learns in a meeting that the client's budget
    // slipped, and the AM is the one who needs to be told to revise.
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    await setAssumptionStatus(sql, spv(), strategiId, 'A1', 'Gugur');

    const kena = await sql<{ recipient_employee_id: string }[]>`
      select recipient_employee_id from notifications
       where entity_id = ${strategiId} and event_type = 'strategi_revisi_disarankan'`;
    expect(kena.map((r) => r.recipient_employee_id)).toContain('ZZ-AM');
  });

  it('is reachable while Aktif — the only moment an assumption actually breaks', async () => {
    // Every other Section-D write is Draft-only. If this one were too, the
    // feature would be unreachable exactly when it is needed: mid-execution.
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    const aktif = await approveStrategi(sql, spv(), strategiId);
    expect(aktif.status).toBe(STRATEGI_AKTIF);

    const after = await setAssumptionStatus(sql, am(), strategiId, 'A2', 'Gugur');
    expect(after.assumptions.find((a) => a.kode === 'A2')?.status).toBe('Gugur');
  });

  it('does not fire on Terverifikasi, and does not fire twice for the same flip', async () => {
    // The SPV does the flipping here, not the AM. With the AM as actor the only
    // recipient (themselves) is filtered out by `notifyActor: false` and the
    // count would be 0 for a reason that has nothing to do with what is being
    // asserted — the count has to be able to reach 1 for "not twice" to mean
    // anything.
    const { strategiId } = await seedSubmittable();
    const jumlah = async (): Promise<number> =>
      (
        await sql<{ n: number }[]>`
          select count(*)::int as n from notifications
           where entity_id = ${strategiId} and event_type = 'strategi_revisi_disarankan'`
      )[0].n;

    await setAssumptionStatus(sql, spv(), strategiId, 'A1', 'Terverifikasi');
    expect(await jumlah()).toBe(0);

    await setAssumptionStatus(sql, spv(), strategiId, 'A1', 'Gugur');
    expect(await jumlah()).toBe(1);
    // Idempotent: re-asserting the status it already has must not ping again.
    await setAssumptionStatus(sql, spv(), strategiId, 'A1', 'Gugur');
    expect(await jumlah()).toBe(1);
  });

  it('does not open a revision by itself — Rule 13 needs a human', async () => {
    // "disarankan" is the whole word. A flip suggests; it never mints version n+1,
    // because Rule 13 requires a trigger, a reason and the broken assumptions.
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    await setAssumptionStatus(sql, am(), strategiId, 'A1', 'Gugur');

    const versi = await sql<{ n: number }[]>`
      select count(*)::int as n from strategi where strategi_induk_id = ${strategiId}`;
    expect(versi[0].n).toBe(0);
    expect((await getStrategi(sql, am(), strategiId)).status).toBe(STRATEGI_AKTIF);
  });

  it('writes the before→after pair to the audit log', async () => {
    const { strategiId } = await seedSubmittable();
    await setAssumptionStatus(sql, am(), strategiId, 'A1', 'Gugur');
    const rows = await sql<{ before_json: unknown; after_json: unknown }[]>`
      select before_json, after_json from audit_log
       where entity_id = ${strategiId} and action = 'set_assumption_status'`;
    expect(rows).toHaveLength(1);
    expect(rows[0].before_json).toMatchObject({ kode: 'A1', status: 'Berlaku' });
    expect(rows[0].after_json).toMatchObject({ kode: 'A1', status: 'Gugur' });
  });

  it('rejects an unknown status and an unknown assumption code', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      setAssumptionStatus(sql, am(), strategiId, 'A1', 'Batal' as never),
    ).rejects.toThrow(MSG_ASSUMPTION_STATUS_INVALID);
    await expect(
      setAssumptionStatus(sql, am(), strategiId, 'TIDAK-ADA', 'Gugur'),
    ).rejects.toThrow(MSG_ASSUMPTION_NOT_FOUND);
  });

  it('refuses an AM who does not own the account', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      setAssumptionStatus(sql, otherAm(), strategiId, 'A1', 'Gugur'),
    ).rejects.toThrow(ForbiddenError);
    // An OD reads everything but writes nothing — a flip is a write.
    await expect(
      setAssumptionStatus(sql, od(), strategiId, 'A1', 'Gugur'),
    ).rejects.toThrow(ForbiddenError);
  });

  it('refuses a flip on an archived and on an expired version (X-17)', async () => {
    // Owner decision 2026-08-11: the server refuses what the UI already hides
    // (`canFlipAsumsi`). Rule 13 — an archived/expired version is history; flipping
    // an assumption to `Gugur` there would fire `strategi_revisi_disarankan` on a
    // version already superseded. Mirrors the `setFieldVisibility` guard.
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'target perlu ditinjau ulang',
      asumsiGugur: ['A1'],
    });
    await submitStrategi(sql, am(), v2.id);
    await approveStrategi(sql, spv(), v2.id);
    expect((await getStrategi(sql, am(), strategiId)).status).toBe(STRATEGI_DIARSIPKAN);
    await expect(
      setAssumptionStatus(sql, am(), strategiId, 'A2', 'Gugur'),
    ).rejects.toThrow(MSG_ASSUMPTION_STATUS_TERKUNCI);

    await expireStrategi(sql, am(), v2.id);
    expect((await getStrategi(sql, am(), v2.id)).status).toBe(STRATEGI_KEDALUWARSA);
    await expect(
      setAssumptionStatus(sql, am(), v2.id, 'A2', 'Gugur'),
    ).rejects.toThrow(MSG_ASSUMPTION_STATUS_TERKUNCI);
  });
});

// ---------------------------------------------------------------------------
// Section E/H narasi — E-1, E-13, H-3, H-4 (A-09a)
// ---------------------------------------------------------------------------
// The rest of E and H are child rows and are covered by the Rule 9 / H-1 blocks
// above. These four are the paragraphs those rows cannot hold.
describeDb('Section E/H narasi (A-09a)', () => {
  it('stores all four, and normalises blank to null', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const after = await saveNarasi(sql, am(), s.id, {
      growthThesis: 'tumbuh dengan konversi dulu',
      urutanEksekusiAlasan: 'listing sebelum budget',
      skenarioMundur: 'geser budget ke TikTok',
      kondisiStopScope: '   ', // whitespace-only -> null, not stored
    });
    expect(after.growthThesis).toBe('tumbuh dengan konversi dulu');
    expect(after.urutanEksekusiAlasan).toBe('listing sebelum budget');
    expect(after.skenarioMundur).toBe('geser budget ke TikTok');
    expect(after.kondisiStopScope).toBeNull();
  });

  it('has the non-blank rule enforced by the DB too, not only by the domain', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(
      sql`update strategi set growth_thesis = '   ' where id = ${s.id}`,
    ).rejects.toThrow(/ck_strategi_narasi_ehi_isi/);
  });

  it('gates E-1, E-13 and H-3 at submit — but never H-4, which is `O`', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const kosong = await checkCompleteness(sql, s.id);
    expect(kosong.map((m) => m.kode)).toEqual(expect.arrayContaining(['E-1', 'E-13', 'H-3']));
    expect(kosong.map((m) => m.pesan)).toEqual(
      expect.arrayContaining([
        MSG_GROWTH_THESIS_REQUIRED,
        MSG_URUTAN_EKSEKUSI_REQUIRED,
        MSG_SKENARIO_MUNDUR_REQUIRED,
      ]),
    );
    // H-4 is optional: it must never appear as a blocker, filled or not.
    expect(kosong.map((m) => m.kode)).not.toContain('H-4');

    await saveNarasi(sql, am(), s.id, {
      growthThesis: 'a',
      urutanEksekusiAlasan: 'b',
      skenarioMundur: 'c',
    });
    const terisi = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    for (const kode of ['E-1', 'E-13', 'H-3', 'H-4']) expect(terisi).not.toContain(kode);
  });

  it('is complete in the seedSubmittable fixture', async () => {
    const { strategiId } = await seedSubmittable();
    expect((await checkCompleteness(sql, strategiId)).map((m) => m.kode)).toEqual([]);
  });

  it('carries all four into a revision — including the optional H-4', async () => {
    // Same regression class the A-08 carry test locks in: `openRevision`
    // INSERT…SELECTs the header, so a column missing from those two lists starts
    // blank in version n+1. H-4 is included on purpose even though it is `O` —
    // it is CONTENT (a standing condition), unlike D-7 which is an ACT.
    const { strategiId } = await seedSubmittable();
    await saveNarasi(sql, am(), strategiId, {
      growthThesis: 'tesis v1',
      urutanEksekusiAlasan: 'urutan v1',
      skenarioMundur: 'mundur v1',
      kondisiStopScope: 'stop kalau margin < 15%',
    });
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'budget klien tidak cair',
      asumsiGugur: ['A1'],
    });
    expect(v2.growthThesis).toBe('tesis v1');
    expect(v2.urutanEksekusiAlasan).toBe('urutan v1');
    expect(v2.skenarioMundur).toBe('mundur v1');
    expect(v2.kondisiStopScope).toBe('stop kalau margin < 15%');
    // …and version 2 is submittable without retyping them.
    expect((await checkCompleteness(sql, v2.id)).map((m) => m.kode)).not.toContain('E-1');
  });

  it('refuses a non-owner, and refuses a write once the record leaves Draft', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveNarasi(sql, otherAm(), strategiId, { growthThesis: 'x' }),
    ).rejects.toThrow(ForbiddenError);
    await submitStrategi(sql, am(), strategiId);
    await expect(
      saveNarasi(sql, am(), strategiId, { growthThesis: 'x' }),
    ).rejects.toThrow(ConflictError);
  });

  it('keeps H-4 out of the audit row — it is hard-internal (§4.1)', async () => {
    // `audit_log` has a different read scope from `strategi`, so copying a
    // hard-internal paragraph into it would widen who can read it. The auditable
    // fact is WHICH fields were answered.
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await saveNarasi(sql, am(), s.id, {
      growthThesis: 'tesis',
      kondisiStopScope: 'RAHASIA-INTERNAL-MARKER',
    });
    const rows = await sql<{ after_json: unknown }[]>`
      select after_json from audit_log
       where entity_id = ${s.id} and action = 'save_narasi'`;
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0].after_json)).not.toContain('RAHASIA-INTERNAL-MARKER');
    expect(rows[0].after_json).toMatchObject({ terisi: ['E-1', 'H-4'] });
  });
});

// ---------------------------------------------------------------------------
// A-09b — Section E-2/E-12, G, H-2, I
// ---------------------------------------------------------------------------

describeDb('Section E-2 prioritas channel (A-09b)', () => {
  it('travels with the channel, and refuses a role outside the three §4 writes', async () => {
    const { strategiId } = await seedSubmittable();
    const d = await getStrategi(sql, am(), strategiId);
    expect(d.channels[0].prioritas).toBe('engine_utama');
    expect(d.channels[0].prioritasAlasan).toContain('mayoritas GMV');

    await expect(
      saveChannels(sql, am(), strategiId, [
        { ...SHOPEE, prioritas: 'engine_cadangan' as never },
      ]),
    ).rejects.toThrow(MSG_PRIORITAS_INVALID);
  });

  it('gates BOTH halves per channel — a role with no reason is half an answer', async () => {
    const { strategiId } = await seedSubmittable();
    await saveChannels(sql, am(), strategiId, [
      { ...SHOPEE, prioritas: 'maintenance', prioritasAlasan: null },
    ]);
    const kurang = await checkCompleteness(sql, strategiId);
    expect(kurang.map((k) => k.kode)).toContain('E-2/Shopee');
  });

  it('survives a Section B save — E-2 is on the channel row, not beside it', async () => {
    const { strategiId } = await seedSubmittable();
    // saveChannels is DELETE-then-INSERT; this is the exact path on which a
    // separate E-2 table would have been silently wiped.
    const after = await saveChannels(sql, am(), strategiId, [
      { ...SHOPEE, pengunjungPerBulan: 999_000 },
    ]);
    expect(after.channels[0].pengunjungPerBulan).toBe(999_000);
    expect(after.channels[0].prioritas).toBe('engine_utama');
  });
});

describeDb('Section E-12 ketergantungan klien (A-09b)', () => {
  it('is a separate list from C-7, and keeps its own consequence', async () => {
    const { strategiId } = await seedSubmittable();
    const d = await getStrategi(sql, am(), strategiId);

    expect(d.ketergantungan).toHaveLength(1);
    expect(d.ketergantungan[0].konsekuensi).toContain('mundur satu minggu');
    // C-7 is untouched by the E-12 write and still holds its own row.
    expect(d.prasyaratKlien).toHaveLength(1);
    expect(d.prasyaratKlien[0].item).toContain('Shopee Ads Manager');
  });

  it('refuses a dependency with no consequence, but does NOT gate an empty list (E-12 retired)', async () => {
    const { strategiId } = await seedSubmittable();
    // Row-shape validation stays: a dependency the AM typed still needs its
    // consequence (the field cited when a target is missed).
    await expect(
      saveKetergantungan(sql, am(), strategiId, [
        { item: 'foto produk', kapan: 'H-7', konsekuensi: '  ' },
      ]),
    ).rejects.toThrow(MSG_KETERGANTUNGAN_INCOMPLETE);

    // But an empty list no longer blocks submit — owner QA 2026-08-20 (Fase 2),
    // DECISIONS.md. `seedSubmittable` seeds one row; clearing it must leave the
    // Strategi submittable.
    await saveKetergantungan(sql, am(), strategiId, []);
    const kurang = await checkCompleteness(sql, strategiId);
    expect(kurang.map((k) => k.kode)).not.toContain('E-12');
  });
});

describeDb('Section G kalender (A-09b)', () => {
  it('stores phases, big dates and both review cadences', async () => {
    const { strategiId } = await seedSubmittable();
    const d = await getStrategi(sql, am(), strategiId);

    expect(d.fase).toHaveLength(2);
    expect(d.fase[0].nama).toContain('Fase 1');
    expect(d.fase[0].kriteriaLulus).toContain('CR Shopee');
    expect(d.tanggalBesar[0].tanggal).toBe('2026-09-09');
    expect(d.reviewKlienFrekuensi).toBe('bulanan');
    expect(d.reviewInternalFrekuensi).toBe('mingguan');
  });

  it('refuses a phase whose window runs backwards', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveKalender(sql, am(), strategiId, {
        fase: [
          {
            nama: 'Fase mundur',
            tanggalMulai: '2026-09-11',
            tanggalAkhir: '2026-08-12',
            tujuan: 'x',
            kriteriaLulus: 'y',
          },
        ],
        tanggalBesar: [],
      }),
    ).rejects.toThrow(MSG_FASE_RENTANG);
  });

  it('gates G-1 at two phases, and G-2/G-3/G-4 individually', async () => {
    const { strategiId } = await seedSubmittable();
    await saveKalender(sql, am(), strategiId, {
      fase: [
        {
          nama: 'Satu-satunya fase',
          tanggalMulai: '2026-08-12',
          tanggalAkhir: '2026-09-11',
          tujuan: 'x',
          kriteriaLulus: 'y',
        },
      ],
      tanggalBesar: [],
    });
    const kodes = (await checkCompleteness(sql, strategiId)).map((k) => k.kode);
    // One phase is not "none" — §4 writes min 2, so it gets its own message.
    expect(kodes).toContain('G-1');
    expect(kodes).toContain('G-2');
    expect(kodes).toContain('G-3');
    expect(kodes).toContain('G-4');
  });

  it('does NOT touch G-0 — Rule 17 keeps the cycle start on its own door', async () => {
    const { strategiId } = await seedSubmittable();
    const before = await getStrategi(sql, am(), strategiId);
    const after = await saveKalender(sql, am(), strategiId, { fase: [], tanggalBesar: [] });
    expect(after.tanggalMulaiSiklus).toBe(before.tanggalMulaiSiklus);
    expect(after.tanggalMulaiSiklus).not.toBeNull();
  });
});

describeDb('Section H-2 trigger revisi (A-09b)', () => {
  it('requires a threshold for exactly the two codes §4 writes with an X', async () => {
    const { strategiId } = await seedSubmittable();

    await expect(
      saveTriggerRevisi(sql, am(), strategiId, [{ kode: 'stok_kosong' }]),
    ).rejects.toThrow(MSG_TRIGGER_AMBANG_REQUIRED);

    // …and REFUSES one on the codes that have none. The equivalence runs both
    // ways so "ganti PIC klien >30" cannot be stored at all.
    await expect(
      saveTriggerRevisi(sql, am(), strategiId, [{ kode: 'ganti_pic_klien', ambang: 30 }]),
    ).rejects.toThrow(MSG_TRIGGER_AMBANG_TERLARANG);

    await expect(
      saveTriggerRevisi(sql, am(), strategiId, [
        { kode: 'pencapaian_di_bawah_target', ambang: 140 },
      ]),
    ).rejects.toThrow(MSG_TRIGGER_AMBANG_INVALID);
  });

  it('refuses an unknown code, a duplicate, and `lainnya` with no explanation', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveTriggerRevisi(sql, am(), strategiId, [{ kode: 'harga naik' as never }]),
    ).rejects.toThrow(MSG_TRIGGER_REVISI_INVALID);

    await expect(
      saveTriggerRevisi(sql, am(), strategiId, [
        { kode: 'ganti_pic_klien' },
        { kode: 'ganti_pic_klien' },
      ]),
    ).rejects.toThrow(MSG_TRIGGER_DUPLICATE);

    await expect(
      saveTriggerRevisi(sql, am(), strategiId, [{ kode: 'lainnya' }]),
    ).rejects.toThrow(MSG_TRIGGER_LAINNYA_CATATAN);

    // `lainnya` MAY repeat — what distinguishes two of them is the note.
    const saved = await saveTriggerRevisi(sql, am(), strategiId, [
      { kode: 'lainnya', catatan: 'Marketplace menutup kategori' },
      { kode: 'lainnya', catatan: 'Pabrik pindah lokasi' },
    ]);
    expect(saved.triggerRevisi).toHaveLength(2);
  });

  it('is enforced by the DB, not only by TS', async () => {
    const { strategiId } = await seedSubmittable();
    // Straight at the table, bypassing the domain entirely: the CHECK has to
    // hold for service-role writes too, or the closed set is a convention.
    await expect(
      sql`insert into strategi_trigger_revisi (strategi_id, kode, created_by)
          values (${strategiId}, 'harga naik', 'ZZ-AM')`,
    ).rejects.toThrow(/ck_strtrg_kode/);
    await expect(
      sql`insert into strategi_trigger_revisi (strategi_id, kode, ambang, created_by)
          values (${strategiId}, 'ganti_pic_klien', 30, 'ZZ-AM')`,
    ).rejects.toThrow(/ck_strtrg_ambang/);
  });

  it('gates an empty H-2 at submit', async () => {
    const { strategiId } = await seedSubmittable();
    await saveTriggerRevisi(sql, am(), strategiId, []);
    const kurang = await checkCompleteness(sql, strategiId);
    expect(kurang.map((k) => k.kode)).toContain('H-2');
  });
});

describeDb('J-3 is the SAME list as H-2 (A-09b)', () => {
  it('refuses a revision trigger this Strategi never declared', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    // The fixture declares pencapaian_di_bawah_target + stok_kosong. This code
    // is in the global vocabulary and still refused — that is the subset rule
    // the DB CHECK structurally cannot express.
    await expect(
      openRevision(sql, am(), strategiId, {
        triggerRevisi: ['ganti_pic_klien'],
        alasanRevisi: 'PIC klien berganti',
        asumsiGugur: ['A1'],
      }),
    ).rejects.toThrow(MSG_TRIGGER_NOT_DECLARED);
  });

  it('refuses a free-text trigger at the DB level, whatever the caller', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      sql`insert into strategi_version
            (strategi_id, versi_no, peristiwa, aktor, trigger_revisi, alasan_revisi,
             asumsi_gugur, created_by)
          values (${strategiId}, 1, 'revisi_dibuka', 'ZZ-AM',
                  '["stok kosong"]'::jsonb, 'alasan', '["A1"]'::jsonb, 'ZZ-AM')`,
    ).rejects.toThrow(/ck_strver_trigger_set/);
  });

  it('carries H-2 into the revision, so the next revision can still cite one', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'stok hero SKU kosong 20 hari',
      asumsiGugur: ['A1'],
    });
    const copied = await getStrategi(sql, am(), v2.id);
    expect(copied.triggerRevisi.map((t) => t.kode).sort()).toEqual([
      'pencapaian_di_bawah_target',
      'stok_kosong',
    ]);
    expect(copied.triggerRevisi.find((t) => t.kode === 'stok_kosong')?.ambang).toBe(14);
  });
});

describeDb('Section I handoff (A-09b)', () => {
  it('keeps I-2, I-3 and I-4 on one key, and carries them into a revision', async () => {
    const { strategiId } = await seedSubmittable();
    const d = await getStrategi(sql, am(), strategiId);

    expect(d.dispatch.map((x) => x.divisi)).toEqual(['Creative', 'Ads']);
    // I-4 rides the I-2 row: a note for a division that receives no Brief has
    // no reader, which is why there is no second table.
    expect(d.dispatch[0].catatan).toContain('tidak ada reshoot');
    expect(d.dispatch[1].catatan).toBeNull();
    expect(d.metrikLaporanKlien).toEqual(['gmv', 'cr', 'roas_min']);

    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'stok hero SKU kosong 20 hari',
      asumsiGugur: ['A1'],
    });
    const copied = await getStrategi(sql, am(), v2.id);
    expect(copied.dispatch.map((x) => x.divisi)).toEqual(['Creative', 'Ads']);
    expect(copied.metrikLaporanKlien).toEqual(['gmv', 'cr', 'roas_min']);
    expect(copied.fase).toHaveLength(2);
    expect(copied.tanggalBesar).toHaveLength(1);
    expect(copied.ketergantungan).toHaveLength(1);
    expect(copied.reviewKlienPic).toBe('ZZ-AM');
  });

  it('refuses an unknown division, a duplicate, and a repeated dispatch position', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveHandoff(sql, am(), strategiId, { dispatch: [{ divisi: 'Finance' as never }] }),
    ).rejects.toThrow(MSG_DISPATCH_INVALID);

    await expect(
      saveHandoff(sql, am(), strategiId, {
        dispatch: [{ divisi: 'Ads', urutan: 1 }, { divisi: 'Ads', urutan: 2 }],
      }),
    ).rejects.toThrow(MSG_DISPATCH_DUPLICATE);

    // "Dispatch order" with two divisions at position 1 is not an order.
    await expect(
      saveHandoff(sql, am(), strategiId, {
        dispatch: [{ divisi: 'Ads', urutan: 1 }, { divisi: 'KOL', urutan: 1 }],
      }),
    ).rejects.toThrow(MSG_DISPATCH_URUTAN_DUPLICATE);
  });

  it('refuses an I-3 metric outside the D-4 vocabulary and dedups the rest', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(
      saveHandoff(sql, am(), strategiId, {
        dispatch: [{ divisi: 'Ads' }],
        metrikLaporanKlien: ['jumlah_komplain' as never],
      }),
    ).rejects.toThrow(MSG_METRIK_LAPORAN_INVALID);

    // I-3 is a SET: "GMV twice" is the same answer as "GMV".
    const saved = await saveHandoff(sql, am(), strategiId, {
      dispatch: [{ divisi: 'Ads' }],
      metrikLaporanKlien: ['gmv', 'gmv', 'cr'],
    });
    expect(saved.metrikLaporanKlien).toEqual(['gmv', 'cr']);
  });

  it('gates I-2 and I-3 at submit', async () => {
    const { strategiId } = await seedSubmittable();
    await saveHandoff(sql, am(), strategiId, { dispatch: [], metrikLaporanKlien: [] });
    const kodes = (await checkCompleteness(sql, strategiId)).map((k) => k.kode);
    expect(kodes).toContain('I-2');
    expect(kodes).toContain('I-3');
  });
});

describeDb('A-09b closed sets do not drift', () => {
  it('keeps D-4, D-6 and I-3 the same list — for now, and I-3 is the one that will leave', async () => {
    // Two lists that CAN diverge is the O48/O51 defect class, so this is the
    // cheapest possible guard while all three are meant to be one.
    //
    // ⚠️ I-3 is EXPECTED to diverge later, and that is a decision, not a bug
    // (X-14, owner 2026-08-08: the monthly client report comes from an HTML
    // generator and most of its metrics are not in CDPS yet). When it does:
    // widen `LAPORAN_METRICS` and DELETE the first assertion below — do NOT
    // widen D-4/D-6 to make it pass. D-4 is what the AM commits to and D-6 is
    // what is watched weekly; neither grows because a report gained a column.
    expect([...LAPORAN_METRICS]).toEqual([...TARGET_METRICS]);
    // D-6 = D-4 has no such exit: X-13 settled it, and D-6 asks for a subset of
    // the metrics D-4 already carries targets for.
    expect([...LEADING_INDICATORS]).toEqual([...TARGET_METRICS]);
  });

  it('keeps H-2 and J-3 the same list, in TS and in the DB', async () => {
    const rows = await sql<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint
       where conname in ('ck_strtrg_kode', 'ck_strver_trigger_set')`;
    expect(rows).toHaveLength(2);
    for (const kode of TRIGGER_REVISI_CODES) {
      for (const r of rows) expect(r.def).toContain(kode);
    }
  });

  it('keeps every quota-bearing division dispatchable (I-2 ⊇ kuota satuan)', async () => {
    // Sampai M16 kedua daftar identik, jadi tes ini menuntut kesamaan persis.
    // Registry divisi memisahkan dua sifat yang ternyata memang berbeda:
    // Store Operation adalah tujuan dispatch Strategi yang sah TAPI belum
    // punya entri `TASK_CATALOG` (daftar pekerjaannya menyusul — DECISIONS.md
    // LT-2), dan menyalakan kuota tanpa entri itu akan meng-crash comparator
    // `normalizeTasks`. Yang benar-benar harus dijaga adalah arah ini: setiap
    // divisi yang punya kuota satuan WAJIB bisa dipilih di I-2, kalau tidak
    // AM tidak punya cara menurunkan kuota itu jadi Brief.
    const dispatch = new Set(DISPATCH_DIVISIONS);
    const takBisaDidispatch = ALLOWED_DIVISIONS.filter((d) => !dispatch.has(d));
    expect(takBisaDidispatch).toEqual([]);
  });

  it('keeps E-2 roles identical in TS and in the DB CHECK', async () => {
    const rows = await sql<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'ck_strchan_prioritas'`;
    expect(rows).toHaveLength(1);
    for (const p of CHANNEL_PRIORITAS) expect(rows[0].def).toContain(p);
  });
});

// ---------------------------------------------------------------------------
// A-10 bagian 2 — the §4.1 visibility overlay (Rule 16)
// ---------------------------------------------------------------------------

describeDb('A-10 — STRG_FIELD_VISIBILITY is seeded from §4.1', () => {
  const vis = (id: string) =>
    sql<{ visibilitas: string; diubah_oleh: string | null; diubah_pada: Date | null }[]>`
      select visibilitas, diubah_oleh, diubah_pada from strategi_field_visibility
       where strategi_id = ${id} order by field_id asc`;

  it('writes one row per roster field, at its §4.1 default', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    const rows = await sql<{ field_id: string; visibilitas: string }[]>`
      select field_id, visibilitas from strategi_field_visibility where strategi_id = ${s.id}`;
    expect(rows).toHaveLength(visibility.STRATEGI_FIELD_ROSTER.length);

    const byField = new Map(rows.map((r) => [r.field_id, r.visibilitas]));
    // One from each §4.1 row, so a map that collapsed to a single tier fails here.
    expect(byField.get('A-10')).toBe(visibility.VISIBILITY_INTERNAL); // hard-internal
    expect(byField.get('A-3')).toBe(visibility.VISIBILITY_INTERNAL); // default internal
    expect(byField.get('D-8')).toBe(visibility.VISIBILITY_SHAREABLE); // shareable by design
    expect(byField.get('B-3.3')).toBe(visibility.VISIBILITY_SHAREABLE); // "all of B"
    expect(byField.get('G-0')).toBe(visibility.VISIBILITY_SHAREABLE); // "all of G"
  });

  it('leaves diubah_oleh / diubah_pada null until a human touches it', async () => {
    // The difference the columns exist to record: "our default" vs "the AM
    // decided this". A seed that stamped itself would erase it.
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    const rows = await vis(s.id);
    expect(rows.every((r) => r.diubah_oleh === null && r.diubah_pada === null)).toBe(true);
  });

  it('ships the overlay inside GET /strategi/{id}, tier and lock included', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    const detail = await getStrategi(sql, am(), s.id);
    const byField = new Map(detail.visibilitas.map((v) => [v.fieldId, v]));
    expect(byField.get('A-10')).toMatchObject({ tier: 'hard_internal', dapatDiubah: false });
    expect(byField.get('A-3')).toMatchObject({ tier: 'default_internal', dapatDiubah: true });
    expect(byField.get('B-3.3')).toMatchObject({ tier: 'default_shareable', dapatDiubah: true });
  });
});

describeDb('A-10 — the toggle (Rule 16(b))', () => {
  it('shares a default-internal field and stamps who did it', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    const rows = await setFieldVisibility(sql, am(), s.id, 'A-3', visibility.VISIBILITY_SHAREABLE);
    const a3 = rows.find((r) => r.fieldId === 'A-3');
    expect(a3).toMatchObject({
      visibilitas: visibility.VISIBILITY_SHAREABLE,
      diubahOleh: 'ZZ-AM',
    });
    expect(a3?.diubahPada).not.toBeNull();
    // …and it comes back on the whole overlay, not just the row that moved.
    expect(rows).toHaveLength(visibility.STRATEGI_FIELD_ROSTER.length);
  });

  it('writes the before→after pair to the audit log', async () => {
    // Rule 16(b) names the audit explicitly. The pair is what answers "who
    // decided the client could see the margin figure", so both halves must
    // name the field — an entry saying only `Bagikan ke Klien` answers nothing.
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    await setFieldVisibility(sql, am(), s.id, 'A-3', visibility.VISIBILITY_SHAREABLE);
    const rows = await sql<{ before_json: unknown; after_json: unknown }[]>`
      select before_json, after_json from audit_log
       where entity_id = ${s.id} and action = 'set_field_visibility'`;
    expect(rows).toHaveLength(1);
    expect(rows[0].before_json).toMatchObject({
      field_id: 'A-3',
      visibilitas: visibility.VISIBILITY_INTERNAL,
    });
    expect(rows[0].after_json).toMatchObject({
      field_id: 'A-3',
      visibilitas: visibility.VISIBILITY_SHAREABLE,
    });
  });

  it('hides a default-shareable field too — the switch runs both ways', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    await setFieldVisibility(sql, am(), s.id, 'B-3.3', visibility.VISIBILITY_INTERNAL);
    expect(await shareableFieldIds(sql, s.id)).not.toContain('B-3.3');
  });

  it('refuses a field ID the form does not have, and a value outside the set', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    await expect(
      setFieldVisibility(sql, am(), s.id, 'K-9', visibility.VISIBILITY_SHAREABLE),
    ).rejects.toThrow(MSG_FIELD_ID_UNKNOWN);
    await expect(setFieldVisibility(sql, am(), s.id, 'A-3', 'Bagikan')).rejects.toThrow(
      MSG_VISIBILITAS_INVALID,
    );
  });

  it('refuses an AM who does not own the Service', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    await expect(
      setFieldVisibility(sql, otherAm(), s.id, 'A-3', visibility.VISIBILITY_SHAREABLE),
    ).rejects.toThrow(ForbiddenError);
  });

  it('is reachable while Aktif — the version the client is actually reading', async () => {
    // Deliberately NOT Draft-only. Rule 16(c) serves the client view from the
    // approved active version, so a Draft-only toggle would make "share one more
    // field with the client" cost a Rule 13 revision: a trigger, a written
    // reason, a broken assumption, and a version number — for a decision that
    // changed nothing about the strategy.
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const rows = await setFieldVisibility(
      sql,
      am(),
      strategiId,
      'H-1',
      visibility.VISIBILITY_SHAREABLE,
    );
    expect(rows.find((r) => r.fieldId === 'H-1')?.visibilitas).toBe(
      visibility.VISIBILITY_SHAREABLE,
    );
  });

  it('refuses an archived and an expired version — that visibility is history', async () => {
    // Rule 13: version n is "immutable, still readable". Its overlay is part of
    // what a client already saw, and editing it rewrites the answer to "what was
    // shared on the day of the dispute".
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'target perlu ditinjau ulang',
      asumsiGugur: ['A1'],
    });
    await submitStrategi(sql, am(), v2.id);
    await approveStrategi(sql, spv(), v2.id);
    expect((await getStrategi(sql, am(), strategiId)).status).toBe(STRATEGI_DIARSIPKAN);
    await expect(
      setFieldVisibility(sql, am(), strategiId, 'A-3', visibility.VISIBILITY_SHAREABLE),
    ).rejects.toThrow(MSG_VISIBILITAS_TERKUNCI);

    await expireStrategi(sql, am(), v2.id);
    expect((await getStrategi(sql, am(), v2.id)).status).toBe(STRATEGI_KEDALUWARSA);
    await expect(
      setFieldVisibility(sql, am(), v2.id, 'A-3', visibility.VISIBILITY_SHAREABLE),
    ).rejects.toThrow(MSG_VISIBILITAS_TERKUNCI);
  });
});

describeDb('A-10 — Rule 16(a): the hard-internal set has no door at all', () => {
  it('refuses the toggle in TypeScript, in BOTH directions', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    for (const id of visibility.hardInternalFieldIds()) {
      await expect(
        setFieldVisibility(sql, am(), s.id, id, visibility.VISIBILITY_SHAREABLE),
      ).rejects.toThrow(MSG_VISIBILITAS_HARD_INTERNAL);
      // Accepting `Internal Saja` would be a harmless no-op that nonetheless
      // writes a visibility DECISION about A-10 into the audit log — and the
      // next reader would reasonably infer the other direction existed too.
      await expect(
        setFieldVisibility(sql, am(), s.id, id, visibility.VISIBILITY_INTERNAL),
      ).rejects.toThrow(MSG_VISIBILITAS_HARD_INTERNAL);
    }
  });

  it('refuses it in the DATABASE too — the wall, not the promise', async () => {
    // §7 calls this a frozen invariant enforced twice. A TS-only guard lets
    // exactly this call through, and the service-role connection is what a
    // migration or a repair script runs as.
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    await expect(
      sql`update strategi_field_visibility set visibilitas = ${visibility.VISIBILITY_SHAREABLE}
           where strategi_id = ${s.id} and field_id = 'A-10'`,
    ).rejects.toThrow(/ck_strfv_hard_internal/);
    await expect(
      sql`update strategi_field_visibility set visibilitas = ${visibility.VISIBILITY_SHAREABLE}
           where strategi_id = ${s.id} and field_id = 'I-4'`,
    ).rejects.toThrow(/ck_strfv_hard_internal/);
  });

  it('keeps them out of shareableFieldIds — the filter A-11 will render through', async () => {
    const s = await createStrategi(sql, am(), await seedService(), HEADER);
    const ids = await shareableFieldIds(sql, s.id);
    for (const id of visibility.hardInternalFieldIds()) expect(ids).not.toContain(id);
    for (const id of visibility.STRATEGI_DEFAULT_INTERNAL) expect(ids).not.toContain(id);
    expect(ids).toContain('D-8');
    expect(ids).toContain('B-3.3');
  });
});

describeDb('A-10 — the frozen invariant does not drift (§7)', () => {
  it('gives ck_strfv_hard_internal exactly the IDs the TS predicate refuses', async () => {
    // Two-directional on purpose. Asserting only "every TS ID appears in the
    // CHECK" would pass a CHECK that also froze a field TypeScript happily lets
    // an AM share — the AM would tick the box, get a 200, and the write would
    // fail at the wall with no BI message anywhere near it.
    const rows = await sql<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'ck_strfv_hard_internal'`;
    expect(rows).toHaveLength(1);
    const inCheck = [...new Set(rows[0].def.match(/[A-J]-\d+(?:\.\d+)?/g) ?? [])].sort();
    expect(inCheck).toEqual(visibility.hardInternalFieldIds().sort());
  });

  it('gives ck_strfv_visibilitas exactly the two §4 values', async () => {
    const rows = await sql<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'ck_strfv_visibilitas'`;
    expect(rows).toHaveLength(1);
    for (const v of visibility.VISIBILITIES) expect(rows[0].def).toContain(v);
    // A third value would mean the DB accepts a visibility the TS union cannot
    // name, and `loadFieldVisibility` would cast it through unchallenged.
    expect(rows[0].def.match(/'[^']+'::/g) ?? []).toHaveLength(visibility.VISIBILITIES.length);
  });
});

describeDb('A-10 — a revision inherits the sharing decisions (Rule 13 + 16(c))', () => {
  it('carries the overlay forward, stamp included', async () => {
    // Resetting to the §4.1 defaults would mean every field the AM chose to
    // share in version n goes dark the moment n+1 is approved — and Rule 16(c)
    // serves the client from the active version, so the client would watch the
    // document get thinner with nobody having decided that.
    const { strategiId } = await seedSubmittable();
    await setFieldVisibility(sql, am(), strategiId, 'A-3', visibility.VISIBILITY_SHAREABLE);
    await setFieldVisibility(sql, am(), strategiId, 'B-3.3', visibility.VISIBILITY_INTERNAL);
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'target perlu ditinjau ulang',
      asumsiGugur: ['A1'],
    });

    const rows = await getStrategi(sql, am(), v2.id);
    const byField = new Map(rows.visibilitas.map((v) => [v.fieldId, v]));
    expect(byField.get('A-3')).toMatchObject({
      visibilitas: visibility.VISIBILITY_SHAREABLE,
      diubahOleh: 'ZZ-AM',
    });
    expect(byField.get('B-3.3')?.visibilitas).toBe(visibility.VISIBILITY_INTERNAL);
    // The untouched rows still arrive, and still arrive unstamped.
    expect(rows.visibilitas).toHaveLength(visibility.STRATEGI_FIELD_ROSTER.length);
    expect(byField.get('D-8')).toMatchObject({
      visibilitas: visibility.VISIBILITY_SHAREABLE,
      diubahOleh: null,
    });
  });
});

describeDb('A-11 — client share link /s/{token} (§7 D20, RA-3, RA-7)', () => {
  async function seedAktif(): Promise<string> {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    return strategiId;
  }

  it('mints a link, renders the active version, and logs every open', async () => {
    const id = await seedAktif();
    const made = await createShareToken(sql, am(), id);
    expect(made.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(made.status).toBe('aktif');

    const view = await resolveShareLink(sql, made.token, { ip: '1.2.3.4', userAgent: 'jest' });
    expect(view.aktif).toBe(true);
    expect(view.versiNo).toBe(1);
    expect(view.sections?.length).toBeGreaterThan(0);

    // §7 access log: one row, pinned to the version actually rendered.
    const log = await sql<{ n: number; versi_no: number }[]>`
      select count(*)::int as n, max(versi_no) as versi_no from strategi_share_access_log`;
    expect(log[0].n).toBe(1);
    expect(log[0].versi_no).toBe(1);
  });

  it('renders ONLY shareable field IDs — never a hard-internal one', async () => {
    const id = await seedAktif();
    const made = await createShareToken(sql, am(), id);
    const view = await resolveShareLink(sql, made.token);
    const shareable = new Set(await shareableFieldIds(sql, id));
    const hard = new Set(visibility.hardInternalFieldIds());
    const rendered = (view.sections ?? []).flatMap((s) => s.fields.map((f) => f.fieldId));
    expect(rendered.length).toBeGreaterThan(0);
    for (const fieldId of rendered) {
      expect(shareable.has(fieldId)).toBe(true);
      expect(hard.has(fieldId)).toBe(false);
    }
  });

  it('drops a section the AM switched to Internal', async () => {
    const id = await seedAktif();
    const made = await createShareToken(sql, am(), id);
    const before = await resolveShareLink(sql, made.token);
    expect(before.sections?.some((s) => s.seksi === 'Target')).toBe(true);

    // Toggle D-2 (the target matrix) off — the same overlay a client is served from.
    await setFieldVisibility(sql, am(), id, 'D-2', visibility.VISIBILITY_INTERNAL);
    const after = await resolveShareLink(sql, made.token);
    expect(after.aktif).toBe(true);
    expect(after.sections?.some((s) => s.seksi === 'Target')).toBe(false);
    for (const s of after.sections ?? []) for (const f of s.fields) expect(f.fieldId).not.toBe('D-2');
  });

  it('rotates: a second mint kills the first, and only one token is Aktif', async () => {
    const id = await seedAktif();
    const first = await createShareToken(sql, am(), id);
    const second = await createShareToken(sql, am(), id);
    expect((await resolveShareLink(sql, first.token)).aktif).toBe(false);
    expect((await resolveShareLink(sql, second.token)).aktif).toBe(true);

    const head = await getStrategi(sql, am(), id);
    const active = await sql<{ n: number }[]>`
      select count(*)::int as n from strategi_share_token
       where contract_id = ${head.contractId} and status = 'Aktif'`;
    expect(active[0].n).toBe(1);
  });

  it('revoke kills the link immediately, and the page goes neutral', async () => {
    const id = await seedAktif();
    const made = await createShareToken(sql, am(), id);
    const status = await revokeShareToken(sql, am(), id);
    expect(status.status).toBe('dicabut');
    expect((await resolveShareLink(sql, made.token)).aktif).toBe(false);
    expect((await getShareLinkStatus(sql, am(), id)).status).toBe('dicabut');
  });

  it('treats an expired token as inactive', async () => {
    const id = await seedAktif();
    const made = await createShareToken(sql, am(), id);
    await sql`update strategi_share_token set tanggal_kedaluwarsa = '2000-01-01' where status = 'Aktif'`;
    expect((await resolveShareLink(sql, made.token)).aktif).toBe(false);
  });

  it('follows the active version across a revision — RA-7: no history in the payload', async () => {
    const id = await seedAktif();
    const made = await createShareToken(sql, am(), id);
    const v2 = await openRevision(sql, am(), id, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'target perlu ditinjau ulang',
      asumsiGugur: ['A1'],
    });
    await submitStrategi(sql, am(), v2.id);
    await approveStrategi(sql, spv(), v2.id);

    // Same token, now pinned to v2. The payload has a single version — no diff,
    // no history field anywhere (RA-7 / X-06).
    const view = await resolveShareLink(sql, made.token);
    expect(view.aktif).toBe(true);
    expect(view.versiNo).toBe(2);
    expect(view).not.toHaveProperty('riwayat');
    expect(view).not.toHaveProperty('versiSebelumnya');
  });

  it('refuses to mint before there is an approved active version', async () => {
    const { strategiId } = await seedSubmittable(); // Draft, never approved
    await expect(createShareToken(sql, am(), strategiId)).rejects.toThrow(MSG_SHARE_NO_ACTIVE_VERSION);
  });

  it('refuses an AM who does not own the account, and an OD (read-only)', async () => {
    const id = await seedAktif();
    await expect(createShareToken(sql, otherAm(), id)).rejects.toThrow(ForbiddenError);
    await expect(createShareToken(sql, od(), id)).rejects.toThrow(ForbiddenError);
    // …but an OD may still read the link's status (read-all).
    expect((await getShareLinkStatus(sql, od(), id)).status).toBe('none');
  });

  it('renders an unknown token as the same neutral inactive page', async () => {
    expect((await resolveShareLink(sql, 'tidak-pernah-ada')).aktif).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// J-4 — auto-diff vs the previous version (§4 J-4)
// ---------------------------------------------------------------------------
describeDb('J-4 — auto-diff vs previous version', () => {
  it('version 1 has no comparison (adaPerbandingan = false)', async () => {
    const { strategiId } = await seedSubmittable();
    const diff = await strategiDiff(sql, am(), strategiId);
    expect(diff.adaPerbandingan).toBe(false);
    expect(diff.versiSebelumnyaId).toBeNull();
    expect(diff.entri).toEqual([]);
  });

  it('summarises scalar + collection changes, and the client filter drops hard-internal rows', async () => {
    const { strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['pencapaian_di_bawah_target'],
      alasanRevisi: 'target perlu ditinjau ulang',
      asumsiGugur: ['A1'],
    });

    // Scalar changes: A-3 margin (default_internal) and A-10 riwayat (hard-internal).
    await saveKonteks(sql, am(), v2.id, {
      ...KONTEKS,
      marginKotorPersen: 30,
      riwayatAgensi: 'cerita agensi lama diganti pada revisi',
    });
    // Collection change: bump the gmv stretch target (D-2, default_shareable).
    await saveTargets(sql, am(), v2.id, [
      { channel: 'Shopee', monthIndex: 1, metric: 'gmv', nilaiFloor: '400000000.00', nilaiStretch: '470000000.00' },
      { channel: 'Shopee', monthIndex: 1, metric: 'cr', nilaiFloor: null, nilaiStretch: '2.80' },
    ]);

    const diff = await strategiDiff(sql, am(), v2.id);
    expect(diff.adaPerbandingan).toBe(true);
    expect(diff.versiNo).toBe(2);
    expect(diff.versiSebelumnyaNo).toBe(1);

    const margin = diff.entri.find((e) => e.label === 'Ruang margin (%)');
    expect(margin).toMatchObject({ jenis: 'skalar', fieldId: 'A-3', seksi: 'A', sebelum: '38', sesudah: '30' });

    const riwayat = diff.entri.find((e) => e.fieldId === 'A-10');
    expect(riwayat?.jenis).toBe('skalar');

    const target = diff.entri.find((e) => e.fieldId === 'D-2');
    expect(target).toMatchObject({ jenis: 'koleksi', diubah: 1 });
    expect((target as { ditambah: string[]; dihapus: string[] }).ditambah).toEqual([]);
    expect((target as { ditambah: string[]; dihapus: string[] }).dihapus).toEqual([]);

    // X-16: the client-facing filter drops hard-internal (A-10) and default-internal
    // (A-3) rows, keeps the default-shareable one (D-2). J-4 is not rendered
    // client-side (RA-7), but the generator must still be able to do this.
    const filtered = clientVisibleDiff(diff);
    expect(filtered.entri.some((e) => e.fieldId === 'A-10')).toBe(false);
    expect(filtered.entri.some((e) => e.fieldId === 'A-3')).toBe(false);
    expect(filtered.entri.some((e) => e.fieldId === 'D-2')).toBe(true);
  });

  it('refuses a reader with no access to the Strategi', async () => {
    const { strategiId } = await seedSubmittable();
    await expect(strategiDiff(sql, otherAm(), strategiId)).rejects.toThrow(ForbiddenError);
  });
});

// ---------------------------------------------------------------------------
// RAB-09 — getStrategiPrefill (Interview → Strategi bridge)
// ---------------------------------------------------------------------------

/** A scored + completed interview for `clientId`, with two mapped answers. */
async function seedScoredInterview(clientId: string): Promise<{ interviewId: string; verdict: string }> {
  // interview.am_pengisi_id has an FK to employees (clients/services do not), so
  // the AM must be a real row here.
  await sql`
    insert into employees (employee_id, nama, email, divisi, jabatan)
    values ('ZZ-AM', 'ZZ AM', 'zz-am@example.test', 'Account', 'Account Manager')
    on conflict (employee_id) do nothing`;
  const detail = await interview.createInterview(sql, am(), { clientId });
  await interview.saveAnswers(sql, am(), detail.interview.id, [
    // B2-8 (gross margin) → Strategi A-3; B6-2 (verbatim) → A-9.
    { section: 'B2', fieldKey: 'B2-8', nilaiAngka: 55 },
    { section: 'B6', fieldKey: 'B6-2', nilaiTeks: 'kejar omzet 3x dalam 3 bulan' },
  ]);
  const input: iv.KualifikasiInput = {
    marginBersih: 40,
    marginBersihSumber: iv.SUMBER_ANGKA.KlienHitung,
    aov: 20_000_000n,
    ruangHarga: iv.RUANG_HARGA.MasihAdaRuang,
    modelBisnis: iv.MODEL_BISNIS.BrandOwner,
    kesanggupanLonjakan: iv.KESANGGUPAN_LONJAKAN.Sanggup,
    siklusBeliUlang: iv.SIKLUS_BELI_ULANG.HabisPakai,
    pembedaProduk: iv.PEMBEDA_PRODUK.PembedaJelas,
    skuSiap: 40,
    penangananChat: iv.PENANGANAN_CHAT.TimKhusus,
    kecepatanApproval: iv.KECEPATAN_APPROVAL.SatuOrangJelas,
    kesiapanAkses: iv.KESIAPAN_AKSES.Penuh,
    omzet: 100_000_000n,
    targetOmzet: 200_000_000n,
    dayaTahanBudget: iv.DAYA_TAHAN_BUDGET.Enam,
  };
  const k = await interview.scoreInterview(sql, am(), detail.interview.id, input);
  // Fixture: mark the interview complete (sm_transition drives this in prod; a
  // raw update is the seedService-style test shortcut, same as inserting a
  // service row directly). Completion is what unlocks the Blok D handoff.
  await sql`update interview set status = 'Selesai' where id = ${detail.interview.id}`;
  return { interviewId: detail.interview.id, verdict: k.verdictKualifikasi };
}

describeDb('getStrategiPrefill — Interview → Strategi bridge (RAB-09)', () => {
  it('returns the verdict handoff + mapped suggestions from the completed interview', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId, verdict } = await seedScoredInterview(clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    const prefill = await getStrategiPrefill(sql, am(), s.id);
    expect(prefill).not.toBeNull();
    expect(prefill!.interviewId).toBe(interviewId);
    expect(prefill!.verdict).toBe(verdict);
    expect(prefill!.unlocked).toBe(true);
    // Flags come from the ONE core rule, not a second copy.
    expect(prefill!.flags).toEqual(iv.handoffKeStrategi(verdict as iv.Verdict).flags);

    const a3 = prefill!.items.find((i) => i.strategiField === 'A-3');
    expect(a3?.interviewField).toBe('B2-8');
    expect(a3?.nilai).toBe('55');
    expect(a3?.catatan).toBe('margin KOTOR (not net)');
    const a9 = prefill!.items.find((i) => i.strategiField === 'A-9');
    expect(a9?.nilai).toBe('kejar omzet 3x dalam 3 bulan');
    // No mapped suggestion ever targets a Section B numeric baseline.
    for (const item of prefill!.items) {
      expect(['B-1', 'B-2', 'B-3', 'B-4', 'B-5', 'B-6', 'B-7', 'B-8']).not.toContain(item.strategiField);
    }
  });

  it('returns null when the client has no completed interview', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    expect(await getStrategiPrefill(sql, am(), s.id)).toBeNull();
  });

  it('refuses a non-owner AM (same read gate as getStrategi)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(getStrategiPrefill(sql, otherAm(), s.id)).rejects.toThrow(ForbiddenError);
  });

  // §3.A (owner QA 2026-08-20) — the six Section A descriptive fields are now
  // captured in the Interview form (interview-fields.ts), so the bridge surfaces
  // them mapped to A-1/A-5/A-8/A-10/A-12/A-14. This is the prerequisite that made
  // "Section A → Interview" possible: before it, these keys were never collected.
  it('surfaces the captured Section A fields, with A-1 carrying BOTH brand (B2-1) and client kategori', async () => {
    const serviceId = await seedService(); // client kategori = 'Home Living'
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    // Capture the moved Section A fields on that same interview.
    await interview.saveAnswers(sql, am(), interviewId, [
      { section: 'B2', fieldKey: 'B2-1', nilaiTeks: 'AlphaGlow' },
      { section: 'B3', fieldKey: 'B3-1', nilaiTeks: 'awet\ngaransi\nharga jujur' },
      { section: 'B1', fieldKey: 'B1-8', nilaiTeks: 'Bandung' },
      { section: 'B1', fieldKey: 'B1-9', nilaiTeks: 'agensi lama fokus iklan, listing tak pernah dibenahi' },
      { section: 'B7', fieldKey: 'B7-1', nilaiTeks: 'foto produk, sampel, budget iklan' },
      { section: 'B7', fieldKey: 'B7-5', nilaiTeks: 'Owner (Rani), approve sendiri, eskalasi ke owner' },
    ]);
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const prefill = await getStrategiPrefill(sql, am(), s.id);
    const by = (f: string) => prefill!.items.find((i) => i.strategiField === f);
    // A-1 now rides two items: brand from B2-1, kategori from the client record.
    const brand = prefill!.items.find((i) => i.strategiField === 'A-1' && i.interviewField === 'B2-1');
    const kategori = prefill!.items.find((i) => i.strategiField === 'A-1' && i.interviewField === 'klien.kategori');
    expect(brand?.nilai).toBe('AlphaGlow');
    expect(kategori?.nilai).toBe('Home Living');
    expect(by('A-5')?.nilai).toContain('garansi');
    expect(by('A-8')?.nilai).toBe('Bandung');
    expect(by('A-10')?.nilai).toContain('listing');
    expect(by('A-14')?.nilai).toContain('sampel');
    expect(by('A-12')?.nilai).toContain('Rani');
  });

  it('always offers clients.kategori as an A-1 item (its own line, even with no B2-1)', async () => {
    const serviceId = await seedService(); // client kategori = 'Home Living'
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    await seedScoredInterview(clientId); // seeds B2-8/B6-2 only, no B2-1
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const prefill = await getStrategiPrefill(sql, am(), s.id);
    const kategori = prefill!.items.find(
      (i) => i.strategiField === 'A-1' && i.interviewField === 'klien.kategori',
    );
    expect(kategori?.nilai).toBe('Home Living');
    // No B2-1 answered → no brand A-1 item.
    expect(prefill!.items.some((i) => i.strategiField === 'A-1' && i.interviewField === 'B2-1')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// RAB-11 / RAB-12 — getBaselinePrefill (riset awal baseline → Section B)
// ---------------------------------------------------------------------------

/**
 * Seeds riset-awal analysis rows for `interviewId` (already created + Selesai by
 * `seedScoredInterview`): a scored TikTok Shop store with a <3-month window and a
 * gmv_mix, plus a Shopee manual entry. Returns the platform ids.
 */
async function seedRisetAwalBaseline(
  interviewId: string,
  clientId: string,
  /** Overrides for the TikTok payload blocks — used to stand in for the payload
   *  B1 will produce. A row here is IMMUTABLE by trigger (house rule #3), so a
   *  variant has to be seeded at insert time, never UPDATEd afterwards. */
  overrides?: {
    iklan?: {
      belanja?: number;
      roas?: number;
      setara_persen_gmv?: number;
      jumlah_kampanye?: number;
      tipe_materi?: string[];
    };
  },
): Promise<{ tiktokId: number; shopeeId: number }> {
  // The analysis + provenance children FK to interview_riset_awal (the M6A step).
  await sql`
    insert into interview_riset_awal (interview_id, dimulai_oleh)
    values (${interviewId}, 'ZZ-AM')
    on conflict (interview_id) do nothing`;

  const tt = await sql<{ id: number }[]>`
    insert into client_platforms (client_id, platform, store_link, active, created_by)
    values (${clientId}, 'TikTok Shop', 'https://tt.example', true, 'ZZ-AM') returning id`;
  const tiktokId = Number(tt[0].id);
  const sh = await sql<{ id: number }[]>`
    insert into client_platforms (client_id, platform, store_link, active, created_by)
    values (${clientId}, 'Shopee', 'https://sh.example', true, 'ZZ-AM') returning id`;
  const shopeeId = Number(sh[0].id);

  // TikTok Shop: analisa_penuh, scored, a 2-month (kurang) window, gmv_mix present.
  const ttPayload = {
    schema: 'cdps.baseline.tiktok.v1',
    gmv_baseline: {
      median_6m: 95_000_000,
      runrate_3m: 96_000_000,
      bulan_terisi: 2,
      cakupan_riwayat: 'kurang',
      riwayat: [
        { bulan: '2026-07', label: 'Jul 2026', gmv: 90_000_000, order: 900, tanda: 'normal' },
        { bulan: '2026-08', label: 'Agu 2026', gmv: 100_000_000, order: 1000, tanda: 'normal' },
      ],
    },
    // RAB-12: attribution WITHIN the platform — must never become a channel.
    gmv_mix: {
      video_afiliasi: 15_000_000,
      live_afiliasi: 0,
      video_toko: 12_000_000,
      live_toko: 0,
      kartu_produk_dan_lain: 73_000_000,
    },
    // B3 §4.4 — the blocks the payload ALWAYS carried and Section B never read.
    // `produk.sku_pareto_80` / `.sku_slow_moving` / `iklan.jumlah_kampanye` /
    // `iklan.tipe_materi` are DELIBERATELY absent here: B1 (built in parallel) is
    // what adds them to `buildPayload`, and until it lands they must arrive as
    // `null`, not `0`. The test below pins exactly that.
    klien: { periode_referensi: 'Agu 2026' },
    toko: {
      aov: 100_000,
      gmv: 100_000_000,
      refund_rate: 0.0412,
      pengunjung: 520_000,
      konversi: 0.0537,
    },
    produk: {
      sku_total: 120,
      sku_ada_penjualan: 44,
      top_sku: [{ nama: 'Serum A', gmv: 25_000_000, klik: 3_400, ctor: 0.081 }],
    },
    afiliasi: {
      kreator_posting: 37,
      gmv: 15_000_000,
      sampel_terkirim: 60,
      top_kreator: [{ nama: 'kreator.satu', gmv: 8_000_000 }],
    },
    video: {
      toko: { aktif: 40, diposting_periode: 31, vv: 900_000, gmv: 12_000_000 },
      afiliasi: { aktif: 88, vv: 2_100_000, gmv: 15_000_000 },
    },
    live: { toko: { jam: 62.5, gmv: 0 } },
    iklan: overrides?.iklan ?? { belanja: 8_000_000, roas: 3.5, setara_persen_gmv: 0.2881 },
  };
  await sql`
    insert into riset_awal_analisa
      (interview_id, client_platform_id, platform, metode_baseline, payload,
       kondisi_toko, skor, benchmark_versi, parser_versi, cakupan_riwayat, created_by)
    values
      (${interviewId}, ${tiktokId}, 'TikTok Shop', 'analisa_penuh', ${sql.json(ttPayload)},
       'mesin_sebagian', 70, 1, 'cdps-baseline-v1', 'kurang', 'ZZ-AM')`;
  await sql`
    insert into riset_awal_sumber_berkas
      (interview_id, platform, nama_berkas, sha256, ukuran_bytes, tipe_terdeteksi, tanggal_ambil, created_by)
    values
      (${interviewId}, 'TikTok Shop', 'toko-agustus.xlsx', ${'a'.repeat(64)}, 2048, 'shop_tt', '2026-08-18', 'ZZ-AM')`;

  // Shopee: manual — belum_dapat_diukur, null score, no gmv_mix.
  await sql`
    insert into riset_awal_analisa
      (interview_id, client_platform_id, platform, metode_baseline, payload,
       kondisi_toko, skor, cakupan_riwayat, created_by)
    values
      (${interviewId}, ${shopeeId}, 'Shopee', 'manual',
       ${sql.json({ schema: 'cdps.baseline.manual.v1', manual: { gmv_bulan: 5_000_000 } })},
       'belum_dapat_diukur', null, null, 'ZZ-AM')`;

  return { tiktokId, shopeeId };
}

describeDb('getBaselinePrefill — riset awal baseline → Section B (RAB-11/RAB-12)', () => {
  it('proposes one channel suggestion per analysed platform, with provenance + months', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId, shopeeId } = await seedRisetAwalBaseline(interviewId, clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    const prefill = await getBaselinePrefill(sql, am(), s.id);
    expect(prefill).not.toBeNull();
    expect(prefill!.interviewId).toBe(interviewId);
    // One suggestion per analysed platform — never per gmv_mix category (RAB-12).
    expect(prefill!.channels).toHaveLength(2);

    const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
    expect(tt.channel).toBe('TikTok Shop');
    expect(tt.metodeBaseline).toBe('analisa_penuh');
    expect(tt.periodeBaselineBulan).toBe(2);
    expect(tt.cakupanRiwayat).toBe('kurang');
    // RAB-11 DoD surfaced to the UI: <3-month window ⇒ reason required.
    expect(tt.alasanPeriodePendekWajib).toBe(true);
    // Provenance (Rule 5) composed from the uploaded source file.
    expect(tt.sumberData).toContain('toko-agustus.xlsx');
    expect(tt.tanggalAmbilData).toBe('2026-08-18');
    // Per-month rows come straight from gmv_baseline.riwayat (gmv + orders only).
    expect(tt.baselineBulan).toHaveLength(2);
    expect(tt.baselineBulan[1].gmv).toBe('100000000');
    expect(tt.baselineBulan[1].jumlahPesanan).toBe(1000);
    expect(tt.baselineBulan[1].label).toBe('Agu 2026');
    // Aggregate figures offered at channel level, not fabricated per month.
    expect(tt.roas).toBe(3.5);
    expect(tt.adSpend).toBe('8000000');
    expect(tt.aov).toBe('100000');

    const sh = prefill!.channels.find((c) => c.clientPlatformId === shopeeId)!;
    expect(sh.channel).toBe('Shopee');
    expect(sh.metodeBaseline).toBe('manual');
    expect(sh.gmvMix).toBeNull();
  });

  it('carries gmv_mix as a rincian INSIDE the TikTok Shop channel, never as a channel (RAB-12)', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    await seedRisetAwalBaseline(interviewId, clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    const prefill = await getBaselinePrefill(sql, am(), s.id);
    const tt = prefill!.channels.find((c) => c.channel === 'TikTok Shop')!;
    expect(tt.gmvMix).not.toBeNull();
    expect(tt.gmvMix!.videoAfiliasi).toBe(15_000_000);
    expect(tt.gmvMix!.kartuProdukDanLain).toBe(73_000_000);
    // No channel is one of the gmv_mix categories — the mix stays a rincian.
    const mixNames = ['video_afiliasi', 'live_afiliasi', 'video_toko', 'live_toko', 'kartu_produk_dan_lain'];
    for (const c of prefill!.channels) {
      expect(mixNames).not.toContain(c.channel);
      expect(mixNames).not.toContain(c.platform.toLowerCase().replace(/ /g, '_'));
    }
    // Every channel maps onto the real D1 taxonomy.
    for (const c of prefill!.channels) {
      expect(['Shopee', 'TikTok Shop', 'Tokopedia', 'Lazada', 'Website', 'Lainnya']).toContain(c.channel);
    }
  });

  it('G3-07: baselineBulan comes from pdt_fact_shop_daily once a channel has verified PDT batches — payload riwayat is IGNORED for that channel, but a channel with zero PDT batches still falls back to it', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    // Two verified PDT batches for TikTok Shop (basis 'net', Rule 15) — DELIBERATELY
    // a different window (Jun/Jul) and different GMV than the payload's riwayat
    // (Jul/Agu, gmv 90jt/100jt) so a pass-through bug (still reading the payload)
    // would be caught by the assertions below, not silently coincide.
    const batchJun = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-06-01', '2026-06-30', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;
    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan)
      values (${tiktokId}, '2026-06-15', 'net', 'tiktok', ${batchJun[0].id}, 1, '40000000.00', 400),
             (${tiktokId}, '2026-07-15', 'net', 'tiktok', ${batchJul[0].id}, 1, '50000000.00', 500)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      // B1-IKLAN-PER-BULAN: `adSpend`/`roas`/`acos` ikut dibawa tiap baris.
      // Fixture ini nol baris `pdt_fact_ads`, jadi ketiganya `null` — BUKAN `0`.
      // Toko yang tidak beriklan tidak boleh tampak "beriklan Rp0".
      // B1-BATAL-TIKTOK: `persenBatal` aturan yang sama — fixture ini nol baris
      // ber-`pesanan_dibatalkan`, jadi `null`, bukan "0% batal".
      expect(tt.baselineBulan).toEqual([
        { monthIndex: 1, label: 'Jun 2026', gmv: '40000000', jumlahPesanan: 400, adSpend: null, roas: null, acos: null, persenBatal: null },
        { monthIndex: 2, label: 'Jul 2026', gmv: '50000000', jumlahPesanan: 500, adSpend: null, roas: null, acos: null, persenBatal: null },
      ]);

      // Shopee has zero PDT batches — untouched, still falls back to its own
      // payload-derived history (empty here: the manual Shopee fixture carries no
      // gmv_baseline.riwayat at all).
      const sh = prefill!.channels.find((c) => c.channel === 'Shopee')!;
      expect(sh.baselineBulan).toEqual([]);
    } finally {
      // Clean up before the shared afterEach deletes client_platforms (FK, no cascade).
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  // B1-IKLAN-PER-BULAN (`docs/DECISIONS.md` 2026-09-20) — QA pemilik atas PDT
  // TikTok Shop: "B-1 % Batal / Ad Spend / ROAS / ACOS — apa bisa diisi dari
  // PDT?". Tiga dari empat bisa, dan datanya sudah lengkap sejak batch pertama
  // (produksi: 2.093 baris `pdt_fact_ads`, Rp6.540.940). Yang kurang cuma
  // pembacanya: `BaselineMonthSuggestion` hanya membawa gmv + jumlahPesanan.
  it('B1-IKLAN-PER-BULAN: adSpend/roas/acos dihitung PER BULAN dari pdt_fact_ads — bukan agregat bulan acuan yang disalin ke semua baris', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batch = async (mulai: string, selesai: string) =>
      (await sql<{ id: number }[]>`
        insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
          status, parser_versi, retensi_sampai, dibuat_oleh)
        values (${clientId}, ${tiktokId}, 'tiktok', ${mulai}::date, ${selesai}::date, 'verified',
                ${pdtCore.PDT_PARSER_VERSI}, '2099-01-01', 'ZZ-AM')
        returning id`)[0].id;
    const batchJun = await batch('2026-06-01', '2026-06-30');
    const batchJul = await batch('2026-07-01', '2026-07-31');

    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan)
      values (${tiktokId}, '2026-06-15', 'net', 'tiktok', ${batchJun}, ${pdtCore.PDT_PARSER_VERSI}, '40000000.00', 400),
             (${tiktokId}, '2026-07-15', 'net', 'tiktok', ${batchJul}, ${pdtCore.PDT_PARSER_VERSI}, '50000000.00', 500)`;

    // Dua bulan dengan angka iklan yang SENGAJA berbeda jauh — kalau kode
    // menyalin agregat bulan acuan ke setiap baris, kedua baris akan kembar
    // dan tes ini merah.
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi, biaya, gmv, tujuan)
      values (${tiktokId}, 'tt_ads_product', 'K-JUN-1', '2026-06-01'::date, ${batchJun}, ${pdtCore.PDT_PARSER_VERSI}, 1000000, 4000000, 'lower'),
             (${tiktokId}, 'tt_ads_product', 'K-JUN-2', '2026-06-01'::date, ${batchJun}, ${pdtCore.PDT_PARSER_VERSI}, 1000000, 4000000, 'lower'),
             (${tiktokId}, 'tt_ads_product', 'K-JUL-1', '2026-07-01'::date, ${batchJul}, ${pdtCore.PDT_PARSER_VERSI}, 5000000, 10000000, 'lower')`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;

      // Juni: biaya 2jt, gmv 8jt ⇒ ROAS 4,00 · ACOS 25,00%
      expect(tt.baselineBulan[0]).toMatchObject({ label: 'Jun 2026', adSpend: '2000000', roas: 4, acos: 25 });
      // Juli: biaya 5jt, gmv 10jt ⇒ ROAS 2,00 · ACOS 50,00%
      expect(tt.baselineBulan[1]).toMatchObject({ label: 'Jul 2026', adSpend: '5000000', roas: 2, acos: 50 });

      // ACOS adalah kebalikan ROAS dihitung dari Σ yang SAMA — keduanya tidak
      // akan pernah saling bertentangan.
      for (const m of tt.baselineBulan) {
        expect(Math.round((m.roas! * m.acos!) * 100) / 100).toBe(100);
      }
    } finally {
      await sql`delete from pdt_fact_ads where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('B1-BATAL-TIKTOK: persenBatal PER BULAN dari pesanan_dibatalkan ÷ pesanan_penyebut_batal — penyebutnya BUKAN kolom `pesanan`', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batch = async (mulai: string, selesai: string) =>
      (await sql<{ id: number }[]>`
        insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
          status, parser_versi, retensi_sampai, dibuat_oleh)
        values (${clientId}, ${tiktokId}, 'tiktok', ${mulai}::date, ${selesai}::date, 'verified',
                ${pdtCore.PDT_PARSER_VERSI}, '2099-01-01', 'ZZ-AM')
        returning id`)[0].id;
    const batchJun = await batch('2026-06-01', '2026-06-30');
    const batchJul = await batch('2026-07-01', '2026-07-31');

    // Kolom `pesanan` SENGAJA dibuat jauh berbeda dari `pesanan_penyebut_batal`
    // — persis seperti berkas asli (Shop Analytics 143 vs tt_orders 169). Kalau
    // pembaca memakai `pesanan` sebagai penyebut, kedua angka di bawah meleset.
    //
    // Juni: dua hari, 50+50 = 100 pesanan versi tt_orders, 10+5 = 15 batal ⇒ 15,00%
    // Juli: satu hari, 169 pesanan, 50 batal ⇒ 29,59% (komposisi berkas produksi)
    await sql`
      insert into pdt_fact_shop_daily
        (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan,
         pesanan_dibatalkan, pesanan_penyebut_batal)
      values (${tiktokId}, '2026-06-15', 'net', 'tiktok', ${batchJun}, ${pdtCore.PDT_PARSER_VERSI}, '20000000.00', 900, 10, 50),
             (${tiktokId}, '2026-06-16', 'net', 'tiktok', ${batchJun}, ${pdtCore.PDT_PARSER_VERSI}, '20000000.00', 900,  5, 50),
             (${tiktokId}, '2026-07-15', 'net', 'tiktok', ${batchJul}, ${pdtCore.PDT_PARSER_VERSI}, '50000000.00', 143, 50, 169)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;

      // Rasio-dari-jumlah: (10+5) ÷ (50+50), BUKAN rata-rata 20% dan 10%.
      expect(tt.baselineBulan[0]).toMatchObject({ label: 'Jun 2026', persenBatal: 15 });
      // 50/169 = 29,585…% ⇒ 29,59. Dengan `pesanan` (143) sebagai penyebut ia
      // akan berbunyi 34,97 — angka yang salah dan itulah yang dicegah kolom baru.
      expect(tt.baselineBulan[1]).toMatchObject({ label: 'Jul 2026', persenBatal: 29.59 });
    } finally {
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('B1-BATAL-TIKTOK sisi SHOPEE: % batal dibaca dari basis `dibuat` walau GMV B-1 dari `siap_dikirim`, dan penyebutnya jatuh balik ke kolom `pesanan`', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { shopeeId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = (
      await sql<{ id: number }[]>`
        insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
          status, parser_versi, retensi_sampai, dibuat_oleh)
        values (${clientId}, ${shopeeId}, 'shopee', '2026-07-01', '2026-07-31', 'verified',
                ${pdtCore.PDT_PARSER_VERSI}, '2099-01-01', 'ZZ-AM')
        returning id`
    )[0].id;

    // DUA basis dari SATU berkas (Rule 16), dengan angka yang sengaja berbeda:
    //   siap_dikirim — sumber GMV/pesanan B-1 (200 pesanan)
    //   dibuat       — sumber % batal (250 pesanan, 25 batal ⇒ 10,00%)
    // `pesanan_penyebut_batal` NULL di kedua baris: Shopee membaca pembilang dan
    // penyebut dari sheet yang SAMA, jadi `coalesce(...)` jatuh ke `pesanan`.
    // Kalau pembaca keliru memakai basis `siap_dikirim`, hasilnya 25/200 = 12,5%.
    await sql`
      insert into pdt_fact_shop_daily
        (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan,
         pesanan_dibatalkan, pesanan_penyebut_batal)
      values (${shopeeId}, '2026-07-15', 'siap_dikirim', 'shopee', ${batchJul}, ${pdtCore.PDT_PARSER_VERSI}, '80000000.00', 200, 25, null),
             (${shopeeId}, '2026-07-15', 'dibuat',       'shopee', ${batchJul}, ${pdtCore.PDT_PARSER_VERSI}, '90000000.00', 250, 25, null)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const sh = prefill!.channels.find((c) => c.clientPlatformId === shopeeId)!;

      // GMV/pesanan tetap `siap_dikirim` — tidak ikut pindah basis.
      expect(sh.baselineBulan[0]).toMatchObject({ label: 'Jul 2026', gmv: '80000000', jumlahPesanan: 200 });
      // % batal dari `dibuat`: 25/250 = 10,00% (bukan 25/200 = 12,5%).
      expect(sh.baselineBulan[0].persenBatal).toBe(10);
    } finally {
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${shopeeId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${shopeeId}`;
    }
  });

  it('B1-BATAL-TIKTOK: bulan tanpa satu pun pesanan_dibatalkan ⇒ persenBatal null, BUKAN 0% (absen ≠ nol)', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batch = async (mulai: string, selesai: string) =>
      (await sql<{ id: number }[]>`
        insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
          status, parser_versi, retensi_sampai, dibuat_oleh)
        values (${clientId}, ${tiktokId}, 'tiktok', ${mulai}::date, ${selesai}::date, 'verified',
                ${pdtCore.PDT_PARSER_VERSI}, '2099-01-01', 'ZZ-AM')
        returning id`)[0].id;
    const batchJun = await batch('2026-06-01', '2026-06-30');
    const batchJul = await batch('2026-07-01', '2026-07-31');

    await sql`
      insert into pdt_fact_shop_daily
        (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan,
         pesanan_dibatalkan, pesanan_penyebut_batal)
      values (${tiktokId}, '2026-06-15', 'net', 'tiktok', ${batchJun}, ${pdtCore.PDT_PARSER_VERSI}, '20000000.00', 900, null, null),
             (${tiktokId}, '2026-07-15', 'net', 'tiktok', ${batchJul}, ${pdtCore.PDT_PARSER_VERSI}, '50000000.00', 143,    0,  169)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;

      // Juni: kolomnya tidak pernah terbaca ⇒ `null`. Toko ini TIDAK "0% batal".
      expect(tt.baselineBulan[0]).toMatchObject({ label: 'Jun 2026', persenBatal: null });
      // Juli: nol batal yang SUNGGUHAN diketahui ⇒ 0, bukan null.
      expect(tt.baselineBulan[1]).toMatchObject({ label: 'Jul 2026', persenBatal: 0 });
    } finally {
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('G3-02 (G3-REFERENCE-PERIODE opsi B): refund/pengunjung/CR are sourced from pdt_fact_shop_daily for the LATEST verified period when the AM has not declared one yet', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJun = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-06-01', '2026-06-30', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;
    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;
    // June: 10jt GMV, 500rb refund, 1000 pengunjung, 80 pesanan (CR 8%).
    // July (the LATEST verified period — must win over June by default): 20jt
    // GMV, 1jt refund (5%), 2000 pengunjung, 200 pesanan (CR 10%).
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, refund)
      values (${tiktokId}, '2026-06-15', 'net', 'tiktok', ${batchJun[0].id}, 1, '10000000.00', 80, 1000, '500000.00'),
             (${tiktokId}, '2026-07-15', 'net', 'tiktok', ${batchJul[0].id}, 1, '20000000.00', 200, 2000, '1000000.00')`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      expect(tt.periodeReferensiPdtSaran).toBe('2026-07-01');
      expect(tt.periodeReferensiPdtOpsi).toEqual(['2026-06-01', '2026-07-01']);
      expect(tt.periodeReferensi).toBe('Jul 2026');
      expect(tt.refundRatePersen).toBe(5);
      expect(tt.pengunjungPerBulan).toBe(2000);
      expect(tt.conversionRatePersen).toBe(10);
      // poinPenalti is Shopee-only (nol writer TikTok) — stays payload-derived (null here).
      expect(tt.poinPenalti).toBeNull();
      // chatResponseRatePersen/chatResponseMenit are ALSO Shopee-only (nol writer TikTok, G3-02a).
      expect(tt.chatResponseRatePersen).toBeNull();
      expect(tt.chatResponseMenit).toBeNull();
    } finally {
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('G3-02 (G3-REFERENCE-PERIODE opsi B): a DECLARED periode_referensi_pdt wins over the latest verified batch — an AM who deliberately points at an older month gets THAT month, not "today\'s latest"', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId, shopeeId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJun = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-06-01', '2026-06-30', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;
    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan, pengunjung, refund)
      values (${tiktokId}, '2026-06-15', 'net', 'tiktok', ${batchJun[0].id}, 1, '10000000.00', 80, 1000, '500000.00'),
             (${tiktokId}, '2026-07-15', 'net', 'tiktok', ${batchJul[0].id}, 1, '20000000.00', 200, 2000, '1000000.00')`;

    // Shopee: one verified batch with a Kesehatan Toko penalty — poinPenalti IS
    // Shopee-sourced (unlike TikTok, which has no penalty writer at all).
    const batchShopee = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${shopeeId}, 'shopee', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;
    await sql`
      insert into pdt_fact_kesehatan_penalti (client_platform_id, periode, batch_id, parser_versi, poin, deskripsi, durasi)
      values (${shopeeId}, '2026-07-01', ${batchShopee[0].id}, 1, '3.50', 'Chat response lambat', '30 hari')`;
    // Dua baris (mis. dua unggahan berkontribusi periode yang sama) — pemanggil
    // menjumlahkan (Σchat_dibalas/Σchat_masuk×100 = (180+45)/(200+50)×100 = 90;
    // rata-rata waktuResponDetik = (90+150)/2 = 120 detik = 2 menit).
    await sql`
      insert into pdt_fact_layanan_chat (client_platform_id, periode, batch_id, parser_versi, chat_masuk, chat_dibalas, waktu_respon_detik)
      values (${shopeeId}, '2026-07-01', ${batchShopee[0].id}, 1, 200, 180, 90),
             (${shopeeId}, '2026-07-01', ${batchShopee[0].id}, 1, 50, 45, 150)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      // AM deliberately declares June — the OLDER month — even though July is
      // the latest verified batch. saveChannels persists it on strategi_channel.
      await saveChannels(sql, am(), s.id, [
        {
          channel: 'TikTok Shop',
          statusChannel: 'Eksisting',
          namaToko: 'Toko Uji',
          urlToko: 'https://tt.example',
          periodeReferensiPdt: '2026-06-01',
        },
        { channel: 'Shopee', statusChannel: 'Eksisting', namaToko: 'Toko Uji', urlToko: 'https://sh.example' },
      ]);

      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      // June's numbers, NOT July's, despite July being verified and more recent.
      expect(tt.periodeReferensiPdtSaran).toBe('2026-06-01');
      expect(tt.periodeReferensi).toBe('Jun 2026');
      expect(tt.refundRatePersen).toBe(5); // 500rb / 10jt
      expect(tt.pengunjungPerBulan).toBe(1000);
      expect(tt.conversionRatePersen).toBe(8); // 80 / 1000

      const sh = prefill!.channels.find((c) => c.clientPlatformId === shopeeId)!;
      // Shopee never declared a period, so it defaults to its own latest verified (July).
      expect(sh.periodeReferensiPdtSaran).toBe('2026-07-01');
      expect(sh.poinPenalti).toBe(3.5);
      expect(sh.chatResponseRatePersen).toBe(90);
      expect(sh.chatResponseMenit).toBe(2);
    } finally {
      await sql`delete from pdt_fact_kesehatan_penalti where client_platform_id = ${shopeeId}`;
      await sql`delete from pdt_fact_layanan_chat where client_platform_id = ${shopeeId}`;
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id in (${tiktokId}, ${shopeeId})`;
    }
  });

  it('G3-03: skuListed/skuAktif come from pdt_sku_master.status_listing, skuPareto80/skuSlowMoving/topSku come from the pdt_fact_sku_period GMV distribution for the resolved reference period', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    // 5 SKU terdaftar, 4 aktif, 1 nonaktif (B-3.1). `pdt_sku_master` tidak
    // berbutir periode (Rule 19) — status TERKINI saja.
    const skus = await sql<{ id: number }[]>`
      insert into pdt_sku_master (client_platform_id, platform_product_id, status_listing)
      values (${tiktokId}, 'PROD-A', 'aktif'),
             (${tiktokId}, 'PROD-B', 'aktif'),
             (${tiktokId}, 'PROD-C', 'aktif'),
             (${tiktokId}, 'PROD-D', 'aktif'),
             (${tiktokId}, 'PROD-E', 'nonaktif')
      returning id`;
    const [skuA, skuB, skuC, skuD] = skus;

    // GMV Juli: A=7jt, B=2jt, C=1jt (positif, total 10jt) — 80% (8jt) tertutup
    // begitu A+B (9jt) diikutkan → skuPareto80 = 2. D=0 (slow-moving). SKU
    // nonaktif (E) SENGAJA nol baris fakta — tidak setiap SKU master punya
    // penjualan bulan ini, dan baris fakta yang tidak ada TETAP tidak dihitung
    // sebagai 0 (bukan baris fakta sama sekali, beda dengan D yang gmv=0 tegas).
    await sql`
      insert into pdt_fact_sku_period (sku_id, client_platform_id, periode, basis, batch_id, parser_versi,
        nama_produk, gmv, produk_terjual, klik, ctor)
      values (${skuA.id}, ${tiktokId}, '2026-07-01', 'net', ${batchJul[0].id}, 1, 'Serum A', '7000000.00', 58, 500, '0.045'),
             (${skuB.id}, ${tiktokId}, '2026-07-01', 'net', ${batchJul[0].id}, 1, 'Toner B', '2000000.00', 27, 300, '0.030'),
             (${skuC.id}, ${tiktokId}, '2026-07-01', 'net', ${batchJul[0].id}, 1, 'Cream C', '1000000.00', 12, 100, null),
             -- Nol TEGAS, bukan null: SKU ini memang nol unit menurut sumbernya.
             (${skuD.id}, ${tiktokId}, '2026-07-01', 'net', ${batchJul[0].id}, 1, 'Sabun D', '0.00', 0, 20, null)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      expect(tt.periodeReferensiPdtSaran).toBe('2026-07-01');
      expect(tt.skuListed).toBe(5);
      expect(tt.skuAktif).toBe(4);
      expect(tt.skuPareto80).toBe(2);
      expect(tt.skuSlowMoving).toBe(1);
      // B33-TIKTOK-UNIT — baris-baris ini dulu meng-assert `unitTerjual: null`
      // untuk SELURUH TikTok, dengan komentar "`tt_product_analytics` memang
      // tidak memanen `produk_terjual`". Ternyata kolomnya ADA di berkas nyata
      // (kolom ke-22, grup `'Semua'`), hanya tidak pernah masuk whitelist —
      // jadi yang dulu dikunci sebagai perilaku benar sebenarnya cacat.
      expect(tt.topSku).toEqual([
        { nama: 'Serum A', gmv: '7000000', unitTerjual: 58, klik: 500, ctorPersen: 4.5 },
        { nama: 'Toner B', gmv: '2000000', unitTerjual: 27, klik: 300, ctorPersen: 3 },
        { nama: 'Cream C', gmv: '1000000', unitTerjual: 12, klik: 100, ctorPersen: null },
        // Nol yang SUNGGUHAN dilaporkan sumber tetap `0`, tidak dinaikkan jadi
        // sel kosong — absen ≠ nol, aturan yang sama di seluruh peringkas fakta.
        { nama: 'Sabun D', gmv: '0', unitTerjual: 0, klik: 20, ctorPersen: null },
      ]);

      // Shopee has zero PDT batches — falls back to its own manual-baseline
      // payload (no SKU fields there, so all four stay null/empty).
      const sh = prefill!.channels.find((c) => c.channel === 'Shopee')!;
      expect(sh.skuListed).toBeNull();
      expect(sh.skuAktif).toBeNull();
      expect(sh.topSku).toEqual([]);
    } finally {
      await sql`delete from pdt_fact_sku_period where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_sku_master where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  // G3-03-BASIS-SKU — laporan pemilik 2026-09-20: `pdt_fact_sku_period` penuh
  // (264 baris pada CLI-202609-0020) tapi B-3.2/B-3.3/B-3.4 Shopee kosong.
  //
  // Sebabnya satu kata: BASIS. `getBaselinePrefill` dulu meneruskan
  // `basisShopDaily` ('siap_dikirim' untuk Shopee) ke `bacaFaktaSkuPeriode` —
  // padahal TIDAK ADA penulis `pdt_fact_sku_period` yang pernah menulis
  // 'siap_dikirim'. `shopee_ams_produk` menulis 'dibayar' (literal),
  // `tt_product_analytics` menulis 'net' (literal). Jadi kueri Shopee meminta
  // basis yang tidak pernah ada: nol baris, selalu.
  //
  // Tes G3-03 di atas TIDAK menangkapnya karena ia hanya menaruh fakta SKU di
  // TikTok — yang basisnya 'net' dan kebetulan cocok — lalu meng-assert Shopee
  // kosong justru karena Shopee-nya nol batch. Jalur Shopee ber-fakta tidak
  // pernah dijalankan sama sekali. Karena itu tes ini ada, dan sengaja memakai
  // 'dibayar': basis yang writer sungguhan pakai.
  // ⟳ B33-PARENT-SKU: tes ini sekarang menguji jalur CADANGAN. Toko yang cuma
  // punya `shopee_ams_produk` (batch lama, atau ekspor tanpa `parentskudetail`)
  // tetap dapat B-3.2/B-3.3/B-3.4 dari irisan afiliasi basis `dibayar` —
  // bukan kolom kosong. Jalur UTAMA-nya ada di tes berikutnya.
  it('G3-03 (Shopee): tanpa fakta parent-SKU, jatuh ke basis `dibayar` (irisan afiliasi) — bukan kosong', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { shopeeId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${shopeeId}, 'shopee', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    const skus = await sql<{ id: number }[]>`
      insert into pdt_sku_master (client_platform_id, platform_product_id, status_listing)
      values (${shopeeId}, 'SH-A', 'aktif'),
             (${shopeeId}, 'SH-B', 'aktif'),
             (${shopeeId}, 'SH-C', 'nonaktif')
      returning id`;
    const [skuA, skuB, skuC] = skus;

    // A=8jt, B=2jt (total 10jt) → 80% tertutup oleh A saja ⇒ pareto80 = 1.
    // C=0 ⇒ slowMoving = 1. `nama_produk` SENGAJA null: `shopee_ams_produk`
    // memang tidak menulis kolom itu, jadi B-3.3 jatuh ke `platform_product_id`
    // — dan tes ini mengunci perilaku itu apa adanya, bukan versi idealnya.
    await sql`
      insert into pdt_fact_sku_period (sku_id, client_platform_id, platform_product_id, periode, basis,
        batch_id, parser_versi, gmv, produk_terjual, pesanan)
      values (${skuA.id}, ${shopeeId}, 'SH-A', '2026-07-01', 'dibayar', ${batchJul[0].id}, 1, '8000000.00', 80, 40),
             (${skuB.id}, ${shopeeId}, 'SH-B', '2026-07-01', 'dibayar', ${batchJul[0].id}, 1, '2000000.00', 20, 10),
             (${skuC.id}, ${shopeeId}, 'SH-C', '2026-07-01', 'dibayar', ${batchJul[0].id}, 1, '0.00', 0, 0)`;

    try {
      const st = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), st.id);
      const sh = prefill!.channels.find((c) => c.clientPlatformId === shopeeId)!;
      expect(sh.periodeReferensiPdtSaran).toBe('2026-07-01');
      expect(sh.skuListed).toBe(3);
      expect(sh.skuAktif).toBe(2);
      // Inilah tiga yang kosong permanen sebelum perbaikan.
      expect(sh.skuPareto80).toBe(1);
      expect(sh.skuSlowMoving).toBe(1);
      expect(sh.topSku).toEqual([
        // `unitTerjual` inilah laporan pemilik 2026-09-20: `produk_terjual`
        // sudah ada di baris fakta (80/20/0 di atas) tapi dibuang pemetaannya.
        { nama: 'SH-A', gmv: '8000000', unitTerjual: 80, klik: null, ctorPersen: null },
        { nama: 'SH-B', gmv: '2000000', unitTerjual: 20, klik: null, ctorPersen: null },
        { nama: 'SH-C', gmv: '0', unitTerjual: 0, klik: null, ctorPersen: null },
      ]);
    } finally {
      await sql`delete from pdt_fact_sku_period where client_platform_id = ${shopeeId}`;
      await sql`delete from pdt_sku_master where client_platform_id = ${shopeeId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${shopeeId}`;
    }
  });

  // Laporan pemilik 2026-09-20: "B-3.3 unit terjual masih kosong, data ini ada
  // di data parent sku detail". Benar — dan lebih dalam dari kolom yang kosong:
  // satu-satunya penulis SKU Shopee saat itu (`shopee_ams_produk`) adalah
  // laporan AMS, yaitu irisan AFILIASI, bukan toko keseluruhan. Sejak
  // B33-PARENT-SKU, `shopee_parent_sku` menulis fakta toko-penuh di basis
  // `dibuat`+`siap_dikirim`, dan B-3.3 membaca `siap_dikirim` — basis yang SAMA
  // dengan B-1, supaya Σ Top SKU menggulung ke GMV bulanan yang sama.
  it('G3-03 (Shopee): fakta parent-SKU basis `siap_dikirim` MENANG atas irisan afiliasi `dibayar`', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { shopeeId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${shopeeId}, 'shopee', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    await sql`
      insert into pdt_sku_master (client_platform_id, platform_product_id, status_listing)
      values (${shopeeId}, 'SH-A', 'aktif'),
             (${shopeeId}, 'SH-B', 'aktif'),
             (${shopeeId}, 'SH-C', 'nonaktif')`;

    try {
      // Irisan afiliasi: angka KECIL, tanpa nama, tanpa unit yang benar.
      // Kalau ia yang menang, assertion di bawah gagal — itulah gunanya.
      await sql`
        insert into pdt_fact_sku_period (sku_id, client_platform_id, platform_product_id, periode, basis,
          batch_id, parser_versi, gmv, produk_terjual)
        values (null, ${shopeeId}, 'SH-A', '2026-07-01', 'dibayar', ${batchJul[0].id}, 1, '500000.00', 7)`;

      // Fakta toko-penuh dari `parentskudetail` — nama produk IKUT, unit IKUT.
      await sql`
        insert into pdt_fact_sku_period (sku_id, client_platform_id, platform_product_id, nama_produk,
          periode, basis, batch_id, parser_versi, gmv, produk_terjual, pesanan, impresi, klik)
        values (null, ${shopeeId}, 'SH-A', 'Cover Body Vario', '2026-07-01', 'siap_dikirim', ${batchJul[0].id}, 1, '8000000.00', 2586, 1798, 1383429, 76100),
               (null, ${shopeeId}, 'SH-B', 'Tameng Body Beat', '2026-07-01', 'siap_dikirim', ${batchJul[0].id}, 1, '2000000.00', 640, 500, 900000, 40000),
               (null, ${shopeeId}, 'SH-C', 'Spakbor Nouvo', '2026-07-01', 'siap_dikirim', ${batchJul[0].id}, 1, '0.00', 0, 0, 1000, 10)`;

      const st = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), st.id);
      const sh = prefill!.channels.find((c) => c.clientPlatformId === shopeeId)!;

      expect(sh.skuPareto80).toBe(1);
      expect(sh.skuSlowMoving).toBe(1);
      expect(sh.topSku).toEqual([
        // Nama produk SUNGGUHAN, bukan ID mentah — `parentskudetail` membawanya.
        { nama: 'Cover Body Vario', gmv: '8000000', unitTerjual: 2586, klik: 76100, ctorPersen: null },
        { nama: 'Tameng Body Beat', gmv: '2000000', unitTerjual: 640, klik: 40000, ctorPersen: null },
        { nama: 'Spakbor Nouvo', gmv: '0', unitTerjual: 0, klik: 10, ctorPersen: null },
      ]);
      // Penjaga eksplisit: angka afiliasi (500rb / 7 unit) TIDAK boleh muncul.
      expect(sh.topSku.some((t) => t.gmv === '500000' || t.unitTerjual === 7)).toBe(false);
    } finally {
      await sql`delete from pdt_fact_sku_period where client_platform_id = ${shopeeId}`;
      await sql`delete from pdt_sku_master where client_platform_id = ${shopeeId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${shopeeId}`;
    }
  });

  it('G3-04: jumlahVideoPerBulan/totalViews/gmvVideo sum toko+afiliasi video, jamLivePerBulan/gmvLive count TOKO live only — both from pdt_fact_content for the resolved reference period', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    // B-7.1 (video): TOKO + AFILIASI digabung (section-b.ts: "B-7.1 menghitung
    // SELURUH video yang tayang di periode itu"). VID-3 punya vv=null (belum
    // terpanen) — dikeluarkan dari totalViews, TAPI tetap dihitung ke
    // jumlahVideoPerBulan (jumlah video selalu diketahui begitu barisnya ada).
    // B-7.2 (live): TOKO SAJA — LIVE-2 (afiliasi) harus DIABAIKAN sepenuhnya;
    // gmv-nya sengaja dibuat sangat besar supaya tes gagal keras kalau bug
    // ikut menjumlahkannya.
    await sql`
      insert into pdt_fact_content (client_platform_id, platform_content_id, periode, batch_id, parser_versi,
        jenis, is_akun_toko, vv, gmv, durasi_detik)
      values (${tiktokId}, 'VID-1', '2026-07-01', ${batchJul[0].id}, 1, 'video', true, 1000, '500000.00', null),
             (${tiktokId}, 'VID-2', '2026-07-01', ${batchJul[0].id}, 1, 'video', false, 2000, '300000.00', null),
             (${tiktokId}, 'VID-3', '2026-07-01', ${batchJul[0].id}, 1, 'video', true, null, '100000.00', null),
             (${tiktokId}, 'LIVE-1', '2026-07-01', ${batchJul[0].id}, 1, 'live', true, null, '1000000.00', 7200),
             (${tiktokId}, 'LIVE-2', '2026-07-01', ${batchJul[0].id}, 1, 'live', false, null, '99999999.00', 3600)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      expect(tt.jumlahVideoPerBulan).toBe(3);
      expect(tt.totalViews).toBe(3000);
      expect(tt.gmvVideo).toBe('900000');
      expect(tt.jamLivePerBulan).toBe(2);
      expect(tt.gmvLive).toBe('1000000');
    } finally {
      await sql`delete from pdt_fact_content where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('G3-05: affiliateAktif30Hari/gmvAffiliate/gmvAffiliatePersen/topKreator/sampelTerkirim come from pdt_fact_creator_period, gmvAffiliatePersen against the SAME period\'s shop GMV', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    // Toko GMV Juli = 10jt (basis 'net') — penyebut gmvAffiliatePersen.
    await sql`
      insert into pdt_fact_shop_daily (client_platform_id, tanggal, basis, kanal, batch_id, parser_versi, gmv, pesanan)
      values (${tiktokId}, '2026-07-15', 'net', 'tiktok', ${batchJul[0].id}, 1, '10000000.00', 100)`;

    // 3 kreator: A=3jt/10 sampel, B=1jt/5 sampel, C=gmv belum terpanen (null) —
    // C tetap dihitung ke affiliateAktif30Hari (barisnya ADA) tapi dikeluarkan
    // dari gmvAffiliate/topKreator/sampelTerkirim (absen ≠ nol).
    await sql`
      insert into pdt_fact_creator_period (client_platform_id, creator_handle, periode, batch_id, parser_versi,
        gmv, sampel_terkirim)
      values (${tiktokId}, 'Kreator A', '2026-07-01', ${batchJul[0].id}, 1, '3000000.00', 10),
             (${tiktokId}, 'Kreator B', '2026-07-01', ${batchJul[0].id}, 1, '1000000.00', 5),
             (${tiktokId}, 'Kreator C', '2026-07-01', ${batchJul[0].id}, 1, null, null)`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      expect(tt.affiliateAktif30Hari).toBe(3);
      expect(tt.gmvAffiliate).toBe('4000000');
      expect(tt.gmvAffiliatePersen).toBe(40);
      expect(tt.topKreator).toEqual([
        { nama: 'Kreator A', gmv: '3000000' },
        { nama: 'Kreator B', gmv: '1000000' },
      ]);
      expect(tt.sampelTerkirim).toBe(15);
    } finally {
      await sql`delete from pdt_fact_creator_period where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_fact_shop_daily where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('G3-06: adSpend/roas/jumlahKampanyeAktif come from pdt_fact_ads, roas as Σgmv÷Σbiaya (not a plain average of the raw roas column)', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    // 3 kampanye lintas sumber. CAMP-3 punya gmv=null (belum terpanen) —
    // dikeluarkan dari Σgmv (dan karenanya dari pembilang roas), TAPI biaya-nya
    // (kolom NOT NULL) tetap masuk Σbiaya, dan kampanyenya tetap dihitung ke
    // jumlahKampanyeAktif. roas per baris kolom mentah ('4.0'/'2.0') SENGAJA
    // TIDAK dipakai — roas HARUS Σgmv÷Σbiaya (5jt/1,7jt≈2.94), bukan rata-rata
    // polos kolom roas (yang akan memberi (4+2)/2=3, angka berbeda).
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi,
        biaya, gmv, roas, tujuan)
      values (${tiktokId}, 'shopee_ads_cpc', 'CAMP-1', '2026-07-01', ${batchJul[0].id}, 1, '1000000.00', '4000000.00', '4.0', 'lower'),
             (${tiktokId}, 'shopee_ads_live', 'CAMP-2', '2026-07-01', ${batchJul[0].id}, 1, '500000.00', '1000000.00', '2.0', 'lower'),
             (${tiktokId}, 'shopee_ads_search', 'CAMP-3', '2026-07-01', ${batchJul[0].id}, 1, '200000.00', null, null, 'lower')`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      expect(tt.adSpend).toBe('1700000');
      expect(tt.roas).toBe(2.94);
      expect(tt.jumlahKampanyeAktif).toBe(3);
    } finally {
      await sql`delete from pdt_fact_ads where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('G3-06: tipeKampanye comes from pdt_fact_ads.tipe_kampanye_sumber, overriding the payload taxonomy', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    // Empat kampanye, teks konfigurasi PERSIS seperti di ekspor nyata:
    //  - CAMP-1 Shopee CPC  'GMV Max ROAS'            -> gmv_max
    //  - CAMP-2 Shopee Live 'Live GMV Max ROAS'       -> live_ads (BUKAN gmv_max, walau memuat "GMV Max")
    //  - CAMP-3 Search      'Bidding Manual'          -> manual_keyword
    //  - CAMP-4 TT produk   'Strategi Yang Belum Ada' -> tak terpetakan, tidak menyumbang apa pun
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi,
        biaya, gmv, roas, tipe_kampanye_sumber, tujuan)
      values (${tiktokId}, 'shopee_ads_cpc', 'CAMP-1', '2026-07-01', ${batchJul[0].id}, 1, '1000000.00', '4000000.00', '4.0', 'GMV Max ROAS', 'lower'),
             (${tiktokId}, 'shopee_ads_live', 'CAMP-2', '2026-07-01', ${batchJul[0].id}, 1, '500000.00', '1000000.00', '2.0', 'Live GMV Max ROAS', 'lower'),
             (${tiktokId}, 'shopee_ads_search', 'CAMP-3', '2026-07-01', ${batchJul[0].id}, 1, '200000.00', '400000.00', '2.0', 'Bidding Manual', 'lower'),
             (${tiktokId}, 'tt_ads_product', 'CAMP-4', '2026-07-01', ${batchJul[0].id}, 1, '100000.00', '100000.00', '1.0', 'Strategi Yang Belum Ada', 'lower')`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      // Urutan mengikuti CAMPAIGN_TYPES, bukan urutan baris — hasilnya stabil saat
      // dihitung ulang dari ekspor yang sama dengan urutan baris berbeda.
      expect(tt.tipeKampanye).toEqual(['gmv_max', 'manual_keyword', 'live_ads']);
    } finally {
      await sql`delete from pdt_fact_ads where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });

  it('G3-06: nol baris terpetakan ⇒ payload TETAP dipakai (absen ≠ "tidak ada tipe kampanye")', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    const { tiktokId } = await seedRisetAwalBaseline(interviewId, clientId);

    const batchJul = await sql<{ id: number }[]>`
      insert into pdt_upload_batch (client_id, client_platform_id, platform, periode_mulai, periode_selesai,
        status, parser_versi, retensi_sampai, dibuat_oleh)
      values (${clientId}, ${tiktokId}, 'tiktok', '2026-07-01', '2026-07-31', 'verified', 1, '2099-01-01', 'ZZ-AM')
      returning id`;

    // Seluruh baris ber-`tipe_kampanye_sumber` NULL — persis keadaan setiap baris
    // yang ditulis SEBELUM migrasi 20261120010000. Fakta lain (adSpend) tetap
    // menang; hanya tipeKampanye yang jatuh balik ke payload, bukan dikosongkan
    // paksa. Itulah kenapa `ringkasIklanDariFakta` mengembalikan `null` dan bukan
    // `[]` ketika nol baris terpetakan.
    await sql`
      insert into pdt_fact_ads (client_platform_id, sumber, kampanye_id, periode, batch_id, parser_versi,
        biaya, gmv, roas, tipe_kampanye_sumber, tujuan)
      values (${tiktokId}, 'shopee_ads_cpc', 'CAMP-1', '2026-07-01', ${batchJul[0].id}, 1, '1000000.00', '4000000.00', '4.0', null, 'lower')`;

    try {
      const s = await createStrategi(sql, am(), serviceId, HEADER);
      const prefill = await getBaselinePrefill(sql, am(), s.id);
      const tt = prefill!.channels.find((c) => c.clientPlatformId === tiktokId)!;
      expect(tt.adSpend).toBe('1000000'); // fakta tetap menang untuk field lain
      expect(tt.tipeKampanye).toEqual([]); // payload seed ini memang kosong
    } finally {
      await sql`delete from pdt_fact_ads where client_platform_id = ${tiktokId}`;
      await sql`delete from pdt_upload_batch where client_platform_id = ${tiktokId}`;
    }
  });
  it('returns null when the client has no riset awal analysis', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    // A scored interview but no riset_awal_analisa rows.
    await seedScoredInterview(clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    expect(await getBaselinePrefill(sql, am(), s.id)).toBeNull();
  });

  it('is suggestion-only: reading the prefill writes no channel row', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    await seedRisetAwalBaseline(interviewId, clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);

    await getBaselinePrefill(sql, am(), s.id);
    const [{ count }] = await sql<{ count: string }[]>`
      select count(*)::text as count from strategi_channel where strategi_id = ${s.id}`;
    expect(count).toBe('0');
  });

  it('refuses a non-owner AM (same read gate as getStrategi)', async () => {
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await expect(getBaselinePrefill(sql, otherAm(), s.id)).rejects.toThrow(ForbiddenError);
  });
});

// ---------------------------------------------------------------------------
// B3 — Section B terisi dari satu upload (handoff Gelombang B §4.3/§4.4)
// ---------------------------------------------------------------------------

describeDb('getBaselinePrefill — B3: the §4.4 figures the payload already carried', () => {
  async function prefillTt() {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    await seedRisetAwalBaseline(interviewId, clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const prefill = await getBaselinePrefill(sql, am(), s.id);
    return prefill!;
  }

  it('proposes B-2 / B-3 / B-6 / B-7 straight from the payload', async () => {
    const tt = (await prefillTt()).channels.find((c) => c.channel === 'TikTok Shop')!;
    expect(tt.payloadSchema).toBe('cdps.baseline.tiktok.v1');
    expect(tt.payloadTerbaca).toBe(true);
    expect(tt.periodeReferensi).toBe('Agu 2026');
    // B-2
    expect(tt.pengunjungPerBulan).toBe(520_000);
    expect(tt.conversionRatePersen).toBe(5.37);
    expect(tt.refundRatePersen).toBe(4.12);
    // B-2.3: video/LIVE/luar from gmv_mix (Σ = 100jt), iklan from setara_persen_gmv
    expect(tt.trafikVideoPersen).toBe(27);
    expect(tt.trafikLivePersen).toBe(0);
    expect(tt.trafikLuarPersen).toBe(73);
    expect(tt.trafikIklanPersen).toBe(28.81);
    // B-3
    expect(tt.skuListed).toBe(120);
    expect(tt.skuAktif).toBe(44);
    expect(tt.topSku).toEqual([
      { nama: 'Serum A', gmv: '25000000', unitTerjual: null, klik: 3_400, ctorPersen: 8.1 },
    ]);
    // B-6
    expect(tt.affiliateAktif30Hari).toBe(37);
    expect(tt.gmvAffiliate).toBe('15000000');
    expect(tt.gmvAffiliatePersen).toBe(15);
    expect(tt.topKreator).toEqual([{ nama: 'kreator.satu', gmv: '8000000' }]);
    expect(tt.sampelTerkirim).toBe(60);
    // B-7
    expect(tt.jumlahVideoPerBulan).toBe(31 + 88);
    expect(tt.totalViews).toBe(3_000_000);
    expect(tt.gmvVideo).toBe('27000000');
    expect(tt.jamLivePerBulan).toBe(62.5);
    expect(tt.gmvLive).toBe('0');
  });

  it('B-2.3: organik and affiliate stay null — a residual would be a fabricated number', async () => {
    const tt = (await prefillTt()).channels.find((c) => c.channel === 'TikTok Shop')!;
    expect(tt.trafikOrganikPersen).toBeNull();
    expect(tt.trafikAffiliatePersen).toBeNull();
  });

  it('a key the payload has no source for is null, never 0 (absent ≠ zero)', async () => {
    const tt = (await prefillTt()).channels.find((c) => c.channel === 'TikTok Shop')!;
    // These four arrive once B1 extends `buildPayload`. Until then the AM must
    // still be asked for them, and the Kekurangan panel must still name them.
    expect(tt.skuPareto80).toBeNull();
    expect(tt.skuSlowMoving).toBeNull();
    expect(tt.jumlahKampanyeAktif).toBeNull();
    expect(tt.tipeKampanye).toEqual([]);
  });

  it('a manual / legacy payload reports payloadTerbaca=false instead of zeroes', async () => {
    const sh = (await prefillTt()).channels.find((c) => c.channel === 'Shopee')!;
    expect(sh.metodeBaseline).toBe('manual');
    expect(sh.payloadTerbaca).toBe(false);
    expect(sh.pengunjungPerBulan).toBeNull();
    expect(sh.conversionRatePersen).toBeNull();
    expect(sh.skuListed).toBeNull();
    expect(sh.topSku).toEqual([]);
    expect(sh.jamLivePerBulan).toBeNull();
  });

  it('tipe_kampanye is filtered to the CAMPAIGN_TYPES taxonomy, free text dropped', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    // The payload B1 will produce, plus one material key nobody recognises.
    await seedRisetAwalBaseline(interviewId, clientId, {
      iklan: {
        belanja: 8_000_000,
        roas: 3.5,
        jumlah_kampanye: 12,
        tipe_materi: ['video_ads', 'kolaborasi_ajaib', 'gmv_max'],
      },
    });
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const tt = (await getBaselinePrefill(sql, am(), s.id))!.channels.find(
      (c) => c.channel === 'TikTok Shop',
    )!;
    expect(tt.jumlahKampanyeAktif).toBe(12);
    expect(tt.tipeKampanye).toEqual(['video_ads', 'gmv_max']);
  });

  it('stays suggestion-only: nothing about B3 writes a channel row', async () => {
    const serviceId = await seedService();
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    const { interviewId } = await seedScoredInterview(clientId);
    await seedRisetAwalBaseline(interviewId, clientId);
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    await getBaselinePrefill(sql, am(), s.id);
    const [{ count }] = await sql<{ count: string }[]>`
      select count(*)::text as count from strategi_channel where strategi_id = ${s.id}`;
    expect(count).toBe('0');
  });
});

// ---------------------------------------------------------------------------
// RAB-11 DoD + RAB-13 — the baseline ACC gate is the EXISTING one (machine #15).
// ---------------------------------------------------------------------------
describeDb('baseline gate — no second gate (RAB-11 DoD / RAB-13)', () => {
  it('the <3 month reason (Rule 5a) is a submit gate, not a save-time rejection (RAB-11 DoD)', async () => {
    // Since owner QA 2026-08-22 a Draft may save a short window with the reason
    // still blank (partial save); the requirement holds at submit instead —
    // `checkCompleteness` reports `B-0.8/<channel>`. All other Rule 5 provenance
    // present, window = 2 months, reason missing.
    const serviceId = await seedService();
    const s = await createStrategi(sql, am(), serviceId, HEADER);
    const [{ id: sid }] = await sql<{ id: string }[]>`select id from strategi where id = ${s.id}`;
    await sql`
        insert into strategi_channel
          (strategi_id, channel, status_channel, nama_toko, url_toko,
           sumber_data, tanggal_ambil_data, lampiran,
           periode_baseline_bulan, periode_mulai, periode_akhir, created_by)
        values
          (${sid}, 'TikTok Shop', 'Eksisting', 'Alpha', 'https://t.example',
           'export', '2026-08-18', 'toko.xlsx', 2, '2026-07-01', '2026-08-31', 'ZZ-AM')`;
    const codes = (await checkCompleteness(sql, s.id)).map((m) => m.kode);
    expect(codes).toContain('B-0.8/TikTok Shop');
  });

  it('the acceptance of baseline data is machine #15 (strategi) — there is no second gate machine', async () => {
    // RAB-13: the baseline flows into the Strategi Draft and is accepted through the
    // EXISTING strategi machine (#15) — its Diajukan → Aktif edge IS the ACC gate.
    const accEdge = await sql<{ from_state: string; to_state: string }[]>`
      select from_state, to_state from sm_edges
       where machine = 'strategi' and from_state = 'Diajukan' and to_state = 'Aktif'`;
    expect(accEdge).toHaveLength(1);
    // No SEPARATE approval/acceptance machine for the baseline was created. (The
    // pre-existing `riset_awal` machine governs the riset-awal STEP timing, not
    // strategi acceptance, so it is deliberately excluded here.)
    const secondGate = await sql<{ name: string }[]>`
      select name from sm_machines
       where name ilike '%baseline%' or name ilike '%acc%'
          or name ilike 'riset_awal_%' or name ilike '%_acc'`;
    expect(secondGate).toEqual([]);
  });
});

/**
 * M17 §4 (LT-54) — AI Optimizer's "Terapkan" stage sync-back. Pushes SKU
 * edits into STRG as a NUMBERED revision through the EXISTING `strategi`
 * machine (Aktif -> Draft Revisi -> Diajukan) — never a silent UPDATE to the
 * Aktif document.
 */
describeDb('syncAiOptimizerSkuRevision (M17 §4 / LT-54)', () => {
  /** Same shared fixture as everywhere else, plus a `jenis:'sku'` pillar and
   * an H-2 `'lainnya'` trigger declaration — the two things `openRevision`
   * needs that the base fixture does not carry. */
  async function seedAktifWithSku(sku = 'SKU-HERO-1'): Promise<{ clientId: string; strategiId: string }> {
    const { serviceId, strategiId } = await seedSubmittable();
    await saveTriggerRevisi(sql, am(), strategiId, [
      { kode: 'pencapaian_di_bawah_target', ambang: 80 },
      { kode: 'stok_kosong', ambang: 14 },
      { kode: 'lainnya', catatan: 'Sinkronisasi otomatis AI Optimizer' },
    ]);
    await savePillars(sql, am(), strategiId, [
      { jenis: 'tidak_dikerjakan', aksi: 'tanpa reshoot foto di M1' },
      { jenis: 'harga', sku: 'RAK-A', floorPrice: '79000.00', hargaPromo: '85000.00' },
      { jenis: 'sku', sku, peran: 'hero' },
    ]);
    // D-8 assumptions from `seedSubmittable` (A1/A2/A3) are LEFT IN PLACE —
    // `syncAiOptimizerSkuRevision` calls `openRevision(..., { otomatis: true })`
    // (LT-13), which bypasses Rule 13(c) for a machine-opened revision
    // unconditionally, so a client WITH assumptions declared no longer
    // defers here (see the dedicated test below; before LT-13 this used to
    // delete the rows to sidestep a real gap, documented in
    // HANDOFF_M16_AKUN_B.md and closed in DECISIONS.md 2026-08-29).
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const [{ client_id: clientId }] = await sql<{ client_id: string }[]>`
      select client_id from services where id = ${serviceId}`;
    return { clientId, strategiId };
  }

  it('opens a numbered Draft Revisi, merges the changed field into strategi_pillar.detail, and submits it (Diajukan) — never touching Aktif', async () => {
    const { clientId, strategiId } = await seedAktifWithSku('SKU-HERO-1');
    const results = await syncAiOptimizerSkuRevision(sql, am(), clientId, 'BRF-FAKE-0001', [
      { sku: 'SKU-HERO-1', field: 'judul', before: 'Judul Lama', after: 'Judul Baru SEO' },
    ]);
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('synced');
    expect(results[0].strategiId).not.toBeNull();
    expect(results[0].strategiId).not.toBe(strategiId); // a NEW version, not the original

    // The original Aktif version is untouched.
    const original = await sql<{ status: string }[]>`select status from strategi where id = ${strategiId}`;
    expect(original[0].status).toBe(STRATEGI_AKTIF);

    // The new revision is Diajukan (queued for the SAME human approval a
    // manual revision needs — Rule 4, never auto-approved) and carries the
    // merged field on its own copy of the SKU pillar.
    const rev = await sql<{ status: string }[]>`select status from strategi where id = ${results[0].strategiId}`;
    expect(rev[0].status).toBe(STRATEGI_DIAJUKAN);
    const pillar = await sql<{ detail: Record<string, unknown> }[]>`
      select detail from strategi_pillar
       where strategi_id = ${results[0].strategiId} and jenis = 'sku' and sku = 'SKU-HERO-1'`;
    expect(pillar[0].detail).toMatchObject({ judul: 'Judul Baru SEO' });

    // An audit_log row with the REAL actor (not SYSTEM) carries the full
    // before/after — house rule #3, and M17 §4 Rule 3 explicitly.
    const audit = await sql<{ actor_employee_id: string; before_json: unknown; after_json: unknown }[]>`
      select actor_employee_id, before_json, after_json from audit_log
       where entity_type = 'strategi' and entity_id = ${results[0].strategiId} and action = 'ai_optimizer_sku_sync'`;
    expect(audit[0].actor_employee_id).toBe('ZZ-AM');
    expect(JSON.stringify(audit[0].after_json)).toContain('Judul Baru SEO');
  });

  it('LT-13: syncs (never DEFERs) a client that HAS Section D assumptions recorded, via a machine-marked revision', async () => {
    const { clientId, strategiId } = await seedAktifWithSku('SKU-HERO-1');
    // Before LT-13, `openRevision`'s Rule 13(c) demanded `asumsiGugur` the
    // instant this Strategi had ≥1 `strategi_assumption` row — and a machine
    // can never author that human reason, so this genuinely DEFERRED. The
    // fixture's 3 rows (A1/A2/A3, from `seedSubmittable`) are left in place —
    // not stripped — specifically to prove that gap is closed.
    const before = await sql<{ n: number }[]>`
      select count(*)::int as n from strategi_assumption where strategi_id = ${strategiId}`;
    expect(before[0].n).toBe(3);

    const results = await syncAiOptimizerSkuRevision(sql, am(), clientId, 'BRF-FAKE-0001b', [
      { sku: 'SKU-HERO-1', field: 'judul', before: 'Judul Lama', after: 'Judul Baru SEO' },
    ]);
    expect(results[0].status).toBe('synced'); // NOT 'ditunda' — the LT-13 gap
    const revId = results[0].strategiId!;

    // Machine-opened revisions record a DIFFERENT, honest peristiwa — never a
    // disguised `revisi_dibuka` — and clear Rule 13(c) with an empty
    // `asumsi_gugur`, while Rule 13(a)(b) (trigger + reason) still hold.
    const [version] = await sql<{
      peristiwa: string; trigger_revisi: string[]; alasan_revisi: string | null; asumsi_gugur: string[];
    }[]>`
      select peristiwa, trigger_revisi, alasan_revisi, asumsi_gugur from strategi_version
       where strategi_id = ${revId} and peristiwa like 'revisi_dibuka%'`;
    expect(version.peristiwa).toBe('revisi_dibuka_otomatis');
    expect(version.trigger_revisi).toEqual(['lainnya']);
    expect(version.alasan_revisi).toContain('BRF-FAKE-0001b');
    expect(version.asumsi_gugur).toEqual([]);

    // The `open_revision_otomatis` audit row records `otomatis: true` — LT-13
    // is auditable, not a silent code-path fork.
    const [audit] = await sql<{ after_json: { otomatis?: boolean } }[]>`
      select after_json from audit_log
       where entity_type = 'strategi' and entity_id = ${revId} and action = 'open_revision_otomatis'`;
    expect(audit.after_json.otomatis).toBe(true);

    // The assumption rows themselves were never touched — LT-13 bypasses the
    // CITATION requirement, it does not delete or fabricate the assumptions.
    const after = await sql<{ n: number }[]>`
      select count(*)::int as n from strategi_assumption where strategi_id = ${strategiId}`;
    expect(after[0].n).toBe(3);
  });

  it('defers (does not throw) when the SKU is not found in any Aktif STRG for the client', async () => {
    const { clientId } = await seedAktifWithSku('SKU-HERO-1');
    const results = await syncAiOptimizerSkuRevision(sql, am(), clientId, 'BRF-FAKE-0002', [
      { sku: 'SKU-TIDAK-ADA', field: 'judul', after: 'x', before: null },
    ]);
    expect(results).toEqual([{
      sku: 'SKU-TIDAK-ADA', field: 'judul', status: 'ditunda', strategiId: null,
      alasanTunda: expect.stringContaining('SKU-TIDAK-ADA'),
    }]);
  });

  it('defers when an in-flight revision already blocks a new one — never bypasses the freeze', async () => {
    const { clientId, strategiId } = await seedAktifWithSku('SKU-HERO-1');
    // A revision is already open (Draft Revisi) — openRevision's own
    // MSG_STRATEGI_EXISTS guard should block a second one, caught here as a
    // deferral rather than a thrown error breaking the whole Terapkan flow.
    await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'], alasanRevisi: 'revisi manual lain sedang berjalan', asumsiGugur: ['A1'],
    });
    const results = await syncAiOptimizerSkuRevision(sql, am(), clientId, 'BRF-FAKE-0003', [
      { sku: 'SKU-HERO-1', field: 'judul', after: 'x', before: null },
    ]);
    expect(results[0].status).toBe('ditunda');
    expect(results[0].alasanTunda).toContain(MSG_STRATEGI_EXISTS.replace(/[[\]]/g, ''));
  });

  it('a SKU is resolved against the RIGHT client — never matched across clients', async () => {
    const first = await seedAktifWithSku('SKU-A');
    await seedAktifWithSku('SKU-B'); // a second, unrelated client+STRG carrying a different SKU
    const results = await syncAiOptimizerSkuRevision(sql, am(), first.clientId, 'BRF-FAKE-0004', [
      { sku: 'SKU-A', field: 'deskripsi', after: 'Deskripsi A baru', before: null },
    ]);
    expect(results[0].status).toBe('synced');
    // SKU-B belongs to a DIFFERENT client's STRG, so asking for it under
    // `first`'s client_id is correctly deferred, not silently cross-matched.
    const crossClient = await syncAiOptimizerSkuRevision(sql, am(), first.clientId, 'BRF-FAKE-0005', [
      { sku: 'SKU-B', field: 'deskripsi', after: 'x', before: null },
    ]);
    expect(crossClient[0].status).toBe('ditunda');
  });
});

/**
 * A-3 — the SEAM. Not a unit test on either side, on purpose.
 *
 * The defect this closes (Account #5) was invisible to unit tests precisely
 * because both halves were green: `approveStrategi` correctly drove the STRG- to
 * `Aktif`, and `guardBriefCreation` correctly rejected a plan-gated Service
 * still at [Awaiting Onboarding]. Nothing connected them, so the CRO's Service
 * sat at [Awaiting Onboarding] forever and every Brief attempt came back with
 * MSG_STRATEGY_REQUIRED — telling the AM to get an approval they already had.
 *
 * So each test here calls BOTH sides for real. A test that stubbed either one
 * would pass against the bug.
 */
describeDb('A-3 — approval → Brief, the seam (Account #5)', () => {
  const briefInput = (): BriefInput => ({
    title: 'Konten Promo Lebaran',
    assignedDivision: 'Creative',
    deliverableType: 'Video',
    quantityTarget: 12,
    dueDate: '2026-08-15',
    priority: 'High',
    creativeNeedType: 'script',
  });

  const statusOf = async (serviceId: string): Promise<string> =>
    (await sql<{ status: string }[]>`select status from services where id = ${serviceId}`)[0].status;

  it('THE SEAM: approve the STRG- and the Brief goes through — no 409', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);

    // Before: the exact rejection the CRO was stuck on.
    await expect(guardBriefCreation(sql, serviceId)).rejects.toThrow(MSG_STRATEGY_REQUIRED);

    await approveStrategi(sql, spv(), strategiId);

    // After: the gate opens AND a real Brief is created. Both, in that order —
    // asserting only the guard would miss a Brief path that rejects for a
    // different reason further in.
    await expect(guardBriefCreation(sql, serviceId)).resolves.toBeUndefined();
    const brief = await createBrief(sql, am(), serviceId, briefInput());
    expect(brief.serviceId).toBe(serviceId);
  });

  it('moves the Service status itself — the root cause, not just the gate', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    expect(await statusOf(serviceId)).toBe('[Awaiting Onboarding]');
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    expect(await statusOf(serviceId)).toBe('[Strategy Approved]');
  });

  it('leaves an audit row for the Service move — house rule #3, aktor = the approver', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    const rows = await sql<{ action: string; actor_employee_id: string }[]>`
      select action, actor_employee_id from audit_log
       where entity_type = 'service' and entity_id = ${serviceId}
         and action like 'transition:%'`;
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('transition:[Awaiting Onboarding]->[Strategy Approved]');
    expect(rows[0].actor_employee_id).toBe('ZZ-SPV');
  });

  it('drives EVERY Service the contract covers — O57: one STRG-, n Services', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    // A second plan-gated Service attached to the SAME agreement. This is the
    // case a Service-scoped copy of `account.approveStrategy` would silently
    // miss, because since O57 the Strategi hangs off the contract.
    const sibling = `${serviceId}-B`;
    await sql`
      insert into services
        (id, client_id, contract_id, master_service_id, master_version_no, name, standard_price,
         commission_rule, status, requires_strategy_plan, plan_tier, created_by)
      select ${sibling}, sv.client_id, sv.contract_id, sv.master_service_id, sv.master_version_no,
             'Layanan Kedua', sv.standard_price, sv.commission_rule, '[Awaiting Onboarding]',
             true, 'plan_wajib', 'ZZ-AM'
        from services sv where sv.id = ${serviceId}`;

    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    expect(await statusOf(serviceId)).toBe('[Strategy Approved]');
    expect(await statusOf(sibling)).toBe('[Strategy Approved]');
  });

  it('leaves a DIRECT Service where it is — its path never includes [Strategy Approved]', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    const direct = `${serviceId}-D`;
    await sql`
      insert into services
        (id, client_id, contract_id, master_service_id, master_version_no, name, standard_price,
         commission_rule, status, requires_strategy_plan, plan_tier, created_by)
      select ${direct}, sv.client_id, sv.contract_id, sv.master_service_id, sv.master_version_no,
             'Layanan Direct', sv.standard_price, sv.commission_rule, '[Awaiting Onboarding]',
             false, 'tanpa_plan', 'ZZ-AM'
        from services sv where sv.id = ${serviceId}`;

    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    expect(await statusOf(direct)).toBe('[Awaiting Onboarding]');
    // …and it was never blocked in the first place — it goes straight to Brief.
    await expect(guardBriefCreation(sql, direct)).resolves.toBeUndefined();
  });

  /**
   * The order that ISN'T normal, and the reason the guard needed a second arm
   * rather than just reading the status: a Service attached to the agreement
   * AFTER its Strategi was approved never sat at the approval moment, so nothing
   * was there to move it. Reading the status alone would lock it out forever.
   */
  it('opens the gate for a Service attached AFTER the approval — the late-attachment case', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);

    const late = `${serviceId}-L`;
    await sql`
      insert into services
        (id, client_id, contract_id, master_service_id, master_version_no, name, standard_price,
         commission_rule, status, requires_strategy_plan, plan_tier, created_by)
      select ${late}, sv.client_id, sv.contract_id, sv.master_service_id, sv.master_version_no,
             'Layanan Menyusul', sv.standard_price, sv.commission_rule, '[Awaiting Onboarding]',
             true, 'plan_wajib', 'ZZ-AM'
        from services sv where sv.id = ${serviceId}`;

    // Status untouched (nothing ran for it) — and briefable anyway.
    expect(await statusOf(late)).toBe('[Awaiting Onboarding]');
    await expect(guardBriefCreation(sql, late)).resolves.toBeUndefined();
  });

  it('a Service with NO contract stays blocked — the arm is contract-scoped, not a blanket open', async () => {
    const orphan = await seedService('plan_wajib');
    await expect(guardBriefCreation(sql, orphan)).rejects.toThrow(MSG_STRATEGY_REQUIRED);
  });

  it('approving a REVISION does not fail on Services already past onboarding', async () => {
    const { serviceId, strategiId } = await seedSubmittable();
    await submitStrategi(sql, am(), strategiId);
    await approveStrategi(sql, spv(), strategiId);
    await createBrief(sql, am(), serviceId, briefInput());
    expect(await statusOf(serviceId)).toBe('[Briefed]');

    const v2 = await openRevision(sql, am(), strategiId, {
      triggerRevisi: ['stok_kosong'],
      alasanRevisi: 'hero SKU habis',
      asumsiGugur: ['A1'],
    });
    await submitStrategi(sql, am(), v2.id);
    // The Service is [Briefed]; [Briefed] → [Strategy Approved] is NOT an edge.
    // Filtering on [Awaiting Onboarding] in the query is what keeps this from
    // throwing and rolling the whole revision approval back.
    await approveStrategi(sql, spv(), v2.id);
    expect(await statusOf(serviceId)).toBe('[Briefed]');
  });
});

// ===========================================================================
// LSEB-48 (keputusan pemilik 2026-12-17) — Riset Awal → Strategi → Brief.
// Gerbang keras: Strategi tidak bisa dibuat sebelum Riset Awal klien disubmit;
// Brief layanan plan_wajib tetap terkunci sampai Strategi Aktif; layanan
// tanpa_plan pada klien yang sama tetap langsung Brief; SPV/Director boleh
// melepas plan_wajib ke Direct (kasus khusus, beralasan, ter-audit).
// ===========================================================================
describeDb('LSEB-48 — Riset Awal → Strategi → Brief', () => {
  const clientOf = async (serviceId: string): Promise<string> =>
    (await sql<{ client_id: string }[]>`select client_id from services where id = ${serviceId}`)[0].client_id;
  const hapusRisetAwal = async (clientId: string): Promise<void> => {
    await sql`delete from interview where id = ${'RA-FIX-' + clientId}`;
  };
  const strategiCount = async (clientId: string): Promise<number> =>
    (await sql<{ n: number }[]>`select count(*)::int as n from strategi where client_id = ${clientId}`)[0].n;

  it('menolak Buat Strategi saat Riset Awal belum ada, tanpa menulis apa pun', async () => {
    const serviceId = await seedService('plan_wajib');
    const clientId = await clientOf(serviceId);
    await hapusRisetAwal(clientId);
    expect(await risetAwalSelesai(sql, clientId)).toBe(false);
    await expect(createStrategi(sql, am(), serviceId, HEADER)).rejects.toThrow(MSG_RISET_AWAL_BELUM_SELESAI);
    expect(await strategiCount(clientId)).toBe(0);
    await expect(guardBriefCreation(sql, serviceId)).rejects.toThrow(MSG_STRATEGY_REQUIRED);
  });

  it('Riset Awal yang masih Berjalan (belum disubmit) tetap ditolak', async () => {
    const serviceId = await seedService('plan_wajib');
    const clientId = await clientOf(serviceId);
    await hapusRisetAwal(clientId);
    await sql`
      insert into interview (id, client_id, am_pengisi_id, status, alasan_pembatalan, created_by)
      values (${'RA-FIX-' + clientId}, ${clientId}, 'RA-FIX-AM', 'Dibatalkan', 'fixture', 'ZZ-AM')`;
    await sql`
      insert into interview_riset_awal (interview_id, status, dimulai_oleh)
      values (${'RA-FIX-' + clientId}, 'Berjalan', 'RA-FIX-AM')`;
    await expect(createStrategi(sql, am(), serviceId, HEADER)).rejects.toThrow(MSG_RISET_AWAL_BELUM_SELESAI);
  });

  it('Rule 1a (ditentukan_am) juga ditolak tanpa Riset Awal — dan tidak meninggalkan override', async () => {
    const serviceId = await seedService('ditentukan_am');
    await hapusRisetAwal(await clientOf(serviceId));
    await expect(createStrategi(sql, am(), serviceId, HEADER)).rejects.toThrow(MSG_RISET_AWAL_BELUM_SELESAI);
    const [row] = await sql<{ requires_strategy_plan_override: boolean | null }[]>`
      select requires_strategy_plan_override from services where id = ${serviceId}`;
    expect(row.requires_strategy_plan_override).toBeNull();
  });

  it('setelah Riset Awal disubmit: Strategi bisa dibuat, Brief tetap terkunci sampai Strategi Aktif', async () => {
    const serviceId = await seedService('plan_wajib');
    expect(await risetAwalSelesai(sql, await clientOf(serviceId))).toBe(true);
    const strg = await createStrategi(sql, am(), serviceId, HEADER);
    expect(strg.status).toBe('Draft');
    await expect(guardBriefCreation(sql, serviceId)).rejects.toThrow(MSG_STRATEGY_REQUIRED);
  });

  it('klien campuran (O57): layanan tanpa_plan langsung Brief walau Riset Awal belum ada; plan_wajib tetap tertahan', async () => {
    const wajib = await seedService('plan_wajib');
    const clientId = await clientOf(wajib);
    await hapusRisetAwal(clientId);
    const tanpa = `${wajib}-T`;
    await sql`
      insert into services
        (id, client_id, master_service_id, master_version_no, name, standard_price,
         commission_rule, status, requires_strategy_plan, plan_tier, created_by)
      select ${tanpa}, sv.client_id, sv.master_service_id, sv.master_version_no,
             'Layanan Tanpa Plan', sv.standard_price, sv.commission_rule, '[Awaiting Onboarding]',
             false, 'tanpa_plan', 'ZZ-AM'
        from services sv where sv.id = ${wajib}`;
    await expect(guardBriefCreation(sql, tanpa)).resolves.toBeUndefined();
    await expect(guardBriefCreation(sql, wajib)).rejects.toThrow(MSG_STRATEGY_REQUIRED);
    await expect(createStrategi(sql, am(), wajib, HEADER)).rejects.toThrow(MSG_RISET_AWAL_BELUM_SELESAI);
  });

  it('override SPV plan_wajib → Direct (kasus khusus) membuka Brief tanpa Riset Awal; AM pemilik tetap ditolak', async () => {
    const serviceId = await seedService('plan_wajib');
    await hapusRisetAwal(await clientOf(serviceId));
    await expect(setStrategyRequirement(sql, am(), serviceId, false, 'cukup brief')).rejects.toThrow();
    await setStrategyRequirement(sql, spv(), serviceId, false, 'kasus khusus disetujui SPV');
    await expect(guardBriefCreation(sql, serviceId)).resolves.toBeUndefined();
  });
});

// ===========================================================================
// G3-06 (sesi 43) — `tipeKampanye` bersumber fakta.
//
// Nilai-nilai yang diuji di bawah bukan karangan: seluruhnya adalah nilai yang
// BENAR-BENAR muncul di 12 klien nyata (tiga ZIP sample pemilik, Juli 2026),
// lengkap dengan frekuensinya di docblock `petakanTipeKampanye`.
// ===========================================================================
describe('petakanTipeKampanye (G3-06) — teks konfigurasi kampanye → CAMPAIGN_TYPES', () => {
  it('Shopee CPC: ketiga varian Mode Bidding nyata → gmv_max', () => {
    for (const teks of ['GMV Max ROAS', 'GMV Max Auto Bidding (Shop)', 'GMV Max Auto']) {
      expect(petakanTipeKampanye('shopee_ads_cpc', teks), teks).toBe('gmv_max');
    }
  });

  it('Shopee Search: Bidding Manual → manual_keyword, Bidding Otomatis → auto', () => {
    expect(petakanTipeKampanye('shopee_ads_search', 'Bidding Manual')).toBe('manual_keyword');
    expect(petakanTipeKampanye('shopee_ads_search', 'Bidding Otomatis')).toBe('auto');
  });

  it('Mode Bidding yang sama dibaca BERBEDA per modul — itu gunanya parameter `sumber`', () => {
    // Kalau pemetaan hanya melihat teksnya, 'Bidding Manual' dari Search Ads dan
    // dari CPC akan jatuh ke tipe yang sama. Mereka bukan hal yang sama: Search
    // Ads adalah iklan KATA KUNCI (berkasnya punya kolom `Kata Pencarian`).
    expect(petakanTipeKampanye('shopee_ads_search', 'Bidding Manual')).toBe('manual_keyword');
    expect(petakanTipeKampanye('shopee_ads_cpc', 'Bidding Manual')).toBeNull();
  });

  it('Shopee Live: ketiga Tujuan nyata → live_ads, TERMASUK dua yang memuat "GMV Max"', () => {
    // Ini jebakan urutan yang paling mudah keliru: 'Live GMV Max ROAS' cocok ke
    // regex /gmv\s*max/ juga. Kalau cabang gmv_max diperiksa lebih dulu, seluruh
    // kampanye Live Shopee akan terbaca gmv_max dan dimensi Live-nya HILANG dari
    // Section B tanpa satu pun error.
    expect(petakanTipeKampanye('shopee_ads_live', 'Live GMV Max Auto')).toBe('live_ads');
    expect(petakanTipeKampanye('shopee_ads_live', 'Live GMV Max ROAS')).toBe('live_ads');
    expect(petakanTipeKampanye('shopee_ads_live', 'Tingkatkan Jumlah Penonton')).toBe('live_ads');
  });

  it('TikTok produk: Jenis materi iklan Video → video_ads, Kartu produk → lainnya (BUKAN gmv_max)', () => {
    expect(petakanTipeKampanye('tt_ads_product', 'Video')).toBe('video_ads');
    expect(petakanTipeKampanye('tt_ads_product', 'Kartu produk')).toBe('lainnya');
  });

  it('TikTok live: tipenya dari IDENTITAS MODUL, jadi teks null pun tetap live_ads', () => {
    // Satu-satunya modul tanpa kolom konfigurasi kampanye. Kolom DB-nya memang
    // ditulis NULL oleh `pdt.ts`, jadi cabang ini yang menanggungnya.
    expect(petakanTipeKampanye('tt_ads_live', null)).toBe('live_ads');
  });

  it('teks tak dikenal/kosong → null, BUKAN "lainnya"', () => {
    // "Belum pernah melihat nilai ini" ≠ "tahu ini di luar keenam kategori".
    // Melipat keduanya akan menyembunyikan nilai baru saat platform berubah.
    expect(petakanTipeKampanye('shopee_ads_cpc', 'Strategi Baru 2027')).toBeNull();
    expect(petakanTipeKampanye('shopee_ads_cpc', '')).toBeNull();
    expect(petakanTipeKampanye('shopee_ads_cpc', null)).toBeNull();
  });

  it('nama kampanye bebas ketikan AM TIDAK pernah jadi sumber tipe (affiliate_ads tetap tak terpetakan)', () => {
    // `affiliate_PC_7496001635930573579_…` MEMANG muncul sebagai NAMA KAMPANYE di
    // sample nyata, tapi itu teks yang diketik orang, bukan konfigurasi kampanye.
    // Mengklasifikasi darinya = mengarang — persis yang MATERI_IKLAN hindari.
    expect(petakanTipeKampanye('tt_ads_product', 'affiliate_PC_7496001635930573579_1775028391')).toBeNull();
    expect(petakanTipeKampanye('tt_ads_product', 'Bismilah cekout banyak melimpah')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Katalog pilar Section E — daftar pilihan editor pilar manual
// ---------------------------------------------------------------------------

describeDb('listKatalogPilar — daftar pilihan pilar tanpa Riset Awal', () => {
  it('menyajikan katalog penuh: 20 aksi, 4 jenis, label lengkap', async () => {
    const katalog = await listKatalogPilar(sql, am());
    expect(katalog).toHaveLength(20);
    expect(new Set(katalog.map((a) => a.jenis))).toEqual(
      new Set(['konten', 'live', 'affiliate', 'iklan']),
    );
    for (const a of katalog) {
      expect(a.kode, JSON.stringify(a)).not.toBe('');
      expect(a.nama).not.toBe('');
      expect(a.deskripsi).not.toBe('');
      expect(a.jembatan).not.toBe('');
      expect(a.divisi).not.toBe('');
      expect(a.platform.length).toBeGreaterThan(0);
    }
  });

  /**
   * Inilah seluruh alasan endpoint ini ada. Pengisi Section E yang lama (AM
   * Co-Pilot, impor AM Cockpit) dua-duanya menuntut `riset_awal_analisa`, jadi
   * klien tanpa Riset Awal terkunci dari E-3…E-10 — laporan pemilik atas
   * `STRG-202609-0009`. Tes ini memakai aktor tanpa klien sama sekali: kalau
   * suatu saat seseorang menyambungkan katalog ini ke baseline lagi, ia yang
   * memerah lebih dulu.
   */
  it('TIDAK menyentuh Riset Awal — nol interview, nol klien, tetap penuh', async () => {
    await sql`delete from riset_awal_analisa`;
    const katalog = await listKatalogPilar(sql, am());
    expect(katalog).toHaveLength(20);
  });

  it('setiap aksi memetakan ke jenis yang sah `ck_strpil_jenis`', async () => {
    const sah = new Set(['sku', 'harga', 'iklan', 'konten', 'affiliate', 'live', 'retensi', 'operasional', 'tidak_dikerjakan']);
    for (const a of await listKatalogPilar(sql, am())) {
      expect(sah.has(a.jenis), `${a.kode} → ${a.jenis}`).toBe(true);
    }
  });

  it('urutannya stabil antar pemuatan — layar tidak berganti susunan', async () => {
    const a = (await listKatalogPilar(sql, am())).map((x) => x.kode);
    const b = (await listKatalogPilar(sql, am())).map((x) => x.kode);
    expect(a).toEqual(b);
    expect(a).toEqual([...a].sort((x, y) => x.localeCompare(y)));
  });

  it('baris katalog nonaktif tidak disajikan', async () => {
    await sql`update pdt_usulan_katalog set aktif = false where kode = 'L1'`;
    try {
      const kode = (await listKatalogPilar(sql, am())).map((a) => a.kode);
      expect(kode).not.toContain('L1');
      expect(kode).toHaveLength(19);
    } finally {
      await sql`update pdt_usulan_katalog set aktif = true where kode = 'L1'`;
    }
  });

  it('aksi khusus Shopee menyebut platformnya, bukan ketiganya', async () => {
    // `platform_berlaku` per baris DB ikut terbawa supaya editor bisa menandai
    // aksi yang tidak berlaku untuk channel yang AM pilih. Union lintas
    // platform TIDAK boleh meratakannya jadi "berlaku di mana saja".
    await sql`update pdt_usulan_katalog set platform_berlaku = array['shopee'] where kode = 'D5'`;
    try {
      const d5 = (await listKatalogPilar(sql, am())).find((a) => a.kode === 'D5');
      expect(d5?.platform).toEqual(['shopee']);
    } finally {
      await sql`update pdt_usulan_katalog set platform_berlaku = array['tiktok','shopee','meta'] where kode = 'D5'`;
    }
  });

  it('keterangan "relevan saat" berbahasa Indonesia, bukan kunci metrik mentah', async () => {
    const katalog = await listKatalogPilar(sql, am());
    const semua = katalog.flatMap((a) => a.relevanSaat);
    expect(semua.length).toBeGreaterThan(0);
    for (const frasa of semua) {
      expect(frasa).not.toMatch(/[a-z][A-Z]/); // nol camelCase kunci metrik
    }
    const l1 = katalog.find((a) => a.kode === 'L1');
    expect(l1?.relevanSaat).toEqual(['jam live di bawah benchmark MEA']);
  });

  it('terbuka untuk setiap aktor yang bisa membuka halaman Strategi — nol data klien di dalamnya', async () => {
    for (const aktor of [am(), otherAm(), spv(), creativeLead(), director(), od()]) {
      expect((await listKatalogPilar(sql, aktor)).length).toBe(20);
    }
  });
});

// ---------------------------------------------------------------------------
// M22-K6 / M22-K17 (keputusan 2026-11-26; `CDPS_Module22_Brand_Deck.md` §6.1) —
// murni, tanpa DB: bentuk kompetitor B-9.1 yang diperluas dan enum hambatan C-1.
// ---------------------------------------------------------------------------
describe('M22-K6 — kompetitor B-9.1 diperluas (validasi murni)', () => {
  const dasar: StrategiKompetitor = {
    nama: 'Toko X',
    url: 'https://shopee.co.id/x',
    hargaSebanding: '89000',
    estimasiPenjualanBulan: '300000000',
  };
  const dengan = (k: Partial<StrategiKompetitor>, n = 1): ChannelInput => ({
    ...SHOPEE,
    kompetitor: Array.from({ length: n }, () => ({ ...dasar, ...k })),
  });

  it('batasnya 5: lima diterima, enam ditolak', () => {
    expect(KOMPETITOR_MAX).toBe(5);
    expect(() => validateChannel(dengan({}, 5))).not.toThrow();
    expect(() => validateChannel(dengan({}, 6))).toThrow(ValidationError);
    expect(() => validateChannel(dengan({}, 6))).toThrow('[maksimal 5 kompetitor (B-9.1)]');
  });

  it('kunci baru lengkap dan sah diterima; kosong juga sah', () => {
    expect(() =>
      validateChannel(
        dengan({
          isiKemasan: '10',
          satuan: 'lembar',
          rating: '4.85',
          aktivitas: [...KOMPETITOR_AKTIVITAS],
          tanggalPengamatan: '2026-11-20',
        }),
      ),
    ).not.toThrow();
    expect(() =>
      validateChannel(
        dengan({ isiKemasan: null, satuan: null, rating: '', aktivitas: [], tanggalPengamatan: '' }),
      ),
    ).not.toThrow();
    expect(() => validateChannel(dengan({ rating: '5' }))).not.toThrow();
    expect(() => validateChannel(dengan({ rating: '0' }))).not.toThrow();
  });

  it('rating di luar 0–5 atau lebih dari dua desimal ditolak', () => {
    expect(() => validateChannel(dengan({ rating: '5.01' }))).toThrow(
      '[Rating kompetitor "Toko X" (B-9.1) harus bernilai antara 0 dan 5]',
    );
    expect(() => validateChannel(dengan({ rating: '-1' }))).toThrow(ValidationError);
    expect(() => validateChannel(dengan({ rating: '4.855' }))).toThrow(
      '[Rating kompetitor "Toko X" (B-9.1) maksimal dua desimal]',
    );
    expect(() => validateChannel(dengan({ rating: '4,8' }))).toThrow(/Rating kompetitor "Toko X"/);
  });

  it('aktivitas di luar daftar ditolak', () => {
    expect(() =>
      validateChannel(dengan({ aktivitas: ['live', 'tiktok'] as StrategiKompetitor['aktivitas'] })),
    ).toThrow('[Aktivitas kompetitor "Toko X" (B-9.1) tidak valid]');
  });

  it('isi kemasan ≤ 0 atau bukan angka ditolak', () => {
    expect(() => validateChannel(dengan({ isiKemasan: '0' }))).toThrow(
      '[Isi kemasan kompetitor "Toko X" (B-9.1) harus lebih dari 0]',
    );
    expect(() => validateChannel(dengan({ isiKemasan: '-3' }))).toThrow(ValidationError);
    expect(() => validateChannel(dengan({ isiKemasan: 'sepuluh' }))).toThrow(
      /Isi kemasan kompetitor "Toko X" \(B-9\.1\) harus berupa angka/,
    );
    expect(() => validateChannel(dengan({ isiKemasan: '0.5' }))).not.toThrow();
  });

  it('tanggal pengamatan wajib YYYY-MM-DD yang ada di kalender', () => {
    const pesan = '[Tanggal pengamatan kompetitor "Toko X" (B-9.1) tidak valid]';
    expect(() => validateChannel(dengan({ tanggalPengamatan: '20-11-2026' }))).toThrow(pesan);
    expect(() => validateChannel(dengan({ tanggalPengamatan: '2026-02-30' }))).toThrow(pesan);
  });

  it('round-trip jsonb: kompetitorToJson → kompetitorsOf mempertahankan kunci baru', () => {
    const k: StrategiKompetitor = {
      ...dasar,
      isiKemasan: '10',
      satuan: ' lembar ',
      rating: '4.80',
      aktivitas: ['affiliate', 'konten'],
      tanggalPengamatan: '2026-11-20',
    };
    const json = kompetitorToJson(k);
    expect(json).toEqual({
      nama: 'Toko X',
      url: 'https://shopee.co.id/x',
      harga_sebanding: '89000',
      estimasi_penjualan_bulan: '300000000',
      isi_kemasan: '10',
      satuan: 'lembar',
      rating: '4.80',
      aktivitas: ['affiliate', 'konten'],
      tanggal_pengamatan: '2026-11-20',
    });
    // Lewat JSON sungguhan, seperti kolom jsonb.
    expect(kompetitorsOf(JSON.parse(JSON.stringify([json])))).toEqual([
      { ...k, satuan: 'lembar' },
    ]);
  });

  it('baris lama tanpa kunci baru terbaca null/[] dan disimpan ulang eksplisit', () => {
    const [lama] = kompetitorsOf([
      { nama: 'Lama', url: '', harga_sebanding: '1', estimasi_penjualan_bulan: '2' },
    ]);
    expect(lama).toEqual({
      nama: 'Lama',
      url: '',
      hargaSebanding: '1',
      estimasiPenjualanBulan: '2',
      isiKemasan: null,
      satuan: null,
      rating: null,
      aktivitas: [],
      tanggalPengamatan: null,
    });
    expect(kompetitorToJson(dasar)).toMatchObject({
      isi_kemasan: null,
      satuan: null,
      rating: null,
      aktivitas: [],
      tanggal_pengamatan: null,
    });
  });
});

describe('M22-K17 — enum hambatan C-1 diperluas', () => {
  it('memuat efisiensi_iklan dan creator, tanpa membuang nilai lama', () => {
    expect(BOTTLENECK_KINDS).toContain('efisiensi_iklan');
    expect(BOTTLENECK_KINDS).toContain('creator');
    for (const lama of ['trafik', 'konversi', 'aov', 'repeat_order', 'margin', 'operasional', 'konten', 'harga', 'listing'])
      expect(BOTTLENECK_KINDS).toContain(lama);
    expect(BOTTLENECK_KINDS).toHaveLength(11);
  });
});
