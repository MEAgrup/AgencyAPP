/**
 * Ads domain service (M8). Ported from Go's `internal/module8_ads/*`.
 *
 * Introduces the Ad Campaign (ADC-), the CLIENT's ongoing paid-media record
 * (M8 §2). The setup Brief (a Brief-as-task, driven by M12/M6) closes once Ads
 * proves the campaign launched correctly — a one-time phase whose Speed KPI is
 * M12's. The Ad Campaign keeps LIVING after: periodic Metric Entries (MTR-, §5),
 * an Optimization Log (OPT-, §6), and attribution feedback writing Attributed GMV
 * back onto the Creative Asset that drove it (§7), closing the loop from M7 §8.
 *
 * This module owns the ADC entity + its child rows and their rules. The setup
 * Brief's lifecycle stays in M6 (review) + M12 (execution); M8 only adds a submit
 * GUARD (§4 Rule 3, `validateBriefSubmit`) that M12 calls so an Ads Brief cannot
 * be submitted before its Ad Campaign is complete.
 *
 * House rules honoured: ADC-/MTR-/OPT- ids minted only after validation (rule 1);
 * birth status [Paused] set at INSERT, every later move through the engine
 * (rule 2); Total Spend / Total GMV / ROAS and each Asset's Attributed GMV are
 * DERIVED from immutable Metric-Entry rows + the per-entry linked-Asset snapshot,
 * never stored as mutable running columns (rules 3/4); div-by-zero ROAS renders
 * "—", money "Rp. X.XXX.XXX,00" (rule 7).
 *
 * Reference: archive/backend-go/internal/module8_ads/{ads,lifecycle,linkage,optimization,metrics,read}.go.
 */

import { bi, money, notification, permission, statemachine, tz } from '@cdps/core';
import { executors, withTransaction, type Queryable, type Sql, type TransactionSql } from '@cdps/db';
import { withLeadTeam } from './leadteam';

/** Authenticated employee + resolved role. */
export type Actor = permission.Actor;

export const ADS_DIVISION = 'Ads';
export const ACCOUNT_DIVISION = 'Account';

// Ad Campaign statuses — the ad_campaign machine (STATE_MACHINES §14).
// [Setting] (M16 LT-40) is the NEW birth status — replaces [Paused] as the
// "not launched yet" state. [Paused] now means ONLY "was Active, held" (Hold).
export const STATUS_SETTING = '[Setting]';
export const STATUS_PAUSED = '[Paused]';
export const STATUS_ACTIVE = '[Active]';
export const STATUS_ENDED = '[Ended]';

const BRIEF_STATUS_IN_PROGRESS = '[In Progress]';
/** Layanan di-void ⇒ Brief-nya batal; kampanyenya tidak pernah dimulai otomatis. */
const BRIEF_STATUS_VOIDED = '[Cancelled — Service Voided]';
const ASSET_STATUS_APPROVED = '[Approved]';
const MACHINE_AD_CAMPAIGN = 'ad_campaign';

const VALID_PLATFORMS = new Set(['Shopee Ads', 'TikTok Shop Ads', 'Social Ads']);
const VALID_ENTRY_METHODS = new Set(['Manual', 'File Export']);
const VALID_CHANGE_TYPES = new Set(['Budget', 'Targeting', 'Creative Swap', 'Schedule', 'Other']);
// Tipe Iklan (M16 LT-41, kamus istilah 2026-08-28 — bukan "Campaign").
export const VALID_TIPE_IKLAN = new Set(['GMV Max Product', 'GMV Max Live', 'TTAM']);
// Jenis laporan Ads (M16 LT-43) — 'Weekly' adalah mekanisme asli M8 (default).
export const VALID_JENIS_LAPORAN = new Set(['Weekly', 'Mini', 'Monthly', 'Content Analysis']);
const JENIS_LAPORAN_DEFAULT = 'Weekly';
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

// --- Verbatim BI messages (M8). Each mirrors a Go sentinel 1:1. ---

export const MSG_BRIEF_NOT_FOUND = '[brief tidak ditemukan]';
export const MSG_CAMPAIGN_NOT_FOUND = '[kampanye iklan tidak ditemukan]';
export const MSG_CAMPAIGN_VIEW_FORBIDDEN = '[anda tidak memiliki akses ke kampanye iklan ini]';
export const MSG_CAMPAIGN_MANAGE_FORBIDDEN = '[anda tidak memiliki akses untuk mengelola kampanye iklan ini]';
export const MSG_NOT_ADS_BRIEF = '[brief ini bukan brief divisi Ads]';
export const MSG_BRIEF_NOT_IN_PROGRESS = '[kampanye iklan hanya dapat dibuat saat brief berstatus In Progress]';
export const MSG_INVALID_PLATFORM = '[platform tidak valid]';
export const MSG_INVALID_CAMPAIGN_DATES = '[tanggal mulai dan selesai kampanye tidak valid]';
export const MSG_ASSET_NOT_FOUND = '[aset kreatif tidak ditemukan]';
export const MSG_ASSET_NOT_APPROVED = '[aset kreatif harus disetujui sebelum ditautkan]';
export const MSG_ASSET_WRONG_CLIENT = '[aset kreatif bukan milik klien layanan ini]';
export const MSG_ASSET_ALREADY_LINKED = '[aset kreatif sudah ditautkan ke kampanye ini]';
export const MSG_ASSET_NOT_LINKED = '[aset kreatif tidak tertaut ke kampanye ini]';
export const MSG_CAMPAIGN_INCOMPLETE_FOR_SUBMIT =
  '[campaign belum lengkap, lengkapi platform/budget/aset kreatif sebelum submit]';
export const MSG_LAUNCH_ASSETS_NOT_APPROVED =
  '[kampanye belum dapat diluncurkan, aset kreatif tertaut harus disetujui]';
export const MSG_INVALID_ENTRY_METHOD = '[metode input tidak valid]';
export const MSG_NEGATIVE_AMOUNT = '[nilai spend dan GMV tidak boleh negatif]';
export const MSG_INVALID_PERIOD = '[periode metrik tidak valid]';
export const MSG_CAMPAIGN_ENDED = '[ad campaign sudah berakhir, metric entry tidak bisa dicatat]';
export const MSG_INVALID_CHANGE_TYPE = '[jenis perubahan tidak valid]';
export const MSG_BUDGET_APPROVAL_REQUIRED = '[penyesuaian budget lebih dari 50% memerlukan persetujuan AM/SPV Ads]';
export const MSG_KPI_BELOW_STANDARD =
  '[target KPI GMV di bawah standar minimum (pertumbuhan 20% per kuartal dari baseline), perlu persetujuan SPV Ads]';
export const MSG_BAD_AMOUNT = '[nilai uang tidak valid]';
export const MSG_BAD_COUNT = '[nilai clicks/impressions/conversions harus bilangan bulat ≥ 0]';
// M16 LT-41 (Tipe Iklan) / LT-42 (Ads Management Date) / LT-43 (jenis laporan).
export const MSG_INVALID_TIPE_IKLAN = '[tipe iklan tidak valid]';
export const MSG_NEGATIVE_ADDITIONAL_DAYS = '[hari tambahan tidak boleh negatif]';
export const MSG_INVALID_JENIS_LAPORAN = '[jenis laporan tidak valid]';

// --- Errors (ads-scoped; mapped in apps/api http.ts). ---

/** Bad/missing input (→ 400): incomplete, invalid platform/dates/method/period/change-type/amount. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdsValidationError';
  }
}
/** The actor's role may not perform the requested read/action (→ 403), incl. budget sign-off. */
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdsForbiddenError';
  }
}
/** The referenced brief / campaign / asset does not exist (→ 404). */
export class NotFoundError extends Error {
  constructor(message = MSG_CAMPAIGN_NOT_FOUND) {
    super(message);
    this.name = 'AdsNotFoundError';
  }
}
/** A lifecycle / linkage conflict (→ 409). */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdsConflictError';
  }
}

// --- Authorization ---

/** canManageCampaign is the §9.1 write gate: Ads staff/lead (Advertiser/Team Leader) or Director. */
export function canManageCampaign(actor: Actor): boolean {
  if (actor.role.director) {
    return true;
  }
  return permission.inDivision(actor, ADS_DIVISION) &&
    (permission.hasDivisionLevel(actor));
}

/** canViewCampaign is the §9.1 read predicate: OD/Director, Account lead, owning AM, Ads staff/lead. */
export function canViewCampaign(actor: Actor, ownerAm: string): boolean {
  if (permission.canReadAll(actor)) {
    return true;
  }
  if (permission.canReadDivision(actor, ACCOUNT_DIVISION)) {
    return true;
  }
  if (actor.employeeId === ownerAm) {
    return true;
  }
  if (permission.isTeamLeadOf(actor, ownerAm)) {
    return true; // Lead (tim, 2026-12-15): klien AM anggota tim
  }
  return permission.inDivision(actor, ADS_DIVISION) &&
    (permission.hasDivisionLevel(actor));
}

/** hasBudgetSignOff (M8-OA-3): a >50% budget change needs the Ads lead, owning AM, or Director. */
export function hasBudgetSignOff(actor: Actor, ownerAm: string): boolean {
  if (actor.role.director) {
    return true;
  }
  if (actor.employeeId === ownerAm) {
    return true;
  }
  return permission.inDivision(actor, ADS_DIVISION) && actor.role.level === permission.LevelSpv;
}

/**
 * hasKpiSignOff (M8 §4 Rule 1 / M8-OA-4 / B4): the owning AM, the Ads lead
 * (SPV Ads), or Director may set ANY Target KPI — including a GMV target below
 * the ≥20%/quarter-from-baseline minimum. Same authority set as the budget
 * sign-off; an Advertiser (Ads staff) alone can only self-set a target that
 * already clears the standard.
 */
export function hasKpiSignOff(actor: Actor, ownerAm: string): boolean {
  return hasBudgetSignOff(actor, ownerAm);
}

// §4 Rule 1 / B4: the minimum Target KPI standard is ≥20% growth per quarter over
// the client's baseline. 1.20 = 6/5, kept as an integer ratio for exact math.
const KPI_MIN_GROWTH_NUM = 6n;
const KPI_MIN_GROWTH_DEN = 5n;

/**
 * effectiveGmvBaseline (B4-residual): the baseline the ≥20%/quarter growth floor
 * is measured against, now that a live GMV signal exists. C1 gave `clients.total_sales`
 * a single writer (the report engine: Σ latest monthly run-rate per active store),
 * so a client already selling far above its onboarding `gmv_baseline` is no longer
 * measured against a stale number. The effective baseline is the HIGHER of the
 * static onboarding baseline and the live run-rate (owner decision 2026-08-19):
 * the floor never drops below what onboarding promised, but it rises with real
 * performance — so an Advertiser can neither sandbag a target at onboarding nor
 * quietly lower it after the store has grown. When no report exists yet,
 * `total_sales` is 0 and this returns the static baseline (status quo). The
 * growth on top (× 1.20) is applied by `gmvTargetBelowStandard`, not here.
 */
export function effectiveGmvBaseline(staticBaseline: money.Money, liveRunrate: money.Money): money.Money {
  return liveRunrate > staticBaseline ? liveRunrate : staticBaseline;
}

/**
 * parseGmvTarget extracts the whole-rupiah amount from a GMV-typed Target KPI
 * string (e.g. "GMV ≥ Rp 20.000.000") as Money (minor units). Returns null when
 * the string is not GMV-typed (no "gmv" keyword) or carries no digits. GMV
 * targets are whole rupiah; '.'/','/space in the number are read as grouping,
 * not decimals (so a GMV target must be written as an explicit rupiah figure,
 * not "20jt").
 */
export function parseGmvTarget(target: string): money.Money | null {
  const low = (target ?? '').toLowerCase();
  if (!low.includes('gmv')) {
    return null;
  }
  // ADS-REVISI-UI R3: an inherited KPI may carry several targets
  // ("GMV ≥ Rp 20.000.000 / ROAS ≥ 4x"), so read the number AFTER the keyword
  // first; the whole string stays the fallback ("Rp 20.000.000 GMV").
  const m = low.slice(low.indexOf('gmv')).match(/\d[\d.,\s]*/) ?? low.match(/\d[\d.,\s]*/); // first run starting at a digit
  if (!m) {
    return null;
  }
  const digits = m[0].replace(/[^\d]/g, '');
  if (digits === '') {
    return null;
  }
  return BigInt(digits) * 100n;
}

/**
 * gmvTargetBelowStandard reports whether a GMV-type Target KPI falls below the
 * §4 Rule 1 / B4 floor (≥20% growth per quarter over gmv_baseline). NON-GMV
 * targets (ROAS, Spend cap, no "GMV" keyword) are out of scope → false. A
 * GMV-typed target with no parseable number is treated as below standard (it
 * cannot be shown to clear the floor → needs sign-off). A missing/zero baseline
 * leaves the growth rule unenforceable → false (the advertiser may self-set).
 */
export function gmvTargetBelowStandard(targetKpi: string, gmvBaseline: money.Money): boolean {
  const target = parseGmvTarget(targetKpi);
  if (target === null) {
    // Not GMV-typed → rule does not apply; GMV-typed but unparseable → gate.
    return (targetKpi ?? '').toLowerCase().includes('gmv');
  }
  if (gmvBaseline <= 0n) {
    return false; // no baseline → cannot compute a growth floor
  }
  // below iff target < baseline * 6/5  ⇔  5*target < 6*baseline
  return KPI_MIN_GROWTH_DEN * target < KPI_MIN_GROWTH_NUM * gmvBaseline;
}

// --- Types ---

/** The caller-supplied §9.3 campaign fields (client + status are inherited/born). */
export interface CampaignInput {
  platform: string;
  objective: string;
  /** ADS-REVISI-UI R1 — Budget HARIAN (Rp), decimal string. */
  budget: string;
  startDate: string; // YYYY-MM-DD
  /** ADS-REVISI-UI R2 — opsional; kosong/absen = rencana selesai belum ditentukan. */
  endDate?: string | null;
  /**
   * ADS-REVISI-UI R3 — opsional. Diabaikan bila brief membawa Target KPI
   * (Strategy STR- / baris Plan M6B — `kpiWarisanBrief`); wajib hanya bila tidak.
   */
  targetKpi?: string;
  /** Tipe Iklan (M16 LT-41) — GMV Max Product | GMV Max Live | TTAM. Wajib. */
  tipeIklan: string;
  /**
   * Snapshot riset yang dipakai kampanye ini. HANYA disusun server
   * (`adsriset.createCampaignDenganRiset`) dari payload run yang beku — rute
   * tidak pernah meneruskan isi snapshot dari peramban.
   */
  riset?: RisetKampanye | null;
}

/** Satu SKU hasil riset yang dipilih untuk kampanye. */
export interface RisetSku {
  kode: string;
  nama: string;
  /** Rute (SCR-) atau kelompok (ASR-) SKU itu pada run-nya. */
  label: string;
  /** Saran Budget Harian (Rp) dari Ads Scanner; `null` untuk Screening SKU. */
  budgetHarian: number | null;
  /** CPC maksimum (Rp) dari Screening SKU; `null` untuk Ads Scanner. */
  cpcMaks: number | null;
}

/** Satu video winning (Ads Scanner) yang dipilih untuk kampanye. */
export interface RisetVideo {
  url: string;
  kreator: string;
  caption: string;
  /** Kode SKU yang dibawa video itu. */
  sku: string;
  gpm: number | null;
  gmv: number;
}

