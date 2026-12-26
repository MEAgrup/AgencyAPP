/**
 * House ID scheme PREFIX-YYYYMM-NNNN (CLAUDE.md #1).
 *
 * Ported from archive/backend-go/internal/core/ident. The **atomic, gap-free, rollback-safe
 * allocation** lives in the Postgres function `ident_next(prefix, at)`
 * (migration 20260722060601_ident_next.sql) — NOT reimplemented in TypeScript,
 * because reproducing the row-lock/no-double-alloc guarantee outside a single DB
 * transaction is impossible to do safely (SUPABASE_MIGRATION_TECH_APPENDIX §B.1).
 *
 * This module provides the PURE, DB-free parts:
 *   - the prefix registry (single source for the TS side),
 *   - format / parse / isValid helpers for IDs,
 * plus a thin `nextId` wrapper that calls the SQL function inside the caller's
 * transaction (the SAME tx as the entity insert), guarding against unregistered
 * prefixes. House rule "ID only after mandatory-field validation passes" stays
 * the caller's (route handler's) responsibility — this wrapper is invoked only
 * after validation, exactly like Go's `ident.Next`.
 */

import { period as wibPeriod } from './tz';

/** A registered ID prefix and what it identifies. Source: docs/DATA_MODEL.md §1. */
export interface PrefixInfo {
  entity: string;
  module: string;
}

/**
 * Prefix registry — the exact set used by `ident.Next` across the Go backend,
 * cross-checked against docs/DATA_MODEL.md §1. Immutable & never reused
 * (CLAUDE.md #1). Adding a prefix requires a DATA_MODEL.md entry.
 *
 * This object is the TS half of the M6A §7 two-mechanism guarantee; the DB half
 * is the `entity_prefix` table (PK ⇒ duplicates impossible). The two must not
 * diverge — `ident.registry.test.ts` asserts it both ways, and the same test
 * scans every ID-minting call site so a prefix cannot reach `ident_next` without
 * being registered here. That check was added because three had already slipped
 * through (`ACT`, `LDR`, `DEMO`): they called the untyped executor directly.
 */