export interface RisetKampanye {
  runId: string;
  sku: RisetSku[];
  video: RisetVideo[];
}

/** One Ad Campaign (ADC-) with its derived performance view (§9.3 + §5). */
export interface Campaign {
  id: string;
  briefId: string;
  clientId: string;
  platform: string;
  objective: string;
  /** ADS-REVISI-UI R1 — Budget HARIAN. */
  budget: number;
  budgetDisplay: string;
  startDate: string;
  /** ADS-REVISI-UI R2 — `''` kalau rencana selesai belum ditentukan. */
  endDate: string;
  targetKpi: string;
  status: string;
  /** M16 LT-41. */
  tipeIklan: string;
  /** M16 LT-42 (Ads Management Date) — hari tambahan manual (mis. libur Lebaran). */
  additionalDays: number;
  /**
   * ADS-PERIODE-IKLAN-AKTUAL — tanggal iklan SUNGGUHAN mulai (Mulai Iklan) dan
   * selesai (Selesai Iklan), `''` kalau belum. Beda dari `startDate`/`endDate`
   * yang tanggal RENCANA saat kampanye dibuat.
   */
  iklanMulai: string;
  iklanSelesai: string;
  /**
   * Hari kalender iklan berjalan (inklusif) — dari `iklanMulai` sampai
   * `iklanSelesai`, atau sampai hari ini (WIB) kalau belum selesai. `null`
   * kalau iklan belum pernah dimulai. Turunan, tidak disimpan.
   */
  hariIklanBerjalan: number | null;
  /**
   * ADS-REVISI-UI R1 — hari iklan berjalan dikurangi hari jeda (`hitungHariJeda`);
   * `null` kalau iklan belum pernah dimulai. Turunan, tidak disimpan.
   */
  hariIklanAktif: number | null;
  /** ADS-REVISI-UI R1 — Budget Harian × Hari Iklan Aktif (rencana, bukan spend aktual). */
  estimasiBudgetTerpakai: number | null;
  estimasiBudgetTerpakaiDisplay: string; // "Rp. X.XXX.XXX,00" | "—"
  /**
   * B-5 / ketokan K-3 — Brief Creative yang menjadi SUMBER brief setup kampanye
   * ini (`briefs.source_creative_brief_id`, kolom F-4), atau `''` kalau brief
   * setup-nya tidak menunjuk satu pun.
   *
   * Diproyeksikan lewat kampanye, bukan lewat `GET /briefs/{id}`, karena
   * `account.getBrief` (dan tipe `account.Brief`) milik Jalur A — lihat
   * `docs/handoff/HANDOFF_FEEDBACK_OD_JALUR_B.md`. Itu juga tempat yang lebih
   * tepat secara fungsional: yang butuh nilai ini adalah picker aset DI HALAMAN
   * KAMPANYE, dan halaman itu sudah membaca kampanyenya.
   *
   * `''` (bukan `null`) supaya kunci wire-nya selalu ada dan halaman tidak perlu
   * membedakan "tidak menunjuk" dari "field-nya hilang".
   */
  sourceCreativeBriefId: string;
  /** Riset yang dipakai saat kampanye dibuat; `null` = dibuat tanpa riset. */
  riset: RisetKampanye | null;
  totalSpend: number;
  totalSpendDisplay: string;
  totalGmv: number;
  totalGmvDisplay: string;
  roas: number | null;
  roasDisplay: string; // "3.875x" | "—"
  linkedAssetIds: string[];
  metricEntryCount: number;
  optimizationCount: number;
  underperformingStreak: number;
  escalationFlagged: boolean;
  createdBy: string;
  createdAt: Date;
}

/** Ads Management Date (M16 LT-42) — end_date turunan read-only, tidak disimpan. */
export interface AdsManagementDate {
  startDate: string;
  /** BULAN kalender dari MSL (0 kalau versi ter-pin tidak punya durasi). */
  durasiBulan: number;
  additionalDays: number;
  totalHariHold: number;
  endDate: string;
}

/** A §9.4 Metric Entry input. */
export interface MetricInput {
  periodStart: string;
  periodEnd: string;
  spend: string;
  gmv: string;
  ctr?: number | null;
  cvr?: number | null;
  // T-3: raw counts from the platform report (optional). The blended
  // CTR/CVR/CPC/CPM the weekly recap shows are Σ-derived from these, so entering
  // them lets the recap compute the ratios instead of falling to `—`.
  clicks?: number | null;
  impressions?: number | null;
  conversions?: number | null;
  entryMethod: string;
}

/** One recorded §9.4 Metric Entry. */
export interface MetricEntry {
  id: string;
  campaignId: string;
  periodStart: string;
  periodEnd: string;
  spend: number;
  gmv: number;
  entryMethod: string;
  enteredBy: string;
  createdAt: Date;
}

/** A §9.5 Optimization Log entry input. */
export interface OptimizationInput {
  changeType: string;
  beforeValue?: string;
  afterValue?: string;
  reason: string;
  oldAssetId?: string; // Creative Swap only
  newAssetId?: string; // Creative Swap only
}

/** One recorded OPT- entry. */
export interface Optimization {
  id: string;
  campaignId: string;
  changeType: string;
  beforeValue: string;
  afterValue: string;
  reason: string;
  actor: string;
  createdAt: Date;
}

// --- Create ---

/**
 * createCampaign creates an Ad Campaign under an Ads Brief (§4 Rule 1). Creatable
 * while the parent Brief is [In Progress], by Ads staff/lead or Director. Born
 * [Setting] (M16 LT-40); one Brief can spawn multiple.
 *
 * ADS-MULAI-OTOMATIS (2026-12-23): when the start date is today or earlier the
 * campaign goes straight to `[Active]` in the same transaction, with
 * `iklan_mulai` = that start date. A future start waits in `[Setting]` for
 * `mulaiKampanyeOtomatis`.
 */
export async function createCampaign(sql: Sql, actor0: Actor, briefId: string, input: CampaignInput): Promise<Campaign> {
  const actor = await withLeadTeam(sql, actor0);
  const now = new Date();
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const briefRows = await tx<{ assigned_division: string; status: string; client_id: string; assigned_am_id: string | null; gmv_baseline: string; total_sales: string; source_creative_brief_id: string | null }[]>`
      select b.assigned_division, b.status, sv.client_id, cl.assigned_am_id, cl.gmv_baseline, cl.total_sales,
             -- Jalur ini service-role (db()) di dalam transaksi tulis, jadi
             -- kolomnya langsung sudah aman. Dibaca sebagai kolom (bukan lewat
             -- private.*) karena barisnya SUDAH di-lock di query yang sama;
             -- memanggil fungsi terpisah di sini menambah baca kedua atas baris
             -- yang sama. Jalur BACA-nya (getCampaign) beda cerita.
             b.source_creative_brief_id
        from briefs b
        join services sv on sv.id = b.service_id
        join clients cl on cl.id = sv.client_id
       where b.id = ${briefId} for update`;
    if (briefRows.length === 0) {
      throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
    }
    const brief = briefRows[0];
    if (brief.assigned_division !== ADS_DIVISION) {
      throw new ConflictError(MSG_NOT_ADS_BRIEF);
    }
    if (brief.status !== BRIEF_STATUS_IN_PROGRESS) {
      throw new ConflictError(MSG_BRIEF_NOT_IN_PROGRESS);
    }
    if (!canManageCampaign(actor)) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    const platform = (input.platform ?? '').trim();
    const objective = (input.objective ?? '').trim();
    // ADS-REVISI-UI R3: Target KPI diwarisi dari brief (AM-approved, M8-OA-4);
    // input manual hanya dipakai bila brief tidak membawa KPI.
    const kpiWarisan = await kpiWarisanBrief(tx, briefId);
    const targetKpi = kpiWarisan !== '' ? kpiWarisan : (input.targetKpi ?? '').trim();
    const tipeIklan = (input.tipeIklan ?? '').trim();
    if (platform === '' || objective === '' || targetKpi === '' || tipeIklan === '' ||
      (input.budget ?? '').trim() === '' || (input.startDate ?? '').trim() === '') {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (!VALID_PLATFORMS.has(platform)) {
      throw new ValidationError(MSG_INVALID_PLATFORM);
    }
    if (!VALID_TIPE_IKLAN.has(tipeIklan)) {
      throw new ValidationError(MSG_INVALID_TIPE_IKLAN);
    }
    let budget: money.Money;
    try {
      budget = money.parse(input.budget);
    } catch {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (budget <= 0n) {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    const [start, end] = parseDateRange(input.startDate, input.endDate);
    // §4 Rule 1 / M8-OA-4 / B4 (+ B4-residual): an Advertiser (Ads staff) may
    // self-set a Target KPI only when a GMV target already clears the
    // ≥20%/quarter growth minimum; a below-standard GMV target needs SPV Ads /
    // owning AM / Director sign-off. Non-GMV targets (ROAS / Spend cap) are
    // unaffected. The baseline is the HIGHER of the static onboarding
    // `gmv_baseline` and the live monthly run-rate (`total_sales`, written by the
    // C1 report engine) — the floor tracks real performance, never below onboarding.
    // ADS-REVISI-UI R3: an INHERITED target was set by the AM (Strategy/Plan) —
    // the AM sign-off this gate asks for is already its provenance.
    const baseline = effectiveGmvBaseline(money.parse(brief.gmv_baseline), money.parse(brief.total_sales));
    if (kpiWarisan === '' && !hasKpiSignOff(actor, brief.assigned_am_id ?? '') && gmvTargetBelowStandard(targetKpi, baseline)) {
      throw new ForbiddenError(MSG_KPI_BELOW_STANDARD);
    }

    const riset = input.riset ?? null;
    const id = await ex.ident.identNext('ADC', now);
    await tx`
      insert into ad_campaigns (id, brief_id, client_id, platform, objective, budget, start_date, end_date, target_kpi, tipe_iklan, status, created_by,
        riset_run_id, riset_sku, riset_video)
      values (${id}, ${briefId}, ${brief.client_id}, ${platform}, ${objective}, ${money.decimal(budget)}, ${start}, ${end}, ${targetKpi}, ${tipeIklan}, ${STATUS_SETTING}, ${actor.employeeId},
        ${riset?.runId ?? null}, ${tx.json(risetSkuKeJson(riset))}, ${tx.json(risetVideoKeJson(riset))})`;
    await ex.audit.insertAudit({
      entityType: 'ad_campaign', entityId: id, actorEmployeeId: actor.employeeId, action: 'create',
      beforeJson: null,
      afterJson: { status: STATUS_SETTING, brief_id: briefId, client_id: brief.client_id, platform, tipe_iklan: tipeIklan, budget: money.decimal(budget),
        ...(riset ? { riset_run_id: riset.runId, riset_sku: riset.sku.length, riset_video: riset.video.length } : {}) },
      createdBy: actor.employeeId,
    });
    if (start <= tz.dateString(now)) {
      await mulaiOtomatis(tx, actor, id, start);
    }
    return getCampaign(tx, actor, id);
  });
}

// --- Lifecycle (§2 / STATE_MACHINES §14) ---

/** Opsi aksi Mulai/Selesai Iklan — `tanggal` = tanggal SUNGGUHAN (WIB), absen = hari ini. */
export interface TanggalIklanOpts {
  tanggal?: string;
  /** Untuk tes — "hari ini" yang dipakai validasi. */
  now?: Date;
}

/**
 * launchCampaign = "Mulai Iklan": drives [Setting]/[Paused] → [Active],
 * beginning real spend (§4 Flow 2). Guarded. The FIRST activation records
 * `iklan_mulai` (ADS-PERIODE-IKLAN-AKTUAL) — the real start date, which may be
 * back-dated but never in the future.
 */
export function launchCampaign(sql: Sql, actor: Actor, campaignId: string, opts: TanggalIklanOpts = {}): Promise<statemachine.TransitionResult> {
  return activate(sql, actor, campaignId, opts);
}

/** resumeCampaign drives a paused campaign back to [Active] (§6 Rule 1). Same guard as launch. */
export function resumeCampaign(sql: Sql, actor: Actor, campaignId: string): Promise<statemachine.TransitionResult> {
  return activate(sql, actor, campaignId, {});
}

/** tanggalIklan validates an optional YYYY-MM-DD (default: today WIB), never after today. */
function tanggalIklan(opts: TanggalIklanOpts): string {
  const today = tz.dateString(opts.now ?? new Date());
  const t = (opts.tanggal ?? '').trim();
  if (t === '') {
    return today;
  }
  if (!RE_DATE.test(t) || Number.isNaN(Date.parse(`${t}T00:00:00Z`))) {
    throw new ValidationError(MSG_TANGGAL_IKLAN_INVALID);
  }
  if (t > today) {
    throw new ValidationError(MSG_TANGGAL_IKLAN_MASA_DEPAN);
  }
  return t;
}

/**
 * recordPeriodeIklan writes `iklan_mulai`/`iklan_selesai` in the caller's
 * transaction + one audit row. Only ever fills an EMPTY column: the first
 * Mulai Iklan fixes the start (resume never moves it), Selesai Iklan the end.
 */
async function recordPeriodeIklan(
  tx: Queryable, actor: Actor, campaignId: string, kolom: 'iklan_mulai' | 'iklan_selesai', tanggal: string,
): Promise<void> {
  const ex = executors(tx);
  if (kolom === 'iklan_mulai') {
    await tx`update ad_campaigns set iklan_mulai = ${tanggal} where id = ${campaignId}`;
  } else {
    await tx`update ad_campaigns set iklan_selesai = ${tanggal} where id = ${campaignId}`;
  }
  await ex.audit.insertAudit({
    entityType: 'ad_campaign', entityId: campaignId, actorEmployeeId: actor.employeeId,
    action: 'periode_iklan_dicatat', beforeJson: { [kolom]: null }, afterJson: { [kolom]: tanggal },
    createdBy: actor.employeeId,
  });
}

async function activate(sql: Sql, actor: Actor, campaignId: string, opts: TanggalIklanOpts): Promise<statemachine.TransitionResult> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockCampaign(tx, campaignId);
    if (!canManageCampaign(actor)) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    if (!(await linkedAssetsAllApproved(tx, r.id))) {
      throw new ConflictError(MSG_LAUNCH_ASSETS_NOT_APPROVED);
    }
    const tanggal = tanggalIklan(opts);
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_AD_CAMPAIGN, entityType: 'ad_campaign', table: 'ad_campaigns', entityId: campaignId, to: STATUS_ACTIVE, actor,
    });
    if (!res.ok) {
      throw transitionError(res);
    }
    const cur = await tx<{ iklan_mulai: string | Date | null }[]>`select iklan_mulai from ad_campaigns where id = ${campaignId}`;
    if (cur[0]?.iklan_mulai === null) {
      await recordPeriodeIklan(tx, actor, campaignId, 'iklan_mulai', tanggal);
    }
    return res;
  });
}

/** Pelaku mulai otomatis dari cron (preseden `finance.SYSTEM_ACTOR`). */
const SYSTEM_ACTOR: Actor = { employeeId: 'SYSTEM', role: permission.makeRole({ director: true }) };

/**
 * mulaiOtomatis — `[Setting]` → `[Active]` tanpa tombol, di transaksi pemanggil.
 * `iklan_mulai` = tanggal mulai yang diisi advertiser: iklannya sudah berjalan
 * di platform sejak tanggal itu, CDPS hanya mencatatnya.
 */
async function mulaiOtomatis(tx: Queryable, actor: Actor, campaignId: string, tanggalMulai: string): Promise<void> {
  const res = await statemachine.transition(executors(tx).sm, {
    machine: MACHINE_AD_CAMPAIGN, entityType: 'ad_campaign', table: 'ad_campaigns', entityId: campaignId, to: STATUS_ACTIVE, actor,
  });
  if (!res.ok) {
    throw transitionError(res);
  }
  await recordPeriodeIklan(tx, actor, campaignId, 'iklan_mulai', tanggalMulai);
}

/** Hasil satu putaran `mulaiKampanyeOtomatis`. */
export interface MulaiOtomatisResult {
  tanggal: string;
  dimulai: string[];
  /** Tertahan karena ada aset tertaut yang belum `[Approved]`. */
  tertahan: string[];
  gagal: { id: string; alasan: string }[];
}

/**
 * mulaiKampanyeOtomatis (ADS-MULAI-OTOMATIS, instruksi pemilik 2026-12-23) —
 * memulai setiap kampanye `[Setting]` yang tanggal mulainya sudah tiba. Dipanggil
 * cron `/internal/ads/tick`; idempoten (kampanye yang sudah jalan bukan
 * `[Setting]` lagi).
 *
 * Persetujuan Brief TIDAK lagi menahan: iklannya sudah tayang di platform, dan
 * menahannya di CDPS hanya menghilangkan ROAS-nya. Yang tetap ditahan: aset
 * kreatif tertaut yang belum disetujui (atribusi §7), dan Brief milik layanan
 * yang di-void. Satu kampanye gagal tidak menghentikan yang lain.
 */
export async function mulaiKampanyeOtomatis(sql: Sql, today: string = tz.dateString(new Date())): Promise<MulaiOtomatisResult> {
  const out: MulaiOtomatisResult = { tanggal: today, dimulai: [], tertahan: [], gagal: [] };
  const rows = await sql<{ id: string }[]>`
    select c.id from ad_campaigns c join briefs b on b.id = c.brief_id
     where c.status = ${STATUS_SETTING} and c.start_date <= ${today}::date and b.status <> ${BRIEF_STATUS_VOIDED}
     order by c.start_date, c.id`;
  for (const { id } of rows) {
    try {
      await withTransaction(sql, async (tx) => {
        const cur = await tx<{ status: string; start_date: string | Date }[]>`
          select status, start_date from ad_campaigns where id = ${id} for update`;
        if (cur[0]?.status !== STATUS_SETTING) {
          return; // sudah dimulai/diakhiri orang di antara dua query
        }
        if (!(await linkedAssetsAllApproved(tx, id))) {
          out.tertahan.push(id);
          return;
        }
        await mulaiOtomatis(tx, SYSTEM_ACTOR, id, dateStr(cur[0].start_date));
        out.dimulai.push(id);
      });
    } catch (e) {
      out.gagal.push({ id, alasan: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** pauseCampaign drives [Active] → [Paused]. Ads staff/lead or Director. */
export function pauseCampaign(sql: Sql, actor: Actor, campaignId: string): Promise<statemachine.TransitionResult> {
  return driveLifecycle(sql, actor, campaignId, STATUS_PAUSED);
}

/**
 * endCampaign = "Selesai Iklan": drives a campaign to [Ended] (terminal, from
 * [Active], [Paused] or [Setting]). Records `iklan_selesai` when the ad ever
 * started (ADS-PERIODE-IKLAN-AKTUAL) — not before `iklan_mulai`, not in the
 * future. A campaign ended straight from [Setting] never ran: no period.
 */
export function endCampaign(sql: Sql, actor: Actor, campaignId: string, opts: TanggalIklanOpts = {}): Promise<statemachine.TransitionResult> {
  return driveLifecycle(sql, actor, campaignId, STATUS_ENDED, opts);
}

async function driveLifecycle(
  sql: Sql, actor: Actor, campaignId: string, to: string, opts: TanggalIklanOpts = {},
): Promise<statemachine.TransitionResult> {
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    await lockCampaign(tx, campaignId);
    if (!canManageCampaign(actor)) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    let selesai: string | null = null;
    if (to === STATUS_ENDED) {
      const cur = await tx<{ iklan_mulai: string | Date | null }[]>`select iklan_mulai from ad_campaigns where id = ${campaignId}`;
      const mulai = cur[0]?.iklan_mulai ?? null;
      if (mulai !== null) {
        selesai = tanggalIklan(opts);
        if (selesai < dateStr(mulai)) {
          throw new ValidationError(MSG_TANGGAL_SELESAI_SEBELUM_MULAI);
        }
      }
    }
    const res = await statemachine.transition(ex.sm, {
      machine: MACHINE_AD_CAMPAIGN, entityType: 'ad_campaign', table: 'ad_campaigns', entityId: campaignId, to, actor,
    });
    if (!res.ok) {
      throw transitionError(res);
    }
    if (selesai !== null) {
      await recordPeriodeIklan(tx, actor, campaignId, 'iklan_selesai', selesai);
    }
    return res;
  });
}

/**
 * setAdditionalDays sets the Ads Management Date's manual extra-days input
 * (M16 LT-42 — e.g. Lebaran holidays). Ads staff/lead or Director. Never
 * negative; `end_date` (computed by `computeAdsManagementEndDate`) simply moves
 * with it, since nothing derived is stored.
 */
export async function setAdditionalDays(sql: Sql, actor0: Actor, campaignId: string, days: number): Promise<void> {
  const actor = await withLeadTeam(sql, actor0);
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    await lockCampaign(tx, campaignId);
    if (!canManageCampaign(actor)) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    if (!Number.isInteger(days) || days < 0) {
      throw new ValidationError(MSG_NEGATIVE_ADDITIONAL_DAYS);
    }
    const before = await tx<{ additional_days: number }[]>`
      select additional_days from ad_campaigns where id = ${campaignId}`;
    await tx`update ad_campaigns set additional_days = ${days} where id = ${campaignId}`;
    await ex.audit.insertAudit({
      entityType: 'ad_campaign', entityId: campaignId, actorEmployeeId: actor.employeeId,
      action: 'set_additional_days',
      beforeJson: { additional_days: Number(before[0]?.additional_days ?? 0) },
      afterJson: { additional_days: days },
      createdBy: actor.employeeId,
    });
  });
}

/**
 * computeAdsManagementEndDate (M16 §4.2 LT-42) — `end_date` is a READ-ONLY
 * derivation (house rule #4), never stored:
 *   end_date = start_date + durasi_bulan BULAN + additional_days + total_hari_hold
 *
 * The two halves have DIFFERENT units and that is deliberate. `durasi_bulan` is
 * what the client bought — calendar months, added month-wise so a service that
 * starts 31 January and runs one month ends 28 February, not 2 March (`tz
 * .addMonthsToDate`). `additional_days` and `total_hari_hold` are calendar
 * DAYS: they are interruptions to a running period (libur Lebaran, a pause),
 * not extra periods sold, so they push the finish line by exactly the days lost.
 *
 * DEVIASI PRD YANG DISENGAJA: M16 LT-42 spells `durasi_jasa` in calendar days.
 * The owner (Nerissa, COO) re-decided the unit to months on 2026-09-07 (Q1
 * opsi b), because the business sells and contracts in months and D-3 locks the
 * books per month — see `DECISIONS.md` and migration
 * `20260918010000_d0_durasi_bulan_qty_menambah.sql`.
 *
 * `durasi_bulan` comes from the Service the parent Brief hangs on: the tenor
 * the deal sold (`services.durasi_bulan`, FS-6b) when one was chosen, else the
 * MASTER SERVICE LIST version pinned on it
 * (`services.master_service_id`/`master_version_no` — the same pin `msl.ts
 * effectiveAt` reads), defaulting to 0 when neither has one. The order matters
 * for a multi-tenor service: the pinned version is by construction its
 * SHORTEST option (FS-6 `trg_msdo_terpendek`), so reading the version alone
 * would end a 12-month engagement's Ads Management three months in. `total_hari_hold` is NEVER a column — it is summed from
 * the `ad_campaign` machine's own `[Active]->[Paused]->[Active]` transition
 * history in `audit_log` (mirrors `blockedMs()`, M12), so `end_date` moves by
 * itself every time the campaign is resumed and stays fully recomputable from
 * the log. An ONGOING hold (paused right now, not yet resumed) does not extend
 * it yet — the PRD is explicit that the date "bergerak sendiri setiap iklan
 * di-resume", i.e. at resume time, not while still held.
 */
export async function computeAdsManagementEndDate(sql: Queryable, actor0: Actor, campaignId: string): Promise<AdsManagementDate> {
  const actor = await withLeadTeam(sql, actor0);
  await campaignViewGate(sql, actor, campaignId);
  // ADS-PERIODE-IKLAN-AKTUAL: jangkarnya tanggal iklan SUNGGUHAN mulai bila
  // sudah dicatat (keputusan durasi Q4 2026-09-07: "durasi dihitung dari start
  // campaign"), baru tanggal rencana untuk kampanye yang belum pernah jalan.
  const rows = await sql<{ start_date: string | Date; additional_days: number; brief_id: string }[]>`
    select coalesce(iklan_mulai, start_date) as start_date, additional_days, brief_id
      from ad_campaigns where id = ${campaignId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_CAMPAIGN_NOT_FOUND);
  }
  const row = rows[0];
  const startDate = dateStr(row.start_date);
  const additionalDays = Number(row.additional_days);

  // O52 (b): lewat `private.*`, bukan `join services`. Rute ini berjalan di bawah
  // RLS dan join itu membuang barisnya bagi Advertiser ⇒ durasi 0 tanpa galat.
  const msvRows = await sql<{ durasi_bulan: number | null }[]>`
    select private.brief_durasi_bulan(${row.brief_id}) as durasi_bulan`;
  const durasiBulan = Number(msvRows[0]?.durasi_bulan ?? 0);

  const totalHariHold = await computeTotalHariHold(sql, campaignId);
  // Months first, then days. Adding the days first and the months after would
  // give a different date whenever the day-of-month clamps (31 Jan + 3 hari +
  // 1 bulan is 3 Mar; 31 Jan + 1 bulan + 3 hari is 3 Mar too — but 29 Jan + 3
  // hari + 1 bulan is 1 Mar while 29 Jan + 1 bulan + 3 hari is 2 Mar). The
  // period the client bought is the anchor; interruptions extend it afterwards.
  const endDate = tz.addDaysToDate(
    tz.addMonthsToDate(startDate, durasiBulan),
    additionalDays + totalHariHold,
  );
  return { startDate, durasiBulan, additionalDays, totalHariHold, endDate };
}

/**
 * computeTotalHariHold sums CALENDAR days (not hari kerja — Ads Management Date
 * is a subscription-period concept, like `lead_time_restock_hari`, not a
 * production lead-time metric) between each completed `[Active]->[Paused]` and
 * its following `[Paused]->[Active]` in the immutable transition log. An
 * unresolved (still-paused) hold contributes nothing — see function header.
 *
 * Reads through `transisiKampanye`, not `audit_log`: that policy is per-actor, so a
 * pause written by someone else was invisible and the date came out too early.
 */
async function computeTotalHariHold(sql: Queryable, campaignId: string): Promise<number> {
  const rows = (await transisiKampanye(sql, [campaignId])).get(campaignId) ?? [];
  let total = 0;
  let pausedAt: Date | null = null;
  for (const r of rows) {
    if (r.action.endsWith('->[Paused]')) {
      pausedAt = r.createdAt;
    } else if (r.action.endsWith('->[Active]') && pausedAt !== null) {
      total += Math.round((r.createdAt.getTime() - pausedAt.getTime()) / 86400000);
      pausedAt = null;
    }
  }
  return total;
}

/**
 * linkedAssetsAllApproved: every currently-linked Asset is approved (§4 Rule 2 / §12).
 *
 * ADS-REVISI-UI R5 (deviasi §4 Rule 2 / §9.3, DECISIONS 2026-10-05): linking a
 * Creative Asset is OPTIONAL — Shopee Ads never uses one and not every TikTok
 * ad does. Zero linked Assets therefore passes; a linked one must still be
 * [Approved] (the attribution loop §7 must never credit an unapproved Asset).
 */
async function linkedAssetsAllApproved(tx: Queryable, campaignId: string): Promise<boolean> {
  const rows = await tx<{ total: string; approved: string }[]>`
    select count(*) as total,
           coalesce(sum(case when a.status = ${ASSET_STATUS_APPROVED} then 1 else 0 end), 0) as approved
      from ad_campaign_assets aca
      join assets a on a.id = aca.asset_id
     where aca.campaign_id = ${campaignId} and aca.unlinked_at is null`;
  return Number(rows[0].total) === Number(rows[0].approved);
}

// --- Creative Asset linkage (§4 Rule 2) ---

/** linkAsset links an approved Creative Asset of the same client to an Ad Campaign (§4 Rule 2). */
export async function linkAsset(sql: Sql, actor0: Actor, campaignId: string, assetId: string): Promise<void> {
  const actor = await withLeadTeam(sql, actor0);
  return withTransaction(sql, async (tx) => {
    const r = await lockCampaign(tx, campaignId);
    if (!canManageCampaign(actor)) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    await linkAssetTx(tx, actor, r, assetId);
  });
}

async function linkAssetTx(tx: Queryable, actor: Actor, r: CampaignRow, assetId: string): Promise<void> {
  const { clientId, status } = await assetClientAndStatus(tx, assetId);
  if (clientId !== r.clientId) {
    throw new ConflictError(MSG_ASSET_WRONG_CLIENT);
  }
  if (status !== ASSET_STATUS_APPROVED) {
    throw new ConflictError(MSG_ASSET_NOT_APPROVED);
  }
  const existing = await tx<{ n: string }[]>`
    select count(*) as n from ad_campaign_assets where campaign_id = ${r.id} and asset_id = ${assetId} and unlinked_at is null`;
  if (Number(existing[0].n) > 0) {
    throw new ConflictError(MSG_ASSET_ALREADY_LINKED);
  }
  await tx`insert into ad_campaign_assets (campaign_id, asset_id, created_by) values (${r.id}, ${assetId}, ${actor.employeeId})`;
  await executors(tx).audit.insertAudit({
    entityType: 'ad_campaign', entityId: r.id, actorEmployeeId: actor.employeeId, action: 'asset_linked',
    beforeJson: null, afterJson: { asset_id: assetId }, createdBy: actor.employeeId,
  });
}

/** unlinkAsset removes a currently-linked Asset (sets unlinked_at, never deletes — rule 3). */
export async function unlinkAsset(sql: Sql, actor0: Actor, campaignId: string, assetId: string): Promise<void> {
  const actor = await withLeadTeam(sql, actor0);
  return withTransaction(sql, async (tx) => {
    const r = await lockCampaign(tx, campaignId);
    if (!canManageCampaign(actor)) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    await unlinkAssetTx(tx, actor, r, assetId);
  });
}

async function unlinkAssetTx(tx: Queryable, actor: Actor, r: CampaignRow, assetId: string): Promise<void> {
  const res = await tx`
    update ad_campaign_assets set unlinked_at = now()
     where campaign_id = ${r.id} and asset_id = ${assetId} and unlinked_at is null`;
  if (res.count === 0) {
    throw new ConflictError(MSG_ASSET_NOT_LINKED);
  }
  await executors(tx).audit.insertAudit({
    entityType: 'ad_campaign', entityId: r.id, actorEmployeeId: actor.employeeId, action: 'asset_unlinked',
    beforeJson: null, afterJson: { asset_id: assetId }, createdBy: actor.employeeId,
  });
}

/** assetClientAndStatus returns the Client an Asset belongs to (via Brief→Service) + its status. */
async function assetClientAndStatus(tx: Queryable, assetId: string): Promise<{ clientId: string; status: string }> {
  const rows = await tx<{ client_id: string; status: string }[]>`
    select sv.client_id, a.status
      from assets a join briefs b on b.id = a.brief_id join services sv on sv.id = b.service_id
     where a.id = ${assetId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_ASSET_NOT_FOUND);
  }
  return { clientId: rows[0].client_id, status: rows[0].status };
}