export const PREFIXES = {
  LEAD: { entity: 'Lead record', module: 'M1' },
  PRSP: { entity: 'Prospect attempt', module: 'M0/M1' },
  ACT: { entity: 'Prospect activity', module: 'M0/M1' },
  LDR: { entity: 'Lead delete request', module: 'M1' },
  NEG: { entity: 'Negotiation proposal', module: 'M0' },
  CMP: { entity: 'Campaign (acquisition)', module: 'M3' },
  CLI: { entity: 'Client', module: 'M0→M4' },
  TRX: { entity: 'Transaction', module: 'M0→M5' },
  INST: { entity: 'Installment', module: 'M5' },
  SVC: { entity: 'Service', module: 'M0→M6' },
  STR: { entity: 'Strategy & Plan', module: 'M6' },
  BRF: { entity: 'Brief', module: 'M6' },
  AST: { entity: 'Asset (Creative)', module: 'M7' },
  ADC: { entity: 'Ad Campaign (client-facing)', module: 'M8' },
  MTR: { entity: 'Metric Entry', module: 'M8' },
  OPT: { entity: 'Optimization Log', module: 'M8' },
  BKG: { entity: 'Creator Booking', module: 'M9' },
  CPR: { entity: 'Creator Payment Request', module: 'M9→M5' },
  LSS: { entity: 'Live Stream Session', module: 'M10' },
  DEP: { entity: 'Dependency', module: 'M11' },
  CPL: { entity: 'Complaint', module: 'M6' },
  CHR: { entity: 'Client Health Report Snapshot', module: 'M13' },
  PERF: { entity: 'Performance Score', module: 'M14' },
  MSV: { entity: 'Master Service List version', module: 'Admin' },
  DBR: { entity: 'Demo Block Request', module: 'demo' },
  DEMO: { entity: 'Demo task', module: 'demo' },
  // M6A/6B/6C. `STRG` is deliberately four letters (M6A §7): three-letter space
  // is where collisions live, and `STR` is already the old M6 §4 entity. The
  // registry confirmed STRG/PLAN/VND are all free, so the PRD's `STGY`/`PPRD`
  // fallback is not used.
  STRG: { entity: 'Strategi (Full Store Management)', module: 'M6A' },
  PLAN: { entity: 'Plan period', module: 'M6B' },
  VND: { entity: 'Vendor', module: 'M6A' },
  // O57 — the agreement a client signed, covering n Services. Strategi hangs off
  // this, not off a Service, so Rule 2 / D-1 / §7 read as written.
  CTR: { entity: 'Contract (kesepakatan klien)', module: 'M6A/M6B' },
  // M5-OA-7 — a Finance-filed request to change a transaction's payment scheme,
  // applied only on Director ACC. Minted after validation passes (house rule #1).
  TCR: { entity: 'Transaction Change Request', module: 'M5' },
  // Interview (tab 1 "Kelola Klien"). `ITV` was free in the registry; the PRD's
  // `ITV-YYYY-NNNNN` form is NOT used — same decision as STRG/PLAN/VND
  // (DECISIONS.md 2026-08-06): `ident_next` only produces the house
  // PREFIX-YYYYMM-NNNN, and forking the ID engine for one entity is the larger
  // evil. Logged in DECISIONS.md 2026-08-11.
  ITV: { entity: 'Interview (Kualifikasi Klien)', module: 'M6-Interview' },
  // M6D — Rekap Hasil Mingguan. One recap per active client per ISO week, auto-
  // generated Monday 00:00 WIB (machine #18). Aggregation-and-narrative layer;
  // owns no execution data. `WRR` was free in the registry; house form
  // PREFIX-YYYYMM-NNNN via ident_next (same decision as STRG/PLAN/VND/ITV, not
  // the PRD's own form). Registered in entity_prefix by the D-01 migration.
  WRR: { entity: 'Rekap Hasil Mingguan', module: 'M6D' },
  // T-4c — Upcoming Milestones terstruktur (RM-11). One per client tonggak, machine
  // `client_milestone` ([Upcoming]→[Done]|[Cancelled]). Registered in entity_prefix
  // by 20260814070000_t4c_milestones.sql. House form PREFIX-YYYYMM-NNNN.
  MLS: { entity: 'Client Milestone (Upcoming Milestones)', module: 'M6D' },
  // Penugasan Internal — tugas yang atasan berikan ke anggota timnya, di luar
  // rantai Klien→Service→Brief. DELIBERATELY NOT an M12 Task: M12 §2 Rule 1
  // freezes Task = Asset | Creator Booking | Brief-as-task, all three anchored
  // to a paying client. `TSK` was free in the registry. Machine `internal_task`;
  // registered in entity_prefix by 20260814110000_penugasan_internal.sql.
  TSK: { entity: 'Penugasan Internal (internal task)', module: 'Penugasan' },
  // M16 §5.5 — permintaan divisi yang TERKAIT KLIEN (Top-up Saldo, Contract
  // Creator, Creator Payment Approval). Sengaja BUKAN `TSK-`: `internal_tasks`
  // tidak punya `client_id`/`service_id` karena melonggarkannya "akan
  // membongkar gerbang pembayaran M4/M5" (STATE_MACHINES §17); dan bukan Task
  // M12 karena bukan deliverable yang di-review AM. Didaftarkan di fondasi
  // M16 supaya stream paralel tidak sama-sama menyentuh registry ini.
  REQ: { entity: 'Permintaan (client-linked request)', module: 'M16' },
  // Kinerja Sales R-03 — the renewal/cross-sell REQUEST (parent of its
  // versioned `renewal_proposals`, mirrors `prospect_attempts` ~
  // `negotiation_proposals`). Anchored to an EXISTING client — deliberately
  // its own machine/table pair, not `negotiation_proposals` (attempt_id-only)
  // and not a new `PRSP-`/`LEAD-` (owner decision: "nol LEAD-/PRSP- palsu").
  RNW: { entity: 'Renewal/cross-sell request', module: 'M0 (Kinerja Sales R-03)' },
  // Gelombang 3 (SKU Screener, `docs/plan/PLAN_KONSOLIDASI_ALAT_ADVERTISER.md`
  // §6) — one screening RUN (Modul A "screening/routing" or Modul B
  // "sebelum/sesudah"), disambiguated by the `jenis` column on the same
  // table/prefix (not two separate prefixes — the plan is explicit that SCR
  // is shared by both). Schema-only this pass (SC-01..SC-07): no domain/route
  // layer mints this prefix yet, hence no call site in the M6A §7 scan below.
  SCR: { entity: 'Screening run (SKU Screener Modul A/B)', module: 'Gelombang 3 (SKU Screener)' },
  // Gelombang 3 — Ads Decision Log (Modul C, R13-R16): a PRE-campaign,
  // per-SKU decision ladder, append-only. Deliberately a SEPARATE entity from
  // `OPT-` (M8 Optimization Log, which logs changes to an already-RUNNING ad
  // campaign) — see the long comment on `ads_decision_log` in the Gelombang 3
  // migration for the full "why two tables, not one" rationale. Schema-only
  // this pass: no domain/route layer mints this prefix yet.
  ADL: { entity: 'Ads Decision Log entry (SKU Screener Modul C)', module: 'Gelombang 3 (SKU Screener)' },
  // Gelombang 4 (TikTok Ads Scanner, `docs/plan/PLAN_KONSOLIDASI_ALAT_ADVERTISER.md`
  // §7) — one weekly SCAN of one client's TikTok Shop exports: which SKUs to
  // scale/optimise/kill, plus the budget reallocation pool. ONE prefix, not
  // two like Gelombang 3: the only ID-bearing entity here is the run itself
  // (`adsscanner_benchmark` is keyed by `versi integer`, the same shape as
  // `report_benchmark`/`report_benchmark_shopee`, not a prefixed entity).
  // Deliberately NOT stored in `client_reports` — this is an INTERNAL Ads
  // tool with no Client Portal surface (O69, and the long "kenapa bukan
  // client_reports" note in the Gelombang 4 migration).
  ASR: { entity: 'Ads Scanner run (TikTok Ads Scanner)', module: 'Gelombang 4 (TikTok Ads Scanner)' },
  // M18 (Store Operation) — the division's UNIT OF WORK: one row per SKU whose
  // images Store Ops produces and uploads, child of a Brief. Same fan-out shape
  // as `AST-` (Creative), `ADC-` (Ads), `BKG-` (KOL), `LSS-` (Live Stream);
  // owner decision K-5, 2026-09-07. Deliberately NOT reusing `SCR-`/`ADL-`
  // (Gelombang 3 SKU Screener) even though all three say "SKU": those are Ads'
  // pre-campaign screening runs keyed to an export, with no Brief parent and no
  // lifecycle of their own. This one is a work row with a status machine
  // (`store_ops_sku`, #32) and two writers (M18 §2 Rule 2).
  SKU: { entity: 'Baris SKU Store Operation', module: 'M18' },
  // M19 (Creative Daily Ops) — RENCANA satu sesi produksi: hari + studio + PIC
  // + klien + slot waktu + target qty. Deliberately NOT a Task and NOT a child
  // of a Brief: it is planning, and it carries `client_id` rather than
  // `brief_id` precisely so tomorrow's schedule can be built today without
  // forcing Assets to exist a day early (M7-OA-6). It has NO state machine at
  // all (PRD Rule 1/D1) — execution and review stay owned by `AST-`/M12, so
  // there is no second lifecycle engine beside `brief_task`.
  SLOT: { entity: 'Slot produksi harian Creative', module: 'M19' },
  // M19 separuh kedua — one work row of the `SMO & Content Strategist` role:
  // a day, a Kategori, a PIC, a target quantity, and OPTIONALLY a client.
  //
  // Its own entity rather than an M12 Task, and the reason is one row in the
  // owner's sheet: `all client: Brief` has NO client, while M12 §2 Rule 1
  // freezes Task = Asset | Creator Booking | Brief-as-task, all three anchored
  // to a paying client. Loosening `client_id` there is the move `REQ` above
  // already records as refused ("akan membongkar gerbang pembayaran M4/M5").
  // Owner decision `M19-SCS-ENGINE` option (b), 2026-09-09.
  //
  // Deliberately NOT `TSK-` (that is work a superior hands out: no client, no
  // Kategori, no quantity) and NOT `AST-`/`BRF-` (no Brief parent). Machine
  // #34 `scs_task`, whose config is a VERBATIM copy of `brief_task` so that
  // `task.computeMetrics()` is reused rather than reimplemented — registered
  // in entity_prefix by 20260928010000_m19_scs_task_engine.sql.
  SCS: { entity: 'Baris pekerjaan SMO & Content Strategist', module: 'M19' },
  // Bridge MSDPS→CDPS Fase 1 — inbox order eksternal dari MSDPS (MEAGO!/MCN
  // MEA, repo terpisah `MEAgrup/MEAGO_MSDPS`). Bridge BUKAN modul PRD;
  // otoritasnya `docs/DECISIONS.md` 2026-09-10 (menggantikan entri
  // 2026-07-12 yang menaruh TikTok GO di luar cakupan CDPS) — preseden `TSK`
  // di atas ("di luar 18 PRD"). Machine #35 `external_order`, registered by
  // 20261007010000_bridge_msdps_fase1.sql.
  ORD: { entity: 'External work order (bridge MSDPS→CDPS)', module: 'Bridge' },
  // F-6 (feedback lapangan 2026-09-14, keputusan pemilik: ini keluaran kerja,
  // bukan absensi — CDPS bukan HRIS, docs/DECISIONS.md). Satu baris = satu
  // kegiatan (meeting klien/internal/training/webinar/input data) yang
  // karyawan catat sendiri; nyambung ke M14 Team Performance. `ACT` sudah
  // dipakai (Prospect activity) — `DACT` (Daily Activity) dipilih supaya tidak
  // bentrok, bukan reuse yang menyamarkan dua entitas berbeda.
  DACT: { entity: 'Daily activity (keluaran kerja harian)', module: 'M14' },
  // M21 Tugas Grok Bot (docs/prd/CDPS_Module21_Tugas_Grok_Bot.md, keputusan
  // 2026-11-09). Penghubung task + chat ke Grok Bot MEA; machine #37
  // `grok_task`, registered by 20261224010000_m21_tugas_grok_bot.sql.
  GBT: { entity: 'Tugas Grok Bot (grok task)', module: 'M21' },
  // PR-B "Penugasan per Tahap" (OD 20 Nov 2026, keputusan 2026-11-24): tugas
  // tahap produksi Creative per output/Brief; machine #38
  // `creative_tahap_tugas`, registered by 20261230040000_creative_tahap_tugas.sql.
  CTT: { entity: 'Tugas tahap produksi Creative (per output/Brief)', module: 'M7' },
  // M22 Brand Deck (docs/prd/CDPS_Module22_Brand_Deck.md, keputusan 2026-11-26
  // K12): satu deck per kontrak per siklus 90 hari; machine #39 `brand_deck`,
  // registered by 20261231010000_m22_brand_deck.sql. PENSIUN 2026-12-22 (diganti
  // MDK): tidak dicetak lagi, tetap terdaftar supaya tidak pernah dipakai ulang.
  BDK: { entity: 'Brand Deck — Brand Analysis & Roadmap 90 Hari (per kontrak per siklus)', module: 'M22' },
  // Payment History (Yulianti 2026-11-25): penyesuaian pembayaran refund /
  // alih jasa per klien; machine #40 `payment_adjustment`, registered by
  // 20261231080000_payment_history_penyesuaian.sql.
  PAD: { entity: 'Penyesuaian Pembayaran (refund / alih jasa) — Payment History', module: 'M5 (Payment History)' },
  // Refund layanan (Yulianti 2026-12-06): pengajuan refund dari Delivery
  // Klien ke Antrean Refund Finance; machine #41 `service_refund`, registered
  // by 20261231160000_refund_layanan.sql.
  RFD: { entity: 'Pengajuan Refund Layanan — Delivery Klien → Antrean Refund Finance', module: 'M5 (Refund)' },
  // Draft Kontrak (SPK) Otomatis (Yohan 2026-12-15): satu draft per attempt
  // per varian SPK; machine #42 `kontrak_draft`, registered by
  // 20270101110000_draft_kontrak_otomatis.sql.
  KTR: { entity: 'Draft Kontrak (SPK) otomatis — satu per attempt per varian', module: 'M0 (Kontrak)' },
  // M23 Master Deck AM (docs/prd/CDPS_Module23_Master_Deck_AM.md, keputusan
  // 2026-12-18): deck Onboarding / Weekly / Monthly per toko per periode;
  // tanpa mesin status, registered by 20270101170000_m23_master_deck.sql.
  MDK: { entity: 'Master Deck AM — deck Onboarding / Weekly / Monthly (per toko per periode)', module: 'M23' },
} as const satisfies Record<string, PrefixInfo>;