/** currentlyLinkedAssets returns the Asset IDs currently linked (unlinked_at IS NULL), ordered. */
async function currentlyLinkedAssets(sql: Queryable, campaignId: string): Promise<string[]> {
  const rows = await sql<{ asset_id: string }[]>`
    select asset_id from ad_campaign_assets where campaign_id = ${campaignId} and unlinked_at is null order by asset_id`;
  return rows.map((r) => r.asset_id);
}

// --- Optimization Log (§6) ---

/**
 * logOptimization records one Optimization entry (§6). Ads staff/lead or Director;
 * the owning AM may also record one. A >50% Budget change requires AM/SPV-Ads
 * authority (M8-OA-3); a Creative Swap atomically re-points the Asset linkage.
 */
export async function logOptimization(sql: Sql, actor0: Actor, campaignId: string, input: OptimizationInput): Promise<Optimization> {
  const actor = await withLeadTeam(sql, actor0);
  const now = new Date();
  return withTransaction(sql, async (tx) => {
    const ex = executors(tx);
    const r = await lockCampaign(tx, campaignId);
    if (!canManageCampaign(actor) && actor.employeeId !== r.ownerAm) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    const changeType = (input.changeType ?? '').trim();
    if (changeType === '') {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (!VALID_CHANGE_TYPES.has(changeType)) {
      throw new ValidationError(MSG_INVALID_CHANGE_TYPE);
    }
    let before = (input.beforeValue ?? '').trim();
    let after = (input.afterValue ?? '').trim();
    const oldAsset = (input.oldAssetId ?? '').trim();
    const newAsset = (input.newAssetId ?? '').trim();
    if (changeType === 'Creative Swap') {
      if (oldAsset === '' || newAsset === '') {
        throw new ValidationError(bi.INCOMPLETE_DATA);
      }
      if (before === '') before = oldAsset;
      if (after === '') after = newAsset;
    }
    if (before === '' || after === '' || (input.reason ?? '').trim() === '') {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    // §6 Rule 3 / M8-OA-3: a >50% Budget change needs sign-off authority.
    if (changeType === 'Budget' && budgetChangeOver50(before, after) && !hasBudgetSignOff(actor, r.ownerAm)) {
      throw new ForbiddenError(MSG_BUDGET_APPROVAL_REQUIRED);
    }
    if (changeType === 'Creative Swap') {
      await unlinkAssetTx(tx, actor, r, oldAsset);
      await linkAssetTx(tx, actor, r, newAsset);
    }

    const id = await ex.ident.identNext('OPT', now);
    const reason = input.reason.trim();
    await tx`
      insert into optimization_logs (id, campaign_id, change_type, before_value, after_value, reason, actor, created_by)
      values (${id}, ${campaignId}, ${changeType}, ${before}, ${after}, ${reason}, ${actor.employeeId}, ${actor.employeeId})`;
    await ex.audit.insertAudit({
      entityType: 'ad_campaign', entityId: campaignId, actorEmployeeId: actor.employeeId, action: 'optimization_logged',
      beforeJson: null, afterJson: { optimization_id: id, change_type: changeType, before, after }, createdBy: actor.employeeId,
    });
    return { id, campaignId, changeType, beforeValue: before, afterValue: after, reason, actor: actor.employeeId, createdAt: now };
  });
}

/** budgetChangeOver50 reports whether |after-before| exceeds 50% of before (unparseable/≤0 before → true). */
function budgetChangeOver50(before: string, after: string): boolean {
  let b: money.Money;
  try {
    b = money.parse(before);
  } catch {
    return true; // unparseable "before" → cannot verify below threshold → gate
  }
  let a: money.Money;
  try {
    a = money.parse(after);
  } catch {
    throw new ValidationError(MSG_BAD_AMOUNT);
  }
  if (b <= 0n) {
    return true;
  }
  let diff = a - b;
  if (diff < 0n) {
    diff = -diff;
  }
  return 2n * diff > b; // |after-before| / before > 0.5
}

// --- Metric Entries (§5) + attribution feedback (§7) ---

/**
 * logMetricEntry records one periodic Metric Entry (§5 Flow 1) and refreshes the
 * Attributed GMV of every Asset the entry touched (§7 Flow 1). Ads staff/lead or
 * Director. Spend/GMV are additive raw inputs; running totals + ROAS derive on read.
 */
export async function logMetricEntry(sql: Sql, actor0: Actor, campaignId: string, input: MetricInput): Promise<MetricEntry> {
  const actor = await withLeadTeam(sql, actor0);
  const now = new Date();
  return withTransaction(sql, async (tx) => {
    const r = await lockCampaign(tx, campaignId);
    if (!canManageCampaign(actor)) {
      throw new ForbiddenError(MSG_CAMPAIGN_MANAGE_FORBIDDEN);
    }
    if (r.status === STATUS_ENDED) {
      throw new ConflictError(MSG_CAMPAIGN_ENDED);
    }
    const method = (input.entryMethod ?? '').trim();
    if ((input.periodStart ?? '').trim() === '' || (input.periodEnd ?? '').trim() === '' ||
      (input.spend ?? '').trim() === '' || (input.gmv ?? '').trim() === '' || method === '') {
      throw new ValidationError(bi.INCOMPLETE_DATA);
    }
    if (!VALID_ENTRY_METHODS.has(method)) {
      throw new ValidationError(MSG_INVALID_ENTRY_METHOD);
    }
    let spend: money.Money;
    let gmv: money.Money;
    try {
      spend = money.parse(input.spend);
      gmv = money.parse(input.gmv);
    } catch {
      throw new ValidationError(MSG_BAD_AMOUNT);
    }
    if (spend < 0n || gmv < 0n) {
      throw new ValidationError(MSG_NEGATIVE_AMOUNT);
    }
    // T-3: raw platform counts are optional but, when present, must be
    // non-negative whole numbers (they are Σ-summed into blended CTR/CVR/CPC/CPM).
    const clicks = validCount(input.clicks);
    const impressions = validCount(input.impressions);
    const conversions = validCount(input.conversions);
    const [pStart, pEnd] = parsePeriod(input.periodStart, input.periodEnd);

    return writeMetricEntryRow(tx, r, campaignId, now, {
      periodStart: pStart, periodEnd: pEnd, spend, gmv,
      ctr: input.ctr ?? null, cvr: input.cvr ?? null, clicks, impressions, conversions,
      entryMethod: method, actorEmployeeId: actor.employeeId, auditExtra: null, pdtScope: null,
    });
  });
}

/**
 * Shared write for one §9.4 Metric Entry — the exact insert/snapshot/audit/
 * attribution/ROAS-streak sequence, factored out so `logMetricEntry` (a direct
 * Ads-division action, gated by `canManageCampaign`) and
 * `insertMetricEntryFromReportEngine` (an ENGINE write, SH-06 — see below, gated
 * by its OWN caller's write-scope instead) can never drift apart. `r` must
 * already be a locked, non-`[Ended]` campaign row — both callers check that
 * themselves, at the point where their own error messages/gates apply.
 */
async function writeMetricEntryRow(
  tx: TransactionSql, r: CampaignRow, campaignId: string, now: Date,
  args: {
    periodStart: string; periodEnd: string; spend: money.Money; gmv: money.Money;
    ctr: number | null; cvr: number | null;
    clicks: number | null; impressions: number | null; conversions: number | null;
    entryMethod: string; actorEmployeeId: string;
    /** Extra fields merged into the audit row's `afterJson` — provenance for engine-written entries (SH-06). */
    auditExtra: Record<string, unknown> | null;
    /** M20 E-03: PDT hapus-tulis-ulang scope tag (`ck_mtr_pdt_scope`) — null/null/null for every non-PDT caller. */
    pdtScope: { clientPlatformId: number; periode: string } | null;
  },
): Promise<MetricEntry> {
  const ex = executors(tx);
  const id = await ex.ident.identNext('MTR', now);
  await tx`
    insert into metric_entries (id, campaign_id, period_start, period_end, spend, gmv, ctr, cvr,
      clicks, impressions, conversions, entry_method, entered_by, created_by,
      source, pdt_client_platform_id, pdt_periode)
    values (${id}, ${campaignId}, ${args.periodStart}, ${args.periodEnd}, ${money.decimal(args.spend)}, ${money.decimal(args.gmv)},
      ${args.ctr}, ${args.cvr},
      ${args.clicks}, ${args.impressions}, ${args.conversions}, ${args.entryMethod}, ${args.actorEmployeeId}, ${args.actorEmployeeId},
      ${args.pdtScope ? 'pdt' : null}, ${args.pdtScope?.clientPlatformId ?? null}, ${args.pdtScope?.periode ?? null})`;
  // §7 Flow 1: snapshot the linked Assets at this moment (Creative-Swap-safe basis).
  const linked = await currentlyLinkedAssets(tx, campaignId);
  for (const assetId of linked) {
    await tx`insert into metric_entry_assets (metric_entry_id, asset_id) values (${id}, ${assetId})`;
  }
  await ex.audit.insertAudit({
    entityType: 'ad_campaign', entityId: campaignId, actorEmployeeId: args.actorEmployeeId, action: 'metric_entry_logged',
    beforeJson: null,
    afterJson: {
      metric_entry_id: id, spend: money.decimal(args.spend), gmv: money.decimal(args.gmv), linked_assets: linked,
      ...(args.auditExtra ?? {}),
    },
    createdBy: args.actorEmployeeId,
  });
  // §7 Flow 1: recompute Attributed GMV for each Asset this entry touched.
  for (const assetId of linked) {
    await recomputeAssetAttribution(tx, assetId);
  }
  // §8 Rule 4 / M8-OA-5 (C4): escalate when ROAS falls below target for 2
  // consecutive periods. Emit exactly at the transition to a streak of 2 — the
  // entry just inserted is what moved it there — so this fires once per episode
  // without a marker column (a 3rd under-target period keeps streak >= 3 and
  // does not re-emit; a good period resets it, and a fresh 2-streak re-fires).
  if (await computeUnderTargetStreak(tx, campaignId, r.targetKpi) === 2) {
    await notification.emit(ex.notify, {
      event: notification.EVENTS.AdsRoasUnderperforming,
      entityType: 'ad_campaign', entityId: campaignId, actor: args.actorEmployeeId,
      division: ADS_DIVISION,
      explicitRecipients: r.ownerAm ? [r.ownerAm] : [],
    });
  }
  return {
    id, campaignId, periodStart: args.periodStart, periodEnd: args.periodEnd,
    spend: Number(args.spend) / 100, gmv: Number(args.gmv) / 100,
    entryMethod: args.entryMethod, enteredBy: args.actorEmployeeId, createdAt: now,
  };
}

/**
 * insertMetricEntryFromReportEngine — SH-06: the Shopee Report Engine's own
 * write of a Metric Entry (`entry_method='File Export'`) parsed straight from
 * an uploaded export, so RM-C (M6D §"SECTION RM-C") reads `otomatis` GMV/Spend
 * from Ads without the AM re-typing what the report already carries.
 *
 * Deliberately does NOT gate on `canManageCampaign` — the caller (an Account
 * AM creating a CLIENT'S report, `report.ts::createReportShopee`) is not
 * necessarily Ads division, and this is not "an Ads-division action on this
 * campaign" in the §9.1 sense; it is the report engine's own derived write,
 * same class as `report.ts::recomputeTotalSales` writing `clients.total_sales`
 * without an Ads/Finance gate. The MONEY invariants `logMetricEntry` enforces
 * (non-negative, campaign not `[Ended]`, campaign must exist) are enforced
 * here too — only the ACTOR gate differs; the two entrypoints otherwise share
 * `writeMetricEntryRow` so nothing else can drift.
 *
 * Must run inside the CALLER's transaction (report creation) — takes `tx`
 * directly, like `report.ts::recomputeTotalSales`, not `sql`/`withTransaction`.
 */
export async function insertMetricEntryFromReportEngine(
  tx: TransactionSql, actorEmployeeId: string, campaignId: string,
  input: { periodStart: string; periodEnd: string; spend: string; gmv: string },
  auditExtra: Record<string, unknown>,
): Promise<MetricEntry> {
  const now = new Date();
  const r = await lockCampaign(tx, campaignId);
  if (r.status === STATUS_ENDED) {
    throw new ConflictError(MSG_CAMPAIGN_ENDED);
  }
  let spend: money.Money;
  let gmv: money.Money;
  try {
    spend = money.parse(input.spend);
    gmv = money.parse(input.gmv);
  } catch {
    throw new ValidationError(MSG_BAD_AMOUNT);
  }
  if (spend < 0n || gmv < 0n) {
    throw new ValidationError(MSG_NEGATIVE_AMOUNT);
  }
  const [pStart, pEnd] = parsePeriod(input.periodStart, input.periodEnd);
  return writeMetricEntryRow(tx, r, campaignId, now, {
    periodStart: pStart, periodEnd: pEnd, spend, gmv,
    ctr: null, cvr: null, clicks: null, impressions: null, conversions: null,
    entryMethod: 'File Export', actorEmployeeId, auditExtra, pdtScope: null,
  });
}

/**
 * findOverlappingShopeeAdsCampaigns — candidates for SH-06 auto-attribution:
 * this client's ACTIVE `Shopee Ads` campaigns whose [start_date, end_date]
 * overlaps the report's [periodeMulai, periodeAkhir]. Read-only (no lock —
 * `insertMetricEntryFromReportEngine` locks each campaign it actually writes
 * to); the caller decides the split, this only resolves the candidate set.
 */
export async function findOverlappingShopeeAdsCampaigns(
  sql: Queryable, clientId: string, periodeMulai: string, periodeAkhir: string,
): Promise<{ id: string; ownerAm: string | null }[]> {
  const rows = await sql<{ id: string; assigned_am_id: string | null }[]>`
    select c.id, cl.assigned_am_id
      from ad_campaigns c join clients cl on cl.id = c.client_id
     where c.client_id = ${clientId} and c.platform = 'Shopee Ads' and c.status = ${STATUS_ACTIVE}
       and c.start_date <= ${periodeAkhir} and (c.end_date is null or c.end_date >= ${periodeMulai})
     order by c.id`;
  return rows.map((r) => ({ id: r.id, ownerAm: r.assigned_am_id }));
}

// ===========================================================================
// M20 E-03: entri metrik Ads dari laporan PDT (ROAS Attainment)
// ---------------------------------------------------------------------------
// PDT's `client_platforms.platform` vocabulary ('Shopee'/'TikTok Shop'/...)
// is NOT `ad_campaigns.platform` ('Shopee Ads'/'TikTok Shop Ads'/'Social
// Ads') — this is the crosswalk, owned here since it is this module's own
// vocabulary. Platforms with no Ads-division equivalent today (Tokopedia,
// Lazada, Others) map to null: structurally moot, not an open question — no
// `ad_campaigns.platform` value exists for them to match against.
const PDT_PLATFORM_KE_ADS: Readonly<Record<string, string>> = {
  Shopee: 'Shopee Ads',
  'TikTok Shop': 'TikTok Shop Ads',
};

export function pdtPlatformKeAdsPlatform(clientPlatform: string): string | null {
  return PDT_PLATFORM_KE_ADS[clientPlatform] ?? null;
}

/**
 * findOverlappingAdCampaignsPdt — E-03's candidate set: this client's campaigns
 * on that Ads platform that REALLY RAN at least one day of the calendar month
 * `periodeMulaiBulan`.
 *
 * ADS-ROAS-BULAN-TAYANG (2026-12-23): the test is the ACTUAL period
 * (`iklan_mulai`..`iklan_selesai`, minus paused days), not "is it [Active] right
 * now". Reports publish AFTER the month closes, so a campaign ended or paused in
 * between used to lose the ROAS of a month it fully ran. The planned `end_date`
 * no longer excludes anything either — an `[Active]` campaign past its plan is
 * still running. The set therefore stays the same however often it is
 * recomputed, which `pdt.rekonsiliasiMetrikAdsPdt` relies on.
 */
export async function findOverlappingAdCampaignsPdt(
  sql: Queryable, clientId: string, platform: string, periodeMulaiBulan: string,
): Promise<{ id: string; ownerAm: string | null }[]> {
  const rows = await sql<{
    id: string; assigned_am_id: string | null; mulai: string | Date; selesai: string | Date | null; akhir_bulan: string | Date;
  }[]>`
    select c.id, cl.assigned_am_id, coalesce(c.iklan_mulai, c.start_date) as mulai, c.iklan_selesai as selesai,
           (${periodeMulaiBulan}::date + interval '1 month' - interval '1 day')::date as akhir_bulan
      from ad_campaigns c join clients cl on cl.id = c.client_id
     where c.client_id = ${clientId} and c.platform = ${platform}
       and (c.status = ${STATUS_ACTIVE} or (c.status in (${STATUS_PAUSED}, ${STATUS_ENDED}) and c.iklan_mulai is not null))
       and coalesce(c.iklan_mulai, c.start_date) <= (${periodeMulaiBulan}::date + interval '1 month' - interval '1 day')::date
       and (c.iklan_selesai is null or c.iklan_selesai >= ${periodeMulaiBulan}::date)
     order by c.id`;
  if (rows.length === 0) {
    return [];
  }
  const transisi = await transisiKampanye(sql, rows.map((r) => r.id));
  return rows
    .filter((r) => {
      const mulai = dateStr(r.mulai);
      const akhir = dateStr(r.akhir_bulan);
      const selesai = r.selesai === null ? akhir : dateStr(r.selesai);
      return hariAktifDalamRentang(
        transisi.get(r.id) ?? [],
        mulai > periodeMulaiBulan ? mulai : periodeMulaiBulan,
        selesai < akhir ? selesai : akhir,
      ) > 0;
    })
    .map((r) => ({ id: r.id, ownerAm: r.assigned_am_id }));
}

/**
 * insertAdsMetricEntryFromPdt — E-03's engine write, the PDT counterpart to
 * `insertMetricEntryFromReportEngine` (SH-06): same money invariants
 * (non-negative), same `writeMetricEntryRow` so
 * nothing about the shared insert/snapshot/audit/attribution/ROAS-streak
 * sequence can drift, `entry_method='File Export'` (data extracted from an
 * uploaded PDT export, same class as SH-06 — not a new value to teach the
 * FE). The one difference: `pdtScope` tags the row for
 * `deletePdtAdsMetricEntries`'s later hapus-tulis-ulang (`ck_mtr_pdt_scope`).
 */
export async function insertAdsMetricEntryFromPdt(
  tx: TransactionSql, actorEmployeeId: string, campaignId: string,
  input: { periodStart: string; periodEnd: string; spend: string; gmv: string },
  auditExtra: Record<string, unknown>,
  pdtScope: { clientPlatformId: number; periode: string },
): Promise<MetricEntry> {
  const now = new Date();
  // `[Ended]` TIDAK ditolak di sini (beda dari `logMetricEntry`): kandidatnya
  // sudah disaring `findOverlappingAdCampaignsPdt` ke kampanye yang memang
  // tayang di bulan itu, dan laporan selalu terbit sesudah bulannya lewat.
  const r = await lockCampaign(tx, campaignId);
  let spend: money.Money;
  let gmv: money.Money;
  try {
    spend = money.parse(input.spend);
    gmv = money.parse(input.gmv);
  } catch {
    throw new ValidationError(MSG_BAD_AMOUNT);
  }
  if (spend < 0n || gmv < 0n) {
    throw new ValidationError(MSG_NEGATIVE_AMOUNT);
  }
  const [pStart, pEnd] = parsePeriod(input.periodStart, input.periodEnd);
  return writeMetricEntryRow(tx, r, campaignId, now, {
    periodStart: pStart, periodEnd: pEnd, spend, gmv,
    ctr: null, cvr: null, clicks: null, impressions: null, conversions: null,
    entryMethod: 'File Export', actorEmployeeId, auditExtra, pdtScope,
  });
}

/**
 * deletePdtAdsMetricEntries — the "hapus" half of E-03's hapus-tulis-ulang
 * (owner decision, `docs/DECISIONS.md` M20-E03-ADS-METRIC-ENTRIES). Scoped
 * STRICTLY to `source='pdt'` rows tagged with this exact
 * (client_platform_id, periode) — a non-PDT row can never match (
 * `ck_mtr_pdt_scope` guarantees `source`/`pdt_client_platform_id`/
 * `pdt_periode` only ever co-occur), so this can never touch a manual or
 * M14 SH-06 entry.
 *
 * `metric_entries` is documented "additive" (migrasi 20260722055644) and
 * `metric_entry_assets`/`recomputeAssetAttribution` assume every row is
 * IMMUTABLE (§7 docblock: "a full recompute over immutable rows") — this is
 * the first delete path this table has ever had. To keep that invariant
 * true for every OTHER reader, a delete here is never a bare SQL DELETE:
 * the linked-asset snapshot rows for the doomed entries are removed first
 * (FK from `metric_entry_assets` to `metric_entries` has no ON DELETE
 * CASCADE), then every Asset that WAS linked to one of those entries gets
 * its Attributed GMV recomputed — otherwise a stale higher number would
 * survive the delete.
 */
export async function deletePdtAdsMetricEntries(
  tx: TransactionSql, clientPlatformId: number, periode: string,
): Promise<void> {
  const doomed = await tx<{ id: string }[]>`
    select id from metric_entries
     where source = 'pdt' and pdt_client_platform_id = ${clientPlatformId} and pdt_periode = ${periode}::date`;
  if (doomed.length === 0) return;
  const doomedIds = doomed.map((d) => d.id);

  const linkedAssets = await tx<{ asset_id: string }[]>`
    select distinct asset_id from metric_entry_assets where metric_entry_id = any(${doomedIds})`;

  await tx`delete from metric_entry_assets where metric_entry_id = any(${doomedIds})`;
  await tx`delete from metric_entries where id = any(${doomedIds})`;

  for (const { asset_id: assetId } of linkedAssets) {
    await recomputeAssetAttribution(tx, assetId);
  }
}

/**
 * recomputeAssetAttribution rebuilds one Asset's Attributed GMV from scratch (§7)
 * over every Metric Entry that snapshotted it, across all campaigns: each entry
 * contributes entry.gmv ÷ (Assets in that entry's snapshot). A full recompute over
 * immutable rows — idempotent, recomputable (rule 4). Minor-unit floor drops
 * sub-rupiah remainders (never surfaced in IDR display, rule 7).
 */
async function recomputeAssetAttribution(tx: Queryable, assetId: string): Promise<void> {
  const rows = await tx<{ gmv: string; n: string }[]>`
    select me.gmv, cnt.n
      from metric_entry_assets mea
      join metric_entries me on me.id = mea.metric_entry_id
      join (select metric_entry_id, count(*) as n from metric_entry_assets group by metric_entry_id) cnt
        on cnt.metric_entry_id = mea.metric_entry_id
     where mea.asset_id = ${assetId}`;
  let total = 0n;
  for (const row of rows) {
    const gmv = money.parse(row.gmv);
    const n = BigInt(row.n);
    if (n > 0n) {
      total += gmv / n; // equal split, minor-unit floor
    }
  }
  await tx`update assets set attributed_gmv = ${money.decimal(total)} where id = ${assetId}`;
}

// --- Reads (§5 derived) ---

/** getCampaign returns an Ad Campaign with its derived metrics, if the actor may view it (§9.1). */
export async function getCampaign(sql: Queryable, actor0: Actor, campaignId: string): Promise<Campaign> {
  const actor = await withLeadTeam(sql, actor0);
  const rows = await sql<
    { id: string; brief_id: string; client_id: string; platform: string; objective: string; budget: string;
      start_date: string | Date; end_date: string | Date | null; target_kpi: string; status: string; created_by: string;
      created_at: Date; assigned_am_id: string | null; tipe_iklan: string; additional_days: number;
      source_creative_brief_id: string | null; iklan_mulai: string | Date | null; iklan_selesai: string | Date | null;
      riset_run_id: string | null; riset_sku: unknown; riset_video: unknown }[]
  >`
    select c.id, c.brief_id, c.client_id, c.platform, c.objective, c.budget, c.start_date, c.end_date,
           c.target_kpi, c.status, c.created_by, c.created_at, cl.assigned_am_id, c.tipe_iklan, c.additional_days,
           c.iklan_mulai, c.iklan_selesai, c.riset_run_id, c.riset_sku, c.riset_video,
           -- B-5/K-3: Brief Creative sumber, lewat private.* dan BUKAN lewat
           -- "left join briefs".
           --
           -- Join itu adalah versi pertama, dan ia SALAH: rute ini berjalan
           -- readAsActor, briefs_select nol arm staff divisi, jadi join-nya
           -- mengembalikan NULL untuk SATU-SATUNYA divisi yang memakai field
           -- ini (Ads). LEFT join tidak membuang barisnya — ia meng-NULL-kan
           -- kolomnya, jadi filter picker aset diam-diam tidak pernah berlaku.
           -- Nol galat, nol 403, seluruh test hijau (koneksi tes domain
           -- BYPASSRLS). Ditemukan UAT peramban. Kelas O52.
           private.brief_source_creative_id(c.brief_id) as source_creative_brief_id
      from ad_campaigns c
      join clients cl on cl.id = c.client_id
     where c.id = ${campaignId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_CAMPAIGN_NOT_FOUND);
  }
  const row = rows[0];
  if (!canViewCampaign(actor, row.assigned_am_id ?? '')) {
    throw new ForbiddenError(MSG_CAMPAIGN_VIEW_FORBIDDEN);
  }
  const budget = money.parse(row.budget);
  const derived = await fillDerived(sql, campaignId, row.target_kpi);
  const now = new Date();
  const periode = periodeIklan(row.iklan_mulai, row.iklan_selesai, now);
  return {
    id: row.id, briefId: row.brief_id, clientId: row.client_id, platform: row.platform, objective: row.objective,
    budget: Number(budget) / 100, budgetDisplay: money.format(budget), startDate: dateStr(row.start_date),
    endDate: row.end_date === null ? '' : dateStr(row.end_date), targetKpi: row.target_kpi, status: row.status,
    createdBy: row.created_by, createdAt: row.created_at, tipeIklan: row.tipe_iklan,
    additionalDays: Number(row.additional_days),
    ...periode,
    ...estimasiBudget(budget, periode, (await transisiKampanye(sql, [campaignId])).get(campaignId) ?? [], now),
    sourceCreativeBriefId: row.source_creative_brief_id ?? '',
    riset: risetDariRow(row.riset_run_id, row.riset_sku, row.riset_video), ...derived,
  };
}

// --- Target KPI warisan brief (ADS-REVISI-UI R3) ---

/** Where an inherited Target KPI came from: the STR- Strategy, the M6B Plan row, or nowhere. */
export type SumberKpi = 'strategi' | 'plan' | '';

/** Whole-rupiah "Rp 20.000.000" — no decimals, so `parseGmvTarget` reads it back exactly. */
function rupiahBulat(m: money.Money): string {
  const whole = (m < 0n ? -m : m) / 100n;
  return `Rp ${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** Trim a numeric column value ("4.00" → "4", "2.500" → "2.5"). */
function angkaRingkas(v: string): string {
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : v.trim();
}

/**
 * formatKpiWarisan composes the campaign Target KPI text from a brief's AM-set
 * targets. Structured Strategy points win (in the fixed GMV/ROAS/CTR/CVR order,
 * " / "-joined so `parseGmvTarget`/`parseRoasTarget` read each one); the
 * Strategy's free-text catatan is used only when it has no structured point;
 * then the M6B Plan row's Hasil Diharapkan (PC-11). `''` = the brief carries no
 * KPI and the Advertiser must type one. Exported for tests.
 */
export function formatKpiWarisan(r: {
  targetGmv: string | null; targetRoas: string | null; targetCtr: string | null; targetCvr: string | null;
  catatanKpi: string | null; hasilDiharapkan: string | null;
}): { teks: string; sumber: SumberKpi } {
  const parts: string[] = [];
  if (r.targetGmv !== null && r.targetGmv.trim() !== '') parts.push(`GMV ≥ ${rupiahBulat(money.parse(r.targetGmv))}`);
  if (r.targetRoas !== null && r.targetRoas.trim() !== '') parts.push(`ROAS ≥ ${angkaRingkas(r.targetRoas)}x`);
  if (r.targetCtr !== null && r.targetCtr.trim() !== '') parts.push(`CTR ≥ ${angkaRingkas(r.targetCtr)}%`);
  if (r.targetCvr !== null && r.targetCvr.trim() !== '') parts.push(`CVR ≥ ${angkaRingkas(r.targetCvr)}%`);
  if (parts.length > 0) {
    return { teks: parts.join(' / '), sumber: 'strategi' };
  }
  const catatan = (r.catatanKpi ?? '').trim();
  if (catatan !== '') {
    return { teks: catatan, sumber: 'strategi' };
  }
  const hasil = (r.hasilDiharapkan ?? '').trim();
  if (hasil !== '') {
    return { teks: hasil, sumber: 'plan' };
  }
  return { teks: '', sumber: '' };
}

async function kpiWarisan(sql: Queryable, briefId: string): Promise<{ teks: string; sumber: SumberKpi }> {
  const rows = await sql<{
    target_gmv: string | null; target_roas: string | null; target_ctr: string | null; target_cvr: string | null;
    target_kpi: string | null; hasil_diharapkan: string | null;
  }[]>`
    select sp.target_gmv, sp.target_roas, sp.target_ctr, sp.target_cvr, sp.target_kpi, pr.hasil_diharapkan
      from briefs b
      left join strategy_plans sp on sp.id = b.strategy_id
      left join plan_row pr on pr.id = b.plan_row_id
     where b.id = ${briefId}`;
  if (rows.length === 0) {
    return { teks: '', sumber: '' };
  }
  const r = rows[0];
  return formatKpiWarisan({
    targetGmv: r.target_gmv, targetRoas: r.target_roas, targetCtr: r.target_ctr, targetCvr: r.target_cvr,
    catatanKpi: r.target_kpi, hasilDiharapkan: r.hasil_diharapkan,
  });
}

/** kpiWarisanBrief — the inherited Target KPI text createCampaign stores (`''` = none). */
async function kpiWarisanBrief(tx: Queryable, briefId: string): Promise<string> {
  return (await kpiWarisan(tx, briefId)).teks;
}

/**
 * targetKpiBrief (GET /briefs/{id}/ads-target-kpi) — the Target KPI the create
 * form shows read-only. Runs service-role (Strategy/Plan rows are not readable by
 * Ads under RLS) behind the campaign gates: an Ads Brief, read by whoever may
 * create (`canManageCampaign`) or view (`canViewCampaign`) its campaigns.
 */
export async function targetKpiBrief(sql: Queryable, actor0: Actor, briefId: string): Promise<{ targetKpi: string; sumber: SumberKpi }> {
  const actor = await withLeadTeam(sql, actor0);
  const rows = await sql<{ assigned_division: string; assigned_am_id: string | null }[]>`
    select b.assigned_division, cl.assigned_am_id
      from briefs b join services sv on sv.id = b.service_id join clients cl on cl.id = sv.client_id
     where b.id = ${briefId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  if (rows[0].assigned_division !== ADS_DIVISION) {
    throw new ConflictError(MSG_NOT_ADS_BRIEF);
  }
  if (!canManageCampaign(actor) && !canViewCampaign(actor, rows[0].assigned_am_id ?? '')) {
    throw new ForbiddenError(MSG_CAMPAIGN_VIEW_FORBIDDEN);
  }
  const k = await kpiWarisan(sql, briefId);
  return { targetKpi: k.teks, sumber: k.sumber };
}

// --- Daftar kampanye (ADS-REVISI-UI R4) ---

/** One row of the campaign list (`GET /campaigns`). */
export interface CampaignListRow {
  id: string;
  briefId: string;
  clientId: string;
  /** clients.nama_pic — "nama klien"; `''` bila baris klien tak terbaca. */
  clientNama: string;
  /** clients.toko — "toko klien". */
  clientToko: string;
  platform: string;
  tipeIklan: string;
  objective: string;
  budget: number;
  budgetDisplay: string;
  startDate: string;
  endDate: string;
  status: string;
  iklanMulai: string;
  iklanSelesai: string;
  hariIklanBerjalan: number | null;
  hariIklanAktif: number | null;
  estimasiBudgetTerpakai: number | null;
  estimasiBudgetTerpakaiDisplay: string;
  createdBy: string;
  createdByNama: string;
  createdAt: Date;
}

export interface ListCampaignsOpts {
  /** Filter pembuat (employee id). Diabaikan untuk staff Ads — mereka selalu melihat milik sendiri. */
  advertiser?: string;
  /** Cari nama klien / nama toko / ID kampanye (substring, case-insensitive). */
  q?: string;
  now?: Date;
}

const LIST_CAMPAIGNS_LIMIT = 500;

/**
 * listCampaigns — the Ad Campaigns visible to the actor, newest first (R4: "list
 * semua campaign yang sudah dibuat per orang dengan detail nama klien, toko klien,
 * tanggal buat campaign"). Row scope is RLS (`ad_campaigns_select`: read-all /
 * pembuat / AM pemilik / Lead Ads); on top of it an Ads STAFF actor is pinned to
 * their own campaigns (Phase 0 §4: staff = own data). Run under `readAsActor`.
 */
export async function listCampaigns(sql: Queryable, actor: Actor, opts: ListCampaignsOpts = {}): Promise<CampaignListRow[]> {
  const isAdsStaff = permission.inDivision(actor, ADS_DIVISION) && permission.isStaffOrTeamLead(actor) &&
    !actor.role.director && !permission.canReadAll(actor);
  const advertiser = isAdsStaff ? actor.employeeId : (opts.advertiser ?? '').trim();
  const term = (opts.q ?? '').trim();
  const pattern = term === '' ? null : `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await sql<{
    id: string; brief_id: string; client_id: string; client_nama: string | null; client_toko: string | null;
    platform: string; tipe_iklan: string; objective: string; budget: string; start_date: string | Date;
    end_date: string | Date | null; status: string; iklan_mulai: string | Date | null; iklan_selesai: string | Date | null;
    created_by: string; created_by_nama: string | null; created_at: Date;
  }[]>`
    select c.id, c.brief_id, c.client_id, cl.nama_pic as client_nama, private.client_toko(c.client_id) as client_toko,
           c.platform, c.tipe_iklan, c.objective, c.budget, c.start_date, c.end_date, c.status,
           c.iklan_mulai, c.iklan_selesai, c.created_by,
           private.employee_display_name(c.created_by) as created_by_nama, c.created_at
      from ad_campaigns c
      left join clients cl on cl.id = c.client_id
     where (${advertiser === '' ? null : advertiser}::text is null or c.created_by = ${advertiser})
       and (${pattern}::text is null
            or cl.nama_pic ilike ${pattern}
            or private.client_toko(c.client_id) ilike ${pattern}
            or c.id ilike ${pattern})
     order by c.created_at desc, c.id desc
     limit ${LIST_CAMPAIGNS_LIMIT}`;
  const now = opts.now ?? new Date();
  const transisi = await transisiKampanye(sql, rows.map((r) => r.id));
  return rows.map((r) => {
    const budget = money.parse(r.budget);
    const periode = periodeIklan(r.iklan_mulai, r.iklan_selesai, now);
    return {
      id: r.id, briefId: r.brief_id, clientId: r.client_id, clientNama: r.client_nama ?? '',
      clientToko: r.client_toko ?? '', platform: r.platform, tipeIklan: r.tipe_iklan, objective: r.objective,
      budget: Number(budget) / 100, budgetDisplay: money.format(budget), startDate: dateStr(r.start_date),
      endDate: r.end_date === null ? '' : dateStr(r.end_date), status: r.status,
      ...periode,
      ...estimasiBudget(budget, periode, transisi.get(r.id) ?? [], now),
      createdBy: r.created_by, createdByNama: r.created_by_nama ?? '', createdAt: r.created_at,
    };
  });
}

/** listMetricEntries returns a campaign's Metric Entries in period order (§5), view-gated. */
export async function listMetricEntries(sql: Queryable, actor0: Actor, campaignId: string): Promise<MetricEntry[]> {
  const actor = await withLeadTeam(sql, actor0);
  await campaignViewGate(sql, actor, campaignId);
  const rows = await sql<
    { id: string; campaign_id: string; period_start: string | Date; period_end: string | Date; spend: string; gmv: string; entry_method: string; entered_by: string; created_at: Date }[]
  >`
    select id, campaign_id, period_start, period_end, spend, gmv, entry_method, entered_by, created_at
      from metric_entries where campaign_id = ${campaignId} order by period_start, id`;
  return rows.map((m) => ({
    id: m.id, campaignId: m.campaign_id, periodStart: dateStr(m.period_start), periodEnd: dateStr(m.period_end),
    spend: Number(money.parse(m.spend)) / 100, gmv: Number(money.parse(m.gmv)) / 100,
    entryMethod: m.entry_method, enteredBy: m.entered_by, createdAt: m.created_at,
  }));
}

/** listOptimizations returns a campaign's Optimization Log in id order (§6), view-gated. */
export async function listOptimizations(sql: Queryable, actor0: Actor, campaignId: string): Promise<Optimization[]> {
  const actor = await withLeadTeam(sql, actor0);
  await campaignViewGate(sql, actor, campaignId);
  const rows = await sql<
    { id: string; campaign_id: string; change_type: string; before_value: string; after_value: string; reason: string; actor: string; created_at: Date }[]
  >`
    select id, campaign_id, change_type, before_value, after_value, reason, actor, created_at
      from optimization_logs where campaign_id = ${campaignId} order by id`;
  return rows.map((o) => ({
    id: o.id, campaignId: o.campaign_id, changeType: o.change_type, beforeValue: o.before_value,
    afterValue: o.after_value, reason: o.reason, actor: o.actor, createdAt: o.created_at,
  }));
}

/** The derived §5 metrics + §8 signals computed from immutable rows. */
type DerivedMetrics = Pick<
  Campaign,
  'totalSpend' | 'totalSpendDisplay' | 'totalGmv' | 'totalGmvDisplay' | 'roas' | 'roasDisplay' |
  'linkedAssetIds' | 'metricEntryCount' | 'optimizationCount' | 'underperformingStreak' | 'escalationFlagged'
>;

async function fillDerived(sql: Queryable, campaignId: string, targetKpi: string): Promise<DerivedMetrics> {
  const entries = await sql<{ spend: string; gmv: string }[]>`
    select spend, gmv from metric_entries where campaign_id = ${campaignId} order by period_start, id`;
  let totalSpend = 0n;
  let totalGmv = 0n;
  const series: number[] = [];
  for (const e of entries) {
    const spend = money.parse(e.spend);
    const gmv = money.parse(e.gmv);
    totalSpend += spend;
    totalGmv += gmv;
    series.push(spend === 0n ? 0 : Number(gmv) / Number(spend));
  }
  let roas: number | null = null;
  let roasDisplay = '—';
  if (totalSpend !== 0n) {
    roas = Number(totalGmv) / Number(totalSpend);
    roasDisplay = formatRoas(roas);
  }
  let underperformingStreak = 0;
  const target = parseRoasTarget(targetKpi);
  if (target !== null) {
    underperformingStreak = trailingUnderTarget(series, target);
  }
  const linkedAssetIds = await currentlyLinkedAssets(sql, campaignId);
  const optCount = Number(
    (await sql<{ n: string }[]>`select count(*) as n from optimization_logs where campaign_id = ${campaignId}`)[0].n,
  );
  return {
    totalSpend: Number(totalSpend) / 100, totalSpendDisplay: money.format(totalSpend),
    totalGmv: Number(totalGmv) / 100, totalGmvDisplay: money.format(totalGmv), roas, roasDisplay,
    linkedAssetIds, metricEntryCount: entries.length, optimizationCount: optCount,
    underperformingStreak, escalationFlagged: underperformingStreak >= 2,
  };
}

/**
 * computeUnderTargetStreak reads a campaign's Metric Entries in period order and
 * returns the trailing count of consecutive periods with ROAS below its ROAS
 * target (§8 Rule 4). Zero when the target is not ROAS-typed (no escalation for a
 * Spend-cap / non-ROAS target). Reuses the exact series + trailing logic fillDerived
 * uses for the read-side `escalationFlagged`, so the emit and the flag agree.
 */
async function computeUnderTargetStreak(sql: Queryable, campaignId: string, targetKpi: string): Promise<number> {
  const target = parseRoasTarget(targetKpi);
  if (target === null) {
    return 0;
  }
  const entries = await sql<{ spend: string; gmv: string }[]>`
    select spend, gmv from metric_entries where campaign_id = ${campaignId} order by period_start, id`;
  const series = entries.map((e) => {
    const spend = money.parse(e.spend);
    return spend === 0n ? 0 : Number(money.parse(e.gmv)) / Number(spend);
  });
  return trailingUnderTarget(series, target);
}

/** trailingUnderTarget counts the most-recent consecutive periods with ROAS below target (§8 Rule 4). */
function trailingUnderTarget(series: number[], target: number): number {
  let n = 0;
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] < target) {
      n++;
    } else {
      break;
    }
  }
  return n;
}

/**
 * parseRoasTarget extracts a numeric ROAS target from a Target KPI string like
 * "ROAS ≥ 4x". Returns null when the target is not ROAS-typed or carries no number.
 */
export function parseRoasTarget(target: string): number | null {
  const low = target.toLowerCase();
  if (!low.includes('roas')) {
    return null;
  }
  // ADS-REVISI-UI R3: read the number AFTER the keyword first (an inherited KPI
  // may lead with "GMV ≥ Rp …"); the whole string stays the fallback ("4x ROAS").
  const afterKeyword = firstNumber(low.slice(low.indexOf('roas')));
  return afterKeyword ?? firstNumber(low);
}

function firstNumber(low: string): number | null {
  let s = '';
  let started = false;
  for (const ch of low) {
    if ((ch >= '0' && ch <= '9') || (ch === '.' && started)) {
      s += ch;
      started = true;
    } else if (started) {
      break;
    }
  }
  if (s === '') {
    return null;
  }
  const v = Number(s);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** formatRoas renders a ROAS ratio as "N.NNNx" (shortest round-trip, trailing zeros trimmed). */
function formatRoas(v: number): string {
  return `${v}x`;
}

// --- Submit guard (§4 Rule 3) — called by M12 for Ads brief submits. ---

/**
 * validateBriefSubmit is the §4 Rule 3 gate M12 calls before an Ads Brief-as-task
 * enters [Submitted]: at least one Ad Campaign must exist for the Brief. A
 * non-Ads division is a no-op. Throws ConflictError with the verbatim PRD string
 * when incomplete.
 *
 * ADS-REVISI-UI R5: the "WITH a currently-linked Creative Asset" half was dropped
 * — linking a Creative Asset is optional (see `linkedAssetsAllApproved`).
 */
export async function validateBriefSubmit(tx: Queryable, briefId: string, division: string): Promise<void> {
  if (division !== ADS_DIVISION) {
    return;
  }
  const rows = await tx<{ n: string }[]>`
    select count(*) as n from ad_campaigns c where c.brief_id = ${briefId}`;
  if (Number(rows[0].n) === 0) {
    throw new ConflictError(MSG_CAMPAIGN_INCOMPLETE_FOR_SUBMIT);
  }
}

// --- Helpers ---

interface CampaignRow {
  id: string;
  briefId: string;
  clientId: string;
  status: string;
  targetKpi: string;
  ownerAm: string;
}

async function lockCampaign(tx: Queryable, id: string): Promise<CampaignRow> {
  const rows = await tx<{ id: string; brief_id: string; client_id: string; status: string; target_kpi: string; assigned_am_id: string | null }[]>`
    select c.id, c.brief_id, c.client_id, c.status, c.target_kpi, cl.assigned_am_id
      from ad_campaigns c join clients cl on cl.id = c.client_id where c.id = ${id} for update`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_CAMPAIGN_NOT_FOUND);
  }
  const r = rows[0];
  return { id: r.id, briefId: r.brief_id, clientId: r.client_id, status: r.status, targetKpi: r.target_kpi, ownerAm: r.assigned_am_id ?? '' };
}