/** A registered prefix string (e.g. 'CLI', 'TRX'). */
export type Prefix = keyof typeof PREFIXES;

/** isRegisteredPrefix reports whether p is a known house prefix. */
export function isRegisteredPrefix(p: string): p is Prefix {
  return Object.prototype.hasOwnProperty.call(PREFIXES, p);
}

// A house ID is PREFIX (2-5 uppercase letters) - YYYYMM (6 digits) - NNNN
// (4+ digits; NNNN is zero-padded to at least 4 but a period may exceed 9999).
const ID_RE = /^([A-Z]{2,5})-(\d{6})-(\d{4,})$/;

/** Parsed components of a house ID. */
export interface ParsedId {
  prefix: string;
  period: string; // YYYYMM (WIB month bucket)
  n: number;
}

/**
 * format builds an ID string from its parts. n is zero-padded to at least 4
 * digits, matching `lpad(n::text, 4, '0')` in `ident_next` (a period exceeding
 * 9999 widens rather than truncates — same as Go's `%04d`).
 */
export function format(prefix: string, period: string, n: number): string {
  return `${prefix}-${period}-${String(n).padStart(4, '0')}`;
}

/**
 * parse splits a house ID into its parts, or returns null if it does not match
 * the PREFIX-YYYYMM-NNNN shape. It does NOT check prefix registration (use
 * isRegisteredPrefix for that) nor calendar validity of the month.
 */
export function parse(id: string): ParsedId | null {
  const m = ID_RE.exec(id);
  if (m === null) {
    return null;
  }
  return { prefix: m[1], period: m[2], n: Number(m[3]) };
}

/**
 * isValid reports whether id has the house shape AND a registered prefix.
 * Use for validating IDs arriving from URLs / user input before a DB lookup.
 */
export function isValid(id: string): boolean {
  const p = parse(id);
  return p !== null && isRegisteredPrefix(p.prefix);
}

/**
 * Minimal executor over the atomic SQL allocator. The real implementation wraps
 * postgres.js/drizzle and MUST run inside the same transaction as the entity
 * insert (so a rolled-back insert consumes no sequence number):
 *
 *   { identNext: (prefix, at) => sql`select ident_next(${prefix}, ${at})`.then(r => r[0].ident_next) }
 */
export interface IdentExecutor {
  /** Calls the Postgres function `ident_next(prefix, at)` and returns the new ID. */
  identNext(prefix: string, at: Date): Promise<string>;
}

/**
 * nextId allocates the next ID for prefix in the WIB YYYYMM bucket of `at`, via
 * the atomic SQL function. Rejects an unregistered prefix (guards typos before
 * touching the DB). Mirrors Go's `ident.Next(ctx, tx, prefix, now)`.
 *
 * Invariant: only call AFTER mandatory-field validation has passed (CLAUDE.md #1).
 */
export async function nextId(exec: IdentExecutor, prefix: Prefix, at: Date): Promise<string> {
  if (!isRegisteredPrefix(prefix)) {
    throw new Error(`ident: unregistered prefix ${JSON.stringify(prefix)}`);
  }
  return exec.identNext(prefix, at);
}

/**
 * periodOf returns the WIB YYYYMM bucket an ID minted at instant `at` would
 * carry — the same derivation `ident_next` performs in SQL (`+ interval '7
 * hours'`). Single source of the offset via tz (SUPABASE_MIGRATION_TECH_APPENDIX §B.7).
 */
export function periodOf(at: Date): string {
  return wibPeriod(at);
}