async function campaignViewGate(sql: Queryable, actor: Actor, campaignId: string): Promise<void> {
  const rows = await sql<{ assigned_am_id: string | null }[]>`
    select cl.assigned_am_id from ad_campaigns c join clients cl on cl.id = c.client_id where c.id = ${campaignId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_CAMPAIGN_NOT_FOUND);
  }
  if (!canViewCampaign(actor, rows[0].assigned_am_id ?? '')) {
    throw new ForbiddenError(MSG_CAMPAIGN_VIEW_FORBIDDEN);
  }
}

/**
 * periodeIklan projects the recorded real ad period + its derived running
 * length (calendar days, inclusive — hari pertama iklan tayang dihitung 1).
 * Exported for tests.
 */
export function periodeIklan(
  mulai: string | Date | null, selesai: string | Date | null, now: Date,
): { iklanMulai: string; iklanSelesai: string; hariIklanBerjalan: number | null } {
  if (mulai === null) {
    return { iklanMulai: '', iklanSelesai: '', hariIklanBerjalan: null };
  }
  const m = dateStr(mulai);
  const s = selesai === null ? '' : dateStr(selesai);
  const ujung = s !== '' ? s : tz.dateString(now);
  const hari = Math.round((Date.parse(`${ujung}T00:00:00Z`) - Date.parse(`${m}T00:00:00Z`)) / 86400000) + 1;
  return { iklanMulai: m, iklanSelesai: s, hariIklanBerjalan: Math.max(hari, 0) };
}

// --- Snapshot riset (kolom jsonb `riset_sku` / `riset_video`) ---

function risetSkuKeJson(r: RisetKampanye | null): Record<string, string | number | null>[] {
  return (r?.sku ?? []).map((s) => ({
    kode: s.kode, nama: s.nama, label: s.label, budget_harian: s.budgetHarian, cpc_maks: s.cpcMaks,
  }));
}

function risetVideoKeJson(r: RisetKampanye | null): Record<string, string | number | null>[] {
  return (r?.video ?? []).map((v) => ({
    url: v.url, kreator: v.kreator, caption: v.caption, sku: v.sku, gpm: v.gpm, gmv: v.gmv,
  }));
}

function risetDariRow(runId: string | null, sku: unknown, video: unknown): RisetKampanye | null {
  if (runId === null) {
    return null;
  }
  const baris = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const angka = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    runId,
    sku: baris(sku).map((s) => ({
      kode: String(s.kode ?? ''), nama: String(s.nama ?? ''), label: String(s.label ?? ''),
      budgetHarian: angka(s.budget_harian), cpcMaks: angka(s.cpc_maks),
    })),
    video: baris(video).map((v) => ({
      url: String(v.url ?? ''), kreator: String(v.kreator ?? ''), caption: String(v.caption ?? ''),
      sku: String(v.sku ?? ''), gpm: angka(v.gpm), gmv: angka(v.gmv) ?? 0,
    })),
  };
}

/** One status transition of an Ad Campaign, from the immutable audit log. */
export interface TransisiKampanye {
  action: string; // 'transition:[A]->[B]'
  createdAt: Date;
}

/**
 * hitungHariJeda (ADS-REVISI-UI R1) — calendar days an Ad Campaign spent
 * `[Paused]`, derived from its transition log (house rule #4: recomputable,
 * never stored). A hold closed by `->[Active]` counts resume − pause (the resume
 * day itself is a running day); a hold still open, or closed by `->[Ended]`,
 * counts every day through `batas` inclusive (the ad never ran again). Dates are
 * WIB calendar days. Exported for tests.
 */
export function hitungHariJeda(transisi: readonly TransisiKampanye[], batas: string): number {
  const hari = (ymd: string): number => Date.parse(`${ymd}T00:00:00Z`) / 86400000;
  let total = 0;
  let jedaSejak: string | null = null;
  for (const t of transisi) {
    const tgl = tz.dateString(t.createdAt);
    if (t.action.endsWith('->[Paused]')) {
      jedaSejak = jedaSejak ?? tgl;
    } else if (jedaSejak !== null && t.action.startsWith('transition:[Paused]->')) {
      total += t.action.endsWith('->[Active]')
        ? Math.max(0, hari(tgl) - hari(jedaSejak))
        : Math.max(0, hari(batas) - hari(jedaSejak) + 1);
      jedaSejak = null;
    }
  }
  if (jedaSejak !== null) {
    total += Math.max(0, hari(batas) - hari(jedaSejak) + 1);
  }
  return total;
}

/**
 * hariAktifDalamRentang — hari kalender WIB dalam [dari, sampai] saat kampanye
 * TIDAK sedang `[Paused]`. Semantik jedanya sama dengan `hitungHariJeda`: hari
 * jeda dihitung sejak tanggal jeda sampai sehari sebelum dilanjutkan; jeda yang
 * masih terbuka atau ditutup `->[Ended]` berlaku sampai akhir rentang.
 * Exported for tests.
 */
export function hariAktifDalamRentang(transisi: readonly TransisiKampanye[], dari: string, sampai: string): number {
  const hari = (ymd: string): number => Date.parse(`${ymd}T00:00:00Z`) / 86400000;
  const a = hari(dari);
  const b = hari(sampai);
  if (b < a) {
    return 0;
  }
  let jeda = 0;
  let sejak: number | null = null;
  const tutup = (mulai: number, akhir: number): void => {
    jeda += Math.max(0, Math.min(akhir, b) - Math.max(mulai, a) + 1);
  };
  for (const t of transisi) {
    const tgl = hari(tz.dateString(t.createdAt));
    if (t.action.endsWith('->[Paused]')) {
      sejak = sejak ?? tgl;
    } else if (sejak !== null && t.action.startsWith('transition:[Paused]->')) {
      tutup(sejak, t.action.endsWith('->[Active]') ? tgl - 1 : b);
      sejak = null;
    }
  }
  if (sejak !== null) {
    tutup(sejak, b);
  }
  return Math.max(0, b - a + 1 - jeda);
}

/**
 * estimasiBudget (ADS-REVISI-UI R1) — "berapa ads spent semenjak dinyalakan sampai
 * dimatikan", from the DAILY budget: Hari Iklan Aktif = hari iklan berjalan − hari
 * jeda, and Estimasi Budget Terpakai = Budget Harian × Hari Iklan Aktif. Both are
 * `null` until the ad has ever started. A PLANNED figure — Total Spend (from
 * Metric Entries) stays the ACTUAL one. Exported for tests.
 */
export function estimasiBudget(
  budgetHarian: money.Money,
  periode: { iklanSelesai: string; hariIklanBerjalan: number | null },
  transisi: readonly TransisiKampanye[],
  now: Date,
): { hariIklanAktif: number | null; estimasiBudgetTerpakai: number | null; estimasiBudgetTerpakaiDisplay: string } {
  if (periode.hariIklanBerjalan === null) {
    return { hariIklanAktif: null, estimasiBudgetTerpakai: null, estimasiBudgetTerpakaiDisplay: '—' };
  }
  const batas = periode.iklanSelesai !== '' ? periode.iklanSelesai : tz.dateString(now);
  const jeda = hitungHariJeda(transisi, batas);
  const aktif = Math.min(periode.hariIklanBerjalan, Math.max(0, periode.hariIklanBerjalan - jeda));
  const est = budgetHarian * BigInt(aktif);
  return { hariIklanAktif: aktif, estimasiBudgetTerpakai: Number(est) / 100, estimasiBudgetTerpakaiDisplay: money.format(est) };
}

/**
 * transisiKampanye reads the transition rows of many campaigns in ONE query via
 * the SECURITY DEFINER helper (migration 20261217010000) — `audit_log_select` is
 * per-actor, so a plain read would show an AM none of the Advertiser's pauses.
 * Callers have already passed the campaign read gate.
 */
async function transisiKampanye(sql: Queryable, campaignIds: string[]): Promise<Map<string, TransisiKampanye[]>> {
  const out = new Map<string, TransisiKampanye[]>();
  if (campaignIds.length === 0) {
    return out;
  }
  const rows = await sql<{ campaign_id: string; action: string; created_at: Date }[]>`
    select campaign_id, action, created_at from private.ad_campaign_transisi(${campaignIds}::text[])`;
  for (const r of rows) {
    const list = out.get(r.campaign_id) ?? [];
    list.push({ action: r.action, createdAt: r.created_at });
    out.set(r.campaign_id, list);
  }
  return out;
}

/** dateStr normalizes a postgres date value (string or Date) to YYYY-MM-DD. */
function dateStr(v: string | Date): string {
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
}

/**
 * parseDateRange validates a YYYY-MM-DD start and an OPTIONAL end with end >= start
 * (→ InvalidCampaignDates). ADS-REVISI-UI R2: a blank end returns `null` — the
 * planned end date is no longer mandatory at creation.
 */
function parseDateRange(startStr: string, endStr: string | null | undefined): [string, string | null] {
  const start = (startStr ?? '').trim();
  const end = (endStr ?? '').trim();
  if (!RE_DATE.test(start) || (end !== '' && !RE_DATE.test(end))) {
    throw new ValidationError(MSG_INVALID_CAMPAIGN_DATES);
  }
  const s = Date.parse(`${start}T00:00:00Z`);
  if (Number.isNaN(s)) {
    throw new ValidationError(MSG_INVALID_CAMPAIGN_DATES);
  }
  if (end === '') {
    return [start, null];
  }
  const e = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(e) || e < s) {
    throw new ValidationError(MSG_INVALID_CAMPAIGN_DATES);
  }
  return [start, end];
}

/** parsePeriod validates a metric period (YYYY-MM-DD each) with end >= start (→ InvalidPeriod). */
/**
 * validCount normalises an optional raw platform count (clicks/impressions/
 * conversions, T-3). undefined/null → null (absent). A present value must be a
 * finite non-negative integer, else MSG_BAD_COUNT.
 */
function validCount(v: number | null | undefined): number | null {
  if (v === undefined || v === null) {
    return null;
  }
  if (!Number.isFinite(v) || !Number.isInteger(v) || v < 0) {
    throw new ValidationError(MSG_BAD_COUNT);
  }
  return v;
}

function parsePeriod(startStr: string, endStr: string): [string, string] {
  const start = (startStr ?? '').trim();
  const end = (endStr ?? '').trim();
  if (!RE_DATE.test(start) || !RE_DATE.test(end)) {
    throw new ValidationError(MSG_INVALID_PERIOD);
  }
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) {
    throw new ValidationError(MSG_INVALID_PERIOD);
  }
  return [start, end];
}

/** transitionError maps a rejected engine transition to the ads taxonomy (403 role / 409 else). */
function transitionError(res: statemachine.TransitionResult & { ok: false }): Error {
  return res.code === 'role_denied' ? new ForbiddenError(res.message) : new ConflictError(res.message);
}

// ===========================================================================
// Laporan Mingguan Advertiser per Brief-as-task
// (follow-up PR #172 — keputusan pemilik 2026-08-19, migrasi 20260819020000)
// ---------------------------------------------------------------------------
// Laporan pemilik dari /tasks/BRF-202608-0002: "adv bertugas meningkatkan
// performa dan memberikan saran perbaikan setiap minggunya". Advertiser (PIC)
// mengisi narasi per brief per minggu ISO. TIDAK ada angka realisasi yang
// disimpan — realisasi mingguan dihitung ulang dari `metric_entries` setiap
// dibaca (aturan rumah #3/#4), jadi ia selalu cocok dengan sumbernya dan tak
// pernah jadi ledger kedua. Sengaja REALISASI-SAJA: target per-brief hidup di
// `strategy_plans`/`m6_strategy_kpi_tasks` (keputusan 2026-08-12), bukan di sini.
// ===========================================================================

/** Actor is neither the brief's PIC nor SPV/Lead Ads/Director. */
export const MSG_LAPORAN_FORBIDDEN = '[laporan mingguan hanya dapat diisi oleh PIC brief ini atau SPV/Lead Ads]';
/** Analisa/saran left blank — the two fields the report exists for. */
export const MSG_LAPORAN_NARASI_WAJIB = '[analisa performa dan saran perbaikan wajib diisi]';
/** One report per brief per ISO week (append-only — no rewrite path). */
export const MSG_LAPORAN_SUDAH_ADA = '[laporan mingguan untuk minggu ini sudah diisi]';
/** The supplied Monday is not a Monday / not a parseable WIB date. */
export const MSG_LAPORAN_MINGGU_INVALID = '[minggu laporan tidak valid]';
/** Reporting on a week that has not started yet. */
export const MSG_LAPORAN_MINGGU_DEPAN = '[laporan mingguan hanya dapat diisi untuk minggu yang sudah berjalan]';
/** Reporting on a week before the brief was ever worked on. */
export const MSG_LAPORAN_SEBELUM_MULAI = '[laporan mingguan baru dapat diisi setelah brief mulai dikerjakan]';
// ADS-PERIODE-IKLAN-AKTUAL (Improvement Req Account butir 6, 2026-09-30).
export const MSG_TANGGAL_IKLAN_INVALID = '[tanggal iklan tidak valid]';
export const MSG_TANGGAL_IKLAN_MASA_DEPAN = '[tanggal iklan tidak boleh melewati hari ini]';
export const MSG_TANGGAL_SELESAI_SEBELUM_MULAI = '[tanggal selesai iklan tidak boleh sebelum tanggal mulai iklan]';

/**
 * The six recomputed metrics, in display order. `sifat` says how the number
 * reads: `serapan` = budget consumed (ads spend), `pencapaian` = performance
 * (everything else — higher is better). The FE labels the row from this.
 */
export const ADS_WEEKLY_METRICS = [
  { key: 'ads_spent', label: 'Ads spent (Rp)', sifat: 'serapan' },
  { key: 'gmv', label: 'GMV dari Ads (Rp)', sifat: 'pencapaian' },
  { key: 'roas', label: 'ROAS', sifat: 'pencapaian' },
  { key: 'view', label: 'View / Impresi', sifat: 'pencapaian' },
  { key: 'ctr', label: 'CTR (%)', sifat: 'pencapaian' },
  { key: 'cvr', label: 'CVR (%)', sifat: 'pencapaian' },
] as const;

/** One recomputed metric of a weekly row — realisasi only (no stored target). */
export interface WeeklyMetricRow {
  key: string;
  label: string;
  sifat: string; // 'serapan' | 'pencapaian'
  realisasi: number | null;
  realisasiDisplay: string;
}

/** One ISO week of a brief: the derived numbers + the Advertiser's narrative. */
export interface WeeklyReportRow {
  briefId: string;
  isoYear: number;
  isoWeek: number;
  mingguMulai: string;
  mingguAkhir: string;
  metrik: WeeklyMetricRow[];
  /** true for the week that contains "now" — owed but not yet late. */
  berjalan: boolean;
  terisi: boolean;
  /** A finished week with no report: the discipline signal the owner asked for. */
  terlambat: boolean;
  /** M16 LT-43 — Weekly (default) | Mini | Monthly | Content Analysis. */
  jenis: string;
  analisa: string;
  saran: string;
  kendala: string;
  diisiOleh: string;
  diisiPada: Date | null;
}

/** listWeeklyReports' payload. */
export interface WeeklyReportView {
  briefId: string;
  minggu: WeeklyReportRow[];
  /** Finished weeks still without a report (whole backlog, not just the window). */
  belumDiisi: number;
  /** true when older weeks were trimmed to the MAX_MINGGU window (never silent). */
  dipotong: boolean;
}

/** The narrative the Advertiser files. Numbers are never accepted here. */
export interface WeeklyReportInput {
  /** Monday (YYYY-MM-DD, WIB) of the reported week. Empty = the current week. */
  mingguMulai?: string;
  analisa: string;
  saran: string;
  kendala?: string;
  /**
   * M16 LT-43 — Weekly (default) | Mini | Monthly | Content Analysis. Several
   * jenis may coexist for the SAME ISO week (mis. Weekly dan Monthly di-file
   * pada minggu yang sama saat bulan tutup); the same jenis for the same week
   * stays append-only-once (`MSG_LAPORAN_SUDAH_ADA`).
   */
  jenis?: string;
}

/**
 * How many trailing ISO weeks a brief's report table shows. A brief that has run
 * for half a year does not need its first weeks re-rendered on every page load;
 * `dipotong` tells the reader older weeks exist, so the window is never silent.
 */
const MAX_MINGGU = 26;

/**
 * canFileWeeklyReport — the PIC of the brief writes their own week (that IS the
 * obligation), with SPV/Lead Ads and Director able to file as an override.
 * Mirrored by the RLS policy ads_weekly_reports_insert.
 */
export function canFileWeeklyReport(actor: Actor, assignedPic: string): boolean {
  if (actor.role.director) {
    return true;
  }
  if (assignedPic !== '' && actor.employeeId === assignedPic) {
    return true;
  }
  return permission.inDivision(actor, ADS_DIVISION) && actor.role.level === permission.LevelSpv;
}

/** The parent-brief facts the weekly-report functions need. */
interface AdsBriefRow {
  assignedPic: string;
  ownerAm: string;
}

async function loadAdsBrief(sql: Queryable, briefId: string): Promise<AdsBriefRow> {
  const rows = await sql<
    { assigned_division: string; assigned_pic: string | null; assigned_am_id: string | null }[]
  >`
    select b.assigned_division, b.assigned_pic, cl.assigned_am_id
      from briefs b
      join services sv on sv.id = b.service_id
      join clients cl on cl.id = sv.client_id
     where b.id = ${briefId}`;
  if (rows.length === 0) {
    throw new NotFoundError(MSG_BRIEF_NOT_FOUND);
  }
  const r = rows[0];
  if (r.assigned_division !== ADS_DIVISION) {
    throw new ConflictError(MSG_NOT_ADS_BRIEF);
  }
  return { assignedPic: r.assigned_pic ?? '', ownerAm: r.assigned_am_id ?? '' };
}

/**
 * listWeeklyReports returns every ISO week from the week the brief first entered
 * [In Progress] up to the current week, each carrying the six recomputed metrics
 * and the Advertiser's narrative (or the "belum diisi" gap). A brief that never
 * started has no weeks at all: there is nothing to report on yet, and inventing
 * empty rows would read as unfiled obligations.
 */
export async function listWeeklyReports(
  sql: Queryable,
  actor0: Actor,
  briefId: string,
  now: Date = new Date(),
  jenis: string = JENIS_LAPORAN_DEFAULT,
): Promise<WeeklyReportView> {
  const actor = await withLeadTeam(sql, actor0);
  const brief = await loadAdsBrief(sql, briefId);
  if (!canViewCampaign(actor, brief.ownerAm)) {
    throw new ForbiddenError(MSG_CAMPAIGN_VIEW_FORBIDDEN);
  }
  if (!VALID_JENIS_LAPORAN.has(jenis)) {
    throw new ValidationError(MSG_INVALID_JENIS_LAPORAN);
  }
  const start = await firstInProgressAt(sql, briefId);
  if (start === null) {
    return { briefId, minggu: [], belumDiisi: 0, dipotong: false };
  }

  const weeks = weeksBetween(start, now);
  const dipotong = weeks.length > MAX_MINGGU;
  const shown = dipotong ? weeks.slice(weeks.length - MAX_MINGGU) : weeks;

  const realisasi = await weeklyRealisasi(sql, briefId);
  const filed = await readFiledReports(sql, briefId, jenis);
  const thisWeek = tz.isoWeekOf(now);
  const today = tz.dateString(now);

  const minggu = shown.map((w) => {
    const key = weekKey(w.isoYear, w.isoWeek);
    const r = realisasi.get(key) ?? emptyRealisasi();
    const f = filed.get(key) ?? null;
    const berjalan = w.isoYear === thisWeek.isoYear && w.isoWeek === thisWeek.isoWeek;
    const selesai = w.sundayDate < today;
    const terlambat = selesai && f === null;
    return {
      briefId, isoYear: w.isoYear, isoWeek: w.isoWeek, mingguMulai: w.mondayDate, mingguAkhir: w.sundayDate,
      metrik: metricRows(r),
      berjalan, terisi: f !== null, terlambat, jenis,
      analisa: f?.analisa ?? '', saran: f?.saran ?? '', kendala: f?.kendala ?? '',
      diisiOleh: f?.createdBy ?? '', diisiPada: f?.createdAt ?? null,
    };
  });
  // belumDiisi counts EVERY finished-but-unreported week, not just the ones the
  // MAX_MINGGU window renders — so a brief with overdue weeks older than the
  // window still reports the true backlog.
  const belumDiisi = countOverdueWeeks(start, now, new Set(filed.keys()));
  return { briefId, minggu, belumDiisi, dipotong };
}

/**
 * fileWeeklyReport records one week's narrative. Append-only: a week already
 * reported cannot be rewritten (the DB guard refuses UPDATE/DELETE too) — a
 * correction is next week's report saying so.
 */
export async function fileWeeklyReport(
  sql: Sql,
  actor0: Actor,
  briefId: string,
  input: WeeklyReportInput,
  now: Date = new Date(),
): Promise<WeeklyReportRow> {
  const actor = await withLeadTeam(sql, actor0);
  return withTransaction(sql, async (tx) => {
    const brief = await loadAdsBrief(tx, briefId);
    if (!canFileWeeklyReport(actor, brief.assignedPic)) {
      throw new ForbiddenError(MSG_LAPORAN_FORBIDDEN);
    }
    const analisa = (input.analisa ?? '').trim();
    const saran = (input.saran ?? '').trim();
    if (analisa === '' || saran === '') {
      throw new ValidationError(MSG_LAPORAN_NARASI_WAJIB);
    }
    const kendala = (input.kendala ?? '').trim();
    const jenis = (input.jenis ?? '').trim() === '' ? JENIS_LAPORAN_DEFAULT : (input.jenis as string).trim();
    if (!VALID_JENIS_LAPORAN.has(jenis)) {
      throw new ValidationError(MSG_INVALID_JENIS_LAPORAN);
    }

    const raw = (input.mingguMulai ?? '').trim();
    let week: tz.IsoWeek;
    if (raw === '') {
      week = tz.isoWeekOf(now);
    } else {
      if (!RE_DATE.test(raw)) {
        throw new ValidationError(MSG_LAPORAN_MINGGU_INVALID);
      }
      let candidate: tz.IsoWeek;
      try {
        candidate = tz.isoWeekOfDate(raw);
      } catch {
        throw new ValidationError(MSG_LAPORAN_MINGGU_INVALID);
      }
      // The caller must name the week by its Monday — any other day would let two
      // requests mean the same week while looking different in the audit trail.
      if (candidate.mondayDate !== raw) {
        throw new ValidationError(MSG_LAPORAN_MINGGU_INVALID);
      }
      week = candidate;
    }
    const thisWeek = tz.isoWeekOf(now);
    if (week.mondayDate > thisWeek.mondayDate) {
      throw new ValidationError(MSG_LAPORAN_MINGGU_DEPAN);
    }
    const start = await firstInProgressAt(tx, briefId);
    if (start === null) {
      throw new ConflictError(MSG_LAPORAN_SEBELUM_MULAI);
    }
    if (week.mondayDate < tz.isoWeekOf(start).mondayDate) {
      throw new ConflictError(MSG_LAPORAN_SEBELUM_MULAI);
    }

    const dup = await tx<{ n: string }[]>`
      select count(*) as n from ads_weekly_reports
       where brief_id = ${briefId} and iso_year = ${week.isoYear} and iso_week = ${week.isoWeek}
         and jenis_laporan = ${jenis}`;
    if (Number(dup[0].n) > 0) {
      throw new ConflictError(MSG_LAPORAN_SUDAH_ADA);
    }

    await tx`
      insert into ads_weekly_reports
        (brief_id, iso_year, iso_week, minggu_mulai, minggu_akhir, analisa, saran, kendala, jenis_laporan, created_by)
      values
        (${briefId}, ${week.isoYear}, ${week.isoWeek}, ${week.mondayDate}, ${week.sundayDate},
         ${analisa}, ${saran}, ${kendala === '' ? null : kendala}, ${jenis}, ${actor.employeeId})`;

    await executors(tx).audit.insertAudit({
      entityType: 'brief', entityId: briefId, actorEmployeeId: actor.employeeId,
      action: 'ads_weekly_report',
      beforeJson: null,
      afterJson: { iso_year: week.isoYear, iso_week: week.isoWeek, minggu_mulai: week.mondayDate, jenis_laporan: jenis, kendala: kendala !== '' },
      createdBy: actor.employeeId,
    });

    const realisasi = await weeklyRealisasi(tx, briefId);
    const r = realisasi.get(weekKey(week.isoYear, week.isoWeek)) ?? emptyRealisasi();
    return {
      briefId, isoYear: week.isoYear, isoWeek: week.isoWeek,
      mingguMulai: week.mondayDate, mingguAkhir: week.sundayDate,
      metrik: metricRows(r),
      berjalan: week.isoWeek === thisWeek.isoWeek && week.isoYear === thisWeek.isoYear,
      terisi: true, terlambat: false, jenis,
      analisa, saran, kendala, diisiOleh: actor.employeeId, diisiPada: now,
    };
  });
}

// --- Weekly helpers -------------------------------------------------------

/** One week's Σ over the brief's Metric Entries. Money in minor units. */
interface WeeklyRealisasi {
  spend: bigint;
  gmv: bigint;
  clicks: number;
  impressions: number;
  conversions: number;
}

function emptyRealisasi(): WeeklyRealisasi {
  return { spend: 0n, gmv: 0n, clicks: 0, impressions: 0, conversions: 0 };
}

function weekKey(isoYear: number, isoWeek: number): string {
  return `${isoYear}-${isoWeek}`;
}

/**
 * firstInProgressAt reads the moment the Brief-as-task FIRST entered
 * [In Progress] out of the immutable transition log — the same log M12's
 * turnaround is derived from, so "when did work start" has one answer in the
 * system, not two. Null = never started.
 */
async function firstInProgressAt(sql: Queryable, briefId: string): Promise<Date | null> {
  const rows = await sql<{ created_at: Date }[]>`
    select created_at from audit_log
     where entity_type = 'brief' and entity_id = ${briefId}
       and action like ${`transition:%->${BRIEF_STATUS_IN_PROGRESS}`}
     order by id asc limit 1`;
  return rows.length === 0 ? null : rows[0].created_at;
}

/**
 * countOverdueWeeks — how many FINISHED ISO weeks since `start` carry no filed
 * report. The RUNNING week is never counted (it is owed but not yet late).
 */
function countOverdueWeeks(start: Date, now: Date, filedKeys: Set<string>): number {
  const today = tz.dateString(now);
  let n = 0;
  for (const w of weeksBetween(start, now)) {
    if (w.sundayDate < today && !filedKeys.has(weekKey(w.isoYear, w.isoWeek))) {
      n++;
    }
  }
  return n;
}

/** weeksBetween lists every ISO week from `from` through the week containing `to`. */
function weeksBetween(from: Date, to: Date): tz.IsoWeek[] {
  const first = tz.isoWeekOf(from);
  const last = tz.isoWeekOf(to);
  const weeks: tz.IsoWeek[] = [];
  let cursor = first;
  // Guard against a clock skew that puts `to` before `from` (never emit nothing
  // for a brief that HAS started — the started week is always shown).
  while (cursor.mondayDate <= last.mondayDate) {
    weeks.push(cursor);
    cursor = tz.isoWeekOfDate(tz.addDaysToDate(cursor.mondayDate, 7));
  }
  if (weeks.length === 0) {
    weeks.push(first);
  }
  return weeks;
}

/**
 * weeklyRealisasi buckets every Metric Entry of every Ad Campaign under the brief
 * into the ISO week its period ENDS in — the same bucketing rule the weekly recap
 * aggregate uses, so the two surfaces never disagree about which week a number
 * belongs to.
 */
async function weeklyRealisasi(sql: Queryable, briefId: string): Promise<Map<string, WeeklyRealisasi>> {
  const rows = await sql<
    { period_end: string | Date; spend: string; gmv: string;
      clicks: string | null; impressions: string | null; conversions: string | null }[]
  >`
    select me.period_end, me.spend, me.gmv, me.clicks, me.impressions, me.conversions
      from metric_entries me
      join ad_campaigns c on c.id = me.campaign_id
     where c.brief_id = ${briefId}`;
  const out = new Map<string, WeeklyRealisasi>();
  for (const row of rows) {
    const w = tz.isoWeekOfDate(dateStr(row.period_end));
    const key = weekKey(w.isoYear, w.isoWeek);
    const acc = out.get(key) ?? emptyRealisasi();
    acc.spend += money.parse(row.spend);
    acc.gmv += money.parse(row.gmv);
    acc.clicks += Number(row.clicks ?? 0);
    acc.impressions += Number(row.impressions ?? 0);
    acc.conversions += Number(row.conversions ?? 0);
    out.set(key, acc);
  }
  return out;
}

interface FiledReport {
  analisa: string;
  saran: string;
  kendala: string;
  createdBy: string;
  createdAt: Date;
}

async function readFiledReports(sql: Queryable, briefId: string, jenis: string = JENIS_LAPORAN_DEFAULT): Promise<Map<string, FiledReport>> {
  const rows = await sql<
    { iso_year: number | string; iso_week: number | string; analisa: string; saran: string;
      kendala: string | null; created_by: string; created_at: Date }[]
  >`
    select iso_year, iso_week, analisa, saran, kendala, created_by, created_at
      from ads_weekly_reports where brief_id = ${briefId} and jenis_laporan = ${jenis}`;
  const out = new Map<string, FiledReport>();
  for (const r of rows) {
    out.set(weekKey(Number(r.iso_year), Number(r.iso_week)), {
      analisa: r.analisa, saran: r.saran, kendala: r.kendala ?? '',
      createdBy: r.created_by, createdAt: r.created_at,
    });
  }
  return out;
}

/**
 * metricRows turns one week's Σ into the six display rows. Every derived ratio
 * renders "—" when its denominator is absent or zero (aturan rumah #7); CTR =
 * clicks ÷ impressions, CVR = conversions ÷ clicks, ROAS = GMV ÷ spend, View =
 * impressions — the SAME definitions as the weekly recap, so an Advertiser's
 * page and the AM's recap never quote different arithmetic.
 */
function metricRows(r: WeeklyRealisasi): WeeklyMetricRow[] {
  const spend = Number(r.spend) / 100;
  const gmv = Number(r.gmv) / 100;
  const roas = r.spend === 0n ? null : Number(r.gmv) / Number(r.spend);
  const view = r.impressions === 0 ? null : r.impressions;
  const ctr = r.impressions === 0 ? null : (r.clicks / r.impressions) * 100;
  const cvr = r.clicks === 0 ? null : (r.conversions / r.clicks) * 100;
  return [
    metricRow('ads_spent', spend, money.format(r.spend)),
    metricRow('gmv', gmv, money.format(r.gmv)),
    metricRow('roas', roas, roas === null ? '—' : formatRoas(roas)),
    metricRow('view', view, view === null ? '—' : formatCount(view)),
    metricRow('ctr', ctr, ctr === null ? '—' : formatPercent(ctr)),
    metricRow('cvr', cvr, cvr === null ? '—' : formatPercent(cvr)),
  ];
}

function metricRow(key: string, realisasi: number | null, realisasiDisplay: string): WeeklyMetricRow {
  const def = ADS_WEEKLY_METRICS.find((m) => m.key === key);
  return {
    key, label: def?.label ?? key, sifat: def?.sifat ?? 'pencapaian',
    realisasi, realisasiDisplay,
  };
}

/** Thousands-separated count, id-ID style ("1.250.000"). */
function formatCount(n: number): string {
  return Math.round(n).toLocaleString('id-ID');
}

/** Percent with two decimals, id-ID decimal comma ("1,25%"). */
function formatPercent(n: number): string {
  return `${n.toFixed(2).replace('.', ',')}%`;
}
